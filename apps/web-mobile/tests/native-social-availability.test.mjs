import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { registerHooks, stripTypeScriptTypes } from 'node:module';

globalThis.nativeAuthAvailability = new Set();
let calls = 0;
globalThis.nativeAuthFixture = {
  async signIn() { calls++; return { identityToken: 'fixture', user: 'fixture-user' }; },
  async start() { calls++; return { callbackUrl: 'nava://auth/callback' }; },
};
registerHooks({ resolve(specifier, context, next) {
  if (specifier === '@capacitor/core') return { url: `data:text/javascript,${encodeURIComponent('export const Capacitor={isPluginAvailable:name=>globalThis.nativeAuthAvailability.has(name)}; export const registerPlugin=()=>globalThis.nativeAuthFixture;')}`, shortCircuit: true };
  return next(specifier, context);
} });
const source = stripTypeScriptTypes(await readFile(new URL('../src/services/nativeSocialAuth.ts', import.meta.url), 'utf8'), { mode: 'transform' });
const auth = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

test('missing native auth bridges surface the existing unavailable error without invoking an unimplemented plugin', async () => {
  await assert.rejects(auth.requestNativeAppleCredential(), { code: 'SOCIAL_PROVIDER_UNAVAILABLE' });
  await assert.rejects(auth.openNativeSocialAuth('https://example.invalid'), { code: 'SOCIAL_PROVIDER_UNAVAILABLE' });
  assert.equal(calls, 0);
  globalThis.nativeAuthAvailability.add('NavaAppleSignIn');
  assert.equal((await auth.requestNativeAppleCredential()).user, 'fixture-user');
  await assert.rejects(auth.openNativeSocialAuth('https://example.invalid'), { code: 'SOCIAL_PROVIDER_UNAVAILABLE' });
  globalThis.nativeAuthAvailability.add('NavaExternalAuth');
  assert.equal(await auth.openNativeSocialAuth('https://example.invalid'), 'nava://auth/callback');
  assert.equal(calls, 2);
});
