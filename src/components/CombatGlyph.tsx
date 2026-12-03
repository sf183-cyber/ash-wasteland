/** Small monochrome marks for combat. Counts and classification live beside the glyph. */
const glyphs = {
  blade: 'M4 20l5-5 4-4 5-7 2 0 0 2-7 8-4 4-5 3 M6 13l5 5',
  might: 'M5 13l7-7 7 7 M8 18l4-4 4 4 M12 6V3',
  weaken: 'M4 19l6-6 3 1 1-4 6-6-2 6-3 2-1 5-4-1 M5 13l6 6 M16 18l4 3 2-4',
  wound: 'M12 2l8 4v7c0 4-4 7-8 9-4-2-8-5-8-9V6z M13 6l-4 6 4 0-3 6',
  target: 'M12 2v4m0 12v4M2 12h4m12 0h4 M12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10z M12 11v2',
  poison: 'M12 3c-3 5-6 8-6 12a6 6 0 0 0 12 0c0-4-3-7-6-12z M9 15c0 2 1 3 3 3',
  chain: 'M10 17l-2 2a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0 M14 7l2-2a3 3 0 0 1 4 4l-4 4a3 3 0 0 1-4 0 M9 15l6-6',
  shield: 'M12 3l8 3v6c0 4-3 7-8 10-5-3-8-6-8-10V6z M8 12l3 3 5-6',
  shell: 'M12 3l8 3v6c0 4-3 7-8 10-5-3-8-6-8-10V6z M7 9h10M7 12h10M9 15h6',
  wall: 'M4 5h4v4h8V5h4v15H4z M4 13h16M9 13v5m6-9v4',
  diamond: 'M12 2l8 10-8 10L4 12z M12 6l4 6-4 5-4-5z',
  veil: 'M3 10c2-3 5-4 7-2l2 2 2-2c2-2 5-1 7 2l-2 6c-4 3-10 3-14 0z M8 12h1m6 0h1',
  heart: 'M12 20S4 15 4 9a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 6-8 11-8 11z M12 10v6m-3-3h6',
  thorns: 'M4 19L18 5 M8 15l-4-1m8-3l-1-4m4 2l4 1m-9 7l1 4 M18 5l1 4',
  wing: 'M3 16c5 1 7-1 9-6l8-5c-2 6-4 10-9 13-3 2-6 1-8-2z M8 17l8-7',
  flame: 'M12 3c1 5 5 6 7 10a7 7 0 1 1-12-2c0 3 2 3 3 1 1-2 0-5 2-9z M12 16l2 3',
  spark: 'M13 2L5 13h6l-1 9 9-12h-6z',
  frost: 'M12 3v18M4 7l16 10M4 17L20 7 M9 5l3 3 3-3 M9 19l3-3 3 3 M4 10l4 .5L7 7 M17 17l-1-3.5L20 14',
  crescent: 'M18 16A7 7 0 0 1 8 6a8 8 0 1 0 10 10z M17 4v4m-2-2h4',
  sun: 'M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10l2 2M5 19l2-2M17 7l2-2 M12 7l5 5-5 5-5-5z',
  eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  cards: 'M10 4h9v14h-9z M7 7H5v13h11 M13 8h3m-3 3h3',
  drain: 'M5 6h14 M7 11l5 5 5-5m-5-2v9',
  cross: 'M5 5l14 14M19 5L5 19',
  crown: 'M3 8l5 3 4-6 4 6 5-3-2 11H5z M8 15h8',
  horn: 'M4 5c0 5 2 6 5 6h6c3 0 5-1 5-6 2 6 1 8-1 10l-3 2-2 4h-4l-2-4-3-2C3 13 2 11 4 5z M8 14h1m6 0h1',
  bull: 'M3 5c1 4 3 4 6 5l3-2 3 2c3-1 5-1 6-5m-3 5v5l-3 4H9l-3-4v-5 M9 13h1m4 0h1 M10 17h4',
  ritual: 'M4 21h16M7 18h10l-1-4H8z M12 3c2 4 5 5 5 8s-2 3-5 3-5-1-5-3c0-2 2-4 3-4 0 3 2 3 2 1s-1-3 0-5z',
  clock: 'M7 3h10M7 21h10 M8 4c0 5 3 6 4 8-1 2-4 3-4 8m8-16c0 5-3 6-4 8 1 2 4 3 4 8 M10 17h4',
  burst: 'M12 2l2 6 6-3-3 6 5 1-5 2 3 5-6-2-2 5-2-5-6 2 3-5-5-2 5-1L4 5l6 3z',
  crest: 'M5 4h12v12H5z M8 16l-2 5 5-2 5 2-1-3 M9 10l1 1 3-3',
  hour: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z M12 7v5l3 2',
  pin: 'M5 5h14l-2 8-5 7-5-7z M8 9h8m-4 0v5',
  coin: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z M9 8h6m-6 4h6m-6 4h6',
  wand: 'M4 20L17 7 M15 4l5-1-1 5 M7 5v4M5 7h4m8 8v4m-2-2h4',
  loop: 'M5 10a7 7 0 0 1 12-4l2 2 M19 4v4h-4 M19 14a7 7 0 0 1-12 4l-2-2 M5 20v-4h4',
  knot: 'M12 3l7 9-7 9-7-9z M12 7l4 5-4 5-4-5z M2 12h6m8 0h6',
  sleep: 'M17 17A8 8 0 0 1 7 7a8 8 0 1 0 10 10z M15 4h5l-5 5h5',
  exit: 'M4 20h6V4H4z M9 12h12m-4-4l4 4-4 4',
  question: 'M8 8a4 4 0 1 1 7 3c-2 1-3 2-3 4 M12 19h.1',
  scale: 'M12 3v17M6 21h12M5 7h14 M5 7l-3 6h6zm14 0l-3 6h6z',
  book: 'M4 4h6a2 2 0 0 1 2 2 2 2 0 0 1 2-2h6v15h-6l-2 1-2-1H4z M12 7v12M7 8h2m6 0h2',
  steps: 'M3 18h5v-5h5V8h8 M16 5h5v5',
  lightning: 'M13 2L5 13h6l-1 9 9-12h-6z M3 7l2-2m14 13l2-2',
  skull: 'M5 17v-5a7 7 0 1 1 14 0v5l-3 1v3H8v-3z M8 12h1m6 0h1m-6 4h4',
  flag: 'M6 22V3m1 2c5-3 6 3 12 0v10c-6 3-7-3-12 0',
  coil: 'M5 6h14v12H5z M8 9l3 6 2-6 3 6 M8 3v3m8-3v3M8 18v3m8-3v3',
  split: 'M5 20V10l6-6m8 16V10l-6-6 M7 4h4v4m6-4h-4v4',
} as const;

export type CombatGlyphName = keyof typeof glyphs;

export function CombatGlyph({ name }: { name: CombatGlyphName }) {
  return (
    <svg className="ash-status-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" data-glyph={name}>
      <path d={glyphs[name]} />
    </svg>
  );
}
