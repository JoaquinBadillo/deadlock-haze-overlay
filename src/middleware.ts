import { defineMiddleware } from 'astro:middleware';

const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');

export const onRequest = defineMiddleware((context, next) => {
  if (base !== '' && context.url.pathname === base) {
    return context.redirect(`${base}/${context.url.search}`, 308);
  }
  return next();
});
