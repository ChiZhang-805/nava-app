import assert from "node:assert/strict";
import test from "node:test";
import {
  hasRecognizedInterruptionText,
  isRecognizedInterruptionCandidate,
  voiceInterruptionThresholdDb,
} from "../src/services/voiceInterruption.ts";

test("voice interruption threshold follows the previous user level within safe bounds", () => {
  assert.equal(voiceInterruptionThresholdDb(null), -38);
  assert.equal(voiceInterruptionThresholdDb(-20), -32);
  assert.equal(voiceInterruptionThresholdDb(-8), -24);
  assert.equal(voiceInterruptionThresholdDb(-36), -42);
});

test("barge-in requires recognized language and conversational volume", () => {
  assert.equal(hasRecognizedInterruptionText("停一下", "zh"), true);
  assert.equal(hasRecognizedInterruptionText("嗯", "zh"), false);
  assert.equal(isRecognizedInterruptionCandidate({
    transcript: "停一下",
    locale: "zh",
    peakDb: -29,
    referenceDb: -20,
    assistantText: "我们继续看看今天的睡眠记录",
  }), true);
  assert.equal(isRecognizedInterruptionCandidate({
    transcript: "停一下",
    locale: "zh",
    peakDb: -39,
    referenceDb: -20,
    assistantText: "我们继续看看今天的睡眠记录",
  }), false);
});

test("assistant speaker echo is not treated as a user interruption", () => {
  assert.equal(isRecognizedInterruptionCandidate({
    transcript: "今天的睡眠记录",
    locale: "zh",
    peakDb: -25,
    referenceDb: -20,
    assistantText: "我们继续看看今天的睡眠记录是否完整",
  }), false);
});
