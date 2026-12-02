import {existsSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {PocError} from './safety.js';
export interface OwnerProtection {check(uid:string):{available:boolean;protected:boolean}}
/** Read-only; never constructs Store, migrates, creates or writes the user's database. */
export function ownerProtection(directory:string):OwnerProtection {
 const filename=join(directory,'bot.db');
 return {check(uid){
  if(!existsSync(filename))return{available:false,protected:false};
  let db:DatabaseSync|undefined;
  try{
   if(lstatSync(filename).isSymbolicLink())throw new PocError('owner_check_failed');
   db=new DatabaseSync(filename,{readOnly:true});
   const found=db.prepare("SELECT 1 FROM allowed_zalo_users WHERE zalo_uid=? AND (role='owner' OR status='active') LIMIT 1").get(uid);
   return{available:true,protected:Boolean(found)};
  }catch{throw new PocError('owner_check_failed');}
  finally{db?.close();}
 }};
}
