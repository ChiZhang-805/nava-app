import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import test from 'node:test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = file => readFileSync(path.join(root, file), 'utf8');
const parity = JSON.parse(read('contracts/feature-specs/platform-feature-parity.json'));
const visual = JSON.parse(read('contracts/feature-specs/platform-visual-baseline.json'));

function assertSource(file) {
  assert.equal(typeof file, 'string');
  const resolved = path.resolve(root, file);
  assert.ok(resolved.startsWith(root), `source escapes repository: ${file}`);
  assert.ok(existsSync(resolved), `missing implementation/evidence source: ${file}`);
}

test('parity inventory resolves real sources and separates implementation from native acceptance', () => {
  const features = new Set();
  const apis = new Set(parity.apiContracts.map(api => api.id));
  const components = new Set(visual.components.map(component => component.id));
  for (const feature of parity.features) {
    assert.ok(!features.has(feature.id), `duplicate feature ${feature.id}`);
    features.add(feature.id);
    assert.ok(feature.requiredStates.length >= 3, feature.id);
    assert.ok(feature.interactions.length > 0, feature.id);
    assert.ok(feature.errorHandling.length > 0, feature.id);
    feature.referenceSources.forEach(assertSource);
    feature.apiContracts.forEach(id => assert.ok(apis.has(id), `unknown API ${id}`));
    assert.ok(components.has(feature.visualContract), feature.id);
    assert.deepEqual(Object.keys(feature.platforms).sort(), [...parity.platformKeys].sort());
    for (const [platform, coverage] of Object.entries(feature.platforms)) {
      assert.ok(Object.hasOwn(parity.stateDefinitions, coverage.state), `${feature.id}/${platform}`);
      coverage.sourcePaths.forEach(assertSource);
      assert.ok(Array.isArray(coverage.limitations));
      assert.ok(coverage.verification);
      // Runtime acceptance must not be inferred from source, compiler or fixtures.
      if (coverage.verification.visual === 'accepted') {
        assert.ok(coverage.nativeScreenshotManifest, `missing rendered evidence ${feature.id}/${platform}`);
        assertSource(coverage.nativeScreenshotManifest);
      }
      if (coverage.state === 'not-implemented' || coverage.state === 'skeleton-only') {
        assert.notEqual(coverage.verification.device, 'accepted');
        assert.notEqual(coverage.verification.visual, 'accepted');
      }
    }
  }
  for (const id of ['home','auth-password','auth-otp','journal-list-detail','weekly-report','ai-text','ai-images','ai-voice','focus-timer','growth-todos','wardrobe','shop','notifications','health-sync','watch']) assert.ok(features.has(id), id);
});

test('six record field contracts match the executing journal catalogue, including required values', () => {
  const context = vm.createContext({ __fluffyModules: {}, Intl, Date });
  for (const file of ['model.js', 'sleep-time.js', 'catalog.js']) {
    vm.runInContext(read(`apps/web-mobile/public/journal/js/${file}`), context, { filename: file });
  }
  const catalogue = context.__fluffyModules['catalog.js'];
  assert.deepEqual(Object.keys(catalogue.CATEGORIES).sort(), [...parity.invariants.journalCategories].sort());
  for (const [id, category] of Object.entries(catalogue.CATEGORIES)) {
    const contract = parity.features.find(feature => feature.journalCategory === id);
    assert.ok(contract, id);
    assert.deepEqual(Array.from(category.fields.filter(field => field.required), field => field.key).sort(), [...contract.requiredFields].sort());
    for (const field of category.fields) assert.ok(contract.dataFields.includes(field.key), `${id}.${field.key} missing from platform contract`);
  }
  // These inputs guard portability defects: unknown numeric values, cross-day
  // sleep, zero focus duration and independent user-confirmation fields.
  const meal = catalogue.validate('food', { foods: '米饭', calories: '', protein: '0' });
  assert.equal(meal.ok, true);
  assert.equal(meal.value.calories, null);
  assert.equal(meal.value.protein, 0);
  assert.equal(catalogue.validate('focus', { task: '阅读', durationMinutes: 0 }).ok, false);
  const sleep = catalogue.validate('sleep', { bedtime: '23:30', wakeTime: '07:00' }, true, { recordDate: '2026-11-26' });
  assert.equal(sleep.ok, true);
  assert.equal(sleep.value.bedDate, '2026-11-25');
  assert.equal(sleep.value.wakeDate, '2026-11-26');
  assert.equal(sleep.value.hours, 7.5);
});

test('API inventory names current Edge Functions and actual client operations', () => {
  const seen = new Set();
  for (const api of parity.apiContracts) {
    assert.ok(!seen.has(api.id), api.id);
    seen.add(api.id);
    api.sourcePaths.forEach(assertSource);
    if (api.kind === 'edge') {
      for (const name of api.operations) assertSource(`backend/supabase/functions/${name}/index.ts`);
    } else if (['postgrest', 'postgrest-and-rpc', 'rpc', 'storage'].includes(api.kind)) {
      const implementation = api.sourcePaths.map(read).join('\n');
      for (const operation of api.operations) assert.ok(implementation.includes(operation), `unsupported API claim ${api.id}/${operation}`);
    }
  }
  assert.equal(parity.invariants.canonicalSupabaseProject, 'wxteapvwagvhhtrjrbim');
  assert.equal(parity.invariants.saveRpcFallbackOnlyCode, 'PGRST202');
  const fallback = read('apps/web-mobile/src/services/growthRewardContract.ts');
  assert.match(fallback, /error\?\.code === "PGRST202"/);
});

test('visual contract uses current brand colors and existing component/capture sources', () => {
  const tokens = JSON.parse(read(visual.tokensSource));
  assertSource(visual.assetsSource);
  for (const [key, token] of Object.entries({ ink:'ink', muted:'muted', accent:'accent', accent2:'accent2', surface:'surface', calendar:'calendarBackground', paper:'paper' })) {
    assert.equal(visual.colors[key], tokens.defaultSkin[token], key);
  }
  for (const asset of [visual.assets.home, visual.assets.mascot, visual.assets.background, ...Object.values(visual.assets.icons)]) assertSource(asset);
  const unique = new Set();
  for (const component of visual.components) {
    assert.ok(!unique.has(component.id), component.id);
    unique.add(component.id);
    component.sourcePaths.forEach(assertSource);
    const script = /^node ([^ ]+)/.exec(component.baselineCommand)?.[1];
    if (script) assertSource(script);
    assert.ok(component.acceptance.length >= 2, component.id);
    assert.ok(component.requiredStates.length >= 3, component.id);
  }
  const dock = visual.geometry.navigation;
  assert.equal(dock.selectionAspectRatio, 1);
  assert.equal(dock.selectionCopies, 1);
  assert.ok(dock.ordinaryDiameter.min >= visual.geometry.minimumTapSize);
  assert.ok(dock.centralClearance >= 4);
  assert.equal(visual.evidenceProtocol.browserEvidenceProvesNativeParity, false);
  assert.equal(visual.evidenceProtocol.staticAssetMatchProvesRenderedParity, false);
  assert.ok(visual.geometry.fontScales.includes(2));
  assert.ok(visual.geometry.safeAreaFixtures.some(inset => inset.top > 0 && inset.bottom > 0));
});

test('default iOS production route remains distinct from partial SwiftUI migration', () => {
  const plist = read('apps/ios/App/App/Info.plist');
  assert.match(plist, /<key>NavaNativeUIEnabled<\/key>\s*<false\s*\/>/);
  const auth = parity.features.find(feature => feature.id === 'auth-otp');
  assert.equal(auth.platforms.iosNative.state, 'skeleton-only');
  assert.equal(auth.platforms.iosWeb.state, 'implemented-source');
  parity.knownBaselineGaps.forEach(gap => gap.paths.forEach(assertSource));
});
