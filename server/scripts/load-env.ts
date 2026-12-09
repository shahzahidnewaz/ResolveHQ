import path, { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

const scriptDir = dirname(fileURLToPath(import.meta.url));

export const SERVER_ROOT = path.resolve(scriptDir, '..');
export const REPO_ROOT = path.resolve(SERVER_ROOT, '..');

config({ path: path.join(SERVER_ROOT, '.env'), quiet: true });
