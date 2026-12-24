-- Veliden ücret istendiği an (veli raporu ilk kez kopyalandığında/indirildiğinde)
-- öğrenci + ay için bir kayıt tutulur. Dashboard'daki "Bekleyen ödemeler"
-- listesi bu kayıtlardan beslenir: ay değişse bile, o ayın dersleri
-- "ödendi" işaretlenene kadar listede kalır.
create table if not exists payment_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  student_id bigint not null references students(id) on delete cascade,
  month text not null, -- YYYY-MM
  requested_at timestamptz not null default now(),
  unique (user_id, student_id, month)
);

alter table payment_requests enable row level security;

drop policy if exists "payment_requests_owner_select" on payment_requests;
drop policy if exists "payment_requests_owner_insert" on payment_requests;
drop policy if exists "payment_requests_owner_update" on payment_requests;
drop policy if exists "payment_requests_owner_delete" on payment_requests;
create policy "payment_requests_owner_select" on payment_requests for select using (auth.uid() = user_id);
create policy "payment_requests_owner_insert" on payment_requests for insert with check (auth.uid() = user_id);
create policy "payment_requests_owner_update" on payment_requests for update using (auth.uid() = user_id);
create policy "payment_requests_owner_delete" on payment_requests for delete using (auth.uid() = user_id);

notify pgrst, 'reload schema';
