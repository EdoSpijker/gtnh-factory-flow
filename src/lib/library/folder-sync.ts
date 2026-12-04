"use client";

import { createDesignId, type DesignRecord, type DesignSummary } from "@/lib/designs/design-library";
import {
  deleteDesign,
  listDesignSummaries,
  readDesign,
  writeDesign,
} from "@/lib/designs/design-storage";
import { parseFactoryProjectJson } from "@/lib/import-export";
import { withoutRuntimeTables } from "@/lib/import-export/plan-code";
import { useDesignStore } from "@/store/design-store";
import type {
  FolderPlanFile,
  FolderPlanListResponse,
  FolderPlanMeta,
} from "./folder-plan-types";

/**
 * Mirrors the design library into the plans folder of the checkout
 * (`/api/folder-plans`, development servers only), so plans can be committed
 * and pulled on another machine.
 *
 * Three-way by stamp: this browser remembers, per design, the stamp it and the
 * folder last agreed on (`synced`). A side whose stamp moved past it changed
 * since. Only one side changed: it wins. Both changed: the folder's version
 * arrives as a copy and this browser's goes to the folder, so nothing is lost.
 * A design gone from one side that the other did not change since is deleted
 * on the other; one that did change comes back.
 */

const SYNCED_KEY = "gtnh-factory-flow.folder-sync.v1";
const DEBOUNCE_MS = 1_500;
const POLL_MS = 30_000;

export type FolderAction =
  | { kind: "push"; id: string }
  | { kind: "pull"; id: string }
  | { kind: "pull-copy"; id: string }
  | { kind: "delete-file"; id: string }
  | { kind: "delete-local"; id: string }
  | { kind: "agree"; id: string; stamp: string };

export interface LocalDesignStamp {
  id: string;
  stamp: string;
  /** A blank plan never synced yet: not worth a file. */
  blank: boolean;
}

export function stampOf(meta: Pick<FolderPlanMeta, "updatedAt" | "metaUpdatedAt">): string {
  return meta.metaUpdatedAt && meta.metaUpdatedAt > meta.updatedAt ? meta.metaUpdatedAt : meta.updatedAt;
}

export function reconcileFolder(
  local: LocalDesignStamp[],
  folder: FolderPlanMeta[],
  synced: Record<string, string>,
): FolderAction[] {
  const actions: FolderAction[] = [];
  const localById = new Map(local.map((design) => [design.id, design]));
  const folderById = new Map(folder.map((meta) => [meta.id, meta]));
  const ids = new Set([...localById.keys(), ...folderById.keys()]);

  for (const id of ids) {
    const mine = localById.get(id);
    const theirs = folderById.get(id);
    const agreed = synced[id];
    if (mine && theirs) {
      const theirStamp = stampOf(theirs);
      if (mine.stamp === theirStamp) {
        if (agreed !== theirStamp) {
          actions.push({ kind: "agree", id, stamp: theirStamp });
        }
        continue;
      }
      const iChanged = agreed === undefined || mine.stamp > agreed;
      const theyChanged = agreed === undefined || theirStamp > agreed;
      if (iChanged && theyChanged && agreed !== undefined) {
        actions.push({ kind: "pull-copy", id }, { kind: "push", id });
      } else if (theyChanged && !iChanged) {
        actions.push({ kind: "pull", id });
      } else if (iChanged && !theyChanged) {
        actions.push({ kind: "push", id });
      } else {
        // Never agreed before (a second browser on the same folder): the newer side wins.
        actions.push(mine.stamp > theirStamp ? { kind: "push", id } : { kind: "pull", id });
      }
    } else if (mine) {
      if (agreed === undefined) {
        if (!mine.blank) {
          actions.push({ kind: "push", id });
        }
      } else if (mine.stamp > agreed) {
        actions.push({ kind: "push", id });
      } else {
        actions.push({ kind: "delete-local", id });
      }
    } else if (theirs) {
      if (agreed === undefined || stampOf(theirs) > agreed) {
        actions.push({ kind: "pull", id });
      } else {
        actions.push({ kind: "delete-file", id });
      }
    }
  }
  return actions;
}

function readSynced(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(SYNCED_KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeSynced(synced: Record<string, string>): void {
  try {
    window.localStorage.setItem(SYNCED_KEY, JSON.stringify(synced));
  } catch {
    // Without storage every run compares as "never agreed": newer wins, nothing is lost.
  }
}

function toFolderMeta(record: DesignSummary): FolderPlanMeta {
  const meta: FolderPlanMeta = {
    id: record.id,
    name: record.name,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
  if (record.metaUpdatedAt) meta.metaUpdatedAt = record.metaUpdatedAt;
  if (record.icon) meta.icon = record.icon;
  if (record.closed) meta.closed = true;
  if (record.favorite) meta.favorite = true;
  if (record.order !== undefined) meta.order = record.order;
  if (record.taskBoard) meta.taskBoard = true;
  return meta;
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  if (!response.ok) {
    throw new Error(`${init?.method ?? "GET"} ${url}: ${response.status}`);
  }
  return (await response.json()) as T;
}

let enabled: boolean | undefined;
let running: Promise<void> | undefined;
let again = false;

/** One pass. Concurrent calls fold into one more pass after the current one. */
export function syncFolderNow(): Promise<void> {
  if (enabled === false) {
    return Promise.resolve();
  }
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await runOnce();
      } while (again);
    } catch (error) {
      console.warn("Plans folder sync failed:", error);
    } finally {
      running = undefined;
    }
  })();
  return running;
}

async function runOnce(): Promise<void> {
  const listResponse = await fetch("/api/folder-plans", { cache: "no-store" });
  if (listResponse.status === 404) {
    enabled = false;
    return;
  }
  if (!listResponse.ok) {
    throw new Error(`GET /api/folder-plans: ${listResponse.status}`);
  }
  enabled = true;
  const { plans } = (await listResponse.json()) as FolderPlanListResponse;

  // Shared copies of someone else's plan are theirs, not this checkout's.
  const summaries = (await listDesignSummaries()).filter((design) => !design.cloud);
  const local: LocalDesignStamp[] = [];
  for (const summary of summaries) {
    const stamp = stampOf(summary);
    let blank = false;
    if (readSynced()[summary.id] === undefined && !plans.some((plan) => plan.id === summary.id)) {
      const record = await readDesign(summary.id);
      blank = !record || (record.project.nodes?.length ?? 0) === 0;
    }
    local.push({ id: summary.id, stamp, blank });
  }

  const synced = readSynced();
  const actions = reconcileFolder(local, plans, synced);
  if (actions.length === 0) {
    return;
  }

  const store = useDesignStore.getState();
  let libraryChanged = false;
  let activeChanged = false;
  for (const action of actions) {
    switch (action.kind) {
      case "agree":
        synced[action.id] = action.stamp;
        break;
      case "push": {
        const record = await readDesign(action.id);
        if (!record) break;
        const file: FolderPlanFile = {
          schema: "gtnh-folder-plan.v1",
          meta: toFolderMeta(record),
          plan: withoutRuntimeTables(record.project),
        };
        await api(`/api/folder-plans/${encodeURIComponent(action.id)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(file),
        });
        synced[action.id] = stampOf(file.meta);
        break;
      }
      case "pull":
      case "pull-copy": {
        const file = await api<FolderPlanFile>(`/api/folder-plans/${encodeURIComponent(action.id)}`);
        const project = parseFactoryProjectJson(JSON.stringify(file.plan));
        if (action.kind === "pull-copy") {
          const id = createDesignId();
          const name = `${file.meta.name} (from plans folder)`;
          await writeDesign({
            ...(file.meta as DesignSummary),
            id,
            name,
            metaUpdatedAt: new Date().toISOString(),
            project: { ...project, name },
          } as DesignRecord);
        } else {
          const existing = await readDesign(action.id);
          await writeDesign({
            ...(existing ?? {}),
            ...(file.meta as DesignSummary),
            project: { ...project, name: file.meta.name },
          } as DesignRecord);
          synced[action.id] = stampOf(file.meta);
          if (action.id === store.activeDesignId) {
            activeChanged = true;
          }
        }
        libraryChanged = true;
        break;
      }
      case "delete-file":
        await api(`/api/folder-plans/${encodeURIComponent(action.id)}`, { method: "DELETE" });
        delete synced[action.id];
        break;
      case "delete-local":
        if (action.id === store.activeDesignId) {
          await store.removeDesign(action.id, { fromSync: true });
        } else {
          await deleteDesign(action.id);
        }
        delete synced[action.id];
        libraryChanged = true;
        break;
    }
    writeSynced(synced);
  }
  if (libraryChanged) {
    await store.refreshLibrary();
  }
  if (activeChanged) {
    await store.reloadActiveDesign();
  }
}

/**
 * Mounted once by the app shell: syncs at start, a moment after the library
 * changes, when the tab comes back into view (a `git pull` while away) and
 * on a slow poll while visible. Returns the teardown.
 */
export function startFolderSync(): () => void {
  let timer: number | undefined;
  const schedule = (delay = DEBOUNCE_MS) => {
    if (enabled === false) return;
    if (timer !== undefined) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = undefined;
      void syncFolderNow();
    }, delay);
  };

  void syncFolderNow();
  let lastDesigns = useDesignStore.getState().designs;
  const unsubscribe = useDesignStore.subscribe((state) => {
    if (state.designs !== lastDesigns) {
      lastDesigns = state.designs;
      schedule();
    }
  });
  const onVisible = () => {
    if (document.visibilityState === "visible") schedule(0);
  };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("focus", onVisible);
  const poll = window.setInterval(() => {
    if (document.visibilityState === "visible") void syncFolderNow();
  }, POLL_MS);

  return () => {
    unsubscribe();
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("focus", onVisible);
    window.clearInterval(poll);
    if (timer !== undefined) window.clearTimeout(timer);
  };
}
