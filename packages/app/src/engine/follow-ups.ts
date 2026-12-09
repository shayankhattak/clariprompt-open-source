import { QueueFollowUp } from '@clariprompt/shared/follow-ups';
import { followUpText, type WorkflowAction, type WorkflowState } from '@clariprompt/shared/workflow';
import { request } from './http';

/** One dispatcher per signed-in host. Failed uploads remain device-local and resume while the app is open. */
export class FollowUpDispatcher {
  private running = false;
  constructor(private readonly get: () => Promise<WorkflowState>, private readonly act: (action: WorkflowAction) => Promise<unknown>, private readonly valid: () => boolean = () => true) {}
  async flush() {
    if (this.running || !this.valid()) return;
    this.running = true;
    try {
      const state = await this.get();
      for (const job of state.followUpDeliveries.filter(j => j.status === 'pending' && j.nextAt <= Date.now()).slice(0, 10)) {
        if (!this.valid()) break;
        // Re-read consent and the draft immediately before sending, not from the initial scan.
        const s = await this.get();
        if (!s.followUpDeliveries.some(j => j.callId === job.callId && j.status === 'pending')) continue;
        const link = s.links.find(l => l.callId === job.callId), draft = s.followUps.find(d => d.callId === job.callId);
        if (!draft || !link?.meetingId || !link.contactId || !s.intelligence.followUpContacts.includes(link.contactId)) {
          await this.act({ type: 'follow-up-delivery', delivery: { ...job, status: 'canceled', error: '' } }); continue;
        }
        const input = QueueFollowUp.safeParse({ callId: job.callId, bookingId: link.meetingId, to: draft.to, subject: draft.subject, body: followUpText(draft), approved: true });
        if (!input.success) {
          await this.act({ type: 'follow-up-delivery', delivery: { ...job, status: 'failed', error: 'Review the recipient, subject and booking link.' } }); continue;
        }
        if (!this.valid()) break;
        try {
          const result = await request<{ status: string }>('/v1/account/follow-ups', { auth: true, method: 'POST', body: input.data });
          if (!this.valid()) break;
          await this.act({ type: 'follow-up-delivery', delivery: { ...job, status: result.status === 'sent' ? 'sent' : result.status === 'canceled' ? 'canceled' : result.status === 'failed' ? 'failed' : 'queued', error: '' } });
        } catch {
          if (!this.valid()) break;
          const attempts = job.attempts + 1;
          await this.act({ type: 'follow-up-delivery', delivery: { ...job, attempts, status: attempts >= 8 ? 'failed' : 'pending', nextAt: Date.now() + Math.min(300000, 15000 * 2 ** attempts), error: 'Could not queue follow-up. Check delivery status before retrying.' } });
        }
      }
    } finally { this.running = false; }
  }
}
