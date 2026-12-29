import { NextResponse } from "next/server";
import { leaderboard } from "@/server/game";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ teams: await leaderboard() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
