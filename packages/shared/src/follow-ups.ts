import { z } from 'zod';
export const QueueFollowUp = z.object({
  callId: z.uuid(), bookingId: z.uuid(), to: z.email().max(254),
  subject: z.string().trim().min(1).max(250).refine(s => !/[\r\n]/.test(s), 'Subject must be one line.'),
  body: z.string().trim().min(1).max(30000), approved: z.literal(true),
});
export const FollowUpDeliverySchema = z.object({
  callId: z.string().min(1).max(300), status: z.enum(['pending', 'queued', 'sent', 'failed', 'canceled']),
  error: z.string().max(300), attempts: z.number().int().min(0).max(8), nextAt: z.number().finite().nonnegative(),
});
export const RemoteFollowUp = z.object({ callId: z.string(), status: z.enum(['pending', 'sent', 'failed', 'canceled']), attempts: z.number(), createdAt: z.string() });
export type FollowUpDelivery = z.infer<typeof FollowUpDeliverySchema>;
export interface FollowUpsApi {
  queue(input: z.infer<typeof QueueFollowUp>): Promise<{ status: string }>;
  list(): Promise<z.infer<typeof RemoteFollowUp>[]>;
  cancel(callId: string): Promise<void>;
}
