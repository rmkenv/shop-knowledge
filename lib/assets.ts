import type { Q } from "./db";

// Every fact that names an asset, with the registry entry it was matched to (if any) and the status of the procedure it ended up in.
export const assetFacts = (db: Q) => db`
  select f.asset_tag, f.asset_id, a.tag registry_tag, a.name registry_name, a.location registry_location,
    f.type, f.task, f.content, f.confidence, e.name employee, s.started_at, s.id session_id,
    coalesce((select p.status from sops p where f.id = any(p.source_fact_ids) order by (p.status = 'approved') desc limit 1), 'no procedure') procedure_status
  from facts f join sessions s on s.id = f.session_id join employees e on e.id = s.employee_id
  left join assets a on a.id = f.asset_id
  where f.asset_tag is not null and btrim(f.asset_tag) <> ''
  order by lower(coalesce(a.tag, btrim(f.asset_tag))), s.started_at, f.id`;
