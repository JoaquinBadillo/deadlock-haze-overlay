import type { APIRoute } from 'astro';
import { ANIMATION_SEQUENCES, SUPPORTED_ANIMATIONS } from '../../lib/animations';

export const prerender = false;

export const GET: APIRoute = () => {
  return new Response(
    JSON.stringify({
      supported: SUPPORTED_ANIMATIONS,
      sequences: ANIMATION_SEQUENCES,
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      },
    }
  );
};
