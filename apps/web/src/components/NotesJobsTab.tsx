import { useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, RefreshCw, Repeat, RotateCcw, StickyNote, Trash2, UsersRound, XCircle } from 'lucide-react';
import { api, type GroupScheduleItem, type JobItem, type NoteItem } from '../api';

type Props = {
  onToast: (msg: string, type?: 'success' | 'error') => void;
};

const WEEKDAY_LABELS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

export function NotesJobsTab({ onToast }: Props) {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [groupSchedules, setGroupSchedules] = useState<GroupScheduleItem[]>([]);
  const [loading, setLoading] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [notesRes, jobsRes, groupSchedRes] = await Promise.all([
        api.getNotes(),
        api.getJobs(),
        api.getGroupSchedules(),
      ]);
      setNotes(notesRes.notes);
      setJobs(jobsRes.jobs);
      setGroupSchedules(groupSchedRes.schedules);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Lỗi tải ghi chú & lịch nhắc', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleToggleNoteDone = async (note: NoteItem) => {
    const nextDone = note.reportedAt === null;
    try {
      await api.toggleNoteDone(note.id, nextDone);
      setNotes((prev) =>
        prev.map((n) => (n.id === note.id ? { ...n, reportedAt: nextDone ? Date.now() : null } : n)),
      );
      onToast(nextDone ? 'Đã đánh dấu hoàn thành ghi chú' : 'Đã mở lại ghi chú');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể cập nhật ghi chú', 'error');
    }
  };

  const handleDeleteNote = async (id: string) => {
    try {
      await api.deleteNote(id);
      setNotes((prev) => prev.filter((n) => n.id !== id));
      onToast('Đã xóa ghi chú');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể xóa ghi chú', 'error');
    }
  };

  const handleCancelJob = async (id: string) => {
    try {
      await api.cancelJob(id);
      setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, status: 'cancelled' } : j)));
      onToast('Đã hủy lịch nhắc');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể hủy lịch nhắc', 'error');
    }
  };

  const handleCancelGroupSchedule = async (id: string) => {
    try {
      await api.cancelGroupSchedule(id);
      setGroupSchedules((prev) => prev.map((s) => (s.id === id ? { ...s, status: 'cancelled' } : s)));
      onToast('Đã hủy lịch nhắn nhóm');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không thể hủy lịch nhắn nhóm', 'error');
    }
  };

  const formatTime = (ms: number) =>
    new Date(ms).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

  let pendingIndex = 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Ghi chú & Lịch nhắc</h1>
          <p className="text-sm text-slate-500">
            Ghi chú chưa xong được nhắc lại lúc 6:00 sáng mỗi ngày; lịch nhóm hỗ trợ lặp lại hằng tuần
          </p>
        </div>
        <button
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Làm mới
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Ghi chú */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <StickyNote className="h-5 w-5 text-amber-600" />
              <h2 className="text-base font-bold text-slate-900">
                Ghi chú ({notes.filter((n) => n.reportedAt === null).length} chưa xong / {notes.length})
              </h2>
            </div>
          </div>
          <div className="space-y-3">
            {notes.map((n) => {
              const isDone = n.reportedAt !== null;
              const num = isDone ? null : ++pendingIndex;
              return (
                <div
                  key={n.id}
                  className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 ${
                    isDone ? 'border-slate-100 bg-slate-50/50 opacity-70' : 'border-amber-100 bg-amber-50/30'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {num !== null ? (
                        <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                          #{num}
                        </span>
                      ) : (
                        <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          Đã xong
                        </span>
                      )}
                      <span className="text-xs font-medium text-slate-500">{n.customerName || n.customerId}</span>
                    </div>
                    <p className={`mt-1.5 text-sm ${isDone ? 'line-through text-slate-400' : 'text-slate-800'}`}>
                      {n.content}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">{formatTime(n.createdAt)}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      onClick={() => void handleToggleNoteDone(n)}
                      title={isDone ? 'Mở lại ghi chú' : 'Đánh dấu làm xong'}
                      className={`rounded-lg p-1.5 ${
                        isDone ? 'text-slate-500 hover:bg-slate-200' : 'text-emerald-600 hover:bg-emerald-50'
                      }`}
                    >
                      {isDone ? <RotateCcw className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                    </button>
                    <button
                      onClick={() => void handleDeleteNote(n.id)}
                      title="Xóa ghi chú"
                      className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
            {notes.length === 0 && <p className="py-6 text-center text-sm text-slate-400">Chưa có ghi chú nào.</p>}
          </div>
        </div>

        {/* Lịch nhắn nhóm (bao gồm lặp lại hằng tuần) */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center gap-2">
            <UsersRound className="h-5 w-5 text-blue-600" />
            <h2 className="text-base font-bold text-slate-900">Lịch nhắn nhóm ({groupSchedules.length})</h2>
          </div>
          <div className="space-y-3">
            {groupSchedules.map((s) => {
              const weekly = s.payload?.weekly;
              const weeklyLabel = weekly
                ? `${WEEKDAY_LABELS[weekly.weekday] ?? ''} ${String(weekly.hour).padStart(2, '0')}:${String(weekly.minute).padStart(2, '0')}`
                : null;
              return (
                <div key={s.id} className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          s.status === 'scheduled'
                            ? 'bg-blue-50 text-blue-700'
                            : s.status === 'sent'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {s.status}
                      </span>
                      <span className="text-xs font-semibold text-slate-700">
                        {s.customerName} • Nhóm #{s.payload?.number}
                      </span>
                      {weeklyLabel && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                          <Repeat className="h-3 w-3" />
                          Hằng tuần: {weeklyLabel}
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 text-sm text-slate-800">{s.payload?.text}</p>
                    <p className="mt-1 text-xs text-slate-400">Chạy lúc: {formatTime(s.runAt)}</p>
                  </div>
                  {s.status === 'scheduled' && (
                    <button
                      onClick={() => void handleCancelGroupSchedule(s.id)}
                      title="Hủy lịch nhóm"
                      className="shrink-0 rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
                    >
                      <XCircle className="h-4 w-4" />
                    </button>
                  )}
                </div>
              );
            })}
            {groupSchedules.length === 0 && (
              <p className="py-6 text-center text-sm text-slate-400">Chưa có lịch nhắn nhóm nào.</p>
            )}
          </div>
        </div>

        {/* Lịch nhắc riêng */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
          <div className="mb-4 flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">Lịch nhắc riêng & Báo cáo sáng ({jobs.length})</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {jobs.map((j) => (
              <div key={j.id} className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        j.status === 'scheduled'
                          ? 'bg-blue-50 text-blue-700'
                          : j.status === 'sent'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {j.status}
                    </span>
                    <span className="text-xs font-medium text-slate-500">{j.kind}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-800">{j.content || '(Tổng hợp ghi chú sáng 6:00)'}</p>
                  <p className="mt-1 text-xs text-slate-400">
                    {j.customerName || j.customerId} • Chạy lúc: {formatTime(j.runAt)}
                  </p>
                </div>
                {j.status === 'scheduled' && (
                  <button
                    onClick={() => void handleCancelJob(j.id)}
                    title="Hủy lịch nhắc"
                    className="shrink-0 rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
                  >
                    <XCircle className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
            {jobs.length === 0 && <p className="col-span-full py-6 text-center text-sm text-slate-400">Chưa có lịch nhắc nào.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
