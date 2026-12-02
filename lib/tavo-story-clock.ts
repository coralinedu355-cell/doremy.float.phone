/** Independent story clock. Never override Date, timers, transport or message IDs. */
import { isKvHydrated, kvGet, kvSetAsync } from "./kv-db";

const KEY="float_tavo_story_clock_v1";
export const STORY_CLOCK_UPDATED_EVENT="tavo-story-clock-updated";
export const STORY_ZONE="Asia/Shanghai";
export type StoryClockMode="off"|"freeze"|"flow";
export type StoryClock={chatId:number;mode:StoryClockMode;storyAnchorMs:number;realAnchorMs:number;sourceTime:string};

/** Tavo narrative timestamps are Beijing local wall time, not device local time. */
export function parseStoryTime(raw:string):number|null {
  const m=raw.trim().match(/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})(?:日)?[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if(!m)return null;
  const [y,mo,d,h,mi,s]=m.slice(1).map(x=>Number(x||0));
  if(y<1900||y>9999||mo<1||mo>12||d<1||h>23||mi>59||s>59)return null;
  const utc=Date.UTC(y,mo-1,d,h,mi,s);
  const check=new Date(utc);
  if(check.getUTCFullYear()!==y||check.getUTCMonth()!==mo-1||check.getUTCDate()!==d)return null;
  // Modern China Standard Time is UTC+08:00 (the project uses 2027).
  return utc-8*3600000;
}
export function loadStoryClock():StoryClock|null {
  if(typeof window==="undefined"||!isKvHydrated())return null;
  try{
    const raw=kvGet(KEY);if(!raw)return null;
    const c=JSON.parse(raw) as StoryClock;
    if(!c||!Number.isSafeInteger(c.chatId)||c.chatId<1||!["off","freeze","flow"].includes(c.mode)
       ||!Number.isFinite(c.storyAnchorMs)||!Number.isFinite(new Date(c.storyAnchorMs).getTime())
       ||!Number.isFinite(c.realAnchorMs)||typeof c.sourceTime!=="string")return null;
    return c;
  }catch{return null;}
}
export function resolveStoryClock(c:StoryClock,realMs=Date.now()):number {
  return c.storyAnchorMs+(c.mode==="flow"?Math.max(0,realMs-c.realAnchorMs):0);
}
export function storyClockNow(realNow=new Date()):Date|null {
  const c=loadStoryClock();
  return c&&c.mode!=="off"?new Date(resolveStoryClock(c,realNow.getTime())):null;
}
export async function saveStoryClock(c:StoryClock):Promise<void>{
  if(!isKvHydrated())throw Error("本地数据库尚未加载。");
  await kvSetAsync(KEY,JSON.stringify(c));
  if(typeof window!=="undefined")window.dispatchEvent(new Event(STORY_CLOCK_UPDATED_EVENT));
}
export async function setStoryClockMode(chatId:number,sourceTime:string,mode:StoryClockMode):Promise<void>{
  const old=loadStoryClock(),realAnchorMs=Date.now();
  if(old&&old.chatId!==chatId)throw Error("剧情时钟属于另一世界。");
  const source=parseStoryTime(sourceTime);
  // Off -> enabled intentionally restarts at latest available source.
  const storyAnchorMs=old&&old.mode!=="off"?resolveStoryClock(old,realAnchorMs):source;
  if(storyAnchorMs===null)throw Error("没有有效的 Tavo 剧情时间，请先同步快照。");
  await saveStoryClock({chatId,mode,storyAnchorMs,realAnchorMs,sourceTime:old&&old.mode!=="off"?old.sourceTime:sourceTime});
}
export async function alignStoryClock(chatId:number,sourceTime:string):Promise<void>{
  const old=loadStoryClock(),storyAnchorMs=parseStoryTime(sourceTime);
  if(old&&old.chatId!==chatId)throw Error("剧情时钟属于另一世界。");
  if(storyAnchorMs===null)throw Error("剧情时间格式无效。");
  await saveStoryClock({chatId,mode:old?.mode==="flow"?"flow":"freeze",storyAnchorMs,realAnchorMs:Date.now(),sourceTime});
}
/** Automatic forward-only reconciliation. Same or earlier source never resets local flow. */
export function reconcileStoryClock(c:StoryClock,chatId:number,sourceTime:string,realMs:number):StoryClock|null{
  const next=parseStoryTime(sourceTime),previous=parseStoryTime(c.sourceTime);
  if(c.mode==="off"||c.chatId!==chatId||next===null||next===previous||next<=resolveStoryClock(c,realMs))return null;
  return {...c,storyAnchorMs:next,realAnchorMs:realMs,sourceTime};
}
export async function onStorySnapshotApplied(chatId:number,sourceTime:string):Promise<void>{
  const c=loadStoryClock();if(!c)return;
  const next=reconcileStoryClock(c,chatId,sourceTime,Date.now());
  if(next)await saveStoryClock(next);
}
