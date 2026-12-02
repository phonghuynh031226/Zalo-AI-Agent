import { useEffect, useState } from 'react';
import { Link2, LogOut, RefreshCw, Search, Send, UserPlus, Users, UsersRound, X } from 'lucide-react';
import { api, type CustomerItem, type GroupBinding, type GroupMember, type ZaloGroup } from '../api';

type Props = {
  isOnline: boolean;
  onToast: (msg: string, type?: 'success' | 'error') => void;
};

export function GroupsTab({ isOnline, onToast }: Props) {
  const [groups, setGroups] = useState<ZaloGroup[]>([]);
  const [bindings, setBindings] = useState<GroupBinding[]>([]);
  const [customers, setCustomers] = useState<CustomerItem[]>([]);
  const [selectedCustomerFilter, setSelectedCustomerFilter] = useState<string>('all');
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');

  const [joinLink, setJoinLink] = useState('');
  const [joining, setJoining] = useState(false);

  const [selectedGroup, setSelectedGroup] = useState<ZaloGroup | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [groupMsg, setGroupMsg] = useState('');
  const [tagAll, setTagAll] = useState(false);
  const [selectedMentions, setSelectedMentions] = useState<Array<{ uid: string; name: string }>>([]);
  const [sendingMsg, setSendingMsg] = useState(false);

  const [confirmLeave, setConfirmLeave] = useState<ZaloGroup | null>(null);

  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [newCustId, setNewCustId] = useState('');
  const [newCustName, setNewCustName] = useState('');
  const [newCustUid, setNewCustUid] = useState('');
  const [creatingCustomer, setCreatingCustomer] = useState(false);

  const loadGroups = async () => {
    if (!isOnline) return;
    setLoading(true);
    try {
      const [groupData, custData] = await Promise.all([api.getGroups(), api.getCustomers()]);
      setGroups(groupData.groups);
      setBindings(groupData.bindings);
      setCustomers(custData.customers.filter((c) => c.status === 'active'));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Lỗi tải danh sách nhóm', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadGroups();
  }, [isOnline]);

  const bindingMap = new Map(bindings.map((b) => [b.groupId, b]));

  const filtered = groups.filter((g) => {
    const binding = bindingMap.get(g.groupId);
    if (selectedCustomerFilter === 'unassigned' && binding) return false;
    if (selectedCustomerFilter !== 'all' && selectedCustomerFilter !== 'unassigned') {
      if (binding?.customerId !== selectedCustomerFilter) return false;
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      g.name.toLowerCase().includes(q) ||
      g.groupId.includes(q) ||
      (binding?.customerName.toLowerCase().includes(q) ?? false)
    );
  });

  const openGroupDetail = async (group: ZaloGroup) => {
    setSelectedGroup(group);
    setMembers([]);
    setSelectedMentions([]);
    setTagAll(false);
    setMembersLoading(true);
    try {
      const res = await api.getGroupMembers(group.groupId);
      if (res.status === 'ready') {
        setMembers(res.members);
      } else {
        onToast('Không thể tải danh sách thành viên nhóm này', 'error');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Lỗi tải thành viên nhóm', 'error');
    } finally {
      setMembersLoading(false);
    }
  };

  const handleJoinGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinLink.trim()) return;
    setJoining(true);
    try {
      const res = await api.joinGroup(joinLink.trim());
      if (res.ok) {
        onToast(res.status === 'already_member' ? 'Bot đã ở trong nhóm này' : 'Đã tham gia nhóm thành công!');
        setJoinLink('');
        void loadGroups();
      } else {
        onToast(`Không thể tham gia nhóm (${res.status})`, 'error');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Lỗi tham gia nhóm', 'error');
    } finally {
      setJoining(false);
    }
  };

  const handleAssignGroup = async (group: ZaloGroup, customerId: string) => {
    try {
      if (!customerId) {
        await api.unassignGroup(group.groupId);
        onToast(`Đã bỏ gán nhóm ${group.name}`);
      } else {
        const res = await api.assignGroup(group.groupId, customerId, group.name);
        onToast(`Đã gán "${group.name}" cho ${res.customerName} (Nhóm #${res.number})`);
      }
      void loadGroups();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể gán nhóm', 'error');
    }
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustId.trim() || !newCustName.trim() || !newCustUid.trim()) return;
    setCreatingCustomer(true);
    try {
      await api.createCustomer(newCustId.trim(), newCustName.trim(), newCustUid.trim());
      onToast(`Đã thêm tài khoản ${newCustName.trim()}`);
      setShowAddCustomer(false);
      setNewCustId('');
      setNewCustName('');
      setNewCustUid('');
      void loadGroups();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể tạo tài khoản', 'error');
    } finally {
      setCreatingCustomer(false);
    }
  };

  const toggleMention = (member: GroupMember) => {
    if (tagAll) setTagAll(false);
    setSelectedMentions((prev) =>
      prev.some((m) => m.uid === member.uid)
        ? prev.filter((m) => m.uid !== member.uid)
        : [...prev, { uid: member.uid, name: member.name }],
    );
  };

  const handleSendGroupMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup || !groupMsg.trim()) return;
    setSendingMsg(true);
    try {
      const res = await api.sendGroupMessage(
        selectedGroup.groupId,
        groupMsg.trim(),
        tagAll,
        tagAll ? [] : selectedMentions,
      );
      if (res.status === 'confirmed') {
        onToast(`Đã gửi tin nhắn vào nhóm ${selectedGroup.name}`);
        setGroupMsg('');
        setSelectedMentions([]);
        setTagAll(false);
      } else {
        onToast(`Gửi tin nhắn chưa xác nhận (${res.code ?? res.status})`, 'error');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Lỗi gửi tin nhắn nhóm', 'error');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleLeaveGroup = async (group: ZaloGroup) => {
    try {
      await api.leaveGroup(group.groupId);
      setGroups((prev) => prev.filter((g) => g.groupId !== group.groupId));
      setConfirmLeave(null);
      if (selectedGroup?.groupId === group.groupId) setSelectedGroup(null);
      onToast(`Bot đã rời khỏi nhóm ${group.name}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể rời nhóm', 'error');
    }
  };

  if (!isOnline) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500">
        Bot Zalo hiện chưa online. Vui lòng kết nối bot để xem và quản lý danh sách nhóm.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Danh sách nhóm ({filtered.length}/{groups.length})</h1>
          <p className="text-sm text-slate-500">Phân nhóm riêng theo từng tài khoản (mỗi người đều đánh số từ Nhóm #1)</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowAddCustomer(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-sm font-medium text-blue-700 hover:bg-blue-100"
          >
            <UserPlus className="h-4 w-4" />
            Thêm tài khoản
          </button>
          <button
            onClick={() => void loadGroups()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Tải lại
          </button>
        </div>
      </div>

      {/* Bộ lọc theo tài khoản */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => setSelectedCustomerFilter('all')}
          className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
            selectedCustomerFilter === 'all' ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          Tất cả ({groups.length})
        </button>
        {customers.map((c) => {
          const count = groups.filter((g) => bindingMap.get(g.groupId)?.customerId === c.id).length;
          return (
            <button
              key={c.id}
              onClick={() => setSelectedCustomerFilter(c.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                selectedCustomerFilter === c.id ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              {c.displayName} ({count})
            </button>
          );
        })}
        <button
          onClick={() => setSelectedCustomerFilter('unassigned')}
          className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
            selectedCustomerFilter === 'unassigned' ? 'bg-slate-800 text-white' : 'bg-white text-slate-500 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          Chưa gán ({groups.filter((g) => !bindingMap.has(g.groupId)).length})
        </button>
      </div>

      {/* Tham gia nhóm qua link */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="text-sm font-semibold text-slate-800">Tham gia nhóm Zalo qua đường dẫn</h2>
        <form onSubmit={handleJoinGroup} className="mt-3 flex flex-wrap gap-3">
          <input
            type="url"
            value={joinLink}
            onChange={(e) => setJoinLink(e.target.value)}
            placeholder="https://zalo.me/g/..."
            className="w-full max-w-md rounded-lg border border-slate-200 px-3.5 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={joining}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Link2 className="h-4 w-4" />
            {joining ? 'Đang tham gia...' : 'Tham gia nhóm'}
          </button>
        </form>
      </div>

      {/* Tìm kiếm nhóm */}
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Tìm nhóm theo tên, chủ sở hữu hoặc Group ID..."
          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-4 pl-10 text-sm shadow-xs focus:border-blue-500 focus:outline-none"
        />
      </div>

      {/* Danh sách nhóm */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((group) => {
          const binding = bindingMap.get(group.groupId);
          return (
            <div key={group.groupId} className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-blue-200">
              <div className="flex items-start gap-3">
                {group.avatar ? (
                  <img src={group.avatar} alt={group.name} className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                    <UsersRound className="h-6 w-6" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h3 className="truncate font-semibold text-slate-900">{group.name}</h3>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {binding ? (
                      <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                        {binding.customerName} • Nhóm #{binding.number}
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-500">
                        Chưa gán tài khoản
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">ID: {group.groupId}</p>
                  <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-slate-600">
                    <Users className="h-3.5 w-3.5" />
                    {group.totalMember} thành viên
                  </p>
                </div>
              </div>

              <div className="mt-3 border-t border-slate-100 pt-3">
                <label className="mb-1 block text-[11px] font-medium text-slate-400">Gán cho tài khoản:</label>
                <select
                  value={binding?.customerId ?? ''}
                  onChange={(e) => void handleAssignGroup(group, e.target.value)}
                  className="mb-3 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none"
                >
                  <option value="">-- Chưa gán --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.displayName} ({c.id})
                    </option>
                  ))}
                </select>

                <div className="flex items-center justify-between gap-2">
                  <button
                    onClick={() => void openGroupDetail(group)}
                    className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                  >
                    Chi tiết & Nhắn tin
                  </button>
                  <button
                    onClick={() => setConfirmLeave(group)}
                    title="Rời nhóm"
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Rời nhóm
                  </button>
                </div>
              </div>
            </div>
          );
        })}
        {!loading && filtered.length === 0 && (
          <div className="col-span-full rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
            Không tìm thấy nhóm nào phù hợp.
          </div>
        )}
      </div>

      {/* Modal thêm tài khoản khách hàng */}
      {showAddCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Thêm tài khoản chủ sở hữu</h3>
              <button onClick={() => setShowAddCustomer(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateCustomer} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Mã tài khoản (không dấu)</label>
                <input
                  type="text"
                  value={newCustId}
                  onChange={(e) => setNewCustId(e.target.value)}
                  placeholder="VD: nhut"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Tên hiển thị</label>
                <input
                  type="text"
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  placeholder="VD: Nguyễn Minh Nhựt"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Zalo UID (lấy từ tab Bạn bè)</label>
                <input
                  type="text"
                  value={newCustUid}
                  onChange={(e) => setNewCustUid(e.target.value)}
                  placeholder="VD: 5737410092830729278"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAddCustomer(false)} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={creatingCustomer}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {creatingCustomer ? 'Đang lưu...' : 'Tạo tài khoản'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal chi tiết nhóm */}
      {selectedGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">{selectedGroup.name}</h3>
                <p className="text-xs text-slate-500">ID: {selectedGroup.groupId} • {selectedGroup.totalMember} thành viên</p>
              </div>
              <button onClick={() => setSelectedGroup(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              <form onSubmit={handleSendGroupMessage} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Gửi tin nhắn vào nhóm
                </label>
                <textarea
                  rows={3}
                  value={groupMsg}
                  onChange={(e) => setGroupMsg(e.target.value)}
                  placeholder="Nhập nội dung thông báo..."
                  className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm focus:border-blue-500 focus:outline-none"
                  required
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        checked={tagAll}
                        onChange={(e) => {
                          setTagAll(e.target.checked);
                          if (e.target.checked) setSelectedMentions([]);
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                      Tag tất cả (@All)
                    </label>
                    {!tagAll && selectedMentions.length > 0 && (
                      <span className="text-xs font-medium text-blue-700">
                        Đang tag {selectedMentions.length} người: {selectedMentions.map((m) => `@${m.name}`).join(', ')}
                      </span>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={sendingMsg}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" />
                    {sendingMsg ? 'Đang gửi...' : 'Gửi vào nhóm'}
                  </button>
                </div>
              </form>

              <div>
                <h4 className="mb-1 text-sm font-semibold text-slate-800">
                  Thành viên ({membersLoading ? 'Đang tải...' : `${members.length} hiển thị`})
                </h4>
                <p className="mb-3 text-xs text-slate-400">Nhấn vào thành viên bên dưới để tag người đó khi gửi tin nhắn</p>
                <div className="grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-2">
                  {members.map((m) => {
                    const isTagged = !tagAll && selectedMentions.some((s) => s.uid === m.uid);
                    return (
                      <button
                        type="button"
                        key={m.uid}
                        onClick={() => toggleMention(m)}
                        className={`flex items-center justify-between gap-2.5 rounded-lg border p-2.5 text-left transition ${
                          isTagged
                            ? 'border-blue-400 bg-blue-50/70 ring-1 ring-blue-300'
                            : 'border-slate-100 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          {m.avatar ? (
                            <img src={m.avatar} alt={m.name} className="h-8 w-8 shrink-0 rounded-full object-cover" />
                          ) : (
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600">
                              {m.name.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-slate-800">{m.name}</div>
                            <div className="truncate text-[11px] text-slate-400">UID: {m.uid}</div>
                          </div>
                        </div>
                        {isTagged && (
                          <span className="shrink-0 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                            @Tag
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal xác nhận rời nhóm */}
      {confirmLeave && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">Xác nhận rời nhóm</h3>
            <p className="mt-2 text-sm text-slate-600">
              Bạn có chắc muốn cho bot rời khỏi nhóm <strong>{confirmLeave.name}</strong>?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setConfirmLeave(null)} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
                Hủy
              </button>
              <button
                onClick={() => void handleLeaveGroup(confirmLeave)}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700"
              >
                Rời nhóm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
