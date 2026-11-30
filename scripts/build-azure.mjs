// Builds the folder that is deployed to Azure App Service: the web app plus the
// server bundled into one file (nothing to install on the server).
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import fs from 'node:fs';

const OUT = 'deploy/app';
fs.rmSync('deploy', { recursive: true, force: true });
execSync('npm run build', { stdio: 'inherit' });
await build({
  entryPoints: ['server/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: `${OUT}/server.mjs`,
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
fs.cpSync('dist', `${OUT}/dist`, { recursive: true });
fs.writeFileSync(`${OUT}/package.json`, JSON.stringify({ name: 'gdg-ensia-hub', private: true, type: 'module', scripts: { start: 'node server.mjs' } }, null, 2));
console.log(`Ready: ${OUT}`);
