import type {API} from 'zca-js';
import {identifier,namePreview,maskId,OperationGate,PocError,type PocIO} from './safety.js';

type Data=Record<string,unknown>;
export type GroupMember={id:string;name:string;hasDisplayName:boolean};
export type GroupSelection={id:string;name:string;members:GroupMember[];creatorUid:string|undefined;adminUids:string[];sendLocked:boolean};
const record=(value:unknown):Data=>value && typeof value==='object' && !Array.isArray(value)?value as Data:{};
const uid=(value:unknown):string|undefined=>typeof value==='string' && /^[0-9]{1,32}$/.test(value)?value:undefined;
const tokenUid=(value:unknown):string|undefined=>uid(value) ?? (typeof value==='string' && /^\d{1,32}_0$/.test(value)?value.slice(0,-2):undefined);
function requireApi(api:API,name:keyof API):void {if(typeof api[name]!=='function')throw new PocError('api_not_found');}
const inputHelp='Nhập số thứ tự trong danh sách (0 nếu không thấy nhóm); ID nhóm là 1–32 chữ số, link dạng https://zalo.me/g/<mã>, không kèm query/hash. Tối đa 3 lần nhập, không retry API.';
async function readInput<T>(io:PocIO,prompt:string,parse:(s:string)=>T):Promise<T>{
 for(let attempt=1;attempt<=3;attempt++){
  const value=await io.ask(prompt);
  try{return parse(value.trim());}catch(error){
   if(!(error instanceof PocError) || error.code!=='invalid_input')throw error;
   io.emit('input_invalid',{stage:'load_group',attempt,remaining:3-attempt,message:inputHelp});
  }
 }
 throw new PocError('invalid_input');
}
function groupTarget(value:string):{id:string}|{link:string}{
 if(/^\d+$/.test(value))return{id:identifier(value)};
 let url:URL;try{url=new URL(value);}catch{throw new PocError('invalid_input');}
 if(url.protocol!=='https:' || url.hostname!=='zalo.me' || url.port || url.username || url.password || url.search || url.hash || !/^\/g\/[A-Za-z0-9]+\/?$/.test(url.pathname))throw new PocError('invalid_input');
 return{link:url.href};
}
async function manualGroup(api:API,io:PocIO,gate:OperationGate):Promise<{id:string;info:Data}>{
 const target=await readInput(io,'Nhóm không có trong danh sách: nhập ID hoặc link nhóm THỬ qua stdin ẩn: ',groupTarget);
 if('id' in target){requireApi(api,'getGroupInfo');const response=await gate.call(()=>api.getGroupInfo(target.id));return {id:target.id,info:record(record(response?.gridInfoMap)[target.id])};}
 requireApi(api,'getGroupLinkInfo');const info=record(await gate.call(()=>api.getGroupLinkInfo({link:target.link})));return {id:identifier(typeof info.groupId==='string'?info.groupId:''),info};
}
function diagnostics(io:PocIO,group:Data):void{
 const fields:Record<string,string|number|boolean>={};
 for(const key of ['memberIds','currentMems','memVerList']){
  const value=group[key];fields[key+'Present']=Object.hasOwn(group,key);fields[key+'Type']=Array.isArray(value)?'array':value===null?'null':typeof value;fields[key+'Count']=Array.isArray(value)?value.length:-1;
 }
 fields.totalMemberPresent=Object.hasOwn(group,'totalMember');fields.totalMember=typeof group.totalMember==='number' && Number.isSafeInteger(group.totalMember) && group.totalMember>=0 && group.totalMember<=1_000_000?group.totalMember:-1;
 fields.hasMoreMemberPresent=Object.hasOwn(group,'hasMoreMember');fields.hasMoreKnown=group.hasMoreMember===0 || group.hasMoreMember===1;fields.hasMore=group.hasMoreMember===1;
 io.emit('group_member_fields',fields);
}
async function members(api:API,io:PocIO,gate:OperationGate,group:Data):Promise<GroupMember[]>{
 gate.setStage('load_members');
 diagnostics(io,group);
 const ids=new Set<string>(),names=new Map<string,string>();let unrecognised=0;
 if(Array.isArray(group.memberIds))for(const value of group.memberIds){const id=uid(value);if(id)ids.add(id);else unrecognised++;}
 if(Array.isArray(group.currentMems))for(const value of group.currentMems){const m=record(value),id=uid(m.id);if(id){ids.add(id);const name=typeof m.dName==='string' && m.dName.trim()?m.dName:typeof m.zaloName==='string'?m.zaloName:undefined;if(name?.trim())names.set(id,name);}else unrecognised++;}
 if(Array.isArray(group.memVerList))for(const value of group.memVerList){const id=tokenUid(value);if(id)ids.add(id);else unrecognised++;}
 io.emit('member_uid_sources',{known:ids.size,unrecognisedTokens:unrecognised});
 if(!ids.size)throw new PocError('incomplete_members');
 const selected=[...ids].slice(0,50);
 let lookup='not_needed',returned=0;
 if(selected.some(id=>!names.has(id))){
  if(gate.remaining===0)lookup='not_attempted_budget';
  else{
   requireApi(api,'getGroupMembersInfo');
   const response=record(await gate.call(()=>api.getGroupMembersInfo(selected)));
   const profiles=record(response.profiles);returned=Object.keys(profiles).length;lookup='attempted_once';
   for(const [key,value] of Object.entries(profiles)){
    const profile=record(value),fromValue=uid(profile.id),fromKey=tokenUid(key);
    if(fromValue && fromKey && fromValue!==fromKey)continue;
    const id=fromValue??fromKey;if(!id || !selected.includes(id))continue;
    const name=typeof profile.displayName==='string' && profile.displayName.trim()?profile.displayName:typeof profile.zaloName==='string'?profile.zaloName:undefined;
    if(name?.trim())names.set(id,name);
   }
  }
 }
 const result=selected.map(id=>({id,name:names.has(id)?namePreview(names.get(id),80):'(không có tên)',hasDisplayName:names.has(id)}));
 result.forEach((member,index)=>io.emit('member',{index:index+1,uidMasked:maskId(member.id),name:member.name,hasDisplayName:member.hasDisplayName}));
 io.emit('member_profiles',{requested:selected.length,returned,known:ids.size,shown:selected.length,lookup,truncated:ids.size>selected.length,hasMore:group.hasMoreMember===1,total:typeof group.totalMember==='number' && Number.isSafeInteger(group.totalMember) && group.totalMember>=0 && group.totalMember<=1_000_000?group.totalMember:-1});
 if(lookup==='not_attempted_budget')io.emit('member_limit',{message:'Đã hết trần đọc của lệnh; chỉ hiện UID/tên đang có. Không tự gọi thêm hoặc phân trang.'});
 return result;
}
/** Every consumer uses the same chooser; manual IDs/links only follow explicit choice 0. */
export async function selectGroupAndMembers(api:API,io:PocIO,gate:OperationGate):Promise<GroupSelection>{
 gate.setStage('load_group');
 requireApi(api,'getAllGroups');requireApi(api,'getGroupInfo');
 const all=await gate.call(()=>api.getAllGroups());
 const allIds=Object.keys(record(all?.gridVerMap));
 const ids=allIds.filter(id=>/^\d{1,32}$/.test(id)).slice(0,50);
 let rows:{id:string;info:Data}[]=[];
 if(ids.length){
  const response=await gate.call(()=>api.getGroupInfo(ids));
  rows=ids.map(id=>({id,info:record(record(response?.gridInfoMap)[id])})).filter(row=>Object.keys(row.info).length>0);
 }
 rows.forEach((row,index)=>io.emit('group',{index:index+1,name:namePreview(row.info.name),memberCount:typeof row.info.totalMember==='number' && Number.isSafeInteger(row.info.totalMember) && row.info.totalMember>=0 && row.info.totalMember<=1_000_000?row.info.totalMember:-1}));
 io.emit('groups_summary',{total:allIds.length,requested:ids.length,shown:rows.length,truncated:allIds.length>ids.length});
 const choice=await readInput(io,'Chọn số thứ tự nhóm THỬ, hoặc 0 nếu nhóm không có trong danh sách: ',value=>{if(!/^\d+$/.test(value))throw new PocError('invalid_input');const number=Number(value);if(!Number.isSafeInteger(number)||number<0||number>rows.length)throw new PocError('invalid_input');return number;});
 const selected=choice===0?await manualGroup(api,io,gate):rows[choice-1]!;
 const loaded=await members(api,io,gate,selected.info);
 return {id:selected.id,name:namePreview(selected.info.name,80),members:loaded,creatorUid:uid(selected.info.creatorId),adminUids:Array.isArray(selected.info.adminIds)?selected.info.adminIds.map(uid).filter((id):id is string=>id!==undefined):[],sendLocked:record(selected.info.setting).lockSendMsg===1};
}
export async function listGroupsAndMembers(_step:string,api:API,io:PocIO,gate:OperationGate):Promise<void>{await selectGroupAndMembers(api,io,gate);}
