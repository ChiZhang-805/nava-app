import type { User } from "@supabase/supabase-js";
import QuickRecordHint from '../../components/QuickRecordHint';
import {
  Bell,
  CalendarDays,
  Check,
  ListTodo,
  Languages,
  MessagesSquare,
  ScanFace,
  ShoppingCart,
  ShieldCheck,
  SmilePlus,
  TimerReset,
  Utensils,
  UsersRound,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ComponentType, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import homeSceneBackground from "../../assets/figma/home-option2/home-scene.png";
import homeTodoNotebook from "../../assets/figma/home-option2/home-todo-notebook.webp";
import "./home-scene-props.css";
import homeMascotStill from "../../assets/figma/home-option2/home-mascot.png";
import pullRefreshMascot from "../../assets/mascot/animated/loading-pull-refresh.webp";
import healthDietIcon from "../../assets/figma/option-two-icons/diet.svg";
import healthExerciseIcon from "../../assets/figma/option-two-icons/exercise.svg";
import healthFaceIcon from "../../assets/figma/option-two-icons/face.svg";
import healthFocusIcon from "../../assets/figma/option-two-icons/focus.svg";
import healthMoodIcon from "../../assets/figma/option-two-icons/mood.svg";
import healthSleepIcon from "../../assets/figma/option-two-icons/sleep.svg";
import { useLocale } from "../../i18n";
import AnimatedNumber from "../../components/AnimatedNumber";
import ModuleProgressRing from "../../components/ModuleProgressRing";
import { SkeletonBlock } from "../../components/PageSkeleton";
import InteractiveMascot from "../../components/InteractiveMascot";
import MascotImage from "../../components/MascotImage";
import {
  EnergyStatusIcon,
  MenuReferenceIcon,
  PointsStatusIcon,
  RunMetricIcon,
  SleepMetricIcon,
  type HomeReferenceIconProps,
} from "../../components/HomeReferenceIcons";
import { loadGrowthTotalPoints, type TodoItem } from "../../services/productivity";
import { getTodaySnapshot, getTrends } from "../../services/records";
import { buildHealthModuleProgress, healthModuleEntryView, healthModuleProgressLabel } from "../../services/healthReportPresentation";
import { buildHomeGuidance, homeDayPhase, homeGuidanceBubbleLines, isVerticalHomeSwipe } from "../../services/homeExperience";
import { HOME_PULL_THRESHOLD, motionName, pullVisualDistance, runViewTransition, selectionHaptic } from "../../services/appleMotion";
import {
  HOME_WIDGET_SLOT_COUNT,
  buildHomeWidgetPresentation,
  homeWidgetIdsFromLayout,
  homeWidgetLayoutFromIds,
  hydrateHomeWidgetLayout,
  loadHomeWidgetLayout,
  moveHomeWidgetByDirection,
  placeHomeWidgetInSlot,
  saveHomeWidgetLayout,
  type HomeWidgetDirection,
  type HomeWidgetId,
  type HomeWidgetSlot,
} from "../../services/homeWidgets";
import { syncContextualNotifications, type NavaNotificationItem, type NavaNotificationTarget } from "../../services/notifications";
import type { TodaySnapshot, TrendBundle } from "../../types";
import type { RecordModule } from "../records/RecordsScreen";
import HomeCalendarExperience from "../calendar/HomeCalendarExperience";
import AdvancedProfileScreen from "../profile/AdvancedProfileScreen";
import NotificationCenter from "../notifications/NotificationCenter";
import ReminderSettingsPage from "../notifications/ReminderSettingsPage";
import HomeWidgetEditor from "./HomeWidgetEditor";
import PointsShopExperience from "../rewards/PointsShopExperience";
import AdminConsole from "../admin/AdminConsole";
import TodayTodoPage from "../tasks/TodayTodoPage";

const MiyouSpace = lazy(() => import("../social/MiyouSpace"));

const healthEntries: Array<{
  id: RecordModule;
  labelKey: "records.exercise" | "records.diet" | "records.sleep" | "records.faceShort" | "records.focus" | "records.mood";
  className: string;
  icon: string;
}> = [
  { id: "exercise", labelKey: "records.exercise", className: "exercise", icon: healthExerciseIcon },
  { id: "diet", labelKey: "records.diet", className: "diet", icon: healthDietIcon },
  { id: "sleep", labelKey: "records.sleep", className: "sleep", icon: healthSleepIcon },
  { id: "face", labelKey: "records.faceShort", className: "face", icon: healthFaceIcon },
  { id: "focus", labelKey: "records.focus", className: "focus", icon: healthFocusIcon },
  { id: "mood", labelKey: "records.mood", className: "mood", icon: healthMoodIcon },
];

const homeWidgetIcons: Record<HomeWidgetId, ComponentType<HomeReferenceIconProps>> = {
  mood: SmilePlus,
  sleep: SleepMetricIcon,
  exercise: RunMetricIcon,
  diet: Utensils,
  face: ScanFace,
  focus: TimerReset,
};

const homeWidgetLabels: Record<HomeWidgetId, { zh: string; en: string }> = {
  mood: { zh: "情绪", en: "Mood" },
  sleep: { zh: "睡眠", en: "Sleep" },
  exercise: { zh: "运动", en: "Activity" },
  diet: { zh: "饮食", en: "Diet" },
  face: { zh: "面部", en: "Face" },
  focus: { zh: "专注", en: "Focus" },
};

const homeWidgetTargets: Record<HomeWidgetId, RecordModule> = {
  mood: "mood",
  sleep: "sleep",
  exercise: "exercise",
  diet: "diet",
  face: "face",
  focus: "focus",
};

const HOME_WIDGET_LONG_PRESS_MS = 440;
const HOME_WIDGET_PRESS_SLOP = 10;

type HomeWidgetPress = {
  id: HomeWidgetId;
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  targetSlot: number;
  active: boolean;
};

type HomeWidgetDragVisual = {
  id: HomeWidgetId;
  deltaX: number;
  deltaY: number;
  targetSlot: number;
};

export default function OptionTwoHome({
  user,
  refreshKey,
  deviceDate,
  view,
  onOpenRecord,
  onStartTodoFocus,
  onViewChange,
  onBack,
  onChanged,
  notifications,
  onOpenNotificationTarget,
  showInitialGuidance,
  onInitialGuidanceShown,
  isAdmin,
}: {
  user: User;
  refreshKey: number;
  deviceDate: string;
  view: string | null;
  onOpenRecord: (module?: RecordModule, view?: "editor" | null) => void;
  onStartTodoFocus: (todo: TodoItem) => void;
  onViewChange: (view: string | null, replace?: boolean) => void;
  onBack: (fallbackView: string | null) => void;
  onChanged: () => void;
  notifications: NavaNotificationItem[];
  onOpenNotificationTarget: (target?: NavaNotificationTarget) => void;
  showInitialGuidance: boolean;
  onInitialGuidanceShown: () => void;
  isAdmin: boolean;
}) {
  const { locale, t, toggleLocale } = useLocale();
  const forceHomeWidgetSkeleton = import.meta.env.DEV && new URLSearchParams(window.location.search).get("qa") === "home-widgets-loading";
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [healthMenuOpen, setHealthMenuOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<TodaySnapshot | null>(null);
  const [trends, setTrends] = useState<TrendBundle | null>(null);
  const [widgetLayout, setWidgetLayout] = useState<HomeWidgetSlot[]>(() => loadHomeWidgetLayout(user.id));
  const [widgetArrangeMode, setWidgetArrangeMode] = useState(false);
  const [widgetDrag, setWidgetDrag] = useState<HomeWidgetDragVisual | null>(null);
  const [widgetAnnouncement, setWidgetAnnouncement] = useState("");
  const [totalPoints, setTotalPoints] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [pullVisible, setPullVisible] = useState(false);
  const [pullArmed, setPullArmed] = useState(false);
  const [localHour, setLocalHour] = useState(() => new Date().getHours());
  const [guidanceVariantSeed] = useState(() => Math.floor(Math.random() * 1_000_000));
  const [guidanceDismissed, setGuidanceDismissed] = useState(false);
  const [guidanceEligible] = useState(showInitialGuidance);
  const homeRootRef = useRef<HTMLElement | null>(null);
  const gestureRef = useRef<{ pointerId: number; startX: number; startY: number; lastX: number; lastY: number; pullActive: boolean; pullArmed: boolean } | null>(null);
  const ignoreClickUntilRef = useRef(0);
  const widgetPressRef = useRef<HomeWidgetPress | null>(null);
  const widgetLongPressTimerRef = useRef<number | null>(null);
  const widgetIgnoreClickUntilRef = useRef(0);
  const refreshRequestRef = useRef(0);
  const widgetGridRef = useRef<HTMLElement | null>(null);
  const [largeWidgetText, setLargeWidgetText] = useState(false);
  const widgetIds = homeWidgetIdsFromLayout(widgetLayout);

  useEffect(() => {
    const grid = widgetGridRef.current;
    if (!grid) return;
    const labels = [...grid.querySelectorAll('.home-health-widget > span b, .home-widget-value > strong')];
    const measure = () => setLargeWidgetText(labels.some((label) =>
      parseFloat(getComputedStyle(label).fontSize) > (label.tagName === 'STRONG' ? 32 : 18)));
    const observer = new ResizeObserver(measure);
    labels.forEach((label) => observer.observe(label));
    measure();
    return () => observer.disconnect();
  }, [loading, view, widgetLayout, locale]);

  const refresh = useCallback(async () => {
    const requestId = ++refreshRequestRef.current;
    setLoading(true);
    const [snapshotResult, pointsResult, trendsResult] = await Promise.allSettled([
      getTodaySnapshot(user.id, deviceDate),
      loadGrowthTotalPoints(user.id),
      getTrends(user.id, deviceDate),
    ]);

    if (requestId !== refreshRequestRef.current) return;
    const loadedTrends = trendsResult.status === "fulfilled" ? trendsResult.value : null;
    if (snapshotResult.status === "fulfilled") {
      setSnapshot(snapshotResult.value);
      syncContextualNotifications(user.id, snapshotResult.value, locale, new Date(), {
        present: guidanceEligible,
      }, loadedTrends ?? undefined);
    } else {
      setSnapshot(null);
      console.warn("Unable to load the option-two home snapshot", snapshotResult.reason);
    }

    if (pointsResult.status === "fulfilled") {
      setTotalPoints(pointsResult.value);
    } else {
      setTotalPoints(null);
      console.warn("Unable to load the option-two points total", pointsResult.reason);
    }
    if (trendsResult.status === "fulfilled") setTrends(trendsResult.value);
    else {
      setTrends(null);
      console.warn("Unable to load home widget trends", trendsResult.reason);
    }
    setLoading(false);
  }, [deviceDate, guidanceEligible, locale, user.id]);

  const refreshFromPull = async () => {
    if (loading || pullRefreshing) return;
    setPullRefreshing(true);
    try {
      await refresh();
    } finally {
      setPullRefreshing(false);
    }
  };

  useEffect(() => {
    let active = true;
    void hydrateHomeWidgetLayout(user.id)
      .then((layout) => { if (active) setWidgetLayout(layout); })
      .catch((error) => console.warn("Home widget restore deferred", error));
    return () => { active = false; };
  }, [user.id]);

  useEffect(() => {
    void refresh();
    return () => {
      refreshRequestRef.current += 1;
    };
  }, [refresh, refreshKey]);

  useEffect(() => {
    const updateHour = () => setLocalHour(new Date().getHours());
    const timer = window.setInterval(updateHour, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => () => {
    if (widgetLongPressTimerRef.current !== null) window.clearTimeout(widgetLongPressTimerRef.current);
  }, []);

  useEffect(() => {
    if (!widgetArrangeMode) return;
    const exitOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setWidgetArrangeMode(false);
      setWidgetDrag(null);
      widgetPressRef.current = null;
      setWidgetAnnouncement(locale === "zh" ? "已退出首页编辑" : "Home editing ended");
    };
    window.addEventListener("keydown", exitOnEscape);
    return () => window.removeEventListener("keydown", exitOnEscape);
  }, [locale, widgetArrangeMode]);

  useEffect(() => {
    if (!guidanceEligible) return;
    onInitialGuidanceShown();
  }, [guidanceEligible, onInitialGuidanceShown]);

  useEffect(() => {
    if (!guidanceEligible || view !== null) {
      if (view !== null) setGuidanceDismissed(true);
      return;
    }
    const timer = window.setTimeout(() => setGuidanceDismissed(true), 10_000);
    return () => window.clearTimeout(timer);
  }, [deviceDate, guidanceEligible, view]);

  const rhythmScore = snapshot?.rhythmScore ?? "--";
  const points = totalPoints ?? "--";
  const moduleProgress = buildHealthModuleProgress(snapshot);
  const homeGuidance = snapshot ? buildHomeGuidance(snapshot, localHour, locale, guidanceVariantSeed) : null;
  const homeGuidanceLines = homeGuidance ? homeGuidanceBubbleLines(homeGuidance, locale) : [];
  const phase = homeGuidance?.phase ?? homeDayPhase(localHour);

  if (view === "calendar") {
    return <HomeCalendarExperience user={user} deviceDate={deviceDate} onBack={onBack} />;
  }

  if (view === "profile-details") {
    return <AdvancedProfileScreen user={user} onBack={() => onBack(null)} onChanged={onChanged} />;
  }

  if (view === "friend-space") {
    return <Suspense fallback={<p role="status">{locale === "zh" ? "正在打开咪友空间…" : "Opening Miyou Space…"}</p>}><MiyouSpace key={user.id} userId={user.id} locale={locale} onBack={() => onBack(null)} /></Suspense>;
  }

  if (view === "notifications" || view?.startsWith('notification-')) {
    return <NotificationCenter userId={user.id} items={notifications} locale={locale} detailId={view.startsWith('notification-') ? view.slice('notification-'.length) : null} onOpenDetail={(id) => onViewChange(`notification-${id}`)} onCloseDetail={() => onBack('notifications')} onBack={() => onBack(null)} onOpenSettings={() => onViewChange("reminder-settings")} onOpenTarget={onOpenNotificationTarget} />;
  }
  if (view === "reminder-settings") return <ReminderSettingsPage userId={user.id} locale={locale} onBack={() => onBack("notifications")} />;

  if (view === "home-widgets") {
    return <HomeWidgetEditor
      locale={locale}
      initialIds={widgetIds}
      onCancel={() => onBack(null)}
      onSave={(ids) => {
        setWidgetLayout(saveHomeWidgetLayout(user.id, homeWidgetLayoutFromIds(ids)));
        onBack(null);
      }}
    />;
  }

  if (view === "today-todos") {
    return <TodayTodoPage
      user={user}
      deviceDate={deviceDate}
      onBack={() => onViewChange(null, true)}
      onChanged={onChanged}
      onStartFocus={onStartTodoFocus}
    />;
  }

  if (view === "points-shop" || view === "points-shop-cart" || view === "points-shop-cards" || view === "points-shop-add-card" || view?.startsWith("points-shop-product-") || view?.startsWith("points-shop-category-")) {
    return <PointsShopExperience user={user} view={view} onViewChange={onViewChange} onHome={() => onViewChange(null, true)} />;
  }

  if (view === "admin-console") return <AdminConsole user={user} onHome={() => onViewChange(null, true)} />;

  const beginHomeGesture = (event: ReactPointerEvent<HTMLElement>) => {
    if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    const target = event.target as HTMLElement;
    const interactiveTarget = target.closest<HTMLElement>("button, a, input, select, textarea, [role='button']");
    if (interactiveTarget && !interactiveTarget.matches(".nava-mascot, .home-record-shortcut-hint")) {
      gestureRef.current = null;
      return;
    }
    const scrollHost = event.currentTarget.closest<HTMLElement>(".app-content");
    gestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      pullActive: !healthMenuOpen && !widgetArrangeMode && event.clientY < Math.max(150, window.innerHeight * .26) && (scrollHost?.scrollTop ?? 0) <= 1,
      pullArmed: false,
    };
  };

  const clearWidgetLongPress = () => {
    if (widgetLongPressTimerRef.current === null) return;
    window.clearTimeout(widgetLongPressTimerRef.current);
    widgetLongPressTimerRef.current = null;
  };

  const nearestWidgetSlot = (clientX: number, clientY: number) => {
    let nearest = -1;
    let nearestDistance = Number.POSITIVE_INFINITY;
    document.querySelectorAll<HTMLElement>("[data-home-widget-slot]").forEach((slot) => {
      const box = slot.getBoundingClientRect();
      const distance = Math.hypot(clientX - (box.left + box.width / 2), clientY - (box.top + box.height / 2));
      if (distance >= nearestDistance) return;
      nearestDistance = distance;
      nearest = Number(slot.dataset.homeWidgetSlot);
    });
    return nearest;
  };

  const activateWidgetDrag = (press: HomeWidgetPress) => {
    if (widgetPressRef.current !== press) return;
    press.active = true;
    clearWidgetLongPress();
    setHealthMenuOpen(false);
    setShortcutsOpen(false);
    setWidgetArrangeMode(true);
    setWidgetDrag({ id: press.id, deltaX: 0, deltaY: 0, targetSlot: press.targetSlot });
    widgetIgnoreClickUntilRef.current = Date.now() + 600;
    setWidgetAnnouncement(locale === "zh" ? `正在移动${homeWidgetLabels[press.id].zh}，拖到高亮位置后松手` : `Moving ${homeWidgetLabels[press.id].en}. Drag to a highlighted position and release.`);
    if (typeof navigator.vibrate === "function") navigator.vibrate(10);
  };

  const beginWidgetPress = (event: ReactPointerEvent<HTMLButtonElement>, id: HomeWidgetId, slot: number) => {
    if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.stopPropagation();
    clearWidgetLongPress();
    const press: HomeWidgetPress = {
      id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      targetSlot: slot,
      active: false,
    };
    widgetPressRef.current = press;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (widgetArrangeMode) activateWidgetDrag(press);
    else widgetLongPressTimerRef.current = window.setTimeout(() => activateWidgetDrag(press), HOME_WIDGET_LONG_PRESS_MS);
  };

  const moveWidgetPress = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const press = widgetPressRef.current;
    if (!press || press.pointerId !== event.pointerId) return;
    press.lastX = event.clientX;
    press.lastY = event.clientY;
    const deltaX = event.clientX - press.startX;
    const deltaY = event.clientY - press.startY;
    if (!press.active) {
      if (Math.hypot(deltaX, deltaY) > HOME_WIDGET_PRESS_SLOP) clearWidgetLongPress();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const targetSlot = nearestWidgetSlot(event.clientX, event.clientY);
    if (targetSlot >= 0 && targetSlot !== press.targetSlot) {
      press.targetSlot = targetSlot;
      selectionHaptic();
    }
    setWidgetDrag({ id: press.id, deltaX, deltaY, targetSlot: press.targetSlot });
  };

  const finishWidgetPress = (event: ReactPointerEvent<HTMLButtonElement>, cancelled = false) => {
    const press = widgetPressRef.current;
    if (!press || press.pointerId !== event.pointerId) return;
    clearWidgetLongPress();
    widgetPressRef.current = null;
    if (!press.active) return;
    event.preventDefault();
    event.stopPropagation();
    widgetIgnoreClickUntilRef.current = Date.now() + 500;
    setWidgetDrag(null);
    if (cancelled) {
      setWidgetAnnouncement(locale === "zh" ? "已取消本次移动" : "Move cancelled");
      return;
    }
    const next = saveHomeWidgetLayout(user.id, placeHomeWidgetInSlot(widgetLayout, press.id, press.targetSlot));
    runViewTransition(() => setWidgetLayout(next), "home-widget-drop");
    const label = homeWidgetLabels[press.id][locale];
    setWidgetAnnouncement(locale === "zh" ? `${label}已放到第 ${press.targetSlot + 1} 个位置` : `${label} moved to position ${press.targetSlot + 1}`);
  };

  const finishWidgetArrange = () => {
    clearWidgetLongPress();
    widgetPressRef.current = null;
    setWidgetDrag(null);
    setWidgetArrangeMode(false);
    widgetIgnoreClickUntilRef.current = Date.now() + 250;
    setWidgetAnnouncement(locale === "zh" ? "首页组件位置已保存" : "Home widget positions saved");
  };

  const handleWidgetKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, id: HomeWidgetId) => {
    if (!widgetArrangeMode && event.shiftKey && event.key === "Enter") {
      event.preventDefault();
      setHealthMenuOpen(false);
      setShortcutsOpen(false);
      setWidgetArrangeMode(true);
      setWidgetAnnouncement(locale === "zh" ? "已进入首页编辑，使用方向键移动组件" : "Home editing started. Use arrow keys to move widgets.");
      return;
    }
    if (!widgetArrangeMode) return;
    const directions: Partial<Record<string, HomeWidgetDirection>> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    const targetSlot = widgetLayout.indexOf(id) + (direction === "up" ? -1 : direction === "down" ? 1 : 0);
    const next = largeWidgetText
      ? (targetSlot >= 0 && targetSlot < HOME_WIDGET_SLOT_COUNT ? placeHomeWidgetInSlot(widgetLayout, id, targetSlot) : widgetLayout)
      : moveHomeWidgetByDirection(widgetLayout, id, direction);
    setWidgetLayout(saveHomeWidgetLayout(user.id, next));
    const slot = next.indexOf(id);
    setWidgetAnnouncement(locale === "zh" ? `${homeWidgetLabels[id].zh}已移动到第 ${slot + 1} 个位置` : `${homeWidgetLabels[id].en} moved to position ${slot + 1}`);
  };

  const moveHomeGesture = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    gesture.lastX = event.clientX;
    gesture.lastY = event.clientY;
    const deltaX = event.clientX - gesture.startX;
    const deltaY = event.clientY - gesture.startY;
    if (!gesture.pullActive || deltaY <= 0 || Math.abs(deltaX) > deltaY * .72) return;
    event.preventDefault();
    homeRootRef.current?.style.setProperty("--home-pull-distance", `${pullVisualDistance(deltaY)}px`);
    if (!pullVisible) setPullVisible(true);
    const armed = deltaY >= HOME_PULL_THRESHOLD;
    if (armed !== gesture.pullArmed) {
      gesture.pullArmed = armed;
      setPullArmed(armed);
      selectionHaptic(armed ? "medium" : "light");
    }
  };

  const resetHomePull = () => {
    homeRootRef.current?.style.setProperty("--home-pull-distance", "0px");
    setPullVisible(false);
    setPullArmed(false);
  };

  const endHomeGesture = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    gestureRef.current = null;
    const endX = event.clientX || gesture.lastX;
    const endY = event.clientY || gesture.lastY;
    const pulled = gesture.pullActive && endY - gesture.startY > 0 && Math.abs(endX - gesture.startX) < (endY - gesture.startY) * .72;
    if (pulled) {
      const shouldRefresh = gesture.pullArmed;
      resetHomePull();
      if (shouldRefresh) {
        ignoreClickUntilRef.current = Date.now() + 450;
        void refreshFromPull();
      }
      return;
    }
    if (isVerticalHomeSwipe(gesture.startX, gesture.startY, endX, endY, window.innerHeight, "up")) {
      ignoreClickUntilRef.current = Date.now() + 450;
      setHealthMenuOpen(true);
      return;
    }
    if (isVerticalHomeSwipe(gesture.startX, gesture.startY, endX, endY, window.innerHeight, "down")) {
      if (healthMenuOpen) setHealthMenuOpen(false);
      else resetHomePull();
    }
  };

  const dismissHealthMenuOutside = (event: ReactMouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (Date.now() < ignoreClickUntilRef.current) {
      if (target.closest(".nava-mascot, .home-record-shortcut-hint")) {
        event.preventDefault();
        event.stopPropagation();
        ignoreClickUntilRef.current = 0;
      }
      return;
    }
    if (!healthMenuOpen) return;
    if (target.closest(".option-two-health-disc, .option-two-health-entry, .home-record-shortcut-hint")) return;
    setHealthMenuOpen(false);
  };

  const handleHomeClickCapture = (event: ReactMouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (shortcutsOpen && !target.closest(".option-two-side-actions")) {
      setShortcutsOpen(false);
    }
    if (widgetArrangeMode) {
      const functionalTarget = target.closest("button, a, input, select, textarea, [role='button'], [role='link']");
      if (!functionalTarget) {
        event.preventDefault();
        finishWidgetArrange();
        return;
      }
    }
    dismissHealthMenuOutside(event);
  };

  return (
    <section
      className={["option-two-home", `home-phase-${phase}`, healthMenuOpen ? "is-health-menu-open" : "", widgetArrangeMode ? "is-widget-arranging" : "", shortcutsOpen ? "shortcuts-open" : "shortcuts-collapsed", snapshot ? "is-loaded" : ""].filter(Boolean).join(" ")}
      ref={homeRootRef}
      onPointerDown={beginHomeGesture}
      onPointerMove={moveHomeGesture}
      onPointerUp={endHomeGesture}
      onPointerCancel={() => { gestureRef.current = null; resetHomePull(); }}
      onClickCapture={handleHomeClickCapture}
      data-health-menu-open={healthMenuOpen}
      data-home-phase={phase}
      data-home-guidance={homeGuidance?.reason ?? "loading"}
      data-home-widget-arranging={widgetArrangeMode}
      data-home-pull-armed={pullArmed || undefined}
    >
      <img
        className="option-two-scene-background"
        src={homeSceneBackground}
        alt=""
        aria-hidden="true"
        draggable={false}
        decoding="async"
      />
      {(pullVisible || pullRefreshing) && <div className={["option-two-pull-refresh", pullArmed ? "is-armed" : "", pullRefreshing ? "is-refreshing" : ""].filter(Boolean).join(" ")} role="status" aria-label={pullRefreshing ? (locale === "zh" ? "正在刷新今日状态" : "Refreshing today's status") : pullArmed ? (locale === "zh" ? "松开刷新" : "Release to refresh") : (locale === "zh" ? "继续下拉刷新" : "Pull to refresh")}>
        <MascotImage animatedSrc={pullRefreshMascot} staticSrc={homeMascotStill} alt="" aria-hidden="true" />
      </div>}
      <div className="option-two-header">
      <div className="option-two-scores" aria-label={t("today.overview")} aria-live="polite" aria-busy={loading}>
        <button type="button" onClick={() => onOpenRecord()} aria-label={`${t("today.rhythm")} ${rhythmScore}`}><EnergyStatusIcon className="option-two-score-icon option-two-score-icon--energy" size={17} /><strong>{loading && snapshot === null ? <SkeletonBlock className="option-two-score-skeleton" /> : <>{typeof rhythmScore === "number" ? <AnimatedNumber value={rhythmScore} /> : rhythmScore}<small>/100</small></>}</strong></button>
        <button type="button" onClick={() => onViewChange("points-shop")} aria-label={`${t("today.myPoints")} ${points}`}><PointsStatusIcon className="option-two-score-icon option-two-score-icon--points" size={18} /><strong>{loading && totalPoints === null ? <SkeletonBlock className="option-two-score-skeleton" /> : typeof points === "number" ? <AnimatedNumber value={points} duration={760} /> : points}</strong></button>
      </div>

      <div className={["option-two-side-actions", shortcutsOpen ? "is-open" : "is-collapsed"].join(" ")}>
        <button className="option-two-menu-toggle" type="button" onClick={() => setShortcutsOpen((open) => !open)} aria-expanded={shortcutsOpen} aria-label={shortcutsOpen ? (locale === "zh" ? "收起快捷入口" : "Collapse shortcuts") : (locale === "zh" ? "展开快捷入口" : "Expand shortcuts")} title={shortcutsOpen ? (locale === "zh" ? "收起快捷入口" : "Collapse shortcuts") : (locale === "zh" ? "展开快捷入口" : "Expand shortcuts")}>
          <MenuReferenceIcon size={23} />
        </button>
        <button className="option-two-side-shortcut" type="button" onClick={() => { setShortcutsOpen(false); onViewChange("calendar"); }} tabIndex={shortcutsOpen ? 0 : -1} aria-hidden={!shortcutsOpen} aria-label={locale === "zh" ? "健康月历" : "Health calendar"} title={locale === "zh" ? "健康月历" : "Health calendar"}><CalendarDays size={23} /></button>
        <button className="option-two-side-shortcut" type="button" onClick={() => { setShortcutsOpen(false); onViewChange("profile-details"); }} tabIndex={shortcutsOpen ? 0 : -1} aria-hidden={!shortcutsOpen} aria-label={locale === "zh" ? "详细资料设置" : "Detailed profile"} title={locale === "zh" ? "详细资料设置" : "Detailed profile"}><UsersRound size={24} /></button>
        <button className="option-two-side-shortcut" type="button" onClick={() => { setShortcutsOpen(false); onViewChange("friend-space"); }} tabIndex={shortcutsOpen ? 0 : -1} aria-hidden={!shortcutsOpen} aria-label={locale === "zh" ? "咪友空间" : "Miyou Space"} title={locale === "zh" ? "咪友空间" : "Miyou Space"}><MessagesSquare size={22} /></button>
        <button className="option-two-side-shortcut" data-home-shortcut="shop" type="button" onClick={() => { setShortcutsOpen(false); onViewChange("points-shop"); }} tabIndex={shortcutsOpen ? 0 : -1} aria-hidden={!shortcutsOpen} aria-label={locale === "zh" ? "积分商城" : "Points store"} title={locale === "zh" ? "积分商城" : "Points store"}><ShoppingCart size={22} /></button>
        <button className="option-two-side-shortcut" data-home-shortcut="today-todos" type="button" onClick={() => { setShortcutsOpen(false); onViewChange("today-todos"); }} tabIndex={shortcutsOpen ? 0 : -1} aria-hidden={!shortcutsOpen} aria-label={locale === "zh" ? "今日待办" : "Today's to-do"} title={locale === "zh" ? "今日待办" : "Today's to-do"}><ListTodo size={23} /></button>
        <button className="option-two-side-shortcut option-two-side-notifications" type="button" onClick={() => { setShortcutsOpen(false); onViewChange("notifications"); }} tabIndex={shortcutsOpen ? 0 : -1} aria-hidden={!shortcutsOpen} aria-label={locale === "zh" ? "消息通知" : "Notifications"} title={locale === "zh" ? "消息通知" : "Notifications"}>
          <Bell size={22} />
          {notifications.some((item) => !item.readAt) && <span className="option-two-menu-unread" aria-hidden="true" />}
        </button>
        <button className="option-two-side-shortcut" data-home-shortcut="language" type="button" onClick={() => toggleLocale()} tabIndex={shortcutsOpen ? 0 : -1} aria-hidden={!shortcutsOpen} aria-label={locale === "zh" ? "Switch to English" : "切换到中文"} title={locale === "zh" ? "Switch to English" : "切换到中文"}><Languages size={23} /></button>
        {isAdmin && <button className="option-two-side-shortcut option-two-side-admin" data-home-shortcut="admin" type="button" onClick={() => { setShortcutsOpen(false); onViewChange("admin-console"); }} tabIndex={shortcutsOpen ? 0 : -1} aria-hidden={!shortcutsOpen} aria-label={locale === "zh" ? "管理员端" : "Admin console"} title={locale === "zh" ? "管理员端" : "Admin console"}><ShieldCheck size={22} /></button>}
      </div>

      </div>
      <section ref={widgetGridRef} className={["home-widget-grid", largeWidgetText ? "is-large-text" : "", widgetArrangeMode ? "is-arranging" : ""].join(" ")} aria-label={locale === "zh" ? "我的健康小组件" : "My health widgets"} aria-describedby="home-widget-arrange-help" data-widget-count={widgetIds.length}>
        {Array.from({ length: HOME_WIDGET_SLOT_COUNT }, (_, slot) => <span
          className={["home-widget-slot", `home-widget-slot--position-${slot + 1}`, widgetDrag?.targetSlot === slot ? "is-target" : ""].filter(Boolean).join(" ")}
          data-home-widget-slot={slot}
          aria-hidden="true"
          key={`slot-${slot}`}
        />)}
        {(loading && snapshot === null) || forceHomeWidgetSkeleton
          ? widgetLayout.map((id, slot) => id ? <SkeletonBlock className={`home-widget-skeleton home-widget-skeleton--position-${slot + 1}`} key={`${id}-${slot}`} /> : null)
          : <>
            {widgetLayout.map((id, slot) => {
              if (!id) return null;
              const presentation = snapshot ? buildHomeWidgetPresentation(id, snapshot, locale, trends) : null;
              const Icon = homeWidgetIcons[id];
              const label = homeWidgetLabels[id][locale];
              const target = homeWidgetTargets[id];
              return <button
                  key={id}
                  className={["home-health-widget", `home-health-widget--${id}`, `home-health-widget--position-${slot + 1}`, presentation ? `is-${presentation.state}` : "is-missing", widgetDrag?.id === id ? "is-dragging" : "", widgetDrag && widgetDrag.id !== id && widgetDrag.targetSlot === slot ? "is-making-room" : ""].filter(Boolean).join(" ")}
                  type="button"
                  data-home-widget={id}
                  data-home-widget-position={slot + 1}
                  data-home-widget-dragging={widgetDrag?.id === id}
                  onPointerDown={(event) => beginWidgetPress(event, id, slot)}
                  onPointerMove={moveWidgetPress}
                  onPointerUp={(event) => finishWidgetPress(event)}
                  onPointerCancel={(event) => finishWidgetPress(event, true)}
                  onContextMenu={(event) => event.preventDefault()}
                  onKeyDown={(event) => handleWidgetKeyDown(event, id)}
                  onClick={(event) => {
                    if (widgetArrangeMode || Date.now() < widgetIgnoreClickUntilRef.current) {
                      event.preventDefault();
                      event.stopPropagation();
                      return;
                    }
                    onOpenRecord(target, snapshot ? healthModuleEntryView(moduleProgress[target]) : "editor");
                  }}
                  aria-keyshortcuts="Shift+Enter"
                  aria-label={`${label}${locale === "zh" ? "，" : ", "}${presentation?.core ?? "--"}${locale === "zh" ? "，" : ", "}${presentation?.support ?? (locale === "zh" ? "加载中" : "Loading")}${widgetArrangeMode ? (locale === "zh" ? "，可移动" : ", movable") : (locale === "zh" ? "，长按可调整位置" : ", touch and hold to arrange")}`}
                  style={{
                    viewTransitionName: motionName("home-widget", id),
                    ...(widgetDrag?.id === id ? { "--home-widget-drag-x": `${widgetDrag.deltaX}px`, "--home-widget-drag-y": `${widgetDrag.deltaY}px` } : {}),
                  } as CSSProperties}
                >
                  <span><Icon size={26} /><b>{label}</b></span>
                  <div className="home-widget-value" data-value-kind={presentation?.valueKind}><strong>{presentation?.core ?? "--"}</strong><small>{presentation?.support ?? (locale === "zh" ? "加载中" : "Loading")}</small></div>
                </button>;
            })}
          </>}
        <span className="sr-only" id="home-widget-arrange-help">{locale === "zh" ? "六个健康组件固定显示。长按任一组件进入排序，然后拖动到六个槽位之一调整位置；轻触非功能空白区域保存并退出。" : "All six health widgets remain visible. Touch and hold a widget, then drag it to one of the six slots to change its position. Tap a non-interactive empty area to save and exit."}</span>
        <span className="sr-only" aria-live="polite">{widgetAnnouncement}</span>
      </section>

      {homeGuidance && guidanceEligible && !guidanceDismissed && (
        <button className="option-two-guidance" type="button" aria-live="polite" data-home-guidance-bubble="companion" data-guidance-reason={homeGuidance.reason} data-guidance-phase={homeGuidance.phase} onClick={() => {
          if (homeGuidance.reason === "rhythm_signal") onOpenRecord();
          else if (homeGuidance.actions[0]) onOpenNotificationTarget(homeGuidance.actions[0].target);
        }}>
          <svg className="option-two-guidance-shape" viewBox="0 0 1000 820" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <defs>
              <linearGradient id="home-guidance-surface" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="rgba(250, 254, 255, .98)" />
                <stop offset="1" stopColor="rgba(229, 245, 251, .96)" />
              </linearGradient>
            </defs>
            <path d="M104 8H896Q992 8 992 108V568Q992 680 884 680H860C878 724 916 770 970 812C900 780 820 742 740 680H116Q8 680 8 568V108Q8 8 104 8Z" />
          </svg>
          <p aria-label={homeGuidance.message}>
            {homeGuidanceLines.map((line, index) => <span key={`${line}-${index}`}>{line}</span>)}
          </p>
        </button>
      )}

      <div className="option-two-life-stage">
        <span className="option-two-aura" aria-hidden="true" />
        <button className="home-scene-notebook" type="button" aria-label={locale === "zh" ? "打开待办记事册" : "Open to-do notebook"}
          onClick={() => onViewChange("today-todos")} tabIndex={healthMenuOpen || widgetArrangeMode ? -1 : 0}
          aria-hidden={healthMenuOpen || widgetArrangeMode}>
          <img src={homeTodoNotebook} alt="" draggable={false} />
        </button>
        <InteractiveMascot locale={locale} preferredMotion={homeGuidance?.motion} positiveMood={(snapshot?.mood?.mood_score ?? 0) >= 75} />
      </div>
      <QuickRecordHint open={healthMenuOpen} locale={locale} onToggle={() => setHealthMenuOpen(open => !open)} />

      <div className="option-two-health-menu" aria-hidden={!healthMenuOpen}>
        <span className="option-two-health-disc" aria-hidden="true" />
        {healthEntries.map(({ id, labelKey, className, icon }, index) => {
          const progress = moduleProgress[id];
          const progressLabel = healthModuleProgressLabel(progress, locale);
          const accessibleLabel = `${t(labelKey)}${locale === "zh" ? "，" : ". "}${progressLabel}`;
          return (
          <button
            className={[`option-two-health-entry option-two-health-entry--${className}`, progress.completed ? "is-complete" : progress.recorded ? "is-partial" : "is-empty"].join(" ")}
            key={id}
            type="button"
            onClick={() => onOpenRecord(id, healthModuleEntryView(progress))}
            data-health-module={id}
            tabIndex={healthMenuOpen ? 0 : -1}
            aria-label={accessibleLabel}
            title={`${t(labelKey)} · ${progressLabel}`}
            data-module-progress={loading && snapshot === null ? undefined : progress.progress}
            data-module-state={loading && snapshot === null ? "loading" : progress.completed ? "complete" : progress.recorded ? "partial" : "empty"}
            style={{ "--option-entry-index": index } as CSSProperties}
          >
            <ModuleProgressRing progress={progress.progress} loading={loading && snapshot === null} />
            <img
              className={`option-two-health-icon option-two-health-icon--${className}`}
              src={icon}
              alt=""
              aria-hidden="true"
              draggable={false}
              data-health-icon={id}
            />
            <Check className="option-two-health-complete-icon" size={30} strokeWidth={3.2} aria-hidden="true" />
          </button>
          );
        })}
      </div>

    </section>
  );
}
