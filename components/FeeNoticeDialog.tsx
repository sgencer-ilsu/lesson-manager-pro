"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { getEffectiveFee } from "@/lib/data";
import type { Student } from "@/lib/types";
import type { Honorific } from "@/lib/parentImage";
import { copyFeeNoticeImage, downloadBlob, renderFeeNoticeImage, type FeeNoticeInput } from "@/lib/feeNoticeImage";
import MonthPicker from "@/components/MonthPicker";

function prevMonthKey(key: string) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Veliye ücret güncellemesi bilgilendirme resmi (PNG). YALNIZCA görseldir:
 *  öğrencinin kayıtlı ücretine veya ders kayıtlarına hiçbir şey yazmaz. */
export default function FeeNoticeDialog({ student, defaultMonth, onClose }: { student: Student; defaultMonth: string; onClose: () => void }) {
  const sb = useMemo(() => createClient(), []);
  const [month, setMonth] = useState(defaultMonth);
  const [honorific, setHonorific] = useState<Honorific>(() => {
    try {
      return localStorage.getItem(`veli-hitap-${student.id}`) === "Bey" ? "Bey" : "Hanım";
    } catch {
      return "Hanım";
    }
  });
  const [oldFee, setOldFee] = useState("");
  const [newFee, setNewFee] = useState("");
  const [preview, setPreview] = useState<{ url: string; blob: Blob; key: string } | null>(null);
  const [msg, setMsg] = useState("");

  // Eski ücret: seçilen aydan önceki ayın geçerli ücreti. Yeni ücret: seçilen
  // ay için kayıtlıysa o (farklıysa) önerilir; istenirse elle değiştirilir.
  useEffect(() => {
    let alive = true;
    Promise.all([getEffectiveFee(sb, student.id, prevMonthKey(month)), getEffectiveFee(sb, student.id, month)])
      .then(([before, current]) => {
        if (!alive) return;
        setOldFee(String(before || ""));
        setNewFee(current && current !== before ? String(current) : "");
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [sb, student.id, month]);

  function changeHonorific(v: Honorific) {
    setHonorific(v);
    try {
      localStorage.setItem(`veli-hitap-${student.id}`, v);
    } catch {}
  }

  const input: FeeNoticeInput | null = useMemo(() => {
    const o = parseFloat(oldFee) || 0;
    const n = parseFloat(newFee) || 0;
    if (!o || !n) return null;
    return { parentName: student.parent_name || "", honorific, monthText: month, oldFee: o, newFee: n };
  }, [student.parent_name, honorific, month, oldFee, newFee]);
  const inputKey = input ? JSON.stringify(input) : "";

  // Önizleme (yazarken her tuşta değil, kısa bir beklemeden sonra çizilir)
  const lastUrl = useRef<string | null>(null);
  useEffect(() => {
    if (!input) return;
    const t = setTimeout(async () => {
      try {
        const blob = await renderFeeNoticeImage(input);
        const url = URL.createObjectURL(blob);
        if (lastUrl.current) URL.revokeObjectURL(lastUrl.current);
        lastUrl.current = url;
        setPreview({ url, blob, key: inputKey });
      } catch (e: any) {
        setMsg("Önizleme oluşturulamadı: " + (e?.message || "bilinmeyen hata"));
      }
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputKey]);
  useEffect(() => () => {
    if (lastUrl.current) URL.revokeObjectURL(lastUrl.current);
  }, []);

  const ready = preview && preview.key === inputKey ? preview.blob : null;

  async function copy() {
    if (!input) return;
    try {
      await copyFeeNoticeImage(ready || renderFeeNoticeImage(input));
      setMsg("Kopyalandı, WhatsApp'ta sohbete yapıştırabilirsin.");
    } catch (e: any) {
      setMsg("Kopyalanamadı: " + (e?.message || "bilinmeyen hata"));
    }
  }
  async function download() {
    if (!input) return;
    const blob = ready || (await renderFeeNoticeImage(input));
    const safe = student.name.replace(/[^a-zA-Z0-9ğüşöçİĞÜŞÖÇı _-]/g, "_").replace(/ /g, "_");
    downloadBlob(blob, `${safe}_${month}_Ucret_Bilgilendirme.png`);
    setMsg("İndirildi.");
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-start justify-center pt-4 px-4 md:items-center md:pt-0" onClick={onClose}>
      <div
        className="w-full max-w-[940px] bg-[#101828] border border-[#24314c] rounded-2xl flex flex-col md:flex-row gap-5 p-5 overflow-y-auto"
        style={{ maxHeight: "calc(100vh - 40px)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="md:w-[340px] shrink-0 space-y-3">
          <div>
            <h3 className="text-white font-bold text-lg">Ücret bilgilendirmesi</h3>
            <p className="text-xs text-muted mt-0.5">
              {student.name} · veli: {student.parent_name || "—"}
            </p>
          </div>
          <div>
            <label className="block text-xs text-muted mb-1.5">Geçerli olduğu ay</label>
            <MonthPicker value={month} onChange={setMonth} />
          </div>
          <div>
            <label className="block text-xs text-muted mb-1.5">Veli hitabı</label>
            <select className="input w-full" value={honorific} onChange={(e) => changeHonorific(e.target.value as Honorific)}>
              <option value="Hanım">Hanım</option>
              <option value="Bey">Bey</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-muted mb-1.5">Şu anki ücret (TL)</label>
            <input className="input w-full" inputMode="numeric" value={oldFee} onChange={(e) => setOldFee(e.target.value.replace(/[^0-9]/g, ""))} />
          </div>
          <div>
            <label className="block text-xs text-muted mb-1.5">Yeni ücret (TL)</label>
            <input
              className="input w-full"
              inputMode="numeric"
              placeholder="Yeni ücreti yaz"
              value={newFee}
              onChange={(e) => setNewFee(e.target.value.replace(/[^0-9]/g, ""))}
            />
          </div>
          <p className="text-[11px] text-muted">Bu pencere sadece resim hazırlar; öğrencinin kayıtlı ücretini veya derslerini değiştirmez.</p>
          <div className="flex gap-2">
            <button className="btn-primary flex-1" onClick={copy} disabled={!input}>
              Kopyala
            </button>
            <button className="btn flex-1" onClick={download} disabled={!input}>
              İndir
            </button>
          </div>
          <button className="btn w-full" onClick={onClose}>
            Kapat
          </button>
          {msg && <p className="text-xs text-muted">{msg}</p>}
        </div>

        <div className="flex-1 min-w-0">
          {input && preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview.url} alt="Ücret bilgilendirme önizlemesi" className="w-full rounded-xl" />
          ) : (
            <div className="h-full min-h-[240px] flex items-center justify-center rounded-xl border border-dashed border-[#24314c] text-sm text-muted p-6 text-center">
              {input ? "Hazırlanıyor…" : "Önizleme için şu anki ve yeni ücreti gir."}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
