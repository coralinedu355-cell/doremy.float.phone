import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Minimal safe runtime probe for Preview #2.
 * No module imports from the mailbox, no storage, no secrets or IDs exposed.
 * Returns success if the Netlify Next.js function can start and respond.
 */
export async function GET() {
  return NextResponse.json(
    { ok: true, service: "world-bridge-runtime", version: 1 },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
