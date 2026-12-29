import { NextResponse } from "next/server";
import { leaderboard } from "@/server/game";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(
      { teams: await leaderboard() },
      { headers: { "cache-control": "public, max-age=15" } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
