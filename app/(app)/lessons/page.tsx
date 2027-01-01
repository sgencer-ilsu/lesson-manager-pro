"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { countLessons, getStudents, getLessonRows, updateLessonTopic, updatePlannedTopic, updateLessonPaid, updatePlannedPaid, type LessonRow } from "@/lib/data";
import { exportCSV, exportPDF } from "@/lib/export";
import type { Student } from "@/lib/types";
import { money, monthKey, TR_DAYS_SHORT, TR_MONTHS } from "@/lib/utils";
import MonthPicker from "@/components/MonthPicker";

function Stat({ label, value, tone }: { label: string; value: string; tone?: "emerald" | "amber" | "red" }) {
  const valueColor = tone === "emerald" ? "text-emerald-600" : tone === "amber" ? "text-amber-600" : tone === "red" ? "text-red-600" : "text-ink";
  return (
    <div className="bg-white px-4 py-3">
      <div className="text-[11px] text-muted font-medium">{label}</div>
      <div className={`text-[17px] font-bold tabular-nums whitespace-nowrap ${valueColor}`}>{value}</div>
    </div>
  );
}

function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-muted font-medium">{label}</span>
      <div className="seg">
        {options.map((o) => (
          <button key={o} className={value === o ? "on" : ""} onClick={() => onChange(o)}>
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}

/** "2027-01-04" → "4 Ocak" + "Pzt" */
function dateParts(iso: string) {
  const d = new Date(`${iso}T00:00:00`);
  return { day: `${d.getDate()} ${TR_MONTHS[d.getMonth()]}`, wd: TR_DAYS_SHORT[(d.getDay() + 6) % 7] };
}

export default function LessonsPage() {
  const sb = createClient();
  const [students, setStudents] = useState<Student[]>([]);
  const [month, setMonth] = useState(monthKey());
  const [studentId, setStudentId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<"Tümü" | "Yapıldı" | "Planlandı">("Tümü");
  const [paidFilter, setPaidFilter] = useState<"Tümü" | "Ödendi" | "Ödenmedi">("Tümü");
  const [rows, setRows] = useState<LessonRow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // Pasif öğrenciler de dahil: o ayki ders/ödeme geçmişini görebilmek için
    // filtre listesinde pasif öğrenciler de yer almalı (sadece takvime ders
    // eklerken gizleniyorlar, bkz. LessonFormDialog).
    getStudents(sb).then(setStudents);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function filter() {
    setLoading(true);
    try {
      setRows(await getLessonRows(sb, month, studentId, statusFilter, paidFilter));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    filter();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, studentId, statusFilter, paidFilter]);

  async function toggleTopic(row: LessonRow, newTopic: string) {
    if (row.row_type === "lesson") {
      await updateLessonTopic(sb, row.row_id, newTopic);
    } else {
      await updatePlannedTopic(sb, row.row_id, newTopic);
    }
    setRows((rs) => rs.map((r) => (r === row ? { ...r, topic: newTopic } : r)));
  }

  // Durum (yapıldı/planlandı) ile ödeme birbirinden bağımsızdır: henüz
  // yapılmamış bir ders de peşin ödenmiş olabilir, bu yüzden ödeme butonu
  // hem "lesson" hem "planned" satırlarında çalışır.
  async function togglePaid(row: LessonRow) {
    const next = !row.paid;
    if (row.row_type === "lesson") {
      await updateLessonPaid(sb, row.row_id, next);
    } else {
      await updatePlannedPaid(sb, row.row_id, next);
    }
    setRows((rs) => rs.map((r) => (r === row ? { ...r, paid: next } : r)));
  }

  const total = rows.reduce((a, r) => a + (r.fee || 0), 0);
  const done = rows.filter((r) => r.row_type === "lesson").reduce((a, r) => a + (r.fee || 0), 0);
  const planned = rows.filter((r) => r.row_type === "planned").reduce((a, r) => a + (r.fee || 0), 0);
  const paid = rows.filter((r) => r.paid).reduce((a, r) => a + (r.fee || 0), 0);
  const unpaid = rows.filter((r) => !r.paid).reduce((a, r) => a + (r.fee || 0), 0);
  const studentName = studentId ? students.find((s) => s.id === studentId)?.name || null : null;
  const filtered = studentId !== null || statusFilter !== "Tümü" || paidFilter !== "Tümü";

  return (
    <div className="max-w-[1200px] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-ink">Dersler</h1>
        <div className="flex flex-wrap items-center gap-2">
          <MonthPicker value={month} onChange={setMonth} />
          <button className="btn" onClick={() => exportCSV(rows, `ders_raporu_${month}.csv`)} disabled={rows.length === 0}>
            CSV
          </button>
          <button className="btn" onClick={() => exportPDF(rows, month, studentName)} disabled={rows.length === 0}>
            PDF
          </button>
        </div>
      </div>

      <div className="card px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted font-medium">Öğrenci</span>
          <select className="input !w-[190px]" value={studentId ?? 0} onChange={(e) => setStudentId(Number(e.target.value) || null)}>
            <option value={0}>Tümü</option>
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {!s.active ? " (Pasif)" : ""}
              </option>
            ))}
          </select>
        </div>
        <Seg label="Durum" value={statusFilter} options={["Tümü", "Yapıldı", "Planlandı"] as const} onChange={setStatusFilter} />
        <Seg label="Ödeme" value={paidFilter} options={["Tümü", "Ödendi", "Ödenmedi"] as const} onChange={setPaidFilter} />
        {filtered && (
          <button
            className="text-xs font-semibold text-indigo-600 hover:underline"
            onClick={() => {
              setStudentId(null);
              setStatusFilter("Tümü");
              setPaidFilter("Tümü");
            }}
          >
            Filtreleri temizle
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px rounded-2xl border border-slate-200 bg-slate-200 overflow-hidden shadow-sm">
        <Stat label="Toplam" value={money(total)} />
        <Stat label="Yapılan" value={money(done)} tone="emerald" />
        <Stat label="Planlanan" value={money(planned)} tone="amber" />
        <Stat label="Ödendi" value={money(paid)} tone="emerald" />
        <Stat label="Ödenmedi" value={money(unpaid)} tone="red" />
        <Stat label="Ders" value={String(countLessons(rows))} />
      </div>

      <div className={`card overflow-x-auto ${loading ? "opacity-60" : ""}`}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Tarih</th>
              <th>Saat</th>
              <th>Öğrenci</th>
              <th>Okul</th>
              <th>Ders</th>
              <th>Konu</th>
              <th className="!text-right">Tutar</th>
              <th>Durum</th>
              <th>Ödeme</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.row_type}-${r.row_id}`} className={r.row_type === "planned" ? "opacity-60" : ""}>
                <td className="whitespace-nowrap">
                  <span className="font-semibold">{dateParts(r.lesson_date).day}</span> <span className="text-muted">{dateParts(r.lesson_date).wd}</span>
                </td>
                <td className="tabular-nums">{r.lesson_time}</td>
                <td>
                  {r.name}
                  {r.group_id && (
                    <span
                      className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-purple-50 text-purple-600 whitespace-nowrap"
                      title="Grup dersi"
                    >
                      Grup{r.group_with ? ` · ${r.group_with} ile` : ""}
                    </span>
                  )}
                </td>
                <td>{r.school}</td>
                <td>{r.subject}</td>
                <td>
                  <input
                    key={`${r.row_type}-${r.row_id}-${r.topic}`}
                    className="bg-transparent border-b border-transparent hover:border-slate-200 focus:border-accent outline-none w-full"
                    defaultValue={r.topic}
                    placeholder="—"
                    onBlur={(e) => toggleTopic(r, e.target.value)}
                  />
                </td>
                <td className="text-right tabular-nums font-semibold whitespace-nowrap">{money(r.fee)}</td>
                <td>
                  <span
                    className={`text-xs font-semibold px-2 py-1 rounded-full ${
                      r.row_type === "lesson" ? "bg-blue-50 text-indigo-600" : "bg-slate-100 text-muted"
                    }`}
                  >
                    {r.row_type === "lesson" ? "Yapıldı" : "Planlandı"}
                  </span>
                </td>
                <td>
                  <button
                    onClick={() => togglePaid(r)}
                    className={`text-xs font-semibold px-2 py-1 rounded-full ${r.paid ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600"}`}
                    title="Ödeme durumunu değiştirmek için tıkla"
                  >
                    {r.paid ? "Ödendi" : "Ödenmedi"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="text-sm text-muted p-5">{loading ? "Yükleniyor…" : "Kayıt bulunamadı."}</p>}
      </div>
    </div>
  );
}
