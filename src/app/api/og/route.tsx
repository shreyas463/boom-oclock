import { ImageResponse } from "next/og";
import { getRound } from "@/server/game";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const roundId = url.searchParams.get("round");
  const round = roundId ? await getRound(roundId) : null;
  const winner = round?.teams.find((t) => t.code === round.winner);
  const title = winner ? `${winner.flag} ${winner.name} wins` : "Boom O'Clock";
  const subtitle = round
    ? `Round ${round.round_number} · chain ${round.biggest_chain} · ${round.tiles_flipped} tiles flipped`
    : "One board. Ten minutes. Then everything detonates.";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          background: "#090807",
          color: "#f6f0e6",
          padding: 64,
        }}
      >
        <div style={{ color: "#ffb703", fontSize: 28, letterSpacing: 6 }}>BOOM O&apos;CLOCK</div>
        <div style={{ fontSize: 72, lineHeight: 1, marginTop: 16 }}>{title}</div>
        <div style={{ fontSize: 32, marginTop: 18, color: "#cbbba8" }}>{subtitle}</div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: { "cache-control": round ? "public, max-age=3600" : "public, max-age=60" },
    },
  );
}
