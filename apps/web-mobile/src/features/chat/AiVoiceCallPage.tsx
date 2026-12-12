import { Captions, Mic, Pause, PhoneOff, RotateCcw, Trash2, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import MoreMenu from "../../components/MoreMenu";
import companionAvatar from "../../assets/figma/home-option2/home-mascot.png";
import "./ai-voice-call.css";

export type AiVoiceCallPhase = "idle" | "connecting" | "listening" | "thinking" | "speaking" | "paused" | "error";
export type VoiceCallTurn = { id: string; role: "user" | "assistant"; text: string; streaming?: boolean };

export default function AiVoiceCallPage({
  locale,
  phase,
  transcript,
  turns,
  error,
  muted,
  speechEnabled,
  onToggleSpeech,
  onToggleMicrophone,
  onClearTranscript,
  onRetry,
  onEnd,
}: {
  locale: "zh" | "en";
  phase: AiVoiceCallPhase;
  transcript: string;
  turns: VoiceCallTurn[];
  error: string | null;
  muted: boolean;
  speechEnabled: boolean;
  onToggleSpeech?: () => void;
  onToggleMicrophone: () => void;
  onClearTranscript: () => void;
  onRetry: () => void;
  onEnd: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [largeCaptions, setLargeCaptions] = useState(false);
  const transcriptList = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);

  useEffect(() => {
    if (!followLatest.current) return;
    const list = transcriptList.current;
    // Streaming adds text faster than a smooth scroll can finish. Move directly
    // so the resulting scroll event sees the bottom, not an intermediate frame.
    if (list) list.scrollTo({ top: list.scrollHeight, behavior: "instant" });
  }, [phase, transcript, turns]);

  return <section
    className={`ai-voice-call-page phase-${phase}`}
    role="dialog"
    aria-modal="true"
    aria-label={locale === "zh" ? "和瓦咪儿语音聊天" : "Voice chat with Wamier"}
    data-voice-call-phase={phase}
    data-caption-size={largeCaptions ? "large" : "standard"}
  >
    <header className="voice-call-page-header">
      <strong>{locale === "zh" ? "瓦咪儿" : "Wamier"}</strong>
      <MoreMenu open={menuOpen} onOpenChange={setMenuOpen} label={locale === "zh" ? "语音聊天设置" : "Voice chat settings"} buttonClassName="voice-call-more">
        <button type="button" onClick={() => setLargeCaptions((value) => !value)}><Captions aria-hidden="true" /><span>{locale === "zh" ? "字幕大小" : "Caption size"}</span><small>{largeCaptions ? (locale === "zh" ? "较大" : "Large") : (locale === "zh" ? "标准" : "Standard")}</small></button>
        {onToggleSpeech && <button type="button" onClick={onToggleSpeech}>{speechEnabled ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}<span>{locale === "zh" ? (speechEnabled ? "关闭朗读" : "开启朗读") : (speechEnabled ? "Turn off read aloud" : "Turn on read aloud")}</span></button>}
        <button type="button" disabled={turns.length === 0 && !transcript} onClick={onClearTranscript}><Trash2 aria-hidden="true" /><span>{locale === "zh" ? "清空本次字幕" : "Clear call captions"}</span></button>
      </MoreMenu>
    </header>

    <div className="voice-call-visual" aria-hidden="true">
      <span className="voice-call-aura aura-one" />
      <span className="voice-call-aura aura-two" />
      <span className="voice-call-aura aura-three" />
      <div className="voice-call-companion"><img src={companionAvatar} alt="" /></div>
    </div>

    <div
      className="voice-call-transcript"
      ref={transcriptList}
      aria-live="polite"
      aria-label={locale === "zh" ? "实时通话字幕" : "Live call captions"}
      onScroll={(event) => {
        const list = event.currentTarget;
        followLatest.current = list.scrollHeight - list.scrollTop - list.clientHeight < 32;
      }}
    >
      {turns.map((turn) => turn.text && <p className={`voice-call-bubble is-${turn.role}`} data-streaming={turn.streaming ? "true" : "false"} key={turn.id}>{turn.text}</p>)}
      {phase === "listening" && transcript && <p className="voice-call-bubble is-user is-live">{transcript}</p>}
      {error && <div className="voice-call-recovery"><p role="alert">{error}</p><button type="button" onClick={onRetry}><RotateCcw size={17} aria-hidden="true" />{locale === "zh" ? "重试" : "Retry"}</button></div>}
    </div>

    <footer className="voice-call-controls">
      <button className="voice-call-input" type="button" aria-pressed={!muted} onClick={() => { if (muted) onToggleMicrophone(); }} aria-label={locale === "zh" ? (muted ? "继续语音输入" : "正在语音输入") : (muted ? "Resume voice input" : "Voice input active")}><Mic size={28} aria-hidden="true" /></button>
      <button className="voice-call-pause" type="button" disabled={muted} onClick={onToggleMicrophone} aria-label={locale === "zh" ? "暂停语音输入" : "Pause voice input"}><Pause size={28} aria-hidden="true" /></button>
      <button className="voice-call-end" type="button" onClick={onEnd} aria-label={locale === "zh" ? "结束通话" : "End call"}><PhoneOff size={29} aria-hidden="true" /></button>
    </footer>
  </section>;
}
