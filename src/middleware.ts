import { defineMiddleware } from 'astro:middleware';

const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');

export const onRequest = defineMiddleware(async (context, next) => {
  if (base !== '' && context.url.pathname === base) {
    return context.redirect(`${base}/${context.url.search}`, 308);
  }
  const response = await next();
  if (context.url.pathname.startsWith(`${base}/haze/`)) {
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'public, max-age=604800');
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
  return response;
});
