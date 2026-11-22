import { Mic, MicOff, PhoneOff, RotateCcw } from "lucide-react";
import companionAvatar from "../assets/figma/home-option2/home-mascot.png";
import "./ai-voice-call.css";

export type AiVoiceCallPhase = "idle" | "connecting" | "listening" | "thinking" | "speaking" | "paused" | "error";

export default function AiVoiceCallPage({
  locale,
  phase,
  status,
  transcript,
  error,
  muted,
  onToggleMicrophone,
  onRetry,
  onEnd,
}: {
  locale: "zh" | "en";
  phase: AiVoiceCallPhase;
  status: string;
  transcript: string;
  error: string | null;
  muted: boolean;
  onToggleMicrophone: () => void;
  onRetry: () => void;
  onEnd: () => void;
}) {
  const visibleTranscript = transcript.length > 34 ? `${transcript.slice(0, 34)}…` : transcript;
  return <section
    className={`ai-voice-call-page phase-${phase}`}
    role="dialog"
    aria-modal="true"
    aria-label={locale === "zh" ? "和瓦咪儿语音聊天" : "Voice chat with Wamier"}
    data-voice-call-phase={phase}
  >
    <header className="voice-call-page-header">
      <strong>{locale === "zh" ? "瓦咪儿" : "Wamier"}</strong>
    </header>

    <div className="voice-call-visual" aria-hidden="true">
      <span className="voice-call-aura aura-one" />
      <span className="voice-call-aura aura-two" />
      <span className="voice-call-aura aura-three" />
      <div className="voice-call-companion">
        <img src={companionAvatar} alt="" />
      </div>
    </div>

    <div className="voice-call-live-copy" aria-live="polite" aria-atomic="true">
      <strong>{status}</strong>
      {phase === "listening" && visibleTranscript && <span>{visibleTranscript}</span>}
      {error && <span className="voice-call-error">{error}</span>}
      {phase === "error" && <button type="button" onClick={onRetry}><RotateCcw size={17} aria-hidden="true" />{locale === "zh" ? "重试" : "Retry"}</button>}
    </div>

    <footer className="voice-call-controls">
      <button
        className={muted ? "voice-call-microphone is-muted" : "voice-call-microphone"}
        type="button"
        aria-pressed={muted}
        aria-label={locale === "zh" ? (muted ? "打开麦克风" : "关闭麦克风") : (muted ? "Turn microphone on" : "Mute microphone")}
        onClick={onToggleMicrophone}
      >
        {muted ? <MicOff size={24} aria-hidden="true" /> : <Mic size={24} aria-hidden="true" />}
      </button>
      <button className="voice-call-end" type="button" onClick={onEnd} aria-label={locale === "zh" ? "结束通话" : "End call"}>
        <PhoneOff size={25} aria-hidden="true" />
      </button>
    </footer>
  </section>;
}
