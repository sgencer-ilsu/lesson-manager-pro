import { money, TR_MONTHS } from "./utils";
import { TUTOR_NAME, TUTOR_TITLE, TUTOR_PHONE } from "./export";
import { loadFonts, roundRect, parentGreetingName, drawIbanBlock, type Honorific, type IbanInfo } from "./parentImage";
export { formatIban, ibanText, type IbanInfo } from "./parentImage";

// Veliye WhatsApp'tan gönderilecek ücret güncelleme bilgilendirme resmi.
// YALNIZCA görseldir: öğrencinin kayıtlı ücretini veya ders kayıtlarını
// değiştirmez.

const W = 820;
const SCALE = 2;
const OUTER = 30;
const PAD = 34;
const FONT = "RobotoImg";
const NBSP = "\u00A0";

export type FeeNoticeInput = {
  parentName: string; // öğrenci kartındaki "Veli Adı"
  honorific: Honorific;
  monthText: string; // YYYY-MM: yeni ücretin geçerli olduğu ilk ay
  oldFee: number;
  newFee: number;
  /** "change": ücret değişikliği (eski → yeni). "new": yeni öğrenciye ücret bildirimi. */
  kind?: "change" | "new";
  studentName?: string;
  /** Görselin altına eklenecek ödeme bilgileri (boşsa eklenmez). */
  ibans?: IbanInfo[];
};

/** Yılın "-den/-dan" eki: 2027'den, 2026'dan, 2030'dan, 2033'ten. */
function yearAblative(year: number): string {
  const ones = year % 10;
  const tens = Math.floor(year / 10) % 10;
  // Son okunan kelimeye göre: bir iki üç dört beş altı yedi sekiz dokuz / on yirmi otuz kırk elli altmış yetmiş seksen doksan
  const onesSfx = ["", "den", "den", "ten", "ten", "ten", "dan", "den", "den", "dan"];
  const tensSfx = ["", "dan", "den", "dan", "tan", "den", "tan", "ten", "den", "dan"];
  let sfx = ones ? onesSfx[ones] : tens ? tensSfx[tens] : "den"; // 2000 → "bin" → 2000'den
  if (!ones && !tens && Math.floor(year / 100) % 10) sfx = "den"; // yüz → 2100'den
  return `${year}'${sfx}`;
}

/** TL tutarı, satır sonunda bölünmesin diye sayı ile "TL" arasında bölünmez boşlukla. */
const tl = (n: number) => money(n).replace(/ TL$/, `${NBSP}TL`);

/** Kelimeleri yalnız normal boşluktan böler (bölünmez boşluklar korunur). */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function firstName(full?: string) {
  return (full || "").trim().split(/\s+/)[0] || "";
}

export function feeNoticeTexts({ parentName, honorific, monthText, newFee, kind = "change", studentName }: FeeNoticeInput) {
  const [y, m] = monthText.split("-").map(Number);
  const monthName = TR_MONTHS[m - 1] || monthText;
  const who = parentGreetingName(parentName, honorific);
  return {
    monthName,
    year: y,
    greeting: who ? `${who} merhaba,` : "Merhaba,",
    body:
      kind === "new"
        ? `${firstName(studentName) ? firstName(studentName) + " ile başlayacağımız derslerde" : "Derslerimizde"} 90 dakikalık özel ders ücretim ${tl(newFee)}'dir. Ödemeler her ayın sonunda, o ay yapılan dersler üzerinden alınır.`
        : `${monthName} ${y} itibarıyla 90 dakikalık özel ders ücretim ${tl(newFee)} olacaktır.`,
    closing: kind === "new" ? "Birlikte güzel bir çalışma dönemi dilerim." : m === 1 ? "Bilgilerinize sunar, iyi seneler dilerim." : "Bilgilerinize sunar, iyi günler dilerim.",
    fromLabel: `${monthName} ${yearAblative(y)} İTİBAREN`.toLocaleUpperCase("tr-TR"),
    pill: (kind === "new" ? `DERS ÜCRETİ · ${monthName} ${y}` : `ÜCRET BİLGİLENDİRMESİ · ${monthName} ${y}`).toLocaleUpperCase("tr-TR"),
  };
}

export async function renderFeeNoticeImage(input: FeeNoticeInput): Promise<Blob> {
  await loadFonts();
  const t = feeNoticeTexts(input);

  const cardX = OUTER;
  const cardW = W - 2 * OUTER;
  const cx = cardX + PAD;
  const cw = cardW - 2 * PAD;
  const HEAD_H = 100;
  const LINE_H = 31;

  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = `400 19px ${FONT}`;
  const bodyLines = wrap(probe, t.body, cw);
  const closingLines = wrap(probe, t.closing, cw);

  const pillY = OUTER + HEAD_H + 30;
  const greetY = pillY + 28 + 22;
  const bodyY = greetY + LINE_H + 10;
  const boxY = bodyY + bodyLines.length * LINE_H + 22;
  const BOX_H = 104;
  const isNew = input.kind === "new";
  const noteY = boxY + BOX_H + 30;
  const closingY = isNew ? noteY + 40 : boxY + BOX_H + 44;
  const ibans = input.ibans || [];
  const IBAN_ROW = 58;
  const ibanY = closingY + closingLines.length * LINE_H + 10;
  const ibanH = ibans.length ? 52 + ibans.length * IBAN_ROW + 14 : 0;
  const cardH = (ibans.length ? ibanY + ibanH : closingY + closingLines.length * LINE_H + 24) - OUTER;
  const H = cardH + 2 * OUTER;

  const canvas = document.createElement("canvas");
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = "alphabetic";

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

  // Üst şerit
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

  // Etiket
  ctx.font = `700 13px ${FONT}`;
  const pillW = ctx.measureText(t.pill).width + 24;
  ctx.fillStyle = "#eef2ff";
  roundRect(ctx, cx, pillY, pillW, 28, 14);
  ctx.fill();
  ctx.fillStyle = "#4f46e5";
  ctx.fillText(t.pill, cx + 12, pillY + 19);

  // Metin
  ctx.fillStyle = "#0f172a";
  ctx.font = `400 19px ${FONT}`;
  ctx.fillText(t.greeting, cx, greetY + 20);
  bodyLines.forEach((l, i) => ctx.fillText(l, cx, bodyY + 20 + i * LINE_H));

  // Fiyat kutusu
  ctx.fillStyle = "#f8fafc";
  roundRect(ctx, cx, boxY, cw, BOX_H, 18);
  ctx.fill();
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  ctx.stroke();
  if (input.kind === "new") {
    ctx.fillStyle = "#64748b";
    ctx.font = `700 12px ${FONT}`;
    ctx.fillText("DERS ÜCRETİ", cx + 26, boxY + 38);
    ctx.fillStyle = "#475569";
    ctx.font = `400 15px ${FONT}`;
    ctx.fillText(`${t.monthName} ${yearAblative(t.year)} itibaren`, cx + 26, boxY + 72);
    const g = ctx.createLinearGradient(cx + cw - 220, 0, cx + cw - 26, 0);
    g.addColorStop(0, "#4f46e5");
    g.addColorStop(1, "#7c3aed");
    ctx.fillStyle = g;
    ctx.font = `700 34px ${FONT}`;
    ctx.textAlign = "right";
    ctx.fillText(money(input.newFee), cx + cw - 26, boxY + 74);
  } else {
  ctx.fillStyle = "#64748b";
  ctx.font = `700 12px ${FONT}`;
  ctx.fillText("ŞU ANKİ ÜCRET", cx + 26, boxY + 38);
  ctx.textAlign = "right";
  ctx.fillText(t.fromLabel, cx + cw - 26, boxY + 38);
  ctx.textAlign = "left";
  ctx.fillStyle = "#94a3b8";
  ctx.font = `700 26px ${FONT}`;
  ctx.fillText(money(input.oldFee), cx + 26, boxY + 78);
  // ok
  ctx.fillStyle = "#ede9fe";
  ctx.beginPath();
  ctx.arc(cx + cw / 2, boxY + BOX_H / 2, 19, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#6d28d9";
  ctx.font = `700 20px ${FONT}`;
  ctx.textAlign = "center";
  ctx.fillText("→", cx + cw / 2, boxY + BOX_H / 2 + 7);
  // yeni ücret: üst banttaki mor/lacivert
  const ng = ctx.createLinearGradient(cx + cw - 220, 0, cx + cw - 26, 0);
  ng.addColorStop(0, "#4f46e5");
  ng.addColorStop(1, "#7c3aed");
  ctx.fillStyle = ng;
  ctx.font = `700 34px ${FONT}`;
  ctx.textAlign = "right";
  ctx.fillText(money(input.newFee), cx + cw - 26, boxY + 80);
  }

  if (isNew) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#475569";
    ctx.font = `400 14px ${FONT}`;
    ctx.fillText("90 dakikalık ders başına", cx + cw / 2, noteY);
  }
  ctx.textAlign = "left";

  // Kapanış
  ctx.fillStyle = "#0f172a";
  ctx.font = `400 19px ${FONT}`;
  closingLines.forEach((l, i) => ctx.fillText(l, cx, closingY + i * LINE_H));

  if (ibans.length) drawIbanBlock(ctx, ibans, cardX, ibanY, cardW, cx, cw, IBAN_ROW);

  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Resim oluşturulamadı"))), "image/png")
  );
}

export async function copyFeeNoticeImage(blob: Blob | Promise<Blob>) {
  if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
    throw new Error("Bu tarayıcı resim kopyalamayı desteklemiyor, İndir'i kullan");
  }
  await navigator.clipboard.write([new ClipboardItem({ "image/png": Promise.resolve(blob) })]);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
