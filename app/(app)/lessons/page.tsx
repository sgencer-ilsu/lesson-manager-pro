"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import { countLessons, getCarryoverRows, markPaymentRequested, getStudents, getLessonRows, updateLessonTopic, updatePlannedTopic, updateLessonPaid, updatePlannedPaid, type LessonRow } from "@/lib/data";
import { exportCSV, exportPDF } from "@/lib/export";
import { exportStudentImage } from "@/lib/studentImage";
import { copyParentImage, downloadParentImage, parentGreetingName, renderParentImage, type Honorific } from "@/lib/parentImage";
import { TZ_OPTIONS } from "@/lib/timezones";
import type { Student } from "@/lib/types";
import { money, monthKey } from "@/lib/utils";
import MonthPicker from "@/components/MonthPicker";

function StatChip({ label, value, tone }: { label: string; value: string; tone?: "emerald" | "amber" | "red" }) {
  const valueColor = tone === "emerald" ? "text-emerald-300" : tone === "amber" ? "text-amber-300" : tone === "red" ? "text-red-300" : "text-white";
  return (
    <div className="rounded-xl border border-[#1f2a40] bg-[#101828] px-4 py-2.5 min-w-[110px]">
      <div className="text-[11px] text-muted font-medium">{label}</div>
      <div className={`text-base font-bold ${valueColor}`}>{value}</div>
    </div>
  );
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
  const [tzKey, setTzKey] = useState("UK");
  const [imgBusy, setImgBusy] = useState(false);
  const [imgMsg, setImgMsg] = useState("");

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
  async function makeStudentImage() {
    if (!studentName || rows.length === 0) return;
    setImgBusy(true);
    setImgMsg("");
    try {
      const { copied } = await exportStudentImage(rows, month, studentName, tzKey);
      setImgMsg(copied ? "Resim indirildi ve panoya kopyalandı (WhatsApp Web'de Ctrl+V ile yapıştırabilirsin)." : "Resim indirildi.");
    } catch (e: any) {
      setImgMsg("Resim oluşturulamadı: " + (e?.message || "bilinmeyen hata"));
    } finally {
      setImgBusy(false);
    }
  }

  const studentName = studentId ? students.find((s) => s.id === studentId)?.name || null : null;
  const parentName = studentId ? students.find((s) => s.id === studentId)?.parent_name || "" : "";

  // Veli hitabı (Hanım/Bey) öğrenci başına bu tarayıcıda hatırlanır.
  const [honorific, setHonorific] = useState<Honorific>("Hanım");
  useEffect(() => {
    if (!studentId) return;
    try {
      const v = localStorage.getItem(`veli-hitap-${studentId}`);
      setHonorific(v === "Bey" ? "Bey" : "Hanım");
    } catch {
      setHonorific("Hanım");
    }
  }, [studentId]);
  function changeHonorific(v: Honorific) {
    setHonorific(v);
    try {
      if (studentId) localStorage.setItem(`veli-hitap-${studentId}`, v);
    } catch {}
  }
  const greetingPreview = parentGreetingName(parentName, honorific);

  const [parentBusy, setParentBusy] = useState<"" | "download" | "copy">("");

  // Veli raporuna eklenecek önceki aylardan kalan ödenmemiş dersler
  // (Aralık 2026'dan itibaren). Dersler her yenilendiğinde tekrar okunur.
  const [carry, setCarry] = useState<LessonRow[]>([]);
  useEffect(() => {
    if (!studentId) {
      setCarry([]);
      return;
    }
    let alive = true;
    getCarryoverRows(sb, studentId, month)
      .then((c) => alive && setCarry(c))
      .catch(() => alive && setCarry([]));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId, month, rows]);

  // "Kopyala"nın üzerine gelince resmin önizlemesi açılır. Aynı veriler için
  // tekrar çizilmez; ay/öğrenci/hitap/dersler değişince yeniden üretilir.
  const previewKey = studentId
    ? JSON.stringify([month, studentId, honorific, parentName, rows.map((r) => [r.row_type, r.row_id, r.lesson_date, r.lesson_time, r.fee, r.topic]), carry.map((r) => [r.row_id, r.fee])])
    : "";
  const [preview, setPreview] = useState<{ key: string; url: string; blob: Blob } | null>(null);
  const copyBtnRef = useRef<HTMLDivElement>(null);
  const [previewPos, setPreviewPos] = useState<{ top: number; right: number; maxH: number } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewErr, setPreviewErr] = useState("");
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview.url);
  }, [preview]);
  async function openPreview() {
    if (!studentName || rows.length === 0) return;
    const rect = copyBtnRef.current?.getBoundingClientRect();
    if (rect) {
      const top = rect.bottom + 8;
      setPreviewPos({ top, right: Math.max(8, window.innerWidth - rect.right), maxH: window.innerHeight - top - 12 });
    }
    setPreviewOpen(true);
    if (preview?.key === previewKey) return;
    setPreviewErr("");
    try {
      const blob = await renderParentImage({ rows, monthText: month, studentName, parentName, honorific, carry });
      setPreview({ key: previewKey, url: URL.createObjectURL(blob), blob });
    } catch (e: any) {
      setPreviewErr(e?.message || "Önizleme oluşturulamadı");
    }
  }
  async function makeParentImage(kind: "download" | "copy") {
    if (!studentName || rows.length === 0) return;
    setParentBusy(kind);
    const input = { rows, monthText: month, studentName, parentName, honorific, carry };
    try {
      if (kind === "copy") {
        await copyParentImage(input, preview?.key === previewKey ? preview.blob : undefined);
        setImgMsg("Veli raporu panoya kopyalandı, WhatsApp'ta sohbete yapıştırabilirsin.");
      } else {
        await downloadParentImage(input);
        setImgMsg("Veli raporu indirildi.");
      }
      // Ücret istendi: bu ayın ödenmemiş dersleri Dashboard'daki
      // "Bekleyen Ödemeler"de görünmeye başlar (ilk istenme tarihi korunur).
      if (studentId) markPaymentRequested(sb, studentId, month).catch(() => {});
    } catch (e: any) {
      setImgMsg("Veli raporu oluşturulamadı: " + (e?.message || "bilinmeyen hata"));
    } finally {
      setParentBusy("");
    }
  }

  return (
    <div className="max-w-[1200px] space-y-5">
      <h1 className="text-2xl font-bold text-white">Dersler</h1>

      <div className="card p-4">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label className="block text-xs text-muted mb-1.5">Ay</label>
            <MonthPicker value={month} onChange={setMonth} />
          </div>
          <div>
            <label className="block text-xs text-muted mb-1.5">Öğrenci</label>
            <select className="input w-[180px]" value={studentId ?? 0} onChange={(e) => setStudentId(Number(e.target.value) || null)}>
              <option value={0}>Tümü</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {!s.active ? " (Pasif)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-muted mb-1.5">Durum</label>
            <select className="input w-[130px]" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)}>
              <option>Tümü</option>
              <option>Yapıldı</option>
              <option>Planlandı</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-muted mb-1.5">Ödeme</label>
            <select className="input w-[130px]" value={paidFilter} onChange={(e) => setPaidFilter(e.target.value as any)}>
              <option>Tümü</option>
              <option>Ödendi</option>
              <option>Ödenmedi</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-muted mb-1.5">Öğrenci resmi: saat dilimi</label>
            <select className="input w-[200px]" value={tzKey} onChange={(e) => setTzKey(e.target.value)}>
              {TZ_OPTIONS.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-muted mb-1.5">Veli hitabı</label>
            <select
              className="input w-[110px]"
              value={honorific}
              onChange={(e) => changeHonorific(e.target.value as Honorific)}
              disabled={!studentId}
              title={greetingPreview ? `Resimde: "${greetingPreview} merhabalar"` : "Öğrenci kartında Veli Adı boş"}
            >
              <option value="Hanım">Hanım</option>
              <option value="Bey">Bey</option>
            </select>
          </div>

          <div className="flex flex-wrap gap-2 ml-auto">
            <button className="btn-primary" onClick={filter} disabled={loading}>
              {loading ? "Filtreleniyor…" : "Filtrele"}
            </button>
            <button className="btn" onClick={() => exportCSV(rows, `ders_raporu_${month}.csv`)}>
              CSV Aktar
            </button>
            <button className="btn" onClick={() => exportPDF(rows, month, studentName)}>
              PDF Kaydet
            </button>
            <button
              className="btn"
              onClick={() => makeParentImage("download")}
              disabled={parentBusy === "download" || !studentId || rows.length === 0}
              title={!studentId ? "Önce bir öğrenci seç" : "Mesaj, ders tablosu ve toplam ücret tek resimde (veli için)"}
            >
              {parentBusy === "download" ? "Hazırlanıyor…" : "Veli Raporu İndir"}
            </button>
            <div ref={copyBtnRef} onMouseEnter={openPreview} onMouseLeave={() => setPreviewOpen(false)}>
              <button
                className="btn min-w-[170px]"
                onClick={() => makeParentImage("copy")}
                disabled={!studentId || rows.length === 0}
                title={!studentId ? "Önce bir öğrenci seç" : undefined}
              >
                Veli Raporu Kopyala
              </button>
            </div>
            {previewOpen &&
              previewPos &&
              studentId &&
              rows.length > 0 &&
              typeof document !== "undefined" &&
              createPortal(
                // Sayfadaki tablonun üstünde kalması için body'ye taşınır;
                // fare olaylarını almaz, böylece butondan ayrılınca kapanır.
                <div
                  className="pointer-events-none fixed z-[1000] rounded-xl border border-[#26364f] bg-[#101828] p-2 shadow-2xl"
                  style={{ top: previewPos.top, right: previewPos.right, width: 380, maxWidth: "90vw" }}
                >
                  <div className="px-1 pb-2 text-[11px] text-muted">Önizleme · kopyalamak için butona tıkla</div>
                  {preview?.key === previewKey ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={preview.url}
                      alt="Veli raporu önizlemesi"
                      className="w-full rounded-lg object-contain object-top"
                      style={{ maxHeight: Math.max(200, previewPos.maxH - 40) }}
                    />
                  ) : (
                    <div className="h-[200px] flex items-center justify-center text-sm text-muted">{previewErr || "Hazırlanıyor…"}</div>
                  )}
                </div>,
                document.body
              )}
            <button
              className="btn"
              onClick={makeStudentImage}
              disabled={imgBusy || !studentId || rows.length === 0}
              title={!studentId ? "Resim için önce bir öğrenci seç" : "Ücretsiz, öğrencinin saatine çevrilmiş ders programı resmi (WhatsApp için)"}
            >
              {imgBusy ? "Hazırlanıyor…" : "Öğrenci Resmi"}
            </button>
          </div>
        </div>
        {studentId && (
          <p className="text-xs text-muted mt-3">
            Veli raporu hitabı: {greetingPreview ? `"${greetingPreview} merhabalar, nasılsınız?"` : `"Merhabalar, nasılsınız?" (öğrenci kartında Veli Adı boş)`}
          </p>
        )}
        {imgMsg && <p className="text-xs text-muted mt-1">{imgMsg}</p>}
      </div>

      <div className="flex flex-wrap gap-3">
        <StatChip label="Toplam" value={money(total)} />
        <StatChip label="Yapılan" value={money(done)} tone="emerald" />
        <StatChip label="Planlanan" value={money(planned)} tone="amber" />
        <StatChip label="Ödendi" value={money(paid)} tone="emerald" />
        <StatChip label="Ödenmedi" value={money(unpaid)} tone="red" />
        <StatChip label="Ders" value={String(countLessons(rows))} />
      </div>

      <div className="card overflow-hidden">
        <table className="data-table">
          <thead>
            <tr>
              <th>Tarih</th>
              <th>Saat</th>
              <th>Öğrenci</th>
              <th>Okul</th>
              <th>Ders</th>
              <th>Konu</th>
              <th>Tutar</th>
              <th>Durum</th>
              <th>Ödeme</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.row_type}-${r.row_id}`} className={r.row_type === "planned" ? "opacity-60" : ""}>
                <td>{r.lesson_date}</td>
                <td>{r.lesson_time}</td>
                <td>
                  {r.name}
                  {r.group_id && (
                    <span
                      className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-purple-900/40 text-purple-300 whitespace-nowrap"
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
                    className="bg-transparent border-b border-transparent hover:border-[#2a3d63] focus:border-accent outline-none w-full"
                    defaultValue={r.topic}
                    placeholder="—"
                    onBlur={(e) => toggleTopic(r, e.target.value)}
                  />
                </td>
                <td>{money(r.fee)}</td>
                <td>
                  <span
                    className={`text-xs font-semibold px-2 py-1 rounded-full ${
                      r.row_type === "lesson" ? "bg-blue-900/40 text-blue-300" : "bg-[#1f2a40] text-muted"
                    }`}
                  >
                    {r.row_type === "lesson" ? "Yapıldı" : "Planlandı"}
                  </span>
                </td>
                <td>
                  <button
                    onClick={() => togglePaid(r)}
                    className={`text-xs font-semibold px-2 py-1 rounded-full ${r.paid ? "bg-emerald-900/40 text-emerald-300" : "bg-amber-900/40 text-amber-300"}`}
                    title="Ödeme durumunu değiştirmek için tıkla"
                  >
                    {r.paid ? "Ödendi" : "Ödenmedi"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="text-sm text-muted p-5">Kayıt bulunamadı.</p>}
      </div>
    </div>
  );
}
