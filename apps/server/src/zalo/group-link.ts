/** Strict backend parser: never let a model supply/repair an invite URL. */
export type JoinIntent={kind:'link';link:string}|{kind:'invalid'|'confirm'|'cancel'|'help'};
export function validGroupLink(value:string):boolean{
 try{const url=new URL(value);return url.protocol==='https:' && url.hostname==='zalo.me' && !url.port && !url.username && !url.password && !url.search && !url.hash && /^\/g\/[A-Za-z0-9]{1,128}\/?$/.test(url.pathname);}
 catch{return false;}
}
export function parseGroupJoin(text:string):JoinIntent|null{
 const urls=(text.match(/https?:\/\/[^\s<>]+/giu)??[]).map(value=>value.replace(/[.,!?;:]+$/u,''));
 const candidate=urls.some(value=>{try{return new URL(value).hostname.includes('zalo.me');}catch{return false;}});
 if(candidate||/zalo\.me/iu.test(text)){
  return urls.length===1 && validGroupLink(urls[0]!)?{kind:'link',link:new URL(urls[0]!).href}:{kind:'invalid'};
 }
 if(/^(?:ok|đồng ý|dong y|gửi|gui|\/dong-y)\s*[.!]?$/iu.test(text))return{kind:'confirm'};
 if(/^(?:hủy|huy|không|khong|\/huy)\s*[.!]?$/iu.test(text))return{kind:'cancel'};
 if(/^(?:\/vao-nhom|vào nhóm|tham gia nhóm)\s*$/iu.test(text))return{kind:'help'};
 return null;
}
/** Restriction classification only. Raw SDK error/message/cause never leaves this function. */
export function groupFailure(error:unknown):'restricted'|'approval_required'|'already_member'|'unknown'{
 const e=error&&typeof error==='object'?error as {code?:unknown;status?:unknown;message?:unknown}:{};
 if(e.code===240)return'approval_required';
 if(e.code===178)return'already_member';
 if(e.code===215||e.code===429||e.status===403||e.status===429||typeof e.message==='string' && /captcha|restrict|banned|blocked|suspend|warning|unusual|verification|giới hạn|bất thường|cảnh báo|tạm khóa|xác minh|khóa tài khoản/iu.test(e.message))return'restricted';
 return'unknown';
}
