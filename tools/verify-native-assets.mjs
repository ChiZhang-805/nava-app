import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
for (const folder of ['apps/android/native', 'apps/xiaomi']) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, folder, 'brand-resources.json'), 'utf8'));
  for (const asset of manifest) {
    const source = path.resolve(root, asset.source);
    const output = path.resolve(root, folder, 'app/src/main/res', asset.mode === 'byte-copy' ? 'drawable-nodpi' : 'drawable', asset.resource);
    if (!source.startsWith(root) || !output.startsWith(root)) throw Error('Asset path escapes repository');
    if (sha(source) !== asset.sha256) throw Error(`${asset.source}: approved source changed; review native copies`);
    if (sha(output) !== (asset.outputSha256 || asset.sha256)) throw Error(`${folder}/${asset.resource}: native resource differs from approved conversion`);
  }
  console.log(`${folder}: ${manifest.length} brand assets verified`);
}
