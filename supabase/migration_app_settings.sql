-- Uygulama ayarları (şimdilik: veli mesajlarına eklenen IBAN'lar).
-- Her kullanıcı için tek satır; sadece kendi satırını görebilir/değiştirebilir.
create table if not exists public.app_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  ibans jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;

drop policy if exists "app_settings_own" on public.app_settings;
create policy "app_settings_own" on public.app_settings
  for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

notify pgrst, 'reload schema';
