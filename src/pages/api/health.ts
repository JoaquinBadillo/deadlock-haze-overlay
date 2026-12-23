import type { APIRoute } from 'astro';
import { queueBus } from '../../lib/queueBus';

export const prerender = false;

export const GET: APIRoute = () => {
  return new Response(
    JSON.stringify({
      ok: true,
      clients: queueBus.clientCount,
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }
  );
};
