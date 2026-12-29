import type { Metadata } from "next";
import { getRound } from "@/server/game";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const round = await getRound(id).catch(() => null);
  const winner = round?.teams.find((t) => t.code === round.winner);
  const title = winner ? `${winner.flag} ${winner.name} won Boom O'Clock` : "Boom O'Clock replay";
  const image = `/api/og?round=${encodeURIComponent(id)}`;
  return {
    title,
    description: "Watch the detonation replay.",
    openGraph: { title, images: [image] },
    twitter: { card: "summary_large_image", title, images: [image] },
  };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
