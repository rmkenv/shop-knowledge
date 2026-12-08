import type { Q } from "./db";

// Append-only record of who did what. Pass the same `db` as the action so both commit or neither does.
export const audit = (db: Q, who: { id?: number; name?: string } | null, action: string, target?: string | number | null, detail?: Record<string, unknown>) =>
  db`insert into audit_log (actor_id, actor_name, action, target, detail) values (${who?.id ?? null}, ${who?.name ?? null}, ${action}, ${target == null ? null : String(target)}, ${detail ? JSON.stringify(detail) : null}::jsonb)`;

// Snapshots a procedure as it stands now. Called after every change, so the history is complete and never edited.
export const recordVersion = (db: Q, sopId: number, action: string, actor?: string | null) =>
  db`insert into sop_versions (sop_id, version, markdown, status, action, actor)
     select id, coalesce(version, 1), markdown, status, ${action}, ${actor ?? null} from sops where id = ${sopId}`;
