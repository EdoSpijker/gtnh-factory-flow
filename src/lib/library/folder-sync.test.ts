import { describe, expect, it } from "vitest";
import { reconcileFolder, type LocalDesignStamp } from "./folder-sync";
import type { FolderPlanMeta } from "./folder-plan-types";

const T1 = "2026-12-01T10:00:00.000Z";
const T2 = "2026-12-02T10:00:00.000Z";
const T3 = "2026-12-03T10:00:00.000Z";

function mine(id: string, stamp: string, blank = false): LocalDesignStamp {
  return { id, stamp, blank };
}

function file(id: string, updatedAt: string, metaUpdatedAt?: string): FolderPlanMeta {
  return { id, name: id, createdAt: T1, updatedAt, ...(metaUpdatedAt ? { metaUpdatedAt } : {}) };
}

describe("reconcileFolder", () => {
  it("pushes a new plan and skips a blank one", () => {
    expect(reconcileFolder([mine("a", T1), mine("blank", T1, true)], [], {})).toEqual([
      { kind: "push", id: "a" },
    ]);
  });

  it("pulls a plan that arrived in the folder (git pull)", () => {
    expect(reconcileFolder([], [file("a", T1)], {})).toEqual([{ kind: "pull", id: "a" }]);
  });

  it("records agreement when both sides already match", () => {
    expect(reconcileFolder([mine("a", T2)], [file("a", T1, T2)], {})).toEqual([
      { kind: "agree", id: "a", stamp: T2 },
    ]);
    expect(reconcileFolder([mine("a", T2)], [file("a", T2)], { a: T2 })).toEqual([]);
  });

  it("lets the one side that changed win", () => {
    expect(reconcileFolder([mine("a", T2)], [file("a", T1)], { a: T1 })).toEqual([
      { kind: "push", id: "a" },
    ]);
    expect(reconcileFolder([mine("a", T1)], [file("a", T2)], { a: T1 })).toEqual([
      { kind: "pull", id: "a" },
    ]);
  });

  it("keeps both versions when both sides changed", () => {
    expect(reconcileFolder([mine("a", T2)], [file("a", T3)], { a: T1 })).toEqual([
      { kind: "pull-copy", id: "a" },
      { kind: "push", id: "a" },
    ]);
  });

  it("takes the newer side when the two never agreed before", () => {
    expect(reconcileFolder([mine("a", T3)], [file("a", T2)], {})).toEqual([{ kind: "push", id: "a" }]);
    expect(reconcileFolder([mine("a", T1)], [file("a", T2)], {})).toEqual([{ kind: "pull", id: "a" }]);
  });

  it("carries a delete across only when the other side did not change since", () => {
    expect(reconcileFolder([], [file("a", T1)], { a: T1 })).toEqual([{ kind: "delete-file", id: "a" }]);
    expect(reconcileFolder([mine("a", T1)], [], { a: T1 })).toEqual([{ kind: "delete-local", id: "a" }]);
    expect(reconcileFolder([], [file("a", T2)], { a: T1 })).toEqual([{ kind: "pull", id: "a" }]);
    expect(reconcileFolder([mine("a", T2)], [], { a: T1 })).toEqual([{ kind: "push", id: "a" }]);
  });
});
