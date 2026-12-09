/** Finite marketing dimensions: never retain raw URLs, search terms or arbitrary campaign text. */
export const ACQUISITION_CHANNELS = ['direct', 'organic', 'paid', 'referral', 'other'] as const;
export const ACQUISITION_SOURCES = ['direct', 'google', 'bing', 'duckduckgo', 'yahoo', 'brave', 'linkedin', 'facebook', 'instagram', 'youtube', 'other'] as const;
export const ACQUISITION_PATHS = [
  '/', '/features', '/demo', '/guides', '/changelog', '/pricing', '/download', '/help', '/use-cases', '/privacy', '/terms', '/refunds',
  '/account', '/app', '/checkout', '/other',
  ...['live-response-suggestions', 'meeting-notes', 'meeting-transcription', 'call-memory', 'screen-assistance', 'languages', 'integrations'].map(s => `/features/${s}`),
  ...['interview-practice', 'sales', 'customer-success', 'consultants', 'freelancers', 'agencies', 'recruiters', 'managers', 'project-managers', 'user-researchers', 'founders', 'students', 'educators', 'coaches', 'non-native-english-speakers'].map(s => `/use-cases/${s}`),
  '/guides/browser-quick-start', '/guides/how-to-take-ai-meeting-notes-on-windows', '/guides/client-call-preparation-checklist',
  '/integrations/microsoft-teams', '/alternatives/cluely', '/alternatives/otter',
] as const;
export interface Acquisition {
  id: string;
  landing: string;
  channel: typeof ACQUISITION_CHANNELS[number];
  source: typeof ACQUISITION_SOURCES[number];
}
export const VISIT_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Public cohort label only: never pass a visit ID, account, invite code or arbitrary UTM text to Microsoft. */
export function storeCampaignUrl(address: string, visit: Pick<Acquisition, 'channel' | 'source'> | null): string {
  const url = new URL(address);
  if (url.protocol !== 'https:' || url.hostname !== 'apps.microsoft.com' || url.username || url.password || !/^\/detail\/9MTT671BZ9L3\/?$/i.test(url.pathname)) return address;
  url.searchParams.delete('cid');
  if (visit && ACQUISITION_CHANNELS.includes(visit.channel) && ACQUISITION_SOURCES.includes(visit.source)) {
    url.searchParams.set('cid', `cp-${visit.channel}-${visit.source}`);
  }
  return url.href;
}
export function acquisitionFromUrl(address: string, referrer: string): Omit<Acquisition, 'id'> {
  const url = new URL(address);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const landing = ACQUISITION_PATHS.includes(path) ? path : '/other';
  const rawSource = (url.searchParams.get('utm_source') ?? '').toLowerCase();
  let source: Acquisition['source'] = ACQUISITION_SOURCES.includes(rawSource as Acquisition['source']) ? rawSource as Acquisition['source'] : 'other';
  let external = false;
  try {
    const ref = new URL(referrer);
    external = ref.origin !== url.origin;
    if (!rawSource && external) {
      const host = ref.hostname.replace(/^www\./, '');
      if (/^google\.(com|co\.uk|com\.pk|co\.in|ca|com\.au|de|fr)$/.test(host)) source = 'google';
      else if (host === 'bing.com') source = 'bing';
      else if (host === 'duckduckgo.com') source = 'duckduckgo';
      else if (host === 'search.yahoo.com') source = 'yahoo';
      else if (host === 'search.brave.com') source = 'brave';
      else for (const name of ['linkedin', 'facebook', 'instagram', 'youtube'] as const) if (host === `${name}.com` || host.endsWith(`.${name}.com`)) source = name;
    }
  } catch { /* no usable referrer */ }
  const medium = (url.searchParams.get('utm_medium') ?? '').toLowerCase();
  const paid = ['cpc', 'ppc', 'paid', 'paid_search', 'paid_social', 'paidsearch', 'display'].includes(medium) || ['gclid', 'msclkid'].some(key => url.searchParams.has(key));
  const organic = ['google', 'bing', 'duckduckgo', 'yahoo', 'brave'].includes(source);
  if (paid) return { landing, channel: 'paid', source };
  if (medium === 'organic' || (!medium && organic)) return { landing, channel: 'organic', source };
  if (external || rawSource || medium) return { landing, channel: 'referral', source };
  return { landing, channel: 'direct', source: 'direct' };
}
