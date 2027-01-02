"use client";

import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { createClient } from "@/lib/supabase/client";
import type { CalendarEvent } from "@/lib/types";
import { getWeekEvents, planLessonOrGroup, saveEvent, deleteEvent, moveCalendarItem, type RecurringScope } from "@/lib/data";
import { addDays, addMinutesToTime, DURATION_MIN, timeToMinutes, minutesToTime, toISODate } from "@/lib/utils";
import { emitLessonsChanged } from "@/lib/events";
import LessonFormDialog from "./LessonFormDialog";
import RecurringScopeDialog from "./RecurringScopeDialog";

const DAY_NAMES = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

/** Aynı gün, zaman olarak çakışan dersleri yan yana yerleştirmek için
 *  sütun ataması yapar (Google Takvim benzeri). Çakışma yoksa her ders
 *  günün tüm genişliğini kaplar; çakışıyorsa aralarında bölüşülür —
 *  böylece bir ders diğerinin üzerini tamamen kapatmaz.
 */
function layoutDayEvents(dayEvents: CalendarEvent[]) {
  const items = dayEvents
    .map((ev) => {
      const start = timeToMinutes(ev.lesson_time);
      return { ev, start, end: start + DURATION_MIN };
    })
    .sort((a, b) => a.start - b.start);

  const results: { ev: CalendarEvent; col: number; cols: number }[] = [];
  let cluster: typeof items = [];
  let clusterEnd = -Infinity;

  function flushCluster() {
    if (cluster.length === 0) return;
    const columns: { end: number }[] = [];
    const placed: { item: (typeof items)[number]; col: number }[] = [];
    for (const it of cluster) {
      let colIndex = columns.findIndex((c) => c.end <= it.start);
      if (colIndex === -1) {
        colIndex = columns.length;
        columns.push({ end: it.end });
      } else {
        columns[colIndex].end = it.end;
      }
      placed.push({ item: it, col: colIndex });
    }
    const totalCols = columns.length;
    for (const p of placed) results.push({ ev: p.item.ev, col: p.col, cols: totalCols });
    cluster = [];
  }

  for (const it of items) {
    if (cluster.length === 0 || it.start < clusterEnd) {
      cluster.push(it);
      clusterEnd = Math.max(clusterEnd, it.end);
    } else {
      flushCluster();
      cluster = [it];
      clusterEnd = it.end;
    }
  }
  flushCluster();

  return results;
}

type DialogState =
  | { kind: "none" }
  | { kind: "new"; date: Date; time: string | null }
  | { kind: "edit"; event: CalendarEvent };

type PendingAction =
  | { type: "save"; event: CalendarEvent; fields: any }
  | { type: "delete"; event: CalendarEvent }
  | { type: "move"; event: CalendarEvent; date: string; time: string };

export default function WeekCalendar({
  weekStart,
  compact = false,
  visibleDays = 7,
  onChanged,
  onEventsLoaded,
  onSwipe,
}: {
  weekStart: Date;
  compact?: boolean;
  visibleDays?: number;
  onChanged?: () => void;
  /** Görünen aralıktaki dersler her yüklendiğinde çağrılır (ör. haftalık ders sayısı için). */
  onEventsLoaded?: (events: CalendarEvent[]) => void;
  /** Dokunmatik ekranda parmakla yana kaydırınca çağrılır: 1 = sonraki günler, -1 = öncekiler. */
  onSwipe?: (dir: 1 | -1) => void;
}) {
  const sb = useMemo(() => createClient(), []);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [dialog, setDialog] = useState<DialogState>({ kind: "none" });
  const [pending, setPending] = useState<PendingAction | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragEventRef = useRef<CalendarEvent | null>(null);
  const [dragPreview, setDragPreview] = useState<{ dayIndex: number; minutes: number } | null>(null);
  // Ref ile tutulur ki her render'da değişen callback, load'u yeniden tetiklemesin.
  const onEventsLoadedRef = useRef(onEventsLoaded);
  onEventsLoadedRef.current = onEventsLoaded;

  const hourPx = compact ? 40 : 60;
  const headerPx = 34;
  const leftPx = 50;

  const load = useCallback(async () => {
    const end = addDays(weekStart, visibleDays - 1);
    const rows = await getWeekEvents(sb, toISODate(weekStart), toISODate(end));
    setEvents(rows);
    onEventsLoadedRef.current?.(rows);
  }, [sb, weekStart, visibleDays]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 8 * hourPx;
    }
  }, [weekStart, hourPx]);

  function refresh() {
    load();
    onChanged?.();
    emitLessonsChanged();
  }

  // İşlem hata verirse sessizce takılmak yerine nedeni göster.
  function showError(err: any) {
    setPending(null);
    alert("İşlem tamamlanamadı: " + (err?.message || err?.details || String(err)));
    refresh();
  }

  async function handleNewSave(fields: any) {
    await planLessonOrGroup(sb, fields);
    setDialog({ kind: "none" });
    refresh();
  }

  function requestSave(event: CalendarEvent, fields: any) {
    if (event.recurring || event.parent_plan_id) {
      setPending({ type: "save", event, fields });
    } else {
      return doSave(event, fields, "one");
    }
  }

  /** Grup dersi kartı birden fazla öğrenci kaydını temsil eder; işlem
   *  her birine ayrı ayrı uygulanır. Tekil derste sadece kendisi. */
  function membersOf(event: CalendarEvent): CalendarEvent[] {
    return event.group_members && event.group_members.length > 1 ? event.group_members : [event];
  }

  async function doSave(event: CalendarEvent, fields: any, scope: RecurringScope) {
    const members = membersOf(event);
    for (const m of members) {
      // Grup dersinde öğrenciler değişmez; her kayıt kendi öğrencisinde kalır.
      const studentId = members.length > 1 ? m.student_id : fields.studentId;
      await saveEvent(sb, m, { studentId, date: fields.date, time: fields.time, fee: fields.fee, topic: fields.note }, scope);
    }
    setDialog({ kind: "none" });
    setPending(null);
    refresh();
  }

  function requestDelete(event: CalendarEvent) {
    if (event.recurring || event.parent_plan_id) {
      setPending({ type: "delete", event });
    } else {
      doDelete(event, "one").catch(showError);
    }
  }

  async function doDelete(event: CalendarEvent, scope: RecurringScope) {
    for (const m of membersOf(event)) await deleteEvent(sb, m, scope);
    setDialog({ kind: "none" });
    setPending(null);
    refresh();
  }

  async function doMove(event: CalendarEvent, date: string, time: string, scope: RecurringScope) {
    for (const m of membersOf(event)) await moveCalendarItem(sb, m, date, time, scope);
    setPending(null);
    refresh();
  }

  function handleScopeChoice(scope: "one" | "future" | null) {
    if (!pending) return;
    if (scope === null) {
      setPending(null);
      return;
    }
    const run =
      pending.type === "save"
        ? doSave(pending.event, pending.fields, scope)
        : pending.type === "delete"
        ? doDelete(pending.event, scope)
        : doMove(pending.event, pending.date, pending.time, scope);
    run.catch(showError);
  }

  function requestMove(event: CalendarEvent, date: string, time: string) {
    if (event.recurring || event.parent_plan_id) {
      setPending({ type: "move", event, date, time });
    } else {
      doMove(event, date, time, "one").catch(showError);
    }
  }

  function snapMinutesFromEvent(e: React.DragEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>): number {
    const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
    const y = e.clientY - rect.top;
    let minutes = Math.round((y / hourPx) * 60);
    minutes = Math.max(0, Math.min(23 * 60 + 45, Math.round(minutes / 15) * 15));
    return minutes;
  }

  function onDayDragOver(dayIndex: number, e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    if (!dragEventRef.current) return;
    setDragPreview({ dayIndex, minutes: snapMinutesFromEvent(e) });
  }

  function onDayDrop(dayIndex: number, e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    const ev = dragEventRef.current;
    dragEventRef.current = null;
    setDragPreview(null);
    if (!ev) return;
    const minutes = snapMinutesFromEvent(e);
    const day = addDays(weekStart, dayIndex);
    requestMove(ev, toISODate(day), minutesToTime(minutes));
  }

  // Parmakla yana kaydırma (telefon). Dikey kaydırma tarayıcıya bırakılır;
  // hareket belirgin biçimde yataysa takvim parmağı izler ve bırakınca sayfa değişir.
  const swipeRef = useRef<{ x: number; y: number; horizontal: boolean | null } | null>(null);
  const [swipeDx, setSwipeDx] = useState(0);
  function onTouchStart(e: React.TouchEvent) {
    if (!onSwipe || e.touches.length !== 1) return;
    swipeRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, horizontal: null };
  }
  function onTouchMove(e: React.TouchEvent) {
    const st = swipeRef.current;
    if (!st) return;
    const dx = e.touches[0].clientX - st.x;
    const dy = e.touches[0].clientY - st.y;
    if (st.horizontal === null && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) st.horizontal = Math.abs(dx) > Math.abs(dy) * 1.5;
    if (st.horizontal) setSwipeDx(dx);
  }
  function onTouchEnd(e: React.TouchEvent) {
    const st = swipeRef.current;
    swipeRef.current = null;
    setSwipeDx(0);
    if (!st || !st.horizontal || !onSwipe) return;
    const dx = e.changedTouches[0].clientX - st.x;
    if (Math.abs(dx) >= 60) onSwipe(dx < 0 ? 1 : -1);
  }

  const today = toISODate(new Date());
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const weekDates = Array.from({ length: visibleDays }, (_, i) => addDays(weekStart, i));
  const weekISOs = weekDates.map(toISODate);
  const showNowLine = weekISOs.includes(today);

  return (
    <div
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={() => {
        swipeRef.current = null;
        setSwipeDx(0);
      }}
      style={{
        touchAction: onSwipe ? "pan-y" : undefined,
        transform: swipeDx ? `translateX(${Math.max(-90, Math.min(90, swipeDx * 0.4))}px)` : undefined,
        opacity: swipeDx ? 1 - Math.min(0.35, Math.abs(swipeDx) / 500) : undefined,
        transition: swipeDx ? "none" : "transform 0.18s ease, opacity 0.18s ease",
      }}
    >
      <div className="flex" style={{ marginLeft: leftPx }}>
        {weekDates.map((d, i) => {
          const iso = toISODate(d);
          const isToday = iso === today;
          return (
            <div
              key={i}
              className="flex-1 text-center text-xs font-bold py-2 rounded-t-md"
              style={{ background: isToday ? "#4f46e5" : "#f1f3f8", color: isToday ? "#ffffff" : "#334155", height: headerPx }}
            >
              {DAY_NAMES[(new Date(d).getDay() + 6) % 7]} {d.getDate()}
            </div>
          );
        })}
      </div>

      <div
        ref={scrollRef}
        className="overflow-y-auto rounded-b-md border border-slate-200"
        style={{ maxHeight: compact ? "calc(100vh - 430px)" : "calc(100vh - 260px)", minHeight: 320, background: "#ffffff" }}
      >
        <div className="flex relative" style={{ height: 24 * hourPx }}>
          {/* saat etiketleri */}
          <div style={{ width: leftPx }} className="relative shrink-0">
            {Array.from({ length: 24 }, (_, h) => (
              <div
                key={h}
                className="absolute right-2 text-[10px] text-slate-500"
                style={{ top: h * hourPx + 2 }}
              >
                {String(h).padStart(2, "0")}:00
              </div>
            ))}
          </div>

          {weekDates.map((d, dayIndex) => {
            const iso = toISODate(d);
            const dayEvents = events.filter((e) => e.lesson_date === iso);
            const isToday = iso === today;
            return (
              <div
                key={dayIndex}
                className="flex-1 relative border-l border-slate-200"
                style={{ background: isToday ? "rgba(79,70,229,0.05)" : "transparent" }}
                onDragOver={(e) => onDayDragOver(dayIndex, e)}
                onDrop={(e) => onDayDrop(dayIndex, e)}
                onDoubleClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const y = e.clientY - rect.top;
                  let minutes = Math.round((y / hourPx) * 60);
                  minutes = Math.max(0, Math.min(23 * 60 + 45, Math.round(minutes / 15) * 15));
                  setDialog({ kind: "new", date: d, time: minutesToTime(minutes) });
                }}
              >
                {/* saat çizgileri */}
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h} className="absolute left-0 right-0 border-t border-slate-100" style={{ top: h * hourPx }} />
                ))}

                {layoutDayEvents(dayEvents).map(({ ev, col, cols }) => {
                  const startMin = timeToMinutes(ev.lesson_time);
                  const top = (startMin / 60) * hourPx;
                  const height = Math.max(24, (DURATION_MIN / 60) * hourPx - 4);
                  const endText = addMinutesToTime(ev.lesson_time, DURATION_MIN);
                  const subjLine = ev.topic ? `${ev.subject} — ${ev.topic}` : ev.subject;
                  const gap = 2;
                  const leftPct = (col / cols) * 100;
                  const widthPct = 100 / cols;
                  return (
                    <div
                      key={`${ev.row_type}-${ev.row_id}`}
                      draggable
                      onDragStart={() => {
                        dragEventRef.current = ev;
                      }}
                      onDragEnd={() => {
                        dragEventRef.current = null;
                        setDragPreview(null);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setDialog({ kind: "edit", event: ev });
                      }}
                      className="absolute rounded-lg px-2 py-1 cursor-pointer overflow-hidden text-white"
                      style={{
                        top,
                        height,
                        left: `calc(${leftPct}% + ${gap}px)`,
                        width: `calc(${widthPct}% - ${gap * 2}px)`,
                        background: ev.color,
                        opacity: ev.status === "done" ? 0.95 : 0.85,
                        borderLeft: "3px solid #c4b5fd",
                        zIndex: col + 1,
                      }}
                      title={`${ev.student_name} • ${ev.lesson_time}–${endText}`}
                    >
                      <div className="text-[11px] font-bold truncate">{ev.student_name}</div>
                      <div className="text-[10px] opacity-90 truncate">
                        {ev.lesson_time} – {endText}
                      </div>
                      {!compact && cols === 1 && <div className="text-[10px] opacity-90 truncate">{subjLine}</div>}
                    </div>
                  );
                })}

                {dragPreview && dragPreview.dayIndex === dayIndex && (
                  <div
                    className="absolute left-1 right-1 rounded-lg border-2 border-dashed border-indigo-400 bg-indigo-50/60 pointer-events-none flex items-start justify-center z-10"
                    style={{
                      top: (dragPreview.minutes / 60) * hourPx,
                      height: Math.max(24, (DURATION_MIN / 60) * hourPx - 4),
                    }}
                  >
                    <span className="text-[10px] font-bold text-white bg-black/60 rounded px-1.5 py-0.5 mt-1 whitespace-nowrap">
                      {minutesToTime(dragPreview.minutes)} – {addMinutesToTime(minutesToTime(dragPreview.minutes), DURATION_MIN)}
                    </span>
                  </div>
                )}

                {isToday && showNowLine && (
                  <div className="absolute left-0 right-0 flex items-center pointer-events-none" style={{ top: (nowMinutes / 60) * hourPx }}>
                    <div className="w-2 h-2 rounded-full bg-red-500 -ml-1" />
                    <div className="h-[2px] bg-red-500 flex-1" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {dialog.kind === "new" && (
        <LessonFormDialog target={{ mode: "new", date: dialog.date, time: dialog.time }} onClose={() => setDialog({ kind: "none" })} onSave={handleNewSave} />
      )}
      {dialog.kind === "edit" && (
        <LessonFormDialog
          target={{ mode: "edit", event: dialog.event }}
          onClose={() => setDialog({ kind: "none" })}
          onSave={(fields) => requestSave(dialog.event, fields)}
          onDelete={() => requestDelete(dialog.event)}
        />
      )}
      {pending && (
        <RecurringScopeDialog
          actionText={pending.type === "save" ? "düzenlensin" : pending.type === "delete" ? "silinsin" : "taşınsın"}
          onChoice={handleScopeChoice}
        />
      )}
    </div>
  );
}
