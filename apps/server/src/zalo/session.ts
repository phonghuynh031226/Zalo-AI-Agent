import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync, chmodSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Credentials } from 'zca-js';
import { z } from 'zod';
import { StartupError, startupStep } from '../startup-errors.js';

function rejectSymlink(path: string): void {
  if (existsSync(path) && lstatSync(path).isSymbolicLink()) throw new StartupError('INVALID_DATA_DIR');
}
function protectWindows(path: string, directory: boolean): void {
  const encoded = Buffer.from(path, 'utf8').toString('base64');
  const script = `
$ErrorActionPreference='Stop'
$target=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}'))
$owner=[Security.Principal.WindowsIdentity]::GetCurrent().User
$acl=New-Object Security.AccessControl.${directory ? 'DirectorySecurity' : 'FileSecurity'}
$acl.SetAccessRuleProtection($true,$false)
$acl.SetOwner($owner)
$ids=@($owner.Value,'S-1-5-18','S-1-5-32-544')
foreach($id in $ids) {
 $sid=New-Object Security.Principal.SecurityIdentifier($id)
 $rule=New-Object Security.AccessControl.FileSystemAccessRule($sid,'FullControl','${directory ? 'ContainerInherit,ObjectInherit' : 'None'}','None','Allow')
 [void]$acl.AddAccessRule($rule)
}
[IO.${directory ? 'Directory' : 'File'}]::SetAccessControl($target,$acl)
$actual=[IO.${directory ? 'Directory' : 'File'}]::GetAccessControl($target)
if(-not $actual.AreAccessRulesProtected) { throw 'acl_not_protected' }
foreach($rule in $actual.Access) {
 $id=$rule.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value
 if($rule.AccessControlType -eq 'Allow' -and $id -notin $ids) { throw 'unexpected_acl' }
}
`;
  try { execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: 'pipe', windowsHide: true, timeout: 15_000 }); }
  catch { throw new StartupError('ACL_SETUP_FAILED'); }
}
export function secureDirectory(path: string): void {
  startupStep('DATA_DIR_ACCESS_FAILED', () => {
    rejectSymlink(path);
    mkdirSync(path, { recursive: true, mode: 0o700 });
  });
  startupStep('ACL_SETUP_FAILED', () => {
    if (process.platform === 'win32') protectWindows(path, true);
    else chmodSync(path, 0o700);
  });
}
export function secureFile(path: string): void {
  startupStep('ACL_SETUP_FAILED', () => {
    rejectSymlink(path);
    if (!existsSync(path)) return;
    if (process.platform === 'win32') protectWindows(path, false);
    else chmodSync(path, 0o600);
  });
}
const credentialsSchema = z.object({
  cookie: z.array(z.record(z.string(), z.unknown())), imei: z.string().min(1), userAgent: z.string().min(1), language: z.string().optional(),
}).strict();
export interface SessionStorage {
  load(): Promise<Credentials | null>;
  save(credentials: Credentials): Promise<void>;
  showQr(image: string): Promise<void>;
  clearQr(): Promise<void>;
}
export class FileSessionStore implements SessionStorage {
  private readonly filename: string;
  readonly qrPath: string;
  constructor(private readonly directory: string) {
    secureDirectory(directory);
    this.filename = join(directory, 'session.json');
    this.qrPath = join(directory, 'qr.png');
  }
  async load(): Promise<Credentials | null> {
    if (!existsSync(this.filename)) return null;
    secureFile(this.filename);
    try { return credentialsSchema.parse(JSON.parse(readFileSync(this.filename, 'utf8'))) as Credentials; }
    catch { throw new Error('File phiên Zalo không hợp lệ; cần đăng nhập lại bằng QR local'); }
  }
  async save(credentials: Credentials): Promise<void> {
    const data = credentialsSchema.parse(credentials);
    const temporary = join(this.directory, `session-${randomUUID()}.tmp`);
    let fd: number | undefined;
    try {
      fd = openSync(temporary, 'wx', 0o600);
      writeFileSync(fd, JSON.stringify(data)); fsyncSync(fd); closeSync(fd); fd = undefined;
      renameSync(temporary, this.filename);
      secureFile(this.filename);
    } finally {
      if (fd !== undefined) closeSync(fd);
      if (existsSync(temporary)) unlinkSync(temporary);
    }
  }
  async showQr(image: string): Promise<void> {
    const content = image.replace(/^data:image\/png;base64,/, '');
    if (!/^[A-Za-z0-9+/=\r\n]+$/.test(content) || content.length > 2_000_000) throw new Error('QR không hợp lệ');
    rejectSymlink(this.qrPath);
    writeFileSync(this.qrPath, Buffer.from(content, 'base64'), { mode: 0o600 });
    secureFile(this.qrPath);
  }
  async clearQr(): Promise<void> { if (existsSync(this.qrPath)) { rejectSymlink(this.qrPath); unlinkSync(this.qrPath); } }
}

function processAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return !(error && typeof error === 'object' && 'code' in error && error.code === 'ESRCH'); }
}
/** Reclaim only a verified stale lock; an active or malformed lock fails closed. */
export function acquireProcessLock(directory: string): () => void {
  const filename = join(directory, 'server.lock');
  const nonce = randomUUID();
  const create = (): void => {
    const fd = openSync(filename, 'wx', 0o600);
    try { writeFileSync(fd, JSON.stringify({ pid: process.pid, nonce })); fsyncSync(fd); }
    finally { closeSync(fd); }
  };
  try { create(); }
  catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST')) throw new StartupError('SERVER_LOCK_FAILED');
    let before: Buffer, current: { pid?: unknown; nonce?: unknown };
    try { before = readFileSync(filename); current = JSON.parse(before.toString()) as typeof current; }
    catch { throw new StartupError('SERVER_LOCK_EXISTS'); }
    if (!Number.isInteger(current.pid) || Number(current.pid) <= 0 || typeof current.nonce !== 'string' || processAlive(Number(current.pid))) throw new StartupError('SERVER_LOCK_EXISTS');
    try {
      if (!readFileSync(filename).equals(before)) throw new StartupError('SERVER_LOCK_EXISTS');
      unlinkSync(filename); create();
    } catch (reclaimError) {
      if (reclaimError instanceof StartupError) throw reclaimError;
      throw new StartupError('SERVER_LOCK_FAILED');
    }
  }
  return () => {
    if (!existsSync(filename)) return;
    const current = JSON.parse(readFileSync(filename, 'utf8')) as { nonce: string };
    if (current.nonce === nonce) unlinkSync(filename);
  };
}
