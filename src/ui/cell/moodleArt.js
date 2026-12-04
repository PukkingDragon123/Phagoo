// PHAGOO moodles: 12x12 hand-pixeled glyphs for the tray plates (tray.js). 'k' = ink, '.' = clear, others = pal.
const A = {
  poison: { pal: { g: 0x8ee05a, G: 0x4f9a2c, w: 0xeaffd8, d: 0x2c5a18 }, rows: [
    '.....kk.....', '....kwgk....', '...kwggGk...', '...kgggGk...', '..kwgggGGk..', '..kggkkgGk..', '.kwgk..kGGk.', '.kggkkkkgGk.', '.kgggggggGk.', '..kGgggGGk..', '...kkGGkk...', '.....kk.....'] },
  slow: { pal: { b: 0x9fd0ff, B: 0x4a86c8, w: 0xeef7ff, s: 0xe8c890, S: 0xa8844a }, rows: [
    '............', '.....kkkk...', '....kbwbbk..', '...kbbkkbBk.', '...kbkbbkBk.', '...kbbkkbBk.', '..kkkbbbBk..', '.kssskkkkk..', 'kssSSSSSSSk.', 'kSSSSSSSSSSk', '.kkkkkkkkkk.', '............'] },
  stun: { pal: { y: 0xffe060, Y: 0xd8a020, w: 0xfffbe0 }, rows: [
    '....k.......', '...kwk..k...', '.kkwyykkyk..', '..kyYk.kwyk.', '...kk...kk..', '.......k....', '..k...kwk...', '.kwk.kkyykk.', 'kwyykk.kYk..', '.kYk....k...', '..k.........', '............'] },
  inflamed: { pal: { r: 0xff7a4a, R: 0xd03a20, y: 0xffd060, w: 0xfff0c0 }, rows: [
    '.....k......', '....kyk.....', '....kyyk..k.', '...kyrryk.kk', '..kyrrrryky.', '.kkyrwwrryk.', 'kyrrwyywrrk.', 'kyrwyyyywrk.', 'kyrwyyyywrk.', '.kRrwyywrRk.', '..kRRrrRRk..', '...kkkkkk...'] },
  lowmask: { pal: { m: 0xffb4a8, M: 0xe8604c, w: 0xfff2ee, d: 0xa8362b }, rows: [
    '............', '..kkk..kkk..', '.kwmMk.kmMk.', 'kwmmMMkkmMMk', 'kmmmkMMkmMMk', 'kmmMkkMMkMdk', '.kmMMkkkMdk.', '..kMMMkMdk..', '...kMMkdk...', '....kMdk....', '.....kk.....', '............'] },
  vessel: { pal: { v: 0xd8c8ff, V: 0x9a7ae0, w: 0xffffff, g: 0x8ee05a }, rows: [
    '...kkkkkk...', '...kwwwwk...', '....kkkk....', '...kwvvvk...', '..kwvvvvVk..', '.kwvvgvvvVk.', '.kvvvvvgvVk.', '.kvgvvvvvVk.', '.kvvvvgvvVk.', '.kVvvvvvVVk.', '..kVVVVVVk..', '...kkkkkk...'] },
  focus: { pal: { c: 0xa8f0d8, C: 0x3fb08a, w: 0xffffff }, rows: [
    '.....kk.....', '....kwck....', '.k..kcck..k.', 'kwk.kcCk.kck', '.kck.kk.kCk.', '..kk.kk.kk..', '....kwck....', 'kkk.kcCk.kkk', 'kwcckcCkkcCk', 'kkk.kcCk.kkk', '....kCCk....', '.....kk.....'] },
  shield: { pal: { s: 0xbfe6ff, S: 0x5aa0d8, w: 0xffffff, r: 0xe8604c }, rows: [
    '.kkkkkkkkkk.', '.kwssskssSk.', '.kssssrkSSk.', '.kssskrkSSk.', '.kssskkrkSk.', '.kssSkrkSSk.', '..kssrkSSk..', '..kSSkrkSk..', '...kSkrkk...', '....kkSk....', '.....kk.....', '............'] },
  boost: { pal: { y: 0xffe868, Y: 0xe8a42a, w: 0xffffff }, rows: [
    '.......kkk..', '......kwyk..', '.....kwyk...', '....kwyyk...', '...kwyykkkk.', '..kwyyyyyYk.', '.kkkkyyyYk..', '....kyyYk...', '...kyyYk....', '...kyYk.....', '..kYkk......', '..kk........'] },
  bulk: { pal: { p: 0xffc0a8, P: 0xd8785a, w: 0xfff4ee }, rows: [
    '............', '...kkk......', '..kwppk.....', '..kpppk.....', '..kpPPkkkk..', '.kwppppwppk.', '.kpppppppPPk', '.kpppPPPPPPk', '..kPPPPPPPk.', '...kkPPPPk..', '.....kkkk...', '............'] },
  engulf: { pal: { m: 0xf6f2e8, M: 0xc8c0a8, r: 0xe8604c, g: 0x8ee05a }, rows: [
    '...kkkkkk...', '..kmmmmmmk..', '.kmmkkkkmMk.', 'kmmkrrrrkMMk', 'kmkrrggrrkMk', 'kmkrgggrrkMk', 'kmkrrggrrkMk', 'kmmkrrrrkMMk', '.kmMkkkkMMk.', '..kMMMMMMk..', '...kkkkkk...', '............'] },
  glucose: { pal: { c: 0xfff4c8, C: 0xe8c060, w: 0xffffff }, rows: [
    '....kkkk....', '...kwwcck...', '..kwccccCk..', '.kwcckkcCCk.', '.kcckwckCCk.', '.kcckcCkCCk.', '.kccckkcCCk.', '.kCccccCCCk.', '..kCCCCCCk..', '...kCCCCk...', '....kkkk....', '............'] },
};
export function moodleArt(key) { return A[key] || A.stun; }
