import type { User } from "@supabase/supabase-js";
import {
  Home,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  ChevronRight,
} from "lucide-react";
import { useEffect, useId, useMemo, useState, type CSSProperties } from "react";
import "./home-calendar.css";
import { calendarActivities, calendarWeek } from "../../services/calendarTimeline";
import { shiftDateISO } from "../../services/date";
import { pendingTodoDates, subscribeProductivity } from "../../services/productivity";
import MoreMenu from "../../components/MoreMenu";
import { useLocale } from "../../i18n";
import {
  buildDailyCoverage,
  buildMonthCells,
  monthEndISO,
  rhythmScoresByDate,
  shiftMonth,
} from "../../services/homeExperience";
import { getTrends } from "../../services/records";
import { resolveDietPhotoUrl } from "../../services/media";
import { runViewTransition } from "../../services/appleMotion";
import type { TrendBundle } from "../../types";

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

function durationLabel(value: number, locale: "zh" | "en") {
  if (locale === "en") {
    const hours = Math.floor(value / 60);
    const remainder = value % 60;
    return hours ? `${hours} hr${remainder ? ` ${remainder} min` : ""}` : `${remainder} min`;
  }
  const hours = Math.floor(value / 60);
  const remainder = value % 60;
  return hours ? `${hours}小时${remainder ? `${remainder}分钟` : ""}` : `${remainder}分钟`;
}

function CalendarActivityPhoto({ path, alt }: { path: string; alt: string }) {
  const [source, setSource] = useState<string | null>(null);
  const [aspect, setAspect] = useState<"portrait" | "landscape" | "square">("square");
  useEffect(() => {
    let active = true;
    setSource(null);
    resolveDietPhotoUrl(path).then((url) => { if (active) setSource(url); }).catch(() => { if (active) setSource(null); });
    return () => { active = false; };
  }, [path]);
  if (!source) return null;
  return <img
    className="calendar-activity-photo"
    data-photo-aspect={aspect}
    src={source}
    alt={alt}
    loading="lazy"
    onLoad={(event) => {
      const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
      setAspect(width / Math.max(height, 1) > 1.14 ? "landscape" : height / Math.max(width, 1) > 1.14 ? "portrait" : "square");
    }}
  />;
}

function CalendarScreen({
  user,
  deviceDate,
  displayMonth,
  setDisplayMonth,
  onBack,
}: {
  user: User;
  deviceDate: string;
  displayMonth: string;
  setDisplayMonth: (month: string) => void;
  onBack: () => void;
}) {
  const { locale } = useLocale();
  const notchMask = useId();
  const [trends, setTrends] = useState<TrendBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState(deviceDate);
  const [expanded, setExpanded] = useState(false);
  const [todoDates, setTodoDates] = useState<Set<string>>(new Set());
  const week = useMemo(() => calendarWeek(selectedDate), [selectedDate]);
  const activities = useMemo(() => calendarActivities(trends, selectedDate, locale), [trends, selectedDate, locale]);
  const selectDate = (date: string) => { setSelectedDate(date); if (!date.startsWith(displayMonth)) setDisplayMonth(date.slice(0,7)); };
  const changeMonth = (offset: number) => {
    const month=shiftMonth(displayMonth,offset);
    const day=Math.min(Number(selectedDate.slice(8)),Number(monthEndISO(month).slice(8)));
    setDisplayMonth(month);setSelectedDate(`${month}-${String(day).padStart(2,'0')}`);
  };
  const cells = useMemo(() => buildMonthCells(displayMonth), [displayMonth]);
  const monthWeekCount = cells.length / 7;
  const toggleExpanded = () => runViewTransition(() => setExpanded((value) => !value), "calendar-density");
  useEffect(() => {
    let active = true;
    let revision = 0;
    const refresh = () => {
      const request = ++revision;
      setTodoDates(new Set());
      pendingTodoDates(user.id, shiftDateISO(`${displayMonth}-01`, -6), shiftDateISO(monthEndISO(displayMonth), 6))
        .then(dates => { if (active && request === revision) setTodoDates(new Set(dates)); })
        .catch(() => { /* An unavailable task list must never create a marker. */ });
    };
    refresh();
    const unsubscribe = subscribeProductivity(refresh);
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { active = false; unsubscribe(); document.removeEventListener("visibilitychange", onVisible); };
  }, [displayMonth, user.id]);
  const coverage = useMemo(() => trends ? buildDailyCoverage(trends) : {}, [trends]);
  const rhythms = useMemo(() => trends ? rhythmScoresByDate(trends) : {}, [trends]);
  const weekdays = locale === "zh" ? ["一", "二", "三", "四", "五", "六", "日"] : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getTrends(user.id, shiftDateISO(monthEndISO(displayMonth),6))
      .then((result) => {
        if (active) setTrends(result);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [displayMonth, user.id]);

  return (
    <section className="home-experience home-calendar-screen" data-home-view="calendar" data-calendar-layout="week-agenda" data-expanded={expanded} data-month-week-count={monthWeekCount}>
      <header className="home-experience-header">
        <button className="home-experience-back" type="button" onClick={onBack} aria-label={locale === "zh" ? "返回首页" : "Back home"}><Home size={22} /></button>
        <div><h1>{locale === "zh" ? "我的日历" : "My calendar"}</h1></div>
        <MoreMenu open={menuOpen} onOpenChange={setMenuOpen} label={locale === "zh" ? "更多月历操作" : "More calendar actions"} buttonClassName="home-calendar-more" />
      </header>

      <section className="home-calendar-card">
        <header className="home-calendar-month-switcher">
          <button type="button" onClick={() => changeMonth(-1)} aria-label={locale === "zh" ? "上个月" : "Previous month"}><ChevronLeft size={22} /></button>
          <h2>{monthTitle(displayMonth, locale)}</h2>
          <button type="button" onClick={() => changeMonth(1)} aria-label={locale === "zh" ? "下个月" : "Next month"}><ChevronRight size={22} /></button>
        </header>
        <div className="home-calendar-weekdays">{weekdays.map((weekday) => <span key={weekday}>{weekday}</span>)}</div>
        <div className="home-calendar-grid" id="calendar-date-grid" style={{height:`${(expanded?monthWeekCount:1)*54}px`}}>
          {(expanded ? cells : week.map(date=>({date,day:Number(date.slice(8))}))).map((cell, index) => {
            if (!cell.date || !cell.day) return <span className="home-calendar-spacer" key={`empty-${index}`} aria-hidden="true" />;
            const count = coverage[cell.date]?.length ?? 0;
            const score = rhythms[cell.date];
            return (
              <button
                className={["home-calendar-day", cell.date === deviceDate ? "is-today" : "", cell.date === selectedDate ? "is-selected" : "", todoDates.has(cell.date) ? "has-todo" : ""].filter(Boolean).join(" ")}
                key={cell.date}
                type="button"
                onClick={() => selectDate(cell.date as string)}
                aria-pressed={cell.date === selectedDate}
                data-date={cell.date}
                data-record-count={count}
                aria-label={`${dateTitle(cell.date, locale)} · ${count > 0 ? `${count}${locale === "zh" ? " 项记录" : " records"}` : (locale === "zh" ? "暂无记录" : "No records")}${todoDates.has(cell.date) ? (locale === "zh" ? " · 有待办事项" : " · Pending tasks") : ""}`}
                style={{ "--calendar-day-score": `${score ?? count / 6 * 100}%`, viewTransitionName: cell.date === selectedDate ? "nava-calendar-selected-day" : "none" } as CSSProperties}
              >
                <b>{cell.day}</b>
                <i aria-hidden="true" />

              </button>
            );
          })}
        </div>
      </section>

      <section className="calendar-agenda" aria-label={locale==='zh'?'当天活动':'Daily activities'} data-selected-date={selectedDate}>
        <div className="calendar-curve">
          <svg viewBox="0 0 400 45" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
            <defs><mask id={notchMask} maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="45">
              <rect width="400" height="45" fill="white"/>
              <path d="M136 0 H264 V6 C236 6 236 36 200 36 C164 36 164 6 136 6 Z" fill="black"/>
            </mask></defs>
            <rect x="0" y="6" width="400" height="100" rx="22" mask={`url(#${notchMask})`}/>
          </svg>
          <button type="button" className="calendar-expand" aria-label={locale==='zh'?(expanded?'收起整月':'展开整月'):(expanded?'Collapse month':'Expand month')} aria-expanded={expanded} aria-controls="calendar-date-grid" onClick={toggleExpanded}>{expanded?<ChevronUp size={20} aria-hidden="true"/>:<ChevronDown size={20} aria-hidden="true"/>}</button>
        </div>
        <header className="calendar-agenda-heading"><h2>{localDate(selectedDate).toLocaleDateString(locale==='zh'?'zh-CN':'en-US',{month:'long',day:'numeric',weekday:'short'})}</h2><button type="button" onClick={()=>selectDate(deviceDate)}>{locale==='zh'?'今天':'Today'}</button></header>
        {loading ? <p role="status" className="calendar-agenda-empty">{locale==='zh'?'正在读取记录…':'Loading records…'}</p> : error ? <p role="alert" className="calendar-agenda-empty">{error}</p> : activities.length===0 ? <p className="calendar-agenda-empty">{locale==='zh'?'这一天还没有记录':'No records for this day'}</p> : <ol className="calendar-activities">{activities.map(activity=><li key={activity.id}>
          <time>{activity.start}</time><i aria-hidden="true"/>
          <div><h3>{activity.title}</h3><p>{`${activity.start}${activity.end?`–${activity.end}`:''}`}{activity.minutes ? ` · ${durationLabel(activity.minutes, locale)}`:''}</p>{activity.detail&&<p className="calendar-activity-note">{activity.detail}</p>}{activity.photoPath&&<CalendarActivityPhoto path={activity.photoPath} alt={locale === "zh" ? `${activity.title}照片` : `${activity.title} photo`} />}</div>
        </li>)}</ol>}
      </section>
    </section>
  );
}

export default function HomeCalendarExperience({
  user,
  deviceDate,
  onBack,
}: {
  user: User;
  deviceDate: string;
  onBack: (fallbackView: string | null) => void;
}) {
  const [displayMonth, setDisplayMonth] = useState(deviceDate.slice(0, 7));
  return <CalendarScreen user={user} deviceDate={deviceDate} displayMonth={displayMonth} setDisplayMonth={setDisplayMonth} onBack={() => onBack(null)} />;
}
