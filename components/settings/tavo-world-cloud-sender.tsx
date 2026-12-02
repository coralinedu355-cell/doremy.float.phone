"use client";

import { useEffect, useState, type CSSProperties } from "react";
import {
  generatePairingKey, getTavoMailboxReceipt, loadPairingKey,
  MAILBOX_ENDPOINT, pairingAuthDigest, savePairingKey, sendTavoMailbox, testTavoMailbox,
  loadLastMailboxId, saveLastMailboxId,
} from "@/lib/tavo-world-mailbox";
import { buildTavoReturnPackage } from "@/lib/tavo-world-return";

type Props = {
  sessionId: string; count: number; storyTime: string; summary: string; approved: boolean;
};
const base: CSSProperties = {
  border: "1px solid rgba(130,130,130,.25)", borderRadius: 11,
  background: "var(--bg-card, rgba(127,127,127,.08))", color: "inherit",
  padding: "10px 12px", fontSize: 13,
};
const btn: CSSProperties = { ...base, cursor: "pointer" };
const note: CSSProperties = { fontSize: 12, opacity: .7, lineHeight: 1.65 };

export function TavoWorldCloudSender({ sessionId, count, storyTime, summary, approved }: Props) {
  const [key, setKey] = useState("");
  const [serverDigest, setServerDigest] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [lastId, setLastId] = useState("");
  const [receipt, setReceipt] = useState("");
  const [showKey, setShowKey] = useState(false);
  const api = MAILBOX_ENDPOINT;
  useEffect(() => { setKey(loadPairingKey()); setLastId(loadLastMailboxId()); }, []);
  useEffect(() => {
    if (!key) { setServerDigest(""); return; }
    void pairingAuthDigest(key).then(setServerDigest).catch(() => setServerDigest(""));
  }, [key]);
  async function prepareKey() {
    setError("");
    if (key && !window.confirm("替换配对密钥后，旧的云端待收批次将无法通过新密钥领取。确定要重新生成吗？")) return;
    try {
      const created = generatePairingKey();
      await savePairingKey(created); setKey(created); setShowKey(true); setLastId(""); setReceipt("");
      setNotice("已生成新密钥，仅保存在本机。请在 Tavo 云桥插件中填写相同密钥。");
    } catch (e) { setError(e instanceof Error ? e.message : "生成失败"); }
  }
  async function check() {
    setBusy(true); setError(""); setNotice("");
    try { await testTavoMailbox(key); setNotice("Cloudflare R2 云端信箱已连接（鉴权与存储读取通过）。"); }
    catch (e) { setError(e instanceof Error ? e.message : "连接失败"); }
    finally { setBusy(false); }
  }
  async function send() {
    setBusy(true); setError(""); setNotice("");
    try {
      const packet = buildTavoReturnPackage({ sessionId, count, storyTime, eventSummary: summary, userReviewed: approved });
      const result = await sendTavoMailbox(key, packet);
      setLastId(result.id);
      setReceipt(result.consumed ? "consumed · 已消费" : "");
      await saveLastMailboxId(result.id).catch(() => {});
      setNotice(result.consumed ? "该批次已消费，不会再次投递。" : result.existing
        ? "此 batchId 已存于信箱，未重复覆盖；到 Tavo 云桥领取即可。"
        : "加密投递成功！Tavo 仍未收到。现在切回 Tavo，手动领取该批次。");
    } catch (e) { setError(e instanceof Error ? e.message : "投递失败"); }
    finally { setBusy(false); }
  }
  async function checkReceipt() {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await getTavoMailboxReceipt(key, lastId);
      setReceipt(result ? `${result.status} · ${result.updatedAt}` : "尚未收到 Tavo 回执");
    } catch (e) { setError(e instanceof Error ? e.message : "查询失败"); }
    finally { setBusy(false); }
  }
  return (
    <section style={{ padding: 15, borderRadius: 16, border: "1px solid rgba(128,128,128,.2)", display: "grid", gap: 11 }}>
      <b style={{ fontSize: 16 }}>☁️ 云端信箱｜v0.4 Cloudflare</b>
      <p style={note}>这次可省去聊天 JSON 和 Mac MCP：Float 用 AES-GCM 在本机加密单轮消息，投递到独立 Cloudflare Worker 的私有 R2 信箱。Tavo 云桥插件再手动领取并写入原有记忆回廊 Outbox。仅投递不代表已归档。</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" style={btn} disabled={busy} onClick={() => void prepareKey()}>
          {key ? "重新生成配对密钥" : "生成专属配对密钥"}
        </button>
        <button type="button" style={btn} disabled={busy || !key} onClick={() => setShowKey(!showKey)}>
          {showKey ? "隐藏密钥" : "显示密钥"}
        </button>
      </div>
      {showKey && key && (
        <div style={{ display: "grid", gap: 7 }}>
          <label style={note}>配对密钥（私人信息！仅填入 Tavo 云桥）</label>
          <input style={{ ...base, width: "100%", boxSizing: "border-box", fontSize: 11 }}
            value={key} readOnly aria-label="配对密钥" />
          <button type="button" style={btn} onClick={() => void navigator.clipboard.writeText(key)
            .then(() => setNotice("已复制配对密钥。")).catch(() => setError("复制失败，请手动选择文本。"))}>复制密钥</button>
        </div>
      )}
      <label style={note}>Tavo 插件需要的 HTTPS 信箱地址</label>
      <input style={{ ...base, width: "100%", boxSizing: "border-box", fontSize: 11 }} value={api} readOnly />
      <button type="button" style={btn} onClick={() => void navigator.clipboard.writeText(api)
        .then(() => setNotice("已复制信箱地址。")).catch(() => setError("复制失败。"))}>复制信箱地址</button>
      <p style={note}>Cloudflare Worker Secret <code>WORLD_BRIDGE_PAIR_AUTH_DIGEST</code> 必须与下面的授权摘要相同。已经配置过的用户无需重新生成或填写。不得将完整配对密钥提交给服务器。</p>
      {key && serverDigest && <div style={{ display: "grid", gap: 7 }}>
        <label style={note}>服务器授权摘要（只能用于鉴权，不能解密聊天）</label>
        <input style={{ ...base, width: "100%", boxSizing: "border-box", fontSize: 11 }} value={serverDigest} readOnly />
        <button type="button" style={btn} onClick={() => void navigator.clipboard.writeText(serverDigest)
          .then(() => setNotice("已复制服务器授权摘要。仅用于 Cloudflare Worker Secret。"))
          .catch(() => setError("复制失败。"))}>复制 Cloudflare 授权摘要</button>
      </div>}
      <button type="button" style={btn} disabled={busy || !key} onClick={() => void check()}>① 测试云信箱连接</button>
      <button type="button" style={btn} disabled={busy || !key || !approved || !sessionId || summary.trim().length < 8}
        onClick={() => void send()}>② 加密投递已核对的聊天</button>
      {lastId && (
        <div style={{ display: "grid", gap: 8 }}>
          <span style={{ ...note, overflowWrap: "anywhere" }}>已投递批次：{lastId}</span>
          <button type="button" style={btn} disabled={busy} onClick={() => void checkReceipt()}>③ 检查 Tavo 回执</button>
          {receipt && <span style={note}>{receipt}</span>}
        </div>
      )}
      {notice && <p role="status" style={note}>{notice}</p>}
      {error && <p role="alert" style={{ color: "#c55", fontSize: 12 }}>{error}</p>}
      <p style={note}>安全边界：R2 保存待消费的密文和回执，不随 Float 重新部署而丢失。消费回执确认后删除对应密文。授权摘要与配对密钥都不得公开。</p>
    </section>
  );
}
