import { WorkArtifact } from './workspace';
export function artifactFile(raw: unknown, format: 'markdown' | 'email') {
  const a = WorkArtifact.parse(raw), name = a.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim().slice(0, 100) || 'Work draft';
  if (format === 'email') {
    if (a.kind !== 'email' || !a.reviewed || a.stale || !a.to || /[\r\n]/.test(a.title)) throw Error('Review the recipient, subject, content and current sources before exporting an email draft.');
    const subject = '=?UTF-8?B?' + bytesBase64(new TextEncoder().encode(a.title)) + '?=';
    return { name: name + '.eml', type: 'message/rfc822', text: `To: ${a.to}\r\nSubject: ${subject}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\nX-Unsent: 1\r\n\r\n${bytesBase64(new TextEncoder().encode(a.body)).match(/.{1,76}/g)?.join('\r\n') || ''}\r\n` };
  }
  // Internal source quotations can contain private pricing floors or personal information.
  // Keep provenance in ClariPrompt; exported client-facing documents contain only reviewed draft text.
  return { name: name + '.md', type: 'text/markdown', text: `# ${a.title}\n\n${a.reviewed && !a.stale ? '' : 'DRAFT — review before use\n\n'}${a.body}\n` };
}
function bytesBase64(bytes: Uint8Array) { let raw = ''; for (const b of bytes) raw += String.fromCharCode(b); return btoa(raw); }
export function artifactMailto(raw: unknown) {
  const a = WorkArtifact.parse(raw);
  if (a.kind !== 'email' || !a.reviewed || a.stale || !a.to || /[\r\n]/.test(a.title)) throw Error('Review this email and recipient before opening your email app.');
  const uri = `mailto:${encodeURIComponent(a.to)}?subject=${encodeURIComponent(a.title)}&body=${encodeURIComponent(a.body)}`;
  if (uri.length > 8000) throw Error('This email is too long for an email link. Export its reviewed .eml draft instead.');
  return uri;
}
