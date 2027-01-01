import { money, TR_MONTHS } from "./utils";
import { TUTOR_NAME, TUTOR_TITLE, TUTOR_PHONE } from "./export";
import type { LessonRow } from "./data";

// Veliye WhatsApp'tan gönderilecek aylık ders raporu resmi (PNG). Eski
// "PDF + altına mesaj yaz" düzeninin yerine geçer: hitap mesajı, ders
// tablosu ve toplam ücret tek bir mektup gibi görselde yer alır.

const W = 820; // mantıksal genişlik (px); çıktı SCALE ile büyütülür
const SCALE = 2;
const OUTER = 30; // kartın dışındaki gri boşluk
const PAD = 34; // kartın iç kenar boşluğu
const FONT = "RobotoImg";

const TR_WEEKDAYS_SHORT = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];

let fontsReady: Promise<void> | null = null;
export function loadFonts(): Promise<void> {
  if (!fontsReady) {
    fontsReady = (async () => {
      const faces = [
        new FontFace(FONT, "url(/fonts/Roboto-Regular.ttf)", { weight: "400" }),
        new FontFace(FONT, "url(/fonts/Roboto-Bold.ttf)", { weight: "700" }),
      ];
      await Promise.all(faces.map((f) => f.load()));
      faces.forEach((f) => document.fonts.add(f));
    })().catch((e) => {
      fontsReady = null;
      throw e;
    });
  }
  return fontsReady;
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fit(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > maxWidth) t = t.slice(0, -1);
  return t + "…";
}

/** Metni verilen genişliğe sığacak satırlara böler (kelime kelime). */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = w;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Türkçe tamlayan eki: Nil'in, Kerem'in, Ali'nin, Umut'un, Gül'ün, Ece'nin. */
export function genitive(name: string): string {
  const lower = name.toLocaleLowerCase("tr-TR");
  const vowels = "aeıioöuü";
  let last = "";
  for (let i = lower.length - 1; i >= 0; i--) {
    if (vowels.includes(lower[i])) {
      last = lower[i];
      break;
    }
  }
  const v = last === "a" || last === "ı" ? "ı" : last === "e" || last === "i" ? "i" : last === "o" || last === "u" ? "u" : last === "ö" || last === "ü" ? "ü" : "i";
  const endsWithVowel = vowels.includes(lower[lower.length - 1] || "");
  return `${name}'${endsWithVowel ? "n" : ""}${v}n`;
}

function groupLabel(r: LessonRow) {
  // Resimde yer dar: "Grup dersi (Kerem-Demir)" gibi yalnızca ilk adlar
  const names = [r.name, ...(r.group_with ? r.group_with.split(", ") : [])]
    .filter(Boolean)
    .map((n) => n.trim().split(/\s+/)[0]);
  return names.length > 1 ? `Grup dersi (${names.join("-")})` : "Grup dersi";
}

export type IbanInfo = { bank: string; holder: string; iban: string };

/** IBAN'ı 4'lü gruplar halinde yazar. */
export function formatIban(iban: string) {
  return iban.replace(/\s+/g, "").toUpperCase().replace(/(.{4})/g, "$1 ").trim();
}

/** Velinin uzun basıp kopyalayabileceği düz metin. */
export function ibanText(ibans: IbanInfo[]) {
  return ibans.map((b) => `${b.bank} · ${b.holder}\n${formatIban(b.iban)}`).join("\n\n");
}


/** Kartın altına ödeme bilgileri bölümü (ince çizgiyle ayrılmış açık gri alan). */
export function drawIbanBlock(
  ctx: CanvasRenderingContext2D,
  ibans: IbanInfo[],
  cardX: number,
  y: number,
  cardW: number,
  cx: number,
  cw: number,
  row = 58
) {
  ctx.save();
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cardX, y + 0.5);
  ctx.lineTo(cardX + cardW, y + 0.5);
  ctx.stroke();
  ctx.textAlign = "left";
  ctx.fillStyle = "#64748b";
  ctx.font = `700 12px ${FONT}`;
  ctx.fillText("ÖDEME BİLGİLERİ", cx, y + 34);
  ibans.forEach((b, i) => {
    const ry = y + 50 + i * row;
    ctx.fillStyle = "#f8fafc";
    roundRect(ctx, cx, ry, cw, row - 10, 12);
    ctx.fill();
    ctx.strokeStyle = "#e2e8f0";
    ctx.stroke();
    ctx.fillStyle = "#0f172a";
    ctx.font = `700 15px ${FONT}`;
    ctx.fillText(b.bank, cx + 18, ry + 20);
    ctx.fillStyle = "#64748b";
    ctx.font = `400 13px ${FONT}`;
    ctx.fillText(b.holder, cx + 18, ry + 38);
    ctx.fillStyle = "#4338ca";
    ctx.font = `700 17px ${FONT}`;
    ctx.textAlign = "right";
    ctx.fillText(formatIban(b.iban), cx + cw - 18, ry + 30);
    ctx.textAlign = "left";
  });
  ctx.restore();
}


export type Honorific = "Hanım" | "Bey";

/** "Sema Demir" + Hanım → "Sema Hanım"; "İlker Yıldız" + Bey → "İlker Bey".
 *  Veli Adı zaten "… Hanım" / "… Bey" ile bitiyorsa olduğu gibi kullanılır. */
export function parentGreetingName(parentName: string, honorific: Honorific): string {
  const words = parentName.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  const last = words[words.length - 1].toLocaleLowerCase("tr-TR");
  if (last === "hanım" || last === "bey") return words.join(" ");
  return `${words[0]} ${honorific}`;
}

export type ParentImageInput = {
  rows: LessonRow[];
  monthText: string; // YYYY-MM
  studentName: string;
  parentName: string; // öğrenci kartındaki "Veli Adı" (örn. "Sema Demir")
  honorific: Honorific;
  /** Önceki aylardan kalan, hâlâ ödenmemiş dersler (ayrı bölümde gösterilir) */
  carry?: LessonRow[];
  /** Görselin altına eklenecek ödeme bilgileri (boşsa eklenmez). */
  ibans?: IbanInfo[];
};

/** Ay adının "-den/-dan" hâli: "Aralık'tan", "Nisan'dan", "Eylül'den". */
const MONTH_ABLATIVE = ["Ocak'tan", "Şubat'tan", "Mart'tan", "Nisan'dan", "Mayıs'tan", "Haziran'dan", "Temmuz'dan", "Ağustos'tan", "Eylül'den", "Ekim'den", "Kasım'dan", "Aralık'tan"];

export async function renderParentImage({ rows, monthText, studentName, parentName, honorific, carry = [], ibans = [] }: ParentImageInput): Promise<Blob> {
  await loadFonts();

  const [y, m] = monthText.split("-").map(Number);
  const monthName = TR_MONTHS[m - 1] || monthText;
  const sorted = [...rows].sort((a, b) => (a.lesson_date + a.lesson_time).localeCompare(b.lesson_date + b.lesson_time));
  // Ayın derslerinden bir kısmı önceden ödenmişse (ör. geçen ay ödenip bu aya
  // ertelenen ders) o dersler "Ödendi" olarak gösterilir ve toplama katılmaz.
  // Derslerin HEPSİ ödenmişse rapor olağan haliyle (tam tutarla) çizilir.
  const prepaidCount = sorted.filter((r) => r.paid).length;
  const mixed = prepaidCount > 0 && prepaidCount < sorted.length;
  const isPrepaid = (r: LessonRow) => mixed && r.paid;
  const due = sorted.filter((r) => !isPrepaid(r));
  const total = due.reduce((a, r) => a + (r.fee || 0), 0);
  const fees = Array.from(new Set(due.map((r) => r.fee || 0)));
  const subjects = Array.from(new Set(sorted.map((r) => r.subject).filter(Boolean)));
  const firstName = studentName.trim().split(/\s+/)[0] || studentName;
  const carrySorted = [...carry].sort((a, b) => (a.lesson_date + a.lesson_time).localeCompare(b.lesson_date + b.lesson_time));
  const carryTotal = carrySorted.reduce((a, r) => a + (r.fee || 0), 0);
  const carryMonths = Array.from(new Set(carrySorted.map((r) => Number(r.lesson_date.slice(5, 7)))));
  // "Aralık'tan kalan" (tek ay) ya da "Önceki aylardan kalan"
  const carryFrom = carryMonths.length === 1 ? MONTH_ABLATIVE[carryMonths[0] - 1] : "Önceki aylardan";
  const grandTotal = total + carryTotal;

  // --- Ölçüler ---
  const cardX = OUTER;
  const cardW = W - 2 * OUTER;
  const cx = cardX + PAD; // içerik sol kenarı
  const cw = cardW - 2 * PAD; // içerik genişliği
  const HEAD_H = 100;
  const ROW_H = 45;
  const TH_H = 40;

  // Selamlama metnini önceden ölçmek için geçici bir bağlam
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = `400 19px ${FONT}`;
  const who = parentGreetingName(parentName, honorific);
  const greet1 = who ? `${who} merhabalar, nasılsınız?` : "Merhabalar, nasılsınız?";
  const greet2 = carrySorted.length
    ? `${genitive(firstName)} ${monthName} ayı ders raporunu, ${carryMonths.length === 1 ? carryFrom : "önceki aylardan"} kalan ${carrySorted.length} ders ile birlikte aşağıda bilgilerinize sunuyorum.`
    : `${genitive(firstName)} ${monthName} ayı ders raporunu aşağıda bilgilerinize sunuyorum.`;
  const greetLines = [...wrap(probe, greet1, cw), ...wrap(probe, greet2, cw)];
  const LINE_H = 30;

  const pillY = OUTER + HEAD_H + 30;
  const greetY = pillY + 28 + 16;
  const metaY = greetY + greetLines.length * LINE_H + 16;
  const META_H = 62;
  const tableY = metaY + META_H + 18;
  const tableH = TH_H + sorted.length * ROW_H;
  const CARRY_TITLE_H = 44;
  const carryY = tableY + tableH + 18;
  const carryH = carrySorted.length ? CARRY_TITLE_H + carrySorted.length * ROW_H : 0;
  const totalY = tableY + tableH + (carrySorted.length ? 18 + carryH : 0) + 22;
  const TOTAL_H = carrySorted.length ? 112 : 78;
  const signY = totalY + TOTAL_H + 40;
  const IBAN_ROW = 58;
  const ibanY = signY + 52;
  const ibanH = ibans.length ? 52 + ibans.length * IBAN_ROW + 14 : 0;
  const cardH = (ibans.length ? ibanY + ibanH : signY + 62) - OUTER;
  const H = cardH + 2 * OUTER;

  const canvas = document.createElement("canvas");
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = "alphabetic";

  // Arka plan ve kart
  ctx.fillStyle = "#eef1f6";
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.shadowColor = "rgba(15,23,42,0.10)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = "#ffffff";
  roundRect(ctx, cardX, OUTER, cardW, cardH, 22);
  ctx.fill();
  ctx.restore();

  // Üst şerit (yalnızca üst köşeler yuvarlak)
  ctx.save();
  roundRect(ctx, cardX, OUTER, cardW, cardH, 22);
  ctx.clip();
  const grad = ctx.createLinearGradient(cardX, 0, cardX + cardW, 0);
  grad.addColorStop(0, "#4f46e5");
  grad.addColorStop(1, "#7c3aed");
  ctx.fillStyle = grad;
  ctx.fillRect(cardX, OUTER, cardW, HEAD_H);
  ctx.restore();

  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 24px ${FONT}`;
  ctx.fillText(TUTOR_NAME, cx, OUTER + 46);
  ctx.globalAlpha = 0.85;
  ctx.font = `400 14px ${FONT}`;
  ctx.fillText(TUTOR_TITLE, cx, OUTER + 70);
  ctx.globalAlpha = 1;

  ctx.font = `700 14px ${FONT}`;
  const phoneW = ctx.measureText(TUTOR_PHONE).width + 28;
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  roundRect(ctx, cx + cw - phoneW, OUTER + HEAD_H / 2 - 17, phoneW, 34, 17);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.fillText(TUTOR_PHONE, cx + cw - phoneW + 14, OUTER + HEAD_H / 2 + 5);

  // Ay etiketi
  const pillText = `${monthName.toLocaleUpperCase("tr-TR")} ${y} · DERS RAPORU`;
  ctx.font = `700 13px ${FONT}`;
  const pillW = ctx.measureText(pillText).width + 24;
  ctx.fillStyle = "#eef2ff";
  roundRect(ctx, cx, pillY, pillW, 28, 14);
  ctx.fill();
  ctx.fillStyle = "#4f46e5";
  ctx.fillText(pillText, cx + 12, pillY + 19);

  // Selamlama
  ctx.fillStyle = "#0f172a";
  ctx.font = `400 19px ${FONT}`;
  greetLines.forEach((l, i) => ctx.fillText(l, cx, greetY + 20 + i * LINE_H));

  // Özet kutuları
  const metas: [string, string][] = [
    ["ÖĞRENCİ", studentName],
    ["DERS", subjects.join(", ") || "-"],
    ["DERS SAYISI", `${sorted.length} ders`],
  ];
  const gap = 12;
  const boxW = (cw - gap * 2) / 3;
  metas.forEach(([label, value], i) => {
    const bx = cx + i * (boxW + gap);
    ctx.fillStyle = "#f8fafc";
    roundRect(ctx, bx, metaY, boxW, META_H, 14);
    ctx.fill();
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "#64748b";
    ctx.font = `700 12px ${FONT}`;
    ctx.fillText(label, bx + 16, metaY + 24);
    ctx.fillStyle = "#0f172a";
    ctx.font = `700 17px ${FONT}`;
    ctx.fillText(fit(ctx, value, boxW - 32), bx + 16, metaY + 48);
  });

  // Tablo
  const colNo = cx + 12;
  const colDate = cx + 46;
  const colTime = cx + 250;
  const colTopic = cx + 340;
  const colFeeRight = cx + cw - 12;
  ctx.fillStyle = "#64748b";
  ctx.font = `700 12px ${FONT}`;
  ctx.fillText("TARİH", colDate, tableY + 25);
  ctx.fillText("SAAT", colTime, tableY + 25);
  ctx.fillText("KONU", colTopic, tableY + 25);
  ctx.textAlign = "right";
  ctx.fillText("TUTAR", colFeeRight, tableY + 25);
  ctx.textAlign = "left";
  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(cx, tableY + TH_H - 2, cw, 2);

  const drawRow = (r: LessonRow, i: number, ry: number) => {
    const base = ry + 28;
    const [, mo, da] = r.lesson_date.split("-").map(Number);
    const wd = TR_WEEKDAYS_SHORT[new Date(`${r.lesson_date}T12:00:00`).getDay()];

    ctx.fillStyle = "#94a3b8";
    ctx.font = `400 15px ${FONT}`;
    ctx.fillText(String(i + 1), colNo, base);

    ctx.fillStyle = "#1e293b";
    ctx.font = `700 15px ${FONT}`;
    const dateText = `${da} ${TR_MONTHS[mo - 1]}`;
    ctx.fillText(dateText, colDate, base);
    const dw = ctx.measureText(dateText).width;
    ctx.fillStyle = "#94a3b8";
    ctx.font = `400 15px ${FONT}`;
    ctx.fillText(wd, colDate + dw + 6, base);

    ctx.fillStyle = "#1e293b";
    ctx.fillText(r.lesson_time, colTime, base);

    const topic = r.group_id ? (r.topic ? `${groupLabel(r)} · ${r.topic}` : groupLabel(r)) : r.topic || "";
    if (topic) {
      ctx.font = `700 13px ${FONT}`;
      const maxTag = colFeeRight - 110 - colTopic;
      const t = fit(ctx, topic, maxTag - 18);
      const tw = ctx.measureText(t).width + 18;
      ctx.fillStyle = "#f1f5f9";
      roundRect(ctx, colTopic, ry + 11, tw, 24, 8);
      ctx.fill();
      ctx.fillStyle = "#334155";
      ctx.fillText(t, colTopic + 9, base - 1);
    }

    if (isPrepaid(r)) {
      ctx.font = `700 13px ${FONT}`;
      const pw = ctx.measureText("Ödendi").width + 20;
      ctx.fillStyle = "#dcfce7";
      roundRect(ctx, colFeeRight - pw, ry + 11, pw, 24, 12);
      ctx.fill();
      ctx.fillStyle = "#15803d";
      ctx.fillText("Ödendi", colFeeRight - pw + 10, base - 1);
    } else {
      ctx.textAlign = "right";
      ctx.fillStyle = "#1e293b";
      ctx.font = `400 15px ${FONT}`;
      ctx.fillText(money(r.fee || 0), colFeeRight, base);
      ctx.textAlign = "left";
    }

    ctx.fillStyle = "#f1f5f9";
    ctx.fillRect(cx, ry + ROW_H - 1, cw, 1);
  };
  sorted.forEach((r, i) => drawRow(r, i, tableY + TH_H + i * ROW_H));

  // Önceki aylardan kalan (ödenmemiş) dersler
  if (carrySorted.length) {
    ctx.fillStyle = "#fff7ed";
    roundRect(ctx, cx, carryY, cw, CARRY_TITLE_H - 8, 10);
    ctx.fill();
    ctx.fillStyle = "#c2410c";
    ctx.font = `700 13px ${FONT}`;
    ctx.fillText(`${carryFrom.toLocaleUpperCase("tr-TR")} KALAN (ÖDENMEMİŞ)`, cx + 12, carryY + 23);
    ctx.textAlign = "right";
    ctx.fillText(money(carryTotal), colFeeRight, carryY + 23);
    ctx.textAlign = "left";
    carrySorted.forEach((r, i) => drawRow(r, i, carryY + CARRY_TITLE_H + i * ROW_H));
  }

  // Toplam kutusu
  const tg = ctx.createLinearGradient(cx, 0, cx + cw, 0);
  tg.addColorStop(0, "#ecfdf5");
  tg.addColorStop(1, "#f0fdf4");
  ctx.fillStyle = tg;
  roundRect(ctx, cx, totalY, cw, TOTAL_H, 16);
  ctx.fill();
  ctx.strokeStyle = "#bbf7d0";
  ctx.stroke();
  const breakdown =
    (fees.length === 1 ? `${due.length} ders × ${money(fees[0])}` : `${due.length} ders`) +
    (mixed ? ` · ${prepaidCount} ders daha önce ödendi` : "");
  ctx.fillStyle = "#166534";
  ctx.font = `400 15px ${FONT}`;
  if (carrySorted.length) {
    ctx.fillText("Toplam ücret", cx + 22, totalY + 34);
    ctx.fillStyle = "#15803d";
    ctx.font = `700 13px ${FONT}`;
    ctx.fillText(`${monthName}: ${breakdown} = ${money(total)}`, cx + 22, totalY + 60);
    ctx.fillText(`${carryFrom} kalan: ${carrySorted.length} ders = ${money(carryTotal)}`, cx + 22, totalY + 84);
  } else {
    ctx.fillText(`${monthName} ayı toplam ücret`, cx + 22, totalY + 34);
    ctx.fillStyle = "#15803d";
    ctx.font = `700 13px ${FONT}`;
    ctx.fillText(breakdown, cx + 22, totalY + 56);
  }
  ctx.textAlign = "right";
  ctx.font = `700 32px ${FONT}`;
  ctx.fillText(money(grandTotal), cx + cw - 22, totalY + TOTAL_H / 2 + 11);
  ctx.textAlign = "left";

  // Kapanış
  ctx.fillStyle = "#334155";
  ctx.font = `400 16px ${FONT}`;
  ctx.fillText("İyi günler dilerim.", cx, signY);
  ctx.fillStyle = "#0f172a";
  ctx.font = `700 16px ${FONT}`;
  ctx.fillText(TUTOR_NAME, cx, signY + 26);

  if (ibans.length) drawIbanBlock(ctx, ibans, cardX, ibanY, cardW, cx, cw, IBAN_ROW);

  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Resim oluşturulamadı"))), "image/png")
  );
}

export function parentImageFilename(studentName: string, monthText: string) {
  const safe = (v: string) => v.replace(/[^a-zA-Z0-9ğüşöçİĞÜŞÖÇı _-]/g, "_").replace(/ /g, "_");
  return `${safe(studentName)}_${monthText}_Ders_Raporu.png`;
}

export async function downloadParentImage(input: ParentImageInput) {
  const blob = await renderParentImage(input);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = parentImageFilename(input.studentName, input.monthText);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Resmi panoya kopyalar; WhatsApp Web / Masaüstü'nde Ctrl+V (Cmd+V) ile
 *  sohbete yapıştırılır. ClipboardItem'a Promise verilir ki Safari tıklama
 *  anındaki izni resim hazırlanırken kaybetmesin. */
export async function copyParentImage(input: ParentImageInput, ready?: Blob) {
  if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
    throw new Error("Bu tarayıcı resim kopyalamayı desteklemiyor, İndir'i kullan");
  }
  // Önizlemede çizilmiş resim varsa yeniden çizmeden onu kopyala
  await navigator.clipboard.write([new ClipboardItem({ "image/png": ready ? Promise.resolve(ready) : renderParentImage(input) })]);
}
