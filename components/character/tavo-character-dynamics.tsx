"use client";

import { useEffect, useState } from "react";
import { readTavoActorDynamic, WORLD_BRIDGE_UPDATED_EVENT, type TavoActorDynamic } from "@/lib/tavo-world-bridge";

const labels: Record<string,string> = {
  stage:"阶段",dayCount:"相处天数",recentProgress:"近期进展",recentRetreat:"近期退步",
  milestones:"感情记录",time:"时间",date:"日期",day:"日期",detail:"详情",summary:"摘要",
  topic:"主题",understanding:"理解",evidence:"依据",storyTime:"剧情时间",
  knownBy:"认知归属",known_by:"认知归属",history:"近期生活",ongoing:"持续事务",
  status:"状态",name:"名称",aliases:"别名",mode:"模式",stage_id:"阶段",stage_mode:"阶段模式",
  core_5d:"核心五维",personal:"个人状态",guidance_sticky:"持续指导",special_guides:"特殊指导",
  anomaly_control:"异态状态",archivedFromActive:"已退出活跃档案",updatedAt:"更新时间"
};
const label=(key:string)=>labels[key]??key;
function hasData(v:unknown):boolean {
  if(v===null||v===undefined)return false;
  if(typeof v==="string")return v.trim().length>0;
  if(Array.isArray(v))return v.length>0;
  if(typeof v==="object")return Object.keys(v).length>0;
  return true;
}
// Only render expanded sections; no truncation or copying back into storage.
function readable(v:unknown,depth=0):string {
  if(v==null)return "暂无";
  if(typeof v==="string")return v;
  if(typeof v==="boolean")return v?"是":"否";
  if(typeof v==="number")return String(v);
  if(Array.isArray(v))return v.map((item,i)=>typeof item==="string"?item:`[${i+1}] ${readable(item,depth+1)}`).join("\n\n")||"暂无";
  if(typeof v==="object")return Object.entries(v as Record<string,unknown>).map(([k,val])=>{
    const content=readable(val,depth+1);
    return label(k)+"："+(typeof val==="object"&&val!==null?"\n"+content:content);
  }).join(depth===0?"\n\n":"\n")||"暂无";
  return String(v);
}
function Field({title,value,subtitle,warning,initialOpen=false}:{title:string;value:unknown;subtitle?:string;warning?:string;initialOpen?:boolean}) {
  const [open,setOpen]=useState(initialOpen);
  const present=hasData(value);
  return <div className="char-log-entry border-t border-dashed border-[#999] pt-3 pb-3">
    <button type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)} className="w-full flex items-center justify-between gap-3 text-left bg-transparent border-0 cursor-pointer" style={{color:"inherit",padding:0}}>
      <span className="char-log-entry-header !mb-0">{title}</span>
      <span className="ts-10 opacity-70">{present?(subtitle||(Array.isArray(value)?value.length+" 项":"有资料")):"暂无资料"} {open?"−":"＋"}</span>
    </button>
    {open&&<div className="mt-2">
      {warning&&<p className="ts-10 opacity-70 mb-2">{warning}</p>}
      <p className="char-archive-p whitespace-pre-wrap break-words" style={{overflowWrap:"anywhere"}}>{present?readable(value):"当前快照没有此项资料。"}</p>
    </div>}
  </div>;
}

export function TavoCharacterDynamics({characterId}:{characterId:string}) {
  const [view,setView]=useState<TavoActorDynamic|null>(null);
  useEffect(()=>{
    const refresh=()=>setView(readTavoActorDynamic(characterId));
    refresh();
    window.addEventListener(WORLD_BRIDGE_UPDATED_EVENT,refresh);
    window.addEventListener("focus",refresh);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{
      window.removeEventListener(WORLD_BRIDGE_UPDATED_EVENT,refresh);
      window.removeEventListener("focus",refresh);
      document.removeEventListener("visibilitychange",refresh);
    };
  },[characterId]);
  if(!view)return null;
  return <section className="char-archive-text-section border-b-0" key={characterId+":"+view.kind}>
    <div className="char-log-entry mb-3">
      <div className="char-log-entry-header">TAVO / 动态档案</div>
      <div className="ts-10 opacity-70 mt-2 whitespace-pre-wrap break-words">
        {view.kind==="primary"?"主 CHAR · ":"NPC · "}{view.name} · 回廊已绑定
        {"\n"}来源 #{view.chatId} · 剧情 {view.storyTime||"未提供"}
        {"\n"}同步于 {new Date(view.capturedAt).toLocaleString("zh-CN")}
        {"\n"}只读 · 随世界快照更新 · 不写入人物人设或人物导出
      </div>
    </div>
    {view.kind==="npc"?<>
      <Field title="关联经历" value={view.npcMemory} initialOpen={true} subtitle={view.npcMemory.length?view.npcMemory.length+" 字符":undefined} warning={view.profileMode==="brief"||view.profileMode==="unseen"?"当前为 "+view.profileMode+" 档案；这里是玩家核对，不代表角色已知。":undefined}/>
      <Field title="当前状态" value={view.state} subtitle={view.stateDate||undefined}/>
      <Field title="NPC Life / 独立生活" value={view.npcLife} warning="生活织网的原始记录；计划、后台模拟与已确认事实不同。"/>
      <Field title="本人关系与理解" value={view.userView||hasData(view.relationOther)?{"对 User 的理解":view.userView,"其他关系":view.relationOther}:null}/>
      <Field title="主 CHAR 对 TA 的理解" value={view.observerCharView} warning="玩家核对专用：这是主 CHAR 的认知，不属于本 NPC 自己的知识。"/>
    </>:<>
      <Field title="Romance / 感情档案" value={view.romance} initialOpen={true}/>
      <Field title="His Memory / 个人记忆" value={view.hisMemory}/>
      <Field title="关系理解" value={view.relationshipInsights} warning="原始归档供玩家查看；实际演绎时还需按认知归属选择。"/>
      <Field title="共同到访" value={view.sharedVisits}/>
      <Field title="人物引擎" value={view.characterEngine} warning="原始状态供核对；不等于实际聊天指导，本版本不改变提示词。"/>
    </>}
    <p className="ts-10 opacity-60">动态档案仅用于查看。实际 AI 注入仍沿用现有逻辑，之后按 App 适配。</p>
  </section>;
}
