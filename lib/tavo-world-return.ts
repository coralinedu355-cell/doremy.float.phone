/**
 * Float -> Tavo Memory Gallery v1.9.52: ONE manually reviewed private chat.
 * This module only exports a local JSON; it never writes Tavo or uploads a file.
 */
import { loadChatContacts, loadChatMessages, loadChatSessions } from "./chat-storage";
import { loadCharacters } from "./character-storage";
import { resolveSessionCharacterIdentity } from "./character-id-contract";
import { loadWorldBridgeSettings, loadWorldBridgeSnapshot } from "./tavo-world-bridge";
import type { ChatMessage } from "./chat-storage";

export const FLOAT_OUTBOX_FORMAT = "float-tavo-outbox-v1";
type PlainMessage = {
  id: string; seq: number; role: "user" | "assistant"; sender: string;
  content: string; message_type: "text"; payload: Record<string, never>;
  date: string; time: string;
};

export type ReturnCandidate = { id: string; label: string; characterId: string; tavoName: string };
export type ReturnPreview = { messages: ChatMessage[]; sourceCount: number };

function hash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) h = Math.imul(h ^ input.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

export function listTavoReturnCandidates(): ReturnCandidate[] {
  const snap = loadWorldBridgeSnapshot();
  if (!snap) return [];
  const settings = loadWorldBridgeSettings();
  const actors = loadCharacters();
  const actorIds = new Set(actors.map(x => x.id));
  const contacts = loadChatContacts();
  return loadChatSessions().filter(s => !s.isGroup && !s.isSpectator).flatMap(s => {
    const id = resolveSessionCharacterIdentity(s, contacts, actorIds);
    const name = id ? settings.bindings[id] : "";
    const actor = id ? actors.find(x => x.id === id) : undefined;
    return id && name && actor
      ? [{ id: s.id, label: `${actor.name}（Tavo: ${name}）`, characterId: id, tavoName: name }]
      : [];
  });
}

export function readTavoReturnPreview(sessionId: string, count: number): ReturnPreview {
  const candidate = listTavoReturnCandidates().find(x => x.id === sessionId);
  if (!candidate) throw new Error("当前私聊没有有效的 Tavo 人物绑定。");
  const source = loadChatMessages(sessionId).filter(m =>
    (m.role === "user" || m.role === "assistant") &&
    m.status !== "sending" && m.status !== "failed" && m.status !== "rejected" &&
    !m.isRetracted && typeof m.content === "string" && !!m.content.trim() &&
    !m.mediaType && m.content.trim().length < 8000
  );
  return { messages: source.slice(-Math.max(2, Math.min(10, count))), sourceCount: source.length };
}

function normalizeStoryTime(raw: string): string {
  const value = raw.trim().replace(/\//g, "-");
  if (!/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2})?$/.test(value)) {
    throw new Error("请填写剧情时间 YYYY-MM-DD HH:MM（不能使用现实时间代替）。");
  }
  const [date, time] = value.split(/\s+/);
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7)), d = Number(date.slice(8, 10));
  const h = Number(time.slice(0, 2)), min = Number(time.slice(3, 5));
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || h > 23 || min > 59) {
    throw new Error("剧情日期或时间不合法。");
  }
  return `${date} ${time.slice(0, 5)}`;
}

export function buildTavoReturnPackage(args: {
  sessionId: string;
  storyTime: string;
  eventSummary: string;
  count: number;
  userReviewed: boolean;
}): Record<string, unknown> {
  if (!args.userReviewed) throw new Error("必须确认这段对话确实发生，而且摘要没有编造事实。");
  const snapshot = loadWorldBridgeSnapshot();
  if (!snapshot) throw new Error("请先导入 Tavo 世界快照。");
  const candidate = listTavoReturnCandidates().find(x => x.id === args.sessionId);
  if (!candidate) throw new Error("找不到绑定的 Float 私聊。");
  const storyTime = normalizeStoryTime(args.storyTime);
  const summary = args.eventSummary.trim();
  if (summary.length < 8 || summary.length > 1200) {
    throw new Error("请填写 8～1200 字的实际聊天事件摘要（玩家审核），不支持自动编造。");
  }
  const { messages } = readTavoReturnPreview(args.sessionId, args.count);
  if (!messages.some(m => m.role === "user") || !messages.some(m => m.role === "assistant")) {
    throw new Error("需要至少一条玩家消息与一条已发送的角色回复。");
  }
  const [date, time] = storyTime.split(" ");
  // Source sequence is stable across later exports; NEVER reset to 1 for each
  // batch, or Gallery may reject a newer tail as older than its last one.
  const sourceHistory = loadChatMessages(args.sessionId);
  const positionById = new Map(sourceHistory.map((m, index) => [m.id, index + 1]));
  const mapped: PlainMessage[] = messages.map(m => ({
    id: "float:" + m.id,
    seq: positionById.get(m.id) ?? 0,
    role: m.role as "user" | "assistant",
    sender: m.role === "user" ? "user" : candidate.tavoName,
    content: m.content.trim().slice(0, 2500),
    message_type: "text",
    payload: {},
    date,
    time,
  }));
  const fingerprint = hash([
    snapshot.chatId, args.sessionId, mapped.map(x => x.id).join("|"), summary, storyTime,
  ].join("::"));
  const batchId = "float_" + snapshot.chatId + "_" + fingerprint;
  const eventId = batchId + "_event1";
  // Manual summary represents an NPC's *confirmed participation* in a real
  // private WeChat conversation. The review remains on the Float side.
  const event = {
    event_id: eventId,
    category: "npc_event",
    summary,
    story_time: storyTime,
    participants: ["user", candidate.tavoName],
    source_platform: "Float · 微信私聊",
  };
  const conversationId = "float:" + snapshot.chatId + ":" + args.sessionId;
  const continuity = {
    schema_version: 1,
    recent_chats: [{
      conversation_id: conversationId,
      conversation_type: "private",
      name: candidate.tavoName,
      members: [],
      tail_hash: hash(JSON.stringify(mapped)),
      updated_story_time: storyTime,
      window_minutes: 180,
      messages: mapped,
    }],
    rhythm_sources: [],
  };
  return {
    format: FLOAT_OUTBOX_FORMAT,
    version: 1,
    chatId: snapshot.chatId,
    source: "float",
    exportedAt: new Date().toISOString(),
    eventSummary: summary,
    boundNpc: candidate.tavoName,
    sourceSessionId: args.sessionId,
    batch: {
      batch_id: batchId,
      status: "pending",
      created_at: Date.now(),
      story_time: storyTime,
      source: "float-world-bridge",
      event_ids: [eventId],
      events: [event],
      continuity,
      place_records: [],
    },
  };
}
