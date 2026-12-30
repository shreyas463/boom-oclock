import { ImageResponse } from "next/og";
import { getRound } from "@/server/game";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COLS = 8;
const ROWS = 12;
const CELL = 18;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const roundId = url.searchParams.get("round");
  const round = roundId ? await getRound(roundId) : null;
  const winner = round?.teams.find((t) => t.code === round.winner);
  const title = winner ? `${winner.flag} ${winner.name} wins` : "Boom O'Clock";
  const subtitle = round
    ? `Round ${round.round_number} · chain ${round.biggest_chain} · ${round.tiles_flipped} tiles flipped`
    : "Tap a tile. Full tiles explode. Most tiles wins.";

  const cells = round?.final_cells ?? [];
  const teams = round?.teams ?? [];

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          background: "#090807",
          color: "#f6f0e6",
          padding: 48,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", width: 620 }}>
          <div style={{ color: "#ffb703", fontSize: 28, letterSpacing: 6 }}>BOOM O&apos;CLOCK</div>
          <div style={{ fontSize: 64, lineHeight: 1, marginTop: 16 }}>{title}</div>
          <div style={{ fontSize: 28, marginTop: 18, color: "#cbbba8" }}>{subtitle}</div>
        </div>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            width: COLS * CELL,
            height: ROWS * CELL,
            background: "#050403",
            border: "2px solid #3a2c22",
          }}
        >
          {Array.from({ length: COLS * ROWS }).map((_, i) => {
            const teamIdx = cells[i * 2] ?? 0;
            const color = teamIdx ? (teams[teamIdx - 1]?.color ?? "#221c18") : "#221c18";
            return <div key={i} style={{ width: CELL, height: CELL, background: color }} />;
          })}
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: { "cache-control": round ? "public, max-age=3600" : "public, max-age=60" },
    },
  );
}
