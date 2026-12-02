export type NormalizedMessage = {
  accountKey: string;
  messageId: string;
  threadId: string;
  senderUid: string;
  threadType: 'private' | 'group';
  isSelf: boolean;
  receivedAt: number;
  text: string;
};

export type AuthContext = Readonly<{
  customerId: string;
  allowedUserId: string;
  accountKey: string;
  senderUid: string;
  threadId: string;
  role: 'owner' | 'store_manager';
}>;
export type TurnContext = AuthContext & Readonly<{ inboundId: string }>;
export type ReplyTarget = Pick<AuthContext, 'accountKey' | 'threadId' | 'senderUid'> & { canSend?: () => boolean };
export type SendOutcome =
  | { status: 'confirmed'; remoteMessageId: string }
  | { status: 'rejected' | 'unknown'; code: string };
export type StyledNotification={text:string;styles:{start:number;len:number;st:string}[]};
export type GroupJoinPreview = {status:'ready';groupId:string;name:string;memberCount:number;approvalRequired:boolean}
  | {status:'unavailable'|'restricted'};
export type GroupJoinOutcome = {status:'joined'|'not_member'|'approval_required'|'unknown'|'rejected'|'restricted'};
export type ContactLookup={status:'found';uid:string;name:string}|{status:'not_found'|'restricted'};
export type ContactOutcome={status:'requested'|'already_friend'|'unknown'|'rejected'|'restricted'};
export type GroupMembers={status:'ready';botMember:boolean;complete:boolean;members:{uid:string;name:string}[]}|{status:'unavailable'|'restricted'};
export type GroupText={groupId:string;text:string;tagAll:boolean;memberUids:string[]};
export interface ZaloGateway {
  start(onMessage: (message: NormalizedMessage) => Promise<void>): Promise<void>;
  stop(): Promise<void>;
  sendText(target: ReplyTarget, text: string): Promise<SendOutcome>;
  sendNotification?(target: ReplyTarget, notification: StyledNotification): Promise<SendOutcome>;
  getGroupJoinPreview?(target:ReplyTarget,link:string):Promise<GroupJoinPreview>;
  joinGroup?(target:ReplyTarget,link:string,groupId:string):Promise<GroupJoinOutcome>;
  checkGroupMembership?(target:ReplyTarget,groupId:string):Promise<GroupJoinOutcome>;
  lookupContact?(target:ReplyTarget,phone:string):Promise<ContactLookup>;
  requestContact?(target:ReplyTarget,uid:string):Promise<ContactOutcome>;
  getGroupMembers?(target:ReplyTarget,groupId:string):Promise<GroupMembers>;
  sendGroupText?(target:ReplyTarget,payload:GroupText):Promise<SendOutcome>;
}
export type ChatMessage = { role: 'user' | 'model'; text: string };
export type ToolProposal = { name: string; args: unknown };
export type ToolDeclaration = { name: string; description: string; parametersJsonSchema: Record<string, unknown> };
export type AiInput = {
  messages: ChatMessage[];
  tools: ToolDeclaration[];
  /** Backend-owned clock only; serialized into systemInstruction, never history. */
  backendTimeContext?: string;
  // Local hooks only. They are never serialized into Google's request.
  beforeRequest?: (kind: 'count' | 'generate') => string;
  recordResult?: (id: string, status: string, usage: Usage, diagnostics?: Record<string, string | number>) => void;
};
export type Usage = { input?: number; output?: number; total?: number; thinking?: number; finishReason?: string };
export type AiResponse = (
  | { kind: 'text'; text: string }
  | { kind: 'tools'; calls: ToolProposal[] }
  | { kind: 'blocked' }
  | { kind: 'empty' }
  | { kind: 'output_limit' }
) & { usage: Usage };
export interface AiProvider {
  generate(input: AiInput, signal: AbortSignal): Promise<AiResponse>;
  countTokens(input: AiInput, signal: AbortSignal): Promise<number>;
}
export type SafeLog = (event: string, fields?: Record<string, string | number | boolean>) => void;
