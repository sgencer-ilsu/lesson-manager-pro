import type { SupabaseClient } from "@supabase/supabase-js";
import type { Student, Planned, Lesson, CalendarEvent } from "./types";
import { addDays, addMinutesToTime, DURATION_MIN, monthKey, monthRange, timeToMinutes, toISODate } from "./utils";

// ============ STUDENTS ============

export async function getStudents(sb: SupabaseClient): Promise<Student[]> {
  const { data, error } = await sb.from("students").select("*").order("active", { ascending: false }).order("name");
  if (error) throw error;
  return data as Student[];
}

export async function getActiveStudents(sb: SupabaseClient): Promise<Student[]> {
  const { data, error } = await sb.from("students").select("*").eq("active", true).order("name");
  if (error) throw error;
  return data as Student[];
}

export async function addStudent(
  sb: SupabaseClient,
  fields: Omit<Partial<Student>, "id" | "user_id" | "created_at">
) {
  const { count } = await sb.from("students").select("*", { count: "exact", head: true });
  const COLORS = ["#7c3aed", "#2563eb", "#059669", "#ea580c", "#dc2626", "#0891b2", "#a21caf", "#ca8a04"];
  const color = COLORS[(count || 0) % COLORS.length];
  const { error } = await sb.from("students").insert({ ...fields, color, active: fields.active ?? true });
  if (error) throw error;
}

export async function updateStudentField(
  sb: SupabaseClient,
  studentId: number,
  fields: Partial<Pick<Student, "name" | "school" | "subject" | "fee" | "parent_name" | "phone" | "email" | "active">>
) {
  const { error } = await sb.from("students").update(fields).eq("id", studentId);
  if (error) throw error;
}

// ============ AYLIK ÜCRETLER (öncelikli fiyatlandırma) ============

/** Bir öğrencinin belirli bir ay için geçerli ücretini bulur: o aya veya
 *  öncesine ait en yakın kayıtlı özel ücreti kullanır ("önceki aydakiler
 *  aynen devam eder"); hiç özel kayıt yoksa öğrencinin temel ücretine döner. */
export async function getEffectiveFee(sb: SupabaseClient, studentId: number, monthKeyStr: string): Promise<number> {
  const { data, error } = await sb
    .from("student_monthly_fees")
    .select("fee")
    .eq("student_id", studentId)
    .lte("month_key", monthKeyStr)
    .order("month_key", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (data) return data.fee;
  const { data: student } = await sb.from("students").select("fee").eq("id", studentId).maybeSingle();
  return student?.fee || 0;
}

/** Aktif öğrencileri, seçilen ay için geçerli ücretleriyle birlikte döner. */
export async function getStudentsForMonth(
  sb: SupabaseClient,
  monthKeyStr: string
): Promise<(Student & { monthFee: number })[]> {
  const students = await getStudents(sb);
  const { data: feeRows, error } = await sb
    .from("student_monthly_fees")
    .select("student_id, month_key, fee")
    .lte("month_key", monthKeyStr)
    .order("month_key", { ascending: false });
  if (error) throw error;

  const latestByStudent = new Map<number, number>();
  for (const row of feeRows || []) {
    if (!latestByStudent.has(row.student_id)) latestByStudent.set(row.student_id, row.fee);
  }

  return students.map((s) => ({ ...s, monthFee: latestByStudent.get(s.id) ?? s.fee }));
}

/** Bir öğrencinin belirli bir ay için ücretini kaydeder (yoksa oluşturur).
 *  O aydan itibaren, yeni bir ay için ayrıca değiştirilene kadar geçerli olur.
 *  Tekrarlayan dersler ~3 ay önceden oluşturulduğu için, o aralıktaki henüz
 *  YAPILMAMIŞ bireysel derslerin ücreti de yeni ücrete çekilir. Yapılmış
 *  dersler ve grup dersleri (sabit grup ücreti) değişmez; daha sonraki bir ay
 *  için ayrıca girilmiş ücret varsa o aydan itibarenine dokunulmaz. */
export async function setMonthlyFee(sb: SupabaseClient, studentId: number, monthKeyStr: string, fee: number) {
  const { error } = await sb
    .from("student_monthly_fees")
    .upsert({ student_id: studentId, month_key: monthKeyStr, fee }, { onConflict: "student_id,month_key" });
  if (error) throw error;

  const { data: next, error: e2 } = await sb
    .from("student_monthly_fees")
    .select("month_key")
    .eq("student_id", studentId)
    .gt("month_key", monthKeyStr)
    .order("month_key", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (e2) throw e2;

  let q = sb
    .from("planned")
    .update({ fee })
    .eq("student_id", studentId)
    .is("group_id", null)
    .in("status", PENDING_STATUSES)
    .is("materialized_lesson_id", null)
    .gte("lesson_date", monthRange(monthKeyStr).start);
  if (next?.month_key) q = q.lt("lesson_date", monthRange(next.month_key).start);
  const { error: e3 } = await q;
  if (e3) throw e3;
}

// ============ TEMİZLİK (veri tutarlılığı) ============

/** Aynı öğrencinin aynı gün/saatinde birden fazla planned satırı varsa fazlalarını siler.
 *  google_event_id'si olan satır korunur; ikisi de yoksa küçük id'li korunur. */
export async function deduplicatePlanned(sb: SupabaseClient) {
  const { data: rows } = await sb
    .from("planned")
    .select("id, student_id, lesson_date, lesson_time, google_event_id, materialized_lesson_id")
    .order("id", { ascending: true });

  if (!rows || rows.length === 0) return;

  // google_event_id'si gerçek olan önce gelir, sonra küçük id
  const sorted = [...rows].sort((a: any, b: any) => {
    const aOk = a.google_event_id && a.google_event_id !== "syncing" ? 0 : 1;
    const bOk = b.google_event_id && b.google_event_id !== "syncing" ? 0 : 1;
    if (aOk !== bOk) return aOk - bOk;
    return a.id - b.id;
  });

  const seen = new Set<string>();
  const toDelete: any[] = [];

  for (const row of sorted) {
    const key = `${(row as any).student_id}-${row.lesson_date}-${row.lesson_time}`;
    if (!seen.has(key)) {
      seen.add(key);
    } else {
      toDelete.push(row);
    }
  }

  for (const row of toDelete) {
    if ((row as any).materialized_lesson_id) {
      await sb.from("lessons").delete().eq("id", (row as any).materialized_lesson_id);
    }
    await sb.from("planned").delete().eq("id", row.id);
  }
}

// ============ RECURRING / MATERIALIZATION (kron işleri) ============

/** Gelecekte olan ama yanlışlıkla 'lessons' tablosuna geçmiş dersleri geri alır.
 *  Eski kod isFuture kontrolü olmadan taşıma yapıyordu; bu fonksiyon o durumu düzeltir. */
export async function revertFutureMaterializations(sb: SupabaseClient) {
  const now = new Date();
  const { data: rows } = await sb
    .from("lessons")
    .select("id, lesson_date, lesson_time, planned_id");
  if (!rows) return;

  for (const row of rows) {
    const dt = new Date(`${row.lesson_date}T${row.lesson_time}:00`);
    if (dt <= now) continue; // gerçekten geçmişte → dokunma

    // Gelecekte olan ders lessons tablosunda → geri al
    if (row.planned_id) {
      await sb.from("planned")
        .update({ status: "planned", materialized_lesson_id: null })
        .eq("id", row.planned_id);
    }
    await sb.from("lessons").delete().eq("id", row.id);
  }
}

/** Zamanı geçmiş planlı dersleri 'lessons' tablosuna aktarır (yapıldı olarak işaretler). */
export async function materializeDue(sb: SupabaseClient) {
  const now = new Date();
  const { data: rows, error } = await sb
    .from("planned")
    .select("*, students(fee)")
    .eq("status", "planned")
    .is("materialized_lesson_id", null);
  if (error) throw error;

  for (const r of rows || []) {
    const dt = new Date(`${r.lesson_date}T${r.lesson_time}:00`);
    if (dt <= now) {
      // Bu satırı "ele geçirmeyi" dene: sadece hâlâ 'planned' durumundaysa
      // 'materializing' yap. Başka bir sekme/istemci aynı anda aynı işlemi
      // yapmaya çalışıyorsa, bu güncelleme onda 0 satır etkiler ve o taraf
      // atlar — böylece aynı ders iki kez oluşturulamaz.
      const { data: claimed } = await sb
        .from("planned")
        .update({ status: "materializing" })
        .eq("id", r.id)
        .eq("status", "planned")
        .select("id");
      if (!claimed || claimed.length === 0) continue;

      const fee = r.fee || (r as any).students?.fee || 0;
      const { data: inserted, error: insErr } = await sb
        .from("lessons")
        .insert({
          student_id: r.student_id,
          lesson_date: r.lesson_date,
          lesson_time: r.lesson_time,
          duration_min: DURATION_MIN,
          topic: "",
          fee,
          paid: r.paid || false, // peşin ödenmişse bu bilgi gerçekleşen derse de taşınır
          notes: r.note || "",
          planned_id: r.id,
          group_id: (r as any).group_id ?? null,
        })
        .select()
        .single();
      if (insErr) throw insErr;
      await sb.from("planned").update({ materialized_lesson_id: inserted.id, status: "done" }).eq("id", r.id);
    }
  }
}

/** Serinin bitiş tarihinden (recurrence_end) SONRAYA düşen, otomatik üretilmiş
 *  ve henüz yapılmamış tekrarları siler. Normalde böyle satır olmamalı; ama
 *  bir seri "bu ve sonraki dersler" ile taşınırken arkaplan üretim işi aynı
 *  anda çalışırsa, taşınan dersin eski gününde bir kopya kalabiliyordu.
 *  Sadece serinin kendi deseninde (aynı gün + aynı saat) olan satırlara
 *  dokunulur; tek başına başka bir güne/saate taşınmış dersler korunur. */
async function removeStrayInstances(sb: SupabaseClient, m: any) {
  if (!m.recurrence_end) return;
  const { data: rows } = await sb
    .from("planned")
    .select("id, lesson_date, lesson_time")
    .eq("parent_plan_id", m.id)
    .eq("status", "planned")
    .is("materialized_lesson_id", null)
    .gt("lesson_date", m.recurrence_end);
  const weekday = m.weekday ?? (new Date(`${m.lesson_date}T00:00:00`).getDay() + 6) % 7;
  const stray = (rows || []).filter(
    (r: any) =>
      r.lesson_time === m.lesson_time &&
      (new Date(`${r.lesson_date}T00:00:00`).getDay() + 6) % 7 === weekday
  );
  if (stray.length) await sb.from("planned").delete().in("id", stray.map((r: any) => r.id));
}

/** Tekrarlayan (haftalık) planların ileriki/geçmiş 90 günlük tekil kayıtlarını oluşturur.
 *  Her yeni kayıt, kendi tarihinin ait olduğu ayın geçerli (aylık) ücretini kullanır. */
/** Bir öğrencinin aylık ücretlerini TEK sorguda okuyup, ay → ücret
 *  çözen bir fonksiyon döner (getEffectiveFee ile aynı kural). Eskiden her
 *  tekrar haftası için 1-2 ayrı sorgu atılıyordu. */
async function makeFeeResolver(sb: SupabaseClient, studentId: number): Promise<(monthKeyStr: string) => number> {
  const [{ data: feeRows }, { data: student }] = await Promise.all([
    sb.from("student_monthly_fees").select("month_key, fee").eq("student_id", studentId).order("month_key", { ascending: false }),
    sb.from("students").select("fee").eq("id", studentId).maybeSingle(),
  ]);
  const rows = (feeRows || []) as { month_key: string; fee: number }[];
  const base = student?.fee || 0;
  return (monthKeyStr: string) => {
    const hit = rows.find((r) => r.month_key <= monthKeyStr);
    return hit ? hit.fee : base;
  };
}

/** onlyMasterIds verilirse SADECE o serilerin tekrarları üretilir (yeni ders
 *  kaydedilirken kullanılır; tüm serileri dolaşmak kaydetmeyi yavaşlatıyordu).
 *  Verilmezse (arkaplan işi) tüm seriler kontrol edilir. */
export async function ensureRecurringInstances(sb: SupabaseClient, untilDays = 90, onlyMasterIds?: number[]) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = addDays(today, -30);
  const end = addDays(today, untilDays);

  let mq = sb.from("planned").select("*").eq("recurring", true).is("parent_plan_id", null);
  if (onlyMasterIds) {
    if (onlyMasterIds.length === 0) return;
    mq = mq.in("id", onlyMasterIds);
  }
  const { data: masters, error } = await mq;
  if (error) throw error;

  for (const listed of masters || []) {
    // Liste başta bir kez okunuyor ve döngü birkaç saniye sürebiliyor; bu
    // arada kullanıcı bir seriyi "bu ve sonraki dersler" ile taşımış olabilir
    // (master'ın recurrence_end'i değişmiş olabilir). Eski veriyle üretim
    // yaparsak taşınan dersin ESKİ gününe yeni bir kopya ekleriz. Bu yüzden
    // her master'ı üretimden hemen önce taze oku.
    const { data: fresh } = await sb.from("planned").select("*").eq("id", listed.id).maybeSingle();
    if (!fresh || !fresh.recurring || fresh.parent_plan_id !== null) continue;
    const m = fresh;
    await removeStrayInstances(sb, m);
    const masterDate = new Date(`${m.lesson_date}T00:00:00`);
    const weekday = m.weekday ?? (masterDate.getDay() + 6) % 7;
    const recEnd = m.recurrence_end ? new Date(`${m.recurrence_end}T00:00:00`) : end;
    let d = start > masterDate ? start : masterDate;
    while (((d.getDay() + 6) % 7) !== weekday) d = addDays(d, 1);
    const finalEnd = recEnd < end ? recEnd : end;
    if (d > finalEnd) continue;
    // Bu serinin aralıktaki mevcut tekrarlarını TEK sorguda al (eskiden her
    // hafta için ayrı sorgu atılıyordu; kaydetme çok yavaşlıyordu).
    const { data: existingRows } = await sb
      .from("planned")
      .select("lesson_date")
      .eq("parent_plan_id", m.id)
      .gte("lesson_date", toISODate(d))
      .lte("lesson_date", toISODate(finalEnd));
    const existingDates = new Set((existingRows || []).map((x: any) => x.lesson_date));
    const missing: string[] = [];
    while (d <= finalEnd) {
      const dISO = toISODate(d);
      if (dISO !== m.lesson_date && !existingDates.has(dISO)) missing.push(dISO);
      d = addDays(d, 7);
    }
    if (missing.length === 0) continue;

    // Grup dersinde ücret öğrenci başına sabittir (ör. 3.500 TL), öğrencinin
    // bireysel aylık ücreti kullanılmaz. Diğerlerinde her haftanın kendi
    // ayının ücreti kullanılır (tek sorguyla okunur).
    const feeFor = m.group_id ? () => m.fee : await makeFeeResolver(sb, m.student_id);
    // Eksik haftaların hepsi TEK istekte eklenir.
    await sb.from("planned").insert(
      missing.map((dISO) => ({
        student_id: m.student_id,
        lesson_date: dISO,
        lesson_time: m.lesson_time,
        fee: feeFor(dISO.slice(0, 7)),
        note: m.note,
        recurring: false,
        weekday,
        recurrence_end: m.recurrence_end,
        parent_plan_id: m.id,
        status: "planned",
        group_id: m.group_id ?? null,
      }))
    );
  }
}

// ============ DASHBOARD ============

/** Henüz "yapıldı" kaydına (lessons) dönüşmemiş planlı ders durumları.
 *  "materializing", arkaplan işinin dersi o an "yapıldı"ya çevirdiği kısa
 *  ara durumdur; sayılmazsa toplamlar o birkaç saniye boyunca eksik görünür.
 *  Dashboard kartı ve Aylık Kazanç grafiği AYNI tanımı kullanır. */
const PENDING_STATUSES = ["planned", "materializing"];

/** Ders sayısı: grup dersinin her öğrenci kaydı ayrı satırdır ama tek ders
 *  sayılır (aynı group_id + tarih + saat). */
export function countLessons(rows: { group_id?: string | null; lesson_date?: string; lesson_time?: string }[]): number {
  let n = 0;
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r.group_id) {
      n++;
      continue;
    }
    const key = `${r.group_id}|${r.lesson_date}|${r.lesson_time}`;
    if (!seen.has(key)) {
      seen.add(key);
      n++;
    }
  }
  return n;
}

export async function getDashboardTotals(sb: SupabaseClient, monthText: string) {
  const today = toISODate(new Date());
  const { start, end } = monthRange(monthText);
  const [
    { data: lessonRows, error: e1 },
    { data: futurePlanned, error: e2 },
    { data: paidRows, error: e3 },
    { data: earnedRows, error: e4 },
    { data: prepaidRows, error: e5 },
  ] = await Promise.all([
    // Tüm gerçekleşmiş dersler (lessons tablosu)
    sb.from("lessons").select("fee,group_id,lesson_date,lesson_time").gte("lesson_date", start).lt("lesson_date", end),
    // Henüz yapılmamış planlı dersler (planned tablosu, status=planned, materialized yok)
    sb.from("planned").select("fee,group_id,lesson_date,lesson_time").gte("lesson_date", start).lt("lesson_date", end).in("status", PENDING_STATUSES).is("materialized_lesson_id", null),
    // Ödenen dersler
    sb.from("lessons").select("fee").gte("lesson_date", start).lt("lesson_date", end).eq("paid", true),
    // Bugüne kadar yapılan dersler
    sb.from("lessons").select("fee").gte("lesson_date", start).lt("lesson_date", end).lte("lesson_date", today),
    // Henüz yapılmamış ama PEŞİN ödenmiş planlı dersler (alınan paraya dahil).
    // Ders yapıldığında ödeme bilgisi "yapıldı" kaydına taşınır, iki kez sayılmaz.
    sb.from("planned").select("fee").gte("lesson_date", start).lt("lesson_date", end).in("status", PENDING_STATUSES).is("materialized_lesson_id", null).eq("paid", true),
  ]);
  if (e1 || e2 || e3 || e4 || e5) throw e1 || e2 || e3 || e4 || e5;
  const sum = (rows: { fee: number }[] | null) => (rows || []).reduce((a, r) => a + (r.fee || 0), 0);
  const planned = sum(lessonRows as any) + sum(futurePlanned as any);
  // Alınan: yapılmış ve ödenmiş + peşin ödenmiş planlı dersler
  const paid = sum(paidRows as any) + sum(prepaidRows as any);
  return {
    planned,
    earned: sum(earnedRows as any),
    paid,
    // Alınmayan: bu ayın tüm derslerinden henüz alınmayan (Aylık Gelir − Alınan)
    unpaid: planned - paid,
    // Grup dersleri (aynı group_id + tarih + saat) tek ders sayılır; gelir
    // ise her öğrencinin kendi ücretiyle ayrı ayrı toplanır.
    count: countLessons([...(lessonRows || []), ...(futurePlanned || [])] as any),
    // Bu ay şimdiye kadar yapılmış (lessons tablosuna geçmiş) ders sayısı
    doneCount: countLessons((lessonRows || []) as any),
  };
}

export type UnpaidLessonRow = {
  id: number;
  lesson_date: string;
  lesson_time: string;
  fee: number;
  student_name: string;
  color: string;
};

export type UnpaidStudentRow = {
  student_id: number;
  student_name: string;
  color: string;
  total: number;
  /** Bu ayın ödenmemiş tutarı (yapılmış + henüz yapılmamış planlı) */
  thisMonth: number;
  /** Önceki aylardan kalan ödenmemiş tutar */
  past: number;
  count: number;
  lessonIds: number[];
  plannedIds: number[];
  /** Bu ayın veli raporu gönderildi mi (kopyalandı/indirildi) */
  reportSent: boolean;
};

export type PaidStudentRow = {
  student_id: number;
  student_name: string;
  color: string;
  total: number;
  count: number;
};

export type PaymentsOverview = {
  unpaid: UnpaidStudentRow[];
  paid: PaidStudentRow[];
  /** = Dashboard "Alınmayan" kartı (bu ay) */
  unpaidThisMonth: number;
  unpaidPast: number;
  /** = Dashboard "Alınan" kartı (bu ay, peşin dahil) */
  paidThisMonth: number;
};

export type StudentEarningRow = {
  student_id: number;
  student_name: string;
  color: string;
  total: number;
  count: number;
};

/** Bu ay, her öğrenciden PLANLANAN tüm derslerden (zaten yapılmış +
 *  henüz yapılmamış planlı) toplam ne kadar gelir bekleniyorsa onu,
 *  en çok kazandırandan en aza doğru sıralı döner. "Hakediş" değil,
 *  "bu ay için planlanan toplam gelir" bazlıdır. */
export async function getStudentEarningsRanking(sb: SupabaseClient, monthText: string): Promise<StudentEarningRow[]> {
  const { start, end } = monthRange(monthText);
  const [{ data: doneRows, error: e1 }, { data: plannedRows, error: e2 }] = await Promise.all([
    // Zaten gerçekleşmiş dersler
    sb.from("lessons").select("student_id, fee, students(name, color)").gte("lesson_date", start).lt("lesson_date", end),
    // Henüz yapılmamış, hâlâ planlı dersler (materialized olmamış)
    sb
      .from("planned")
      .select("student_id, fee, students(name, color)")
      .gte("lesson_date", start)
      .lt("lesson_date", end)
      .eq("status", "planned")
      .is("materialized_lesson_id", null),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;

  const byStudent = new Map<number, StudentEarningRow>();
  for (const r of [...((doneRows || []) as any[]), ...((plannedRows || []) as any[])]) {
    const id = r.student_id;
    const existing = byStudent.get(id);
    if (existing) {
      existing.total += r.fee || 0;
      existing.count += 1;
    } else {
      byStudent.set(id, {
        student_id: id,
        student_name: r.students?.name || "",
        color: r.students?.color || "#7c3aed",
        total: r.fee || 0,
        count: 1,
      });
    }
  }

  return Array.from(byStudent.values()).sort((a, b) => b.total - a.total);
}

/** Dashboard "Ödemeler" paneli: öğrenci bazında ödenmemiş ve ödenmiş tutarlar.
 *  Bu ayın rakamları üstteki kartlarla AYNI tanımla hesaplanır (yapılmış
 *  dersler + henüz yapılmamış planlı dersler), böylece "Ödenmeyen" =
 *  "Alınmayan" ve "Ödenen" = "Alınan" olur. Önceki aylardan kalan
 *  ödenmemiş dersler de ödenmeyen listesinde ayrıca gösterilir.
 *  monthText verilirse o ay esas alınır (ay başında geçen ayın tahsilatını
 *  görmek için). "Ödendi" yalnız o ayın ve öncesinin kayıtlarını kapatır,
 *  sonraki ayların derslerine dokunmaz. */
export async function getPaymentsOverview(sb: SupabaseClient, monthText: string = monthKey()): Promise<PaymentsOverview> {
  const currentMonthKey = monthText;
  const { start, end } = monthRange(currentMonthKey);
  const cols = "id, student_id, fee, paid, students(name, color)";

  const [{ data: past, error: e1 }, { data: ls, error: e2 }, { data: ps, error: e3 }, { data: reqs, error: e4 }] = await Promise.all([
    sb.from("lessons").select(cols).lt("lesson_date", start).eq("paid", false),
    sb.from("lessons").select(cols).gte("lesson_date", start).lt("lesson_date", end),
    sb.from("planned").select(cols).gte("lesson_date", start).lt("lesson_date", end).in("status", PENDING_STATUSES).is("materialized_lesson_id", null),
    sb.from("payment_requests").select("student_id").eq("month", currentMonthKey),
  ]);
  if (e1 || e2 || e3) throw e1 || e2 || e3;
  // payment_requests tablosu yoksa sadece "rapor gönderildi" etiketi çıkmaz
  const sent = new Set(e4 ? [] : ((reqs || []) as any[]).map((r) => r.student_id as number));

  const unpaid = new Map<number, UnpaidStudentRow>();
  const paid = new Map<number, PaidStudentRow>();
  const unpaidRow = (r: any) => {
    let row = unpaid.get(r.student_id);
    if (!row) {
      row = {
        student_id: r.student_id,
        student_name: r.students?.name || "",
        color: r.students?.color || "#7c3aed",
        total: 0,
        thisMonth: 0,
        past: 0,
        count: 0,
        lessonIds: [],
        plannedIds: [],
        reportSent: sent.has(r.student_id),
      };
      unpaid.set(r.student_id, row);
    }
    return row;
  };

  for (const r of (past || []) as any[]) {
    const row = unpaidRow(r);
    row.past += r.fee || 0;
    row.total += r.fee || 0;
    row.count += 1;
    row.lessonIds.push(r.id);
  }
  const current = [
    ...((ls || []) as any[]).map((r) => ({ ...r, kind: "lesson" })),
    ...((ps || []) as any[]).map((r) => ({ ...r, kind: "planned" })),
  ];
  for (const r of current) {
    if (r.paid) {
      let row = paid.get(r.student_id);
      if (!row) {
        row = { student_id: r.student_id, student_name: r.students?.name || "", color: r.students?.color || "#7c3aed", total: 0, count: 0 };
        paid.set(r.student_id, row);
      }
      row.total += r.fee || 0;
      row.count += 1;
    } else {
      const row = unpaidRow(r);
      row.thisMonth += r.fee || 0;
      row.total += r.fee || 0;
      row.count += 1;
      (r.kind === "lesson" ? row.lessonIds : row.plannedIds).push(r.id);
    }
  }

  const byName = (a: { student_name: string }, b: { student_name: string }) => a.student_name.localeCompare(b.student_name, "tr");
  const unpaidRows = Array.from(unpaid.values()).filter((r) => r.total > 0).sort(byName);
  const paidRows = Array.from(paid.values()).filter((r) => r.total > 0).sort(byName);
  return {
    unpaid: unpaidRows,
    paid: paidRows,
    unpaidThisMonth: unpaidRows.reduce((a, r) => a + r.thisMonth, 0),
    unpaidPast: unpaidRows.reduce((a, r) => a + r.past, 0),
    paidThisMonth: paidRows.reduce((a, r) => a + r.total, 0),
  };
}

/** Bir öğrencinin listedeki tüm ödenmemiş kayıtlarını (yapılmış + planlı) ödendi yapar. */
export async function markUnpaidRowPaid(sb: SupabaseClient, row: UnpaidStudentRow) {
  await updateLessonsPaid(sb, row.lessonIds, true);
  if (row.plannedIds.length) {
    const { error } = await sb.from("planned").update({ paid: true }).in("id", row.plannedIds);
    if (error) throw error;
  }
}

/** Birden fazla ders kaydını tek seferde ödendi/ödenmedi olarak işaretler.
 *  Bir öğrencinin geçmişten kalan TÜM borcunu tek tıkla kapatmak için. */
export async function updateLessonsPaid(sb: SupabaseClient, lessonIds: number[], paid: boolean) {
  if (lessonIds.length === 0) return;
  const { error } = await sb.from("lessons").update({ paid }).in("id", lessonIds);
  if (error) throw error;
}

export type TodayRow = {
  kind: "done" | "planned";
  lesson_date: string;
  lesson_time: string;
  topic: string;
  fee: number;
  name: string;
  subject: string;
  color: string;
};

export async function getTodayPanel(sb: SupabaseClient): Promise<TodayRow[]> {
  const today = toISODate(new Date());
  const [{ data: done, error: e1 }, { data: planned, error: e2 }] = await Promise.all([
    sb.from("lessons").select("lesson_date,lesson_time,topic,fee,students(name,subject,color)").eq("lesson_date", today),
    sb
      .from("planned")
      .select("lesson_date,lesson_time,note,fee,students(name,subject,color)")
      .eq("lesson_date", today)
      .eq("status", "planned")
      .is("materialized_lesson_id", null),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;

  const rows: TodayRow[] = [];
  for (const r of done || []) {
    const s: any = (r as any).students;
    rows.push({ kind: "done", lesson_date: r.lesson_date, lesson_time: r.lesson_time, topic: r.topic || "", fee: r.fee, name: s?.name || "", subject: s?.subject || "", color: s?.color || "#2563eb" });
  }
  for (const r of planned || []) {
    const s: any = (r as any).students;
    rows.push({ kind: "planned", lesson_date: r.lesson_date, lesson_time: r.lesson_time, topic: (r as any).note || "", fee: r.fee, name: s?.name || "", subject: s?.subject || "", color: s?.color || "#2563eb" });
  }
  rows.sort((a, b) => a.lesson_time.localeCompare(b.lesson_time));
  return rows;
}

// ============ CALENDAR (haftalık görünüm) ============

export async function getWeekEvents(sb: SupabaseClient, weekStartISO: string, weekEndISO: string): Promise<CalendarEvent[]> {
  const [{ data: plannedRows, error: e1 }, { data: lessonRows, error: e2 }] = await Promise.all([
    sb
      .from("planned")
      .select("*, students(name,subject,color,school), lessons!planned_materialized_lesson_fk(topic)")
      .gte("lesson_date", weekStartISO)
      .lte("lesson_date", weekEndISO)
      .neq("status", "skipped"),
    sb
      .from("lessons")
      .select("*, students(name,subject,color,school)")
      .gte("lesson_date", weekStartISO)
      .lte("lesson_date", weekEndISO)
      .is("planned_id", null),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;

  const events: CalendarEvent[] = [];
  for (const p of plannedRows || []) {
    const s: any = (p as any).students;
    const materializedTopic = (p as any).lessons?.topic;
    events.push({
      row_type: "planned",
      row_id: p.id,
      plan_id: p.id,
      lesson_id: p.materialized_lesson_id,
      student_id: p.student_id,
      lesson_date: p.lesson_date,
      lesson_time: p.lesson_time,
      fee: p.fee,
      topic: materializedTopic || p.note || "",
      status: p.status,
      recurring: p.recurring,
      parent_plan_id: p.parent_plan_id,
      group_id: (p as any).group_id ?? null,
      student_name: s?.name || "",
      subject: s?.subject || "",
      school: s?.school || "",
      color: s?.color || "#7c3aed",
    });
  }
  for (const l of lessonRows || []) {
    const s: any = (l as any).students;
    events.push({
      row_type: "lesson",
      row_id: l.id,
      plan_id: null,
      lesson_id: l.id,
      student_id: l.student_id,
      lesson_date: l.lesson_date,
      lesson_time: l.lesson_time,
      fee: l.fee,
      topic: l.topic || "",
      status: "done",
      recurring: false,
      parent_plan_id: null,
      group_id: (l as any).group_id ?? null,
      student_name: s?.name || "",
      subject: s?.subject || "",
      school: s?.school || "",
      color: s?.color || "#7c3aed",
    });
  }
  events.sort((a, b) => (a.lesson_date + a.lesson_time).localeCompare(b.lesson_date + b.lesson_time));

  // Aynı öğrencinin aynı gün/saatte iki kez görünmesini engelle
  // (planned + materialized lesson çakışması durumuna karşı)
  const seen = new Set<string>();
  const deduped: CalendarEvent[] = [];
  for (const ev of events) {
    const key = `${ev.student_id}-${ev.lesson_date}-${ev.lesson_time}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(ev);
    }
  }
  return mergeGroupEvents(deduped);
}

/** Grup dersinin öğrenci kayıtlarını takvimde tek bir karta birleştirir:
 *  "Kerem-Demir" gibi. Kartın arkasındaki gerçek kayıtlar group_members'ta
 *  durur; taşıma/düzenleme/silme hepsine ayrı ayrı uygulanır. */
export function mergeGroupEvents(events: CalendarEvent[]): CalendarEvent[] {
  const groups = new Map<string, CalendarEvent[]>();
  for (const ev of events) {
    if (!ev.group_id) continue;
    const key = `${ev.group_id}|${ev.lesson_date}|${ev.lesson_time}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(ev);
  }
  const out: CalendarEvent[] = [];
  const emitted = new Set<string>();
  for (const ev of events) {
    if (!ev.group_id) {
      out.push(ev);
      continue;
    }
    const key = `${ev.group_id}|${ev.lesson_date}|${ev.lesson_time}`;
    if (emitted.has(key)) continue;
    emitted.add(key);
    // Oluşturulma sırasına göre (ilk seçilen öğrenci önce)
    const members = groups.get(key)!.slice().sort((a, b) => a.row_id - b.row_id);
    if (members.length === 1) {
      out.push(members[0]);
      continue;
    }
    const first = members[0];
    out.push({
      ...first,
      student_name: members.map((m) => m.student_name).join("-"),
      subject: Array.from(new Set(members.map((m) => m.subject).filter(Boolean))).join(" / "),
      group_members: members,
    });
  }
  return out;
}

/** Takvimden / dialogdan yeni ders planlama. Geçmiş bir zaman seçilirse direkt yapılan ders olarak kaydedilir. */
export async function planLesson(
  sb: SupabaseClient,
  params: {
    studentId: number;
    date: string;
    time: string;
    fee: number;
    note: string;
    recurring: boolean;
    recurrenceEnd: string | null;
    groupId?: string | null;
    /** true ise tekrarlı derslerin üretimi burada çalıştırılmaz (çağıran yapar). */
    skipEnsure?: boolean;
  }
) {
  const groupId = params.groupId ?? null;
  const selectedDt = new Date(`${params.date}T${params.time}:00`);
  const weekday = (new Date(`${params.date}T00:00:00`).getDay() + 6) % 7;

  if (selectedDt <= new Date() && !params.recurring) {
    const { data: lesson, error: e1 } = await sb
      .from("lessons")
      .insert({
        student_id: params.studentId,
        lesson_date: params.date,
        lesson_time: params.time,
        duration_min: DURATION_MIN,
        topic: params.note,
        fee: params.fee,
        paid: false,
        notes: "",
        group_id: groupId,
      })
      .select()
      .single();
    if (e1) throw e1;

    const { data: plan, error: e2 } = await sb
      .from("planned")
      .insert({
        student_id: params.studentId,
        lesson_date: params.date,
        lesson_time: params.time,
        fee: params.fee,
        note: params.note,
        recurring: false,
        weekday,
        recurrence_end: null,
        materialized_lesson_id: lesson.id,
        status: "done",
        group_id: groupId,
      })
      .select()
      .single();
    if (e2) throw e2;

    const { error: e3 } = await sb.from("lessons").update({ planned_id: plan.id }).eq("id", lesson.id);
    if (e3) throw e3;
  } else {
    const { data: inserted, error } = await sb.from("planned").insert({
      student_id: params.studentId,
      lesson_date: params.date,
      lesson_time: params.time,
      fee: params.fee,
      note: params.note,
      recurring: params.recurring,
      weekday,
      recurrence_end: params.recurring ? params.recurrenceEnd : null,
      status: "planned",
      group_id: groupId,
    }).select("id").single();
    if (error) throw error;

    // Tekrarlı bir ders kaydedildiğinde, sonraki haftaların derslerini arkaplan
    // işinin (Sidebar, 60sn'de bir) çalışmasını beklemeden HEMEN oluştur.
    // Aksi halde kullanıcı kaydettikten sonra takvimde ileri haftalara
    // baktığında dersler henüz üretilmediği için boş görünüyordu.
    if (params.recurring && !params.skipEnsure) {
      // Sadece yeni oluşturulan serinin haftalarını üret (tüm serileri değil).
      await ensureRecurringInstances(sb, 90, [inserted.id]);
    }
    return params.recurring ? (inserted.id as number) : null;
  }
  return null;
}

/** Grup kimliği (uuid). crypto.randomUUID bazı eski tarayıcılarda yok. */
function newGroupId(): string {
  const c: any = typeof crypto !== "undefined" ? crypto : null;
  if (c?.randomUUID) return c.randomUUID();
  const b: number[] = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  if (c?.getRandomValues) {
    const arr = new Uint8Array(16);
    c.getRandomValues(arr);
    for (let i = 0; i < 16; i++) b[i] = arr[i];
  }
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Ders ekleme formundan gelen kaydı oluşturur. İkinci öğrenci seçildiyse
 *  (grup dersi) iki öğrenci için aynı tarih/saatte, ortak group_id ile
 *  ayrı kayıtlar açılır; her öğrenci kendi ücretini (öğrenci başına) öder. */
export async function planLessonOrGroup(
  sb: SupabaseClient,
  fields: {
    studentId: number;
    studentId2?: number | null;
    date: string;
    time: string;
    fee: number;
    note: string;
    recurring: boolean;
    recurrenceEnd: string | null;
  }
) {
  const { studentId2, ...base } = fields;
  if (!studentId2 || studentId2 === fields.studentId) {
    await planLesson(sb, base);
    return;
  }
  const groupId = newGroupId();
  // İki öğrencinin kaydını aç, tekrarlı derslerin üretimini sonda BİR kez çalıştır
  // (her öğrenci için ayrı çalıştırmak kaydetmeyi gereksiz yere yavaşlatıyordu).
  const id1 = await planLesson(sb, { ...base, groupId, skipEnsure: true });
  const id2 = await planLesson(sb, { ...base, studentId: studentId2, groupId, skipEnsure: true });
  if (base.recurring) {
    await ensureRecurringInstances(sb, 90, [id1, id2].filter((x): x is number => typeof x === "number"));
  }
}

export type RecurringScope = "one" | "future";

/** Serinin diğer kayıtlarına değişikliği yayar. Sadece düzenlenen dersin
 *  tarihinden itibaren (dahil) gelen tekrarları etkiler; ondan ÖNCEKİ
 *  gelecek dersler eski gün/saatinde kalır. Düzenlenen ders, bu noktadan
 *  itibaren serinin yeni deseni (yeni gün/saat) haline gelir.
 */
/** "Bu ve sonraki dersler" işleminin İLK adımı: eski seriyi, düzenlenen
 *  dersin tarihinden önceki güne kadar sınırla. Bu, satırlar taşınmadan /
 *  silinmeden ÖNCE yapılmalı; yoksa arada çalışan arkaplan üretim işi
 *  (ensureRecurringInstances) eski günü boş görüp oraya yeni bir ders ekler
 *  ve taşınan ders eski gününde de "kalmış" gibi görünür.
 *  Serinin taşınmadan önceki orijinal bitiş tarihini döner. */
async function capSeriesBefore(sb: SupabaseClient, ev: CalendarEvent): Promise<string | null> {
  const masterId = ev.parent_plan_id || ev.plan_id;
  if (!masterId) return null;
  const { data: master } = await sb.from("planned").select("recurrence_end").eq("id", masterId).maybeSingle();
  if (masterId !== ev.plan_id) {
    const dayBefore = toISODate(addDays(new Date(`${ev.lesson_date}T00:00:00`), -1));
    await sb.from("planned").update({ recurrence_end: dayBefore }).eq("id", masterId);
  }
  return master?.recurrence_end ?? null;
}

type FutureChange = { originalEnd: string | null; rows: { id: number; lesson_date: string }[] };

/** "Bu ve sonraki dersler" işleminin hazırlığı. Arkaplan üretim işi
 *  (ensureRecurringInstances) işlem sürerken seriyi yarım haliyle görürse
 *  eski güne yeniden ders ekliyor (taşınan seri hem eski hem yeni günde
 *  görünüyor) ya da henüz taşınmamış dersleri siliyordu. Bunu önlemek için
 *  satırlara dokunmadan ÖNCE:
 *  - Düzenlenen ders serinin çapasıysa seri geçici olarak duraklatılır
 *    (recurring=false → üretim işi bu seriyi atlar).
 *  - Değilse, taşınacak dersler TEK istekte düzenlenen derse bağlanır
 *    (artık eski serinin parçası değiller), sonra eski seri bu tarihten
 *    önceki güne kadar sınırlanır. */
async function beginFutureChange(sb: SupabaseClient, ev: CalendarEvent): Promise<FutureChange> {
  const masterId = ev.parent_plan_id || ev.plan_id;
  if (!masterId || !ev.plan_id) return { originalEnd: null, rows: [] };
  const { data: master } = await sb.from("planned").select("recurrence_end").eq("id", masterId).maybeSingle();
  const { data } = await sb
    .from("planned")
    .select("id, lesson_date")
    .or(`id.eq.${masterId},parent_plan_id.eq.${masterId}`)
    .eq("status", "planned")
    .gte("lesson_date", ev.lesson_date);
  const rows = ((data || []) as { id: number; lesson_date: string }[]).filter((r) => r.id !== ev.plan_id);

  if (masterId === ev.plan_id) {
    await sb.from("planned").update({ recurring: false }).eq("id", ev.plan_id);
  } else {
    if (rows.length) await sb.from("planned").update({ parent_plan_id: ev.plan_id }).in("id", rows.map((r) => r.id));
    // Düzenlenen dersin kendisi de eski seriden ayrılır (yoksa sınırlanan
    // eski serinin "fazlalık" temizliği onu silebilir).
    await sb.from("planned").update({ parent_plan_id: null }).eq("id", ev.plan_id);
    await capSeriesBefore(sb, ev);
  }
  return { originalEnd: master?.recurrence_end ?? null, rows };
}

async function propagateRecurringChange(
  sb: SupabaseClient,
  ev: CalendarEvent,
  changes: { date: string; time: string; fee?: number; topic?: string; studentId?: number },
  scope: RecurringScope,
  prep: FutureChange | null
) {
  if (scope === "one" || !prep || !ev.plan_id) return;

  const oldWeekday = (new Date(`${ev.lesson_date}T00:00:00`).getDay() + 6) % 7;
  const newWeekday = (new Date(`${changes.date}T00:00:00`).getDay() + 6) % 7;
  const dayShift = newWeekday - oldWeekday; // gün farkı, aynı hafta içinde kaydırma

  const extra: Record<string, any> = { lesson_time: changes.time, weekday: newWeekday, parent_plan_id: ev.plan_id };
  if (changes.fee !== undefined) extra.fee = changes.fee;
  if (changes.topic !== undefined) extra.note = changes.topic;
  if (changes.studentId !== undefined) extra.student_id = changes.studentId;

  const ids = prep.rows.map((r) => r.id);
  if (dayShift === 0) {
    // Gün değişmiyor: hepsi tek istekte güncellenir.
    if (ids.length) await sb.from("planned").update(extra).in("id", ids);
  } else {
    // Her satırın tarihi farklı; istekler aynı anda gönderilir (tek tek
    // beklemek işlemi saniyelerce uzatıyordu).
    const results = await Promise.all(
      prep.rows.map((r) =>
        sb
          .from("planned")
          .update({ ...extra, lesson_date: toISODate(addDays(new Date(`${r.lesson_date}T00:00:00`), dayShift)) })
          .eq("id", r.id)
      )
    );
    const failed = results.find((x) => x.error);
    if (failed?.error) throw failed.error;
  }

  // İşlem sırasında üretim işi yine de eski desene (eski gün + eski saat)
  // ders eklediyse temizle: bizim taşıdıklarımız dışında, bu seriye bağlı,
  // henüz yapılmamış ve eski desendeki satırlar.
  if (dayShift !== 0 || changes.time !== ev.lesson_time) {
    const { data: leftovers } = await sb
      .from("planned")
      .select("id, lesson_date")
      .eq("parent_plan_id", ev.plan_id)
      .eq("status", "planned")
      .is("materialized_lesson_id", null)
      .eq("lesson_time", ev.lesson_time)
      .gte("lesson_date", ev.lesson_date);
    const moved = new Set(ids);
    const stray = (leftovers || []).filter(
      (r: any) => !moved.has(r.id) && (new Date(`${r.lesson_date}T00:00:00`).getDay() + 6) % 7 === oldWeekday
    );
    if (stray.length) await sb.from("planned").delete().in("id", stray.map((r: any) => r.id));
  }

  // Düzenlenen ders, bu tarihten itibaren serinin yeni deseni olur
  // (duraklatılan seri de burada yeniden açılır).
  await sb.from("planned").update({
    recurring: true,
    parent_plan_id: null,
    weekday: newWeekday,
    recurrence_end: prep.originalEnd,
  }).eq("id", ev.plan_id);
}

/** Serinin "çapa" (master) kaydı, TEK BAŞINA (scope="one") başka bir
 *  tarihe taşınmak/düzenlenmek istendiğinde çağrılır. Master'ın kendi
 *  satırını doğrudan değiştirmek, serinin gelecekteki otomatik üretim
 *  desenini de bozardı (bkz. gerçek bug). Bunun yerine:
 *  1) Yeni tarih/saat için bağımsız, tekrarsız TEK bir kayıt oluşturulur.
 *  2) Serinin "çapa" görevi, zaten var olan bir sonraki tekrara devredilir
 *     (ya da yoksa, eski master satırı bir hafta ileri kaydırılır).
 *  Böylece diğer tüm haftalar eski gün/saatinde değişmeden devam eder.
 */
async function detachSingleFromMaster(
  sb: SupabaseClient,
  ev: CalendarEvent,
  changes: { date: string; time: string; fee?: number; topic?: string; studentId?: number }
) {
  const masterId = ev.plan_id!;

  await sb.from("planned").insert({
    student_id: changes.studentId ?? ev.student_id,
    lesson_date: changes.date,
    lesson_time: changes.time,
    fee: changes.fee ?? ev.fee,
    note: changes.topic ?? ev.topic,
    recurring: false,
    weekday: null,
    recurrence_end: null,
    status: "planned",
    group_id: ev.group_id ?? null,
  });

  const { data: nextChild } = await sb
    .from("planned")
    .select("id")
    .eq("parent_plan_id", masterId)
    .eq("status", "planned")
    .gt("lesson_date", ev.lesson_date)
    .order("lesson_date", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (nextChild) {
    const { data: masterRow } = await sb
      .from("planned")
      .select("weekday, recurrence_end")
      .eq("id", masterId)
      .single();
    await sb
      .from("planned")
      .update({ recurring: true, parent_plan_id: null, weekday: masterRow?.weekday, recurrence_end: masterRow?.recurrence_end })
      .eq("id", (nextChild as any).id);
    await sb.from("planned").delete().eq("id", masterId);
  } else {
    const nextDate = toISODate(addDays(new Date(`${ev.lesson_date}T00:00:00`), 7));
    await sb.from("planned").update({ lesson_date: nextDate }).eq("id", masterId);
  }
}

/** Serinin sıradan bir tekrarı (master değil), TEK BAŞINA (scope="one")
 *  başka bir tarihe taşındığında çağrılır. O tarihe ait satırın kendisi
 *  yeni tarihe taşınır (bu fonksiyon dışında yapılır); ama boşalan ESKİ
 *  tarihte görünmez bir "iz" (tombstone, status="skipped") bırakılır.
 *  Bu olmazsa, arkaplandaki otomatik üretim işi (ensureRecurringInstances)
 *  o tarihte artık hiç kayıt kalmadığını sanıp haftayı YENİDEN oluşturur —
 *  taşıdığın ders bir süre sonra eski gününe "kendiliğinden geri dönmüş"
 *  gibi görünür. Bu iz, takvimde/raporlarda hiç görünmez, sadece bu
 *  yanlış yeniden-oluşturmayı engeller.
 */
async function leaveTombstone(sb: SupabaseClient, ev: CalendarEvent, newDate: string) {
  if (!ev.parent_plan_id || newDate === ev.lesson_date) return;
  await sb.from("planned").insert({
    student_id: ev.student_id,
    lesson_date: ev.lesson_date,
    lesson_time: ev.lesson_time,
    fee: 0,
    note: "",
    recurring: false,
    weekday: null,
    recurrence_end: null,
    parent_plan_id: ev.parent_plan_id,
    status: "skipped",
  });
}

export async function saveEvent(
  sb: SupabaseClient,
  ev: CalendarEvent,
  updated: { studentId: number; date: string; time: string; fee: number; topic: string },
  scope: RecurringScope
) {
  // Özel durum: düzenlenen ders serinin ÇAPA (master) kaydıysa ve sadece bu
  // ders taşınıyorsa, master'ın kendi satırını değiştirmek yerine deseni
  // koruyacak şekilde devret.
  if (scope === "one" && ev.recurring && ev.plan_id && !ev.lesson_id) {
    await detachSingleFromMaster(sb, ev, {
      date: updated.date,
      time: updated.time,
      fee: updated.fee,
      topic: updated.topic,
      studentId: updated.studentId,
    });
    return;
  }

  const prep = scope === "future" ? await beginFutureChange(sb, ev) : null;

  if (ev.lesson_id) {
    await sb
      .from("lessons")
      .update({ student_id: updated.studentId, lesson_date: updated.date, lesson_time: updated.time, topic: updated.topic, fee: updated.fee })
      .eq("id", ev.lesson_id);
  }
  if (ev.plan_id) {
    await sb
      .from("planned")
      .update({
        student_id: updated.studentId,
        lesson_date: updated.date,
        lesson_time: updated.time,
        fee: updated.fee,
        note: updated.topic,
        // Seri taşınıyorsa gün bilgisi de hemen güncellenir (eski günle kalırsa üretim işi eski güne ders ekler)
        ...(scope === "future" ? { weekday: (new Date(`${updated.date}T00:00:00`).getDay() + 6) % 7 } : {}),
      })
      .eq("id", ev.plan_id);
    if (scope === "one") await leaveTombstone(sb, ev, updated.date);
  }
  await propagateRecurringChange(
    sb,
    ev,
    { date: updated.date, time: updated.time, fee: updated.fee, topic: updated.topic, studentId: updated.studentId },
    scope,
    prep
  );
}

export async function deleteEvent(sb: SupabaseClient, ev: CalendarEvent, scope: RecurringScope) {
  if (scope === "one") {
    if (ev.recurring && ev.plan_id && !ev.lesson_id) {
      // Bu, serinin ÇAPA (master) kaydı: sadece bunu silmek tüm gelecekteki
      // deseni de yok ederdi. Görevi var olan bir sonraki tekrara devret,
      // sonra bu satırı sil (bkz. detachSingleFromMaster'daki aynı mantık).
      const masterId = ev.plan_id;
      const { data: nextChild } = await sb
        .from("planned")
        .select("id")
        .eq("parent_plan_id", masterId)
        .eq("status", "planned")
        .gt("lesson_date", ev.lesson_date)
        .order("lesson_date", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (nextChild) {
        const { data: masterRow } = await sb.from("planned").select("weekday, recurrence_end").eq("id", masterId).single();
        await sb
          .from("planned")
          .update({ recurring: true, parent_plan_id: null, weekday: masterRow?.weekday, recurrence_end: masterRow?.recurrence_end })
          .eq("id", (nextChild as any).id);
      }
      await sb.from("planned").delete().eq("id", masterId);
      return;
    }

    if (ev.lesson_id) await sb.from("lessons").delete().eq("id", ev.lesson_id);
    if (ev.plan_id) {
      if (ev.parent_plan_id) {
        // Serinin sıradan bir tekrarı: tamamen silmek yerine görünmez bir
        // "iz" (status="skipped") bırak. Yoksa arkaplandaki otomatik üretim
        // işi bu tarihte artık hiç kayıt kalmadığını sanıp dersi
        // kendiliğinden GERİ EKLER — sildiğin ders bir süre sonra
        // "kendiliğinden geri gelmiş" gibi görünür.
        await sb.from("planned").update({ status: "skipped", fee: 0, note: "", materialized_lesson_id: null }).eq("id", ev.plan_id);
      } else {
        // Bağımsız/tek seferlik ders: kimse bu tarihi beklemiyor, güvenle silinebilir.
        await sb.from("planned").delete().eq("id", ev.plan_id);
      }
    }
    return;
  }

  // "future": bu ders ve ondan sonraki (henüz yapılmamış olsun olmasın,
  // bu tarihten itibaren olan) tüm tekrarları sil.
  const masterId = ev.parent_plan_id || ev.plan_id;
  if (!masterId) return;

  // Eski deseni, satırları silmeden ÖNCE bu tarihten önce durdur; öncesindeki
  // (henüz gerçekleşmemiş) dersler etkilenmesin. Önce yapılmazsa arkaplan
  // üretim işi silinen haftaları hemen geri ekleyebiliyordu.
  await capSeriesBefore(sb, ev);

  const { data: linked } = await sb
    .from("planned")
    .select("id, materialized_lesson_id, lesson_date")
    .or(`id.eq.${masterId},parent_plan_id.eq.${masterId}`)
    .gte("lesson_date", ev.lesson_date);

  for (const r of linked || []) {
    if ((r as any).materialized_lesson_id) await sb.from("lessons").delete().eq("id", (r as any).materialized_lesson_id);
  }
  const ids = (linked || []).map((r: any) => r.id);
  if (ids.length) await sb.from("planned").delete().in("id", ids);
}

export async function moveCalendarItem(sb: SupabaseClient, ev: CalendarEvent, newDate: string, newTime: string, scope: RecurringScope) {
  // Özel durum: taşınan ders serinin ÇAPA (master) kaydıysa ve sadece bu
  // ders taşınıyorsa, master'ın kendi satırını değiştirmek yerine deseni
  // koruyacak şekilde devret (bkz. saveEvent'teki aynı mantık).
  if (scope === "one" && ev.recurring && ev.plan_id && !ev.lesson_id) {
    await detachSingleFromMaster(sb, ev, { date: newDate, time: newTime });
    return;
  }

  const prep = scope === "future" ? await beginFutureChange(sb, ev) : null;

  const weekday = (new Date(`${newDate}T00:00:00`).getDay() + 6) % 7;
  const isFuture = new Date(`${newDate}T${newTime}:00`) > new Date();

  if (ev.lesson_id && isFuture) {
    // Geçmişte yapılmış ders → gelecekteki bir tarihe taşındı:
    // lessons kaydını sil, plan'ı "planned" durumuna döndür
    await sb.from("lessons").delete().eq("id", ev.lesson_id);
    if (ev.plan_id) {
      await sb.from("planned")
        .update({ lesson_date: newDate, lesson_time: newTime, weekday, status: "planned", materialized_lesson_id: null })
        .eq("id", ev.plan_id);
      if (scope === "one") await leaveTombstone(sb, ev, newDate);
    }
  } else {
    if (ev.lesson_id) {
      await sb.from("lessons").update({ lesson_date: newDate, lesson_time: newTime }).eq("id", ev.lesson_id);
    }
    if (ev.plan_id) {
      await sb.from("planned").update({ lesson_date: newDate, lesson_time: newTime, weekday }).eq("id", ev.plan_id);
      if (scope === "one") await leaveTombstone(sb, ev, newDate);
    }
  }

  await propagateRecurringChange(sb, ev, { date: newDate, time: newTime }, scope, prep);
}

// ============ DERSLER / RAPORLAR listesi ============

export type LessonRow = {
  row_type: "lesson" | "planned";
  row_id: number;
  student_id?: number;
  lesson_date: string;
  lesson_time: string;
  topic: string;
  fee: number;
  paid: boolean;
  name: string;
  school: string;
  subject: string;
  /** Grup dersi kimliği (tekil derslerde null). */
  group_id: string | null;
  /** Grup dersinde aynı derse katılan diğer öğrenci(ler)in adı. */
  group_with: string | null;
};

/** "Durum" (yapıldı/planlandı) ile "Ödeme" (ödendi/ödenmedi) birbirinden
 *  bağımsızdır: bir ders henüz yapılmamış olsa bile veli peşin ödemiş
 *  olabilir, bu yüzden planned satırları da artık kendi paid alanını taşır. */
export async function getLessonRows(
  sb: SupabaseClient,
  monthText: string,
  studentId: number | null,
  statusFilter: "Tümü" | "Yapıldı" | "Planlandı",
  paidFilter: "Tümü" | "Ödendi" | "Ödenmedi"
): Promise<LessonRow[]> {
  const rows: LessonRow[] = [];
  const { start, end } = monthRange(monthText);

  if (statusFilter !== "Planlandı") {
    let q = sb
      .from("lessons")
      .select("id,student_id,lesson_date,lesson_time,topic,fee,paid,group_id,students(name,school,subject)")
      .gte("lesson_date", start)
      .lt("lesson_date", end);
    if (studentId) q = q.eq("student_id", studentId);
    if (paidFilter === "Ödendi") q = q.eq("paid", true);
    if (paidFilter === "Ödenmedi") q = q.eq("paid", false);
    const { data, error } = await q;
    if (error) throw error;
    for (const r of data || []) {
      const s: any = (r as any).students;
      rows.push({ row_type: "lesson", row_id: r.id, student_id: (r as any).student_id, lesson_date: r.lesson_date, lesson_time: r.lesson_time, topic: r.topic || "", fee: r.fee, paid: r.paid, name: s?.name || "", school: s?.school || "", subject: s?.subject || "", group_id: (r as any).group_id ?? null, group_with: null });
    }
  }

  if (statusFilter !== "Yapıldı") {
    let q = sb
      .from("planned")
      .select("id,student_id,lesson_date,lesson_time,fee,note,paid,group_id,students(name,school,subject)")
      .gte("lesson_date", start)
      .lt("lesson_date", end)
      .is("materialized_lesson_id", null)
      .eq("status", "planned");
    if (studentId) q = q.eq("student_id", studentId);
    if (paidFilter === "Ödendi") q = q.eq("paid", true);
    if (paidFilter === "Ödenmedi") q = q.eq("paid", false);
    const { data, error } = await q;
    if (error) throw error;
    for (const r of data || []) {
      const s: any = (r as any).students;
      rows.push({ row_type: "planned", row_id: r.id, student_id: (r as any).student_id, lesson_date: r.lesson_date, lesson_time: r.lesson_time, topic: (r as any).note || "", fee: r.fee, paid: (r as any).paid || false, name: s?.name || "", school: s?.school || "", subject: s?.subject || "", group_id: (r as any).group_id ?? null, group_with: null });
    }
  }

  await fillGroupPartners(sb, rows);

  rows.sort((a, b) => (a.lesson_date + a.lesson_time + a.row_type).localeCompare(b.lesson_date + b.lesson_time + b.row_type));
  return rows;
}

/** Veli raporuna "önceki aylardan kalan" olarak eklenecek ilk ay. Daha eski
 *  aylarda gerçekte ödenmiş ama uygulamada işaretlenmemiş dersler olabileceği
 *  için onlar rapora karışmaz. */
export const CARRYOVER_FROM_MONTH = "2026-12";

/** Seçilen aydan ÖNCEKİ aylarda (CARRYOVER_FROM_MONTH'tan itibaren) yapılmış
 *  ama hâlâ ödenmemiş dersler: bir sonraki ayın veli raporuna eklenir. */
export async function getCarryoverRows(sb: SupabaseClient, studentId: number, monthText: string): Promise<LessonRow[]> {
  const { start } = monthRange(monthText);
  const from = monthRange(CARRYOVER_FROM_MONTH).start;
  if (start <= from) return [];
  const { data, error } = await sb
    .from("lessons")
    .select("id,student_id,lesson_date,lesson_time,topic,fee,paid,group_id,students(name,school,subject)")
    .eq("student_id", studentId)
    .eq("paid", false)
    .gte("lesson_date", from)
    .lt("lesson_date", start)
    .order("lesson_date")
    .order("lesson_time");
  if (error) throw error;
  const rows: LessonRow[] = (data || []).map((r: any) => ({
    row_type: "lesson",
    row_id: r.id,
    student_id: r.student_id,
    lesson_date: r.lesson_date,
    lesson_time: r.lesson_time,
    topic: r.topic || "",
    fee: r.fee,
    paid: false,
    name: r.students?.name || "",
    school: r.students?.school || "",
    subject: r.students?.subject || "",
    group_id: r.group_id ?? null,
    group_with: null,
  }));
  await fillGroupPartners(sb, rows);
  return rows;
}

/** Grup dersi satırlarına, aynı derse katılan diğer öğrencilerin adını
 *  ekler ("Demir ile"). Öğrenci filtresi açıkken partner satırları listede
 *  olmadığı için adlar ayrı bir sorguyla bulunur. */
async function fillGroupPartners(sb: SupabaseClient, rows: LessonRow[]) {
  const ids = Array.from(new Set(rows.map((r) => r.group_id).filter(Boolean))) as string[];
  if (ids.length === 0) return;
  const [{ data: pl }, { data: ls }] = await Promise.all([
    sb.from("planned").select("group_id,lesson_date,lesson_time,students(name)").in("group_id", ids).neq("status", "skipped"),
    sb.from("lessons").select("group_id,lesson_date,lesson_time,students(name)").in("group_id", ids),
  ]);
  const names = new Map<string, Set<string>>();
  for (const x of [...(pl || []), ...(ls || [])] as any[]) {
    const key = `${x.group_id}|${x.lesson_date}|${x.lesson_time}`;
    if (!names.has(key)) names.set(key, new Set());
    if (x.students?.name) names.get(key)!.add(x.students.name);
  }
  for (const r of rows) {
    if (!r.group_id) continue;
    const others = Array.from(names.get(`${r.group_id}|${r.lesson_date}|${r.lesson_time}`) || []).filter((n) => n !== r.name);
    r.group_with = others.length ? others.join(", ") : null;
  }
}

export async function updateLessonTopic(sb: SupabaseClient, lessonId: number, topic: string) {
  await sb.from("lessons").update({ topic }).eq("id", lessonId);
}

/** Henüz gerçekleşmemiş (planlı) bir dersin konu/not alanını günceller,
 *  böylece ay bitmeden veliye gönderilecek raporda görünebilir. */
export async function updatePlannedTopic(sb: SupabaseClient, plannedId: number, note: string) {
  await sb.from("planned").update({ note }).eq("id", plannedId);
}

export async function updateLessonPaid(sb: SupabaseClient, lessonId: number, paid: boolean) {
  await sb.from("lessons").update({ paid }).eq("id", lessonId);
}

/** Henüz yapılmamış (planlı) bir dersin peşin ödenip ödenmediğini işaretler.
 *  Ders zamanı gelip 'lessons' tablosuna aktarıldığında (materializeDue)
 *  bu peşin ödeme bilgisi yeni kayda aynen taşınır. */
export async function updatePlannedPaid(sb: SupabaseClient, plannedId: number, paid: boolean) {
  await sb.from("planned").update({ paid }).eq("id", plannedId);
}

export async function quickAddLesson(
  sb: SupabaseClient,
  params: { studentId: number; date: string; time: string; topic: string; fee: number; paid: boolean }
) {
  const { error } = await sb.from("lessons").insert({
    student_id: params.studentId,
    lesson_date: params.date,
    lesson_time: params.time,
    duration_min: DURATION_MIN,
    topic: params.topic,
    fee: params.fee,
    paid: params.paid,
    notes: "",
  });
  if (error) throw error;
}

// ============ AYLIK KAZANÇ GEÇMİŞİ ============

export type MonthlyEarning = { monthKey: string; total: number; count: number };

/** İlk plandan (uygulamanın gerçekten kullanılmaya başladığı aydan) bugüne
 *  kadar her ayın TAHMİNİ toplam gelirini (o ay için planlanan tüm derslerin
 *  toplam ücreti, yapılmış/yapılmamış fark etmeksizin) döner. Veri olmayan
 *  geçmiş aylar hiç gösterilmez; yeni aylar geldikçe liste otomatik uzar. */
export async function getMonthlyEarnings(sb: SupabaseClient): Promise<MonthlyEarning[]> {
  const today = new Date();
  const todayISO = toISODate(today);
  const currentMonthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  const { start: currentMonthStart, end: currentMonthEnd } = monthRange(currentMonthKey);

  // İlk dersin tarihini bul (başlangıç ayı için)
  const { data: firstLesson } = await sb.from("lessons").select("lesson_date").order("lesson_date", { ascending: true }).limit(1).maybeSingle();
  const { data: firstPlan } = await sb.from("planned").select("lesson_date").order("lesson_date", { ascending: true }).limit(1).maybeSingle();
  const firstDate = [firstLesson?.lesson_date, firstPlan?.lesson_date].filter(Boolean).sort()[0];

  let startYear = today.getFullYear();
  let startMonth = today.getMonth();
  if (firstDate) {
    const d = new Date(`${firstDate}T00:00:00`);
    startYear = d.getFullYear();
    startMonth = d.getMonth();
  }

  const startISO = toISODate(new Date(startYear, startMonth, 1));

  // Her ayın toplamı, Dashboard'daki "Tahmini Aylık Gelir" kartıyla AYNI
  // tanımla hesaplanır: o aydaki yapılan dersler (lessons) + henüz yapılana
  // dönüşmemiş planlı dersler. Eskiden grafik sadece bugünden sonraki
  // planları sayıyordu; arkaplan işi geçmiş saatteki dersleri "yapıldı"ya
  // çevirene kadar kart ile grafik birbirini tutmuyordu.
  const [{ data: lessonData, error: e1 }, { data: futureData, error: e2 }] = await Promise.all([
    sb.from("lessons").select("lesson_date, lesson_time, fee, group_id").gte("lesson_date", startISO).lt("lesson_date", currentMonthEnd),
    sb
      .from("planned")
      .select("lesson_date, lesson_time, fee, group_id")
      .gte("lesson_date", startISO)
      .lt("lesson_date", currentMonthEnd)
      .in("status", PENDING_STATUSES)
      .is("materialized_lesson_id", null),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;

  const totals = new Map<string, number>();
  const monthRows = new Map<string, { group_id?: string | null; lesson_date?: string; lesson_time?: string }[]>();
  const cursor = new Date(startYear, startMonth, 1);
  const endCursor = new Date(today.getFullYear(), today.getMonth(), 1);
  while (cursor <= endCursor) {
    const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`;
    totals.set(key, 0);
    monthRows.set(key, []);
    cursor.setMonth(cursor.getMonth() + 1);
  }
  for (const row of [...(lessonData || []), ...(futureData || [])]) {
    const key = row.lesson_date.slice(0, 7);
    if (!totals.has(key)) continue;
    totals.set(key, (totals.get(key) || 0) + (row.fee || 0));
    monthRows.get(key)!.push(row);
  }

  // Ders sayısı Dashboard'daki "Ders Sayısı" kartıyla aynı kurala göre:
  // grup dersi (aynı group_id + tarih + saat) tek ders sayılır.
  return Array.from(totals.entries()).map(([monthKey, total]) => ({
    monthKey,
    total,
    count: countLessons(monthRows.get(monthKey) || []),
  }));
}

// ============ ÖĞRENCİ DERS NOTLARI ============

export type StudentLessonNote = {
  id: number;
  lesson_date: string;
  lesson_time: string;
  topic: string;
  notes: string;
};

/** Bir öğrencinin geçmişte yapılmış derslerini (en eskiden en yeniye) döner. */
export async function getStudentLessonHistory(sb: SupabaseClient, studentId: number): Promise<StudentLessonNote[]> {
  const { data, error } = await sb
    .from("lessons")
    .select("id, lesson_date, lesson_time, topic, notes")
    .eq("student_id", studentId)
    .order("lesson_date", { ascending: true })
    .order("lesson_time", { ascending: true });
  if (error) throw error;
  return (data || []) as StudentLessonNote[];
}

export async function updateLessonNotes(sb: SupabaseClient, lessonId: number, notes: string) {
  const { error } = await sb.from("lessons").update({ notes }).eq("id", lessonId);
  if (error) throw error;
}

// ============ BEKLEYEN ÖDEMELER (veliden ücret istenen aylar) ============

/** Veli raporu kopyalanınca/indirilince çağrılır. Aynı öğrenci + ay için
 *  ilk istenme tarihi korunur (sonraki kopyalamalar kaydı değiştirmez). */
export async function markPaymentRequested(sb: SupabaseClient, studentId: number, month: string) {
  const { error } = await sb
    .from("payment_requests")
    .upsert({ student_id: studentId, month }, { onConflict: "user_id,student_id,month", ignoreDuplicates: true });
  if (error) throw error;
}


// ============ VELİ MESAJLARI ============

/** Ay sonu raporu listesi için: seçilen aydan ÖNCEKİ aylarda
 *  (CARRYOVER_FROM_MONTH'tan itibaren) yapılmış ama ödenmemiş dersler,
 *  tüm öğrenciler için tek sorguda. */
export async function getAllCarryoverRows(sb: SupabaseClient, monthText: string): Promise<LessonRow[]> {
  const { start } = monthRange(monthText);
  const from = monthRange(CARRYOVER_FROM_MONTH).start;
  if (start <= from) return [];
  const { data, error } = await sb
    .from("lessons")
    .select("id,student_id,lesson_date,lesson_time,topic,fee,paid,group_id,students(name,school,subject)")
    .eq("paid", false)
    .gte("lesson_date", from)
    .lt("lesson_date", start)
    .order("lesson_date")
    .order("lesson_time");
  if (error) throw error;
  const rows: LessonRow[] = (data || []).map((r: any) => ({
    row_type: "lesson",
    row_id: r.id,
    student_id: r.student_id,
    lesson_date: r.lesson_date,
    lesson_time: r.lesson_time,
    topic: r.topic || "",
    fee: r.fee,
    paid: false,
    name: r.students?.name || "",
    school: r.students?.school || "",
    subject: r.students?.subject || "",
    group_id: r.group_id ?? null,
    group_with: null,
  }));
  await fillGroupPartners(sb, rows);
  return rows;
}

/** O ay için veli raporu gönderilmiş (kopyalanmış/indirilmiş) öğrenciler. */
export async function getRequestedStudentIds(sb: SupabaseClient, month: string): Promise<Set<number>> {
  const { data, error } = await sb.from("payment_requests").select("student_id").eq("month", month);
  if (error) return new Set();
  return new Set((data || []).map((r: any) => r.student_id));
}

export type IbanSetting = { bank: string; holder: string; iban: string };

/** IBAN'dan boşlukları atar ve büyük harfe çevirir. */
export function normalizeIban(iban: string) {
  return iban.replace(/\s+/g, "").toUpperCase();
}

/** Temel kontrol: TR ile başlar, toplam 26 karakter (TR + 24 rakam). */
export function isValidIban(iban: string) {
  return /^TR\d{24}$/.test(normalizeIban(iban));
}

/** Oturumdaki kullanıcının kayıtlı IBAN'ları (app_settings.ibans).
 *  Satır yoksa boş dizi döner; okuma hatasında hata fırlatır. */
export async function getIbans(sb: SupabaseClient): Promise<IbanSetting[]> {
  const { data: u, error: authError } = await sb.auth.getUser();
  if (authError) throw authError;
  if (!u.user) throw new Error("Oturum bulunamadı, lütfen yeniden giriş yap");
  const { data, error } = await sb.from("app_settings").select("ibans").eq("user_id", u.user.id).maybeSingle();
  if (error) throw error;
  const list = Array.isArray(data?.ibans) ? (data!.ibans as any[]) : [];
  return list
    .filter((x) => x && typeof x.iban === "string")
    .map((x) => ({ bank: String(x.bank || ""), holder: String(x.holder || ""), iban: normalizeIban(x.iban) }));
}

/** IBAN listesini kaydeder (satır yoksa oluşturur, varsa ibans alanını günceller). */
export async function saveIbans(sb: SupabaseClient, ibans: IbanSetting[]) {
  const { data: u, error: authError } = await sb.auth.getUser();
  if (authError) throw authError;
  if (!u.user) throw new Error("Oturum bulunamadı, lütfen yeniden giriş yap");
  const { error } = await sb
    .from("app_settings")
    .upsert({ user_id: u.user.id, ibans, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) throw error;
}
