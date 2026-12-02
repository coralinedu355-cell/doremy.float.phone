"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { downloadFile } from "@/lib/download-utils";
import { TavoWorldCloudSender } from "./tavo-world-cloud-sender";
import { loadWorldBridgeSnapshot } from "@/lib/tavo-world-bridge";
import {
  buildTavoReturnPackage, listTavoReturnCandidates, readTavoReturnPreview,
  type ReturnCandidate,
} from "@/lib/tavo-world-return";
import type { ChatMessage } from "@/lib/chat-storage";

const field: CSSProperties = {
  display: "block", width: "100%", boxSizing: "border-box", borderRadius: 11,
  padding: "10px 12px", background: "var(--bg-card, rgba(127,127,127,.08))",
  border: "1px solid rgba(130,130,130,.25)", color: "inherit", fontSize: 13,
};
const button: CSSProperties = { ...field, width: "auto", cursor: "pointer", padding: "10px 15px" };
const help: CSSProperties = { fontSize: 12, lineHeight: 1.7, opacity: .72 };
const border: CSSProperties = { padding: 15, border: "1px solid rgba(128,128,128,.18)", borderRadius: 16 };

export function TavoWorldReturnSettings() {
  const [candidates, setCandidates] = useState<ReturnCandidate[]>([]);
  const [sessionId, setSessionId] = useState("");
  const [count, setCount] = useState(4);
  const [storyTime, setStoryTime] = useState("");
  const [summary, setSummary] = useState("");
  const [approved, setApproved] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function refresh() {
    const next = listTavoReturnCandidates();
    setCandidates(next);
    setSessionId(s => next.some(x => x.id === s) ? s : (next[0]?.id || ""));
    const snapshot = loadWorldBridgeSnapshot();
    setStoryTime(t => t || (typeof snapshot?.bridge.story_time === "string" ? snapshot.bridge.story_time.slice(0, 16) : ""));
  }

  useEffect(() => { refresh(); }, []);
  useEffect(() => {
    if (!sessionId) { setMessages([]); return; }
    try { setMessages(readTavoReturnPreview(sessionId, count).messages); }
    catch { setMessages([]); }
  }, [sessionId, count]);
  const selected = candidates.find(x => x.id === sessionId);

  async function exportOnce() {
    setError(""); setNotice("");
    try {
      const packet = buildTavoReturnPackage({
        sessionId, count, storyTime, eventSummary: summary, userReviewed: approved,
      });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const fileName = `Float_To_Tavo_chat${packet.chatId}_${stamp}.json`;
      await downloadFile(
        new Blob([JSON.stringify(packet, null, 2)], { type: "application/json" }),
        fileName,
      );
      setNotice("已发起文件导出；请在 iPhone 分享/文件 App 中确认真的保存成功，再通过隔空投送交给 Mac。当前尚未向 Tavo 发送任何数据。");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "导出失败。"); }
  }

  return (
    <section style={{ ...border, display: "grid", gap: 11 }}>
      <div style={{ fontWeight: 650, fontSize: 16 }}>📤 Float → Tavo｜单轮回传测试</div>
      <p style={help}>v0.2 实验入口。只导出当前选中私聊的少量文本消息及一条<strong>经你确认</strong>的事件摘要。不会自动发送，也不会修改 Tavo 数据。</p>

      <label style={{ fontSize: 12 }}>绑定的 Float 私聊
        <select style={{ ...field, marginTop: 6 }} value={sessionId}
          onChange={e => { setSessionId(e.target.value); setApproved(false); }}>
          {!candidates.length && <option value="">暂无可用私聊；先绑定人物并建立私聊</option>}
          {candidates.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
      </label>
      <label style={{ fontSize: 12 }}>导出最近几条消息
        <select style={{ ...field, marginTop: 6 }} value={count}
          onChange={e => { setCount(Number(e.target.value)); setApproved(false); }}>
          {[2, 4, 6, 8, 10].map(n => <option key={n} value={n}>最近 {n} 条文本消息</option>)}
        </select>
      </label>
      <details>
        <summary style={{ fontSize: 13, cursor: "pointer" }}>核对待导出原文（{messages.length} 条）</summary>
        <div style={{ fontSize: 12, padding: 10, maxHeight: 230, overflowY: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.7 }}>
          {messages.map(m => (
            <div key={m.id} style={{ padding: "6px 0", borderBottom: "1px solid rgba(125,125,125,.12)" }}>
              <b>{m.role === "user" ? "玩家" : selected?.tavoName || "NPC"}：</b>{m.content.slice(0, 600)}{m.content.length > 600 ? "…（预览省略）" : ""}
            </div>
          ))}
        </div>
      </details>
      <label style={{ fontSize: 12 }}>剧情时间（不是现实时间）
        <input style={{ ...field, marginTop: 6 }} placeholder="2027-03-08 09:25" value={storyTime} onChange={e => setStoryTime(e.target.value)} />
      </label>
      <p style={help}>默认取快照剧情时间，仅供参考。若这轮微信发生得更晚，请改成实际剧情时间。原文记录没有独立剧情时钟，测试版以你填的时间标注这一批消息。</p>
      <label style={{ fontSize: 12 }}>本次实际发生的事件摘要（仅一条）
        <textarea style={{ ...field, marginTop: 6, minHeight: 90, resize: "vertical" }}
          value={summary} onChange={e => { setSummary(e.target.value); setApproved(false); }}
          placeholder={selected ? `描述你和${selected.tavoName}刚才真的聊了什么；没有重要新事实就可以暂不正式归档。` : "请先选择私聊"} />
      </label>
      <label style={{ display: "flex", alignItems: "flex-start", gap: 9, fontSize: 12, lineHeight: 1.7 }}>
        <input type="checkbox" checked={approved} onChange={e => setApproved(e.target.checked)} />
        <span>我已核对聊天原文、NPC 人物及剧情时间；摘要只描述真实发生的对话，不把角色猜测或预演当成事实。</span>
      </label>
      <button type="button" style={button}
        disabled={!selected || !messages.length || !approved || summary.trim().length < 8}
        onClick={() => void exportOnce()}>导出单轮回传 JSON</button>
      {error && <div role="alert" style={{ color: "#b44", fontSize: 12 }}>⚠ {error}</div>}
      {notice && <div role="status" style={help}>{notice}</div>}
      <TavoWorldCloudSender sessionId={sessionId} count={count} storyTime={storyTime} summary={summary} approved={approved} />
      <p style={help}>文件会包含选中私聊的真实文字内容，请勿公开上传。下一步 Mac 可通过专用 MCP 交接器把它追加到记忆回廊原有的手机 Outbox，并通过回执验证。**仅导出文件不算同步成功。**</p>
    </section>
  );
}
