/** One bounded attempt. A timeout never proves whether a remote write committed. */
export class RequestTimeout extends Error {
  constructor() { super('The request timed out. Its outcome may still need to be checked.'); this.name = 'RequestTimeout'; }
}

export async function fetchWithDeadline(url: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<Response> {
  const deadline = AbortSignal.timeout(timeoutMs);
  try {
    return await fetch(url, { ...init, signal: AbortSignal.any([deadline, ...(init.signal ? [init.signal] : [])]) });
  } catch (error) {
    if (deadline.aborted && !init.signal?.aborted) throw new RequestTimeout();
    throw error;
  }
}
