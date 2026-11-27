import { createServer as createViteServer } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export * from 'vite';
const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
const mobileWebRoot = path.join(repositoryRoot, 'apps/web-mobile');

// Existing review tools also use repositoryRoot for fixtures and evidence. Only
// the Vite document root changes; preserve explicitly requested external roots.
export function createServer(options = {}) {
  const suppliedRoot = options.root ? path.resolve(options.root) : repositoryRoot;
  const root = path.resolve(suppliedRoot) === path.resolve(repositoryRoot) ? mobileWebRoot : suppliedRoot;
  return createViteServer({ ...options, root });
}
