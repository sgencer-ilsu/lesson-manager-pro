"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { CalendarEvent } from "@/lib/types";
import { getWeekEvents } from "@/lib/data";
import { addDays, mondayOf, toISODate } from "@/lib/utils";
import { onLessonsChanged } from "@/lib/events";

const DAY_NAMES = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

/** Ay görünümü: haftalar satır, günler sütun. Bir güne tıklanınca o günün
 *  ayrıntılı (saatli) görünümü açılır; dersler orada düzenlenir. */
export default function MonthCalendar({
  monthStart,
  dense = false,
  onPickDay,
  onEventsLoaded,
}: {
  /** Ayın ilk günü */
  monthStart: Date;
  /** Telefon: hücrelerde ad yerine renkli noktalar */
  dense?: boolean;
  onPickDay: (date: Date) => void;
  /** Yalnızca bu aya ait dersler */
  onEventsLoaded?: (events: CalendarEvent[]) => void;
}) {
  const sb = useMemo(() => createClient(), []);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loaded, setLoaded] = useState(false);
  const cbRef = useRef(onEventsLoaded);
  cbRef.current = onEventsLoaded;

  const month = monthStart.getMonth();
  const gridStart = mondayOf(monthStart);
  const lastDay = new Date(monthStart.getFullYear(), month + 1, 0);
  const weeks = Math.ceil((Math.round((lastDay.getTime() - gridStart.getTime()) / 86400000) + 1) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(gridStart, i));
  const startISO = toISODate(days[0]);
  const endISO = toISODate(days[days.length - 1]);
  const monthKey = toISODate(monthStart).slice(0, 7);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const rows = await getWeekEvents(sb, startISO, endISO);
      if (!alive) return;
      setEvents(rows);
      setLoaded(true);
    };
    load();
    const off = onLessonsChanged(load);
    return () => {
      alive = false;
      off();
    };
  }, [sb, startISO, endISO, monthKey]);

  // Dersler yüklendiğinde ya da bu sayfa görünür sayfa olduğunda sayıyı bildir.
  const reports = !!onEventsLoaded;
  useEffect(() => {
    if (loaded && reports) cbRef.current?.(events.filter((r) => r.lesson_date.startsWith(monthKey)));
  }, [events, loaded, reports, monthKey]);

  const byDate = useMemo(() => {
    const m = new Map<string, CalendarEvent[]>();
    for (const e of events) {
      if (!m.has(e.lesson_date)) m.set(e.lesson_date, []);
      m.get(e.lesson_date)!.push(e);
    }
    m.forEach((list) => list.sort((a, b) => a.lesson_time.localeCompare(b.lesson_time)));
    return m;
  }, [events]);

  const today = toISODate(new Date());
  const maxChips = dense ? 0 : 3;

  return (
    <div>
      <div className="grid grid-cols-7">
        {DAY_NAMES.map((n) => (
          <div key={n} className="text-center text-[11px] font-semibold text-muted py-2">
            {n}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-px rounded-xl border border-slate-200 bg-slate-200 overflow-hidden">
        {days.map((d) => {
          const iso = toISODate(d);
          const inMonth = d.getMonth() === month;
          const isToday = iso === today;
          const list = byDate.get(iso) || [];
          return (
            <button
              key={iso}
              type="button"
              onClick={() => onPickDay(d)}
              title={list.length ? `${list.length} ders` : undefined}
              className={`text-left align-top flex flex-col gap-1 p-1 sm:p-1.5 [touch-action:manipulation] hover:bg-indigo-50/50 ${
                dense ? "min-h-[58px] items-center" : "min-h-[104px]"
              } ${inMonth ? "bg-white" : "bg-slate-50"}`}
            >
              <span
                className={`flex items-center justify-center w-6 h-6 rounded-full text-[12px] font-semibold shrink-0 ${
                  isToday ? "bg-indigo-600 text-white" : inMonth ? "text-ink" : "text-slate-400"
                }`}
              >
                {d.getDate()}
              </span>
              {dense ? (
                list.length > 0 && (
                  <>
                    <span className="flex flex-wrap justify-center gap-[3px] max-w-full">
                      {list.slice(0, 4).map((e) => (
                        <span key={`${e.row_type}-${e.row_id}`} className="w-1.5 h-1.5 rounded-full" style={{ background: e.color }} />
                      ))}
                    </span>
                    <span className={`text-[9.5px] font-semibold leading-none ${inMonth ? "text-slate-600" : "text-slate-400"}`}>{list.length} ders</span>
                  </>
                )
              ) : (
                <span className={`flex flex-col gap-[3px] w-full min-w-0 ${inMonth ? "" : "opacity-60"}`}>
                  {list.slice(0, maxChips).map((e) => (
                    <span
                      key={`${e.row_type}-${e.row_id}`}
                      className="flex items-center gap-1 rounded px-1 py-[1px] text-[10.5px] leading-tight min-w-0"
                      style={{ background: `${e.color}1f` }}
                    >
                      <span className="w-[3px] h-3 rounded-full shrink-0" style={{ background: e.color }} />
                      <span className="tabular-nums text-slate-500 shrink-0">{e.lesson_time}</span>
                      <span className="font-semibold text-slate-800 truncate">{e.student_name}</span>
                    </span>
                  ))}
                  {list.length > maxChips && <span className="text-[10px] font-semibold text-indigo-600 px-1">+{list.length - maxChips} ders daha</span>}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
