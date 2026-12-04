import type { EntryIcon } from "@/lib/model/types";

/**
 * A design as it is kept in the plans folder (folder-sync.ts,
 * lib/server/folder-plans.ts). Only what the library shows travels: no account
 * or live bookkeeping, which belongs to the browser that made it.
 */
export interface FolderPlanMeta {
  id: string;
  name: string;
  createdAt: string;
  /** Moves when the plan itself is saved. */
  updatedAt: string;
  /** Moves on any change (rename, close, folder, order). */
  metaUpdatedAt?: string;
  icon?: EntryIcon;
  closed?: boolean;
  favorite?: boolean;
  order?: number;
  taskBoard?: boolean;
}

export interface FolderPlanFile {
  schema: "gtnh-folder-plan.v1";
  meta: FolderPlanMeta;
  plan: unknown;
}

export interface FolderPlanListResponse {
  dir: string;
  plans: FolderPlanMeta[];
}
