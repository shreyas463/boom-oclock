import { getSnapshot, resolveBoardId, subscribe } from "@/server/game";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const url = new URL(req.url);
  let boardId: string;
  try {
    boardId = await resolveBoardId(url.searchParams.get("board") || "public");
  } catch {
    return new Response("Board not found", { status: 404 });
  }
  const playerId = url.searchParams.get("player");
  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: unknown) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };
      try {
        send(await getSnapshot(boardId, playerId));
      } catch (error) {
        controller.error(error);
        return;
      }
      const unsub = subscribe(boardId, () => {
        void getSnapshot(boardId, playerId).then(send).catch(() => undefined);
      });
      const ping = setInterval(() => {
        controller.enqueue(encoder.encode(`: ping\n\n`));
      }, 15000);
      cleanup = () => {
        unsub();
        clearInterval(ping);
      };
      req.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
