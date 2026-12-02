export type NotificationTone='success'|'warning'|'info';
export type NotificationData={title:string;body:string;tone?:NotificationTone;icon?:string};
export type NotificationStyle={start:number;len:number;st:string};
export type BuiltNotification={text:string;styles:NotificationStyle[]};
const toneColor:Record<NotificationTone,string>={success:'c_15a85f',warning:'c_f27806',info:'c_db342e'};
const strip=(value:string):string=>value.replace(/\*\*|\[\/?(?:red|orange|yellow|green|bold|italic|underline|strike)\]/giu,'').replace(/[\u0000-\u001f\u007f]/gu,'').trim();
export function addStyle(text:string,phrase:string,st:string,styles:NotificationStyle[]):void{
 const start=text.indexOf(phrase);if(start>=0&&phrase.length)styles.push({start,len:phrase.length,st});
}
export function buildNotification(data:NotificationData):BuiltNotification{
 const icon=data.icon??(data.tone==='success'?'✅':data.tone==='warning'?'⚠️':'📝');
 const title=strip(data.title).slice(0,80)||'Thông báo';
 const body=strip(data.body).slice(0,1400);
 const text=`${icon} ${title}\n\n📝 Chi tiết: ${body}`;
 const styles:NotificationStyle[]=[];addStyle(text,`${icon} ${title}`,'b',styles);addStyle(text,'📝 Chi tiết','b',styles);
 if(data.tone) addStyle(text,`${icon} ${title}`,toneColor[data.tone],styles);
 return {text,styles};
}
export function buildOperationalNotification(body:string):BuiltNotification{
 const clean=strip(body);const tone:NotificationTone=/^(?:đã chạm|chưa|không|vượt|lỗi|từ chối|không thể)/iu.test(clean)?'warning':/^(?:đã|hoàn tất|đã gửi|đã vào|đã đặt)/iu.test(clean)?'success':'info';
 const title=tone==='success'?'Hoàn tất':tone==='warning'?'Cần chú ý':'Thông báo';
 return buildNotification({title,body:clean,tone});
}
