/**
 * World Bridge v0.3 encrypted cloud channel.
 * A locally stored 256-bit capability authenticates requests and derives an AES-GCM key.
 * Raw chat text never enters the Netlify endpoint; only sealed ciphertext does.
 */
import { isKvHydrated, kvGet, kvSetAsync } from "./kv-db";

const PAIR_KEY = "float_tavo_world_mailbox_pair_v1";
export const MAILBOX_API_PATH = "/api/tavo-world-mailbox";
export type MailboxEnvelope = { version: 1; alg: "AES-GCM"; iv: string; data: string };
export type MailboxReceipt = { id: string; status: "consumed" | "error"; updatedAt: string };

export function validPairingKey(key: string): boolean {
  return /^[a-f0-9]{64}$/.test(key);
}

export function generatePairingKey(): string {
  const data = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(data, b => b.toString(16).padStart(2, "0")).join("");
}

export function loadPairingKey(): string {
  if (typeof window === "undefined" || !isKvHydrated()) return "";
  const v = kvGet(PAIR_KEY) || "";
  return validPairingKey(v) ? v : "";
}

export async function savePairingKey(key: string): Promise<void> {
  if (!isKvHydrated()) throw new Error("本地数据库尚未完成加载。");
  if (!validPairingKey(key)) throw new Error("配对密钥必须是 64 位十六进制字符。");
  await kvSetAsync(PAIR_KEY, key);
}

function base64url(input: Uint8Array): string {
  let binary = "";
  for (const byte of input) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function aesKey(secret: string): Promise<CryptoKey> {
  const material = new TextEncoder().encode("float-tavo-world-aes-v1:" + secret);
  const hash = await crypto.subtle.digest("SHA-256", material);
  return crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function pairingAuthDigest(secret: string): Promise<string> {
  if (!validPairingKey(secret)) throw new Error("配对密钥无效。");
  // The cloud receives ONLY this one-way authentication digest.
  // The AES key is independently domain-separated and stays on devices.
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("float-tavo-world-auth-v1:" + secret));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function sealForMailbox(secret: string, payload: unknown): Promise<MailboxEnvelope> {
  if (!validPairingKey(secret)) throw new Error("配对密钥无效。");
  if (!crypto?.subtle) throw new Error("当前网页不支持安全加密，需要 HTTPS。");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  if (plaintext.byteLength > 44_000) throw new Error("单批次超过 44 KB。请减少选择的气泡。");
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(secret), plaintext);
  return { version: 1, alg: "AES-GCM", iv: base64url(iv), data: base64url(new Uint8Array(data)) };
}

async function callMailbox(secret: string, action: string, options: { method?: "GET" | "POST"; id?: string; payload?: unknown } = {}) {
  if (!validPairingKey(secret)) throw new Error("请先生成并保存有效的配对密钥。");
  const url = new URL(MAILBOX_API_PATH, location.origin);
  if (options.method !== "POST") {
    url.searchParams.set("action", action);
    if (options.id) url.searchParams.set("id", options.id);
  }
  const resp = await fetch(url, {
    method: options.method || "GET",
    headers: {
      "Authorization": "Bearer " + (await pairingAuthDigest(secret)),
      ...(options.method === "POST" ? { "Content-Type": "application/json" } : {}),
    },
    body: options.method === "POST" ? JSON.stringify({ action, id: options.id, ...(options.payload as object || {}) }) : undefined,
    cache: "no-store",
  });
  const value = await resp.json().catch(() => ({})) as Record<string, unknown>;
  if (!resp.ok || value.ok !== true) {
    const reason = typeof value.error === "string" ? value.error : "HTTP " + resp.status;
    throw new Error("云端信箱请求失败：" + reason);
  }
  return value;
}

export async function testTavoMailbox(secret: string): Promise<void> {
  await callMailbox(secret, "health");
}
export async function sendTavoMailbox(secret: string, packet: Record<string, unknown>): Promise<{ id: string; existing: boolean }> {
  const batch = packet.batch as Record<string, unknown> | undefined;
  const id = typeof batch?.batch_id === "string" ? batch.batch_id : "";
  if (!/^float_[0-9]{1,12}_[a-z0-9]{4,40}$/.test(id)) throw new Error("回传批次 ID 不合法。");
  const encrypted = await sealForMailbox(secret, packet);
  const response = await callMailbox(secret, "put", { method: "POST", id, payload: { envelope: encrypted } });
  return { id, existing: response.existing === true };
}
export async function getTavoMailboxReceipt(secret: string, id: string): Promise<MailboxReceipt | null> {
  if (!id) return null;
  try {
    const response = await callMailbox(secret, "receipt", { id });
    const receipt = response.receipt;
    return receipt && typeof receipt === "object" ? receipt as MailboxReceipt : null;
  } catch (error) {
    if (error instanceof Error && error.message.includes("not_found")) return null;
    throw error;
  }
}
