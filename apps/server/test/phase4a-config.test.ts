import {describe,expect,it} from 'vitest';
import {loadConfig} from '../src/config.js';
import {atVietnamTime,currentTimeContext,vietnamDay} from '../src/scheduler/time.js';
const env={GEMINI_API_KEY:'fake',GEMINI_MODEL:'fake'};
describe('4a configuration and Vietnam clock',()=>{
 it('validates clocks, catchup order, lease timeout and explicit disabled flag',()=>{
  expect(loadConfig(env)).toMatchObject({schedulerPollMs:15000,reminderGraceMs:900000,reminderMaxPending:100,notesReportTime:'06:00',notesCatchupUntil:'12:00',startupNoticeEnabled:true,startupNoticeCooldownMs:1800000});
  expect(loadConfig({...env,STARTUP_NOTICE_ENABLED:'false'}).startupNoticeEnabled).toBe(false);
  expect(()=>loadConfig({...env,NOTES_REPORT_TIME:'24:00'})).toThrow();
  expect(()=>loadConfig({...env,NOTES_CATCHUP_UNTIL:'06:59'})).toThrow();
  expect(()=>loadConfig({...env,JOB_LEASE_MS:'15000'})).toThrow();
  expect(()=>loadConfig({...env,STARTUP_NOTICE_ENABLED:'0'})).toThrow();
 });
 it('uses Vietnam day across UTC midnight, includes weekday/year and timezone',()=>{
  const now=Date.parse('2026-11-25T18:00:00Z');
  expect(vietnamDay(now)).toEqual({key:'2026-11-26',start:Date.parse('2026-11-25T17:00:00Z')});
  expect(atVietnamTime(now,'07:00')).toBe(Date.parse('2026-11-26T00:00:00Z'));
  expect(currentTimeContext(now)).toMatch(/thứ năm.*26\/11\/2026/iu);
  expect(currentTimeContext(now)).toContain('Asia/Ho_Chi_Minh');
 });
});
