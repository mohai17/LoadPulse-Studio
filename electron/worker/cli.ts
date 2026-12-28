import { startWorkerServer } from './server';

function parseArg(name: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

const port = Number(parseArg('port', process.env.LOADPULSE_WORKER_PORT || '4700'));
const token = parseArg('token', process.env.LOADPULSE_WORKER_TOKEN || '');

startWorkerServer({ port, token })
  .then((handle) => {
    console.log(`LoadPulse Worker Agent listening on http://0.0.0.0:${handle.port}`);
  })
  .catch((err) => {
    console.error('Failed to start worker:', err);
    process.exit(1);
  });
