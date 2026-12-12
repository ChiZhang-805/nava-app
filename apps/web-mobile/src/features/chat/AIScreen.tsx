import { sumFoodItemNutrition } from "../../services/dietPortion";
import type { User } from "@supabase/supabase-js";
import { Camera, Check, FileText, Image as ImageIcon, LoaderCircle, Mic, Pencil, Plus, SendHorizontal, Smile, X } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import companionAvatar from "../../assets/figma/home-option2/home-mascot.png";
import { Fragment, FormEvent, useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useLocale } from "../../i18n";
import PageSkeleton from "../../components/PageSkeleton";
import ConversationHistoryCalendar from "./ConversationHistoryCalendar";
import AiVoiceCallPage, { type AiVoiceCallPhase, type VoiceCallTurn } from "./AiVoiceCallPage";
import CameraCapture from "../../components/CameraCapture";
import ChatStickerPicker from "../../components/ChatStickerPicker";
import { chatStickerLabel, encodeChatSticker, getChatSticker, type ChatSticker } from "../../services/chatStickers";
import { chatMessageParts, spokenAssistantMessage } from "../../services/chatMessagePresentation";
import NutritionStructuredConfirmation from "../../components/NutritionStructuredConfirmation";
import PhotoInput from "../../components/PhotoInput";
import { usePreviewActivity } from "../../hooks/usePreviewActivity";
import { useChatReplyReveal } from "../../hooks/useChatReplyReveal";
import { createConversationGreeting, deleteConversationMessages, generateConversationTitle, loadConversation, sendAiMessage } from "../../services/ai";
import type { AiProcessingStep } from "../../services/aiProcessing";
import { createStreamingAiSpeaker, isAiSpeechSupported, resolveAiSpeechStyle, type StreamingAiSpeaker } from "../../services/aiSpeech";
import { todayISO } from "../../services/date";
import { analyzeDietPhoto } from "../../services/media";
import { analyzeChatImages } from "../../services/chatImages";
import { CHAT_IMAGE_MAX_COUNT, chatFoodImageIds } from "../../../../../backend/supabase/functions/_shared/chat-image-contract.ts";
import { loadOnboardingStatus } from "../../services/onboarding";
import { loadProfile, type UserProfile } from "../../services/profile";
import { startVoiceInput, type VoiceInputError, type VoiceInputSession } from "../../services/voice";
import { voiceEndpointDelayMs } from "../../services/voiceEndpoint";
import { isRecognizedInterruptionCandidate } from "../../services/voiceInterruption";
import { confirmStructuredEntry, parseStructuredEntry, type StructuredEntry } from "../../services/structuredEntry";
import { applyPhotoNutritionCorrection, updateStructuredEntryField } from "../../services/structuredEntryParser";
import type { ChatMessage, DietExtractResult } from "../../types";
import { isDemoMode } from "../../services/demo";
import { deleteConversationArchive, loadConversationArchive, loadConversationArchives, saveConversationArchive, type ConversationArchive } from "../../services/userCloudState";
import { buildChatDocumentRequest, chatAttachmentAccept, isChatImageFile, readChatDocument, validateChatImage, type PendingChatDocument } from "../../services/chatAttachments";
import {
  conversationArchiveId,
  conversationDayKey,
  mergeConversationSnapshots,
  normalizeGeneratedConversationTitle,
  conversationNeedsDailyRollover,
  fallbackConversationTitle,
  type ConversationSnapshot,
} from "../../services/aiConversationSessions";

import { createConversationWriteQueue } from "../../services/aiConversationPersistence";
import { formatChatTimeMarker, startsChatTimeGroup, startsChatTimeGroupAfter } from "../../services/chatTimeGroups";
import { AiStreamInterruptedError } from "../../services/aiStream";
import "./chat-layout.css";

export type AiCommand = {
  id: number;
  type: "new" | "history" | "history-close" | "voice-call" | "clear" | "export";
};

type StreamingPreview = {
  status: AiProcessingStep | null;
  content: string;
  startedAt: string;
  interrupted?: boolean;
};

type RetryableReplyRequest = Omit<Parameters<typeof sendAiMessage>[0], "signal" | "onUserMessage" | "onStatus" | "onDelta"> & {
  existingUserMessage: ChatMessage;
  sourceText: string;
  allowStructuredConfirmation: boolean;
  structuredEntry?: StructuredEntry | null;
};

type MealType = "breakfast" | "lunch" | "dinner" | "pantry";
type PendingPhoto = { id: string; file: File; previewUrl: string };

function conciseFoodName(value: string) {
  return value.replace(/[（(【[][^）)】\]]*[）)】\]]/g, "").split(/[：:；;]/, 1)[0].trim().slice(0, 24) || value.trim().slice(0, 24);
}

function currentMeal(): MealType {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 10) return "breakfast";
  if (hour >= 10 && hour < 15) return "lunch";
  if (hour >= 17 && hour < 22) return "dinner";
  return "pantry";
}

function buildPhotoNutritionEntry(result: DietExtractResult, meal: MealType, date: string, locale: "zh" | "en"): StructuredEntry {
  const normalizedItems = result.items.map((item) => ({ ...item, name: conciseFoodName(item.name) }));
  result = { ...result, items: normalizedItems };
  const totals = result.totals ?? sumFoodItemNutrition(result.items);
  const amountText = (value: number | null | undefined) => value == null ? "" : String(value);
  const fields: StructuredEntry["fields"] = result.items.flatMap((item, index) => {
    const portionField = Number(item.weight_grams) > 0 ? {
      id: crypto.randomUUID(),
      label: `${item.name}${locale === "zh" ? " · 估算份量" : " · estimated portion"}`,
      value: String(item.weight_grams),
      unit: "g",
      path: `items.${index}.weight_grams`,
      valueType: "number" as const,
    } : {
      id: crypto.randomUUID(),
      label: `${item.name}${locale === "zh" ? " · 份量" : " · portion"}`,
      value: item.amount ?? "",
      path: `items.${index}.amount`,
      valueType: "text" as const,
    };
    return [{ id: crypto.randomUUID(), label: locale === "zh" ? "食物名称" : "Food name", value: item.name, path: `items.${index}.name`, valueType: "text" as const }, portionField, {
      id: crypto.randomUUID(),
      label: `${item.name}${locale === "zh" ? " · 估算热量" : " · estimated calories"}`,
      value: amountText(item.calories),
      unit: locale === "zh" ? "千卡" : "kcal",
      path: `items.${index}.calories`,
      valueType: "number" as const,
    },
    { id: crypto.randomUUID(), label: locale === "zh" ? "碳水" : "Carbs", value: amountText(item.carbohydrate_grams), unit: "g", path: `items.${index}.carbohydrate_grams`, valueType: "number" as const },
    { id: crypto.randomUUID(), label: locale === "zh" ? "蛋白质" : "Protein", value: amountText(item.protein_grams), unit: "g", path: `items.${index}.protein_grams`, valueType: "number" as const },
    { id: crypto.randomUUID(), label: locale === "zh" ? "脂肪" : "Fat", value: amountText(item.fat_grams), unit: "g", path: `items.${index}.fat_grams`, valueType: "number" as const }];
  });
  fields.push(
    { id: crypto.randomUUID(), label: locale === "zh" ? "估算总热量" : "Estimated total calories", value: amountText(totals.calories), unit: locale === "zh" ? "千卡" : "kcal", path: "totalCalories", valueType: "number" as const, readOnly: true },
    { id: crypto.randomUUID(), label: locale === "zh" ? "蛋白质摄入量" : "Protein", value: amountText(totals.proteinGrams), unit: "g", path: "proteinGrams", valueType: "number" as const, readOnly: true },
    { id: crypto.randomUUID(), label: locale === "zh" ? "碳水摄入量" : "Carbohydrates", value: amountText(totals.carbohydrateGrams), unit: "g", path: "carbohydrateGrams", valueType: "number" as const, readOnly: true },
    { id: crypto.randomUUID(), label: locale === "zh" ? "脂肪摄入量" : "Fat", value: amountText(totals.fatGrams), unit: "g", path: "fatGrams", valueType: "number" as const, readOnly: true },
  );
  const names = result.items.map((item) => item.name).join(locale === "zh" ? "、" : ", ");
  return {
    id: crypto.randomUUID(),
    type: "nutrition",
    title: locale === "zh" ? "饮食记录" : "Meal record",
    summary: names,
    fields,
    payload: {
      source: "vision",
      date,
      meal,
      name: names,
      items: result.items,
      totalCalories: totals.calories,
      calories: totals.calories,
      proteinGrams: totals.proteinGrams,
      carbohydrateGrams: totals.carbohydrateGrams,
      fatGrams: totals.fatGrams,
      photoUrl: result.imagePath,
      visionProvider: result.provider,
      visionModel: result.modelVersion,
      uncertaintyNote: result.note?.slice(0, 240) ?? "",
    },
    confidence: Math.max(0, Math.min(1, Number(result.confidence) || 0.76)),
  };
}

export default function AIScreen({
  user,
  voiceRequestId = 0,
  voiceReleaseId = 0,
  voiceReleaseCancelled = false,
  externalVoiceCancelArmed = false,
  command = null,
  profileRefreshKey = 0,
  speechEnabled = true,
  onToggleSpeech,
  active = true,
  initialPromptRequest = null,
  onDataSaved,
  onConversationCompleted,
  onHistoryViewChange,
  onVoiceCallViewChange,
}: {
  user: User;
  voiceRequestId?: number;
  voiceReleaseId?: number;
  voiceReleaseCancelled?: boolean;
  externalVoiceCancelArmed?: boolean;
  command?: AiCommand | null;
  profileRefreshKey?: number;
  speechEnabled?: boolean;
  onToggleSpeech?: () => void;
  active?: boolean;
  initialPromptRequest?: { id: number; text: string } | null;
  onDataSaved?: () => void;
  onConversationCompleted?: (options?: { celebrate?: boolean }) => void;
  onHistoryViewChange?: (open: boolean) => void;
  onVoiceCallViewChange?: (open: boolean) => void;
}) {
  const { locale, t } = useLocale();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceState, setVoiceState] = useState<"idle" | "starting" | "listening">("idle");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const voiceGeneration = useRef(0);
  const voiceInputAbort = useRef<AbortController | null>(null);
  const voiceCallAbort = useRef<AbortController | null>(null);
  const voiceStarting = useRef(false);
  const mediaActive = useRef(false);
  mediaActive.current = voiceState !== "idle" || audioPlaying;
  const [voiceCancelArmed, setVoiceCancelArmed] = useState(false);
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
  const [stickersOpen, setStickersOpen] = useState(false);
  const [pendingDocument, setPendingDocument] = useState<PendingChatDocument | null>(null);
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhoto[]>([]);
  const [photoAnalyzing, setPhotoAnalyzing] = useState(false);
  const [pendingPhotoPreview, setPendingPhotoPreview] = useState<string | null>(null);
  const [photoPreviews, setPhotoPreviews] = useState<Record<string, string[]>>({});
  const [pendingEntry, setPendingEntry] = useState<StructuredEntry | null>(null);
  const [pendingEntryMessageId, setPendingEntryMessageId] = useState<string | null>(null);
  const [editingEntry, setEditingEntry] = useState(false);
  const [savingEntry, setSavingEntry] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [streamingPreview, setStreamingPreview] = useState<StreamingPreview | null>(null);
  const [retryRequest, setRetryRequest] = useState<RetryableReplyRequest | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const setHistoryViewOpen = useCallback((open: boolean) => {
    setHistoryOpen(open);
    onHistoryViewChange?.(open);
  }, [onHistoryViewChange]);
  const [history, setHistory] = useState<ConversationSnapshot[]>([]);
  const activeArchiveKey = `nava-ai-active-archive:${user.id}`;
  const [viewingArchiveId, setViewingArchiveId] = useState<string | null>(() => window.localStorage.getItem(activeArchiveKey));
  const activeArchiveRef = useRef(viewingArchiveId);
  const conversationWrites = useRef(createConversationWriteQueue()).current;
  const archiveConsent = useRef(false);
  archiveConsent.current = profile?.ai_personalization_consent === true;
  const [resuming, setResuming] = useState(false);
  const activateArchive = useCallback((id: string | null) => {
    activeArchiveRef.current = id;
    setViewingArchiveId(id);
    if (id) window.localStorage.setItem(activeArchiveKey, id);
    else window.localStorage.removeItem(activeArchiveKey);
  }, [activeArchiveKey]);
  const [deletingArchiveId, setDeletingArchiveId] = useState<string | null>(null);
  const [deviceDayKey, setDeviceDayKey] = useState(() => todayISO());
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);
  const avatarRetry = useRef(false);
  const [voiceCallOpen, setVoiceCallOpen] = useState(false);
  const [voiceCallPhase, setVoiceCallPhase] = useState<AiVoiceCallPhase>("idle");
  const [voiceCallTranscript, setVoiceCallTranscript] = useState("");
  const [voiceCallTurns, setVoiceCallTurns] = useState<VoiceCallTurn[]>([]);
  const [voiceCallError, setVoiceCallError] = useState<string | null>(null);
  const [voiceCallMuted, setVoiceCallMuted] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const followLatest = useRef(true);
  const previousScrollTop = useRef(0);
  const previouslyActive = useRef(active);
  const { pending: revealPending, fresh: freshMessageIds, present: presentMessage, finish: finishReveal, reset: resetReveal } = useChatReplyReveal(`${user.id}:${viewingArchiveId ?? "current"}`, active);
  const layoutRef = useRef<HTMLDivElement | null>(null);
  const voiceSessionRef = useRef<VoiceInputSession | null>(null);
  const handledVoiceRequestRef = useRef(0);
  const handledVoiceReleaseRef = useRef(0);
  const handledPromptRequestRef = useRef(0);
  const voiceStopIntentRef = useRef<"stop" | "cancel" | null>(null);
  const voiceInitialInputRef = useRef("");
  const voicePointerActiveRef = useRef(false);
  const voicePointerStartYRef = useRef(0);
  const attachmentControlRef = useRef<HTMLDivElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const documentInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const photoObjectUrlsRef = useRef(new Set<string>());
  const pendingPhotosRef = useRef<PendingPhoto[]>([]);
  const updatePendingPhotos = useCallback((photos: PendingPhoto[]) => {
    pendingPhotosRef.current = photos;
    setPendingPhotos(photos);
  }, []);
  const clearComposerPhotos = useCallback(() => {
    for (const photo of pendingPhotosRef.current) {
      photoObjectUrlsRef.current.delete(photo.previewUrl);
      URL.revokeObjectURL(photo.previewUrl);
    }
    updatePendingPhotos([]);
  }, [updatePendingPhotos]);
  const handledCommandRef = useRef(0);
  const streamAbortRef = useRef<AbortController | null>(null);
  const speechRef = useRef<StreamingAiSpeaker | null>(null);
  const voiceCallSpeakerRef = useRef<StreamingAiSpeaker | null>(null);
  const voiceCallSessionRef = useRef<VoiceInputSession | null>(null);
  const voiceCallOpenRef = useRef(false);
  const voiceCallMutedRef = useRef(false);
  const voiceCallTranscriptRef = useRef("");
  const voiceCallAssistantTurnRef = useRef<string | null>(null);
  const voiceCallSilenceTimerRef = useRef<number | null>(null);
  const voiceCallSubmittingRef = useRef(false);
  const voiceCallSubmitGenerationRef = useRef(0);
  const voiceCallReferenceDbRef = useRef<number | null>(null);
  const voiceCallPeakDbRef = useRef<number | null>(null);
  const voiceCallAssistantTextRef = useRef("");
  const voiceCallInterruptionActiveRef = useRef(false);
  const beginVoiceCallListeningRef = useRef<() => void>(() => {});
  const beginVoiceCallInterruptionListeningRef = useRef<() => void>(() => {});
  const submitVoiceCallTurnRef = useRef<(message: string) => void>(() => {});
  const finalizeVoiceCallInputRef = useRef<() => void>(() => {});
  const conversationLoadRequestRef = useRef(0);
  const attachmentReadRef = useRef({ version: 0 });
  const attachmentContext = `${active}-${command?.id ?? 0}-${viewingArchiveId ?? ''}-${deviceDayKey}`;
  useEffect(() => {
    const read = attachmentReadRef.current;
    return () => { read.version++; };
  }, [attachmentContext]);
  const historyKey = `nava-ai-history:${user.id}`;

  const normalizeHistory = useCallback((items: Array<ConversationSnapshot | ConversationArchive<ChatMessage>>) => {
    const normalized: ConversationSnapshot[] = [];
    for (const candidate of [...items].sort((left, right) => String(left.createdAt).localeCompare(String(right.createdAt)))) {
      if (!candidate || !Array.isArray(candidate.messages) || candidate.messages.length === 0) continue;
      const createdAt = Number.isFinite(new Date(candidate.createdAt).getTime()) ? candidate.createdAt : candidate.messages[0].created_at;
      const dayKey = candidate.dayKey || conversationDayKey(candidate.messages, new Date(createdAt));
      normalized.push({
        id: candidate.id || conversationArchiveId(candidate.messages),
        createdAt,
        dayKey,
        title: candidate.title?.trim() || fallbackConversationTitle(dayKey, locale, normalized),
        messages: candidate.messages,
      });
    }
    const sorted = mergeConversationSnapshots(normalized);
    const visible = sorted.slice(0, 20);
    const activeSnapshot = sorted.find((item) => item.id === activeArchiveRef.current);
    if (activeSnapshot && !visible.some((item) => item.id === activeSnapshot.id)) {
      return mergeConversationSnapshots([...visible.slice(0, 19), activeSnapshot]);
    }
    return visible;
  }, [locale]);

  const readHistory = useCallback(() => {
    try {
      const value = JSON.parse(window.localStorage.getItem(historyKey) ?? "[]") as ConversationSnapshot[];
      return Array.isArray(value) ? normalizeHistory(value) : [];
    } catch {
      return [];
    }
  }, [historyKey, normalizeHistory]);

  const writeHistory = useCallback((items: ConversationSnapshot[]) => {
    const normalized = normalizeHistory(items);
    window.localStorage.setItem(historyKey, JSON.stringify(normalized));
    return normalized;
  }, [historyKey, normalizeHistory]);

  const hydrateHistory = useCallback(async () => {
    const remote = await loadConversationArchives<ChatMessage>(user.id);
    const remoteSnapshots = normalizeHistory(remote);
    const normalized = writeHistory(isDemoMode() ? mergeConversationSnapshots([...readHistory(), ...remoteSnapshots]) : remoteSnapshots);
    return normalized;
  }, [normalizeHistory, readHistory, user.id, writeHistory]);

  const saveConversationSnapshot = useCallback(async (current: ChatMessage[], archiveId?: string | null) => {
    if (!current.length) return readHistory();
    const existing = readHistory();
    const previous = existing.find((item) => item.id === archiveId
      || item.messages[0]?.id === current[0]?.id);
    const dayKey = previous?.dayKey ?? conversationDayKey(current);
    const snapshot: ConversationSnapshot = {
      id: previous?.id ?? archiveId ?? conversationArchiveId(current),
      createdAt: previous?.createdAt ?? current[0].created_at,
      dayKey,
      title: previous?.title ?? fallbackConversationTitle(dayKey, locale, existing),
      messages: current,
    };
    // A failed cloud write must never be treated as a successful archive.
    const saved = await saveConversationArchive(user.id, snapshot, !isDemoMode() && Boolean(previous || archiveId));
    const mergedSnapshot = { ...snapshot, ...saved };
    const next = writeHistory([mergedSnapshot, ...existing.filter((item) => item.id !== snapshot.id)]);
    setHistory(next);
    if (!previous && archiveConsent.current) {
      void generateConversationTitle(current, locale).then((generated) => {
        const title = generated ? normalizeGeneratedConversationTitle(generated, locale) : null;
        if (!title) return;
        return conversationWrites.run(async () => {
          // A title request may finish after the user has continued chatting.
          const latest = readHistory().find((item) => item.id === snapshot.id);
          if (!latest) return;
          const titled = { ...latest, title };
          const savedTitle = await saveConversationArchive(user.id, titled, true);
          setHistory(writeHistory([{ ...titled, ...savedTitle }, ...readHistory().filter((item) => item.id !== snapshot.id)]));
        });
      }).catch((titleError) => console.warn("Conversation title sync deferred", titleError));
    }
    return next;
  }, [conversationWrites, locale, readHistory, user.id, writeHistory]);

  const archiveConversation = useCallback((current: ChatMessage[]) => {
    return conversationWrites.run(async () => {
      const ids = new Set(current.map(message => message.id));
      const confirmed = isDemoMode() ? current : (await loadConversation(user.id, locale)).filter(message => ids.has(message.id));
      if (!confirmed.length) return hydrateHistory();
      const next = await saveConversationSnapshot(confirmed);
      await deleteConversationMessages(user.id, confirmed.map((message) => message.id));
      return next;
    });
  }, [conversationWrites, hydrateHistory, locale, saveConversationSnapshot, user.id]);

  const refresh = useCallback(async () => {
    const requestId = ++conversationLoadRequestRef.current;
    resetReveal();
    followLatest.current = true;
    setLoading(true);
    setError(null);
    try {
      const selectedArchive = activeArchiveRef.current;
      if (selectedArchive) {
        const saved = await loadConversationArchive<ChatMessage>(user.id, selectedArchive);
        if (requestId !== conversationLoadRequestRef.current || activeArchiveRef.current !== selectedArchive) return;
        if (saved) {
          if (requestId === conversationLoadRequestRef.current) {
            setMessages(saved.messages);
            setHistory(writeHistory(normalizeHistory([saved, ...readHistory().filter(item => item.id !== saved.id)])));
          }
          return;
        }
        setHistory(writeHistory(readHistory().filter(item => item.id !== selectedArchive)));
        activateArchive(null);
      }
      const conversation = await conversationWrites.run(() => loadConversation(user.id, locale));
      if (requestId === conversationLoadRequestRef.current) {
        if (!activeArchiveRef.current && conversationNeedsDailyRollover(conversation, deviceDayKey)) {
          setHistory(await archiveConversation(conversation));
          const greeting = await createConversationGreeting(user.id, locale);
          if (requestId === conversationLoadRequestRef.current) setMessages([greeting]);
        } else if (conversation.length === 0) {
          const greeting = await createConversationGreeting(user.id, locale);
          if (requestId === conversationLoadRequestRef.current) setMessages([greeting]);
        } else {
          setMessages(conversation);
        }
      }
    } catch (e) {
      if (requestId === conversationLoadRequestRef.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (requestId === conversationLoadRequestRef.current) setLoading(false);
    }
  }, [activateArchive, archiveConversation, conversationWrites, deviceDayKey, locale, normalizeHistory, readHistory, resetReveal, user.id, writeHistory]);

  const prepareConversationForMessage = useCallback(async () => {
    let current = messages;
    if (!isDemoMode()) {
      if (activeArchiveRef.current) {
        const saved = await loadConversationArchive<ChatMessage>(user.id, activeArchiveRef.current);
        if (!saved) {
          setHistory(writeHistory(readHistory().filter(item => item.id !== activeArchiveRef.current)));
          activateArchive(null);
          setMessages(await loadConversation(user.id, locale));
          throw new Error(locale === "zh" ? "这段聊天已从云端删除，旧消息不会重新上传。可以开始新的聊天啦。" : "This chat was removed from the cloud. Old messages will not be uploaded again; you can start a new chat.");
        }
        current = saved.messages;
      } else current = await loadConversation(user.id, locale);
      setMessages(current);
    }
    const currentDay = todayISO();
    const rolledOver = !activeArchiveRef.current && conversationNeedsDailyRollover(current, currentDay);
    if (!rolledOver) return { history: current, rolledOver: false, archiveId: activeArchiveRef.current };
    setHistory(await archiveConversation(current));
    setMessages([]);
    activateArchive(null);
    setDeviceDayKey(currentDay);
    return { history: [] as ChatMessage[], rolledOver: true, archiveId: null };
  }, [activateArchive, archiveConversation, locale, messages, readHistory, user.id, writeHistory]);

  async function submit(event?: FormEvent, sticker?: ChatSticker) {
    event?.preventDefault();
    if (sending || resuming || photoAnalyzing) return;
    const typedMessage = sticker ? chatStickerLabel(sticker, locale) : input.trim();
    const document = sticker ? null : pendingDocument;
    const photos = sticker ? [] : pendingPhotos;
    if (!typedMessage && !document && photos.length === 0) return;
    if (Array.from(typedMessage).length > 600) {
      setError(locale === "zh" ? "一次消息最多 600 个字符，可以分几条发给我。" : "Send up to 600 characters at a time. You can split your message into a few parts.");
      return;
    }
    finishReveal();
    if (photos.length > 0) {
      setInput("");
      updatePendingPhotos([]);
      await sendComposerPhotos(photos, typedMessage);
      return;
    }
    interruptMedia();
    const documentRequest = document ? buildChatDocumentRequest(document, typedMessage, locale) : null;
    const message = sticker
      ? encodeChatSticker(sticker.id)
      : documentRequest?.message ?? typedMessage;
    const displayMessage = sticker ? encodeChatSticker(sticker.id) : document
      ? [`📎 ${document.name}`, typedMessage].filter(Boolean).join("\n")
      : undefined;
    if (!sticker) { setInput(""); setPendingDocument(null); }
    setStickersOpen(false);
    setAttachmentMenuOpen(false);
    setSending(true);
    setError(null);
    setRetryRequest(null);
    speechRef.current?.start();
    const controller = new AbortController();
    streamAbortRef.current?.abort();
    streamAbortRef.current = controller;
    const photoEntry = !sticker && !document && pendingEntry?.type === "nutrition" && pendingEntry.payload.source === "vision"
      ? applyPhotoNutritionCorrection(pendingEntry, typedMessage)
      : null;
    setPendingEntry(null);
    setPendingEntryMessageId(null);
    setEditingEntry(false);
    let userCommitted = false;
    let committedUserMessage: ChatMessage | null = null;
    let preparedConversation: Awaited<ReturnType<typeof prepareConversationForMessage>> | null = null;
    setStreamingPreview({ status: null, content: "", startedAt: new Date().toISOString() });
    try {
      const conversation = await prepareConversationForMessage();
      preparedConversation = conversation;
      const result = await sendAiMessage({
        userId: user.id,
        message,
        displayMessage,
        documentContext: documentRequest?.documentContext,
        history: conversation.history,
        archiveId: conversation.archiveId,
        lang: locale,
        profile,
        ...(photoEntry
          ? { preExtracted: { dataType: "nutrition", extractedData: photoEntry.payload } }
          : {}),
        signal: controller.signal,
        onUserMessage: (userMessage) => {
          userCommitted = true;
          committedUserMessage = userMessage;
          presentMessage(userMessage);
          setMessages((current) => [...(conversation.rolledOver ? [] : current), userMessage]);
        },
        onStatus: (status) => setStreamingPreview((current) => current ? { ...current, status } : current),
        onDelta: (content) => {
          speechRef.current?.update(content);
          setStreamingPreview((current) => current ? { ...current, status: null, content, interrupted: false } : current);
        },
      });
      speechRef.current?.finish(spokenAssistantMessage(result.assistantMessage.content));
      presentMessage(result.assistantMessage);
      setMessages((current) => [...current, result.assistantMessage]);
      setStreamingPreview(null);
      const recognizedEntry = sticker || document ? null : photoEntry
        ? photoEntry
        : typedMessage
        ? parseStructuredEntry(typedMessage, locale, {
          dataType: result.dataType,
          extractedData: result.extractedData,
          confidence: result.extractionConfidence,
        }, { allowLocalHealthFallback: isDemoMode() })
        : null;
      setPendingEntry(recognizedEntry);
      setPendingEntryMessageId(recognizedEntry ? result.assistantMessage.id : null);
      setEditingEntry(false);
      if (!recognizedEntry && !sticker) onConversationCompleted?.({ celebrate: false });
    } catch (e) {
      speechRef.current?.cancel();
      if (!(e instanceof DOMException && e.name === "AbortError")) setError(e instanceof Error ? e.message : String(e));
      if (!userCommitted && !sticker) {
        setInput(typedMessage);
        setPendingDocument(document);
      }
      if (e instanceof AiStreamInterruptedError) {
        setStreamingPreview((current) => ({ status: null, content: e.partialContent, startedAt: current?.startedAt ?? new Date().toISOString(), interrupted: true }));
        if (committedUserMessage && preparedConversation) {
          setRetryRequest({
            userId: user.id,
            message,
            displayMessage,
            documentContext: documentRequest?.documentContext,
            history: preparedConversation.history,
            archiveId: preparedConversation.archiveId,
            lang: locale,
            profile,
            ...(photoEntry ? { preExtracted: { dataType: "nutrition", extractedData: photoEntry.payload } } : {}),
            existingUserMessage: committedUserMessage,
            sourceText: typedMessage,
            allowStructuredConfirmation: !sticker && !document,
          });
        }
      } else setStreamingPreview(null);
      controller.abort();
    } finally {
      if (streamAbortRef.current === controller) streamAbortRef.current = null;
      setSending(false);
    }
  }

  function handleComposerPhotos(files: File[]) {
    if (files.length === 0 || sending || photoAnalyzing) return;
    if (pendingDocument) {
      setMediaNotice(locale === "zh" ? "请先发送或移除待发送的文件，再添加照片。" : "Send or remove the pending document before adding photos.");
      return;
    }
    const current = pendingPhotosRef.current;
    const valid = files.filter((file) => !validateChatImage(file));
    const staged = valid.slice(0, CHAT_IMAGE_MAX_COUNT - current.length).map((file) => {
      const previewUrl = URL.createObjectURL(file);
      photoObjectUrlsRef.current.add(previewUrl);
      return { id: crypto.randomUUID(), file, previewUrl };
    });
    if (staged.length) {
      attachmentReadRef.current.version++;
      updatePendingPhotos([...current, ...staged]);
      setError(null);
    }
    if (valid.length !== files.length) {
      const fileIssue = files.map(validateChatImage).find(Boolean);
      setError(locale === "zh"
        ? (fileIssue === "too_large" ? "这张照片过大，请换一张较小的照片。" : "无法读取这张照片，请换用常见图片格式。")
        : (fileIssue === "too_large" ? "This photo is too large. Choose a smaller one." : "This photo could not be read. Choose a common image format."));
    }
    setAttachmentMenuOpen(false);
    if (valid.length > staged.length) {
      setMediaNotice(locale === "zh" ? "一次最多可以选 4 张图片哦。" : "You can choose up to 4 images at a time.");
    }
  }

  function handleComposerPhoto(file: File | null) {
    if (file) handleComposerPhotos([file]);
  }

  function removePendingPhoto(id: string) {
    const current = pendingPhotosRef.current;
    const target = current.find((photo) => photo.id === id);
    if (!target) return;
    photoObjectUrlsRef.current.delete(target.previewUrl);
    URL.revokeObjectURL(target.previewUrl);
    updatePendingPhotos(current.filter((photo) => photo.id !== id));
  }

  async function sendComposerPhotos(photos: PendingPhoto[], typedMessage: string) {
    if (!photos.length || sending || photoAnalyzing) return;
    const previewUrls = photos.map((photo) => photo.previewUrl);
    const previewUrl = previewUrls[0];
    setPendingPhotoPreview(previewUrl);
    setPhotoAnalyzing(true);
    setSending(true);
    setError(null);
    setRetryRequest(null);
    setPendingEntry(null);
    setPendingEntryMessageId(null);
    setEditingEntry(false);
    setStreamingPreview({
      status: {
        id: "vision-images",
        label: locale === "zh" ? "正在看看你发来的图片…" : "Taking a look at your images…",
        tone: profile?.occupation === "student" ? "cute" : "practical",
      },
      content: "",
      startedAt: new Date().toISOString(),
    });

    const controller = new AbortController();
    streamAbortRef.current?.abort();
    streamAbortRef.current = controller;
    const photoVersion = attachmentReadRef.current.version;
    const photoRequestCurrent = () => photoVersion === attachmentReadRef.current.version && !controller.signal.aborted;
    let userCommitted = false;
    let committedUserMessage: ChatMessage | null = null;
    let preparedConversation: Awaited<ReturnType<typeof prepareConversationForMessage>> | null = null;
    let retryImageAnalysis: Awaited<ReturnType<typeof analyzeChatImages>> | null = null;
    let candidate: StructuredEntry | null = null;
    try {
      const meal = currentMeal();
      const date = todayISO();
      const imageAnalysis = await analyzeChatImages({ photos, message: typedMessage, locale, signal: controller.signal });
      retryImageAnalysis = imageAnalysis;
      if (!photoRequestCurrent()) throw new DOMException("Aborted", "AbortError");
      const foodIds = chatFoodImageIds(imageAnalysis);
      // Several photos can depict different meals/days. Only one identified food
      // image enters the existing explicit confirmation card; never merge them.
      const foodPhoto = foodIds.length === 1 ? photos.find(photo => photo.id === foodIds[0]) : undefined;
      if (foodPhoto) {
        try {
          const result = await analyzeDietPhoto({ userId: user.id, date, meal, file: foodPhoto.file });
          if (!previewUrls.includes(result.imageUrl) && result.imageUrl.startsWith("blob:")) URL.revokeObjectURL(result.imageUrl);
          if (!photoRequestCurrent()) throw new DOMException("Aborted", "AbortError");
          if (result.items.length) candidate = buildPhotoNutritionEntry(result, meal, date, locale);
        } catch (draftError) {
          if (!photoRequestCurrent()) throw new DOMException("Aborted", "AbortError");
          // Optional meal estimation cannot turn an ordinary image conversation
          // into a failed send. Never fabricate a nutrition card on failure.
          setMediaNotice(locale === "zh" ? "图片可以继续聊，饮食估算暂时没准备好；这次还没有保存饮食记录。" : "We can still discuss the image. Meal estimation is unavailable; no meal record has been saved.");
          console.warn("Optional photo meal estimate unavailable", draftError);
        }
      }
      const modelMessage = typedMessage || (locale === "zh" ? "看看这几张图片。" : "Take a look at these images.");
      const photoLabel = locale === "zh" ? `[${photos.length} 张图片]` : `[${photos.length} image${photos.length > 1 ? "s" : ""}]`;
      speechRef.current?.start();
      const conversation = await prepareConversationForMessage();
      preparedConversation = conversation;
      if (!photoRequestCurrent()) throw new DOMException("Aborted", "AbortError");
      const response = await sendAiMessage({
        userId: user.id,
        message: modelMessage,
        displayMessage: [photoLabel, typedMessage].filter(Boolean).join("\n"),
        imageAnalysis,
        history: conversation.history,
        archiveId: conversation.archiveId,
        lang: locale,
        profile,
        ...(candidate ? { preExtracted: { dataType: "nutrition", extractedData: candidate.payload } } : {}),
        signal: controller.signal,
        onUserMessage: (userMessage) => {
          userCommitted = true;
          committedUserMessage = userMessage;
          if (!photoRequestCurrent()) return;
          presentMessage(userMessage);
          setPhotoPreviews((current) => ({ ...current, [userMessage.id]: previewUrls }));
          setPendingPhotoPreview(null);
          setMessages((current) => [...(conversation.rolledOver ? [] : current), userMessage]);
        },
        onStatus: (status) => setStreamingPreview((current) => current ? { ...current, status } : current),
        onDelta: (content) => {
          speechRef.current?.update(content);
          setStreamingPreview((current) => current ? { ...current, status: null, content, interrupted: false } : current);
        },
      });
      if (!photoRequestCurrent()) throw new DOMException("Aborted", "AbortError");
      speechRef.current?.finish(spokenAssistantMessage(response.assistantMessage.content));
      presentMessage(response.assistantMessage);
      setMessages((current) => [...current, response.assistantMessage]);
      const recognizedEntry = candidate ?? (typedMessage
        ? parseStructuredEntry(typedMessage, locale, {
          dataType: response.dataType,
          extractedData: response.extractedData,
          confidence: response.extractionConfidence,
        }, { allowLocalHealthFallback: isDemoMode() })
        : null);
      setPendingEntry(recognizedEntry);
      setPendingEntryMessageId(recognizedEntry ? response.assistantMessage.id : null);
      setStreamingPreview(null);
      if (foodIds.length > 1) setMediaNotice(locale === "zh"
        ? "这几张食物照片会分别看，不会合成一餐。想记饮食时，一次选一张核对就好啦。"
        : "These food photos are considered separately. To log meals, select and confirm one photo at a time.");
      if (!recognizedEntry) onConversationCompleted?.();
    } catch (photoError) {
      speechRef.current?.cancel();
      if (photoRequestCurrent() && !(photoError instanceof DOMException && photoError.name === "AbortError")) setError(photoError instanceof Error ? photoError.message : String(photoError));
      if (!userCommitted && photoRequestCurrent()) {
        setInput(typedMessage);
        updatePendingPhotos(photos);
        setPendingPhotoPreview(null);
      }
      if (photoError instanceof AiStreamInterruptedError) {
        setStreamingPreview((current) => ({ status: null, content: photoError.partialContent, startedAt: current?.startedAt ?? new Date().toISOString(), interrupted: true }));
        if (committedUserMessage && preparedConversation && retryImageAnalysis) {
          setRetryRequest({
            userId: user.id,
            message: typedMessage || (locale === "zh" ? "看看这几张图片。" : "Take a look at these images."),
            displayMessage: [locale === "zh" ? `[${photos.length} 张图片]` : `[${photos.length} image${photos.length > 1 ? "s" : ""}]`, typedMessage].filter(Boolean).join("\n"),
            imageAnalysis: retryImageAnalysis,
            history: preparedConversation.history,
            archiveId: preparedConversation.archiveId,
            lang: locale,
            profile,
            ...(candidate ? { preExtracted: { dataType: "nutrition", extractedData: candidate.payload } } : {}),
            existingUserMessage: committedUserMessage,
            sourceText: typedMessage,
            allowStructuredConfirmation: false,
            structuredEntry: candidate,
          });
        }
      } else setStreamingPreview(null);
      controller.abort();
    } finally {
      if (streamAbortRef.current === controller) streamAbortRef.current = null;
      setPhotoAnalyzing(false);
      setSending(false);
    }
  }

  async function retryInterruptedReply() {
    if (!retryRequest || sending || photoAnalyzing) return;
    const { sourceText, allowStructuredConfirmation, structuredEntry, ...messageRequest } = retryRequest;
    const controller = new AbortController();
    streamAbortRef.current?.abort();
    streamAbortRef.current = controller;
    setSending(true);
    setError(null);
    setStreamingPreview((current) => current
      ? { ...current, status: null, interrupted: false }
      : { status: null, content: "", startedAt: new Date().toISOString() });
    speechRef.current?.start();
    try {
      const result = await sendAiMessage({
        ...messageRequest,
        signal: controller.signal,
        onStatus: (status) => setStreamingPreview((current) => current ? { ...current, status } : current),
        onDelta: (content) => {
          speechRef.current?.update(content);
          setStreamingPreview((current) => current ? { ...current, status: null, content, interrupted: false } : current);
        },
      });
      speechRef.current?.finish(spokenAssistantMessage(result.assistantMessage.content));
      presentMessage(result.assistantMessage);
      setMessages((current) => [...current, result.assistantMessage]);
      setStreamingPreview(null);
      setRetryRequest(null);
      const recognizedEntry = structuredEntry ?? (allowStructuredConfirmation && sourceText
        ? parseStructuredEntry(sourceText, locale, {
          dataType: result.dataType,
          extractedData: result.extractedData,
          confidence: result.extractionConfidence,
        }, { allowLocalHealthFallback: isDemoMode() })
        : null);
      setPendingEntry(recognizedEntry);
      setPendingEntryMessageId(recognizedEntry ? result.assistantMessage.id : null);
      setEditingEntry(false);
      if (!recognizedEntry) onConversationCompleted?.({ celebrate: false });
    } catch (retryError) {
      speechRef.current?.cancel();
      if (!(retryError instanceof DOMException && retryError.name === "AbortError")) {
        setError(retryError instanceof Error ? retryError.message : String(retryError));
      }
      if (retryError instanceof AiStreamInterruptedError) {
        setStreamingPreview((current) => ({ status: null, content: retryError.partialContent, startedAt: current?.startedAt ?? new Date().toISOString(), interrupted: true }));
      } else if (!(retryError instanceof DOMException && retryError.name === "AbortError")) setStreamingPreview(null);
    } finally {
      if (streamAbortRef.current === controller) streamAbortRef.current = null;
      setSending(false);
    }
  }

  async function confirmPendingEntry() {
    if (!pendingEntry || savingEntry) return;
    setSavingEntry(true);
    setError(null);
    try {
      await confirmStructuredEntry(user.id, pendingEntry);
      const savedMessage: ChatMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: locale === "zh" ? `${pendingEntry.title}已确认保存。` : `${pendingEntry.title} was confirmed and saved.`,
        created_at: new Date().toISOString(),
      };
      setMessages((current) => [...current, savedMessage]);
      setPendingEntry(null);
      setPendingEntryMessageId(null);
      setEditingEntry(false);
      onDataSaved?.();
      onConversationCompleted?.({ celebrate: true });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSavingEntry(false);
    }
  }

  useEffect(() => {
    void refresh();
    return () => {
      conversationLoadRequestRef.current += 1;
    };
  }, [refresh]);

  useEffect(() => {
    const becameActive = active && !previouslyActive.current;
    previouslyActive.current = active;
    if (isDemoMode() || !active) return;
    let disposed = false;
    const syncCloudChat = () => {
      if (document.hidden || sending || resuming || photoAnalyzing) return;
      void refresh();
      void hydrateHistory().then(items => { if (!disposed) setHistory(items); })
        .catch(syncError => console.warn("Conversation history refresh deferred", syncError));
    };
    if (becameActive) syncCloudChat();
    // System pickers can refocus WKWebView. A real native background trip
    // already reopens the account through the session lock and initial load.
    if (Capacitor.isNativePlatform()) return () => { disposed = true; };
    window.addEventListener("focus", syncCloudChat);
    document.addEventListener("visibilitychange", syncCloudChat);
    return () => { disposed = true; window.removeEventListener("focus", syncCloudChat); document.removeEventListener("visibilitychange", syncCloudChat); };
  }, [active, hydrateHistory, photoAnalyzing, refresh, resuming, sending]);

  useEffect(() => {
    if (!active) return;
    const updateDay = () => setDeviceDayKey(todayISO());
    updateDay();
    const timer = window.setInterval(updateDay, 30_000);
    document.addEventListener("visibilitychange", updateDay);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", updateDay);
    };
  }, [active]);

  useEffect(() => {
    let activeRequest = true;
    Promise.all([loadProfile(user.id), loadOnboardingStatus(user.id).catch(() => null)]).then(([loadedProfile, onboarding]) => {
      if (!activeRequest) return;
      if (!loadedProfile) return setProfile(null);
      const answers = onboarding?.answers ?? loadedProfile.onboarding_answers ?? {};
      setProfile({
        ...loadedProfile,
        age_group: loadedProfile.age_group ?? (typeof answers.ageGroup === "string" ? answers.ageGroup : null),
        ai_personalization_consent: loadedProfile.ai_personalization_consent ?? answers.aiPersonalizationConsent === true,
        onboarding_answers: answers,
      });
    }).catch(() => {
      if (activeRequest) setProfile(null);
    });
    setHistory(isDemoMode() ? readHistory() : []);
    void hydrateHistory()
      .then((items) => { if (activeRequest) setHistory(items); })
      .catch((historyError) => console.warn("AI conversation history restore deferred", historyError));
    return () => {
      activeRequest = false;
    };
  }, [hydrateHistory, profileRefreshKey, readHistory, user.id]);

  useEffect(() => { avatarRetry.current = false; setAvatarLoadFailed(false); }, [profileRefreshKey, user.id]);
  useEffect(() => setAvatarLoadFailed(false), [profile?.avatar_url]);

  async function retryUserAvatar() {
    if (avatarRetry.current) { setAvatarLoadFailed(true); return; }
    avatarRetry.current = true;
    try {
      const refreshed = await loadProfile(user.id);
      if (!refreshed?.avatar_url) { setAvatarLoadFailed(true); return; }
      setProfile(current => current ? { ...current, avatar_url: refreshed.avatar_url } : refreshed);
      if (refreshed.avatar_url === profile?.avatar_url) setAvatarLoadFailed(true);
    } catch { setAvatarLoadFailed(true); }
  }

  useEffect(() => {
    if (!active || !initialPromptRequest || initialPromptRequest.id === handledPromptRequestRef.current) return;
    handledPromptRequestRef.current = initialPromptRequest.id;
    setInput(initialPromptRequest.text);
    setError(null);
  }, [active, initialPromptRequest]);

  const speechProfileRef = useRef(profile); speechProfileRef.current = profile;
  const speechStyleKey = JSON.stringify(resolveAiSpeechStyle(profile, locale));
  useEffect(() => {
    speechRef.current?.cancel();
    speechRef.current = speechEnabled && active
      ? createStreamingAiSpeaker(speechProfileRef.current, locale, setAudioPlaying)
      : null;
    return () => {
      speechRef.current?.cancel();
      speechRef.current = null;
    };
  }, [active, locale, speechStyleKey, speechEnabled]);

  useEffect(() => {
    if (!speechEnabled) voiceCallSpeakerRef.current?.cancel();
  }, [speechEnabled]);

  useEffect(() => {
    if (!command || command.id === handledCommandRef.current || sending || resuming || photoAnalyzing) return;
    handledCommandRef.current = command.id;
    if (command.type === "new" || command.type === "clear") {
      resetReveal();
      followLatest.current = true;
      const clear = command.type === "clear";
      setResuming(true);
      setError(null);
      clearComposerPhotos();
      speechRef.current?.cancel();
      setHistoryViewOpen(false);
      void (async () => {
        try {
          let nextMessages: ChatMessage[];
          if (clear && activeArchiveRef.current) {
            const archiveId = activeArchiveRef.current;
            await conversationWrites.run(async () => {
              await deleteConversationArchive(user.id, archiveId);
              setHistory(writeHistory(readHistory().filter((item) => item.id !== archiveId)));
            });
            nextMessages = await loadConversation(user.id, locale);
          } else {
            // Starting a new current chat only operates on the actual current
            // table, never on the selected archive's message IDs.
            const current = activeArchiveRef.current ? await loadConversation(user.id, locale) : messages;
            if (clear) await deleteConversationMessages(user.id, current.map((message) => message.id));
            else setHistory(await archiveConversation(current));
            nextMessages = [];
          }
          activateArchive(null);
          setInput("");
          setPendingDocument(null);
          setAttachmentMenuOpen(false);
          setPendingEntry(null);
          setPendingEntryMessageId(null);
          setEditingEntry(false);
          setStreamingPreview(null);
          setMessages(nextMessages.length ? nextMessages : [await createConversationGreeting(user.id, locale)]);
        } catch (changeError) {
          setError(changeError instanceof Error ? changeError.message : String(changeError));
        } finally { setResuming(false); }
      })();
      return;
    }
    if (command.type === "history") {
      setHistory(isDemoMode() ? readHistory() : []);
      setHistoryViewOpen(true);
      void hydrateHistory().then(setHistory).catch((historyError) => console.warn("AI conversation history restore deferred", historyError));
      return;
    }
    if (command.type === "history-close") {
      setHistoryViewOpen(false);
      return;
    }
    if (command.type === "voice-call") {
      if (voiceCallOpenRef.current) return;
      speechRef.current?.cancel();
      void voiceSessionRef.current?.cancel();
      voiceSessionRef.current = null;
      setVoiceState("idle");
      voiceCallOpenRef.current = true;
      voiceCallMutedRef.current = false;
      setVoiceCallMuted(false);
      voiceCallSubmittingRef.current = false;
      voiceCallTranscriptRef.current = "";
      setVoiceCallTranscript("");
      voiceCallAssistantTurnRef.current = null;
      setVoiceCallTurns([]);
      setVoiceCallError(null);
      setVoiceCallPhase("connecting");
      setVoiceCallOpen(true);
      return;
    }
    const payload = JSON.stringify({ exportedAt: new Date().toISOString(), messages }, null, 2);
    const url = URL.createObjectURL(new Blob([payload], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `nava-conversation-${todayISO()}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }, [activateArchive, archiveConversation, clearComposerPhotos, command, conversationWrites, hydrateHistory, locale, messages, photoAnalyzing, readHistory, resetReveal, resuming, sending, setHistoryViewOpen, user.id, writeHistory]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (followLatest.current && list) { list.scrollTop = list.scrollHeight; previousScrollTop.current = list.scrollTop; }
  }, [loading, messages.length, pendingEntry?.id, pendingPhotoPreview, revealPending?.shown, streamingPreview?.content, streamingPreview?.status?.id]);

  useEffect(() => {
    if (!viewingArchiveId || loading || sending || resuming) return;
    let cancelled = false;
    void loadConversationArchive<ChatMessage>(user.id, viewingArchiveId).then((saved) => {
      if (!cancelled && saved) setHistory(writeHistory(normalizeHistory([saved, ...readHistory().filter(item => item.id !== saved.id)])));
      else if (!cancelled && !saved) void refresh();
    }).catch((syncError) => console.warn("Conversation list refresh deferred", syncError));
    return () => { cancelled = true; };
  }, [loading, messages.length, normalizeHistory, readHistory, refresh, resuming, sending, user.id, viewingArchiveId, writeHistory]);

  async function openArchivedConversation(snapshot: ConversationSnapshot) {
    if (sending || resuming || photoAnalyzing) return;
    resetReveal();
    followLatest.current = true;
    setResuming(true);
    setError(null);
    interruptMedia();
    try {
      const saved = await loadConversationArchive<ChatMessage>(user.id, snapshot.id);
      if (!saved) throw new Error(locale === "zh" ? "这段聊天已删除或无法访问。" : "This conversation was deleted or is not accessible.");
      activateArchive(saved.id);
      setMessages(saved.messages);
      setHistory(writeHistory(normalizeHistory([saved, ...readHistory().filter((item) => item.id !== saved.id)])));
      setInput("");
      clearComposerPhotos();
      setPendingDocument(null);
      setPendingEntry(null);
      setPendingEntryMessageId(null);
      setStreamingPreview(null);
      setHistoryViewOpen(false);
    } catch (resumeError) {
      setError(locale === "zh"
        ? `暂时没能打开这段聊天，原来的消息仍然保留。${resumeError instanceof Error ? resumeError.message : ""}`
        : `Could not open this chat. Your messages are still saved. ${resumeError instanceof Error ? resumeError.message : ""}`);
    } finally { setResuming(false); }
  }

  async function removeArchivedConversation(snapshot: ConversationSnapshot) {
    if (deletingArchiveId) return;
    if (!window.confirm(locale === 'zh' ? '删除这条历史会话？删除后无法恢复。' : 'Delete this conversation? This cannot be undone.')) return;
    setDeletingArchiveId(snapshot.id);
    setResuming(true);
    const deletingActive = viewingArchiveId === snapshot.id;
    try {
      await conversationWrites.run(async () => {
        await deleteConversationArchive(user.id, snapshot.id);
        if (deletingActive) activateArchive(null);
        setHistory(writeHistory(readHistory().filter((item) => item.id !== snapshot.id)));
        if (deletingActive) setMessages(await loadConversation(user.id, locale));
      });
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : String(deleteError));
    } finally {
      setDeletingArchiveId(null);
      setResuming(false);
    }
  }

  const voiceErrorText = useCallback((voiceError: VoiceInputError) => {
    if (voiceError.code === "permission_denied") return t("ai.voicePermissionDenied");
    if (voiceError.code === "audio_unavailable") return t("ai.voiceAudioUnavailable");
    if (voiceError.code === "voice_unavailable") return t("ai.voiceUnavailable");
    if (voiceError.code === "voice_interrupted") return locale === "zh" ? "录音已中断，文字保留，请手动重新开启。" : "Recording interrupted. Text kept; restart manually.";
    return t("ai.voiceFailed");
  }, [t, locale]);

  const clearVoiceCallSilenceTimer = useCallback(() => {
    if (voiceCallSilenceTimerRef.current === null) return;
    window.clearTimeout(voiceCallSilenceTimerRef.current);
    voiceCallSilenceTimerRef.current = null;
  }, []);

  const endVoiceCall = useCallback(() => {
    voiceCallOpenRef.current = false;
    voiceCallSubmitGenerationRef.current += 1;
    voiceCallAbort.current?.abort(); voiceCallAbort.current = null;
    voiceCallSubmittingRef.current = false;
    clearVoiceCallSilenceTimer();
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    void voiceCallSessionRef.current?.cancel();
    voiceCallSessionRef.current = null;
    voiceCallSpeakerRef.current?.cancel();
    voiceCallSpeakerRef.current = null;
    setVoiceCallOpen(false);
    voiceCallMutedRef.current = false;
    setVoiceCallMuted(false);
    setVoiceCallPhase("idle");
    setVoiceCallTranscript("");
    voiceCallAssistantTurnRef.current = null;
    voiceCallAssistantTextRef.current = "";
    voiceCallInterruptionActiveRef.current = false;
    voiceCallPeakDbRef.current = null;
    setVoiceCallTurns([]);
    setVoiceCallError(null);
    setSending(false);
  }, [clearVoiceCallSilenceTimer]);

  const toggleVoiceCallMicrophone = useCallback(() => {
    if (!voiceCallOpenRef.current) return;
    const nextMuted = !voiceCallMutedRef.current;
    voiceCallMutedRef.current = nextMuted;
    setVoiceCallMuted(nextMuted);
    if (nextMuted) {
      clearVoiceCallSilenceTimer();
      voiceCallAbort.current?.abort();
      voiceCallAbort.current = null;
      const session = voiceCallSessionRef.current;
      voiceCallSessionRef.current = null;
      void session?.cancel().catch(() => undefined);
      if (!voiceCallSubmittingRef.current) setVoiceCallPhase("paused");
      return;
    }
    if (!voiceCallSubmittingRef.current) {
      setVoiceCallPhase("connecting");
      window.setTimeout(() => beginVoiceCallListeningRef.current(), 180);
    } else {
      window.setTimeout(() => beginVoiceCallInterruptionListeningRef.current(), 180);
    }
  }, [clearVoiceCallSilenceTimer]);

  const beginVoiceCallListening = useCallback(async () => {
    if (!voiceCallOpenRef.current || voiceCallMutedRef.current || voiceCallSessionRef.current || voiceCallSubmittingRef.current) return;
    clearVoiceCallSilenceTimer();
    voiceCallTranscriptRef.current = "";
    voiceCallPeakDbRef.current = null;
    setVoiceCallTranscript("");
    setVoiceCallError(null);
    setVoiceCallPhase("listening");
    const controller = new AbortController();
    const previousController = voiceCallAbort.current;
    voiceCallAbort.current = controller;
    previousController?.abort();
    try {
      const session = await startVoiceInput({
        locale,
        signal: controller.signal,
        onLevel: (decibels) => {
          voiceCallPeakDbRef.current = Math.max(voiceCallPeakDbRef.current ?? -80, decibels);
        },
        onTranscript: (transcript, isFinal) => {
          if (controller.signal.aborted || !voiceCallOpenRef.current || voiceCallSubmittingRef.current) return;
          const normalized = transcript.trim();
          if (!normalized) return;
          voiceCallTranscriptRef.current = normalized;
          setVoiceCallTranscript(normalized);
          clearVoiceCallSilenceTimer();
          voiceCallSilenceTimerRef.current = window.setTimeout(
            () => finalizeVoiceCallInputRef.current(),
            voiceEndpointDelayMs(normalized, isFinal),
          );
        },
        onEnd: () => {
          if (controller.signal.aborted) return;
          voiceCallSessionRef.current = null;
          if (!voiceCallOpenRef.current || voiceCallSubmittingRef.current) return;
          clearVoiceCallSilenceTimer();
          voiceCallSilenceTimerRef.current = window.setTimeout(
            () => voiceCallTranscriptRef.current.trim()
              ? finalizeVoiceCallInputRef.current()
              : beginVoiceCallListeningRef.current(),
            voiceCallTranscriptRef.current.trim()
              ? voiceEndpointDelayMs(voiceCallTranscriptRef.current, true)
              : 300,
          );
        },
        onError: (voiceError) => {
          if (controller.signal.aborted || !voiceCallOpenRef.current) return;
          voiceCallSubmittingRef.current = true;
          setVoiceCallError(voiceErrorText(voiceError));
          setVoiceCallPhase("error");
        },
      });
      if (controller.signal.aborted || !voiceCallOpenRef.current || voiceCallSubmittingRef.current) {
        await session.cancel();
        return;
      }
      voiceCallSessionRef.current = session;
    } catch (voiceError) {
      if (controller.signal.aborted || !voiceCallOpenRef.current) return;
      voiceCallSubmittingRef.current = true;
      setVoiceCallError(voiceErrorText(voiceError as VoiceInputError));
      setVoiceCallPhase("error");
    }
  }, [clearVoiceCallSilenceTimer, locale, voiceErrorText]);
  beginVoiceCallListeningRef.current = () => void beginVoiceCallListening();

  const beginVoiceCallInterruptionListening = useCallback(async () => {
    if (!voiceCallOpenRef.current || voiceCallMutedRef.current || voiceCallSessionRef.current || !voiceCallSubmittingRef.current) return;
    voiceCallPeakDbRef.current = null;
    voiceCallInterruptionActiveRef.current = false;
    const controller = new AbortController();
    const previousController = voiceCallAbort.current;
    voiceCallAbort.current = controller;
    previousController?.abort();
    try {
      const session = await startVoiceInput({
        locale,
        signal: controller.signal,
        onLevel: (decibels) => {
          voiceCallPeakDbRef.current = Math.max(voiceCallPeakDbRef.current ?? -80, decibels);
        },
        onTranscript: (transcript, isFinal) => {
          if (controller.signal.aborted || !voiceCallOpenRef.current) return;
          const normalized = transcript.trim();
          if (!normalized) return;
          const accepted = voiceCallInterruptionActiveRef.current || isRecognizedInterruptionCandidate({
            transcript: normalized,
            locale,
            peakDb: voiceCallPeakDbRef.current,
            referenceDb: voiceCallReferenceDbRef.current,
            assistantText: voiceCallAssistantTextRef.current,
          });
          if (!accepted) return;
          if (!voiceCallInterruptionActiveRef.current) {
            voiceCallInterruptionActiveRef.current = true;
            voiceCallSubmitGenerationRef.current += 1;
            voiceCallSubmittingRef.current = false;
            streamAbortRef.current?.abort();
            voiceCallSpeakerRef.current?.cancel();
            const interruptedTurnId = voiceCallAssistantTurnRef.current;
            if (interruptedTurnId) {
              setVoiceCallTurns((current) => current.map((turn) => turn.id === interruptedTurnId ? { ...turn, streaming: false } : turn));
            }
            voiceCallAssistantTurnRef.current = null;
            setSending(false);
            setVoiceCallPhase("listening");
          }
          voiceCallTranscriptRef.current = normalized;
          setVoiceCallTranscript(normalized);
          clearVoiceCallSilenceTimer();
          voiceCallSilenceTimerRef.current = window.setTimeout(
            () => finalizeVoiceCallInputRef.current(),
            voiceEndpointDelayMs(normalized, isFinal),
          );
        },
        onEnd: () => {
          if (controller.signal.aborted) return;
          voiceCallSessionRef.current = null;
          clearVoiceCallSilenceTimer();
          if (!voiceCallOpenRef.current) return;
          if (voiceCallInterruptionActiveRef.current && voiceCallTranscriptRef.current.trim()) {
            voiceCallSilenceTimerRef.current = window.setTimeout(
              () => finalizeVoiceCallInputRef.current(),
              voiceEndpointDelayMs(voiceCallTranscriptRef.current, true),
            );
          } else if (voiceCallSubmittingRef.current && !voiceCallMutedRef.current) {
            window.setTimeout(() => beginVoiceCallInterruptionListeningRef.current(), 180);
          }
        },
        onError: (voiceError) => {
          if (controller.signal.aborted || !voiceCallOpenRef.current) return;
          if (voiceCallInterruptionActiveRef.current) {
            setVoiceCallError(voiceErrorText(voiceError));
            setVoiceCallPhase("error");
          }
        },
      });
      if (controller.signal.aborted || !voiceCallOpenRef.current || (!voiceCallSubmittingRef.current && !voiceCallInterruptionActiveRef.current)) {
        await session.cancel();
        return;
      }
      voiceCallSessionRef.current = session;
    } catch (voiceError) {
      if (controller.signal.aborted || !voiceCallOpenRef.current) return;
      if (voiceCallInterruptionActiveRef.current) {
        setVoiceCallError(voiceErrorText(voiceError as VoiceInputError));
        setVoiceCallPhase("error");
      }
    }
  }, [clearVoiceCallSilenceTimer, locale, voiceErrorText]);
  beginVoiceCallInterruptionListeningRef.current = () => void beginVoiceCallInterruptionListening();

  const submitVoiceCallTurn = useCallback(async (message: string) => {
    if (!voiceCallOpenRef.current || !message.trim()) return;
    if (speechEnabled && !isAiSpeechSupported()) {
      setVoiceCallError(locale === "zh" ? "当前设备不支持语音播放。" : "Speech playback is unavailable on this device.");
      setVoiceCallPhase("error");
      voiceCallSubmittingRef.current = false;
      return;
    }

    const submitGeneration = ++voiceCallSubmitGenerationRef.current;
    voiceCallSubmittingRef.current = true;
    voiceCallInterruptionActiveRef.current = false;
    voiceCallAssistantTextRef.current = "";
    setSending(true);
    setVoiceCallError(null);
    setVoiceCallPhase("thinking");
    const assistantTurnId = crypto.randomUUID();
    voiceCallAssistantTurnRef.current = assistantTurnId;
    setVoiceCallTurns((current) => [...current, { id: assistantTurnId, role: "assistant", text: "", streaming: true }]);
    const controller = new AbortController();
    streamAbortRef.current?.abort();
    streamAbortRef.current = controller;
    const speaker = speechEnabled ? createStreamingAiSpeaker(profile, locale) : null;
    voiceCallSpeakerRef.current?.cancel();
    voiceCallSpeakerRef.current = speaker;
    speaker?.start();
    window.setTimeout(() => beginVoiceCallInterruptionListeningRef.current(), 120);
    try {
      const conversation = await prepareConversationForMessage();
      if (controller.signal.aborted || submitGeneration !== voiceCallSubmitGenerationRef.current) return;
      const result = await sendAiMessage({
        userId: user.id,
        message,
        history: conversation.history,
        archiveId: conversation.archiveId,
        lang: locale,
        profile,
        responseMode: "voice",
        signal: controller.signal,
        onUserMessage: (userMessage) => { presentMessage(userMessage); setMessages((current) => [...(conversation.rolledOver ? [] : current), userMessage]); },
        onStatus: () => {
          if (voiceCallOpenRef.current && submitGeneration === voiceCallSubmitGenerationRef.current) setVoiceCallPhase("thinking");
        },
        onDelta: (content) => {
          if (!voiceCallOpenRef.current || submitGeneration !== voiceCallSubmitGenerationRef.current) return;
          voiceCallAssistantTextRef.current = content;
          setVoiceCallPhase("speaking");
          setVoiceCallTurns((current) => current.map((turn) => turn.id === assistantTurnId ? { ...turn, text: content, streaming: true } : turn));
          speaker?.update(content);
        },
      });
      if (submitGeneration !== voiceCallSubmitGenerationRef.current) throw new DOMException("Voice reply interrupted", "AbortError");
      speaker?.finish(spokenAssistantMessage(result.assistantMessage.content));
      setVoiceCallTurns((current) => current.map((turn) => turn.id === assistantTurnId ? { ...turn, text: result.assistantMessage.content, streaming: false } : turn));
      voiceCallAssistantTurnRef.current = null;
      presentMessage(result.assistantMessage);
      setMessages((current) => [...current, result.assistantMessage]);
      const recognizedEntry = parseStructuredEntry(message, locale, {
        dataType: result.dataType,
        extractedData: result.extractedData,
        confidence: result.extractionConfidence,
      }, { allowLocalHealthFallback: isDemoMode() });
      setPendingEntry(recognizedEntry);
      setPendingEntryMessageId(recognizedEntry ? result.assistantMessage.id : null);
      setEditingEntry(false);
      if (!recognizedEntry) onConversationCompleted?.({ celebrate: false });
      await speaker?.whenDone();
      if (!voiceCallOpenRef.current || submitGeneration !== voiceCallSubmitGenerationRef.current) return;
      const interruptionSession = voiceCallSessionRef.current;
      voiceCallSessionRef.current = null;
      voiceCallAbort.current?.abort();
      voiceCallAbort.current = null;
      await interruptionSession?.cancel().catch(() => undefined);
      voiceCallSubmittingRef.current = false;
      if (voiceCallMutedRef.current) setVoiceCallPhase("paused");
      else {
        setVoiceCallPhase("connecting");
        window.setTimeout(() => beginVoiceCallListeningRef.current(), 360);
      }
    } catch (callError) {
      speaker?.cancel();
      if (!voiceCallOpenRef.current || submitGeneration !== voiceCallSubmitGenerationRef.current) return;
      setVoiceCallTurns((current) => current.map((turn) => turn.id === assistantTurnId ? { ...turn, streaming: false } : turn));
      voiceCallAssistantTurnRef.current = null;
      voiceCallSubmittingRef.current = false;
      if (!controller.signal.aborted && !(callError instanceof Error && callError.name === "AbortError")) {
        setVoiceCallError(callError instanceof Error ? callError.message : String(callError));
        setVoiceCallPhase("error");
      }
    } finally {
      if (streamAbortRef.current === controller) streamAbortRef.current = null;
      if (voiceCallSpeakerRef.current === speaker) voiceCallSpeakerRef.current = null;
      if (submitGeneration === voiceCallSubmitGenerationRef.current) setSending(false);
    }
  }, [locale, onConversationCompleted, prepareConversationForMessage, presentMessage, profile, speechEnabled, user.id]);
  submitVoiceCallTurnRef.current = (message) => void submitVoiceCallTurn(message);

  const finalizeVoiceCallInput = useCallback(async () => {
    if (!voiceCallOpenRef.current || voiceCallSubmittingRef.current) return;
    clearVoiceCallSilenceTimer();
    const message = voiceCallTranscriptRef.current.trim();
    if (!message) {
      beginVoiceCallListeningRef.current();
      return;
    }
    voiceCallSubmittingRef.current = true;
    if (voiceCallPeakDbRef.current != null) voiceCallReferenceDbRef.current = voiceCallPeakDbRef.current;
    voiceCallInterruptionActiveRef.current = false;
    setVoiceCallTurns((current) => [...current, { id: crypto.randomUUID(), role: "user", text: message }]);
    voiceCallTranscriptRef.current = "";
    setVoiceCallTranscript("");
    const session = voiceCallSessionRef.current;
    voiceCallSessionRef.current = null;
    if (session) await session.stop();
    if (!voiceCallOpenRef.current) return;
    submitVoiceCallTurnRef.current(message);
  }, [clearVoiceCallSilenceTimer]);
  finalizeVoiceCallInputRef.current = () => void finalizeVoiceCallInput();

  useEffect(() => {
    if (!voiceCallOpen || voiceCallPhase !== "connecting") return undefined;
    const timer = window.setTimeout(() => beginVoiceCallListeningRef.current(), 420);
    return () => window.clearTimeout(timer);
  }, [voiceCallOpen, voiceCallPhase]);

  useEffect(() => {
    onVoiceCallViewChange?.(voiceCallOpen);
  }, [onVoiceCallViewChange, voiceCallOpen]);

  const stopVoiceInput = useCallback(async (cancel = false) => {
    voiceStopIntentRef.current = cancel ? "cancel" : "stop";
    const session = voiceSessionRef.current;
    voiceSessionRef.current = null;
    if (!session) {
      if (voiceStarting.current) {
        voiceGeneration.current++;
        voiceInputAbort.current?.abort();
        setVoiceState("idle");
        if (cancel) setInput(voiceInitialInputRef.current);
      }
      return;
    }
    try {
      await (cancel ? session.cancel() : session.stop());
    } finally {
      if (cancel) setInput(voiceInitialInputRef.current);
      setVoiceState("idle");
    }
  }, []);

  const beginVoiceInput = useCallback(async () => {
    if (!active || sending || voiceState !== "idle" || voiceStarting.current) return;
    voiceStarting.current = true;
    const generation = ++voiceGeneration.current;
    voiceInputAbort.current?.abort();
    const controller = new AbortController(); voiceInputAbort.current = controller;
    let ended = false;
    speechRef.current?.cancel();
    voiceInitialInputRef.current = input;
    voiceStopIntentRef.current = null;
    setError(null);
    setMediaNotice(null);
    setVoiceState("starting");
    try {
      const session = await startVoiceInput({
        locale,
        signal: controller.signal,
        onTranscript: (transcript) => { if (generation === voiceGeneration.current) setInput([voiceInitialInputRef.current.trim(), transcript].filter(Boolean).join(" ")); },
        onEnd: () => {
          ended = true;
          if (generation !== voiceGeneration.current) return;
          voiceSessionRef.current = null;
          setVoiceState("idle");
        },
        onError: (voiceError) => { if (generation === voiceGeneration.current) setError(voiceErrorText(voiceError)); },
      });
      if (generation !== voiceGeneration.current || ended) { await session.cancel(); return; }
      const stopIntent = voiceStopIntentRef.current;
      if (stopIntent) {
        await (stopIntent === "cancel" ? session.cancel() : session.stop());
        if (stopIntent === "cancel") setInput(voiceInitialInputRef.current);
        setVoiceState("idle");
        return;
      }
      voiceSessionRef.current = session;
      setVoiceState("listening");
    } catch (voiceError) {
      if (generation !== voiceGeneration.current) return;
      setVoiceState("idle");
      setError(voiceErrorText(voiceError as VoiceInputError));
    } finally { voiceStarting.current = false; }
  }, [active, input, locale, sending, voiceErrorText, voiceState]);

  useEffect(() => {
    if (voiceRequestId <= 0 || voiceRequestId === handledVoiceRequestRef.current) return;
    handledVoiceRequestRef.current = voiceRequestId;
    void beginVoiceInput();
  }, [beginVoiceInput, voiceRequestId]);

  useEffect(() => {
    if (voiceReleaseId <= 0 || voiceReleaseId === handledVoiceReleaseRef.current) return;
    handledVoiceReleaseRef.current = voiceReleaseId;
    void stopVoiceInput(voiceReleaseCancelled);
  }, [stopVoiceInput, voiceReleaseCancelled, voiceReleaseId]);

  const openComposerCamera = () => {
    setAttachmentMenuOpen(false);
    interruptMedia();
    setCameraOpen(true);
  };

  const openComposerPhotoLibrary = () => {
    setAttachmentMenuOpen(false);
    if (pendingPhotosRef.current.length >= CHAT_IMAGE_MAX_COUNT) {
      setMediaNotice(locale === "zh" ? "一次最多可以选 4 张图片哦。" : "You can choose up to 4 images at a time.");
      return;
    }
    photoInputRef.current?.click();
  };

  const openComposerDocumentPicker = () => {
    setAttachmentMenuOpen(false);
    documentInputRef.current?.click();
  };

  const handleComposerDocument = async (file: File | null) => {
    if (!file || sending || photoAnalyzing) return;
    if (pendingPhotosRef.current.length) {
      setMediaNotice(locale === "zh" ? "请先发送或移除待发送的照片，再选择文件。" : "Send or remove the pending photos before choosing a document.");
      return;
    }
    const request = ++attachmentReadRef.current.version;
    setAttachmentMenuOpen(false);
    setError(null);
    try {
      const document = await readChatDocument(file);
      if (request !== attachmentReadRef.current.version) return;
      setPendingDocument(document);
      setPendingPhotoPreview(null);
    } catch (documentError) {
      if (request !== attachmentReadRef.current.version) return;
      const code = documentError instanceof Error ? documentError.message : "unsupported";
      setError(locale === "zh"
        ? (code === "too_large" ? "这个文件过大，请换一个较小的文件。" : "无法读取这个文件，请换用文本、Markdown、CSV 或 JSON 文件。")
        : (code === "too_large" ? "This file is too large. Choose a smaller one." : "This file could not be read. Choose a text, Markdown, CSV, or JSON file."));
    }
  };

  const beginComposerVoice = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (sending || photoAnalyzing) return;
    voicePointerActiveRef.current = true;
    voicePointerStartYRef.current = event.clientY;
    setVoiceCancelArmed(false);
    setAttachmentMenuOpen(false);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    void beginVoiceInput();
  };

  const moveComposerVoice = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!voicePointerActiveRef.current) return;
    const cancelArmed = voicePointerStartYRef.current - event.clientY >= 58;
    setVoiceCancelArmed((current) => {
      if (cancelArmed !== current) navigator.vibrate?.(cancelArmed ? 12 : 5);
      return cancelArmed;
    });
  };

  const finishComposerVoice = (event: ReactPointerEvent<HTMLButtonElement>, forceCancel = false) => {
    if (!voicePointerActiveRef.current) return;
    voicePointerActiveRef.current = false;
    const cancel = forceCancel || voicePointerStartYRef.current - event.clientY >= 58;
    void stopVoiceInput(cancel);
    setVoiceCancelArmed(false);
  };

  const interruptMedia = useCallback((simulated = false) => {
    const wasActive = mediaActive.current || voiceCallOpenRef.current;
    voiceGeneration.current++;
    voiceInputAbort.current?.abort(); voiceInputAbort.current = null;
    voiceStopIntentRef.current = "cancel";
    voicePointerActiveRef.current = false;
    const session = voiceSessionRef.current; voiceSessionRef.current = null;
    void session?.cancel().catch(() => undefined);
    speechRef.current?.cancel();
    if (voiceCallOpenRef.current) {
      const transcript = voiceCallTranscriptRef.current.trim();
      if (transcript && !voiceCallSubmittingRef.current) setInput((current) => [current.trim(), transcript].filter(Boolean).join(" "));
      endVoiceCall();
    }
    setVoiceState("idle"); setVoiceCancelArmed(false); setAudioPlaying(false);
    if (simulated) setMediaNotice("");
    else if (wasActive) setMediaNotice(locale === "zh" ? "录音与播放已停止，文字已保留。" : "Recording and playback stopped. Your text is kept.");
  }, [endVoiceCall, locale]);
  usePreviewActivity(voiceState !== "idle" || (voiceCallOpen && voiceCallPhase !== "speaking") ? "recording" : "playback", active && !cameraOpen && (voiceState !== "idle" || voiceCallOpen || audioPlaying) ? "running" : null, () => interruptMedia(true));
  useEffect(() => {
    if (!active) { interruptMedia(); setCameraOpen(false); }
    const hide = () => { if (document.hidden) interruptMedia(); };
    const leave = () => interruptMedia();
    document.addEventListener("visibilitychange", hide); window.addEventListener("pagehide", leave);
    return () => { document.removeEventListener("visibilitychange", hide); window.removeEventListener("pagehide", leave); };
  }, [active, interruptMedia]);

  useEffect(() => {
    if (!attachmentMenuOpen) return undefined;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && attachmentControlRef.current?.contains(event.target)) return;
      setAttachmentMenuOpen(false);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAttachmentMenuOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [attachmentMenuOpen]);

  useEffect(() => () => {
    voiceGeneration.current++;
    voiceInputAbort.current?.abort(); voiceCallAbort.current?.abort();
    photoObjectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    photoObjectUrlsRef.current.clear();
    voiceCallOpenRef.current = false;
    voiceCallSubmittingRef.current = false;
    clearVoiceCallSilenceTimer();
    void voiceCallSessionRef.current?.cancel();
    voiceCallSessionRef.current = null;
    voiceCallSpeakerRef.current?.cancel();
    voiceCallSpeakerRef.current = null;
    speechRef.current?.cancel();
    speechRef.current = null;
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    void voiceSessionRef.current?.cancel();
    voiceSessionRef.current = null;
  }, [clearVoiceCallSilenceTimer]);

  const structuredConfirmation = pendingEntry ? (
    <section className="structured-confirmation" data-structured-confirmation={pendingEntry.type}>
      {pendingEntry.type !== "nutrition" && <header className="structured-confirmation-title">
        <h2>{locale === "zh" ? "识别结果" : "Recognized data"}</h2>
      </header>}
      <div className="structured-record-list">
        {(pendingEntry.entries ?? [pendingEntry]).map((record) => record.type === "nutrition" ? (
          <NutritionStructuredConfirmation
            key={record.id}
            record={record}
            locale={locale}
            editing={editingEntry}
            onFieldChange={(fieldId, value) => setPendingEntry((current) => current ? updateStructuredEntryField(current, fieldId, value) : current)}
            onClose={() => { setPendingEntry(null); setPendingEntryMessageId(null); setEditingEntry(false); }}
          />
        ) : (
          <section className="structured-record" key={record.id} data-structured-record={record.type}>
            <h3>{record.title}</h3>
            <div className="structured-field-list">
              {record.fields.map((field) => (
                <label className="structured-field-row" key={field.id}>
                  <span>{field.label}</span>
                  {editingEntry && !field.readOnly ? (
                    <span className="structured-field-editor">
                      <input
                        aria-label={`${field.label}${locale === "zh" ? "数值" : " value"}`}
                        inputMode={field.valueType === "number" ? "decimal" : "text"}
                        value={field.value}
                        onChange={(event) => setPendingEntry((current) => current ? updateStructuredEntryField(current, field.id, event.target.value) : current)}
                      />
                      {field.unit && <em>{field.unit}</em>}
                    </span>
                  ) : (
                    <strong>{field.value}{field.unit ? ` ${field.unit}` : ""}</strong>
                  )}
                </label>
              ))}
            </div>
          </section>
        ))}
      </div>
      <footer>
        <button type="button" className={editingEntry ? "active" : ""} onClick={() => setEditingEntry((current) => !current)} aria-label={locale === "zh" ? "逐项编辑" : "Edit fields"}>{editingEntry ? <Check size={18} /> : <Pencil size={18} />}</button>
        {pendingEntry.type !== "nutrition" && <button type="button" onClick={() => { setPendingEntry(null); setPendingEntryMessageId(null); setEditingEntry(false); }} aria-label={locale === "zh" ? "取消" : "Cancel"}><X size={18} /></button>}
        <button type="button" data-confirm-structured onClick={() => void confirmPendingEntry()} disabled={savingEntry}>{pendingEntry.type !== "nutrition" && <Check size={18} />}<span>{locale === "zh" ? "确认保存" : "Confirm"}</span></button>
      </footer>
    </section>
  ) : null;

  if (loading) return <div className="chat-layout"><PageSkeleton variant="ai" /></div>;
  if (historyOpen) return <ConversationHistoryCalendar
    locale={locale}
    deviceDate={deviceDayKey}
    snapshots={history}
    activeArchiveId={viewingArchiveId}
    deletingArchiveId={deletingArchiveId}
    busy={resuming || sending || photoAnalyzing}
    onOpen={(snapshot) => { void openArchivedConversation(snapshot); }}
    onDelete={(snapshot) => { void removeArchivedConversation(snapshot); }}
  />;
  if (voiceCallOpen) return <AiVoiceCallPage
    locale={locale}
    phase={voiceCallPhase}
    transcript={voiceCallTranscript}
    turns={voiceCallTurns}
    error={voiceCallError}
    muted={voiceCallMuted}
    speechEnabled={speechEnabled}
    onToggleSpeech={onToggleSpeech}
    onToggleMicrophone={toggleVoiceCallMicrophone}
    onClearTranscript={() => setVoiceCallTurns([])}
    onRetry={() => {
      voiceCallSubmittingRef.current = false;
      setVoiceCallError(null);
      setVoiceCallPhase("connecting");
    }}
    onEnd={endVoiceCall}
  />;
  return (
    <div className="chat-layout" ref={layoutRef} onPointerDownCapture={() => { if (revealPending) finishReveal(); }}>
      {cameraOpen && <CameraCapture locale={locale} facing="environment" onClose={() => setCameraOpen(false)} onFallback={() => { setCameraOpen(false); cameraInputRef.current?.click(); }} onCapture={(file) => { setCameraOpen(false); void handleComposerPhoto(file); }} />}
      {mediaNotice && <p className="chat-media-notice" role="status">{mediaNotice}<button type="button" onClick={() => setMediaNotice(null)} aria-label={locale === "zh" ? "关闭中断提示" : "Dismiss interruption notice"}><X size={16} /></button></p>}
      <div className="chat-list" ref={listRef} onScroll={() => {
        const list = listRef.current;
        if (!list) return;
        const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
        // New rows can cause a browser scroll event; only an upward move means
        // the reader left the bottom. Arrival itself must not disable following.
        if (list.scrollTop < previousScrollTop.current - 1 || nearBottom) followLatest.current = nearBottom;
        previousScrollTop.current = list.scrollTop;
      }} onClick={event => { if (revealPending && !(event.target as HTMLElement).closest("button,a,input,textarea")) finishReveal(); }}>
        {messages.map((message, messageIndex) => {
          const isUser = message.role === "user";
          const parts = chatMessageParts(message);
          return (
            <Fragment key={message.id}>
              {startsChatTimeGroup(messages, messageIndex) && <p className="chat-time-divider"><time dateTime={message.created_at}>{formatChatTimeMarker(message.created_at, locale)}</time></p>}
              {parts.slice(0, revealPending?.id === message.id ? revealPending.shown : parts.length).map((part, partIndex) => {
                const sticker = part.type === "sticker" ? getChatSticker(part.id) : null;
                const previews = isUser ? photoPreviews[message.id] : undefined;
                const text = part.type === "text" ? part.text : "";
                const caption = previews ? text.replace(/^\[\d+ (?:张图片|images?)\](?:\n|$)/, "") : text;
                return <div key={`${message.id}:${partIndex}`} data-message-id={message.id} data-reply-part={partIndex} className={["chat-message-row", isUser ? "user" : "assistant", partIndex ? "is-continuation" : "", freshMessageIds.has(message.id) ? "chat-message-new" : ""].join(" ")}>
                {!isUser && partIndex === 0 && (
                  <span className="chat-avatar assistant" aria-hidden="true">
                    <svg viewBox="160 215 1030 845" focusable="false"><image href={companionAvatar} width="1254" height="1254" /></svg>
                  </span>
                )}
                <article className={`chat-bubble ${isUser ? "user" : "assistant"}${sticker ? " chat-sticker-bubble" : ""}`}>
                  {previews && (
                    <div className="chat-photo-grid" data-photo-count={previews.length}>
                      {previews.map((url, index) => <img key={url} className="chat-photo-preview" src={url} alt={locale === "zh" ? `图片 ${index + 1}` : `Image ${index + 1}`} data-chat-photo="saved" />)}
                    </div>
                  )}
                  {sticker && <img className="chat-sticker-image" src={sticker.imageSrc} alt={chatStickerLabel(sticker, locale)} draggable={false} />}
                  {caption && !sticker && <p>{caption}</p>}
                </article>
                {isUser && (
                  <span className="chat-avatar user" aria-hidden="true">
                    {profile?.avatar_url && !avatarLoadFailed
                      ? <img src={profile.avatar_url} alt="" onError={() => void retryUserAvatar()} />
                      : (profile?.username?.trim().slice(0, 1).toUpperCase() || user.email?.slice(0, 1).toUpperCase() || "N")}
                  </span>
                )}
              </div>;
              })}
              {!isUser && pendingEntryMessageId === message.id && revealPending?.id !== message.id && structuredConfirmation}
            </Fragment>
          );
        })}
        {pendingPhotoPreview && (
          <Fragment>
          {startsChatTimeGroupAfter(messages, streamingPreview?.startedAt ?? new Date().toISOString()) && <p className="chat-time-divider"><time dateTime={streamingPreview?.startedAt}>{formatChatTimeMarker(streamingPreview?.startedAt ?? new Date().toISOString(), locale)}</time></p>}
          <div className="chat-message-row user chat-photo-pending" aria-live="polite">
            <article className="chat-bubble user">
              <img className="chat-photo-preview" src={pendingPhotoPreview} alt={locale === "zh" ? "正在查看的图片" : "Image being analyzed"} data-chat-photo="analyzing" />
              <p><LoaderCircle size={14} aria-hidden="true" />{locale === "zh" ? "正在看看图片…" : "Taking a look…"}</p>
            </article>
            <span className="chat-avatar user" aria-hidden="true">
              {profile?.avatar_url && !avatarLoadFailed
                ? <img src={profile.avatar_url} alt="" onError={() => void retryUserAvatar()} />
                : (profile?.username?.trim().slice(0, 1).toUpperCase() || user.email?.slice(0, 1).toUpperCase() || "N")}
            </span>
          </div>
          </Fragment>
        )}
        {streamingPreview && (
          <Fragment>
          {!pendingPhotoPreview && startsChatTimeGroupAfter(messages, streamingPreview.startedAt) && <p className="chat-time-divider"><time dateTime={streamingPreview.startedAt}>{formatChatTimeMarker(streamingPreview.startedAt, locale)}</time></p>}
          <div className="chat-message-row assistant ai-streaming-row" data-ai-streaming="true" aria-live="polite">
            <span className="chat-avatar assistant" aria-hidden="true">
              <svg viewBox="160 215 1030 845" focusable="false"><image href={companionAvatar} width="1254" height="1254" /></svg>
            </span>
            <article className="chat-bubble assistant streaming">
              {streamingPreview.status ? (
                <p
                  className={`ai-processing-status tone-${streamingPreview.status.tone}`}
                  data-ai-processing-step={streamingPreview.status.id}
                  data-ai-processing-tone={streamingPreview.status.tone}
                  key={streamingPreview.status.id}
                >
                  <span aria-hidden="true" />
                  {streamingPreview.status.label}
                </p>
              ) : (
                <p className="ai-streaming-content">
                  {streamingPreview.content}
                  {!streamingPreview.interrupted && <span className="ai-streaming-cursor" aria-hidden="true" />}
                </p>
              )}
              {streamingPreview.interrupted && (
                <div className="ai-streaming-interrupted" role="status">
                  <span>{locale === "zh" ? "回复中断，已保留上面的内容" : "Reply interrupted; received text was kept"}</span>
                  {retryRequest && <button type="button" disabled={sending} onClick={() => void retryInterruptedReply()}>{locale === "zh" ? "继续生成" : "Try again"}</button>}
                </div>
              )}
            </article>
          </div>
          </Fragment>
        )}
      </div>

      {error && <p className="error-text">{error}</p>}

      <form className={["chat-composer", voiceState !== "idle" ? "voice-active" : "", attachmentMenuOpen ? "attachment-open" : "", photoAnalyzing ? "photo-analyzing" : "", pendingDocument ? "has-document" : "", pendingPhotos.length ? "has-photos" : ""].filter(Boolean).join(" ")} onSubmit={submit}>
        {pendingPhotos.length > 0 && <div className="chat-pending-photos" aria-label={locale === "zh" ? "待发送照片" : "Photos ready to send"}>
          {pendingPhotos.map((photo, index) => <span key={photo.id}>
            <img src={photo.previewUrl} alt={locale === "zh" ? `待发送照片 ${index + 1}` : `Pending photo ${index + 1}`} />
            <button type="button" onClick={() => removePendingPhoto(photo.id)} aria-label={locale === "zh" ? `移除照片 ${index + 1}` : `Remove photo ${index + 1}`}><X size={13} /></button>
          </span>)}
        </div>}
        {pendingDocument && (
          <div className="chat-pending-document" aria-live="polite">
            <FileText size={17} aria-hidden="true" />
            <span>{pendingDocument.name}</span>
            <button type="button" onClick={() => setPendingDocument(null)} aria-label={locale === "zh" ? "移除文件" : "Remove file"}>
              <X size={15} />
            </button>
          </div>
        )}
        <div className="chat-attachment-control" ref={attachmentControlRef}>
          <button
            className="chat-attachment-trigger"
            type="button"
            disabled={sending || photoAnalyzing || resuming}
            aria-expanded={attachmentMenuOpen}
            aria-controls="chat-attachment-menu"
            aria-label={locale === "zh" ? "添加附件" : "Add attachment"}
            title={locale === "zh" ? "添加附件" : "Add attachment"}
            onClick={() => setAttachmentMenuOpen((open) => !open)}
          >
            <Plus size={22} />
          </button>
          {attachmentMenuOpen && (
            <div className="chat-attachment-menu" id="chat-attachment-menu" role="menu">
              <button type="button" role="menuitem" onClick={openComposerPhotoLibrary}>
                <ImageIcon size={19} aria-hidden="true" />
                <span>{locale === "zh" ? "上传照片" : "Photo library"}</span>
              </button>
              <button type="button" role="menuitem" onClick={openComposerDocumentPicker}>
                <FileText size={19} aria-hidden="true" />
                <span>{locale === "zh" ? "上传文件" : "Choose file"}</span>
              </button>
              <button type="button" role="menuitem" onClick={openComposerCamera}>
                <Camera size={19} aria-hidden="true" />
                <span>{locale === "zh" ? "拍照" : "Take photo"}</span>
              </button>
              <button type="button" role="menuitem" onClick={() => { setAttachmentMenuOpen(false); setStickersOpen(true); }}>
                <Smile size={19} aria-hidden="true" />
                <span>{locale === "zh" ? "表情" : "Stickers"}</span>
              </button>
            </div>
          )}
          <PhotoInput locale={locale} onError={setError}
            key={`library-${attachmentContext}`}
            ref={photoInputRef}
            className="chat-attachment-input chat-photo-input"
            type="file"
            accept={chatAttachmentAccept.images}
            limit={CHAT_IMAGE_MAX_COUNT - pendingPhotos.length}
            onFiles={handleComposerPhotos}
          />
          <input
            ref={documentInputRef}
            key={`document-${attachmentContext}`}
            className="chat-attachment-input chat-document-input"
            type="file"
            accept={`${chatAttachmentAccept.documents},${chatAttachmentAccept.images}`}
            multiple
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = "";
              const photos = files.filter(isChatImageFile);
              if (photos.length) handleComposerPhotos(photos);
              else if (files.length === 1) void handleComposerDocument(files[0]);
              if (files.length > photos.length && files.length > 1) setMediaNotice(locale === "zh"
                ? "文本文件请每次单独选择一个。"
                : "Select one text document at a time.");
            }}
          />
          <PhotoInput locale={locale} onError={setError}
            key={`camera-${attachmentContext}`}
            ref={cameraInputRef}
            className="chat-attachment-input chat-camera-input"
            type="file"
            accept={chatAttachmentAccept.images}
            capture="environment"
            onFile={handleComposerPhoto}
          />
        </div>
        <div className="chat-input-shell">
          <input
            value={input}
            onChange={(e) => { if (voiceState !== "idle") interruptMedia(); setInput(e.target.value); }}
            placeholder={(voiceCancelArmed || externalVoiceCancelArmed)
              ? t("ai.voiceCancelHint")
              : voiceState === "starting"
                ? t("ai.voiceStarting")
                : voiceState === "listening"
                  ? t("ai.voiceListening")
                  : t("ai.placeholder")}
          />
        </div>
        <div className="chat-voice-control">
          <button
            className={["chat-voice-button", voiceState !== "idle" ? "active" : "", (voiceCancelArmed || externalVoiceCancelArmed) ? "cancel-armed" : ""].filter(Boolean).join(" ")}
            type="button"
            disabled={sending || photoAnalyzing || resuming}
            onPointerDown={beginComposerVoice}
            onPointerMove={moveComposerVoice}
            onPointerUp={(event) => finishComposerVoice(event)}
            onPointerCancel={(event) => finishComposerVoice(event, true)}
            onContextMenu={(event) => event.preventDefault()}
            onClick={(event) => {
              if (event.detail !== 0) return;
              if (voiceState === "idle") void beginVoiceInput();
              else void stopVoiceInput();
            }}
            aria-pressed={voiceState !== "idle"}
            aria-label={t("ai.voiceReleaseHint")}
            title={locale === "zh" ? "按住说话，上滑取消" : "Hold to speak, slide up to cancel"}
          >
            {photoAnalyzing ? <LoaderCircle className="chat-photo-spinner" size={20} /> : <Mic size={20} />}
          </button>
        </div>
        <button
          className="chat-send-button"
          type="submit"
          disabled={sending || resuming || (!input.trim() && !pendingDocument && pendingPhotos.length === 0)}
          aria-label={t("ai.send")}
          title={t("ai.send")}
        >
          <SendHorizontal size={21} />
        </button>
      </form>

      <ChatStickerPicker open={stickersOpen} onClose={() => setStickersOpen(false)} disabled={sending || resuming || photoAnalyzing} onSelect={(sticker) => void submit(undefined, sticker)} />


    </div>
  );
}
