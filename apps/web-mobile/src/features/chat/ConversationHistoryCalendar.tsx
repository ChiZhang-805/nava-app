import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, LoaderCircle, MessageCircleMore, Trash2 } from "lucide-react";
import { useId, useMemo, useState, type CSSProperties } from "react";
import type { ConversationSnapshot } from "../../services/aiConversationSessions";
import { conversationLastMessageAt } from "../../services/aiConversationSessions";
import { calendarWeek } from "../../services/calendarTimeline";
import { buildMonthCells, monthEndISO, shiftMonth } from "../../services/homeExperience";
import { runViewTransition } from "../../services/appleMotion";
import "../calendar/home-calendar.css";
import "./conversation-history-calendar.css";

function localDate(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function monthTitle(month: string, locale: "zh" | "en") {
  const [year, monthNumber] = month.split("-").map(Number);
  return locale === "zh"
    ? `${year} 年 ${monthNumber} 月`
    : new Date(year, monthNumber - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function dateTitle(date: string, locale: "zh" | "en") {
  return localDate(date).toLocaleDateString(locale === "zh" ? "zh-CN" : "en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  });
}

export default function ConversationHistoryCalendar({
  locale,
  deviceDate,
  snapshots,
  activeArchiveId,
  deletingArchiveId,
  busy,
  onOpen,
  onDelete,
}: {
  locale: "zh" | "en";
  deviceDate: string;
  snapshots: ConversationSnapshot[];
  activeArchiveId: string | null;
  deletingArchiveId: string | null;
  busy: boolean;
  onOpen: (snapshot: ConversationSnapshot) => void;
  onDelete: (snapshot: ConversationSnapshot) => void;
}) {
  const newestDay = snapshots.reduce((latest, snapshot) => snapshot.dayKey > latest ? snapshot.dayKey : latest, "");
  const activeDay = snapshots.find((snapshot) => snapshot.id === activeArchiveId)?.dayKey;
  const initialDate = activeDay || newestDay || deviceDate;
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [displayMonth, setDisplayMonth] = useState(initialDate.slice(0, 7));
  const [expanded, setExpanded] = useState(false);
  const notchMask = useId();
  const weekdays = locale === "zh" ? ["一", "二", "三", "四", "五", "六", "日"] : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const byDate = useMemo(() => {
    const grouped = new Map<string, ConversationSnapshot[]>();
    for (const snapshot of snapshots) {
      const entries = grouped.get(snapshot.dayKey) ?? [];
      entries.push(snapshot);
      grouped.set(snapshot.dayKey, entries);
    }
    for (const entries of grouped.values()) entries.sort((a, b) => conversationLastMessageAt(b).localeCompare(conversationLastMessageAt(a)));
    return grouped;
  }, [snapshots]);
  const selectedSnapshots = byDate.get(selectedDate) ?? [];
  const week = useMemo(() => calendarWeek(selectedDate), [selectedDate]);
  const cells = useMemo(() => buildMonthCells(displayMonth), [displayMonth]);
  const monthWeekCount = cells.length / 7;
  const selectDate = (date: string) => {
    setSelectedDate(date);
    if (!date.startsWith(displayMonth)) setDisplayMonth(date.slice(0, 7));
  };
  const changeMonth = (offset: number) => {
    const month = shiftMonth(displayMonth, offset);
    const day = Math.min(Number(selectedDate.slice(8)), Number(monthEndISO(month).slice(8)));
    setDisplayMonth(month);
    setSelectedDate(`${month}-${String(day).padStart(2, "0")}`);
  };

  return (
    <section className="home-experience home-calendar-screen conversation-history-calendar" data-home-view="conversation-history" data-calendar-layout="week-agenda" data-expanded={expanded} data-month-week-count={monthWeekCount}>
      <section className="home-calendar-card" aria-label={locale === "zh" ? "按日期查看历史对话" : "Conversation history by date"}>
        <header className="home-calendar-month-switcher">
          <button type="button" onClick={() => changeMonth(-1)} aria-label={locale === "zh" ? "上个月" : "Previous month"}><ChevronLeft size={22} /></button>
          <h2>{monthTitle(displayMonth, locale)}</h2>
          <button type="button" onClick={() => changeMonth(1)} aria-label={locale === "zh" ? "下个月" : "Next month"}><ChevronRight size={22} /></button>
        </header>
        <div className="home-calendar-weekdays">{weekdays.map((weekday) => <span key={weekday}>{weekday}</span>)}</div>
        <div className="home-calendar-grid" id="conversation-history-date-grid" style={{ height: `${(expanded ? monthWeekCount : 1) * 54}px` }}>
          {(expanded ? cells : week.map((date) => ({ date, day: Number(date.slice(8)) }))).map((cell, index) => {
            if (!cell.date || !cell.day) return <span className="home-calendar-spacer" key={`empty-${index}`} aria-hidden="true" />;
            const count = byDate.get(cell.date)?.length ?? 0;
            return <button
              className={["home-calendar-day", cell.date === deviceDate ? "is-today" : "", cell.date === selectedDate ? "is-selected" : "", count > 0 ? "has-conversation" : ""].filter(Boolean).join(" ")}
              key={cell.date}
              type="button"
              onClick={() => selectDate(cell.date as string)}
              aria-pressed={cell.date === selectedDate}
              data-date={cell.date}
              data-conversation-count={count}
              style={{ viewTransitionName: cell.date === selectedDate ? "nava-calendar-selected-day" : "none" } as CSSProperties}
              aria-label={`${dateTitle(cell.date, locale)} · ${count > 0 ? `${count}${locale === "zh" ? " 段历史对话" : " conversations"}` : (locale === "zh" ? "没有历史对话" : "No conversations")}`}
            >
              <b>{cell.day}</b>
              <i aria-hidden="true" />
            </button>;
          })}
        </div>
      </section>

      <section className="calendar-agenda conversation-history-agenda" aria-label={locale === "zh" ? "当天历史对话" : "Conversations for selected day"} data-selected-date={selectedDate}>
        <div className="calendar-curve">
          <svg viewBox="0 0 400 45" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
            <defs><mask id={notchMask} maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="45">
              <rect width="400" height="45" fill="white" />
              <path d="M136 0 H264 V6 C236 6 236 36 200 36 C164 36 164 6 136 6 Z" fill="black" />
            </mask></defs>
            <rect x="0" y="6" width="400" height="100" rx="22" mask={`url(#${notchMask})`} />
          </svg>
          <button type="button" className="calendar-expand" aria-label={locale === "zh" ? (expanded ? "收起整月" : "展开整月") : (expanded ? "Collapse month" : "Expand month")} aria-expanded={expanded} aria-controls="conversation-history-date-grid" onClick={() => runViewTransition(() => setExpanded((value) => !value), "calendar-density")}>{expanded ? <ChevronUp size={20} aria-hidden="true" /> : <ChevronDown size={20} aria-hidden="true" />}</button>
        </div>
        <header className="calendar-agenda-heading">
          <h2>{localDate(selectedDate).toLocaleDateString(locale === "zh" ? "zh-CN" : "en-US", { month: "long", day: "numeric", weekday: "short" })}</h2>
          <button type="button" onClick={() => selectDate(deviceDate)}>{locale === "zh" ? "今天" : "Today"}</button>
        </header>
        {selectedSnapshots.length === 0
          ? <p className="calendar-agenda-empty">{locale === "zh" ? "这一天还没有历史对话" : "No conversations for this day"}</p>
          : <ol className="conversation-history-list">{selectedSnapshots.map((snapshot) => {
              const time = new Date(conversationLastMessageAt(snapshot));
              return <li key={snapshot.id} className={snapshot.id === activeArchiveId ? "is-active" : ""}>
                <div>
                  <strong>{snapshot.title}</strong>
                  <time dateTime={time.toISOString()}>{time.toLocaleTimeString(locale === "zh" ? "zh-CN" : "en-US", { hour: "2-digit", minute: "2-digit" })}</time>
                </div>
                <button className="conversation-history-open" type="button" disabled={busy} onClick={() => onOpen(snapshot)} aria-label={locale === "zh" ? `打开${snapshot.title}` : `Open ${snapshot.title}`} title={locale === "zh" ? "进入对话" : "Open conversation"}><MessageCircleMore size={21} aria-hidden="true" /></button>
                <button className="conversation-history-delete" type="button" disabled={busy || Boolean(deletingArchiveId)} onClick={() => onDelete(snapshot)} aria-label={locale === "zh" ? `删除${snapshot.title}` : `Delete ${snapshot.title}`} title={locale === "zh" ? "删除历史对话" : "Delete conversation"}>{deletingArchiveId === snapshot.id ? <LoaderCircle className="spin" size={18} /> : <Trash2 size={18} aria-hidden="true" />}</button>
              </li>;
            })}</ol>}
      </section>
    </section>
  );
}
