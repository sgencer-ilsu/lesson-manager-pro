-- Grup dersi desteği.
-- Bir grup dersi, aynı tarih/saatte her öğrenci için ayrı bir kayıt olarak
-- tutulur (her öğrenci kendi ücretini öder: varsayılan 3.500 TL). Bu kayıtlar
-- ortak bir group_id ile birbirine bağlanır; takvimde tek kart ("Kerem-Demir"),
-- ders sayılarında tek ders olarak görünür.
--
-- ÖNEMLİ: Bu SQL, grup dersi kodunu içeren sürüm yayına alınmadan ÖNCE
-- Supabase > SQL Editor'de çalıştırılmalıdır. Tekrar çalıştırılabilir.

alter table planned add column if not exists group_id uuid;
alter table lessons add column if not exists group_id uuid;

create index if not exists idx_planned_group on planned(group_id) where group_id is not null;
create index if not exists idx_lessons_group on lessons(group_id) where group_id is not null;
