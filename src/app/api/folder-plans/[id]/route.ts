import { NextResponse } from "next/server";
import {
  deleteFolderPlan,
  folderPlansDir,
  isFolderPlanId,
  readFolderPlan,
  writeFolderPlan,
} from "@/lib/server/folder-plans";
import type { FolderPlanFile } from "@/lib/library/folder-plan-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Plans are large but bounded; refuse anything far past the biggest real plan. */
const MAX_BODY_BYTES = 64 * 1024 * 1024;

async function resolve(params: Params["params"]) {
  const dir = folderPlansDir();
  if (!dir) {
    return { error: NextResponse.json({ error: "The plans folder is off." }, { status: 404 }) };
  }
  const { id } = await params;
  if (!isFolderPlanId(id)) {
    return { error: NextResponse.json({ error: "Not a design id." }, { status: 400 }) };
  }
  return { dir, id };
}

export async function GET(_request: Request, { params }: Params) {
  const target = await resolve(params);
  if ("error" in target) {
    return target.error;
  }
  const file = await readFolderPlan(target.dir, target.id);
  if (!file) {
    return NextResponse.json({ error: "No such plan in the folder." }, { status: 404 });
  }
  return NextResponse.json(file, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request, { params }: Params) {
  const target = await resolve(params);
  if ("error" in target) {
    return target.error;
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Plan too large." }, { status: 413 });
  }
  let file: FolderPlanFile;
  try {
    file = JSON.parse(text) as FolderPlanFile;
  } catch {
    return NextResponse.json({ error: "Not JSON." }, { status: 400 });
  }
  if (
    file?.schema !== "gtnh-folder-plan.v1" ||
    file.meta?.id !== target.id ||
    typeof file.meta.name !== "string" ||
    typeof file.meta.updatedAt !== "string" ||
    typeof file.plan !== "object" ||
    file.plan === null
  ) {
    return NextResponse.json({ error: "Not a plan file for this id." }, { status: 400 });
  }
  const fileName = await writeFolderPlan(target.dir, file);
  return NextResponse.json({ fileName });
}

export async function DELETE(_request: Request, { params }: Params) {
  const target = await resolve(params);
  if ("error" in target) {
    return target.error;
  }
  const removed = await deleteFolderPlan(target.dir, target.id);
  return NextResponse.json({ removed });
}
