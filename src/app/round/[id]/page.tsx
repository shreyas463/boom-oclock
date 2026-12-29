import { Replay } from "@/components/Replay";

export default async function RoundPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Replay id={id} />;
}
