import { createHash } from "node:crypto";
import {
  addStakeholder,
  parseStakeholderPatch,
  removeStakeholder,
  setEventDisabled,
  updateStakeholder,
} from "@/lib/catalogDb";
import { requestUser } from "@/lib/auth";
import { readCatalog } from "@/lib/catalogSource";
import { STAKEHOLDER_ROLES, type StakeholderRole } from "@/lib/model";

/**
 * Who made a change, for the audit log: the signed-in user. Without one (tests) this is a short
 * hash of the SESSION cookie (never the cookie itself): stable per login, not reversible.
 */
export function actorFromRequest(req: Request): string {
  const user = requestUser(req);
  if (user) return user.username || user.userId;
  const cookie = req.headers.get("cookie") ?? "";
  const session = /(?:^|;\s*)SESSION=([^;]+)/.exec(cookie)?.[1];
  if (!session) return "anonymous";
  return `session:${createHash("sha256").update(session).digest("hex").slice(0, 12)}`;
}

const readOnly = () => Response.json({ error: "Catalog is read-only (no database configured)" }, { status: 503 });
const bad = (error: string) => Response.json({ error }, { status: 400 });
const missing = () => Response.json({ error: "Not found" }, { status: 404 });

async function body(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

function decodeParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function catalogRoutes({ sql }: { sql: Bun.SQL | null }) {
  return {
    "/api/catalog": {
      GET: async () => Response.json(await readCatalog()),
    },
    "/api/catalog/:repo/events/:eventName": {
      PATCH: async (req: Request & { params: { repo: string; eventName: string } }) => {
        if (!sql) return readOnly();
        const input = (await body(req)) as { disabled?: unknown } | null;
        if (!input || typeof input.disabled !== "boolean") return bad("disabled must be a boolean");
        const found = await setEventDisabled(
          sql,
          decodeParam(req.params.repo),
          decodeParam(req.params.eventName),
          input.disabled,
          actorFromRequest(req),
        );
        return found ? Response.json({ disabled: input.disabled }) : missing();
      },
    },
    "/api/catalog/:repo/stakeholders": {
      POST: async (req: Request & { params: { repo: string } }) => {
        if (!sql) return readOnly();
        const patch = parseStakeholderPatch(await body(req));
        if (typeof patch === "string") return bad(patch);
        const role = patch.role;
        if (!role || !STAKEHOLDER_ROLES.includes(role as StakeholderRole)) return bad("role is required");
        const created = await addStakeholder(sql, req.params.repo, { ...patch, role }, actorFromRequest(req));
        return created ? Response.json(created, { status: 201 }) : missing();
      },
    },
    "/api/catalog/:repo/stakeholders/:id": {
      PATCH: async (req: Request & { params: { repo: string; id: string } }) => {
        if (!sql) return readOnly();
        const id = Number(req.params.id);
        if (!Number.isInteger(id)) return bad("id must be an integer");
        const patch = parseStakeholderPatch(await body(req));
        if (typeof patch === "string") return bad(patch);
        const updated = await updateStakeholder(sql, req.params.repo, id, patch, actorFromRequest(req));
        return updated ? Response.json(updated) : missing();
      },
      DELETE: async (req: Request & { params: { repo: string; id: string } }) => {
        if (!sql) return readOnly();
        const id = Number(req.params.id);
        if (!Number.isInteger(id)) return bad("id must be an integer");
        return (await removeStakeholder(sql, req.params.repo, id, actorFromRequest(req)))
          ? new Response(null, { status: 204 })
          : missing();
      },
    },
  };
}
