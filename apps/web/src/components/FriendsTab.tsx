import { useEffect, useState } from 'react';
import { MessageSquare, RefreshCw, Search, Send, ShieldCheck, ShieldOff, UserMinus, UserPlus, X } from 'lucide-react';
import { api, type CustomerItem, type Friend } from '../api';

type Props = {
  isOnline: boolean;
  onToast: (msg: string, type?: 'success' | 'error') => void;
};

function toSlug(name: string, uid: string): string {
  const ascii = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/giu, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ascii || `user-${uid.slice(-6)}`;
}

export function FriendsTab({ isOnline, onToast }: Props) {
  const [friends, setFriends] = useState<Friend[]>([]);
  const [customers, setCustomers] = useState<CustomerItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');

  const [phoneInput, setPhoneInput] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<{ uid: string; displayName: string; zaloName: string; avatar: string } | null>(null);
  const [friendMsg, setFriendMsg] = useState('Xin chào, kết bạn nhé!');

  const [chatTarget, setChatTarget] = useState<Friend | null>(null);
  const [chatText, setChatText] = useState('');
  const [sendingChat, setSendingChat] = useState(false);

  const [grantTarget, setGrantTarget] = useState<Friend | null>(null);
  const [grantCustId, setGrantCustId] = useState('');
  const [grantCustName, setGrantCustName] = useState('');
  const [grantRole, setGrantRole] = useState<'store_manager' | 'owner'>('store_manager');
  const [granting, setGranting] = useState(false);

  const [confirmUnfriend, setConfirmUnfriend] = useState<Friend | null>(null);

  const loadFriends = async () => {
    if (!isOnline) return;
    setLoading(true);
    try {
      const [data, custData] = await Promise.all([api.getFriends(), api.getCustomers()]);
      setFriends(data.friends);
      setCustomers(custData.customers.filter((c) => c.status === 'active'));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Lỗi tải danh sách bạn bè', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFriends();
  }, [isOnline]);

  const filtered = friends.filter((f) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      f.displayName.toLowerCase().includes(q) ||
      f.zaloName.toLowerCase().includes(q) ||
      f.uid.includes(q) ||
      f.phoneNumber.includes(q)
    );
  });

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneInput.trim()) return;
    setLookupLoading(true);
    setLookupResult(null);
    try {
      const res = await api.lookupPhone(phoneInput.trim());
      if (res.status === 'found') {
        setLookupResult(res);
      } else {
        onToast('Không tìm thấy tài khoản Zalo cho số điện thoại này', 'error');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Lỗi tìm kiếm số điện thoại', 'error');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleAddFriend = async () => {
    if (!lookupResult) return;
    try {
      const res = await api.sendFriendRequest(lookupResult.uid, friendMsg);
      if (res.ok) {
        onToast(res.status === 'already_friend' ? 'Đã là bạn bè từ trước' : 'Đã gửi lời mời kết bạn!');
        setLookupResult(null);
        setPhoneInput('');
      } else {
        onToast(`Không thể kết bạn (${res.status})`, 'error');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Lỗi gửi lời mời kết bạn', 'error');
    }
  };

  const openGrantModal = (friend: Friend) => {
    setGrantTarget(friend);
    if (friend.existingCustomer) {
      setGrantCustId(friend.existingCustomer.customerId);
      setGrantCustName(friend.existingCustomer.customerName);
      setGrantRole(friend.existingCustomer.role === 'owner' ? 'owner' : 'store_manager');
    } else {
      setGrantCustName(friend.displayName);
      setGrantCustId(toSlug(friend.displayName, friend.uid));
    }
  };

  const handleGrantAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grantTarget || !grantCustId.trim() || !grantCustName.trim()) return;
    setGranting(true);
    try {
      await api.createCustomer(grantCustId.trim(), grantCustName.trim(), grantTarget.uid, grantRole);
      onToast(grantRole === 'store_manager' ? `Đã cấp quyền chủ cửa hàng cho ${grantTarget.displayName}` : `Đã cấp quyền chủ nhà hàng cho ${grantTarget.displayName}`);
      setGrantTarget(null);
      void loadFriends();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể cấp quyền', 'error');
    } finally {
      setGranting(false);
    }
  };

  const handleRevokeAccess = async (friend: Friend) => {
    try {
      await api.revokeFriendAccess(friend.uid);
      onToast(`Đã khóa quyền dùng bot của ${friend.displayName}`);
      void loadFriends();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể khóa quyền', 'error');
    }
  };

  const handleUnfriend = async (friend: Friend) => {
    try {
      await api.removeFriend(friend.uid);
      setFriends((prev) => prev.filter((f) => f.uid !== friend.uid));
      setConfirmUnfriend(null);
      onToast(`Đã xóa kết bạn với ${friend.displayName}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể xóa kết bạn', 'error');
    }
  };

  const handleSendDirect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatTarget || !chatText.trim()) return;
    setSendingChat(true);
    try {
      const res = await api.sendDirectMessage(chatTarget.uid, chatText.trim());
      if (res.status === 'confirmed') {
        onToast(`Đã gửi tin nhắn tới ${chatTarget.displayName}`);
        setChatTarget(null);
        setChatText('');
      } else {
        onToast(`Gửi tin nhắn chưa xác nhận (${res.code ?? res.status})`, 'error');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Lỗi gửi tin nhắn', 'error');
    } finally {
      setSendingChat(false);
    }
  };

  if (!isOnline) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500">
        Bot Zalo hiện chưa online. Vui lòng kết nối bot để xem và quản lý danh sách bạn bè.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Danh sách bạn bè ({friends.length})</h1>
          <p className="text-sm text-slate-500">Tìm kiếm, nhắn tin, kết bạn qua SĐT, cấp quyền dùng bot hoặc xóa kết bạn</p>
        </div>
        <button
          onClick={() => void loadFriends()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Tải lại
        </button>
      </div>

      {/* Tìm theo SĐT & Kết bạn */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="text-sm font-semibold text-slate-800">Tìm người dùng Zalo qua số điện thoại</h2>
        <form onSubmit={handleLookup} className="mt-3 flex flex-wrap gap-3">
          <input
            type="text"
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
            placeholder="Nhập SĐT (VD: 0912345678)"
            className="w-full max-w-xs rounded-lg border border-slate-200 px-3.5 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={lookupLoading}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Search className="h-4 w-4" />
            {lookupLoading ? 'Đang tìm...' : 'Tìm kiếm'}
          </button>
        </form>

        {lookupResult && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-blue-100 bg-blue-50/50 p-4">
            <div className="flex items-center gap-3">
              {lookupResult.avatar ? (
                <img src={lookupResult.avatar} alt={lookupResult.displayName} className="h-12 w-12 rounded-full object-cover" />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-100 font-bold text-blue-700">
                  {lookupResult.displayName.charAt(0).toUpperCase()}
                </div>
              )}
              <div>
                <div className="font-semibold text-slate-900">{lookupResult.displayName}</div>
                <div className="text-xs text-slate-500">UID: {lookupResult.uid}</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={friendMsg}
                onChange={(e) => setFriendMsg(e.target.value)}
                placeholder="Lời chào kết bạn"
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm"
              />
              <button
                onClick={() => void handleAddFriend()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
              >
                <UserPlus className="h-4 w-4" />
                Gửi kết bạn
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bộ lọc danh sách bạn bè */}
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Lọc bạn bè theo tên, UID hoặc số điện thoại..."
          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-4 pl-10 text-sm shadow-xs focus:border-blue-500 focus:outline-none"
        />
      </div>

      {/* Bảng danh sách bạn bè */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((friend) => (
          <div key={friend.uid} className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                {friend.avatar ? (
                  <img src={friend.avatar} alt={friend.displayName} className="h-11 w-11 shrink-0 rounded-full object-cover" />
                ) : (
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-100 font-semibold text-slate-600">
                    {friend.displayName.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="truncate font-semibold text-slate-900">{friend.displayName}</div>
                  <div className="truncate text-xs text-slate-500">
                    UID: {friend.uid}
                    {friend.phoneNumber ? ` • ${friend.phoneNumber}` : ''}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  onClick={() => setChatTarget(friend)}
                  title="Nhắn tin"
                  className="rounded-lg p-2 text-blue-600 hover:bg-blue-50"
                >
                  <MessageSquare className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setConfirmUnfriend(friend)}
                  title="Xóa kết bạn"
                  className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"
                >
                  <UserMinus className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
              {friend.authorized ? (
                <>
                  <span className="inline-flex items-center gap-1 truncate rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    Đang dùng bot ({friend.authorized.customerName})
                  </span>
                  <button
                    onClick={() => void handleRevokeAccess(friend)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-amber-700 hover:bg-amber-50"
                  >
                    <ShieldOff className="h-3.5 w-3.5" />
                    Khóa quyền
                  </button>
                </>
              ) : (
                <>
                  <span className="truncate rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-500">
                    {friend.existingCustomer ? `Đã khóa (${friend.existingCustomer.customerName})` : 'Chưa cấp quyền bot'}
                  </span>
                  <button
                    onClick={() => openGrantModal(friend)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {friend.existingCustomer ? 'Mở lại quyền' : 'Cấp quyền'}
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
        {!loading && filtered.length === 0 && (
          <div className="col-span-full rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
            Không tìm thấy bạn bè nào phù hợp.
          </div>
        )}
      </div>

      {/* Modal cấp quyền dùng bot */}
      {grantTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Cấp quyền dùng bot cho {grantTarget.displayName}</h3>
              <button onClick={() => setGrantTarget(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleGrantAccess} className="mt-4 space-y-3">
              <label className="block text-sm font-medium text-slate-700">
                Vai trò
                <select value={grantRole} onChange={(e) => setGrantRole(e.target.value as 'store_manager' | 'owner')} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
                  <option value="store_manager">Chủ cửa hàng — không gửi lời mời kết bạn</option>
                  <option value="owner">Chủ nhà hàng — toàn quyền</option>
                </select>
              </label>
              {customers.length > 0 && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Chọn khách hàng có sẵn (tùy chọn)</label>
                  <select
                    value={customers.some((c) => c.id === grantCustId) ? grantCustId : ''}
                    onChange={(e) => {
                      const found = customers.find((c) => c.id === e.target.value);
                      if (found) {
                        setGrantCustId(found.id);
                        setGrantCustName(found.displayName);
                      }
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
                  >
                    <option value="">-- Tạo mới bên dưới --</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.displayName} ({c.id})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Mã tài khoản (không dấu)</label>
                <input
                  type="text"
                  value={grantCustId}
                  onChange={(e) => setGrantCustId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Tên hiển thị</label>
                <input
                  type="text"
                  value={grantCustName}
                  onChange={(e) => setGrantCustName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  required
                />
              </div>
              <p className="text-xs text-slate-400">UID Zalo: {grantTarget.uid}</p>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setGrantTarget(null)} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={granting}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {granting ? 'Đang lưu...' : 'Xác nhận cấp quyền'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal nhắn tin trực tiếp */}
      {chatTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Nhắn tin tới {chatTarget.displayName}</h3>
              <button onClick={() => setChatTarget(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSendDirect} className="mt-4 space-y-4">
              <textarea
                rows={4}
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Nhập nội dung tin nhắn..."
                className="w-full rounded-xl border border-slate-200 p-3 text-sm focus:border-blue-500 focus:outline-none"
                required
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setChatTarget(null)} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={sendingChat}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  {sendingChat ? 'Đang gửi...' : 'Gửi tin nhắn'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal xác nhận xóa kết bạn */}
      {confirmUnfriend && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">Xác nhận xóa kết bạn</h3>
            <p className="mt-2 text-sm text-slate-600">
              Bạn có chắc muốn xóa kết bạn với <strong>{confirmUnfriend.displayName}</strong> (UID: {confirmUnfriend.uid})?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setConfirmUnfriend(null)} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
                Hủy
              </button>
              <button
                onClick={() => void handleUnfriend(confirmUnfriend)}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700"
              >
                Xóa kết bạn
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
