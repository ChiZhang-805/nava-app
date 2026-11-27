import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const platform = fileURLToPath(new URL('../', import.meta.url));
const root = path.resolve(platform, '../..');
const media = 'entry/src/main/resources/base/media';
const assets = [
  ['apps/web-mobile/src/assets/figma/auth-texture.jpg', `${media}/texture.jpg`],
  ['apps/web-mobile/src/assets/figma/home-option2/home-scene.png', `${media}/home_scene.png`],
  ['apps/web-mobile/src/assets/figma/home-option2/home-idle-poster.webp', `${media}/mascot.webp`],
  ['apps/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', `${media}/app_icon.png`],
  ['apps/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', 'AppScope/resources/base/media/app_icon.png'],
  ...[['home-glyph','home'],['record','report'],['chat','chat'],['tasks','growth'],['profile','profile']].map(([source,target]) => [`apps/web-mobile/src/assets/figma/option-two-icons/${source}.svg`, `${media}/nav_${target}.svg`]),
  ...[['mood','mood'],['face','face'],['focus','focus'],['sleep','sleep'],['exercise','sport'],['diet','food']].map(([source,target]) => [`apps/web-mobile/src/assets/figma/option-two-icons/${source}.svg`, `entry/src/main/resources/rawfile/modules/${target}.svg`]),
];
const check = process.argv.includes('--check');
const receipt = assets.map(([source, target]) => {
  const original = fs.readFileSync(path.join(root, source));
  const destination = path.resolve(platform, target);
  if (!destination.startsWith(platform)) throw Error('Invalid resource destination');
  if (check) {
    if (!fs.existsSync(destination) || !original.equals(fs.readFileSync(destination))) throw Error(`Resource differs: ${target}; run npm --workspace @nava/huawei run prepare`);
  } else { fs.mkdirSync(path.dirname(destination), { recursive: true }); fs.writeFileSync(destination, original); }
  return { source, target, sha256: createHash('sha256').update(original).digest('hex') };
});
if (!check) {
  const env = Object.fromEntries(fs.readFileSync(path.join(root,'apps/web-mobile/.env.native'),'utf8').split(/\r?\n/).filter(line => /^VITE_/.test(line)).map(line => {const i=line.indexOf('=');return [line.slice(0,i),line.slice(i+1).trim().replace(/^['"]|['"]$/g,'')];}));
  const url = env.VITE_SUPABASE_URL;
  const anonKey = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY;
  if (url !== 'https://wxteapvwagvhhtrjrbim.supabase.co' || !anonKey) throw Error('Missing canonical public Supabase configuration');
  if (!anonKey.startsWith('sb_publishable_')) {
    const claims = JSON.parse(Buffer.from(anonKey.split('.')[1] || '', 'base64url').toString());
    if (claims.role !== 'anon') throw Error('Only public anon/publishable keys may enter the client');
  }
  const generated = path.join(platform,'entry/src/main/ets/generated');
  fs.mkdirSync(generated,{recursive:true});
  fs.writeFileSync(path.join(generated,'PublicConfiguration.ets'),`// Generated public configuration only; never provider/service-role keys.\nimport { PublicConfiguration } from '../domain/Models';\nexport const publicConfiguration: PublicConfiguration = ${JSON.stringify({url,anonKey})};\n`);
}
const evidence = path.join(platform, 'build');
fs.mkdirSync(evidence, { recursive: true });
fs.writeFileSync(path.join(evidence, 'brand-resources.json'), JSON.stringify({ resources: receipt, copiedWithoutModification: true, nativeScreenshotVerified: false }, null, 2));
console.log(JSON.stringify({ resources: receipt.length, byteIdentical: true, publicConfigurationGenerated: !check }));
