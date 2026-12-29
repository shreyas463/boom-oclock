import { NextResponse } from "next/server";
import { getSnapshot, resolveBoardId } from "@/server/game";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const board = await resolveBoardId(url.searchParams.get("board") || "public");
    const playerId = url.searchParams.get("player");
    const state = await getSnapshot(board, playerId);
    return NextResponse.json(state);
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status });
  }
}
