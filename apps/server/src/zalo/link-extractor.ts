/** Extract URLs from text, rich previews, and nested card parameters without throwing. */
export function extractUrls(msg: unknown): string[] {
 const found: string[] = [];
 const add = (value: unknown): void => {
  if (typeof value !== 'string') return;
  const decoded = value.replace(/&amp;/giu, '&');
  for (const match of decoded.match(/(?:https?:\/\/|(?:^|\s)zalo\.me\/)[^\s<>]+/giu) ?? []) {
   const url = match.trim().replace(/^zalo\.me\//iu, 'https://zalo.me/').replace(/[.,!?;:)}\]]+$/u, '');
   if (/^https?:\/\/[^\s]+$/iu.test(url) && !found.includes(url)) found.push(url);
  }
 };
 const walk = (value: unknown): void => {
  if (typeof value === 'string') { add(value); return; }
  if (Array.isArray(value)) { for (const item of value) walk(item); return; }
  if (!value || typeof value !== 'object') return;
  const object = value as Record<string, unknown>;
  walk(object.data);
  walk(object.content);
  for (const key of ['href', 'url', 'src', 'link', 'thumb']) walk(object[key]);
  const attachments = object.attachments;
  if (Array.isArray(attachments)) for (const item of attachments) {
   if (item && typeof item === 'object') for (const key of ['href', 'url', 'src', 'link', 'thumb']) walk((item as Record<string, unknown>)[key]);
  }
  const params = object.params;
  const deep = (nested: unknown): void => {
   if (typeof nested === 'string') { add(nested); return; }
   if (Array.isArray(nested)) { for (const item of nested) deep(item); return; }
   if (!nested || typeof nested !== 'object') return;
   for (const item of Object.values(nested as Record<string, unknown>)) deep(item);
  };
  deep(params);
 };
 try { walk(msg); } catch { return []; }
 return found;
}

/** Read an explicit phone field from a contact card without scanning arbitrary text/IDs. */
export function extractPhone(msg: unknown): string | null {
 const values: string[] = [];
 const add = (value: unknown): void => { if (typeof value === 'string') values.push(value); };
 const walk = (value: unknown): void => {
  if (typeof value === 'string') {
   try { walk(JSON.parse(value)); } catch {
    for (const match of value.match(/(?:phone(?:Number)?|mobile)\s*[=:]\s*["']?((?:\+?84|0)[\d .-]{8,20})/giu) ?? []) add(match.replace(/^.*?[=:]\s*["']?/u, '').replace(/["'].*$/u, ''));
   }
   return;
  }
  if (Array.isArray(value)) { for (const item of value) walk(item); return; }
  if (!value || typeof value !== 'object') return;
  const object=value as Record<string,unknown>;
  walk(object.data);
  for(const key of ['phone','phoneNumber','phone_number','mobile'])add(object[key]);
  for(const key of ['content','params','msgInfo']){
   const nested=object[key];
   if(typeof nested==='string'){try{walk(JSON.parse(nested));}catch{walk(nested);}}
   else walk(nested);
  }
 };
 try{walk(msg);}catch{return null;}
 const matches=values.flatMap(value=>value.match(/(?:\+?84|0)[\d .-]{8,20}/gu)??[]).map(value=>value.replace(/[ .-]/gu,''));
 const valid=[...new Set(matches)].filter(value=>/^(?:0|\+?84)[35789]\d{8}$/u.test(value)).map(value=>value.startsWith('0')?value:`0${value.replace(/^\+?84/u,'').replace(/^84/u,'')}`);
 return valid.length===1?valid[0]!:null;
}
