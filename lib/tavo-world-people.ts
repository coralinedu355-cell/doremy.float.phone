/** v0.7: native actor/contact creation, stable Gallery binding, no new database. */
import { createCharacter, loadCharacters, saveCharacters } from "./character-storage";
import { addChatContact, hydrateChatStorage, isChatStorageHydrated, loadChatContacts } from "./chat-storage";
import { loadWorldBridgeSettings, loadWorldBridgeSnapshot, saveWorldBridgeSettings, type WorldBridgeSnapshot, type WorldBridgeSettings } from "./tavo-world-bridge";
import type { Character } from "./character-types";

export type GalleryNpc = {key:string; name:string; persona:string};
const obj=(v:unknown):v is Record<string,unknown> => !!v&&typeof v==="object"&&!Array.isArray(v);
const str=(v:unknown)=>typeof v==="string"?v.trim():"";
export function galleryNpcs(snapshot:WorldBridgeSnapshot|null):GalleryNpc[] {
  const g=snapshot?.dynamic?.gallery, people=g?.characters;
  if(!obj(people))return [];
  return Object.entries(people).flatMap(([key,r])=>{
    if(!obj(r)||r.kind!=="npc")return [];
    const name=str(r.name)||key;
    if(!name||name===str(g?.userName)||name===str(g?.charName))return [];
    const persona=[["身份",r.identity],["说话习惯",r.voiceprint],["人物锚点",r.characterAnchors]].map(([label,v])=>str(v)?label+"："+str(v):"").filter(Boolean).join("\n");
    return [{key,name,persona}];
  }).sort((a,b)=>a.name.localeCompare(b.name,"zh-CN"));
}
export type NpcPlanRow = GalleryNpc & {actorId:string; status:"bound"|"legacy"|"create"|"conflict"|"missing"; reason:string; echoFriend:boolean};
export function planNpcSync(snapshot:WorldBridgeSnapshot|null, settings:WorldBridgeSettings, actors:Character[]):NpcPlanRow[]{
  const people=galleryNpcs(snapshot);
  const byKey=settings.npcKeys??{};
  const friendKeys=new Set((snapshot?.dynamic?.echoContacts??[]).filter(f=>!f.primary&&f.galleryKey!==null).map(f=>f.galleryKey));
  const used=new Set([...Object.keys(byKey),...(settings.primaryCharacterId?[settings.primaryCharacterId]:[])]);
  const nameCount=new Map<string,number>();
  for(const p of people)nameCount.set(p.name,(nameCount.get(p.name)??0)+1);
  return people.map(p=>{
    const mapped=Object.entries(byKey).filter(([,key])=>key===p.key).map(([id])=>id);
    let status:NpcPlanRow["status"]="create",actorId="",reason="";
    if(mapped.length>1){status="conflict";reason="同一档案有多重绑定，请手动纠正";}
    else if(mapped.length===1){
      actorId=mapped[0];
      if(actorId===settings.primaryCharacterId){status="conflict";reason="与主 CHAR 绑定冲突";}
      else if(!actors.some(a=>a.id===actorId)){status="missing";reason="原绑定人物已删除，请选择已有角色或解除旧绑定";}
      else status="bound";
    }else if((nameCount.get(p.name)??0)>1){status="conflict";reason="回廊同名人物，请手动选择";}
    else{
      const legacy=actors.filter(a=>!used.has(a.id)&&settings.bindings[a.id]===p.name);
      const candidates=actors.filter(a=>str(a.name)===p.name);
      if(legacy.length===1){status="legacy";actorId=legacy[0].id;reason="沿用旧版人工确认绑定";}
      else if(legacy.length>1||candidates.length){status="conflict";reason="已有同名人物或多个旧绑定，需手动确认";}
    }
    return {...p,actorId,status,reason,echoFriend:friendKeys.has(p.key)};
  });
}
function requireWorld() {
  const snapshot=loadWorldBridgeSnapshot(),settings=loadWorldBridgeSettings();
  if(!snapshot?.dynamic)throw Error("请先同步完整动态世界快照。");
  if(settings.worldChatId&&settings.worldChatId!==snapshot.chatId)throw Error("世界身份不匹配。");
  return {snapshot,settings};
}
let working=false;
export async function syncNativeNpcRoster(addFriends:boolean){
  if(working)throw Error("人物同步正在进行。");working=true;
  try{
    await hydrateChatStorage();
    if(!isChatStorageHydrated())throw Error("微信数据库尚未加载。");
    const {snapshot,settings}=requireWorld();
    const actors=[...loadCharacters()], plan=planNpcSync(snapshot,settings,actors);
    const keys={...settings.npcKeys},legacy={...settings.bindings};
    let created=0,bound=0,friends=0,skipped=0;
    for(const row of plan){
      if(row.status==="conflict"||row.status==="missing"){skipped++;continue;}
      let id=row.actorId;
      if(row.status==="create"){
        const actor=createCharacter({name:row.name,persona:row.persona,avatar:null,tags:["Tavo NPC"]});
        actors.push(actor);id=actor.id;created++;
      }
      if(row.status!=="bound"){keys[id]=row.key;delete legacy[id];bound++;}
    }
    // One native character write; local persona/avatar/remarks never rewritten.
    if(created)saveCharacters(actors);
    if(created||bound||!settings.worldChatId)await saveWorldBridgeSettings({...settings,bindings:legacy,npcKeys:keys,worldChatId:snapshot.chatId});
    if(addFriends&&Array.isArray(snapshot.dynamic?.echoContacts)){
      const current=new Set(loadChatContacts().map(c=>c.characterId));
      const actual=loadWorldBridgeSnapshot();
      if(actual?.capturedAt!==snapshot.capturedAt||actual.chatId!==snapshot.chatId)throw Error("同步过程中快照发生变化，请重新核对好友。");
      const nextPlan=planNpcSync(snapshot,loadWorldBridgeSettings(),loadCharacters());
      for(const row of nextPlan){
        if(row.status==="bound"&&row.echoFriend&&!current.has(row.actorId)){
          if(addChatContact(row.actorId)){current.add(row.actorId);friends++;}
        }
      }
      const primary=settings.primaryCharacterId;
      if(primary&&actors.some(a=>a.id===primary)&&!current.has(primary)&&snapshot.dynamic.echoContacts.some(f=>f.primary)){
        if(addChatContact(primary))friends++;
      }
    }
    return {created,bound,friends,skipped};
  }finally{working=false;}
}
/** Explicitly resolve a conflict or bind existing card. One actor <-> one Gallery key. */
export async function bindExistingNpc(key:string,actorId:string){
  const {snapshot,settings}=requireWorld();
  if(!galleryNpcs(snapshot).some(p=>p.key===key))throw Error("档案已不在当前回廊。");
  if(!loadCharacters().some(a=>a.id===actorId)||actorId===settings.primaryCharacterId)throw Error("请选择非主 CHAR 的有效人物。");
  const npcKeys={...settings.npcKeys},bindings={...settings.bindings};
  if(npcKeys[actorId]&&npcKeys[actorId]!==key)throw Error("该角色已经绑定其他回廊人物，请先解除原绑定。");
  for(const [id,k] of Object.entries(npcKeys))if(k===key&&id!==actorId){delete npcKeys[id];delete bindings[id];}
  npcKeys[actorId]=key;delete bindings[actorId];
  await saveWorldBridgeSettings({...settings,npcKeys,bindings,worldChatId:snapshot.chatId});
}
export async function releaseNpc(key:string){
  const {settings}=requireWorld();
  const npcKeys={...settings.npcKeys},bindings={...settings.bindings};
  for(const [id,k] of Object.entries(npcKeys))if(k===key){delete npcKeys[id];delete bindings[id];}
  await saveWorldBridgeSettings({...settings,npcKeys,bindings});
}
export async function bindPrimary(actorId:string){
  const {snapshot,settings}=requireWorld();
  if(actorId&&(!loadCharacters().some(a=>a.id===actorId)||settings.npcKeys?.[actorId]))throw Error("主 CHAR 不能复用已绑定 NPC 的人物卡。");
  const bindings={...settings.bindings};if(actorId)delete bindings[actorId];
  await saveWorldBridgeSettings({...settings,bindings,primaryCharacterId:actorId,worldChatId:snapshot.chatId});
}
