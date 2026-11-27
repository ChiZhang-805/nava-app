import { useEffect, useRef } from "react";
import { naturalWeekDateRange } from "../services/date";
import { subscribeHealthSyncCompletion } from "../services/health";
import { clearHealthReportCache } from "../services/healthReport";
import { prefetchWeeklyAiReports, recentPreparableWeekEnds } from "../services/weeklyReportPrefetch";
import {
  weeklyReportSourceChangedEvent,
  type WeeklyReportSourceChange,
} from "../services/weeklyReportSourceEvents";

const PREFETCH_DEBOUNCE_MS = 650;

/** Mount once inside the authenticated app shell. It has no visible UI. */
export default function useWeeklyReportPrefetch(input: {
  userId: string | null;
  deviceDate: string;
  locale: "zh" | "en";
}) {
  const generationRef = useRef(0);
  const { userId, deviceDate, locale } = input;

  useEffect(() => () => {
    if (userId) clearHealthReportCache(userId);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    const generation = ++generationRef.current;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let running = false;
    let rerun = false;
    const queuedWeekEnds = new Set<string>();

    const current = () => active && generationRef.current === generation;
    const run = async () => {
      if (!current()) return;
      if (running) {
        rerun = true;
        return;
      }
      running = true;
      const endDates = [...queuedWeekEnds];
      queuedWeekEnds.clear();
      try {
        await prefetchWeeklyAiReports({ userId, deviceDate, locale, endDates, isCurrent: current });
      } catch (error) {
        if (current()) console.warn("Weekly AI report pre-generation deferred", error);
      } finally {
        running = false;
        if (current() && rerun) {
          rerun = false;
          void run();
        }
      }
    };
    const schedule = (endDates: string[], immediate = false) => {
      if (!current()) return;
      endDates.forEach((endDate) => queuedWeekEnds.add(endDate));
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void run();
      }, immediate ? 0 : PREFETCH_DEBOUNCE_MS);
    };
    const onSourceChanged = (event: Event) => {
      const detail = (event as CustomEvent<WeeklyReportSourceChange>).detail;
      if (!detail || detail.userId !== userId) return;
      if (detail.source === "profile") {
        clearHealthReportCache(userId);
        schedule(recentPreparableWeekEnds(deviceDate));
        return;
      }
      if (detail.recordDate) {
        const weekEnd = naturalWeekDateRange(new Date(`${detail.recordDate}T12:00:00`)).endDate;
        if (weekEnd > naturalWeekDateRange(new Date(`${deviceDate}T12:00:00`)).endDate) return;
        schedule([weekEnd]);
        return;
      }
      schedule(recentPreparableWeekEnds(deviceDate, 3));
    };

    window.addEventListener(weeklyReportSourceChangedEvent, onSourceChanged);
    const unsubscribeHealth = subscribeHealthSyncCompletion(userId, () => schedule(recentPreparableWeekEnds(deviceDate, 3)));
    schedule(recentPreparableWeekEnds(deviceDate), true);
    return () => {
      active = false;
      generationRef.current += 1;
      if (timer) clearTimeout(timer);
      window.removeEventListener(weeklyReportSourceChangedEvent, onSourceChanged);
      unsubscribeHealth();
    };
  }, [deviceDate, locale, userId]);
}
