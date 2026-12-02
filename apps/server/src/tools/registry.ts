import { z } from 'zod';
import { Store } from '../db/store.js';
import { inspectSensitive, redactForAi } from '../privacy.js';
import type { ToolDeclaration, ToolProposal, TurnContext } from '../types.js';
import type { ReminderEvidence } from '../scheduler/reminder.js';
import { REMINDER_CLARIFICATION } from '../scheduler/reminder.js';
import { formatVietnam } from '../scheduler/time.js';

const schemas = {
  get_current_time: z.object({}).strict(),
  save_note: z.object({ content: z.string().trim().min(1).max(2000) }).strict(),
  list_notes: z.object({ limit: z.number().int().min(1).max(20).optional() }).strict(),
  create_reminder: z.object({ text: z.string().trim().refine((value) => [...value].length >= 1 && [...value].length <= 1000), run_at: z.iso.datetime({ offset: true }) }).strict(),
};
export type NoteIntent = { saveContent?: string; reminder?: ReminderEvidence };
export type ToolResult = { text: string; contextEligible: boolean };
export class ToolRegistry {
  constructor(private readonly store: Store, private readonly reminderOptions = { maxPending: 100, graceMs: 15 * 60_000 }) {}
  declarations(): ToolDeclaration[] {
    const descriptions = {
      get_current_time: 'Đọc giờ hiện tại ở Việt Nam. Không tạo lịch hẹn.',
      save_note: 'Chỉ đề xuất khi chủ yêu cầu rõ ràng lưu nội dung trong tin hiện tại. Không nhận thông tin xác thực/OTP/thẻ/giấy tờ.',
      list_notes: 'Đề xuất hiển thị ghi chú của chủ hiện tại. Backend hiển thị trực tiếp, AI không nhận nội dung ghi chú.',
      create_reminder: 'Nhắc riêng một lần. Chỉ khi chủ chỉ rõ nội dung và ngày/giờ hoặc độ lệch thời gian; thiếu ngày/buổi phải hỏi lại. run_at ISO8601 có offset. Không nhận recipient/timezone.',
    };
    return (Object.keys(schemas) as Array<keyof typeof schemas>).map((name) => ({
      name, description: descriptions[name], parametersJsonSchema: z.toJSONSchema(schemas[name], { target: 'draft-7' }),
    }));
  }
  async execute(context: TurnContext, proposal: ToolProposal, intent: NoteIntent): Promise<ToolResult> {
    this.store.assertActive(context);
    switch (proposal.name) {
      case 'create_reminder': {
        const args = schemas.create_reminder.parse(proposal.args);
        const evidence = intent.reminder;
        const runAt = Date.parse(args.run_at);
        if (!evidence || evidence.runAt !== runAt || evidence.text !== args.text.normalize('NFC').trim() || inspectSensitive(args.text) || inspectSensitive(evidence.source)) {
          return { text: REMINDER_CLARIFICATION, contextEligible: true };
        }
        const now = Date.now();
        if (runAt <= now || runAt > now + 365 * 86_400_000) return { text: 'Thời gian nhắc phải ở tương lai và trong vòng 365 ngày. Anh/chị vui lòng chọn lại ngày giờ.', contextEligible: true };
        const job = this.store.jobs.createReminder(context, evidence.text, runAt, this.reminderOptions, now);
        return { text: `Đã tạo lịch nhắc: ${evidence.text}\nVào ${formatVietnam(job.runAt)} (Asia/Ho_Chi_Minh).\nMã: ${job.id}`, contextEligible: false };
      }
      case 'get_current_time': {
        schemas.get_current_time.parse(proposal.args);
        return { text: `Giờ Việt Nam: ${new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'full', timeStyle: 'long' }).format(new Date())} (Asia/Ho_Chi_Minh).`, contextEligible: true };
      }
      case 'save_note': {
        const args = schemas.save_note.parse(proposal.args);
        const source = intent.saveContent?.trim();
        if (!source || inspectSensitive(source)) throw new Error('invalid_note_intent');
        if (args.content !== source && args.content !== redactForAi(source, [context.senderUid, context.threadId])) throw new Error('note_mismatch');
        schemas.save_note.parse({ content: source });
        const note = this.store.saveNote(context, source, false);
        const all = await this.store.listNotes(context, 100);
        const idx = all.findIndex((n) => n.id === note.id);
        const numText = idx >= 0 ? ` #${idx + 1}` : '';
        return { text: `Đã lưu ghi chú${numText}: "${note.content}". Em sẽ nhắc lại vào 6:00 sáng mai nếu chưa đánh dấu xong ạ.`, contextEligible: false };
      }
      case 'list_notes': {
        const args = schemas.list_notes.parse(proposal.args);
        const rows = await this.store.listNotes(context, args.limit ?? 20);
        const text = rows.length
          ? `Ghi chú của anh/chị:\n${rows.map((row, i) => `${i + 1}. ${[...row.content].slice(0, 180).join('')}${[...row.content].length > 180 ? '…' : ''}`).join('\n')}\nNhắn "ghi chú <số> làm xong" khi hoàn thành hoặc "xóa ghi chú <số>" để xóa.`
          : 'Anh/chị hiện chưa có ghi chú nào chưa xong ạ. Muốn lưu mới, anh/chị nhắn: "ghi chú: <nội dung>" nhé!';
        return { text, contextEligible: false };
      }
      default: throw new Error('unknown_tool');
    }
  }
}
