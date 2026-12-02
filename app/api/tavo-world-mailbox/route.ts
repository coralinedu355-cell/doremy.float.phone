// v0.4: the experimental Netlify Blobs transport has been retired.
// The independent Cloudflare Worker now owns the mailbox.
import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";
function retired() {
  return NextResponse.json({ ok: false, error: "netlify_mailbox_retired_use_cloudflare" }, {status: 410, headers: {"Cache-Control": "no-store"}});
}
export function GET() { return retired(); }
export function POST() { return retired(); }
export function OPTIONS() { return retired(); }
