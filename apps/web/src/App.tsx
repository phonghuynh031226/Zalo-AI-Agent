import { useCallback, useEffect, useState } from 'react';
import { Bot, LayoutDashboard, LogOut, StickyNote, Users, UsersRound } from 'lucide-react';
import { api, setOnUnauthorized, type BotStatusResponse } from './api';
import { OverviewTab } from './components/OverviewTab';
import { FriendsTab } from './components/FriendsTab';
import { GroupsTab } from './components/GroupsTab';
import { NotesJobsTab } from './components/NotesJobsTab';
import { LoginScreen } from './components/LoginScreen';

type Tab = 'overview' | 'friends' | 'groups' | 'notes';

export default function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [tab, setTab] = useState<Tab>('overview');
  const [statusData, setStatusData] = useState<BotStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const showToast = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast((curr) => (curr?.msg === msg ? null : curr)), 4000);
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      setAuthenticated(false);
      setStatusData(null);
    });
    return () => setOnUnauthorized(null);
  }, []);

  useEffect(() => {
    api
      .me()
      .then(() => setAuthenticated(true))
      .catch(() => setAuthenticated(false))
      .finally(() => setAuthChecked(true));
  }, []);

  const fetchStatus = useCallback(async () => {
    if (!authenticated) return;
    setLoadingStatus(true);
    try {
      const data = await api.getStatus();
      setStatusData(data);
    } catch {
      setStatusData(null);
    } finally {
      setLoadingStatus(false);
    }
  }, [authenticated]);

  useEffect(() => {
    if (!authenticated) return;
    void fetchStatus();
    const timer = setInterval(() => void fetchStatus(), 15000);
    return () => clearInterval(timer);
  }, [authenticated, fetchStatus]);

  const handleLogout = async () => {
    try {
      await api.logout();
    } finally {
      setAuthenticated(false);
      setStatusData(null);
    }
  };

  const handleResetBreakers = async () => {
    try {
      await api.resetBreakers();
      showToast('Đã mở lại các thao tác Zalo');
      void fetchStatus();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi mở lại thao tác', 'error');
    }
  };

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Đang kiểm tra phiên đăng nhập...
      </div>
    );
  }

  if (!authenticated) {
    return <LoginScreen onLoginSuccess={() => setAuthenticated(true)} />;
  }

  const isOnline = statusData?.status === 'online';

  const navItems: Array<{ id: Tab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Tổng quan', icon: LayoutDashboard },
    { id: 'friends', label: 'Bạn bè', icon: Users },
    { id: 'groups', label: 'Nhóm chat', icon: UsersRound },
    { id: 'notes', label: 'Ghi chú & Lịch nhắc', icon: StickyNote },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 md:flex-row">
      {/* Sidebar */}
      <aside className="flex w-full shrink-0 flex-col justify-between border-b border-slate-200 bg-white md:w-64 md:border-r md:border-b-0">
        <div>
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
                <Bot className="h-5 w-5" />
              </div>
              <div>
                <div className="font-bold text-slate-900">Zalo Bot Admin</div>
                <div className="flex items-center gap-1.5 text-xs text-slate-500">
                  <span className={`h-2 w-2 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                  {statusData?.status ?? 'Chưa kết nối server'}
                </div>
              </div>
            </div>
            <button
              onClick={() => void handleLogout()}
              title="Đăng xuất"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 md:hidden"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>

          <nav className="flex gap-1 overflow-x-auto p-3 md:flex-col">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex shrink-0 items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                    active
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden border-t border-slate-100 p-3 md:block">
          <button
            onClick={() => void handleLogout()}
            className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium text-rose-600 transition hover:bg-rose-50"
          >
            <LogOut className="h-4 w-4" />
            Đăng xuất
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-5 md:p-8">
        <div className="mx-auto max-w-6xl">
          {tab === 'overview' && (
            <OverviewTab
              statusData={statusData}
              loading={loadingStatus}
              onRefresh={() => void fetchStatus()}
              onResetBreakers={handleResetBreakers}
              onNavigate={setTab}
            />
          )}
          {tab === 'friends' && <FriendsTab isOnline={isOnline} onToast={showToast} />}
          {tab === 'groups' && <GroupsTab isOnline={isOnline} onToast={showToast} />}
          {tab === 'notes' && <NotesJobsTab onToast={showToast} />}
        </div>
      </main>

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed right-5 bottom-5 z-50 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg ${
            toast.type === 'error' ? 'bg-rose-600' : 'bg-slate-900'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
