-- =====================================================================
-- RLS (Row Level Security) DENETİMİ VE DÜZELTMESİ
-- =====================================================================
-- Bu dosya OTOMATİK ÇALIŞMAZ. Supabase Dashboard > SQL Editor'de elle,
-- bölüm bölüm çalıştırılmak içindir.
--
-- Neden gerekli: Tarayıcıya giden kodda Supabase "anon" anahtarı her zaman
-- bulunur (Supabase böyle tasarlanmıştır). Verileri koruyan şey bu anahtarın
-- gizli olması DEĞİL, her tabloda RLS'nin açık olması ve politikaların
-- herkesi yalnızca kendi satırlarıyla sınırlamasıdır.
--
-- students, planned, lessons tabloları supabase/schema.sql ile RLS'li
-- oluşturulmuştur. student_monthly_fees ve google_tokens ise repoda tanımlı
-- değildir (Supabase'de elle oluşturulmuş), durumları bu dosyadaki
-- sorgularla kontrol edilmelidir.


-- ---------------------------------------------------------------------
-- BÖLÜM 1 — KONTROL (salt okunur, hiçbir şeyi değiştirmez)
-- ---------------------------------------------------------------------

-- 1a) public şemasındaki TÜM tablolar ve RLS açık mı?
--     rls_acik = false olan her satır sorundur.
select c.relname                as tablo,
       c.relrowsecurity         as rls_acik,
       c.relforcerowsecurity    as rls_zorunlu
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relname;

-- 1b) Tüm politikalar. "qual" (USING) ve "with_check" sütunlarında
--     auth.uid() = user_id benzeri bir kısıt olmalı. "true" yazan ya da
--     roles içinde "anon" olan bir politika veriyi herkese açar.
select tablename as tablo, policyname as politika, cmd as islem,
       roles, permissive, qual as using_kosulu, with_check
from pg_policies
where schemaname = 'public'
order by tablename, cmd;

-- 1c) Elle oluşturulmuş iki tablonun sütunları (Bölüm 2'deki SQL,
--     google_tokens.user_id'nin uuid olduğunu varsayar; burada kontrol et).
select table_name as tablo, column_name as sutun, data_type as tip
from information_schema.columns
where table_schema = 'public'
  and table_name in ('google_tokens', 'student_monthly_fees')
order by table_name, ordinal_position;


-- ---------------------------------------------------------------------
-- BÖLÜM 2 — DÜZELTME (google_tokens ve student_monthly_fees)
-- ---------------------------------------------------------------------
-- Tekrar çalıştırılabilir (idempotent). Bu iki tablodaki MEVCUT TÜM
-- politikaları siler ve yerine yalnızca sahibine izin veren politikalar
-- koyar. (Mevcut gevşek bir "herkese izin ver" politikası kalırsa, yeni
-- politikalar onu kısıtlayamaz; Postgres'te izin veren politikalar VEYA
-- ile birleşir. Bu yüzden önce temizlik yapılır.)
--
-- Uygulamanın Google bağlantısı ve aylık ücret özelliği bu politikalarla
-- aynen çalışmaya devam eder: kod bu tablolara zaten yalnızca giriş yapmış
-- kullanıcının kendi oturumuyla erişir.

begin;

-- Mevcut politikaları temizle
do $$
declare pol record;
begin
  for pol in
    select tablename, policyname from pg_policies
    where schemaname = 'public' and tablename in ('google_tokens', 'student_monthly_fees')
  loop
    execute format('drop policy %I on public.%I', pol.policyname, pol.tablename);
  end loop;
end $$;

-- google_tokens: her kullanıcı yalnızca kendi Google yenileme anahtarını
-- görebilir/yazabilir/silebilir.
alter table public.google_tokens enable row level security;

create policy "google_tokens_owner_select" on public.google_tokens
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "google_tokens_owner_insert" on public.google_tokens
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "google_tokens_owner_update" on public.google_tokens
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "google_tokens_owner_delete" on public.google_tokens
  for delete to authenticated using ((select auth.uid()) = user_id);

-- student_monthly_fees: kod bu tabloya user_id yazmıyor; bu yüzden sahiplik
-- satırın bağlı olduğu öğrenci üzerinden kontrol edilir (öğrenci kullanıcıya
-- aitse aylık ücret kaydı da ona aittir).
alter table public.student_monthly_fees enable row level security;

create policy "student_monthly_fees_owner_select" on public.student_monthly_fees
  for select to authenticated using (
    exists (select 1 from public.students s where s.id = student_id and s.user_id = (select auth.uid()))
  );
create policy "student_monthly_fees_owner_insert" on public.student_monthly_fees
  for insert to authenticated with check (
    exists (select 1 from public.students s where s.id = student_id and s.user_id = (select auth.uid()))
  );
create policy "student_monthly_fees_owner_update" on public.student_monthly_fees
  for update to authenticated
  using (
    exists (select 1 from public.students s where s.id = student_id and s.user_id = (select auth.uid()))
  )
  with check (
    exists (select 1 from public.students s where s.id = student_id and s.user_id = (select auth.uid()))
  );
create policy "student_monthly_fees_owner_delete" on public.student_monthly_fees
  for delete to authenticated using (
    exists (select 1 from public.students s where s.id = student_id and s.user_id = (select auth.uid()))
  );

commit;


-- ---------------------------------------------------------------------
-- BÖLÜM 3 — İSTEĞE BAĞLI EK KORUMA
-- ---------------------------------------------------------------------
-- Uygulama giriş yapmadan (anon rolüyle) hiçbir tabloya erişmez. RLS zaten
-- anon'a satır göstermez; ama ikinci bir kilit olarak anon rolünün bu
-- tablolardaki yetkileri tamamen kaldırılabilir. Uygulamanın çalışmasını
-- etkilemez. İstersen yorum işaretlerini kaldırıp çalıştır.
--
-- revoke all on table public.students, public.planned, public.lessons,
--   public.student_monthly_fees, public.google_tokens from anon;


-- ---------------------------------------------------------------------
-- BÖLÜM 4 — DÜZELTMEDEN SONRA TEKRAR KONTROL
-- ---------------------------------------------------------------------
-- Bölüm 1a ve 1b'yi yeniden çalıştır: tüm tablolarda rls_acik = true olmalı,
-- politikaların hepsi roles = {authenticated} ve auth.uid() kısıtlı olmalı.
