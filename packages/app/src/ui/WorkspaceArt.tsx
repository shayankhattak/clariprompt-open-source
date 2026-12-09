import { useId } from 'react';
import { ICON_PATHS, type IconName } from './icons';

/** Original interface illustrations. Decorative, lightweight SVGs that follow the system palette. */
export type ArtKind = 'profiles' | 'history' | 'practice' | 'settings' | 'library' | 'auth' | 'language' | 'connections' | 'privacy' | 'data';
export function WorkspaceArt({ kind = 'profiles', className = '' }: { kind?: ArtKind; className?: string }) {
  const id = useId();
  const glyph: IconName = { profiles: 'user', history: 'history', practice: 'target', settings: 'sliders', library: 'book', auth: 'mic', language: 'globe', connections: 'link', privacy: 'shield', data: 'folder' }[kind] as IconName;
  return <svg className={`workspace-art ${className}`} viewBox="0 0 240 150" fill="none" aria-hidden="true" data-art={kind}>
    <defs><radialGradient id={id}><stop stopColor="currentColor" stopOpacity=".2" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></radialGradient></defs>
    <ellipse cx="122" cy="78" rx="118" ry="70" fill={`url(#${id})`} />
    <path d="M18 124h204 M36 32h168 M38 18v120 M202 18v120" stroke="currentColor" strokeOpacity=".08" />
    <rect x="54" y="32" width="132" height="92" rx="14" fill="var(--surface)" stroke="currentColor" strokeOpacity=".3" />
    <path d="M54 55h132" stroke="currentColor" strokeOpacity=".16" />
    <circle cx="67" cy="44" r="2" fill="currentColor" opacity=".7" /><circle cx="75" cy="44" r="2" fill="currentColor" opacity=".3" /><circle cx="83" cy="44" r="2" fill="currentColor" opacity=".15" />
    {kind === 'history' ? <g stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M73 74h62 M73 87h47 M73 100h57" opacity=".4" /><circle cx="172" cy="105" r="24" fill="var(--surface)" /><path d="M172 91v14l9 6" /></g>
      : kind === 'practice' ? <g stroke="currentColor" strokeWidth="2"><circle cx="120" cy="89" r="24" opacity=".3" /><circle cx="120" cy="89" r="14" opacity=".5" /><path d="M120 89l25-25 M138 64h7v7" strokeLinecap="round" /><path d="M34 73v14 M26 77v6 M42 66v28 M198 77v20 M206 82v10" strokeLinecap="round" opacity=".7" /></g>
      : kind === 'settings' ? <g stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M77 76h87 M77 92h87 M77 108h87" opacity=".25" /><rect x="96" y="71" width="9" height="10" rx="3" fill="var(--surface)" /><rect x="139" y="87" width="9" height="10" rx="3" fill="var(--surface)" /><rect x="112" y="103" width="9" height="10" rx="3" fill="var(--surface)" /></g>
      : kind === 'auth' ? <g stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M82 82v12 M94 73v30 M106 66v44 M118 78v20 M130 70v36 M142 77v22 M154 83v10" /><path d="M39 68h-8v18 M197 51h12v17" strokeWidth="1.5" opacity=".5" /></g>
      : kind === 'connections' ? <g stroke="currentColor" strokeWidth="1.8"><path d="M85 78h22v21h25v-21h22" strokeDasharray="3 4" /><rect x="73" y="68" width="23" height="23" rx="6" fill="var(--brand-soft)" /><rect x="143" y="68" width="23" height="23" rx="6" fill="var(--teal-soft)" /><circle cx="120" cy="102" r="8" fill="var(--surface)" /></g>
      : kind === 'language' ? <g stroke="currentColor" strokeWidth="1.7"><circle cx="103" cy="88" r="22" /><path d="M81 88h44 M103 66c-12 15-12 29 0 44 M103 66c12 15 12 29 0 44 M139 79h25 M139 90h19 M139 101h25" opacity=".7" /></g>
      : kind === 'privacy' ? <g stroke="currentColor" strokeWidth="1.8"><path d="M120 63l24 8v17c0 15-15 24-24 27-9-3-24-12-24-27V71z" fill="var(--brand-soft)" /><path d="M109 86l8 8 14-17" stroke="var(--teal)" strokeWidth="2.5" strokeLinecap="round" /></g>
      : kind === 'data' ? <g stroke="currentColor" strokeWidth="1.8"><ellipse cx="120" cy="76" rx="29" ry="9" fill="var(--brand-soft)" /><path d="M91 76v25c0 12 58 12 58 0V76 M91 88c0 12 58 12 58 0" /><path d="M120 83v13" strokeDasharray="2 3" /></g>
      : <g stroke="currentColor" strokeWidth="1.6"><rect x="72" y="68" width="41" height="40" rx="6" fill="var(--brand-soft)" /><path d="M125 73h43 M125 84h32 M125 96h38" opacity=".5" strokeLinecap="round" /><g transform="translate(82 75) scale(.9)">{ICON_PATHS[glyph].map((d,i)=><path key={i} d={d} strokeLinecap="round" strokeLinejoin="round" />)}</g></g>}
    <rect x="28" y="96" width="38" height="32" rx="9" fill="var(--surface)" stroke="currentColor" strokeOpacity=".3" />
    <path d="M39 112l5 5 9-10" stroke="var(--teal)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M193 23v14 M186 30h14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" opacity=".7" />
    <circle cx="33" cy="50" r="3" fill="var(--teal)" opacity=".65" />
  </svg>;
}
