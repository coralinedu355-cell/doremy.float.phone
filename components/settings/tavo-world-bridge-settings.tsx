"use client";

import { useEffect, useState, type ChangeEvent } from "react";
import { loadCharacters } from "@/lib/character-storage";
import {
  buildWorldBridgeCharacterPrompt,
  clearWorldBridgeSnapshot,
  importWorldBridgeSnapshot,
  loadWorldBridgeSettings,
  loadWorldBridgeSnapshot,
  saveWorldBridgeSettings,
  summarizeWorldBridge,
  worldBridgeProfileNames,
  type WorldBridgeSettings,
  type WorldBridgeSnapshot,
} from "@/lib/tavo-world-bridge";

type FloatActor = { id: string; name: string };

const primaryButton: React.CSSProperties = {
  padding: "10px 14px", borderRadius: 12, border: "1px solid rgba(120,120,120,.25)",
  background: "var(--bg-card, rgba(127,127,127,.12))", fontSize: 13,
};
const panel: React.CSSProperties = {
  padding: 15, border: "1px solid rgba(128,128,128,.18)",
  borderRadius: 16, background: "var(--bg-card, rgba(127,127,127,.05))",
};
const note: React.CSSProperties = { fontSize: 12, opacity: .72, lineHeight: 1.65 };

function displayDate(raw: string): string {
  const time = Date.parse(raw);
  return Number.isFinite(time) ? new Date(time).toLocaleString("zh-CN") : (raw || "未知");
}

export function TavoWorldBridgeSettings() {
  const [snapshot, setSnapshot] = useState<WorldBridgeSnapshot | null>(null);
  const [settings, setSettings] = useState<WorldBridgeSettings>({ enabled: false, bindings: {} });
  const [actors, setActors] = useState<FloatActor[]>([]);
  const [selectedActorId, setSelectedActorId] = useState("");
  const [selectedTavoName, setSelectedTavoName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const refresh = () => {
    const next = loadWorldBridgeSnapshot();
    const nextSettings = loadWorldBridgeSettings();
    const nextActors = loadCharacters().map(actor => ({ id: actor.id, name: actor.name }));
    setSnapshot(next);
    setSettings(nextSettings);
    setActors(nextActors);
    setSelectedActorId(id => id || nextActors[0]?.id || "");
  };

  useEffect(() => { refresh(); }, []);

  const names = worldBridgeProfileNames(snapshot);
  const summary = snapshot ? summarizeWorldBridge(snapshot) : null;
  const currentBoundName = settings.bindings[selectedActorId] ?? "";
  const preview = selectedActorId ? buildWorldBridgeCharacterPrompt(selectedActorId, "chat", false) : "";

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true); setNotice(""); setError("");
    try {
      if (file.size > 12_000_000) throw new Error("文件超过 12 MB，已拒绝导入。");
      const oldChatId = snapshot?.chatId ?? null;
      const result = await importWorldBridgeSnapshot(await file.text());
      refresh();
      setNotice(`已导入 Tavo 会话 ${result.chatId}（${result.profileCount} 位人物）。`
        + (oldChatId !== null && oldChatId !== result.chatId ? " 来源会话已改变，已自动关闭提示词注入。" : ""));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "无法导入快照，请检查文件。");
    } finally { setBusy(false); }
  }

  async function persistSettings(next: WorldBridgeSettings) {
    setBusy(true); setError(""); setNotice("");
    try {
      await saveWorldBridgeSettings(next);
      setSettings(next);
      setNotice("设置已保存。");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存失败。");
    } finally { setBusy(false); }
  }

  function removeSnapshot() {
    if (!window.confirm("仅清除此设备保存的 Tavo 世界快照？不会影响 Tavo、Float 聊天记录或角色资料。")) return;
    try {
      clearWorldBridgeSnapshot();
      setSnapshot(null);
      setNotice("本设备世界快照已清除，提示词注入将自动停止。");
      setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "清除失败。"); }
  }

  async function saveBinding() {
    if (!selectedActorId || !selectedTavoName || !names.includes(selectedTavoName)) return;
    await persistSettings({
      ...settings,
      bindings: { ...settings.bindings, [selectedActorId]: selectedTavoName },
    });
  }

  async function unbindActor() {
    const bindings = { ...settings.bindings };
    delete bindings[selectedActorId];
    setSelectedTavoName("");
    await persistSettings({ ...settings, bindings });
  }

  return (
    <div style={{ display: "grid", gap: 14, paddingBottom: 30 }}>
      <div style={panel}>
        <div style={{ fontWeight: 650, fontSize: 16 }}>🌐 Tavo World Bridge</div>
        <p style={note}>v0.1 实验版 · 本机导入 · 不连接 MCP · 不会将快照上传到云端</p>
        <p style={{ fontSize: 13, lineHeight: 1.7 }}>
          从 Tavo 导入记忆回廊 Bridge 和 NPC Life，查看同步情况，再将指定人物的自身资料选入 Float 聊天提示词。
        </p>
        <label style={{ ...primaryButton, display: "inline-block", cursor: busy ? "wait" : "pointer" }}>
          {busy ? "处理中…" : "导入世界快照 JSON"}
          <input type="file" accept=".json,application/json" onChange={importFile} disabled={busy} style={{ display: "none" }} />
        </label>
        {summary && (
          <button type="button" style={{ ...primaryButton, marginLeft: 8 }} onClick={removeSnapshot} disabled={busy}>清除此设备快照</button>
        )}
        <p style={note}>需要运行专用只读导出器得到 <code>tavo-world-snapshot-v1</code> 文件；不能直接导入生活织网主存档备份。</p>
      </div>

      {error && <div role="alert" style={{ ...panel, borderColor: "#d66", color: "#b44", fontSize: 13 }}>⚠ {error}</div>}
      {notice && <div role="status" style={{ ...panel, fontSize: 13 }}>{notice}</div>}

      <section style={panel}>
        <div style={{ fontWeight: 650, marginBottom: 12 }}>世界快照诊断</div>
        {!summary ? <p style={note}>尚未导入世界快照；正常 Float 聊天完全不受影响。</p> : (
          <div style={{ display: "grid", gap: 9, fontSize: 13 }}>
            <div>来源 Tavo 对话：<b>#{summary.chatId}</b></div>
            <div>快照生成：{displayDate(summary.capturedAt)}</div>
            <div>记忆回廊更新：{displayDate(summary.updatedAt)}</div>
            <div>剧情时间：{summary.storyTime || "未提供"}</div>
            <div>Bridge API 版本：{summary.bridgeVersion}</div>
            <div>人物档案：{summary.profileCount} · NPC Life：{summary.npcLifeCount} · 正文窗口消息 ID：{summary.storyWindowCount}</div>
            <div>本机大小：{(summary.sizeBytes / 1024).toFixed(1)} KB</div>
            <p style={note}>这里显示的是来源数据结构，不代表 NPC Life 已发生事件数量。当前版本不将后台 Network、晨间预演或完整正文注入 AI。</p>
          </div>
        )}
      </section>

      <section style={panel}>
        <div style={{ fontWeight: 650, marginBottom: 6 }}>人物绑定与提示词</div>
        <p style={note}>不会凭姓名自动匹配。只有手动绑定的 Float Character.id 才能读取对应 Tavo 人物自身档案，群聊和非聊天应用不注入。</p>
        <div style={{ display: "grid", gap: 10 }}>
          <label style={{ fontSize: 12 }}>
            Float 人物
            <select style={{ ...primaryButton, display: "block", width: "100%", marginTop: 6 }} value={selectedActorId}
              onChange={e => { setSelectedActorId(e.target.value); setSelectedTavoName(""); }}>
              {!actors.length && <option value="">尚无 Float 人物</option>}
              {actors.map(actor => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
            </select>
          </label>
          <label style={{ fontSize: 12 }}>
            Tavo 人物（精确对应）
            <select style={{ ...primaryButton, display: "block", width: "100%", marginTop: 6 }}
              value={selectedTavoName || (names.includes(currentBoundName) ? currentBoundName : "")}
              onChange={e => setSelectedTavoName(e.target.value)} disabled={!snapshot}>
              <option value="">请选择</option>
              {names.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button type="button" style={primaryButton} disabled={busy || !selectedActorId || !(selectedTavoName || currentBoundName)}
              onClick={() => void persistSettings({ ...settings, bindings: { ...settings.bindings, [selectedActorId]: selectedTavoName || currentBoundName } })}>保存绑定</button>
            <button type="button" style={primaryButton} disabled={busy || !currentBoundName} onClick={() => void unbindActor()}>解除绑定</button>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}>
            <input type="checkbox" checked={settings.enabled} disabled={busy || !snapshot || !Object.keys(settings.bindings).length}
              onChange={event => void persistSettings({ ...settings, enabled: event.target.checked })} />
            <b>启用已绑定人物的提示词注入</b>
          </label>
          <p style={note}>默认关闭。开启后，当前角色只获取自身身份、声纹、稳定特点、个人记忆和近期经历的限量摘要。完整世界数据仍只保存在本机，不进入 AI 提示词。</p>
          <details>
            <summary style={{ fontSize: 12, cursor: "pointer" }}>查看当前人物的实际注入预览（可能包含私人设定）</summary>
            <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 11, lineHeight: 1.5, maxHeight: 330, overflowY: "auto", padding: 10, background: "rgba(120,120,120,.08)", borderRadius: 9 }}>{preview || "当前未开启注入，或没有有效人物绑定。"}</pre>
          </details>
        </div>
      </section>
      <p style={note}>
        注意：iPhone 主屏幕 PWA、Safari 与 Mac 可能使用各自独立的本地存储。导入文件只对当前设备和当前 Float 安装环境生效。切换 Tavo 对话时请重新导出并核对来源。
      </p>
    </div>
  );
}
