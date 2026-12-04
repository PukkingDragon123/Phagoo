// PHAGOO icon palette — one shared, hand-picked palette for the whole icon set (like a pixel artist's swatch file).
// Every ramp is hue-shifted: highlights lean warm/yellow, shadows lean cool/violet. Light comes from the TOP-LEFT.
// Anchored to the lab-industrial theme tokens (theme.css): steel-3..6, enamel, hazard, warn, alarm, ok, fluid, glass, amber.
// One char = one colour. '.' and ' ' are transparent.
export const PAL = {
  // ink: the outline. Never pure black — a warm plum-black that sits well on enamel and on gunmetal.
  '#': '#221b21',
  // cell membrane (PHAGOO, leukocytes): warm white → cool lilac shade
  W: '#fffbef', w: '#e6e1d3', v: '#b8b2c4', V: '#7f7895',
  // olive drab (helmets, webbing, furniture)
  O: '#b9b972', o: '#888d4a', q: '#5d6436', Q: '#38422e',
  // gunmetal / lab steel (theme steel-6 .. steel-3, cooled in the darks)
  S: '#eceee6', s: '#b9bdbd', m: '#8d9396', M: '#646a6f', n: '#3d434b',
  // brass / gold (medals, casings, hazard paint)
  Y: '#fff1a2', y: '#f4c443', k: '#d8921f', K: '#9c5b1b', j: '#55301c',
  // alarm red (ribbons, berets, blood, damage)
  R: '#ff9a72', r: '#e2543a', e: '#c42b25', E: '#76192b',
  // amber / warn orange (fire, lipids, energy)
  F: '#ffe1a0', f: '#ffb648', h: '#e07a29', H: '#a4441d',
  // specimen-fluid green (toxins, acid, poison) — fluid → ok → fluid-dim → deep cool green
  G: '#e8ffa8', g: '#9de06a', c: '#6faa3c', C: '#3f6a26', X: '#20402b',
  // laboratory glass / teal (shields, vials)
  T: '#e9fff7', t: '#a9d8cf', l: '#68a2a2', L: '#3a6271',
  // blue (spirochete, cytokine, water)
  B: '#d4f3ff', b: '#79c6ee', U: '#3d7fc2', Z: '#283f80',
  // hematoxylin violet (nucleus stain — real lab staining, kept muted)
  P: '#d5c3f0', p: '#9a7fd4', i: '#6248a6', I: '#38265f',
  // eosin magenta (crab chitin, tumour)
  A: '#ffb6c9', a: '#de628c', d: '#a6325c', D: '#5c1b42',
  // tan / flesh (staph, strep, plaque, wood, cardboard)
  1: '#fff0c6', 2: '#efc68a', 3: '#c98f58', 4: '#8b5a3a', 5: '#4e2f28',
  // tar / soot browns
  6: '#7c6352', 7: '#56423c', 8: '#372b2c',
};

// Ramps by material, light → dark (used by procedural glints / tinting helpers).
export const RAMP = {
  steel: 'Ssm' + 'Mn', gold: 'Yykkj', white: 'WwvV', olive: 'OoqQ', red: 'RreE', amber: 'FfhH', green: 'GgcCX',
  glass: 'TtlL', blue: 'BbUZ', violet: 'PpiI', magenta: 'AadD', tan: '12345', tar: '678',
};
// one step lighter for each char (glints, rim lights)
export const UP = {};
for (const r of Object.values(RAMP)) for (let i = 1; i < r.length; i++) UP[r[i]] = r[i - 1];
for (const r of Object.values(RAMP)) UP[r[0]] = r[0] === 'W' || r[0] === 'S' ? 'W' : r[0];
