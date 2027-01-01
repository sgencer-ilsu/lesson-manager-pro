"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { getWeekEvents } from "@/lib/data";
import type { CalendarEvent } from "@/lib/types";
import { addDays, addMinutesToTime, DURATION_MIN, monthRange, timeToMinutes, toISODate, TR_DAYS_SHORT, TR_MONTHS_SHORT } from "@/lib/utils";
import { onLessonsChanged } from "@/lib/events";

type DayGroup = {
  dateISO: string;
  day: number;
  weekday: string;
  month: string;
  isToday: boolean;
  events: CalendarEvent[];
};

export default function SidebarAgenda() {
  const sb = useMemo(() => createClient(), []);
  const [groups, setGroups] = useState<DayGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const todayRef = useRef<HTMLDivElement | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const scrolledRef = useRef(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, []);

  const load = useMemo(() => {
    return async () => {
      const today = new Date();
      // Sadece içinde bulunduğumuz ayın dersleri (bir sonraki ayın dersleri
      // burada gösterilmez, onlar zaten Dersler/Takvim sayfasında görülebilir).
      const monthKey = toISODate(today).slice(0, 7);
      const { start: monthStartISO, end: monthEndExclusiveISO } = monthRange(monthKey);
      const monthEndISO = toISODate(addDays(new Date(`${monthEndExclusiveISO}T00:00:00`), -1));
      const events = await getWeekEvents(sb, monthStartISO, monthEndISO);

      const byDate = new Map<string, CalendarEvent[]>();
      for (const ev of events) {
        if (!byDate.has(ev.lesson_date)) byDate.set(ev.lesson_date, []);
        byDate.get(ev.lesson_date)!.push(ev);
      }

      const todayISO = toISODate(today);
      const dates = Array.from(byDate.keys()).sort();
      const built: DayGroup[] = dates.map((dateISO) => {
        const d = new Date(`${dateISO}T00:00:00`);
        const evs = byDate.get(dateISO)!.sort((a, b) => a.lesson_time.localeCompare(b.lesson_time));
        return {
          dateISO,
          day: d.getDate(),
          weekday: TR_DAYS_SHORT[(d.getDay() + 6) % 7],
          month: TR_MONTHS_SHORT[d.getMonth()],
          isToday: dateISO === todayISO,
          events: evs,
        };
      });

      setGroups(built);
      setLoading(false);
    };
  }, [sb]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const unsubscribe = onLessonsChanged(() => load());
    return unsubscribe;
  }, [load]);

  useEffect(() => {
    if (!scrolledRef.current && groups.length > 0 && todayRef.current && scrollAreaRef.current) {
      todayRef.current.scrollIntoView({ block: "start" });
      scrolledRef.current = true;
    }
  }, [groups]);

  const todayISOForCompare = toISODate(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const totalUpcoming = groups.filter((g) => g.dateISO >= todayISOForCompare).reduce((a, g) => a + g.events.length, 0);

  return (
    <div className="flex-1 min-h-0 flex flex-col mt-4 border-t border-slate-200 pt-3">
      <div className="flex items-center justify-between px-2 mb-2">
        <span className="text-[11px] font-semibold text-muted tracking-wide">DERS AKIŞI</span>
        {!loading && groups.length > 0 && <span className="text-[10px] font-medium text-slate-400">Kalan {totalUpcoming} ders</span>}
      </div>
      <div ref={scrollAreaRef} className="flex-1 min-h-0 overflow-y-auto rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <p className="text-xs text-muted px-3 py-3">Yükleniyor…</p>
        ) : groups.length === 0 ? (
          <p className="text-xs text-muted px-3 py-3">Görünen ders yok.</p>
        ) : (
          groups.map((g) => {
            // Bugünden önceki günler soluk; bugünde biten dersler soluk, süren ders vurgulu.
            const isPastDay = g.dateISO < todayISOForCompare;
            return (
              <div key={g.dateISO} ref={g.isToday ? todayRef : undefined} className="scroll-mt-0">
                {/* Gün başlığı (tablo grup satırı) */}
                <div
                  className={`sticky top-0 z-[1] flex items-center justify-between px-3 py-1.5 border-b border-slate-200 text-[11px] ${
                    g.isToday ? "bg-indigo-600 text-white" : "bg-slate-50 text-slate-600"
                  } ${isPastDay ? "opacity-60" : ""}`}
                >
                  <span className="font-semibold">
                    {g.day} {g.month} <span className={`font-normal ${g.isToday ? "text-indigo-100" : "text-slate-400"}`}>· {g.weekday}</span>
                  </span>
                  <span className={`font-medium ${g.isToday ? "text-indigo-100" : "text-slate-400"}`}>{g.isToday ? "Bugün · " : ""}{g.events.length} ders</span>
                </div>
                {g.events.map((ev, i) => {
                  const startMin = timeToMinutes(ev.lesson_time);
                  const ended = isPastDay || (g.isToday && startMin + DURATION_MIN <= nowMinutes);
                  const live = g.isToday && startMin <= nowMinutes && nowMinutes < startMin + DURATION_MIN;
                  return <EventRow key={i} ev={ev} dim={ended} live={live} />;
                })}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function EventRow({ ev, dim = false, live = false }: { ev: CalendarEvent; dim?: boolean; live?: boolean }) {
  return (
    <div
      className={`flex items-center gap-2 px-3 py-[7px] border-b border-slate-100 text-[12px] ${live ? "bg-indigo-50" : ""} ${dim ? "opacity-[0.45]" : ""}`}
      title={`${ev.lesson_time} – ${addMinutesToTime(ev.lesson_time, DURATION_MIN)} · ${ev.student_name}`}
    >
      <span className="w-[34px] shrink-0 tabular-nums font-semibold text-slate-700">{ev.lesson_time}</span>
      <span className="w-[3px] self-stretch rounded-full shrink-0" style={{ background: ev.color }} />
      <span className="flex-1 min-w-0 truncate font-medium text-slate-800">{ev.student_name}</span>
      {live ? (
        <span className="shrink-0 text-[9px] font-bold text-indigo-600 tracking-wide">ŞİMDİ</span>
      ) : (
        <span className="shrink-0 tabular-nums text-[10px] text-slate-400">{addMinutesToTime(ev.lesson_time, DURATION_MIN)}</span>
      )}
    </div>
  );
}
