import { GameApp } from "@/components/GameApp";

export default async function PrivatePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <GameApp boardKey={code.toUpperCase()} />;
}
