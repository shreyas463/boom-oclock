import { NextResponse } from "next/server";
import { clientIp, createPrivateBoard } from "@/server/game";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { minutes?: number };
    const created = await createPrivateBoard(Number(body.minutes), clientIp(req));
    return NextResponse.json(created);
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status });
  }
}
