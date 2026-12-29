import { NextResponse } from "next/server";
import { getRound } from "@/server/game";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const round = await getRound(id);
  if (!round) return NextResponse.json({ error: "Round not found" }, { status: 404 });
  return NextResponse.json(round, { headers: { "cache-control": "public, max-age=3600" } });
}
