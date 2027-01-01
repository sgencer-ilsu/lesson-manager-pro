"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  getAllCarryoverRows,
  getIbans,
  isValidIban,
  normalizeIban,
  getLessonRows,
  getRequestedStudentIds,
  getStudents,
  getStudentsForMonth,
  markPaymentRequested,
  saveIbans,
  type IbanSetting,
  type LessonRow,
} from "@/lib/data";
import { renderParentImage, parentImageFilename, parentGreetingName, type Honorific } from "@/lib/parentImage";
import { renderFeeNoticeImage, copyFeeNoticeImage, downloadBlob, formatIban } from "@/lib/feeNoticeImage";
import { renderIbanCardImage } from "@/lib/ibanCardImage";
import type { Student } from "@/lib/types";
import { money, monthKey } from "@/lib/utils";
import MonthPicker from "@/components/MonthPicker";

type Tab = "report" | "change" | "new" | "iban";
type Status = "todo" | "sent" | "paid";

type Entry = {
  student: Student;
  /** Listede sağda görünen tutar */
  amount: number;
  sub: string;
  status?: Status;
  changed?: boolean;
  rows?: LessonRow[];
  carry?: LessonRow[];
  oldFee?: number;
  newFee?: number;
};

const TABS: { key: Tab; label: string }[] = [
  { key: "report", label: "Ay Sonu Raporu" },
  { key: "change", label: "Ücret Değişikliği" },
  { key: "new", label: "Yeni Öğrenci" },
  { key: "iban", label: "IBAN Kartı" },
];

const STATUS_LABEL: Record<Status, string> = { todo: "Gönderilmedi", sent: "Gönderildi", paid: "Ödendi" };
const STATUS_CLASS: Record<Status, string> = {
  todo: "bg-slate-100 text-slate-500",
  sent: "bg-amber-50 text-amber-700",
  paid: "bg-emerald-50 text-emerald-700",
};

function prevMonthKey(key: string) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Ayın ilk 10 günü ay sonu raporları için varsayılan olarak geçen ay açılır. */
function defaultReportMonth() {
  const now = new Date();
  return now.getDate() <= 10 ? prevMonthKey(monthKey()) : monthKey();
}

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toLocaleUpperCase("tr-TR") || "")
    .join("");
}

function readHonorific(id: number): Honorific {
  try {
    return localStorage.getItem(`veli-hitap-${id}`) === "Bey" ? "Bey" : "Hanım";
  } catch {
    return "Hanım";
  }
}

const safeName = (v: string) => v.replace(/[^a-zA-Z0-9ğüşöçİĞÜŞÖÇı _-]/g, "_").replace(/ /g, "_");

export default function MessagesPage() {
  const sb = useMemo(() => createClient(), []);
  const [tab, setTab] = useState<Tab>("report");
  const [month, setMonth] = useState(defaultReportMonth);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [honorific, setHonorific] = useState<Honorific>("Hanım");
  const [oldFee, setOldFee] = useState("");
  const [newFee, setNewFee] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  // Liste her yüklendiğinde artar; seçili öğrencinin alanları yeniden doldurulur
  const [version, setVersion] = useState(0);
  const previewRef = useRef<HTMLDivElement>(null);

  // IBAN'lar app_settings tablosundan okunur. Son seçilen IBAN, numarasıyla
  // bu tarayıcıda hatırlanır (liste değişse de yanlış banka seçilmez).
  const [ibans, setIbans] = useState<IbanSetting[]>([]);
  const [ibanStatus, setIbanStatus] = useState<"loading" | "ready" | "error">("loading");
  const [ibanErr, setIbanErr] = useState("");
  const [ibanNo, setIbanNo] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  async function loadIbans() {
    setIbanStatus("loading");
    setIbanErr("");
    try {
      const list = await getIbans(sb);
      setIbans(list);
      setIbanStatus("ready");
      let saved = "";
      try {
        saved = localStorage.getItem("veli-iban-no") || "";
        localStorage.removeItem("veli-iban"); // eski (sıra numaralı) kayıt
      } catch {}
      setIbanNo(list.some((b) => b.iban === saved) ? saved : "");
    } catch (e: any) {
      setIbanStatus("error");
      setIbanErr(e?.message || "bilinmeyen hata");
    }
  }
  useEffect(() => {
    loadIbans();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function chooseIban(no: string) {
    setIbanNo(no);
    try {
      localStorage.setItem("veli-iban-no", no);
    } catch {}
  }
  const selectedIbans = ibans.filter((b) => b.iban === ibanNo).slice(0, 1);

  // ---- Liste verisi ----
  const loadSeq = useRef(0);
  async function load() {
    const seq = ++loadSeq.current;
    if (tab === "iban") {
      // IBAN kartı öğrenciye bağlı değil
      setEntries([]);
      setSelectedId(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadErr("");
    try {
      let list: Entry[] = [];
      if (tab === "report") {
        const [students, rows, carry, requested] = await Promise.all([
          getStudents(sb),
          getLessonRows(sb, month, null, "Tümü", "Tümü"),
          getAllCarryoverRows(sb, month),
          getRequestedStudentIds(sb, month),
        ]);
        for (const st of students) {
          const r = rows.filter((x) => x.student_id === st.id);
          if (!r.length) continue;
          const c = carry.filter((x) => x.student_id === st.id);
          const amount = [...r, ...c].reduce((a, x) => a + (x.fee || 0), 0);
          const allPaid = r.every((x) => x.paid) && c.length === 0;
          const status: Status = allPaid ? "paid" : requested.has(st.id) ? "sent" : "todo";
          const parts = [`${r.length} ders`];
          if (c.length) parts.push(`+${c.length} önceki aydan`);
          if (r.some((x) => x.group_id)) parts.push("grup");
          list.push({ student: st, amount, sub: parts.join(" · "), status, rows: r, carry: c });
        }
      } else {
        const [now, prev] = await Promise.all([getStudentsForMonth(sb, month), getStudentsForMonth(sb, prevMonthKey(month))]);
        const prevFee = new Map(prev.map((s) => [s.id, s.monthFee]));
        for (const st of now) {
          if (!st.active) continue;
          const before = prevFee.get(st.id) ?? st.monthFee;
          if (tab === "change") {
            const changed = before !== st.monthFee;
            list.push({
              student: st,
              amount: st.monthFee,
              sub: changed ? `${money(before)} → ${money(st.monthFee)}` : "Ücret değişmedi",
              changed,
              oldFee: before,
              newFee: st.monthFee,
            });
          } else {
            list.push({ student: st, amount: st.monthFee, sub: st.parent_name ? `Veli: ${st.parent_name}` : "Veli adı girilmemiş", newFee: st.monthFee });
          }
        }
        // Ücret değişikliğinde değişenler en üstte
        if (tab === "change") list.sort((a, b) => Number(!!b.changed) - Number(!!a.changed));
      }
      list = tab === "change" ? list : list.sort((a, b) => a.student.name.localeCompare(b.student.name, "tr"));
      if (seq !== loadSeq.current) return;
      setEntries(list);
      setSelectedId((cur) => (cur && list.some((e) => e.student.id === cur) ? cur : list[0]?.student.id ?? null));
      setVersion((v) => v + 1);
    } catch (e: any) {
      if (seq === loadSeq.current) setLoadErr(e?.message || "Veriler yüklenemedi");
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, month]);

  const selected = entries.find((e) => e.student.id === selectedId) || null;

  // Öğrenci değişince hitap ve ücret alanları o öğrenciye göre dolar
  useEffect(() => {
    if (!selected) return;
    setHonorific(readHonorific(selected.student.id));
    setOldFee(selected.oldFee ? String(selected.oldFee) : "");
    setNewFee(selected.newFee && (tab === "new" || selected.changed) ? String(selected.newFee) : "");
    setMsg("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, version]);

  function changeHonorific(v: Honorific) {
    setHonorific(v);
    try {
      if (selected) localStorage.setItem(`veli-hitap-${selected.student.id}`, v);
    } catch {}
  }

  // ---- Görsel ----
  type Job = { key: string; filename: string; render: () => Promise<Blob> };
  const job: Job | null = useMemo(() => {
    if (tab === "iban") {
      // Kartta yalnızca seçilen IBAN yer alır
      if (!selectedIbans.length) return null;
      const list = selectedIbans;
      return {
        key: JSON.stringify(["iban", list]),
        filename: `IBAN_${safeName(list[0].bank)}.png`,
        render: () => renderIbanCardImage(list),
      };
    }
    if (!selected) return null;
    const st = selected.student;
    if (tab === "report") {
      const input = { rows: selected.rows || [], carry: selected.carry || [], monthText: month, studentName: st.name, parentName: st.parent_name || "", honorific, ibans: selectedIbans };
      return {
        key: JSON.stringify(["r", st.id, month, honorific, st.parent_name, selectedIbans, input.rows.map((r) => [r.row_id, r.fee, r.topic, r.lesson_date, r.lesson_time]), input.carry.map((r) => [r.row_id, r.fee])]),
        filename: parentImageFilename(st.name, month),
        render: () => renderParentImage(input),
      };
    }
    const o = parseFloat(oldFee) || 0;
    const n = parseFloat(newFee) || 0;
    if (!n || (tab === "change" && !o)) return null;
    const input = { kind: tab === "new" ? ("new" as const) : ("change" as const), studentName: st.name, parentName: st.parent_name || "", honorific, monthText: month, oldFee: o, newFee: n, ibans: selectedIbans };
    return {
      key: JSON.stringify(input),
      filename: `${safeName(st.name)}_${month}_${tab === "new" ? "Ders_Ucreti" : "Ucret_Bilgilendirme"}.png`,
      render: () => renderFeeNoticeImage(input),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, tab, month, honorific, oldFee, newFee, JSON.stringify(selectedIbans)]);

  const [preview, setPreview] = useState<{ key: string; url: string; blob: Blob } | null>(null);
  const [previewErr, setPreviewErr] = useState("");
  const lastUrl = useRef<string | null>(null);
  useEffect(() => {
    if (!job) return;
    setPreviewErr("");
    const t = setTimeout(async () => {
      try {
        const blob = await job.render();
        const url = URL.createObjectURL(blob);
        if (lastUrl.current) URL.revokeObjectURL(lastUrl.current);
        lastUrl.current = url;
        setPreview({ key: job.key, url, blob });
      } catch (e: any) {
        setPreviewErr(e?.message || "Önizleme oluşturulamadı");
      }
    }, 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.key]);
  useEffect(() => () => {
    if (lastUrl.current) URL.revokeObjectURL(lastUrl.current);
  }, []);
  const ready = job && preview?.key === job.key ? preview.blob : null;

  function afterSend() {
    // Ay sonu raporu gönderildi → Dashboard'daki Ödemeler paneli için kaydedilir
    if (tab !== "report" || !selected) return;
    const id = selected.student.id;
    markPaymentRequested(sb, id, month).catch(() => {});
    setEntries((list) => list.map((e) => (e.student.id === id && e.status === "todo" ? { ...e, status: "sent" } : e)));
  }

  async function copy() {
    if (!job) return;
    setBusy(true);
    try {
      await copyFeeNoticeImage(ready || job.render());
      setMsg("Görsel kopyalandı, WhatsApp'ta sohbete yapıştırabilirsin.");
      afterSend();
    } catch (e: any) {
      setMsg("Kopyalanamadı: " + (e?.message || "bilinmeyen hata"));
    } finally {
      setBusy(false);
    }
  }
  async function download() {
    if (!job) return;
    setBusy(true);
    try {
      downloadBlob(ready || (await job.render()), job.filename);
      setMsg("Görsel indirildi.");
      afterSend();
    } catch (e: any) {
      setMsg("İndirilemedi: " + (e?.message || "bilinmeyen hata"));
    } finally {
      setBusy(false);
    }
  }
  async function copyIban() {
    if (!selectedIbans.length) return;
    try {
      // Alt alta: hesap sahibi, banka, IBAN
      const b = selectedIbans[0];
      await navigator.clipboard.writeText([b.holder, b.bank, formatIban(b.iban)].filter(Boolean).join("\n"));
      setMsg(`${selectedIbans[0].bank} IBAN'ı metin olarak kopyalandı; görselin hemen ardından ayrı mesaj olarak yapıştır.`);
    } catch {
      setMsg("IBAN kopyalanamadı");
    }
  }
  const idx = entries.findIndex((e) => e.student.id === selectedId);
  function next() {
    if (idx >= 0 && idx < entries.length - 1) setSelectedId(entries[idx + 1].student.id);
  }

  const counts = useMemo(() => {
    const c = { todo: 0, sent: 0, paid: 0 };
    entries.forEach((e) => e.status && c[e.status]++);
    return c;
  }, [entries]);
  const changedCount = entries.filter((e) => e.changed).length;
  const greeting = selected ? parentGreetingName(selected.student.parent_name || "", honorific) : "";

  return (
    <div className="max-w-[1320px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-ink">Veli Mesajları</h1>
          <p className="text-sm text-muted mt-1">Rapor, ücret ve ödeme bilgisini hazırla; kopyalayıp WhatsApp&apos;a yapıştır.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 [&_button]:whitespace-nowrap">
          {tab !== "iban" && <MonthPicker value={month} onChange={setMonth} />}
          <button className="btn" onClick={() => setShowSettings(true)}>
            IBAN ayarları
          </button>
        </div>
      </div>

      <div className="seg">
        {TABS.map((t) => (
          <button
            key={t.key}
            className={tab === t.key ? "on" : ""}
            onClick={() => {
              if (t.key === tab) return;
              // Ay sonu raporu çoğunlukla geçen ay için; ücret mesajları bu ay ve sonrası için
              setMonth(t.key === "report" ? defaultReportMonth() : monthKey());
              setSelectedId(null);
              setEntries([]);
              setTab(t.key);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className={`grid gap-5 items-start ${tab === "iban" ? "max-w-[860px]" : "lg:grid-cols-[360px_1fr]"}`}>
        {/* Öğrenci listesi */}
        <div className={`card overflow-hidden ${tab === "iban" ? "hidden" : ""}`}>
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
            <h2 className="text-[15px] font-semibold text-ink">Öğrenciler</h2>
            <span className="text-sm text-muted">{loading ? "Yükleniyor…" : `${entries.length} öğrenci`}</span>
          </div>
          {tab === "report" && (
            <div className="grid grid-cols-3 border-b border-slate-100 text-center">
              {(["todo", "sent", "paid"] as Status[]).map((s) => (
                <div key={s} className="py-3">
                  <div className="text-[11px] text-muted">{STATUS_LABEL[s]}</div>
                  <div className="text-base font-bold text-ink">{counts[s]}</div>
                </div>
              ))}
            </div>
          )}
          {tab === "change" && (
            <div className="px-5 py-3 border-b border-slate-100 text-xs text-muted">
              {changedCount ? `${changedCount} öğrencinin ücreti bu ay değişti (üstte).` : "Bu ay ücreti değişen öğrenci yok. Ücreti Öğrenciler sayfasında değiştirebilir ya da burada elle yazabilirsin."}
            </div>
          )}
          <div className="max-h-[calc(100vh-330px)] overflow-y-auto">
            {loadErr && <div className="p-5 text-sm text-red-600">{loadErr}</div>}
            {!loading && !loadErr && entries.length === 0 && (
              <div className="p-6 text-sm text-muted text-center">{tab === "report" ? "Bu ayda ders bulunmuyor." : "Aktif öğrenci yok."}</div>
            )}
            {entries.map((e) => {
              const on = e.student.id === selectedId;
              return (
                <button
                  key={e.student.id}
                  onClick={() => {
                    setSelectedId(e.student.id);
                    // Telefonda liste ile önizleme alt alta: seçince önizlemeye kaydır
                    if (window.innerWidth < 1024) setTimeout(() => previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
                  }}
                  className={`w-full flex items-center gap-3 px-5 py-3 text-left border-b border-slate-100 last:border-b-0 transition-colors ${
                    on ? "bg-indigo-50/60 shadow-[inset_3px_0_0_#4f46e5]" : "hover:bg-slate-50"
                  }`}
                >
                  <span
                    className="w-9 h-9 rounded-full flex items-center justify-center text-[12px] font-bold text-white shrink-0"
                    style={{ background: e.student.color || "#6366f1" }}
                  >
                    {initials(e.student.name)}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium text-ink truncate">{e.student.name}</span>
                    <span className={`block text-xs truncate ${e.changed ? "text-indigo-600 font-medium" : "text-muted"}`}>{e.sub}</span>
                  </span>
                  <span className="text-right shrink-0">
                    <span className="block text-sm font-semibold text-ink">{money(e.amount)}</span>
                    {e.status && <span className={`inline-block mt-0.5 text-[11px] font-semibold px-2 py-0.5 rounded-full ${STATUS_CLASS[e.status]}`}>{STATUS_LABEL[e.status]}</span>}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Önizleme ve işlemler */}
        <div className="card p-5 scroll-mt-4" ref={previewRef}>
          {!selected && tab !== "iban" ? (
            <div className="h-[320px] flex items-center justify-center text-sm text-muted">Soldan bir öğrenci seç.</div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3 mb-4">
                <div className={`flex items-center gap-2 ${tab === "iban" ? "hidden" : ""}`}>
                  <span className="text-xs text-muted font-medium">Hitap</span>
                  <div className="seg">
                    {(["Hanım", "Bey"] as Honorific[]).map((h) => (
                      <button key={h} className={honorific === h ? "on" : ""} onClick={() => changeHonorific(h)}>
                        {h}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted font-medium">IBAN</span>
                  {ibanStatus === "loading" ? (
                    <span className="text-xs text-muted">Yükleniyor…</span>
                  ) : ibanStatus === "error" ? (
                    <span className="text-xs text-red-600">
                      IBAN&apos;lar okunamadı.{" "}
                      <button className="underline hover:text-red-700" onClick={loadIbans}>
                        Tekrar dene
                      </button>
                    </span>
                  ) : (
                    <>
                      <div className="seg">
                        <button className={!ibanNo ? "on" : ""} onClick={() => chooseIban("")}>
                          Yok
                        </button>
                        {ibans.map((b) => (
                          <button key={b.iban} className={ibanNo === b.iban ? "on" : ""} onClick={() => chooseIban(b.iban)} title={`${b.holder} · ${formatIban(b.iban)}`}>
                            {b.bank}
                          </button>
                        ))}
                      </div>
                      {ibans.length === 0 && (
                        <button className="text-xs text-indigo-600 hover:underline" onClick={() => setShowSettings(true)}>
                          IBAN ekle
                        </button>
                      )}
                    </>
                  )}
                </div>
                {(tab === "change" || tab === "new") && (
                  <div className="flex items-center gap-2">
                    {tab === "change" && (
                      <>
                        <span className="text-xs text-muted font-medium whitespace-nowrap">Şu anki</span>
                        <input className="input !h-9 !w-[110px]" inputMode="numeric" value={oldFee} onChange={(e) => setOldFee(e.target.value.replace(/[^0-9]/g, ""))} />
                      </>
                    )}
                    <span className="text-xs text-muted font-medium">{tab === "change" ? "Yeni" : "Ücret"}</span>
                    <input
                      className="input !h-9 !w-[110px]"
                      inputMode="numeric"
                      placeholder="TL"
                      value={newFee}
                      onChange={(e) => setNewFee(e.target.value.replace(/[^0-9]/g, ""))}
                    />
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 md:p-5 flex justify-center min-h-[320px]">
                {job && preview?.key === job.key ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={preview.url} alt="Görsel önizlemesi" className="w-full max-w-[600px] h-auto self-start rounded-lg" />
                ) : (
                  <div className="self-center text-sm text-muted text-center px-6">
                    {previewErr || (job ? "Hazırlanıyor…" : tab === "iban" ? (ibans.length ? "Kartta gösterilecek IBAN'ı seç." : "Önce IBAN ayarları'ndan bir IBAN ekle.") : tab === "change" ? "Önizleme için şu anki ve yeni ücreti gir." : "Önizleme için ücreti gir.")}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 mt-4">
                <button className="btn-primary min-w-[120px]" onClick={copy} disabled={!job || busy}>
                  Kopyala
                </button>
                <button className="btn" onClick={download} disabled={!job || busy}>
                  İndir
                </button>
                <button className="btn" onClick={copyIban} disabled={!selectedIbans.length} title={selectedIbans.length ? "IBAN'ı düz metin olarak kopyalar" : "Önce bir IBAN seç"}>
                  IBAN&apos;ı kopyala
                </button>
                <span className="flex-1" />
                <button className={`btn ${tab === "iban" ? "hidden" : ""}`} onClick={next} disabled={idx < 0 || idx >= entries.length - 1}>
                  Sonraki öğrenci →
                </button>
              </div>
              <p className="text-xs text-muted mt-3">
                {msg ||
                  (tab === "iban"
                    ? "Önce kartı kopyalayıp gönder, sonra \"IBAN'ı kopyala\" ile IBAN'ı ayrı mesaj olarak yapıştır; veli o mesaja uzun basıp kopyalayabilir."
                    : greeting
                    ? `Hitap: "${greeting}"`
                    : "Öğrenci kartında Veli Adı boş; görsel \"Merhaba\" ile başlar.") +
                    (tab === "report" ? " · Kopyalayınca ya da indirince \"Gönderildi\" olarak işaretlenir." : tab === "iban" ? "" : " · Bu ekran sadece görsel hazırlar, kayıtlı ücretleri değiştirmez.")}
              </p>
            </>
          )}
        </div>
      </div>

      {showSettings && (
        <IbanSettings
          initial={ibans}
          status={ibanStatus}
          loadError={ibanErr}
          onRetry={loadIbans}
          onClose={() => setShowSettings(false)}
          onSave={async (list) => {
            await saveIbans(sb, list);
            setIbans(list);
            setIbanStatus("ready");
            if (!list.some((b) => b.iban === ibanNo)) chooseIban("");
          }}
        />
      )}
    </div>
  );
}

function IbanSettings({
  initial,
  status,
  loadError,
  onRetry,
  onClose,
  onSave,
}: {
  initial: IbanSetting[];
  status: "loading" | "ready" | "error";
  loadError: string;
  onRetry: () => void;
  onClose: () => void;
  onSave: (l: IbanSetting[]) => Promise<void>;
}) {
  const empty = { bank: "", holder: "", iban: "" };
  const [list, setList] = useState<IbanSetting[]>(initial.length ? initial.map((b) => ({ ...b, iban: formatIban(b.iban) })) : [empty]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  // Liste pencere açıkken yüklenirse (ör. "Tekrar dene") alanları doldur
  useEffect(() => {
    if (status === "ready" && initial.length) setList(initial.map((b) => ({ ...b, iban: formatIban(b.iban) })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  function update(i: number, k: keyof IbanSetting, v: string) {
    setList((l) => l.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
    setErr("");
  }
  async function save() {
    const clean = list
      .map((x) => ({ bank: x.bank.trim(), holder: x.holder.trim(), iban: normalizeIban(x.iban) }))
      .filter((x) => x.bank || x.holder || x.iban);
    for (const [i, x] of clean.entries()) {
      if (!x.bank) return setErr(`${i + 1}. satırda banka adı boş.`);
      if (!x.holder) return setErr(`${i + 1}. satırda hesap sahibi boş.`);
      if (!isValidIban(x.iban)) return setErr(`${i + 1}. satırdaki IBAN geçersiz: TR ile başlamalı ve boşluklar hariç 26 karakter olmalı.`);
    }
    if (new Set(clean.map((x) => x.iban)).size !== clean.length) return setErr("Aynı IBAN birden fazla kez girilmiş.");
    setSaving(true);
    setErr("");
    try {
      await onSave(clean);
      onClose();
    } catch (e: any) {
      setErr("Kaydedilemedi: " + (e?.message || "bilinmeyen hata") + ". Girdiklerin duruyor, tekrar deneyebilirsin.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={() => !saving && onClose()}>
      <div className="modal !max-w-[560px]" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-semibold text-ink">IBAN ayarları</h3>
        <p className="text-xs text-muted mt-1 mb-4">Burada kaydettiğin IBAN&apos;lar mesaj ekranında seçilebilir. Telefonda ve bilgisayarda aynı görünür.</p>
        {status === "loading" ? (
          <div className="py-10 text-center text-sm text-muted">IBAN&apos;lar yükleniyor…</div>
        ) : status === "error" ? (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-700">
            Kayıtlı IBAN&apos;lar okunamadı ({loadError}). Bağlantını kontrol edip tekrar dene.
            <div className="mt-2">
              <button className="btn" onClick={onRetry}>
                Tekrar dene
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-3">
              {list.map((b, i) => (
                <div key={i} className="rounded-xl border border-slate-200 p-3 space-y-2">
                  <div className="flex gap-2">
                    <input className="input" placeholder="Banka (örn. Garanti BBVA)" value={b.bank} onChange={(e) => update(i, "bank", e.target.value)} />
                    <input className="input" placeholder="Hesap sahibi" value={b.holder} onChange={(e) => update(i, "holder", e.target.value)} />
                  </div>
                  <div className="flex gap-2">
                    <input
                      className={`input font-mono ${b.iban && !isValidIban(b.iban) ? "!border-red-300" : ""}`}
                      placeholder="TR00 0000 0000 0000 0000 0000 00"
                      value={b.iban}
                      onChange={(e) => update(i, "iban", e.target.value)}
                      onBlur={() => isValidIban(b.iban) && update(i, "iban", formatIban(b.iban))}
                    />
                    <button className="btn-danger shrink-0" onClick={() => setList((l) => (l.length > 1 ? l.filter((_, j) => j !== i) : [empty]))}>
                      Sil
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <button className="text-sm text-indigo-600 hover:underline mt-3" onClick={() => setList((l) => [...l, empty])}>
              + IBAN ekle
            </button>
          </>
        )}
        {err && <p className="text-xs text-red-600 mt-3">{err}</p>}
        <div className="flex gap-2 mt-5">
          <button className="btn-primary flex-1" onClick={save} disabled={saving || status !== "ready"}>
            {saving ? "Kaydediliyor…" : "Kaydet"}
          </button>
          <button className="btn flex-1" onClick={onClose} disabled={saving}>
            Vazgeç
          </button>
        </div>
      </div>
    </div>
  );
}
