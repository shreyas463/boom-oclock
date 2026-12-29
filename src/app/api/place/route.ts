import { NextResponse } from "next/server";
import { clientIp, place, resolveBoardId } from "@/server/game";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { board?: string; playerId?: string; x?: number; y?: number };
    const board = await resolveBoardId(body.board || "public");
    const state = await place({
      boardId: board,
      playerId: String(body.playerId ?? ""),
      x: Number(body.x),
      y: Number(body.y),
      ip: clientIp(req),
    });
    return NextResponse.json(state);
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status });
  }
}
