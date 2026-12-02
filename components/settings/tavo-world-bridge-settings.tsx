"use client";

import { useEffect, useState, type ChangeEvent, type CSSProperties } from "react";
import { loadCharacters } from "@/lib/character-storage";
import { TavoWorldReturnSettings } from "./tavo-world-return-settings";
import { TavoWorldSnapshotCloud } from "./tavo-world-snapshot-cloud";
import { TavoWorldPeoplePanel } from "./tavo-world-people-panel";
import { TavoStoryClockPanel } from "./tavo-story-clock-panel";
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

const primaryButton: CSSProperties = {
  padding: "10px 14px", borderRadius: 12, border: "1px solid rgba(120,120,120,.25)",
  background: "var(--bg-card, rgba(127,127,127,.12))", fontSize: 13,
};
const panel: CSSProperties = {
  padding: 15, border: "1px solid rgba(128,128,128,.18)",
  borderRadius: 16, background: "var(--bg-card, rgba(127,127,127,.05))",
};
const note: CSSProperties = { fontSize: 12, opacity: .72, lineHeight: 1.65 };

function displayDate(raw: string): string {
  const time = Date.parse(raw);
  return Number.isFinite(time) ? new Date(time).toLocaleString("zh-CN") : (raw || "未知");
}

// Read-only browser: render a single selected node, not a second stored database.
// Pagination prevents a large gallery from mounting thousands of DOM nodes.
function DynamicWorldInspector({snapshot}:{snapshot:WorldBridgeSnapshot | null}) {
  const [path,setPath]=useState<string[]>([]);
  const [page,setPage]=useState(0);
  const dynamic=snapshot?.dynamic;
  if (!dynamic) return <section style={panel}><b>动态资料 · v0.6</b><p style={note}>尚无新版动态快照。请通过 Tavo 云桥 v0.6 发布后刷新。</p></section>;
  const modules: Record<string,unknown> = {
    "回廊完整人物": dynamic.gallery.characters,
    "回廊归档资料": dynamic.gallery,
    "未归档正文": dynamic.unarchived,
    "生活织网": dynamic.social,
    "NPC Life": snapshot?.npcLife,
    "人物引擎": dynamic.characterEngine,
    "原有 Bridge": snapshot?.bridge,
  };
  const record=(v:unknown):v is Record<string,unknown> => !!v && typeof v==="object";
  let node:unknown=modules;
  for(const key of path) {node=record(node)&&Object.prototype.hasOwnProperty.call(node,key)?node[key]:undefined;}
  const keys=record(node)?Object.keys(node):[];
  const pages=Math.max(1,Math.ceil(keys.length/30));
  const shownPage=Math.min(page,pages-1);
  const size=(v:unknown)=>((new TextEncoder().encode(JSON.stringify(v)??"").length)/1024).toFixed(1);
  const go=(p:string[])=>{setPath(p);setPage(0);};
  return <section style={panel}>
    <b>动态资料 · v0.6</b>
    <p style={note}>仅供玩家核对；不增加模型注入，不复制静态 CHAR / User 人设。当前地址只保留一份已应用世界快照。</p>
    <div style={{fontSize:13,lineHeight:1.8}}>
      完整人物记录：{Object.keys(dynamic.gallery.characters as object).length} 条<br/>
      回廊归档时间：{dynamic.unarchived.archivedThrough||"未提供"}<br/>
      最新正文时间：{dynamic.unarchived.latestStoryTime||"未提供"}{dynamic.unarchived.latestTimeSourceId?" · #"+dynamic.unarchived.latestTimeSourceId:""}<br/>
      未归档正文：{dynamic.unarchived.rows.length} 层 · 非闭合正文/OOC 等未选 {dynamic.unarchived.excludedNonClosed} 层<br/>
      人物引擎：{dynamic.characterEngine?String(dynamic.characterEngine.mode??"已读取"):"无独立存档"}
    </div>
    <p style={note}>数据浏览器（原始字段；私密资料仅供玩家查看）</p>
    {path.length>0&&<div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:8}}>
      <button type="button" style={primaryButton} onClick={()=>go([])}>返回模块</button>
      <button type="button" style={primaryButton} onClick={()=>go(path.slice(0,-1))}>上一级</button>
    </div>}
    <div style={{...note,overflowWrap:"anywhere"}}>{path.join(" / ")||"全部模块"}</div>
    {record(node)?<>
      <div style={{fontSize:12,margin:"8px 0"}}>{keys.length} 项{path.length>0?" · "+size(node)+" KiB":""}</div>
      <div style={{display:"grid",gap:5}}>
        {keys.slice(shownPage*30,(shownPage+1)*30).map(key=>{
          const v=node as Record<string,unknown>;const value=v[key];
          const label=record(value)?(typeof value.name==="string"?value.name:typeof value.id==="string"?value.id:""):"";
          return <button key={key} type="button" style={{...primaryButton,textAlign:"left",overflowWrap:"anywhere"}} onClick={()=>go([...path,key])}>
            {key}{label&&label!==key?" · "+label:""} · {record(value)?Object.keys(value).length+" 项":value==null?"空":typeof value==="string"?value.length+" 字符":String(value)}
          </button>;
        })}
      </div>
      {pages>1&&<div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:8}}>
        <button type="button" style={primaryButton} disabled={shownPage===0} onClick={()=>setPage(shownPage-1)}>上一页</button>
        <small>{shownPage+1}/{pages}</small>
        <button type="button" style={primaryButton} disabled={shownPage+1>=pages} onClick={()=>setPage(shownPage+1)}>下一页</button>
      </div>}
    </>:<pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:460,overflowY:"auto",fontSize:12}}>{node===undefined?"当前字段不存在":node===null?"尚无数据":typeof node==="string"?node:JSON.stringify(node,null,2)}</pre>}
  </section>;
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
  const managed = !!settings.npcKeys?.[selectedActorId] || settings.primaryCharacterId === selectedActorId;
  const preview = selectedActorId ? buildWorldBridgeCharacterPrompt(selectedActorId, "chat", false) : "";

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true); setNotice(""); setError("");
    try {
      if (file.size > 12_000_000) throw new Error("文件超过 12 MB，已拒绝导入。");
      const result = await importWorldBridgeSnapshot(await file.text());
      refresh();
      setNotice(`已导入 Tavo 会话 ${result.chatId}（${result.profileCount} 位人物）。`);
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
        <p style={note}>v0.8 剧情时钟 · 云端快照或手动导入 · 不连接 MCP</p>
        <p style={{ fontSize: 13, lineHeight: 1.7 }}>
          同步并查看完整动态世界资料。本轮保留原有私聊注入，新增资料暂不进入 AI。
        </p>
        <label style={{ ...primaryButton, display: "inline-block", cursor: busy ? "wait" : "pointer" }}>
          {busy ? "处理中…" : "导入世界快照 JSON"}
          <input type="file" accept=".json,application/json" onChange={importFile} disabled={busy} style={{ display: "none" }} />
        </label>
        {summary && (
          <button type="button" style={{ ...primaryButton, marginLeft: 8 }} onClick={removeSnapshot} disabled={busy}>清除此设备快照</button>
        )}
        <p style={note}>手动导入为备用路径，需要 <code>tavo-world-snapshot-v1</code> 文件；云端快照请使用下方 v0.6 区域。</p>
      </div>

      <TavoWorldSnapshotCloud onImported={refresh} />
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

      <TavoStoryClockPanel snapshot={snapshot} />
      <TavoWorldPeoplePanel snapshot={snapshot} onChanged={refresh} />
      <DynamicWorldInspector key={snapshot?.capturedAt??"empty"} snapshot={snapshot} />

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
              onChange={e => setSelectedTavoName(e.target.value)} disabled={!snapshot || managed}>
              <option value="">请选择</option>
              {names.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button type="button" style={primaryButton} disabled={busy || managed || !snapshot || !selectedActorId || !names.includes(selectedTavoName || currentBoundName)}
              onClick={() => void persistSettings({ ...settings, bindings: { ...settings.bindings, [selectedActorId]: selectedTavoName || currentBoundName } })}>保存绑定</button>
            <button type="button" style={primaryButton} disabled={busy || managed || !currentBoundName} onClick={() => void unbindActor()}>解除绑定</button>
          </div>
          {managed&&<p style={note}>此人物使用 v0.7 稳定身份绑定，请在上方「人物与通讯录」管理。主 CHAR 动态注入及回传尚未开放。</p>}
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
      <TavoWorldReturnSettings />
      <p style={note}>
        注意：iPhone 主屏幕 PWA、Safari 与 Mac 可能使用各自独立的本地存储.导入文件只对当前设备和当前 Float 安装环境生效。不同 Tavo 对话使用独立站点地址，不在当前地址覆盖另一个世界。
      </p>
    </div>
  );
}
