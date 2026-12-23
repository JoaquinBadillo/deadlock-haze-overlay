import type { APIRoute } from 'astro';
import { isValidAnimation, SUPPORTED_ANIMATIONS } from '../../lib/animations';
import { queueBus } from '../../lib/queueBus';

export const prerender = false;

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

async function handleRequest(request: Request, url: URL): Promise<Response> {
  let animation = url.searchParams.get('animation')?.trim().toLowerCase() ?? '';

  if (!animation && request.method === 'POST') {
    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      try {
        const body = (await request.json()) as { animation?: string };
        animation = (body.animation || '').trim().toLowerCase();
      } catch {
        return new Response(
          JSON.stringify({ ok: false, error: 'Invalid JSON body' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    } else if (contentType.includes('application/x-www-form-urlencoded')) {
      const form = await request.formData();
      animation = String(form.get('animation') || '').trim().toLowerCase();
    }
  }

  if (!isValidAnimation(animation)) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: `Unsupported animation "${animation}".`,
        supported: SUPPORTED_ANIMATIONS,
      }),
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const { event, clientCount } = queueBus.enqueue(animation);

  return new Response(
    JSON.stringify({
      ok: true,
      queued: event.animation,
      id: event.id,
      clients: clientCount,
    }),
    { status: 200, headers: CORS_HEADERS }
  );
}

export const GET: APIRoute = ({ request, url }) => handleRequest(request, url);
export const POST: APIRoute = ({ request, url }) => handleRequest(request, url);
export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS_HEADERS });
