"use client";
import {useEffect,useState,type CSSProperties} from "react";
import {alignStoryClock,loadStoryClock,parseStoryTime,resolveStoryClock,setStoryClockMode,STORY_CLOCK_UPDATED_EVENT,STORY_ZONE,type StoryClockMode} from "@/lib/tavo-story-clock";
import {WORLD_BRIDGE_UPDATED_EVENT,type WorldBridgeSnapshot} from "@/lib/tavo-world-bridge";
import {formatZonedChineseDateTime,getZonedWeekday} from "@/lib/character-time";

const btn:CSSProperties={padding:"9px 12px",borderRadius:10,border:"1px solid rgba(120,120,120,.25)",background:"var(--bg-card,rgba(120,120,120,.08))",fontSize:13};
const note:CSSProperties={fontSize:12,opacity:.78,lineHeight:1.65};

export function TavoStoryClockPanel({snapshot}:{snapshot:WorldBridgeSnapshot|null}){
 const [tick,setTick]=useState(0),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 useEffect(()=>{
   const refresh=()=>setTick(v=>v+1);
   const timer=window.setInterval(refresh,1000);
   window.addEventListener(STORY_CLOCK_UPDATED_EVENT,refresh);
   window.addEventListener(WORLD_BRIDGE_UPDATED_EVENT,refresh);
   window.addEventListener("focus",refresh);
   return ()=>{window.clearInterval(timer);window.removeEventListener(STORY_CLOCK_UPDATED_EVENT,refresh);window.removeEventListener(WORLD_BRIDGE_UPDATED_EVENT,refresh);window.removeEventListener("focus",refresh);};
 },[]);
 void tick;
 const c=loadStoryClock(),mode=c?.mode??"off";
 const source=snapshot?.dynamic?.unarchived.latestStoryTime || (typeof snapshot?.bridge.story_time==="string"?snapshot.bridge.story_time:"");
 const sourceMs=parseStoryTime(source),current=c&&mode!=="off"?resolveStoryClock(c):null;
 const date=current===null?new Date():new Date(current);
 const zone=current===null?Intl.DateTimeFormat().resolvedOptions().timeZone:STORY_ZONE;
 const diff=current!==null&&sourceMs!==null?Math.floor((current-sourceMs)/60000):null;
 const chatId=snapshot?.chatId??c?.chatId;
 const mismatch=!!(snapshot&&c&&snapshot.chatId!==c.chatId);
 async function action(fn:()=>Promise<void>,text:string){
   if(busy)return;setBusy(true);setMessage("");
   try{await fn();setTick(v=>v+1);setMessage(text);}catch(e){setMessage("⚠ "+(e instanceof Error?e.message:"保存失败"));}finally{setBusy(false);}
 }
 const options:{mode:StoryClockMode;label:string}[]=[{mode:"off",label:"现实时间"},{mode:"freeze",label:"冻结"},{mode:"flow",label:"自然流逝"}];
 return <section style={{border:"1px solid rgba(120,120,120,.2)",borderRadius:14,padding:14,display:"grid",gap:10}}>
   <b>剧情时钟 · v0.8</b>
   <div style={{textAlign:"center",padding:"10px 0"}}>
     <div style={{fontSize:30,fontWeight:600,fontVariantNumeric:"tabular-nums"}}>{new Intl.DateTimeFormat("zh-CN",{timeZone:zone,hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(date)}</div>
     <div style={note}>{formatZonedChineseDateTime(date,zone).split(/日/)[0]}日 · {getZonedWeekday(date,zone)} · {zone}</div>
     <div style={note}>{mode==="off"?"现实时间 · 尚未启用剧情时钟":mode==="freeze"?"已冻结 · 时间不随现实推进":"自然流逝 · 现实一分钟 = 剧情一分钟"}</div>
   </div>
   <div style={{display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:6}}>
     {options.map(o=><button key={o.mode} type="button" aria-pressed={mode===o.mode} style={{...btn,fontWeight:mode===o.mode?700:400,border:mode===o.mode?"2px solid currentColor":btn.border}} disabled={busy||mode===o.mode||!chatId||mismatch||(o.mode!=="off"&&mode==="off"&&sourceMs===null)} onClick={()=>void action(()=>setStoryClockMode(chatId!,source,o.mode),"时钟模式已保存。")}>{o.label}</button>)}
   </div>
   <div style={note}>世界：{chatId?"#"+chatId:"未绑定"}<br/>Tavo 最新剧情：{source||"暂无"}<br/>快照来源：{snapshot?new Date(snapshot.capturedAt).toLocaleString("zh-CN"):"暂无"}<br/>{diff===null?"":diff===0?"手机与正文处于同一分钟":diff>0?"手机领先正文 "+diff+" 分钟（保留本地进度）":"手机落后正文 "+(-diff)+" 分钟（可手动对齐）"}</div>
   {mismatch&&<p role="alert" style={note}>时钟与快照世界不一致，禁止跨世界校准。</p>}
   <button style={btn} disabled={busy||!snapshot||sourceMs===null||mismatch} onClick={()=>void action(async()=>{
     if(current!==null&&sourceMs!==null&&sourceMs<current&&!window.confirm("正文时间早于手机，将手动回退剧情时钟；不会改写已有消息。确定？"))return;
     await alignStoryClock(snapshot!.chatId,source);
   },"已处理对齐请求。")}>重新对齐正文时间</button>
   {message&&<div role="status" style={note}>{message}</div>}
   <div style={note}>重复同步同一时间不会重置时钟。正文领先时自动前进；正文回退或手机已领先时不自动回退。关闭剧情时钟恢复原生现实时间。<br/>目前接入桌面状态栏与公共 AI 当前时间提示；历史气泡、日历、生活引擎及独立 App 暂未全面适配。</div>
 </section>;
}
