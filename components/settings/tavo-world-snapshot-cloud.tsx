"use client";
import { useState, type CSSProperties } from "react";
import { loadPairingKey, pairingAuthDigest, MAILBOX_ENDPOINT } from "@/lib/tavo-world-mailbox";
import { importWorldBridgeSnapshot, loadWorldBridgeSettings, loadWorldBridgeSnapshot, parseWorldBridgeSnapshot, summarizeWorldBridge } from "@/lib/tavo-world-bridge";

type Kind = "world" | "echo";
type Obj = Record<string, unknown>;
const MAX = 8_000_000;
const ENDPOINT = new URL("/api/tavo-world-snapshot", MAILBOX_ENDPOINT).href;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const count = (x: unknown) => Array.isArray(x) ? x.length : isObj(x) ? Object.keys(x).length : 0;
const hex = (a: ArrayBuffer) => Array.from(new Uint8Array(a), b => b.toString(16).padStart(2, "0")).join("");
function decode(s: string): Uint8Array<ArrayBuffer> {
  const binary = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4-s.length%4)%4));
  const result = new Uint8Array(binary.length);
  for (let i=0;i<binary.length;i++) result[i] = binary.charCodeAt(i);
  return result;
}
type Preview = { kind: Kind; chatId: number; id: string; stamp: string; bytes: number; digest: string; details: string; raw: string };

async function pull(kind: Kind, chatId: string): Promise<Preview> {
  if (!/^[1-9][0-9]{0,11}$/.test(chatId)) throw new Error("请输入有效 Tavo chatId。");
  const secret = loadPairingKey();
  if (!secret) throw new Error("请在云端信箱先配置已有配对密钥。不要为此重新生成。");
  const url = new URL(ENDPOINT);
  url.searchParams.set("kind", kind); url.searchParams.set("chatId",chatId);
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(),45000);
  try {
    const response = await fetch(url,{headers:{Authorization:"Bearer "+await pairingAuthDigest(secret)},signal:controller.signal,credentials:"omit",redirect:"error",cache:"no-store"});
    const text = await response.text();
    if (text.length>12_000_000) throw new Error("响应超出实验限制。");
    const result: unknown = JSON.parse(text);
    if(!response.ok || !isObj(result) || result.ok !== true || !isObj(result.item)) throw new Error("云端快照请求失败："+(isObj(result)&&typeof result.error==="string"?result.error:"HTTP "+response.status));
    const {kind: actualKind,chatId: actualChat,id,capturedAt,envelope}=result.item;
    if(actualKind!==kind || actualChat!==chatId || typeof id!=="string" || !/^[0-9a-f-]{36}$/.test(id) || typeof capturedAt!=="string" || !Number.isFinite(Date.parse(capturedAt)) || !isObj(envelope) || envelope.version!==1 || envelope.alg!=="AES-GCM" || typeof envelope.iv!=="string" || !/^[A-Za-z0-9_-]{16}$/.test(envelope.iv) || typeof envelope.data!=="string" || envelope.data.length>11_200_000 || !/^[A-Za-z0-9_-]+$/.test(envelope.data)) throw new Error("快照信封结构无效。");
    const key=await crypto.subtle.importKey("raw",await crypto.subtle.digest("SHA-256",new TextEncoder().encode("float-tavo-snapshot-aes-v1:"+secret)),{name:"AES-GCM"},false,["decrypt"]);
    const aad=new TextEncoder().encode("float-tavo-snapshot-v1:"+kind+":"+chatId+":"+id+":"+capturedAt);
    const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:decode(envelope.iv),additionalData:aad},key,decode(envelope.data));
    if(plain.byteLength>MAX) throw new Error("明文快照超出 8 MB。");
    const raw=new TextDecoder("utf-8",{fatal:true}).decode(plain);
    const parsed: unknown=JSON.parse(raw);
    if(!isObj(parsed)||parsed.chatId!==Number(chatId)||parsed.capturedAt!==capturedAt)throw new Error("快照内容与外部标识不匹配。");
    let details:string;
    if(kind==="world"){
      const snapshot=parseWorldBridgeSnapshot(parsed);
      const summary=summarizeWorldBridge(snapshot);
      details="人物档案 "+summary.profileCount+"｜NPC Life "+summary.npcLifeCount+"｜归档剧情时间 "+summary.storyTime+"｜旧正文窗口 "+summary.storyWindowCount;
      const d=snapshot.dynamic;
      details+=d?"\n完整档案 "+count(d.gallery.characters)+"｜未归档正文 "+d.unarchived.rows.length+"｜最新正文时间 "+d.unarchived.latestStoryTime+"\n生活织网 已读｜人物引擎 "+String(d.characterEngine?.mode??"无独立存档")+"｜Echo 好友 "+(Array.isArray(d.echoContacts)?d.echoContacts.length:"未读取"):"\n旧版精简快照（无动态扩展）；请使用云桥 v0.7 发布。";
    }else{
      if(parsed.format!=="tavo-echo-snapshot-v1"||!isObj(parsed.data)||!Array.isArray(parsed.data.conversations)||!Array.isArray(parsed.data.messages))throw new Error("Echo 快照格式不符。");
      const d=parsed.data;
      details="会话 "+count(d.conversations)+"｜消息 "+count(d.messages)+"｜朋友圈 "+count(d.moments)+"｜微博 "+count(isObj(d.weibo)?d.weibo.posts:undefined)+"｜模块 "+count(d)+"\n"+Object.keys(d).map(k=>k+": "+(Array.isArray(d[k])||isObj(d[k])?count(d[k]):"标量")).join(" · ");
    }
    return {kind,chatId:Number(chatId),id,stamp:capturedAt,bytes:plain.byteLength,digest:hex(await crypto.subtle.digest("SHA-256",plain)),details,raw:kind==="world"?raw:""};
  } finally {clearTimeout(timer);}
}
const btn:CSSProperties={padding:"10px 12px",border:"1px solid rgba(120,120,120,.3)",borderRadius:10,background:"var(--bg-card, rgba(127,127,127,.12))",fontSize:13};
export function TavoWorldSnapshotCloud({onImported}:{onImported:()=>void}){
  const [chatId,setChatId]=useState(()=>String(loadWorldBridgeSettings().worldChatId??loadWorldBridgeSnapshot()?.chatId??""));
  const [busy,setBusy]=useState(false);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [status,setStatus]=useState("");
  async function download(kind:Kind){
    const pinned=loadWorldBridgeSettings().worldChatId??loadWorldBridgeSnapshot()?.chatId;
    if(pinned&&String(pinned)!==chatId.trim()){setStatus("⚠ 本地址绑定 #"+pinned+"，不能读取另一世界。");return;}
    setBusy(true);setPreview(null);setStatus("正在下载并解密…");
    try{setPreview(await pull(kind,chatId.trim()));setStatus("已通过 AES-GCM 完整性验证；请与 Tavo 核对 SHA-256 与字节数。");}
    catch(e){setStatus("⚠ "+(e instanceof Error?e.message:"下载失败"));}finally{setBusy(false);}
  }
  async function apply(){
    if(!preview||preview.kind!=="world"||!preview.raw)return;
    setBusy(true);
    try{
      const old=loadWorldBridgeSnapshot();
      if(old&&old.chatId!==preview.chatId)throw new Error("本机已有其他会话快照。为防人物绑定串档，本轮拒绝覆盖。");
      if(old&&Date.parse(old.capturedAt)>Date.parse(preview.stamp))throw new Error("云端快照早于本机，拒绝回退。");
      if(!window.confirm("确认使用 #"+preview.chatId+" 的云端世界快照？不修改 Float 聊天和人物绑定。"))return;
      const summary=await importWorldBridgeSnapshot(preview.raw);
      const persisted=loadWorldBridgeSnapshot();
      if(!persisted||persisted.chatId!==preview.chatId)throw new Error("本机保存核对失败。");
      const stored=hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(persisted))));
      onImported();
      setPreview(prev=>prev?{...prev,raw:""}:null);
      setStatus("✅ 已导入 "+summary.profileCount+" 位人物；"+(stored===preview.digest?"本机持久化 SHA-256 一致。":"本机重序列化 SHA-256 不同，请核对。"));
    }catch(e){setStatus("⚠ "+(e instanceof Error?e.message:"导入失败"));}finally{setBusy(false);}
  }
  return <section style={{border:"1px solid rgba(120,120,120,.25)",borderRadius:14,padding:14,display:"grid",gap:10,fontSize:13}}>
    <b>📦 云端快照｜v0.7 动态资料与好友</b>
    <p style={{fontSize:12,opacity:.75}}>从 Tavo 云端下载已加密的快照。世界快照确认后才应用；Echo 仅核对结构和内容摘要，不写入现有手机数据库。沿用 v0.4 配对密钥。</p>
    <label>目标 Tavo chatId <input style={{...btn,width:"100%",boxSizing:"border-box"}} inputMode="numeric" value={chatId} disabled={busy} onChange={e=>{setChatId(e.target.value);setPreview(null);setStatus("");}}/></label>
    <button type="button" style={btn} disabled={busy||!chatId} onClick={()=>void download("world")}>A 下载动态世界并核对</button>
    <button type="button" style={btn} disabled={busy||!chatId} onClick={()=>void download("echo")}>B 下载 Echo 剧情快照并核对</button>
    {preview&&<pre style={{fontSize:11,whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{preview.kind+" | #"+preview.chatId+"\n"+preview.details+"\n明文 "+preview.bytes+" 字节\nSHA-256 "+preview.digest+"\n快照 ID "+preview.id+"\n现实采集 "+new Date(preview.stamp).toLocaleString("zh-CN")}</pre>}
    {preview?.kind==="world"&&preview.raw&&<button type="button" style={btn} disabled={busy} onClick={()=>void apply()}>确认应用世界快照</button>}
    {status&&<p role="status" style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{status}</p>}
  </section>;
}
