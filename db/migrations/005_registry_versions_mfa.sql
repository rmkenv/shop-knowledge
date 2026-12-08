-- Asset registry, per-clip audio, procedure version history, audit log, and two-step sign-in. Run once, after 004.
create table if not exists assets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default nullif(current_setting('app.org_id', true), '')::uuid references orgs,
  tag text not null, name text, location text, category text,
  aliases text[] not null default '{}',
  created_at timestamptz default now()
);
create unique index if not exists assets_org_tag on assets (org_id, lower(tag));
alter table facts add column if not exists asset_id uuid references assets on delete set null;

create table if not exists turn_audio (
  id bigserial primary key,
  org_id uuid not null default nullif(current_setting('app.org_id', true), '')::uuid references orgs,
  turn_id bigint not null references turns on delete cascade,
  seq int not null default 0, path text not null, mime text, bytes int,
  created_at timestamptz default now()
);
create index if not exists turn_audio_turn on turn_audio (turn_id, seq);
insert into turn_audio (org_id, turn_id, seq, path)
  select t.org_id, t.id, 0, t.audio_path from turns t
  where t.audio_path is not null and not exists (select 1 from turn_audio a where a.turn_id = t.id);

create table if not exists sop_versions (
  id bigserial primary key,
  org_id uuid not null default nullif(current_setting('app.org_id', true), '')::uuid references orgs,
  sop_id bigint not null references sops on delete cascade,
  version int not null, markdown text not null, status text not null,
  action text not null, actor text,
  created_at timestamptz default now()
);
create index if not exists sop_versions_sop on sop_versions (sop_id, id);
insert into sop_versions (org_id, sop_id, version, markdown, status, action, actor)
  select s.org_id, s.id, coalesce(s.version, 1), s.markdown, s.status, 'imported', null from sops s
  where not exists (select 1 from sop_versions v where v.sop_id = s.id);

create table if not exists audit_log (
  id bigserial primary key,
  org_id uuid not null default nullif(current_setting('app.org_id', true), '')::uuid references orgs,
  actor_id bigint, actor_name text, action text not null, target text, detail jsonb,
  created_at timestamptz default now()
);
create index if not exists audit_log_org_time on audit_log (org_id, id desc);

alter table users add column if not exists mfa_secret text;
alter table users add column if not exists mfa_enabled boolean not null default false;
alter table users add column if not exists mfa_last_step bigint;

do $$
declare t text;
begin
  foreach t in array array['assets','turn_audio','sop_versions','audit_log'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists tenant on %I', t);
    execute format('create policy tenant on %I using (org_id = nullif(current_setting(''app.org_id'', true), '''')::uuid) with check (org_id = nullif(current_setting(''app.org_id'', true), '''')::uuid)', t);
  end loop;
end $$;
grant select, insert, update, delete on assets, turn_audio to kc_app;
-- History tables are append-only for the app role.
grant select, insert on sop_versions, audit_log to kc_app;
grant usage, select on all sequences in schema public to kc_app;
