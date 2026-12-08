-- Run once on an existing database (new installs get this from schema.sql).
create table if not exists users (id bigserial primary key, name text not null, role text not null check (role in ('interviewer','supervisor','crew')), password_hash text not null, created_at timestamptz default now());
create unique index if not exists users_name_lower on users (lower(name));
alter table sessions add column if not exists created_by bigint references users on delete set null;
alter table sessions add column if not exists carry_over text;
alter table turns add column if not exists audio_path text;
alter table sops add column if not exists approved_at timestamptz;
alter table sops add column if not exists edited_by text;
