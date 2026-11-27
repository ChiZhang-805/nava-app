import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../../', import.meta.url));

function jsonFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const target = path.join(directory, entry.name);
    return entry.isDirectory() ? jsonFiles(target) : entry.name.endsWith('.json') ? [target] : [];
  });
}

// Contracts are shared by independent clients; a stale source link can silently
// make an unimplemented feature appear to have implementation evidence.
test('contract and brand repository references resolve to current source files', () => {
  const missing = [];
  function inspect(value, file, location = '$') {
    if (typeof value === 'string' && /^(apps|backend|brand|contracts|docs|tests|tools)\/[\w/.,@ -]+$/.test(value)) {
      if (!existsSync(path.join(root, value))) missing.push(`${path.relative(root, file)} ${location}: ${value}`);
    } else if (Array.isArray(value)) {
      value.forEach((child, index) => inspect(child, file, `${location}[${index}]`));
    } else if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) inspect(child, file, `${location}.${key}`);
    }
  }
  for (const directory of ['contracts', 'brand']) {
    for (const file of jsonFiles(path.join(root, directory))) inspect(JSON.parse(readFileSync(file, 'utf8')), file);
  }
  assert.deepEqual(missing, [], `Broken implementation evidence:\n${missing.join('\n')}`);
});
