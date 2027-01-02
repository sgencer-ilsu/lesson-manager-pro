"use client";

import { useEffect, useRef, useState } from "react";
import WeekCalendar from "@/components/WeekCalendar";
import MonthCalendar from "@/components/MonthCalendar";
import SwipePager, { type PagerHandle } from "@/components/SwipePager";
import LessonFormDialog from "@/components/LessonFormDialog";
import { createClient } from "@/lib/supabase/client";
import { planLessonOrGroup } from "@/lib/data";
import { addDays, mondayOf, toISODate, TR_DAYS, TR_MONTHS } from "@/lib/utils";
import { emitLessonsChanged } from "@/lib/events";

type View = "day" | "week" | "month";
const VIEWS: { key: View; label: string }[] = [
  { key: "day", label: "Gün" },
  { key: "week", label: "Hafta" },
  { key: "month", label: "Ay" },
];

const startOfToday = () => new Date(new Date().setHours(0, 0, 0, 0));
const firstOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);

function formatTitle(view: View, start: Date) {
  if (view === "month") return `${TR_MONTHS[start.getMonth()]} ${start.getFullYear()}`;
  if (view === "day") return `${start.getDate()} ${TR_MONTHS[start.getMonth()]} ${start.getFullYear()} · ${TR_DAYS[(start.getDay() + 6) % 7]}`;
  const end = addDays(start, 6);
  if (start.getMonth() === end.getMonth()) {
    return `${start.getDate()}–${end.getDate()} ${TR_MONTHS[start.getMonth()]} ${end.getFullYear()}`;
  }
  return `${start.getDate()} ${TR_MONTHS[start.getMonth()]} – ${end.getDate()} ${TR_MONTHS[end.getMonth()]} ${end.getFullYear()}`;
}

export default function CalendarPage() {
  const sb = createClient();
  const [isMobile, setIsMobile] = useState(false);
  // Takvim her açılışta Hafta görünümüyle başlar; Gün/Ay yalnızca seçilince.
  const [view, setView] = useState<View>("week");
  // Görünümün içinde bulunduğu gün; hafta/ay başlangıcı bundan türetilir.
  const [cursor, setCursor] = useState(startOfToday);
  const [showNew, setShowNew] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [lessonCount, setLessonCount] = useState<number | null>(null);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  const pagerRef = useRef<PagerHandle>(null);

  const moved = (c: Date, dir: number) => (view === "month" ? new Date(c.getFullYear(), c.getMonth() + dir, 1) : addDays(c, dir * (view === "week" ? 7 : 1)));
  const startOf = (c: Date) => (view === "month" ? firstOfMonth(c) : view === "week" ? mondayOf(c) : c);
  const start = startOf(cursor);
  // Önceki / şimdiki / sonraki sayfa: kaydırırken yandaki sayfa da görünür.
  const pages = [startOf(moved(cursor, -1)), start, startOf(moved(cursor, 1))];

  function shift(dir: number) {
    setCursor((c) => moved(c, dir));
  }

  function changeView(v: View) {
    if (v === view) return;
    setLessonCount(null);
    setView(v);
  }

  function openDay(d: Date) {
    setLessonCount(null);
    setCursor(d);
    setView("day");
  }

  async function handleNewSave(fields: any) {
    await planLessonOrGroup(sb, fields);
    setShowNew(false);
    setRefreshKey((k) => k + 1);
    emitLessonsChanged();
  }

  return (
    <div className="max-w-[1200px]">
      <div className="flex items-center justify-between mb-3">
        <h1 className="text-xl font-bold text-ink md:text-2xl">Takvim</h1>
        <button className="btn-primary text-sm px-4 py-2" onClick={() => setShowNew(true)}>
          + Yeni Ders
        </button>
      </div>

      {/* Navigasyon */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 mb-3">
        <div className="flex items-center gap-2">
          <button className="btn px-3 py-2 text-sm" onClick={() => pagerRef.current?.slide(-1)} title="Önceki">
            ‹
          </button>
          <button className="btn px-3 py-2 text-sm" onClick={() => setCursor(startOfToday())}>
            Bugün
          </button>
          <button className="btn px-3 py-2 text-sm" onClick={() => pagerRef.current?.slide(1)} title="Sonraki">
            ›
          </button>
        </div>
        <div className="seg ml-auto sm:order-last">
          {VIEWS.map((v) => (
            <button key={v.key} className={view === v.key ? "on" : ""} onClick={() => changeView(v.key)}>
              {v.label}
            </button>
          ))}
        </div>
        <span className="basis-full sm:basis-0 sm:flex-1 text-center text-sm font-semibold text-ink">
          {formatTitle(view, start)}
          {lessonCount !== null && <span className="ml-1.5 font-normal text-muted">({lessonCount} ders)</span>}
        </span>
      </div>

      <div key={view} className="card p-2 sm:p-4 overflow-hidden cal-fade">
        <SwipePager
          ref={pagerRef}
          pageKeys={pages.map((d) => `${view}-${refreshKey}-${toISODate(d)}`) as [string, string, string]}
          onCommit={shift}
          render={(i) =>
            view === "month" ? (
              <MonthCalendar monthStart={pages[i]} dense={isMobile} onPickDay={openDay} onEventsLoaded={i === 1 ? (evs) => setLessonCount(evs.length) : undefined} />
            ) : (
              <WeekCalendar
                weekStart={pages[i]}
                visibleDays={view === "day" ? 1 : 7}
                dense={isMobile && view === "week"}
                onDayClick={view === "week" ? openDay : undefined}
                onChanged={() => {}}
                onEventsLoaded={i === 1 ? (evs) => setLessonCount(evs.length) : undefined}
              />
            )
          }
        />
      </div>

      {showNew && (
        <LessonFormDialog
          target={{ mode: "new", date: view === "day" ? cursor : new Date(), time: null }}
          onClose={() => setShowNew(false)}
          onSave={handleNewSave}
        />
      )}
    </div>
  );
}
