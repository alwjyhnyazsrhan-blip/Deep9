-- ============================================================================
-- ملوك الأعماق (Kings of the Depths) - Supabase PostgreSQL Database Schema
-- ============================================================================

-- 1. جدول اللاعبين والمستخدمين (Users / Players)
create table if not exists users (
  id text primary key,
  name text,
  email text,
  avatar text,
  gold bigint default 1000,
  gems bigint default 50,
  level int default 1,
  tribe_id text,
  data jsonb default '{}'::jsonb,
  updated_at timestamp with time zone default timezone('utc'::text, now())
);

-- 2. جدول القبائل / التحالفات (Tribes / Clans)
create table if not exists tribes (
  id text primary key,
  name text,
  leader_id text,
  badge text,
  description text,
  members jsonb default '[]'::jsonb,
  requests jsonb default '[]'::jsonb,
  data jsonb default '{}'::jsonb,
  updated_at timestamp with time zone default timezone('utc'::text, now())
);

-- 3. جدول الدردشة والشات العالمي (Chats - id as text to support Firestore string IDs)
create table if not exists chats (
  id text primary key,
  user_id text,
  user_name text,
  user_avatar text,
  message text,
  channel text default 'global',
  created_at timestamp with time zone default timezone('utc'::text, now())
);

-- 4. جدول الأحداث الهجومية وسجل الحرب والإشعارات والموارد (Harbor Events / Attacks)
create table if not exists harbor_events (
  id text primary key,
  type text,
  attacker_id text,
  target_id text,
  data jsonb default '{}'::jsonb,
  created_at timestamp with time zone default timezone('utc'::text, now())
);

-- ============================================================================
-- صلاحيات الوصول لـ Supabase (Grants & Permissions for anon / authenticated)
-- ============================================================================

grant usage on schema public to anon, authenticated;
grant all privileges on all tables in schema public to anon, authenticated;
grant all privileges on all sequences in schema public to anon, authenticated;

alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;

-- ============================================================================
-- تفعيل سياسات الأمان والوصول العام (Row Level Security & Policies)
-- ============================================================================

alter table users enable row level security;
alter table tribes enable row level security;
alter table chats enable row level security;
alter table harbor_events enable row level security;

drop policy if exists "Allow all access to users" on users;
drop policy if exists "Allow all access to tribes" on tribes;
drop policy if exists "Allow all access to chats" on chats;
drop policy if exists "Allow all access to harbor_events" on harbor_events;

create policy "Allow all access to users" on users for all using (true) with check (true);
create policy "Allow all access to tribes" on tribes for all using (true) with check (true);
create policy "Allow all access to chats" on chats for all using (true) with check (true);
create policy "Allow all access to harbor_events" on harbor_events for all using (true) with check (true);

-- ============================================================================
-- تفعيل التحديثات اللحظية عبر Supabase Realtime (Realtime Publication)
-- ============================================================================

alter publication supabase_realtime add table users;
alter publication supabase_realtime add table tribes;
alter publication supabase_realtime add table chats;
alter publication supabase_realtime add table harbor_events;
