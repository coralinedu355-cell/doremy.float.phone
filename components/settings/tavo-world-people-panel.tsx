"use client";
import {useState,type CSSProperties} from "react";
import {loadCharacters} from "@/lib/character-storage";
import {loadChatContacts,isChatStorageHydrated} from "@/lib/chat-storage";
import {loadWorldBridgeSettings,type WorldBridgeSnapshot} from "@/lib/tavo-world-bridge";
import {planNpcSync,syncNativeNpcRoster,bindExistingNpc,releaseNpc,bindPrimary} from "@/lib/tavo-world-people";
const button:CSSProperties={padding:"9px 12px",borderRadius:10,border:"1px solid rgba(120,120,120,.25)",background:"var(--bg-card,rgba(120,120,120,.08))",fontSize:13};
const note:CSSProperties={fontSize:12,opacity:.8,lineHeight:1.6};
const select:CSSProperties={...button,width:"100%",marginTop:5};
const statuses={bound:"已绑定",legacy:"可沿用旧绑定",create:"待创建",conflict:"待确认",missing:"绑定人物缺失"} as const;

export function TavoWorldPeoplePanel({snapshot,onChanged}:{snapshot:WorldBridgeSnapshot|null;onChanged:()=>void}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[filter,setFilter]=useState(""),[showAll,setShowAll]=useState(false);
 const [editKey,setEditKey]=useState(""),[actorId,setActorId]=useState(""),[addFriends,setAddFriends]=useState(true);
 const [primaryChoice,setPrimaryChoice]=useState<string|null>(null);
 const actors=loadCharacters(),settings=loadWorldBridgeSettings(),contacts=new Set(loadChatContacts().map(c=>c.characterId));
 const rows=planNpcSync(snapshot,settings,actors),data=snapshot?.dynamic,keys=settings.npcKeys??{};
 const name=(id:string)=>actors.find(a=>a.id===id)?.name??"人物已删除";
 const hasEvidence=Array.isArray(data?.echoContacts);
 const pending=rows.filter(r=>r.status==="create"||r.status==="legacy").length;
 const conflicts=rows.filter(r=>r.status==="conflict"||r.status==="missing").length;
 const primaryId=settings.primaryCharacterId??"";
 const choice=primaryChoice??primaryId;
 const stale=Object.entries(keys).filter(([,key])=>!rows.some(r=>r.key===key));
 const visible=rows.filter(r=>(!filter||[r.name,r.key,r.actorId?name(r.actorId):""].some(v=>v.toLocaleLowerCase().includes(filter.toLocaleLowerCase()))));
 const list=showAll?visible:visible.slice(0,20);
 async function action(fn:()=>Promise<void>){
   if(busy)return;setBusy(true);setMessage("");
   try{await fn();onChanged();}catch(e){setMessage("⚠ "+(e instanceof Error?e.message:"操作失败"));}finally{setBusy(false);}
 }
 if(!data)return <section style={{border:"1px solid rgba(120,120,120,.2)",borderRadius:14,padding:14}}><b>人物与通讯录 · v0.7</b><p style={note}>先发布并应用动态世界快照。</p></section>;
 return <section style={{border:"1px solid rgba(120,120,120,.2)",borderRadius:14,padding:14,display:"grid",gap:10}}>
  <b>人物与通讯录 · v0.7</b>
  <div style={note}>当前世界 #{snapshot?.chatId} · {rows.length} 位 NPC · {rows.filter(r=>r.status==="bound").length} 已绑定 · {pending} 待同步 · {conflicts} 待核对</div>
  <div style={{border:"1px solid rgba(120,120,120,.18)",borderRadius:10,padding:10}}>
    <b style={{fontSize:13}}>主 CHAR：{String(data.gallery.charName||"未提供")}</b>
    <p style={note}>手动建立原生人物卡后绑定一次；不自动创建、不覆盖人设。User 继续使用 Float 原生身份。</p>
    <select style={select} value={choice} disabled={busy} onChange={e=>setPrimaryChoice(e.target.value)}>
      <option value="">未绑定</option>
      {actors.filter(a=>!keys[a.id]).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
      {choice&&!actors.some(a=>a.id===choice)&&<option value={choice}>原绑定人物已删除</option>}
    </select>
    <button style={{...button,marginTop:6}} disabled={busy||choice===primaryId} onClick={()=>void action(async()=>{await bindPrimary(choice);setPrimaryChoice(null);setMessage("主 CHAR 绑定已更新。");})}>保存主 CHAR 绑定</button>
    <p style={note}>微信：{primaryId&&contacts.has(primaryId)?"已添加":!hasEvidence?"无 Echo 好友资料":data.echoContacts?.some(f=>f.primary)?"Echo 已确认，可随同步添加":"未确认好友"}</p>
  </div>
  <div style={note}>{hasEvidence?"Echo 确认好友 "+data.echoContacts?.length+" 位；仅添加已明确绑定的好友，不删除本机已有联系人。":"暂无 v0.7 Echo 好友名单。可以创建档案，但不会凭档案猜测好友。"}</div>
  <label style={{fontSize:13,display:"flex",gap:8,alignItems:"center"}}><input type="checkbox" checked={addFriends&&hasEvidence} disabled={busy||!hasEvidence} onChange={e=>setAddFriends(e.target.checked)}/>同步时添加 Echo 已确认好友</label>
  <button style={button} disabled={busy} onClick={()=>void action(async()=>{
    if(!window.confirm("同步当前世界人物？新增缺失人物、沿用已确认绑定；"+(addFriends&&hasEvidence?"添加已确认好友（包含你此前手动删除的好友）。":"不添加微信好友。")+" 不修改已有的人设、头像、备注、聊天记录。"))return;
    const r=await syncNativeNpcRoster(addFriends&&hasEvidence);setMessage("同步完成：新增人物 "+r.created+" · 新增绑定 "+r.bound+" · 添加好友 "+r.friends+" · 待核对 "+r.skipped);
  })}>{busy?"处理中…":"同步人物与联系人"}</button>
  {message&&<div role="status" style={{fontSize:13,whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{message}</div>}
  {!isChatStorageHydrated()&&<p style={note}>微信数据库尚未加载；同步时会先完成加载。</p>}
  <input style={select} value={filter} placeholder="搜索人物 / 回廊键 / Float 名称" onChange={e=>{setFilter(e.target.value);setShowAll(false);}}/>
  {list.map(row=><div key={row.key} style={{borderBottom:"1px solid rgba(120,120,120,.17)",padding:"7px 0",display:"grid",gap:4}}>
    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8}}><b style={{fontSize:14}}>{row.name}</b><small>{statuses[row.status]}</small></div>
    <div style={note}>回廊键：{row.key}{row.actorId?" · Float："+name(row.actorId):""}<br/>微信：{row.actorId&&contacts.has(row.actorId)?"本机已有":row.echoFriend?"Echo 已确认":"未确认"}{row.reason?" · "+row.reason:""}</div>
    <button style={button} disabled={busy} onClick={()=>{setEditKey(editKey===row.key?"":row.key);setActorId(row.actorId&&actors.some(a=>a.id===row.actorId)?row.actorId:"");}}>{editKey===row.key?"收起":"查看 / 调整绑定"}</button>
    {editKey===row.key&&<div style={{display:"grid",gap:6}}>
      <select style={select} disabled={busy} value={actorId} onChange={e=>setActorId(e.target.value)}>
        <option value="">选择已有 Float 人物</option>
        {actors.filter(a=>a.id!==primaryId&&(!keys[a.id]||keys[a.id]===row.key)).map(a=><option key={a.id} value={a.id}>{a.name} · {a.id}</option>)}
      </select>
      <button style={button} disabled={busy||!actorId} onClick={()=>void action(async()=>{await bindExistingNpc(row.key,actorId);setEditKey("");setMessage("已保存人工绑定。");})}>绑定所选人物</button>
      {Object.values(keys).includes(row.key)&&<button style={button} disabled={busy} onClick={()=>void action(async()=>{if(!window.confirm("解除回廊绑定？不会删除原生人物及聊天。"))return;await releaseNpc(row.key);setEditKey("");setMessage("已解除绑定。");})}>解除绑定（保留人物）</button>}
      <details><summary style={note}>查看创建时使用的回廊人设</summary><pre style={{fontSize:12,whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:240,overflowY:"auto"}}>{row.persona||"无静态档案文字"}</pre></details>
    </div>}
  </div>)}
  {visible.length>20&&<button style={button} onClick={()=>setShowAll(!showAll)}>{showAll?"收起":"显示全部 "+visible.length+" 位"}</button>}
  {stale.length>0&&<details><summary>回廊已移出的人物（保留本机） · {stale.length}</summary>{stale.map(([id,key])=><div key={id} style={note}>{name(id)} ↔ {key} <button style={button} disabled={busy} onClick={()=>void action(async()=>{await releaseNpc(key);setMessage("已解除旧绑定。");})}>解除</button></div>)}</details>}
  {hasEvidence&&data.echoContacts?.some(f=>!f.primary&&!f.galleryKey)&&<details><summary style={note}>暂未匹配回廊的 Echo 好友（不自动添加）</summary>{data.echoContacts.filter(f=>!f.primary&&!f.galleryKey).map((f,i)=><div key={i} style={note}>{f.name}</div>)}</details>}
 </section>;
}
