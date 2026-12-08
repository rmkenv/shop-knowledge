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
