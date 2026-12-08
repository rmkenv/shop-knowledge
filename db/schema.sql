create table employees (id uuid primary key default gen_random_uuid(), name text not null, role text, department text, years_of_service int, retirement_date date, consent_at timestamptz not null);
create table sessions (id uuid primary key default gen_random_uuid(), employee_id uuid references employees, topic text, status text default 'active', started_at timestamptz default now(), ended_at timestamptz, audio_url text);
create table turns (id bigserial primary key, session_id uuid references sessions on delete cascade, speaker text check (speaker in ('interviewer','employee')), text text not null, edited boolean default false, created_at timestamptz default now());
create table facts (id bigserial primary key, session_id uuid references sessions on delete cascade, turn_id bigint references turns, type text, task text, asset_tag text, content text, confidence real, review_status text default 'pending');
create table sops (id bigserial primary key, session_id uuid references sessions on delete cascade, task text, markdown text, source_fact_ids bigint[], version int default 1, approver text, status text default 'draft', unique (session_id, task));
create table users (id bigserial primary key, name text not null, role text not null check (role in ('interviewer','supervisor','crew')), password_hash text not null, created_at timestamptz default now());
create unique index users_name_lower on users (lower(name));
alter table sessions add column created_by bigint references users on delete set null;
alter table sessions add column carry_over text;
alter table turns add column audio_path text;
alter table sops add column approved_at timestamptz;
alter table sops add column edited_by text;

-- Multi-tenancy. Run once, after 002, as the same database user the app connects with
-- (the Neon SQL editor is fine). Existing data moves into an org with slug 'default'.

create table if not exists orgs (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
  name text not null,
  status text not null default 'active' check (status in ('active','suspended')),
  settings jsonb not null default '{}',
  created_at timestamptz default now()
);
insert into orgs (slug, name) values ('default', 'Default organization') on conflict (slug) do nothing;

alter table users add column if not exists must_change_password boolean not null default false;

-- Every tenant table gets org_id. It defaults from the per-request setting, and the policy
-- below refuses any row whose org_id doesn't match, so a route can't write into another org.
do $$
declare t text;
begin
  foreach t in array array['users','employees','sessions','turns','facts','sops'] loop
    execute format('alter table %I add column if not exists org_id uuid references orgs', t);
    execute format('update %I set org_id = (select id from orgs where slug = ''default'') where org_id is null', t);
    execute format('alter table %I alter column org_id set not null', t);
    execute format('alter table %I alter column org_id set default nullif(current_setting(''app.org_id'', true), '''')::uuid', t);
    execute format('create index if not exists %I on %I (org_id)', t || '_org_idx', t);
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists tenant on %I', t);
    execute format('create policy tenant on %I using (org_id = nullif(current_setting(''app.org_id'', true), '''')::uuid) with check (org_id = nullif(current_setting(''app.org_id'', true), '''')::uuid)', t);
  end loop;
end $$;

-- Names are unique within an org, not across all of them.
drop index if exists users_name_lower;
create unique index if not exists users_org_name_lower on users (org_id, lower(name));

-- The app runs each request as this role, which is subject to the policies above.
-- (Owners and Neon's default roles bypass row-level security, so the app switches role per request.)
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'kc_app') then create role kc_app nologin; end if;
end $$;
grant kc_app to current_user;
grant usage on schema public to kc_app;
grant select, insert, update, delete on users, employees, sessions, turns, facts, sops to kc_app;
grant select on orgs to kc_app;
grant usage, select on all sequences in schema public to kc_app;

-- Token metering (for a monthly cap per org) and failed sign-in tracking (for lockout). Run once, after 003.
create table if not exists usage (
  id bigserial primary key,
  org_id uuid not null default nullif(current_setting('app.org_id', true), '')::uuid references orgs,
  kind text not null, model text,
  input_tokens int not null default 0, output_tokens int not null default 0,
  created_at timestamptz default now()
);
create index if not exists usage_org_month on usage (org_id, created_at);
create table if not exists login_failures (
  id bigserial primary key,
  org_id uuid not null default nullif(current_setting('app.org_id', true), '')::uuid references orgs,
  name_key text not null, ip text not null,
  created_at timestamptz default now()
);
create index if not exists login_failures_org_time on login_failures (org_id, created_at);

do $$
declare t text;
begin
  foreach t in array array['usage','login_failures'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists tenant on %I', t);
    execute format('create policy tenant on %I using (org_id = nullif(current_setting(''app.org_id'', true), '''')::uuid) with check (org_id = nullif(current_setting(''app.org_id'', true), '''')::uuid)', t);
  end loop;
end $$;
grant select, insert on usage to kc_app;
grant select, insert, delete on login_failures to kc_app;
grant usage, select on all sequences in schema public to kc_app;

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
