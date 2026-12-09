export interface DeliveryJob {
  id: string; callId: string; target: 'slack' | 'webhook'; destination: string;
  status: 'pending' | 'delivered' | 'failed'; attempts: number; nextAt: number; error: string;
}
export function deliveryFailure(job: DeliveryJob, message: string, retryable: boolean, now: number): DeliveryJob {
  const attempts = job.attempts + 1;
  return { ...job, attempts, error: message, status: retryable && attempts < 8 ? 'pending' : 'failed', nextAt: now + Math.min(3600000, 15000 * 2 ** (attempts - 1)) };
}
