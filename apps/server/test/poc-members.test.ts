import { describe, expect, it, vi } from 'vitest';
import type { API } from 'zca-js';
import { executeStep } from '../src/poc/steps.js';
import { OperationGate } from '../src/poc/safety.js';
const a='1111111111111',b='2222222222222',group='3333333333333';
function ioWith(...answers:string[]){const output:unknown[]=[];return{output,ask:vi.fn(async()=>answers.shift()??''),emit:(event:string,fields={})=>{output.push({event,...fields});}};}
function gate(){return new OperationGate(new AbortController().signal,async()=>undefined,3);}
const signal=()=>new AbortController().signal;
describe('PoC member discovery data variants',()=>{
 it('UID-only group data without currentMems fetches profiles once',async()=>{
  const getGroupInfo=vi.fn().mockResolvedValue({gridInfoMap:{[group]:{memberIds:[a,b],totalMember:2}}});
  const getGroupMembersInfo=vi.fn().mockResolvedValue({profiles:{[a]:{displayName:'Nguyễn An'},[b]:{id:b,zaloName:'Bình'}}});
  const io=ioWith('0',group);
  await executeStep('list-members',{getAllGroups:vi.fn().mockResolvedValue({gridVerMap:{}}),getGroupInfo,getGroupMembersInfo} as unknown as API,io,gate(),signal());
  expect(getGroupMembersInfo).toHaveBeenCalledWith([a,b]);
  expect(io.output).toContainEqual(expect.objectContaining({event:'member',index:1,name:'Nguyễn An',hasDisplayName:true}));
  expect(JSON.stringify(io.output)).not.toMatch(/1111111111111|2222222222222|3333333333333/);
 });
 it('empty memberIds does not hide usable currentMems',async()=>{
  const getGroupInfo=vi.fn().mockResolvedValue({gridInfoMap:{[group]:{memberIds:[],currentMems:[{id:a,dName:'An'}],totalMember:1}}});
  const io=ioWith('0',group);await executeStep('list-members',{getAllGroups:vi.fn().mockResolvedValue({gridVerMap:{}}),getGroupInfo} as unknown as API,io,gate(),signal());
  expect(io.output).toContainEqual(expect.objectContaining({event:'member',name:'An'}));
 });
 it('profiles missing still show known UID rows with no invented name',async()=>{
  const getGroupInfo=vi.fn().mockResolvedValue({gridInfoMap:{[group]:{memberIds:[a,b],totalMember:2}}});const getGroupMembersInfo=vi.fn().mockResolvedValue({profiles:{[a]:{id:a,displayName:'An'}}});const io=ioWith('0',group);
  await executeStep('list-members',{getAllGroups:vi.fn().mockResolvedValue({gridVerMap:{}}),getGroupInfo,getGroupMembersInfo} as unknown as API,io,gate(),signal());
  expect(io.output).toContainEqual(expect.objectContaining({event:'member',index:2,hasDisplayName:false,uidMasked:'22***222'}));expect(getGroupMembersInfo).toHaveBeenCalledTimes(1);
 });
 it('merged group selection lists profiles with exactly three reads and no ID input',async()=>{
  const getAllGroups=vi.fn().mockResolvedValue({gridVerMap:{[group]:'1'}});const getGroupInfo=vi.fn().mockResolvedValue({gridInfoMap:{[group]:{name:'Thử',memberIds:[a],totalMember:1}}});const getGroupMembersInfo=vi.fn().mockResolvedValue({profiles:{[a]:{id:a,displayName:'An'}}});const io=ioWith('bad','1');
  await executeStep('list-groups',{getAllGroups,getGroupInfo,getGroupMembersInfo} as unknown as API,io,gate(),signal());
  expect(getAllGroups).toHaveBeenCalledTimes(1);expect(getGroupInfo).toHaveBeenCalledTimes(1);expect(getGroupMembersInfo).toHaveBeenCalledTimes(1);expect(io.output).toContainEqual(expect.objectContaining({event:'input_invalid'}));expect(io.output).toContainEqual(expect.objectContaining({event:'member',name:'An'}));
 });
 it('list-members opens the same group picker without asking ID/link',async()=>{
  const getAllGroups=vi.fn().mockResolvedValue({gridVerMap:{[group]:'1'}}),getGroupInfo=vi.fn().mockResolvedValue({gridInfoMap:{[group]:{currentMems:[{id:a,dName:'An'}],totalMember:1}}});const io=ioWith('1');
  await executeStep('list-members',{getAllGroups,getGroupInfo} as unknown as API,io,gate(),signal());expect(io.output).toContainEqual(expect.objectContaining({event:'member',name:'An'}));
 });
 it('input format retries at most three times without consuming Zalo operations',async()=>{
  const getGroupInfo=vi.fn();const io=ioWith('garbage','https://evil.example/g/x','not-an-id');
  await expect(executeStep('list-members',{getAllGroups:vi.fn().mockResolvedValue({gridVerMap:{}}),getGroupInfo} as unknown as API,io,gate(),signal())).rejects.toMatchObject({code:'invalid_input'});expect(io.ask).toHaveBeenCalledTimes(3);expect(getGroupInfo).not.toHaveBeenCalled();expect(JSON.stringify(io.output)).not.toContain('evil.example');
 });
 it('only exact verified _0 member tokens are accepted; no arbitrary version guessing',async()=>{
  const getGroupInfo=vi.fn().mockResolvedValue({gridInfoMap:{[group]:{memVerList:[a+'_0'],totalMember:1}}}),getGroupMembersInfo=vi.fn().mockResolvedValue({profiles:{[a]:{id:a,displayName:'An'}}});const io=ioWith('0',group);
  await executeStep('list-members',{getAllGroups:vi.fn().mockResolvedValue({gridVerMap:{}}),getGroupInfo,getGroupMembersInfo} as unknown as API,io,gate(),signal());expect(getGroupMembersInfo).toHaveBeenCalledWith([a]);
 });
 it('unlisted-group fallback stops at third call and does not fetch a fourth profile request',async()=>{
  const other='4444444444444';
  const getAllGroups=vi.fn().mockResolvedValue({gridVerMap:{[group]:'1'}});
  const getGroupInfo=vi.fn().mockResolvedValueOnce({gridInfoMap:{[group]:{name:'Listed',memberIds:[a]}}}).mockResolvedValueOnce({gridInfoMap:{[other]:{memberIds:[b],totalMember:1}}});
  const getGroupMembersInfo=vi.fn();const io=ioWith('0',other);
  await executeStep('list-groups',{getAllGroups,getGroupInfo,getGroupMembersInfo} as unknown as API,io,gate(),signal());
  expect(getAllGroups).toHaveBeenCalledTimes(1);expect(getGroupInfo).toHaveBeenCalledTimes(2);expect(getGroupMembersInfo).not.toHaveBeenCalled();
  expect(io.output).toContainEqual(expect.objectContaining({event:'member',uidMasked:'22***222',hasDisplayName:false}));expect(io.output).toContainEqual(expect.objectContaining({event:'member_limit'}));
 });
 it('more than fifty UIDs use one bounded profile batch and never paginate',async()=>{
  const ids=Array.from({length:60},(_,index)=>String(1000000000000+index));
  const getGroupInfo=vi.fn().mockResolvedValue({gridInfoMap:{[group]:{memberIds:ids,totalMember:60}}}),getGroupMembersInfo=vi.fn().mockResolvedValue({profiles:{}}),io=ioWith('0',group);
  await executeStep('list-members',{getAllGroups:vi.fn().mockResolvedValue({gridVerMap:{}}),getGroupInfo,getGroupMembersInfo} as unknown as API,io,gate(),signal());
  expect(getGroupMembersInfo).toHaveBeenCalledTimes(1);expect(getGroupMembersInfo.mock.calls[0]?.[0]).toHaveLength(50);
  expect(io.output).toContainEqual(expect.objectContaining({event:'member_profiles',known:60,shown:50,truncated:true}));
 });
 it('unknown fields diagnostics never reflect dynamic UID keys or raw payload values',async()=>{
  const getGroupInfo=vi.fn().mockResolvedValue({gridInfoMap:{[group]:{memberIds:[],memVerList:[a+'_99'],[a]:'PRIVATE_KEY'}}});const io=ioWith('0',group);
  await expect(executeStep('list-members',{getAllGroups:vi.fn().mockResolvedValue({gridVerMap:{}}),getGroupInfo} as unknown as API,io,gate(),signal())).rejects.toMatchObject({code:'incomplete_members'});
  expect(io.output).toContainEqual(expect.objectContaining({event:'group_member_fields',memberIdsPresent:true,currentMemsPresent:false,memVerListPresent:true}));expect(JSON.stringify(io.output)).not.toMatch(/1111111111111|PRIVATE_KEY/);
 });
});
