import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const platform = fileURLToPath(new URL('../', import.meta.url));
const lookup = (name) => {
  const result=spawnSync(process.platform === 'win32'?'where.exe':'which',[name],{encoding:'utf8',windowsHide:true});
  return result.status === 0 ? result.stdout.trim().split(/\r?\n/)[0] : '';
};
const sdk = process.env.DEVECO_SDK_HOME || '';
const runner = process.env.HVIGOR_PATH || lookup('hvigorw') || lookup('hvigor');
const found = { sdk: !!sdk && fs.existsSync(sdk), hvigor: !!runner && fs.existsSync(runner), source: fs.existsSync(path.join(platform,'entry/src/main/ets/entryability/EntryAbility.ets')) };
console.log(JSON.stringify({ platform:'huawei', checks:found, nativeBuildVerified:false }));
if(process.argv.includes('--doctor'))process.exit(0);
if (!found.sdk || !found.hvigor) {
  console.error('HarmonyOS build unavailable: install DevEco Studio with HarmonyOS 5.0.0 / API 12 support, set DEVECO_SDK_HOME and HVIGOR_PATH to its SDK and Hvigor launcher, then run npm --workspace @nava/huawei run build. No HAP was created. Signing and device acceptance remain separate.');
  process.exit(2);
}
const prepare=spawnSync(process.execPath,[path.join(platform,'tools/prepare.mjs')],{cwd:platform,stdio:'inherit',windowsHide:true});
if(prepare.status!==0)process.exit(prepare.status || 1);
const args=['--mode','module','-p','product=default','-p','module=entry@default','assembleHap','--no-daemon'];
// The local SDK owns Hvigor. No downloaded or invented wrapper is checked into NAVA.
let result;
if (/\.c?js$/i.test(runner)) result=spawnSync(process.execPath,[runner,...args],{cwd:platform,stdio:'inherit',windowsHide:true});
else if(process.platform==='win32' && /\.(bat|cmd)$/i.test(runner)) {
  if(/["\r\n&|<>]/.test(runner))throw Error('Invalid launcher path');
  result=spawnSync('cmd.exe',['/d','/s','/c',`""${runner}" ${args.join(' ')}"`],{cwd:platform,stdio:'inherit',windowsHide:true});
} else result=spawnSync(runner,args,{cwd:platform,stdio:'inherit',windowsHide:true});
if(result.error)console.error(`Hvigor launch failed: ${result.error.code}`);
process.exit(result.status ?? 1);
