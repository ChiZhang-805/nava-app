import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { registerHooks, stripTypeScriptTypes } from "node:module";

const listeners = new Map();
let cancelled = 0;
globalThis.nativeSpeechAvailable = true;
globalThis.nativeSpeechTestPlugin = {
  async addListener(event, callback) { listeners.set(event, callback); return { remove: async () => { listeners.delete(event); } }; },
  async startListening() { return { listening: true }; },
  async stopListening() {},
  async cancelListening() { cancelled++; },
};
registerHooks({ resolve(specifier, context, next) {
  if (specifier === "@capacitor/core") return { url: `data:text/javascript,${encodeURIComponent('export const Capacitor = {isNativePlatform:()=>true,isPluginAvailable:()=>globalThis.nativeSpeechAvailable}; export const registerPlugin=()=>globalThis.nativeSpeechTestPlugin;')}`, shortCircuit: true };
  return next(specifier, context);
} });
const source = stripTypeScriptTypes(await readFile(new URL("../src/services/voice.ts", import.meta.url), "utf8"), { mode: "transform" });
const { startVoiceInput } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);

test("native speech error stops the microphone and removes listeners without waiting for state=false", async () => {
  let ended = 0, errors = 0, transcripts = 0;
  const session = await startVoiceInput({ locale: "zh", onTranscript: () => transcripts++, onError: () => errors++, onEnd: () => ended++ });
  const lateTranscript = listeners.get("speechResult");
  listeners.get("speechError")({ code: "audio-capture", message: "device lost" });
  lateTranscript({ transcript: "stale", isFinal: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(errors, 1);
  assert.equal(ended, 1);
  assert.equal(transcripts, 0);
  assert.equal(cancelled, 1);
  assert.equal(listeners.size, 0);
  await session.cancel();
  assert.equal(cancelled, 1);
});

test("native platforms without the speech bridge use browser recognition only when available", async () => {
  globalThis.nativeSpeechAvailable = false;
  let started = 0, stopped = 0, ended = 0;
  const previousWindow = globalThis.window;
  const nativeCancelled = cancelled;
  globalThis.window = { SpeechRecognition: class {
    start() { started++; }
    abort() { stopped++; }
  } };
  try {
    const session = await startVoiceInput({ locale: "zh", onTranscript() {}, onError() {}, onEnd() { ended++; } });
    await session.cancel();
    assert.equal(started, 1);
    assert.equal(stopped, 1);
    assert.equal(ended, 1);
    assert.equal(cancelled, nativeCancelled);
    assert.equal(listeners.size, 0);
    globalThis.window = {};
    await assert.rejects(startVoiceInput({ locale: "zh", onTranscript() {}, onError() {}, onEnd() {} }), { code: "voice_unavailable" });
  } finally { globalThis.window = previousWindow; globalThis.nativeSpeechAvailable = true; }
});
