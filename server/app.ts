// The Express app, without a listening server. Used by server/index.ts (normal
// hosting) and by netlify/functions/api.ts (serverless demo).
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { authenticate, requireAuth } from './auth';
import { UPLOAD_DIR } from './db';
import { errorHandler } from './http';
import { authRouter } from './routes/auth';
import { boardRouter } from './routes/board';
import { eventsRouter } from './routes/events';
import { miscRouter } from './routes/misc';
import { playbooksRouter } from './routes/playbooks';
import { resourcesRouter } from './routes/resources';
import { sponsorsRouter } from './routes/sponsors';
import { tasksRouter } from './routes/tasks';
import { calendarFeedRouter, clubRouter } from './routes/club';

export function createApp({ serveWebApp = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Behind Netlify's proxy the client IP comes from X-Forwarded-For; elsewhere only trust a local proxy.
  app.set('trust proxy', process.env.NETLIFY ? true : process.env.WEBSITE_SITE_NAME ? 1 : 'loopback');
  app.use(express.json({ limit: '2mb' }));
  app.use(authenticate);

  // Basic hardening headers.
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });

  // JSON APIs only accept JSON bodies: blocks cross-site form posts (CSRF).
  app.use('/api', (req, res, next) => {
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method) && req.path !== '/uploads') {
      const type = req.headers['content-type'] ?? '';
      if (req.headers['content-length'] !== '0' && type && !type.startsWith('application/json'))
        return res.status(415).json({ error: 'Send JSON.' });
    }
    next();
  });

  app.use('/api', authRouter, calendarFeedRouter);
  app.use('/api', requireAuth, eventsRouter, tasksRouter, boardRouter, sponsorsRouter, resourcesRouter, clubRouter, playbooksRouter, miscRouter);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Unknown API route.' }));

  // Uploaded files are served sandboxed so an SVG or PDF can never run scripts in the app's origin.
  app.use(
    '/uploads',
    requireAuth,
    express.static(UPLOAD_DIR, {
      maxAge: '7d',
      fallthrough: false,
      setHeaders: (res) => res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox"),
    }),
  );

  if (serveWebApp) {
    const dist = path.resolve('dist');
    if (!fs.existsSync(dist)) console.warn('dist/ not found. Run "npm run build" first.');
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api|\/uploads|\/ws).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
