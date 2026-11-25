const HAN_CHARACTER = /\p{Script=Han}/gu;
const WORD_CHARACTER = /[\p{L}\p{N}]+/gu;

function compactSpeech(value: string) {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .trim();
}

export function voiceInterruptionThresholdDb(referenceDb: number | null) {
  if (referenceDb == null || !Number.isFinite(referenceDb)) return -38;
  // Permit normal conversational variation without letting quiet room noise
  // interrupt the assistant. The clamp also avoids unusable thresholds after
  // an unusually loud or unusually quiet first turn.
  return Math.min(-24, Math.max(-42, referenceDb - 12));
}

export function hasRecognizedInterruptionText(transcript: string, locale: "zh" | "en") {
  if (locale === "zh") return (transcript.match(HAN_CHARACTER) ?? []).length >= 2;
  return (transcript.match(WORD_CHARACTER) ?? []).length >= 2;
}

export function isRecognizedInterruptionCandidate({
  transcript,
  locale,
  peakDb,
  referenceDb,
  assistantText,
}: {
  transcript: string;
  locale: "zh" | "en";
  peakDb: number | null;
  referenceDb: number | null;
  assistantText: string;
}) {
  if (!hasRecognizedInterruptionText(transcript, locale)) return false;
  if (peakDb != null && Number.isFinite(peakDb) && peakDb < voiceInterruptionThresholdDb(referenceDb)) return false;

  const recognized = compactSpeech(transcript);
  const assistant = compactSpeech(assistantText);
  // Voice processing removes most speaker echo, while this final check keeps a
  // verbatim fragment of the assistant's own sentence from becoming a barge-in.
  if (assistant && recognized.length >= 4 && assistant.includes(recognized)) return false;
  return true;
}
