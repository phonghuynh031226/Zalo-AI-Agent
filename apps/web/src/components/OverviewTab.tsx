import { AlertTriangle, Bot, CalendarClock, CheckCircle2, RefreshCw, ShieldAlert, StickyNote, Users, UsersRound } from 'lucide-react';
import type { BotStatusResponse } from '../api';

type Props = {
  statusData: BotStatusResponse | null;
  loading: boolean;
  onRefresh: () => void;
  onResetBreakers: () => Promise<void>;
  onNavigate: (tab: 'friends' | 'groups' | 'notes') => void;
};

export function OverviewTab({ statusData, loading, onRefresh, onResetBreakers, onNavigate }: Props) {
  const isOnline = statusData?.status === 'online';
  const summary = statusData?.summary;
  const account = statusData?.account;
  const hasBreaker = Boolean(summary?.groupJoinBreakerOpen || summary?.zaloActionBreakerOpen);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tổng quan hệ thống</h1>
          <p className="text-sm text-slate-500">Theo dõi trạng thái kết nối Zalo Bot và dữ liệu vận hành</p>
        </div>
        <button
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Làm mới
        </button>
      </div>

      {hasBreaker && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold">Cảnh báo hạn chế thao tác Zalo (Circuit Breaker đang mở)</p>
              <p className="text-sm text-amber-700">
                {summary?.groupJoinBreakerOpen && 'Vào nhóm tự động đang tạm khóa. '}
                {summary?.zaloActionBreakerOpen && 'Thao tác chủ động Zalo đang tạm khóa.'}
              </p>
            </div>
          </div>
          <button
            onClick={() => void onResetBreakers()}
            className="rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-amber-700"
          >
            Mở lại thao tác
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-2">
          <div className="flex flex-wrap items-center gap-4">
            {account?.avatar ? (
              <img src={account.avatar} alt={account.displayName} className="h-16 w-16 rounded-full border border-slate-200 object-cover" />
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-blue-50 text-blue-600">
                <Bot className="h-8 w-8" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="truncate text-lg font-bold text-slate-900">
                  {account?.displayName || 'Zalo AI Assistant'}
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    isOnline ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                  }`}
                >
                  {isOnline ? <CheckCircle2 className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
                  {statusData?.status ?? 'offline'}
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-500">
                {account ? `UID: ${account.ownId}${account.phoneNumber ? ` • SĐT: ${account.phoneNumber}` : ''}` : 'Bot chưa đăng nhập hoặc đang mất kết nối'}
              </p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <button
              onClick={() => onNavigate('friends')}
              className="rounded-xl border border-slate-100 bg-slate-50 p-4 text-left transition hover:border-blue-200 hover:bg-blue-50/50"
            >
              <Users className="h-5 w-5 text-blue-600" />
              <div className="mt-2 text-2xl font-bold text-slate-900">{summary?.botContacts ?? 0}</div>
              <div className="text-xs font-medium text-slate-500">Danh bạ đã lưu</div>
            </button>
            <button
              onClick={() => onNavigate('groups')}
              className="rounded-xl border border-slate-100 bg-slate-50 p-4 text-left transition hover:border-blue-200 hover:bg-blue-50/50"
            >
              <UsersRound className="h-5 w-5 text-indigo-600" />
              <div className="mt-2 text-2xl font-bold text-slate-900">{summary?.groupBindings ?? 0}</div>
              <div className="text-xs font-medium text-slate-500">Nhóm đã gắn kết</div>
            </button>
            <button
              onClick={() => onNavigate('notes')}
              className="rounded-xl border border-slate-100 bg-slate-50 p-4 text-left transition hover:border-blue-200 hover:bg-blue-50/50"
            >
              <StickyNote className="h-5 w-5 text-amber-600" />
              <div className="mt-2 text-2xl font-bold text-slate-900">{summary?.notes ?? 0}</div>
              <div className="text-xs font-medium text-slate-500">Ghi chú hiện có</div>
            </button>
            <button
              onClick={() => onNavigate('notes')}
              className="rounded-xl border border-slate-100 bg-slate-50 p-4 text-left transition hover:border-blue-200 hover:bg-blue-50/50"
            >
              <CalendarClock className="h-5 w-5 text-emerald-600" />
              <div className="mt-2 text-2xl font-bold text-slate-900">{summary?.scheduledJobs ?? 0}</div>
              <div className="text-xs font-medium text-slate-500">Lịch nhắc đang chờ</div>
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <h3 className="text-base font-semibold text-slate-900">Đăng nhập QR Zalo</h3>
          {isOnline ? (
            <div className="mt-4 flex flex-col items-center justify-center rounded-xl bg-emerald-50/60 p-6 text-center">
              <CheckCircle2 className="h-10 w-10 text-emerald-600" />
              <p className="mt-3 text-sm font-medium text-emerald-900">Bot đang hoạt động bình thường</p>
              <p className="mt-1 text-xs text-emerald-700">Phiên đăng nhập Zalo đang online.</p>
            </div>
          ) : statusData?.hasQr ? (
            <div className="mt-4 flex flex-col items-center text-center">
              <img src={`/api/qr?t=${Date.now()}`} alt="Zalo QR" className="h-44 w-44 rounded-lg border border-slate-200 object-contain p-1" />
              <p className="mt-2 text-xs text-slate-500">Mở ứng dụng Zalo trên điện thoại và quét mã để đăng nhập bot.</p>
            </div>
          ) : (
            <div className="mt-4 rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">
              Không có mã QR khả dụng. Hãy khởi động server bot (`pnpm dev`) để tạo mã QR nếu cần đăng nhập lại.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
