import type { Metadata } from "next";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return {
    title: "Boom O'Clock replay",
    openGraph: {
      images: [`/api/og?round=${encodeURIComponent(id)}`],
    },
    twitter: {
      card: "summary_large_image",
      images: [`/api/og?round=${encodeURIComponent(id)}`],
    },
  };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
