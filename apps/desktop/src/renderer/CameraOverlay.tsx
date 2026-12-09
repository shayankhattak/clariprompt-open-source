import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Suggestion } from '@clariprompt/shared/types';
import { parseSuggestion } from '@clariprompt/shared/suggestion';
import { useCueMode } from '@clariprompt/app/ui/SuggestionCard';
import { Icon, prefs, useHotkeys, withKeys } from '@clariprompt/app/ui/ui';
import { t, useUiLanguage } from '@clariprompt/app/i18n/index';

const COLORS = [
  ['#FFE45C', 'cam.color.yellow'],
  ['#FFFFFF', 'cam.color.white'],
  ['#6CFFB0', 'cam.color.green'],
  ['#7FE3FF', 'cam.color.cyan'],
  ['#FFB86C', 'cam.color.orange'],
] as const;
const BACKDROPS = ['transparent', 'rgba(0, 0, 0, 0.35)', 'rgba(0, 0, 0, 0.65)'];
const BASE_PX = 28;

/**
 * Teleprompter strip under the webcam: only what to say, big, bright and outlined, on a transparent
 * background. Clicks pass through to the call app except on the small control bar.
 */
export function CameraOverlay() {
  useUiLanguage();
  const [running, setRunning] = useState(false);
  const [hasProfile, setHasProfile] = useState(false);
  const [sugg, setSugg] = useState<Suggestion | null>(null);
  const [down, setDown] = useState<Record<string, boolean>>({}); // sides whose transcript stopped
  const streamDown = Object.values(down).some(Boolean);
  const [cues, setCues] = useCueMode();
  const hotkeys = useHotkeys();
  const [scale, setScale] = useState(() => Number(prefs.get('cam.scale')) || 1);
  const [color, setColor] = useState(() => Number(prefs.get('cam.color')) || 0);
  const [backdrop, setBackdrop] = useState(() => Number(prefs.get('cam.bg')) || 0);
  const textRef = useRef<HTMLDivElement>(null), measureRef = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const shownPage = Math.min(page, Math.max(0, pages.length - 1));

  const save = (k: string, v: number) => prefs.set(k, String(v));
  const changeScale = (d: number) => {
    const next = Math.min(1.8, Math.max(0.6, Math.round((scale + d) * 10) / 10));
    setScale(next);
    save('cam.scale', next);
  };

  useEffect(() => {
    const load = () =>
      window.clariprompt.live.snapshot().then((s) => {
        setRunning(s.running);
        setHasProfile(s.hasProfile);
        setSugg(s.suggestion);
        setDown(Object.fromEntries((s.streams ?? []).map((h) => [h.source, h.state === 'stopped'])));
      });
    void load();
    const offs = [
      window.clariprompt.live.onState((r) => {
        setRunning(r);
        setDown({});
        if (r) {
          setSugg(null);
          void load();
        }
      }),
      window.clariprompt.live.onSuggestion((s) => setSugg((cur) => (!cur || s.id >= cur.id ? s : cur))),
      window.clariprompt.live.onStream((h) => setDown((prev) => ({ ...prev, [h.source]: h.state === 'stopped' }))),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  // Click-through everywhere except the control bar.
  useEffect(() => {
    let interactive = false;
    const set = (on: boolean) => {
      if (on !== interactive) window.clariprompt.overlay.setInteractive((interactive = on));
    };
    const onMove = (e: MouseEvent) => set(!!(e.target as Element | null)?.closest?.('.cam-bar'));
    const onLeave = () => set(false);
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseleave', onLeave);
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseleave', onLeave);
    };
  }, []);

  const p = sugg ? parseSuggestion(sugg.text) : null;
  const say = p?.say === '—' ? '' : (p?.say ?? '');
  const text = cues && p?.cues.length ? p.cues.join('  ·  ') : say;
  const thinking = !!sugg && !sugg.done && !text;
  const idle = !hasProfile ? t('cam.idleNoProfile') : running ? t('cam.idleRunning') : t('cam.idle');

  useEffect(() => { setPage(0); }, [sugg?.id, cues]);

  // Paginate at the chosen readable size, including after a resize or streamed update. Text never shrinks below the
  // chosen size and nothing is silently hidden: the rest moves to further pages. Measuring happens in a hidden copy,
  // so React's own text is never rewritten.
  useLayoutEffect(() => {
    const el = textRef.current, measure = measureRef.current;
    if (!el || !measure) return;
    const paginate = () => {
      const size = `${Math.round(BASE_PX * scale)}px`;
      el.style.fontSize = size;
      if (!text || !el.clientHeight || !el.clientWidth) { setPages([]); return; }
      Object.assign(measure.style, { width: `${el.clientWidth}px`, height: `${el.clientHeight}px`, fontSize: size });
      const words = text.match(/\S+\s*/g) ?? [];
      const next: string[] = [];
      let start = 0;
      while (start < words.length) {
        let low = start + 1, high = words.length, end = low;
        while (low <= high) {
          const middle = Math.floor((low + high) / 2);
          measure.textContent = words.slice(start, middle).join('');
          if (measure.scrollHeight <= measure.clientHeight + 1) { end = middle; low = middle + 1; }
          else high = middle - 1;
        }
        next.push(words.slice(start, end).join(''));
        start = end;
      }
      measure.textContent = '';
      setPages(next);
    };
    paginate();
    const observer = new ResizeObserver(paginate);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, scale, cues]);

  return (
    <div className="cam" style={{ ['--cam-color' as string]: COLORS[color % COLORS.length][0] }}>
      <div className="cam-box" style={{ background: BACKDROPS[backdrop % BACKDROPS.length] }}>
        <div ref={textRef} className={`cam-text ${text ? '' : 'faint'}`}>
          {text ? pages[shownPage] ?? text : thinking ? <span className="cam-dots"><Icon name="activity" size="lg" /></span> : idle}
        </div>
        <div ref={measureRef} className="cam-text cam-measure" aria-hidden="true" />
        {/* Always present with a fixed height, so showing the cue never changes the page size and re-paginates. */}
        <div className="cam-more" aria-hidden="true">{text && shownPage < pages.length - 1 ? `${t('cam.page', { page: shownPage + 1, total: pages.length })} ›` : ''}</div>
        {sugg?.error && !text && <div className="cam-error">{sugg.error}</div>}
        {running && streamDown && <div className="cam-error">{t('ov.streamStopped')}</div>}
      </div>

      <div className="cam-bar">
        <span className="cam-grip" title={t('cam.drag')}><Icon name="move" size="sm" /></span>
        {text && pages.length > 1 && <>
          <button aria-label={t('cam.previousPage')} title={t('cam.previousPage')} disabled={shownPage === 0} onClick={() => setPage(shownPage - 1)}><Icon name="chevronLeft" size="sm" /></button>
          <span className="cam-page" role="status">{t('cam.page', { page: shownPage + 1, total: pages.length })}</span>
          <button aria-label={t('cam.nextPage')} title={t('cam.nextPage')} disabled={shownPage === pages.length - 1} onClick={() => setPage(shownPage + 1)}><Icon name="chevronRight" size="sm" /></button>
        </>}
        {running && hasProfile && (
          <button aria-label={t('live.suggest')} title={withKeys('cam.suggestNow', hotkeys.suggest)} onClick={() => window.clariprompt.live.suggestNow()}><Icon name="sparkle" size="sm" /></button>
        )}
        {running && hasProfile && (
          // Errors (e.g. the screen could not be read) reach the main window and panel through live:error.
          <button aria-label={t('ask.readScreen')} title={withKeys('ask.readScreenTitle', hotkeys.screen)} onClick={() => void window.clariprompt.live.ask({ screen: true }).catch(() => undefined)}><Icon name="monitor" size="sm" /></button>
        )}
        <button title={t('ov.cuesTitle')} onClick={() => setCues(!cues)}><Icon name={cues ? 'text' : 'list'} size="sm" /> {cues ? t('live.full') : t('live.cues')}</button>
        <button aria-label={t('ov.smaller')} title={t('ov.smaller')} onClick={() => changeScale(-0.1)}><Icon name="minus" size="sm" /></button>
        <button aria-label={t('ov.bigger')} title={t('ov.bigger')} onClick={() => changeScale(0.1)}><Icon name="plus" size="sm" /></button>
        <button
          aria-label={t('cam.color', { color: t(COLORS[color % COLORS.length][1]) })}
          title={t('cam.color', { color: t(COLORS[color % COLORS.length][1]) })}
          onClick={() => {
            setColor(color + 1);
            save('cam.color', (color + 1) % COLORS.length);
          }}
        >
          <span className="cam-swatch" />
        </button>
        <button
          aria-label={t('cam.backdrop')}
          title={t('cam.backdrop')}
          onClick={() => {
            setBackdrop(backdrop + 1);
            save('cam.bg', (backdrop + 1) % BACKDROPS.length);
          }}
        >
          <Icon name="contrast" size="sm" />
        </button>
        <button aria-label={t('cam.recenter')} title={t('cam.recenter')} onClick={() => window.clariprompt.overlay.recenter()}><Icon name="crosshair" size="sm" /></button>
        <button title={t('cam.toPanel')} onClick={() => window.clariprompt.overlay.setStyle('panel')}><Icon name="panel" size="sm" /> {t('cam.panel')}</button>
        <button aria-label={t('live.hide')} title={withKeys('ov.hide', hotkeys.overlay)} onClick={() => window.clariprompt.overlay.hide()}><Icon name="x" size="sm" /></button>
      </div>
    </div>
  );
}
