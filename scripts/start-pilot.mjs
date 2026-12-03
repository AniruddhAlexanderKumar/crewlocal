import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { db } from '../lib/database.mjs';
import { validatePilotRuntime } from '../lib/pilot-runtime.mjs';

try {
  const { port, hostname } = validatePilotRuntime();
  process.umask(0o077);
  db().close();
  const require = createRequire(import.meta.url);
  const server = spawn(process.execPath, [require.resolve('next/dist/bin/next'), 'start', '--hostname', hostname, '--port', String(port)], {
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production', CREWLOCAL_DEPLOYMENT: 'pilot' },
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
  server.on('error', () => {
    console.error('Could not start the Next.js production server.');
    process.exitCode = 1;
  });
  server.on('exit', code => { process.exitCode = code ?? 0; });
} catch (error) {
  const configuration = error instanceof Error && !('code' in error);
  console.error(configuration ? error.message : 'SQLite could not be initialized. Check the persistent volume and file permissions.');
  process.exitCode = 1;
}
