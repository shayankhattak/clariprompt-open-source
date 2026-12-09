/** Links opened from meeting context must not carry OS protocols or embedded credentials. */
export function safeHttps(value: string): string {
  try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : ''; } catch { return ''; }
}
