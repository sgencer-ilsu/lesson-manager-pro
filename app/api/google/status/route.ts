import { NextResponse } from "next/server";
import { google } from "googleapis";
import { createClient } from "@/lib/supabase/server";
import { getOAuth2Client } from "@/lib/google";

export async function GET(request: Request) {
  const origin = new URL(request.url).origin;
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return NextResponse.json({ connected: false });

  const { data: tokenRow } = await supabase
    .from("google_tokens")
    .select("refresh_token")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!tokenRow) return NextResponse.json({ connected: false });

  // Token var mı diye değil, gerçekten çalışıyor mu diye test et.
  // Sadece bu uygulamanın kendi oluşturduğu (gizli etiketli) etkinlikler
  // sorgulanır; kullanıcının takvimindeki diğer etkinlikler okunmaz.
  try {
    const oauth2Client = getOAuth2Client(origin);
    oauth2Client.setCredentials({ refresh_token: tokenRow.refresh_token });
    const cal = google.calendar({ version: "v3", auth: oauth2Client });
    await cal.events.list({
      calendarId: "primary",
      privateExtendedProperty: ["appSource=ders-takip"],
      maxResults: 1,
    });
    return NextResponse.json({ connected: true });
  } catch (err: any) {
    // Google'ın neden reddettiğini teşhis için döndür. Yalnızca hata kodu ve
    // açıklaması döner; token veya kişisel veri içermez.
    // Örn. yenileme reddi: { error: "invalid_grant", error_description: "Token has been expired or revoked." }
    //      API hatası:     { error: { code: 403, message: "...", errors: [{ reason: "..." }] } }
    const data = err?.response?.data;
    let reason: string = "unknown";
    let detail: string | undefined;
    if (typeof data?.error === "string") {
      reason = data.error;
      detail = data.error_description;
    } else if (data?.error && typeof data.error === "object") {
      reason = data.error.errors?.[0]?.reason || data.error.status || String(data.error.code || "api_error");
      detail = data.error.message;
    } else if (err?.code) {
      reason = String(err.code);
      detail = err?.message;
    }
    console.error("[google/status] Google bağlantı kontrolü başarısız:", reason, detail);
    return NextResponse.json({
      connected: false,
      tokenExpired: true,
      reason,
      detail: detail ? String(detail).slice(0, 300) : undefined,
      httpStatus: err?.response?.status,
    });
  }
}
