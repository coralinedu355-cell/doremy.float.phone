/**
 * World Bridge v0.3 — experimental *deploy-isolated* encrypted mailbox.
 * No account DB / service-role key / MCP exposed to the browser.
 *
 * Netlify Blobs getDeployStore keeps Preview data away from production.
 * Server sees encrypted envelopes only; a 256-bit secret is the mailbox capability.
 * Production or non-Netlify hosting is intentionally disabled in this prototype.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STORE = "float-tavo-world-bridge-preview-v1";
const MAX_BODY = 96000;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Cache-Control": "no-store",
};
type Sealed = { version: 1; alg: "AES-GCM"; iv: string; data: string };
type Stored = { id: string; uploadedAt: string; envelope: Sealed };
const json = (obj: unknown, status = 200) => NextResponse.json(obj, { status, headers: CORS });

function authorization(req: Request): string | null {
  // The server knows only a domain-separated AUTH digest, never the AES key.
  const configured = (process.env.WORLD_BRIDGE_PAIR_AUTH_DIGEST || "").trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(configured)) return null;
  const auth = req.headers.get("authorization")?.trim() ?? "";
  const match = /^Bearer ([a-f0-9]{64})$/.exec(auth);
  if (!match) return null;
  const raw = Buffer.from(match[1], "hex");
  if (raw.length !== 32 || raw.every(b => b === 0)) return null;
  // The bearer is SHA-256(auth-domain + private pair key), NOT the secret.
  // Authorization digest is stored in the Netlify server environment.
  if (!timingSafeEqual(raw, Buffer.from(configured, "hex"))) return null;
  return createHash("sha256").update("float-tavo-bridge-namespace-v1:").update(raw).digest("hex");
}

function validId(id: unknown): id is string {
  return typeof id === "string" && /^float_[0-9]{1,12}_[a-z0-9]{4,40}$/.test(id);
}

function validSealed(x: unknown): x is Sealed {
  if (!x || typeof x !== "object") return false;
  const s = x as Partial<Sealed>;
  return s.version === 1 && s.alg === "AES-GCM"
    && typeof s.iv === "string" && /^[A-Za-z0-9_-]{16}$/.test(s.iv)
    && typeof s.data === "string" && s.data.length >= 24 && s.data.length <= 70000
    && /^[A-Za-z0-9_-]+$/.test(s.data);
}

function previewHost(request: NextRequest): boolean {
  // CONTEXT and DEPLOY_ID are not guaranteed in Netlify function runtime.
  // Require the explicit Deploy Preview hostname and keep data deploy-scoped.
  const hostname = request.nextUrl.hostname.toLowerCase();
  const site = (process.env.SITE_NAME || "doremy-float-phone-omu9").toLowerCase();
  return /^deploy-preview-[0-9]+--/.test(hostname)
    && hostname.endsWith("--" + site + ".netlify.app");
}
async function store() {
  // Load the SDK inside the request boundary, so import/initialization errors
  // become diagnostic JSON instead of killing the whole SSR function.
  const { getDeployStore } = await import("@netlify/blobs");
  return getDeployStore(STORE);
}
function storageError(error: unknown): string {
  const name = error instanceof Error ? error.name : "UnknownError";
  const code = (error && typeof error === "object" && "code" in error)
    ? String((error as { code?: unknown }).code) : "";
  // Only log/return safe error CLASS + code. Never dump secret, URL or payload.
  console.error("[world-mailbox] Blob failure", { name, code });
  if (name === "MissingBlobsEnvironmentError") return "blobs_context_missing";
  if (code === "MODULE_NOT_FOUND" || code === "ERR_MODULE_NOT_FOUND") return "blobs_module_missing";
  return "blobs_access_failed";
}
function scoped(prefix: string, id: string, type: "batch" | "receipt"): string {
  return `${prefix}/${type}/${id}`;
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function GET(request: NextRequest) {
  if (!previewHost(request)) return json({ ok: false, error: "preview_host_required" }, 403);
  if (!/^[a-f0-9]{64}$/.test((process.env.WORLD_BRIDGE_PAIR_AUTH_DIGEST || "").trim().toLowerCase())) {
    return json({ ok: false, error: "server_pairing_not_configured" }, 503);
  }
  const identity = authorization(request);
  if (!identity) return json({ ok: false, error: "pairing_required" }, 401);
  const action = request.nextUrl.searchParams.get("action") ?? "health";
  try {
    const blobs = await store();
    if (action === "health") {
      // Verify actual access rather than merely constructing a lazy storage client.
      await blobs.list({ prefix: identity + "/batch/" });
      return json({ ok: true, service: "float-tavo-world-mailbox", version: 1, deployIsolated: true, storage: "reachable" });
    }
    if (action === "list") {
      const list = await blobs.list({ prefix: identity + "/batch/" });
      const rows = list.blobs.slice(0, 30).map(x => x.key.slice((identity + "/batch/").length))
        .filter(validId);
      return json({ ok: true, ids: rows });
    }
    const id = request.nextUrl.searchParams.get("id");
    if (!validId(id)) return json({ ok: false, error: "invalid_id" }, 400);
    if (action === "item") {
      const item = await blobs.get(scoped(identity, id, "batch"), { type: "json" }) as Stored | null;
      return item ? json({ ok: true, item }) : json({ ok: false, error: "not_found" }, 404);
    }
    if (action === "receipt") {
      const receipt = await blobs.get(scoped(identity, id, "receipt"), { type: "json" });
      return receipt ? json({ ok: true, receipt }) : json({ ok: false, error: "not_found" }, 404);
    }
    return json({ ok: false, error: "unknown_action" }, 400);
  } catch (error) {
    return json({ ok: false, error: storageError(error) }, 503);
  }
}

export async function POST(request: NextRequest) {
  if (!previewHost(request)) return json({ ok: false, error: "preview_host_required" }, 403);
  if (!/^[a-f0-9]{64}$/.test((process.env.WORLD_BRIDGE_PAIR_AUTH_DIGEST || "").trim().toLowerCase())) {
    return json({ ok: false, error: "server_pairing_not_configured" }, 503);
  }
  const identity = authorization(request);
  if (!identity) return json({ ok: false, error: "pairing_required" }, 401);
  const size = Number(request.headers.get("content-length") ?? 0);
  if (size > MAX_BODY) return json({ ok: false, error: "payload_too_large" }, 413);
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ ok: false, error: "payload_too_large" }, 413);
  let body: Record<string, unknown>;
  try {
    const obj: unknown = JSON.parse(text);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new Error("json");
    body = obj as Record<string, unknown>;
  } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const action = body.action;
  const id = body.id;
  if (!validId(id)) return json({ ok: false, error: "invalid_id" }, 400);
  try {
    const blobs = await store();
    if (action === "put") {
      if (!validSealed(body.envelope)) return json({ ok: false, error: "invalid_envelope" }, 400);
      const key = scoped(identity, id, "batch");
      const exists = await blobs.get(key);
      if (exists) return json({ ok: true, id, existing: true });
      await blobs.setJSON(key, {
        id,
        uploadedAt: new Date().toISOString(),
        envelope: body.envelope,
      } satisfies Stored);
      return json({ ok: true, id, existing: false });
    }
    if (action === "ack") {
      const status = body.status;
      if (status !== "consumed" && status !== "error") return json({ ok: false, error: "invalid_status" }, 400);
      const original = await blobs.get(scoped(identity, id, "batch"));
      if (!original) return json({ ok: false, error: "not_found" }, 404);
      await blobs.setJSON(scoped(identity, id, "receipt"), {
        id, status, updatedAt: new Date().toISOString(),
      });
      return json({ ok: true, id, status });
    }
    return json({ ok: false, error: "unknown_action" }, 400);
  } catch (error) {
    return json({ ok: false, error: storageError(error) }, 503);
  }
}
