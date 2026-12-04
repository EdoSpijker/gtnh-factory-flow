import { NextResponse } from "next/server";
import { folderPlansDir, listFolderPlans } from "@/lib/server/folder-plans";
import type { FolderPlanListResponse } from "@/lib/library/folder-plan-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The plans folder's designs, metadata only. 404 when the folder is off (production). */
export async function GET() {
  const dir = folderPlansDir();
  if (!dir) {
    return NextResponse.json({ error: "The plans folder is off." }, { status: 404 });
  }
  try {
    const body: FolderPlanListResponse = { dir, plans: await listFolderPlans(dir) };
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not read the plans folder." },
      { status: 500 },
    );
  }
}
