import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  deleteFolderPlan,
  folderPlanFileName,
  isFolderPlanId,
  listFolderPlans,
  readFolderPlan,
  writeFolderPlan,
} from "./folder-plans";
import type { FolderPlanFile } from "@/lib/library/folder-plan-types";

function planFile(id: string, name: string, updatedAt = "2026-12-01T10:00:00.000Z"): FolderPlanFile {
  return {
    schema: "gtnh-folder-plan.v1",
    meta: { id, name, createdAt: updatedAt, updatedAt },
    plan: { name, nodes: [], edges: [], recipes: [] },
  };
}

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "folder-plans-"));
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("folder plans", () => {
  it("names files after the plan and its id", () => {
    expect(folderPlanFileName("Early Pt Processing!", "abc-123")).toBe("early-pt-processing--abc-123.json");
    expect(folderPlanFileName("", "x")).toBe("plan--x.json");
  });

  it("accepts app ids and refuses paths", () => {
    expect(isFolderPlanId("3f2c1a9e-0b1d-4c2e-9f00-123456789abc")).toBe(true);
    expect(isFolderPlanId("design-lq2x-ab12cd34")).toBe(true);
    expect(isFolderPlanId("../etc")).toBe(false);
    expect(isFolderPlanId("a/b")).toBe(false);
  });

  it("writes, lists, reads and deletes", async () => {
    await writeFolderPlan(dir, planFile("p1", "Platline"));
    expect((await listFolderPlans(dir)).map((meta) => meta.name)).toEqual(["Platline"]);
    expect((await readFolderPlan(dir, "p1"))?.meta.name).toBe("Platline");
    expect(await deleteFolderPlan(dir, "p1")).toBe(true);
    expect(await listFolderPlans(dir)).toEqual([]);
  });

  it("replaces the old file on a rename", async () => {
    await writeFolderPlan(dir, planFile("p1", "Old name"));
    await writeFolderPlan(dir, planFile("p1", "New name", "2026-12-02T10:00:00.000Z"));
    expect(await fs.readdir(dir)).toEqual(["new-name--p1.json"]);
  });

  it("skips unreadable files and reads an absent folder as empty", async () => {
    await fs.writeFile(path.join(dir, "broken--p2.json"), "{ not json");
    expect(await listFolderPlans(dir)).toEqual([]);
    expect(await listFolderPlans(path.join(dir, "missing"))).toEqual([]);
  });
});
