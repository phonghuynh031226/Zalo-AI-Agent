import {atVietnamTime,DAY_MS,vietnamDay} from '../scheduler/time.js';
export type WeeklySchedule={weekday:number;hour:number;minute:number};
export type GroupCommand={number:number|undefined;text:string;names:string[];tagAll:boolean;runAt:number|undefined;weekly?:WeeklySchedule};
export const normalizedName=(name:string):string=>name.normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/giu,'d').toLocaleLowerCase('vi').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const WEEKDAY_NAMES=['Chủ nhật','Thứ 2','Thứ 3','Thứ 4','Thứ 5','Thứ 6','Thứ 7'];
export function formatWeekday(weekday:number):string{return WEEKDAY_NAMES[weekday]??'';}
export function nextWeeklyRunAt(w:WeeklySchedule,afterMs:number):number{
 const today=vietnamDay(afterMs).start;
 const offset=25200000;
 const currentWeekday=new Date(today+offset).getUTCDay();
 let diff=(w.weekday-currentWeekday+7)%7;
 let candidate=atVietnamTime(today+diff*DAY_MS,`${w.hour}:${w.minute}`);
 if(!Number.isFinite(candidate)||candidate<=afterMs){
  diff+=7;
  candidate=atVietnamTime(today+diff*DAY_MS,`${w.hour}:${w.minute}`);
 }
 return candidate;
}
function parseWeekday(prefix:string):number|undefined{
 const lower=prefix.toLowerCase();
 if(/(?:chủ nhật|chu nhat|\bcn\b)/u.test(lower))return 0;
 if(/(?:thứ\s*(?:2|hai)|\bt2\b)/u.test(lower))return 1;
 if(/(?:thứ\s*(?:3|ba)|\bt3\b)/u.test(lower))return 2;
 if(/(?:thứ\s*(?:4|tư|tu)|\bt4\b)/u.test(lower))return 3;
 if(/(?:thứ\s*(?:5|năm|nam)|\bt5\b)/u.test(lower))return 4;
 if(/(?:thứ\s*(?:6|sáu|sau)|\bt6\b)/u.test(lower))return 5;
 if(/(?:thứ\s*(?:7|bảy|bay)|\bt7\b)/u.test(lower))return 6;
 return undefined;
}
export function phoneIntent(text:string):string|null{
 if(/^(?:lưu ghi chú|ghi chú|nhắc|nhắn nhóm|gửi nhóm|tag)(?:\s|[:：]|$)/iu.test(text.trim()))return null;
 const candidates=[...text.matchAll(/(?:\+?\d[\d .-]{7,20}\d)/gu)].map(match=>match[0].replace(/[ .-]/gu,''));
 const valid=candidates.filter(compact=>/^(?:0|\+?84)([35789]\d{8})$/u.test(compact)).map(compact=>{
  const m=/^(?:0|\+?84)([35789]\d{8})$/u.exec(compact);return m?'0'+m[1]:null;
 }).filter((value):value is string=>Boolean(value));
 return valid.length===1?valid[0]!:null;
}
export function isGroupCommand(text:string):boolean{
 const group=/(?:nhóm|nhom)\s*\d+/iu.exec(text);
 if(group){
  const before=text.slice(0,group.index);
  const after=text.slice(group.index+group[0].length);
  if(/(?:nhắn|gửi|nhắc|báo|hẹn|nhan|gui|nhac|bao|hen)/iu.test(before))return true;
  if(/^\s*(?:nhắn|gửi|nhắc|báo|hẹn|tag|lúc|mỗi|ngày|sau|:)/iu.test(after))return true;
 }
 return /^tag\s+/iu.test(text);
}
function deliveryTime(prefix:string,now:number):{runAt:number|undefined;weekly?:WeeklySchedule}|null{
 const relative=/sau\s+(\d+)\s*(phút|giờ|ngày)/iu.exec(prefix);
 if(relative){const delay=Number(relative[1])*({'phút':60000,'giờ':3600000,'ngày':DAY_MS}[relative[2]!.toLowerCase()]??0);return delay>0&&delay<=365*DAY_MS?{runAt:now+delay}:null;}
 const isWeekly=/(?:mỗi|hằng tuần|hàng tuần|mỗi tuần)/iu.test(prefix);
 const weekday=parseWeekday(prefix);
 const clock=/(\d{1,2})\s*(?:h|giờ|:)\s*(\d{1,2})?/iu.exec(prefix);
 if(!clock){
  if(isWeekly||weekday!==undefined||/(?:ngày mai|hôm nay|mai|\d{1,2}\/\d{1,2})/iu.test(prefix))return null;
  return{runAt:undefined};
 }
 let hour=Number(clock[1]);const minute=Number(clock[2]??0);
 if(hour<12&&/(?:chiều|tối)/iu.test(prefix))hour+=12;
 if(hour>23||minute>59)return null;
 if(isWeekly||weekday!==undefined){
  const targetDay=weekday??new Date(now+25200000).getUTCDay();
  const weekly:WeeklySchedule={weekday:targetDay,hour,minute};
  return{runAt:nextWeeklyRunAt(weekly,now),weekly};
 }
 let day:number;
 if(/mai/iu.test(prefix))day=vietnamDay(now).start+DAY_MS;
 else if(/hôm nay/iu.test(prefix))day=vietnamDay(now).start;
 else{
  const date=/(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?/u.exec(prefix),iso=/\d{4}-\d{2}-\d{2}/u.exec(prefix);
  if(iso)day=Date.parse(iso[0]+'T00:00:00+07:00');
  else if(date){const year=date[3]??vietnamDay(now).key.slice(0,4),value=`${year}-${date[2]!.padStart(2,'0')}-${date[1]!.padStart(2,'0')}`;day=Date.parse(value+'T00:00:00+07:00');if(Number.isFinite(day)&&vietnamDay(day).key!==value)return null;}
  else return null;
 }
 const runAt=atVietnamTime(day,`${hour}:${minute}`);return Number.isFinite(runAt)&&runAt>now&&runAt<=now+365*DAY_MS?{runAt}:null;
}
export function parseGroupCommand(source:string,now:number):GroupCommand|string{
 const match=/(?:nhóm|nhom)\s*(\d+)(?!\d)/iu.exec(source);
 if(match&&(!Number.isSafeInteger(Number(match[1]))||Number(match[1])<1||Number(match[1])>999999))return'Số nhóm phải từ 1 đến 999999. Dùng /nhom để xem số nhóm của anh/chị.';
 const prefix=match?source.slice(0,match.index):'';
 let body=match?source.slice(match.index+match[0].length):source;
 body=body.replace(/^[\s,.:：-]+/u,'');
 let parsedTime=deliveryTime(prefix,now);
 if(parsedTime&&parsedTime.runAt===undefined){
  const colonIdx=body.search(/[:：]/u);
  if(colonIdx>0){
   const candidateTime=body.slice(0,colonIdx);
   const afterTime=deliveryTime(candidateTime,now);
   if(afterTime===null)return'Anh/chị cho biết ngày và giờ gửi rõ ràng (giờ Việt Nam), ví dụ “8h ngày mai nhắn nhóm 1: kiểm hàng” hoặc “mỗi thứ 6 lúc 8:00 nhắn nhóm 1: gửi lịch”.';
   if(afterTime.runAt!==undefined){
    parsedTime=afterTime;
    body=body.slice(colonIdx+1).replace(/^[\s,.:：-]+/u,'');
   }
  }
 }
 if(parsedTime===null)return'Anh/chị cho biết ngày và giờ gửi rõ ràng (giờ Việt Nam), ví dụ “8h ngày mai nhắn nhóm 1: kiểm hàng” hoặc “mỗi thứ 6 lúc 8:00 nhắn nhóm 1: gửi lịch”.';
 const {runAt,weekly}=parsedTime;
 let names:string[]=[],tagAll=true;
 if(/(?:^|\s)tag(?=\s|[:：,;]|$)/iu.test(body)){
  const first=/^tag\s+(.+?)\s*(?:[:：]|\s+(?:nhắc|nhắn|gửi|báo)\s+)\s*([\s\S]+)$/iu.exec(body);
  const last=/^([\s\S]+?)\s+tag\s+(.+)$/iu.exec(body);
  let nameText:string;
  if(first){nameText=first[1]!;body=first[2]!;}
  else if(last){body=last[1]!;nameText=last[2]!;}
  else {
   const simple=/^tag\s+(\S+)\s+([\s\S]+)$/iu.exec(body);
   if(simple){nameText=simple[1]!;body=simple[2]!;}
   else return'Anh/chị ghi tên sau “tag” và tách nội dung bằng dấu hai chấm, ví dụ “nhắn nhóm 1 tag Hùng: 9h lau sàn”.';
  }
  tagAll=/^(?:@?all|tất cả|cả nhóm)$/iu.test(nameText.trim());
  if(!tagAll)names=nameText.split(/[,;&]|\s+và\s+/iu).map(s=>s.trim()).filter(Boolean);
 }
 body=body.trim();
 if(!body||[...body].length>1500||names.length>10||!tagAll&&!names.length)return'Anh/chị cần nội dung 1–1500 ký tự và tên của 1–10 người được tag, hoặc tag tất cả.';
 return{number:match?Number(match[1]):undefined,text:body,names,tagAll,runAt,...(weekly?{weekly}:{})};
}
