// Local development database launcher.
//
// This machine has no Docker Desktop and no system Postgres, so the local
// database runs from the `embedded-postgres` binary distribution. It is a
// real PostgreSQL server (initdb + postgres), not an emulator, so Prisma
// migrations, pg-boss and pgvector all behave exactly as they do in
// production. Docker Compose remains the documented setup for CI.
//
//   bun run scripts/postgres.ts start|stop|status
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const serverDir = resolve(scriptDir, '..');
const dataDir = join(serverDir, '.postgres-data');
const socketDir = join(serverDir, '.postgres-sock');
const logFile = join(serverDir, '.postgres.log');

const PORT = 5432;
const DB_NAME = 'resolvehq';
const DB_USER = 'resolvehq';
const DB_PASSWORD = 'resolvehq';

function findBinDir(): string {
  const candidates = [
    join(serverDir, '..', 'node_modules', '.bun'),
    join(serverDir, 'node_modules', '.bun'),
    join(process.cwd(), 'node_modules', '.bun'),
  ];

  for (const base of candidates) {
    if (!existsSync(base)) continue;
    for (const entry of require('node:fs').readdirSync(base) as string[]) {
      if (!entry.startsWith('@embedded-postgres+')) continue;
      const bin = join(base, entry, 'node_modules', '@embedded-postgres', 'windows-x64', 'native', 'bin');
      if (existsSync(join(bin, 'postgres.exe'))) return bin;
    }
  }

  throw new Error(
    'Could not locate the embedded Postgres binaries. Run `bun install` and `bun pm trust @embedded-postgres/windows-x64`.',
  );
}

function run(cmd: string, args: string[], cwd?: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolvePromise) => {
    const child = spawn(cmd, args, {
      cwd,
      env: { ...process.env, PATH: `${findBinDir()};${process.env.PATH}` },
      shell: false,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => resolvePromise({ code: code ?? 1, stdout, stderr }));
    child.on('error', () => resolvePromise({ code: 1, stdout, stderr: 'spawn failed' }));
  });
}

function bin(name: string): string {
  return join(findBinDir(), name);
}

async function isRunning(): Promise<boolean> {
  const result = await run(bin('pg_ctl.exe'), ['-D', dataDir, 'status']);
  return result.code === 0;
}

async function init(): Promise<void> {
  if (existsSync(join(dataDir, 'PG_VERSION'))) return;

  mkdirSync(dataDir, { recursive: true });
  mkdirSync(socketDir, { recursive: true });

  console.log('Initialising database cluster...');
  const result = await run(bin('initdb.exe'), [
    '-D', dataDir,
    '-U', DB_USER,
    '-A', 'trust',
    '--encoding=UTF8',
    '-E', 'UTF8',
  ]);

  if (result.code !== 0) {
    throw new Error(`initdb failed:\n${result.stderr}\n${result.stdout}`);
  }
}

async function start(): Promise<void> {
  if (await isRunning()) {
    console.log('Postgres is already running.');
    await ensureDatabase();
    return;
  }

  await init();

  console.log('Starting Postgres...');
  const result = await run(bin('pg_ctl.exe'), [
    '-D', dataDir,
    '-l', logFile,
    '-o', `-p ${PORT} -k "${socketDir}"`,
    '-w',
    'start',
  ]);

  if (result.code !== 0) {
    throw new Error(`pg_ctl start failed:\n${result.stderr}\n${result.stdout}`);
  }

  await ensureDatabase();

  console.log(`Postgres ready on localhost:${PORT} (database "${DB_NAME}")`);
}

// The embedded binary distribution ships only the server binaries
// (postgres, pg_ctl) — no client tools — so this uses the `pg` client that is
// already a dependency of @prisma/adapter-pg.
async function ensureDatabase(): Promise<void> {
  const { Client } = await import('pg');
  const client = new Client({
    host: 'localhost',
    port: PORT,
    user: DB_USER,
    database: 'postgres',
  });

  try {
    await client.connect();
    const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB_NAME]);
    if (existing.rowCount === 0) {
      await client.query(`CREATE DATABASE ${DB_NAME}`);
      console.log(`Created database "${DB_NAME}".`);
    }
  } catch (error) {
    console.warn(`Could not verify database: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function stop(): Promise<void> {
  if (!(await isRunning())) {
    console.log('Postgres is not running.');
    return;
  }
  const result = await run(bin('pg_ctl.exe'), ['-D', dataDir, '-m', 'fast', '-w', 'stop']);
  if (result.code !== 0) {
    throw new Error(`pg_ctl stop failed:\n${result.stderr}\n${result.stdout}`);
  }
  console.log('Postgres stopped.');
}

const command = process.argv[2] ?? 'start';

try {
  switch (command) {
    case 'start':
      await start();
      break;
    case 'stop':
      await stop();
      break;
    case 'status':
      console.log((await isRunning()) ? 'running' : 'stopped');
      break;
    default:
      console.error(`Unknown command: ${command}. Use start|stop|status.`);
      process.exit(1);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
