// Normal hosting: one long-running Node server with live updates and reminders.
import http from 'node:http';
import { createApp } from './app';
import { bootstrapSuperAdmins } from './bootstrap';
import { startJobs } from './jobs';
import { attachRealtime } from './realtime';

const IS_PROD = process.env.NODE_ENV === 'production';
// In production one port serves everything (hosts usually set PORT).
// In development the API sits behind Vite, on API_PORT.
const PORT = Number(IS_PROD ? (process.env.PORT ?? 4000) : (process.env.API_PORT ?? 4000));

const server = http.createServer(createApp({ serveWebApp: IS_PROD }));
attachRealtime(server);
bootstrapSuperAdmins();
startJobs();
server.listen(PORT, () => {
  console.log(`GDG ENSIA Hub API listening on http://localhost:${PORT}${IS_PROD ? '' : '  (web app: http://localhost:5173)'}`);
});
