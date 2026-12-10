"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Student, CalendarEvent } from "@/lib/types";
import { getActiveStudents, getEffectiveFee } from "@/lib/data";
import { addDays, GROUP_FEE, toISODate } from "@/lib/utils";

type NewMode = { mode: "new"; date: Date; time: string | null };
type EditMode = { mode: "edit"; event: CalendarEvent };

export default function LessonFormDialog({
  target,
  onClose,
  onSave,
  onDelete,
}: {
  target: NewMode | EditMode;
  onClose: () => void;
  onSave: (fields: {
    studentId: number;
    /** Grup dersinde ikinci öğrenci (yeni ders eklerken). */
    studentId2: number | null;
    date: string;
    time: string;
    /** Grup dersinde öğrenci başına ücret. */
    fee: number;
    note: string;
    recurring: boolean;
    recurrenceEnd: string | null;
  }) => void | Promise<void>;
  onDelete?: () => void;
}) {
  const sb = createClient();
  const [students, setStudents] = useState<Student[]>([]);
  const isEdit = target.mode === "edit";
  // Düzenlenen ders bir grup dersi mi? (takvimde tek kartta birleşmiş)
  const editMembers = isEdit ? (target as EditMode).event.group_members : undefined;
  const isGroupEdit = !!editMembers && editMembers.length > 1;

  const initial = isEdit
    ? {
        studentId: (target as EditMode).event.student_id,
        date: (target as EditMode).event.lesson_date,
        time: (target as EditMode).event.lesson_time,
        // Grup dersinde kartın ücreti ilk öğrencinin (öğrenci başına) ücretidir.
        fee: isGroupEdit ? editMembers![0].fee : (target as EditMode).event.fee,
        note: (target as EditMode).event.topic,
      }
    : {
        studentId: 0,
        date: toISODate((target as NewMode).date),
        time: (target as NewMode).time || "16:00",
        fee: 0,
        note: "",
      };

  const [studentId, setStudentId] = useState(initial.studentId);
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [fee, setFee] = useState(String(initial.fee || ""));
  const [note, setNote] = useState(initial.note);
  const [recurring, setRecurring] = useState(false);
  const [recurrenceEnd, setRecurrenceEnd] = useState(toISODate(addDays(new Date(), 182)));
  const [isGroup, setIsGroup] = useState(false);
  const [studentId2, setStudentId2] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    getActiveStudents(sb).then(async (rows) => {
      setStudents(rows);
      if (!isEdit && rows.length && !studentId) {
        const first = rows[0];
        setStudentId(first.id);
        if (!fee) {
          const f = await getEffectiveFee(sb, first.id, date.slice(0, 7));
          setFee(String(f || ""));
        }
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleStudentChange(id: number) {
    setStudentId(id);
    if (isGroup) return; // grup dersinde ücret öğrenci başına sabit kalır
    const f = await getEffectiveFee(sb, id, date.slice(0, 7));
    setFee(String(f || ""));
  }

  async function handleGroupToggle(on: boolean) {
    setIsGroup(on);
    if (on) {
      setFee(String(GROUP_FEE));
      if (!studentId2) {
        const other = students.find((s) => s.id !== studentId);
        if (other) setStudentId2(other.id);
      }
    } else if (studentId) {
      const f = await getEffectiveFee(sb, studentId, date.slice(0, 7));
      setFee(String(f || ""));
    }
  }

  const groupInvalid = isGroup && (!studentId2 || studentId2 === studentId);

  async function submit() {
    if (!studentId || groupInvalid || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave({
        studentId,
        studentId2: isGroup ? studentId2 : null,
        date,
        time,
        fee: parseFloat(fee || "0") || 0,
        note,
        recurring,
        recurrenceEnd: recurring ? recurrenceEnd : null,
      });
    } catch (err: any) {
      // Hata olursa form açık kalır ve nedeni gösterilir (eskiden sessizce takılıyordu).
      setSaveError(err?.message || err?.details || String(err) || "Bilinmeyen hata");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-white font-bold mb-4">{isEdit ? "Dersi Düzenle" : "Yeni Ders"}</h3>

        <div className="space-y-3">
          {isGroupEdit ? (
            <div>
              <label className="block text-xs text-muted mb-1">Grup dersi</label>
              <div className="input opacity-80">{(target as EditMode).event.student_name}</div>
            </div>
          ) : (
            <div>
              <label className="block text-xs text-muted mb-1">{isGroup ? "1. Öğrenci" : "Öğrenci"}</label>
              <select className="input" value={studentId} onChange={(e) => handleStudentChange(Number(e.target.value))}>
                <option value={0} disabled>
                  Öğrenci seçin
                </option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!isEdit && (
            <label className="flex items-center gap-2 text-sm text-muted">
              <input type="checkbox" checked={isGroup} onChange={(e) => handleGroupToggle(e.target.checked)} />
              Grup dersi (2 öğrenci)
            </label>
          )}
          {!isEdit && isGroup && (
            <div>
              <label className="block text-xs text-muted mb-1">2. Öğrenci</label>
              <select className="input" value={studentId2} onChange={(e) => setStudentId2(Number(e.target.value))}>
                <option value={0} disabled>
                  Öğrenci seçin
                </option>
                {students
                  .filter((s) => s.id !== studentId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
              {groupInvalid && <p className="text-xs text-red-400 mt-1">İki farklı öğrenci seçmelisin.</p>}
            </div>
          )}
          <div className="flex gap-3">
            <div className="flex-1">
              <label className="block text-xs text-muted mb-1">Tarih</label>
              <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="flex-1">
              <label className="block text-xs text-muted mb-1">Saat</label>
              <input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="block text-xs text-muted mb-1">{isGroup || isGroupEdit ? "Tutar (öğrenci başına)" : "Tutar"}</label>
            <input className="input" placeholder="Öğrenciden otomatik gelir" value={fee} onChange={(e) => setFee(e.target.value)} />
          </div>
          <div>
            <label className="block text-xs text-muted mb-1">Konu / Not</label>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Konu / not" />
          </div>

          {!isEdit && (
            <>
              <label className="flex items-center gap-2 text-sm text-muted">
                <input type="checkbox" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} />
                Her hafta tekrar et
              </label>
              {recurring && (
                <div>
                  <label className="block text-xs text-muted mb-1">Tekrar bitiş</label>
                  <input type="date" className="input" value={recurrenceEnd} onChange={(e) => setRecurrenceEnd(e.target.value)} />
                </div>
              )}
            </>
          )}
        </div>

        {saveError && (
          <p className="text-sm text-red-400 mt-4 break-words">Kaydedilemedi: {saveError}</p>
        )}

        <div className="flex gap-2 mt-6">
          <button className="btn-primary flex-1" onClick={submit} disabled={!studentId || groupInvalid || saving}>
            {saving ? "Kaydediliyor…" : "Kaydet"}
          </button>
          {isEdit && onDelete && (
            <button className="btn-danger" onClick={onDelete}>
              Sil
            </button>
          )}
          <button className="btn" onClick={onClose}>
            Vazgeç
          </button>
        </div>
      </div>
    </div>
  );
}
