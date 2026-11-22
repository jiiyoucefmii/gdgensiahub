// Netlify demo: runs the hub API as a serverless function with a demo
// database in /tmp, created on cold start. Data resets when the function restarts.
import serverless from 'serverless-http';

type Handler = (event: unknown, context: unknown) => Promise<unknown>;
let ready: Promise<Handler> | null = null;

async function boot(): Promise<Handler> {
  process.env.DATA_DIR ??= '/tmp/gdg-hub';
  const express = (await import('express')).default;
  const { createApp } = await import('../../server/app');
  const { seedDemo } = await import('../../server/demo');
  seedDemo(false);
  const outer = express();
  // Redirect rewrites arrive as a function path or already point at an app route.
  outer.use((req, _res, next) => {
    const p = '/.netlify/functions/api';
    if (req.url.startsWith(p)) {
      const suffix = req.url.slice(p.length);
      req.url = suffix.startsWith('/uploads') ? suffix : '/api' + (suffix === '/' ? '' : suffix);
    }
    next();
  });
  outer.use(createApp());
  return serverless(outer, { binary: ['image/*', 'application/pdf', 'font/*', 'application/zip'] }) as Handler;
}

export const handler = async (event: unknown, context: unknown) => (await (ready ??= boot()))(event, context);
