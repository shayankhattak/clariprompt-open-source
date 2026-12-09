/** Reserved internal route identifier, never an HTTP server. */
declare const __APP_VERSION__: string;
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.2.0';
export const API_BASE = 'http://local.clariprompt.invalid';
export const WS_BASE = 'ws://local.clariprompt.invalid';
export const WEB_BASE = 'https://github.com/shayankhattak/clariprompt-open-source';
export const WEB_PAGES = {
  status: WEB_BASE + '/issues', download: WEB_BASE + '/releases',
  plans: WEB_BASE, topup: WEB_BASE, manage: WEB_BASE,
  help: WEB_BASE + '#readme', consent: WEB_BASE + '/blob/main/docs/privacy.md',
  report: WEB_BASE + '/issues/new', privacy: WEB_BASE + '/blob/main/docs/privacy.md', terms: WEB_BASE + '/blob/main/LICENSE',
} as const;
export type WebPage = keyof typeof WEB_PAGES;
export const isWebPage = (value: unknown): value is WebPage => typeof value === 'string' && value in WEB_PAGES;
