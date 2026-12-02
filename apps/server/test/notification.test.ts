import {describe,expect,it} from 'vitest';
import {buildNotification,buildOperationalNotification} from '../src/zalo/notification.js';
describe('styled operational notifications',()=>{
 it('returns clean text and valid UTF-16 style ranges',()=>{
  const result=buildNotification({title:'Hoàn tất',body:'Đã gửi vào Nhóm 2.',tone:'success'});
  expect(result.text).toBe('✅ Hoàn tất\n\n📝 Chi tiết: Đã gửi vào Nhóm 2.');
  expect(result.text).not.toMatch(/\*\*|\[(?:red|green|orange)\]/u);
  for(const style of result.styles)expect(result.text.slice(style.start,style.start+style.len)).toBe(style.st==='b'?(style.start===0?'✅ Hoàn tất':'📝 Chi tiết'):style.start===0?'✅ Hoàn tất':'✅ Hoàn tất');
 });
 it('maps warning and strips old markup',()=>{
  const result=buildOperationalNotification('**Đã chạm hạn mức** vào nhóm hôm nay.');
  expect(result.text.startsWith('⚠️ Cần chú ý')).toBe(true);expect(result.text).not.toContain('**');expect(result.styles.some(style=>style.st==='c_f27806')).toBe(true);
 });
});
