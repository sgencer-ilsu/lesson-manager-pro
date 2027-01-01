import { TUTOR_NAME, TUTOR_TITLE, TUTOR_PHONE } from "./export";
import { loadFonts, roundRect, formatIban, type IbanInfo } from "./parentImage";

// Veliye WhatsApp'tan gönderilecek IBAN kartı (PNG). Resimdeki yazı
// kopyalanamadığı için velinin kopyalayacağı IBAN ayrıca düz metin olarak
// gönderilir; kart bunu hatırlatır.

const W = 820;
const SCALE = 2;
const OUTER = 30;
const PAD = 34;
const FONT = "RobotoImg";

export async function renderIbanCardImage(ibans: IbanInfo[]): Promise<Blob> {
  await loadFonts();
  const cardX = OUTER;
  const cardW = W - 2 * OUTER;
  const cx = cardX + PAD;
  const cw = cardW - 2 * PAD;
  const HEAD_H = 100;
  const BOX_H = 150;
  const GAP = 16;

  const pillY = OUTER + HEAD_H + 30;
  const introY = pillY + 28 + 40;
  const boxY = introY + 26;
  const boxesH = ibans.length * BOX_H + (ibans.length - 1) * GAP;
  const hintY = boxY + boxesH + 24;
  const HINT_H = 52;
  const cardH = hintY + HINT_H + 30 - OUTER;
  const H = cardH + 2 * OUTER;

  const canvas = document.createElement("canvas");
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = "alphabetic";

  // Zemin ve kart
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
  const pill = "ÖDEME BİLGİLERİ";
  ctx.font = `700 13px ${FONT}`;
  const pillW = ctx.measureText(pill).width + 24;
  ctx.fillStyle = "#eef2ff";
  roundRect(ctx, cx, pillY, pillW, 28, 14);
  ctx.fill();
  ctx.fillStyle = "#4f46e5";
  ctx.fillText(pill, cx + 12, pillY + 19);

  ctx.fillStyle = "#0f172a";
  ctx.font = `400 19px ${FONT}`;
  ctx.fillText("Ders ücreti ödemeleri için banka bilgilerim:", cx, introY);

  // IBAN kutuları
  ibans.forEach((b, i) => {
    const y = boxY + i * (BOX_H + GAP);
    ctx.fillStyle = "#f8fafc";
    roundRect(ctx, cx, y, cw, BOX_H, 18);
    ctx.fill();
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.stroke();
    // sol vurgu çizgisi
    ctx.save();
    roundRect(ctx, cx, y, cw, BOX_H, 18);
    ctx.clip();
    ctx.fillStyle = grad;
    ctx.fillRect(cx, y, 5, BOX_H);
    ctx.restore();

    const ix = cx + 30;
    ctx.fillStyle = "#64748b";
    ctx.font = `700 12px ${FONT}`;
    ctx.fillText("BANKA", ix, y + 34);
    ctx.fillText("HESAP SAHİBİ", ix + cw / 2, y + 34);
    ctx.fillStyle = "#0f172a";
    ctx.font = `700 19px ${FONT}`;
    ctx.fillText(b.bank, ix, y + 60);
    ctx.fillText(b.holder, ix + cw / 2, y + 60);

    ctx.fillStyle = "#64748b";
    ctx.font = `700 12px ${FONT}`;
    ctx.fillText("IBAN", ix, y + 96);
    ctx.fillStyle = "#4338ca";
    ctx.font = `700 26px ${FONT}`;
    // gruplar arasında biraz daha boşluk: okurken karıştırılmasın
    let gx = ix;
    for (const g of formatIban(b.iban).split(" ")) {
      ctx.fillText(g, gx, y + 128);
      gx += ctx.measureText(g).width + 14;
    }
  });

  // Kopyalama ipucu
  ctx.fillStyle = "#fffbeb";
  roundRect(ctx, cx, hintY, cw, HINT_H, 14);
  ctx.fill();
  ctx.strokeStyle = "#fde68a";
  ctx.stroke();
  ctx.fillStyle = "#92400e";
  ctx.font = `400 15px ${FONT}`;
  ctx.fillText("IBAN'ı kopyalamak için bir sonraki mesaja uzun basıp “Kopyala”yı seçebilirsiniz.", cx + 18, hintY + 32);

  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Resim oluşturulamadı"))), "image/png")
  );
}
