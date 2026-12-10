import { NextResponse } from "next/server";
import { google } from "googleapis";
import { createClient } from "@/lib/supabase/server";
import { getOAuth2Client } from "@/lib/google";

const DURATION_MIN = 90;
const APP_TAG = "ders-takip";

function timeToMinutes(t: string) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}
function minutesToTime(mins: number) {
  const h = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export async function POST(request: Request) {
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

  const oauth2Client = getOAuth2Client(origin);
  oauth2Client.setCredentials({ refresh_token: tokenRow.refresh_token });
  const calendar = google.calendar({ version: "v3", auth: oauth2Client });

  const today = new Date();
  const start = new Date(today);
  start.setDate(start.getDate() - 14);
  const end = new Date(today);
  end.setDate(end.getDate() + 120);
  const startISO = start.toISOString().slice(0, 10);
  const endISO = end.toISOString().slice(0, 10);

  const { data: plannedRows, error } = await supabase
    .from("planned")
    .select("id, lesson_date, lesson_time, note, google_event_id, group_id, students(name, subject)")
    .gte("lesson_date", startISO)
    .lte("lesson_date", endISO)
    // "skipped" (status) satırlar görünmez bir "iz" kaydıdır (bir dersin
    // boşalan eski tarihinde, tekrar otomatik oluşturulmasını engellemek
    // için bırakılır) — gerçek bir ders değildir, Google Takvim'e asla
    // senkronize edilmemeli. Bu filtre olmadan, taşınan bir ders Google'da
    // hem eski hem yeni tarihte görünüyordu.
    .neq("status", "skipped");

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const currentIds = new Set((plannedRows || []).map((r: any) => String(r.id)));

  // Google'da bizim etiketimizle oluşturulmuş ama DB'de artık karşılığı olmayan
  // (silinmiş) etkinlikleri bulup temizle.
  try {
    let pageToken: string | undefined = undefined;
    const staleEventIds: string[] = [];
    do {
      const list: any = await calendar.events.list({
        calendarId: "primary",
        privateExtendedProperty: [`appSource=${APP_TAG}`],
        timeMin: start.toISOString(),
        timeMax: end.toISOString(),
        maxResults: 250,
        pageToken,
        singleEvents: true,
      });
      for (const item of list.data.items || []) {
        const plannedId = item.extendedProperties?.private?.plannedId;
        if (plannedId && !currentIds.has(plannedId) && item.id) {
          staleEventIds.push(item.id);
        }
      }
      pageToken = list.data.nextPageToken || undefined;
    } while (pageToken);

    for (const eventId of staleEventIds) {
      try {
        await calendar.events.delete({ calendarId: "primary", eventId });
      } catch {}
    }
  } catch {
    // Liste alma başarısız olsa bile aşağıdaki oluşturma/güncelleme adımına devam ederiz.
  }

  // Grup dersi: aynı group_id + tarih + saatteki öğrenci kayıtları Google'da
  // TEK etkinlik olur ("Kerem-Demir — Grup"). Etkinliği en küçük id'li kayıt
  // taşır; diğer kayıtlar için etkinlik oluşturulmaz.
  const groupMembers = new Map<string, any[]>();
  for (const row of (plannedRows || []) as any[]) {
    if (!row.group_id) continue;
    const key = `${row.group_id}|${row.lesson_date}|${row.lesson_time}`;
    if (!groupMembers.has(key)) groupMembers.set(key, []);
    groupMembers.get(key)!.push(row);
  }
  for (const list of Array.from(groupMembers.values())) list.sort((a, b) => a.id - b.id);

  let synced = 0;
  for (const row of plannedRows || []) {
    const student: any = (row as any).students;
    let studentName = student?.name || "Öğrenci";
    let subject = student?.subject || "";

    const members = (row as any).group_id
      ? groupMembers.get(`${(row as any).group_id}|${row.lesson_date}|${row.lesson_time}`) || []
      : [];
    if (members.length > 1) {
      if (members[0].id !== row.id) {
        // Grubun etkinliği başka bir kayıtta; bu kayda ait eski bir etkinlik
        // kalmışsa sil ki Google'da aynı ders iki kez görünmesin.
        if (row.google_event_id && row.google_event_id !== "syncing") {
          try {
            await calendar.events.delete({ calendarId: "primary", eventId: row.google_event_id });
          } catch {}
          await supabase.from("planned").update({ google_event_id: null }).eq("id", row.id);
        }
        continue;
      }
      studentName = members.map((m: any) => m.students?.name || "Öğrenci").join("-");
      const subjects = Array.from(new Set(members.map((m: any) => m.students?.subject).filter(Boolean)));
      subject = subjects.length ? `Grup · ${subjects.join(" / ")}` : "Grup";
    }
    const endMinutesTotal = timeToMinutes(row.lesson_time) + DURATION_MIN;
    const endTime = minutesToTime(endMinutesTotal % (24 * 60));

    // Ders gece yarısını geçiyorsa bitiş tarihi ertesi gün olmalı
    let endDate = row.lesson_date;
    if (endMinutesTotal >= 24 * 60) {
      const d = new Date(`${row.lesson_date}T00:00:00`);
      d.setDate(d.getDate() + 1);
      endDate = d.toISOString().slice(0, 10);
    }

    const eventBody = {
      summary: subject ? `${studentName} — ${subject}` : studentName,
      description: row.note || "",
      start: { dateTime: `${row.lesson_date}T${row.lesson_time}:00`, timeZone: "Europe/Istanbul" },
      end: { dateTime: `${endDate}T${endTime}:00`, timeZone: "Europe/Istanbul" },
      extendedProperties: { private: { appSource: APP_TAG, plannedId: String(row.id) } },
    };

    if (row.google_event_id && row.google_event_id !== "syncing") {
      // Zaten event_id var → güncelle
      try {
        await calendar.events.patch({ calendarId: "primary", eventId: row.google_event_id, requestBody: eventBody });
        synced++;
      } catch {
        // 404 ise event silinmiş, devam et
      }
    } else if (!row.google_event_id) {
      // Optimistic lock: sadece hâlâ google_event_id'si olmayan satırı güncelle
      const { data: claimed } = await supabase
        .from("planned")
        .update({ google_event_id: "syncing" })
        .eq("id", row.id)
        .is("google_event_id", null)
        .select("id");
      if (!claimed || claimed.length === 0) continue; // Başka istek aldı, atla

      try {
        const created = await calendar.events.insert({ calendarId: "primary", requestBody: eventBody });
        if (created.data.id) {
          await supabase.from("planned").update({ google_event_id: created.data.id }).eq("id", row.id);
          synced++;
        }
      } catch {
        // Hata olursa kilidi geri al
        await supabase.from("planned").update({ google_event_id: null }).eq("id", row.id);
      }
    }
  }

  return NextResponse.json({ connected: true, synced });
}

