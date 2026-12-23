import type { APIRoute } from 'astro';
import { queueBus } from '../../lib/queueBus';

export const prerender = false;

export const GET: APIRoute = ({ request }) => {
  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup?.();
        }
      };

      send(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

      const unsubscribe = queueBus.subscribe((evt) => {
        send(`id: ${evt.id}\nevent: animate\ndata: ${JSON.stringify(evt)}\n\n`);
      });

      const heartbeat = setInterval(() => {
        send(': ping\n\n');
      }, 20000);

      cleanup = () => {
        clearInterval(heartbeat);
        unsubscribe();
        cleanup = null;
      };

      request.signal.addEventListener('abort', () => {
        cleanup?.();
        try {
          controller.close();
        } catch {
          // Ignore already-closed stream
        }
      });
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    },
  });
};
