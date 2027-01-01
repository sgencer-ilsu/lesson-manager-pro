"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { getPaymentsOverview, markUnpaidRowPaid, type PaymentsOverview, type UnpaidStudentRow } from "@/lib/data";
import { money, monthKey, TR_MONTHS } from "@/lib/utils";

const EMPTY: PaymentsOverview = { unpaid: [], paid: [], unpaidThisMonth: 0, unpaidPast: 0, paidThisMonth: 0 };

/** Dashboard ödemeler paneli: üstte ödenmeyenler, altta ödeyenler (alfabetik).
 *  "Ödenmeyen" toplamı "Alınmayan" kartına, "Ödenen" toplamı "Alınan"
 *  kartına eşittir (bu ay). */
function prevMonthKey(key: string) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
/** Bu ayın borçlarının Dashboard'da listelenmeye başladığı gün. */
const DUE_DAY = 25;
const monthLabel = (key: string) => `${TR_MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;

export default function UnpaidLessonsPanel() {
  const sb = useMemo(() => createClient(), []);
  const thisMonth = monthKey();
  const lastMonth = prevMonthKey(thisMonth);
  // Ödemeler ayın 25'i civarında toplanmaya başlıyor: bu ayın borçları
  // 25'inden itibaren listelenir; o güne kadar varsayılan sekme geçen aydır.
  const dueOpen = new Date().getDate() >= DUE_DAY;
  const [month, setMonth] = useState(() => (dueOpen ? thisMonth : lastMonth));
  const [data, setData] = useState<PaymentsOverview>(EMPTY);
  const [loading, setLoading] = useState(true);

  const monthRef = useRef(month);
  monthRef.current = month;
  async function load(m = monthRef.current) {
    const d = await getPaymentsOverview(sb, m);
    if (m !== monthRef.current) return; // sekme değiştiyse eski sonucu gösterme
    setData(d);
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load(month);
    const interval = setInterval(() => load(month), 60000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  async function markPaid(row: UnpaidStudentRow) {
    // Optimistic: ödenmeyenlerden çıkar; tam doğru rakamlar yeniden yüklenince gelir
    setData((d) => ({
      ...d,
      unpaid: d.unpaid.filter((r) => r.student_id !== row.student_id),
      unpaidThisMonth: d.unpaidThisMonth - row.thisMonth,
      unpaidPast: d.unpaidPast - row.past,
    }));
    try {
      await markUnpaidRowPaid(sb, row);
    } catch (e: any) {
      alert("Ödendi işaretlenemedi: " + (e?.message || "bilinmeyen hata"));
    }
    load();
  }

  // Bu ayın borçları 25'inden önce gösterilmez
  const hideDue = month === thisMonth && !dueOpen;

  return (
    <div className="card p-5">
      <div className="mb-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold text-ink">Ödemeler</h2>
          <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-semibold">
            {[lastMonth, thisMonth].map((m) => (
              <button
                key={m}
                onClick={() => setMonth(m)}
                className={`px-3 py-1 rounded-md ${month === m ? "bg-white text-indigo-700 shadow-sm" : "text-muted hover:text-ink"}`}
              >
                {TR_MONTHS[Number(m.slice(5, 7)) - 1]}
              </button>
            ))}
          </div>
        </div>
        <p className="text-xs text-muted mt-0.5">{monthLabel(month)} · öğrenci bazında, alfabetik</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[11px] text-muted">Ödenmeyen</div>
            <div className="text-lg font-bold text-amber-600">{hideDue ? "—" : money(data.unpaidThisMonth)}</div>
            {!hideDue && data.unpaidPast > 0 && <div className="text-[11px] text-muted">+ önceki aylardan {money(data.unpaidPast)}</div>}
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[11px] text-muted">Ödenen</div>
            <div className="text-lg font-bold text-emerald-600">{money(data.paidThisMonth)}</div>
          </div>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-muted">Yükleniyor…</p>
      ) : (
        <div className="flex flex-col gap-1.5 max-h-[420px] overflow-y-auto pr-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-600/80 mt-1 mb-0.5">Ödenmeyenler</div>
          {hideDue ? (
            <p className="text-sm text-muted mb-2">
              {TR_MONTHS[Number(thisMonth.slice(5, 7)) - 1]} ayının borçları ayın {DUE_DAY}&apos;inden itibaren burada listelenir.
            </p>
          ) : data.unpaid.length === 0 ? (
            <p className="text-sm text-muted mb-2">Ödenmemiş ders yok 🎉</p>
          ) : (
            data.unpaid.map((r) => (
              <div key={`u-${r.student_id}`} className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: r.color }} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-ink break-words">{r.student_name}</div>
                  <div className="text-[11px] text-muted">
                    {r.count} ders
                    {r.past > 0 && <span> · önceki aylardan {money(r.past)}</span>}
                  </div>
                </div>
                <div className="text-sm font-semibold text-amber-600 shrink-0 whitespace-nowrap">{money(r.total)}</div>
                <button
                  onClick={() => markPaid(r)}
                  className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-600 hover:brightness-110 shrink-0 whitespace-nowrap"
                  title={`${monthLabel(month)} ve önceki aylardan kalan ödenmemiş derslerini ödendi yap (sonraki aylara dokunmaz)`}
                >
                  Ödendi
                </button>
              </div>
            ))
          )}

          <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-600/80 mt-3 mb-0.5">Ödeyenler</div>
          {data.paid.length === 0 ? (
            <p className="text-sm text-muted">{monthLabel(month)} için henüz ödeme yok.</p>
          ) : (
            data.paid.map((r) => (
              <div key={`p-${r.student_id}`} className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white/60 px-3 py-2">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: r.color }} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-ink break-words">{r.student_name}</div>
                  <div className="text-[11px] text-muted">{r.count} ders</div>
                </div>
                <div className="text-sm font-semibold text-emerald-600 shrink-0 whitespace-nowrap">{money(r.total)}</div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
