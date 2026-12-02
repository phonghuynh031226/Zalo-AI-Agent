import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import Fastify from 'fastify';
import { z } from 'zod';
import {
  buildSessionCookie,
  isValidPasswordHash,
  LoginRateLimiter,
  parseCookie,
  SESSION_COOKIE_NAME,
  SessionManager,
  verifyPassword,
} from './auth.js';
import type { Store } from './db/store.js';
import { StartupError } from './startup-errors.js';
import type { ZcaGateway } from './zalo/gateway.js';

export type AppDependencies = {
  gateway?: ZcaGateway;
  store?: Store;
  accountKey?: string;
  dataDir?: string;
  adminPasswordHash?: string;
  sessionTtlMs?: number;
  now?: () => number;
  rateLimiter?: LoginRateLimiter;
};

const loginSchema = z.object({ password: z.string().min(1).max(256) });
const phoneSchema = z.object({ phone: z.string().trim().regex(/^(?:0|\+84)[35789]\d{8}$/) });
const friendReqSchema = z.object({ uid: z.string().regex(/^\d{1,32}$/), message: z.string().max(200).optional() });
const sendMsgSchema = z.object({ uid: z.string().regex(/^\d{1,32}$/), text: z.string().trim().min(1).max(2000) });
const groupSendSchema = z.object({
  text: z.string().trim().min(1).max(1500),
  tagAll: z.boolean().optional(),
  mentions: z.array(z.object({ uid: z.string().regex(/^\d{1,32}$/), name: z.string().trim().min(1).max(100) })).max(50).optional(),
});
const joinGroupSchema = z.object({ link: z.string().trim().min(1).max(500) });
const assignGroupSchema = z.object({ customerId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/), name: z.string().trim().min(1).max(200) });
const createCustomerSchema = z.object({
  customerId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  displayName: z.string().trim().min(1).max(200),
  uid: z.string().regex(/^\d{1,32}$/),
  role: z.enum(['owner', 'store_manager']).default('owner'),
});

export function buildApp(zaloStatus: () => string, deps: AppDependencies = {}) {
  const hasDashboardDeps = Boolean(deps.gateway || deps.store || deps.adminPasswordHash !== undefined);
  if (hasDashboardDeps && (!deps.adminPasswordHash || !isValidPasswordHash(deps.adminPasswordHash))) {
    throw new StartupError('MISSING_ADMIN_PASSWORD_HASH');
  }

  const app = Fastify({ logger: false, trustProxy: true });
  const now = deps.now ?? (() => Date.now());
  const sessionTtlMs = deps.sessionTtlMs ?? 12 * 60 * 60 * 1000;
  const sessions = new SessionManager(sessionTtlMs);
  const rateLimiter = deps.rateLimiter ?? new LoginRateLimiter();

  const isHttpsRequest = (headers: Record<string, string | string[] | undefined>, protocol: string) =>
    headers['x-forwarded-proto'] === 'https' || protocol === 'https';

  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0] ?? '';
    if (!path.startsWith('/api/') || path.startsWith('/api/auth/')) return;
    const token = parseCookie(request.headers.cookie, SESSION_COOKIE_NAME);
    if (!sessions.validate(token, now())) {
      return reply.code(401).send({ error: 'Chưa đăng nhập hoặc phiên đã hết hạn' });
    }
  });

  app.get('/health', async (_request, reply) => {
    const zalo = zaloStatus();
    return reply.code(zalo === 'online' ? 200 : 503).send({ status: zalo === 'online' ? 'ok' : 'degraded', zalo });
  });

  app.post('/api/auth/login', async (request, reply) => {
    if (!deps.adminPasswordHash) {
      return reply.code(503).send({ error: 'Dashboard chưa được cấu hình mật khẩu' });
    }
    const currentNow = now();
    const clientIp = request.ip || 'unknown';
    const limit = rateLimiter.check(clientIp, currentNow);
    if (!limit.allowed) {
      if (limit.retryAfterSec) reply.header('Retry-After', String(limit.retryAfterSec));
      return reply.code(429).send({ error: 'Quá nhiều lần thử đăng nhập. Vui lòng thử lại sau.' });
    }

    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success || !verifyPassword(parsed.data.password, deps.adminPasswordHash)) {
      rateLimiter.recordFailure(clientIp, currentNow);
      return reply.code(401).send({ error: 'Thông tin đăng nhập không hợp lệ' });
    }

    rateLimiter.recordSuccess(clientIp);
    const token = sessions.create(currentNow);
    const cookie = buildSessionCookie(token, Math.floor(sessionTtlMs / 1000), isHttpsRequest(request.headers, request.protocol));
    reply.header('Set-Cookie', cookie);
    return { ok: true };
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const token = parseCookie(request.headers.cookie, SESSION_COOKIE_NAME);
    sessions.revoke(token);
    const cookie = buildSessionCookie('', 0, isHttpsRequest(request.headers, request.protocol));
    reply.header('Set-Cookie', cookie);
    return { ok: true };
  });

  app.get('/api/auth/me', async (request, reply) => {
    const token = parseCookie(request.headers.cookie, SESSION_COOKIE_NAME);
    if (!sessions.validate(token, now())) {
      return reply.code(401).send({ authenticated: false });
    }
    return { authenticated: true };
  });

  const requireOnline = async (reply: { code: (n: number) => { send: (v: unknown) => unknown } }) => {
    if (!deps.gateway) {
      await reply.code(503).send({ error: 'Gateway chưa sẵn sàng' });
      return false;
    }
    if (zaloStatus() !== 'online') {
      await reply.code(503).send({ error: 'Bot Zalo hiện chưa online. Vui lòng quét QR hoặc kiểm tra kết nối.' });
      return false;
    }
    return true;
  };

  app.get('/api/status', async () => {
    const status = zaloStatus();
    const account = status === 'online' && deps.gateway ? await deps.gateway.getAccountInfo() : null;
    const summary = deps.store && deps.accountKey ? deps.store.getDashboardSummary(deps.accountKey) : null;
    const qrPath = deps.dataDir ? join(deps.dataDir, 'sessions', 'qr.png') : '';
    const hasQr = Boolean(qrPath && existsSync(qrPath) && status !== 'online');
    return { status, account, summary, hasQr };
  });

  app.get('/api/qr', async (_request, reply) => {
    const qrPath = deps.dataDir ? join(deps.dataDir, 'sessions', 'qr.png') : '';
    if (!qrPath || !existsSync(qrPath)) return reply.code(404).send({ error: 'Không có mã QR' });
    return reply.type('image/png').send(readFileSync(qrPath));
  });

  app.post('/api/breakers/reset', async (_request, reply) => {
    if (!deps.store || !deps.accountKey) return reply.code(503).send({ error: 'Store chưa sẵn sàng' });
    deps.store.resetBreakers(deps.accountKey);
    return { ok: true };
  });

  app.get('/api/friends', async (_request, reply) => {
    if (!(await requireOnline(reply))) return;
    try {
      const friends = await deps.gateway!.listFriends();
      const authRows = deps.store && deps.accountKey ? deps.store.listAuthorizedUids(deps.accountKey) : [];
      const authMap = new Map(authRows.map((r) => [r.uid, r]));
      return {
        friends: friends.map((f) => {
          const auth = authMap.get(f.uid);
          const isActive = Boolean(auth && auth.status === 'active' && auth.customerStatus === 'active');
          return {
            ...f,
            authorized: isActive && auth ? { customerId: auth.customerId, customerName: auth.customerName, role: auth.role } : null,
            existingCustomer: auth ? { customerId: auth.customerId, customerName: auth.customerName, role: auth.role, status: auth.status } : null,
          };
        }),
      };
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : 'Không tải được danh sách bạn bè' });
    }
  });

  app.post('/api/friends/:uid/revoke', async (request, reply) => {
    if (!deps.store || !deps.accountKey) return reply.code(503).send({ error: 'Store chưa sẵn sàng' });
    const { uid } = request.params as { uid: string };
    if (!/^\d{1,32}$/.test(uid)) return reply.code(400).send({ error: 'UID không hợp lệ' });
    deps.store.blockUser(deps.accountKey, uid);
    return { ok: true };
  });

  app.post('/api/friends/lookup', async (request, reply) => {
    if (!(await requireOnline(reply))) return;
    const parsed = phoneSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Số điện thoại Việt Nam không hợp lệ' });
    return deps.gateway!.findUserByPhone(parsed.data.phone);
  });

  app.post('/api/friends/request', async (request, reply) => {
    if (!(await requireOnline(reply))) return;
    const parsed = friendReqSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Dữ liệu không hợp lệ' });
    return deps.gateway!.addFriend(parsed.data.uid, parsed.data.message);
  });

  app.delete('/api/friends/:uid', async (request, reply) => {
    if (!(await requireOnline(reply))) return;
    const { uid } = request.params as { uid: string };
    if (!/^\d{1,32}$/.test(uid)) return reply.code(400).send({ error: 'UID không hợp lệ' });
    try {
      return await deps.gateway!.removeFriend(uid);
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : 'Không thể xóa kết bạn' });
    }
  });

  app.post('/api/messages/send', async (request, reply) => {
    if (!(await requireOnline(reply))) return;
    const parsed = sendMsgSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Dữ liệu tin nhắn không hợp lệ' });
    return deps.gateway!.sendDirectMessage(parsed.data.uid, parsed.data.text);
  });

  app.get('/api/groups', async (_request, reply) => {
    if (!(await requireOnline(reply))) return;
    try {
      const groups = await deps.gateway!.listGroups();
      const bindings = deps.store && deps.accountKey ? deps.store.listGroupBindings(deps.accountKey) : [];
      return { groups, bindings };
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : 'Không tải được danh sách nhóm' });
    }
  });

  app.get('/api/groups/:groupId/members', async (request, reply) => {
    if (!(await requireOnline(reply))) return;
    const { groupId } = request.params as { groupId: string };
    if (!/^\d{1,32}$/.test(groupId)) return reply.code(400).send({ error: 'ID nhóm không hợp lệ' });
    return deps.gateway!.getGroupDetailMembers(groupId);
  });

  app.post('/api/groups/:groupId/send', async (request, reply) => {
    if (!(await requireOnline(reply))) return;
    const { groupId } = request.params as { groupId: string };
    const parsed = groupSendSchema.safeParse(request.body);
    if (!/^\d{1,32}$/.test(groupId) || !parsed.success) return reply.code(400).send({ error: 'Dữ liệu gửi nhóm không hợp lệ' });
    return deps.gateway!.sendGroupMessageDirect(groupId, parsed.data.text, parsed.data.tagAll ?? false, parsed.data.mentions ?? []);
  });

  app.post('/api/groups/join', async (request, reply) => {
    if (!(await requireOnline(reply))) return;
    const parsed = joinGroupSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Link nhóm không hợp lệ' });
    return deps.gateway!.joinGroupByLink(parsed.data.link);
  });

  app.post('/api/groups/:groupId/leave', async (request, reply) => {
    if (!(await requireOnline(reply))) return;
    const { groupId } = request.params as { groupId: string };
    if (!/^\d{1,32}$/.test(groupId)) return reply.code(400).send({ error: 'ID nhóm không hợp lệ' });
    try {
      return await deps.gateway!.leaveGroupById(groupId);
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : 'Không thể rời nhóm' });
    }
  });

  app.get('/api/notes', async (_request, reply) => {
    if (!deps.store) return reply.code(503).send({ error: 'Store chưa sẵn sàng' });
    return { notes: deps.store.listAllNotes() };
  });

  app.delete('/api/notes/:id', async (request, reply) => {
    if (!deps.store) return reply.code(503).send({ error: 'Store chưa sẵn sàng' });
    const { id } = request.params as { id: string };
    return { ok: deps.store.deleteNoteById(id) };
  });

  app.post('/api/notes/:id/done', async (request, reply) => {
    if (!deps.store) return reply.code(503).send({ error: 'Store chưa sẵn sàng' });
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { done?: boolean };
    return { ok: deps.store.toggleNoteDoneById(id, body.done ?? true) };
  });

  app.get('/api/group-schedules', async (_request, reply) => {
    if (!deps.store || !deps.accountKey) return reply.code(503).send({ error: 'Store chưa sẵn sàng' });
    return { schedules: deps.store.listAllGroupSchedules(deps.accountKey) };
  });

  app.post('/api/group-schedules/:id/cancel', async (request, reply) => {
    if (!deps.store || !deps.accountKey) return reply.code(503).send({ error: 'Store chưa sẵn sàng' });
    const { id } = request.params as { id: string };
    return { ok: deps.store.cancelGroupScheduleById(deps.accountKey, id) };
  });

  app.get('/api/jobs', async (_request, reply) => {
    if (!deps.store) return reply.code(503).send({ error: 'Store chưa sẵn sàng' });
    return { jobs: deps.store.listAllJobs() };
  });

  app.post('/api/jobs/:id/cancel', async (request, reply) => {
    if (!deps.store) return reply.code(503).send({ error: 'Store chưa sẵn sàng' });
    const { id } = request.params as { id: string };
    return { ok: deps.store.cancelJobById(id) };
  });

  app.get('/api/customers', async (_request, reply) => {
    if (!deps.store) return reply.code(503).send({ error: 'Store chưa sẵn sàng' });
    return { customers: deps.store.listCustomers() };
  });

  app.post('/api/customers', async (request, reply) => {
    if (!deps.store || !deps.accountKey) return reply.code(503).send({ error: 'Store chưa sẵn sàng' });
    const parsed = createCustomerSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Thông tin khách hàng hoặc UID không hợp lệ' });
    try {
      if (parsed.data.role === 'store_manager') {
        deps.store.addCustomer(parsed.data.customerId, parsed.data.displayName);
        deps.store.addStoreManager(parsed.data.customerId, parsed.data.uid, deps.accountKey);
      } else deps.store.addOwner(parsed.data.customerId, parsed.data.displayName, parsed.data.uid, deps.accountKey);
      return { ok: true };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : 'Không thể thêm tài khoản' });
    }
  });

  app.post('/api/groups/:groupId/assign', async (request, reply) => {
    if (!deps.store || !deps.accountKey) return reply.code(503).send({ error: 'Store chưa sẵn sàng' });
    const { groupId } = request.params as { groupId: string };
    const parsed = assignGroupSchema.safeParse(request.body);
    if (!/^\d{1,32}$/.test(groupId) || !parsed.success) return reply.code(400).send({ error: 'Dữ liệu gán nhóm không hợp lệ' });
    try {
      const assigned = deps.store.assignGroupToCustomer(deps.accountKey, parsed.data.customerId, groupId, parsed.data.name);
      return { ok: true, ...assigned };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : 'Không thể gán nhóm' });
    }
  });

  app.delete('/api/groups/:groupId/binding', async (request, reply) => {
    if (!deps.store || !deps.accountKey) return reply.code(503).send({ error: 'Store chưa sẵn sàng' });
    const { groupId } = request.params as { groupId: string };
    if (!/^\d{1,32}$/.test(groupId)) return reply.code(400).send({ error: 'ID nhóm không hợp lệ' });
    return { ok: deps.store.unassignGroup(deps.accountKey, groupId) };
  });

  return app;
}
