import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const platform=fileURLToPath(new URL('../',import.meta.url));
const read=path=>fs.readFileSync(new URL(`../${path}`,import.meta.url),'utf8');
test('real Stage project has launchable entry, page resources and internet-only permission',()=>{
  const module=JSON.parse(read('entry/src/main/module.json5')).module;
  assert.equal(module.mainElement,'EntryAbility');assert.equal(module.abilities[0].srcEntry,'./ets/entryability/EntryAbility.ets');
  assert.deepEqual(module.requestPermissions,[{name:'ohos.permission.INTERNET'}]);
  assert.deepEqual(JSON.parse(read('entry/src/main/resources/base/profile/main_pages.json')).src,['pages/Index']);
  assert.ok(fs.existsSync(`${platform}/entry/src/main/ets/pages/Index.ets`));
  assert.equal(JSON.parse(read('build-profile.json5')).app.products[0].compatibleSdkVersion,'5.0.0(12)');
});
test('actual UI keeps confirmed nav proportions, uses original resources and transparent menu',()=>{
  const source=read('entry/src/main/ets/pages/Index.ets');const theme=read('entry/src/main/ets/design/NavaTheme.ets');
  for(const pair of ['tabSize: number = 52','tabIcon: number = 24','tabLabel: number = 11','tabGap: number = 5','assistantSize: number = 80'])assert.ok(theme.includes(pair));
  assert.match(source,/\.width\(this\.tabSize\(\)\)\.height\(this\.tabSize\(\)\)/);
  assert.match(source,/Button\('···'\)[\s\S]{0,100}backgroundColor\(Color.Transparent\)/);
  for(const title of ['首页','报告','成长','我的'])assert.ok(source.includes(`'${title}'`));
  assert.ok(source.includes('.width(\'42%\').height(\'42%\')'));
  assert.ok(source.includes('expandSafeArea([SafeAreaType.SYSTEM]'));assert.ok(source.includes('.layoutWeight(1)'));
});
test('compact navigation budget reserves at least four pixels between the actual circular controls',()=>{
  for(const width of [320,340,359,360,375,390,430]) {
    const ordinary=width<360?50:52,central=width<360?76:80;
    const available=width-24;
    const gap=(available-4*ordinary-central)/4;
    assert.ok(gap>=4,`${width}px gap ${gap}px`);
  }
  const source=read('entry/src/main/ets/pages/Index.ets');
  assert.ok(source.includes('this.viewportWidth < 360 ? 50'));
  assert.ok(source.includes('this.viewportWidth < 360 ? 76'));
  assert.ok(source.includes('padding({ left: 12, right: 12 })'));
});
test('native transport releases each request, disables cache and bounds network waits',()=>{
  const source=read('entry/src/main/ets/network/HarmonyTransport.ets');
  assert.ok(source.includes('http.createHttp()'));assert.ok(source.includes('finally { task.destroy(); }'));
  assert.ok(source.includes('usingCache: false'));assert.ok(source.includes('connectTimeout: 10000, readTimeout: 20000'));
  assert.ok(!source.includes('console.'));
});
