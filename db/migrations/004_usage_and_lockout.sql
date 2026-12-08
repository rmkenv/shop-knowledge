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
