// PHAGOO portrait busts (helmeted white blood cell). One hand-pixeled head; each expression redraws rows 9..17.
import { seq } from './raster.js';

const HEAD = [
  '......########......',
  '....##OOOooooo##....',
  '...#OOOooooooooq#...',
  '..#OOooooooooooqq#..',
  '..#qQQQQQQQQQQQQ#...',
  '.#Oooooooooooooqqq#.',
  '#Ooooooooooooooooqq#',
  '#qqqqqqqqqqqqqqqqQQ#',
  '.#vvvvvvvvvvvvvvVV#.',
  '.#WWwwwwwwwwwwwwvv#.',
  '.#Wwwwwwwwwwwwwwwv#.',
  '.#wwwwwwwwwwwwwwvv#.',
  '.#wwwwwwwwwwwwwwvv#.',
  '.#wwwwwwwwwwwwwwvv#.',
  '.#wwwwwwwwwwwwwvvV#.',
  '..#wwwwwwwwwwwvvV#..',
  '..#wwwwwwwwwwwvvV#..',
  '...#vwwwwwwwwvvV#...',
  '....##vvvvvvVV##....',
  '......########......',
];
const face = (rows, extra = {}) => ({ g: 'face', px: HEAD.map((r, i) => rows[i] ?? r), ...extra });
// blink: eyes (cols 6 & 13, rows 10-11) close to a line on one frame of a 16-frame loop
const blink = (y = 10, xs = [6, 13], skin = 'w') => (f) => (f === 13 ? xs.flatMap((x) => [[x, y, [skin]], [x - 1, y + 1, ['###'.slice(0, 1) + '#']]]) : []);

export default {
  face_happy: face({
    10: '.#Wwww#wwwwww#wwwv#.',
    11: '.#wwww#wwwwww#wwvv#.',
    13: '.#wwwww#wwww#wwwvv#.',
    14: '.#wwwwww####wwwvvV#.',
    15: '..#wwwww#WW#wwvvV#..',
    16: '..#wwwwww##wwwvvV#..',
  }, { anim: seq(16, (f) => (f === 13 ? [[6, 10, ['w']], [13, 10, ['w']]] : [])) }),

  face_hurt: face({
    9: '.#WWwwwwwwwwwwwwvv#.',
    10: '.#Www#wwwwwww#wwwv#.',
    11: '.#wwww#wwwww#wwwvv#.',
    12: '.#www#wwwwwww#wwvv#.',
    14: '.#ww22wwwwwwwwwvvV#.',
    15: '..#22#w##w##wwvvV#..',
    16: '..#w2w#ww#ww#wvvV#..',
  }),

  face_critical: face({
    8: '.#vvvvvvvvvvvvvvVV#.',
    9: '.#WWwwwwwwwwwwwwvb#.',
    10: '.#Www##wwww##wwvbB#.',
    11: '.#www#W#ww#W#wwvbb#.',
    12: '.#www##wwww##wwwvU#.',
    14: '.#wwwwwww##wwwwvvV#.',
    15: '..#wwwww#EE#wwvvV#..',
    16: '..#wwwwww##wwwvvV#..',
  }, { pal: { w: '#efd6cc', W: '#fff0e6', v: '#c7a2ad', V: '#8c6577' } }),

  face_poison: face({
    10: '.#Www#ww#wwww#ww#v#.',
    11: '.#wwww##wwwwww##vv#.',
    13: '.#wwwwwwwwwwwwwwvG#.',
    14: '.#wwww#w#w#w#wwvvg#.',
    15: '..#wwww#w#w#wwvvVc#.',
    16: '..#wwwwwwwwwwwvvVC#.',
  }, { pal: { W: '#f2ffd2', w: '#cfe3a4', v: '#97b27c', V: '#5f7f5a' }, anim: seq(8, (f) => [[17, 13 + (f >> 1) % 4, ['G']]]) }),

  face_angry: face({
    9: '.#WW#wwwwwwwwww#vv#.',
    10: '.#Www##wwwwww##wwv#.',
    11: '.#wwww#wwwwww#wwvv#.',
    13: '.#wwww########wwvvV#'.slice(0, 20),
    14: '.#wwww#WWWWWW#wwvvV#'.slice(0, 20),
    15: '..#www########wvvV#.'.slice(0, 20),
  }),

  face_eating: face({
    10: '.#Www#w#wwww#w#wwv#.',
    11: '.#wwwwwwwwwwwwwwvv#.',
    12: '.#wRRwwwwwwwwwRRvv#.',
    13: '.#wwwwwww##wwwwwvv#.',
    14: '.#wwwwww#ww#wwwvvV#.',
    15: '..#wwwww#ww#wwvvV#..',
    16: '..#wwwwww##wwwvvV#..',
  }, { anim: seq(8, (f) => (f % 4 < 2 ? [[8, 13, ['.##.', '#EE#', '#EE#', '.##.']]] : [])) }),

  face_sad: face({
    9: '.#WWwwwwwwwwwwwwvv#.',
    10: '.#Www##wwwwww##wwv#.',
    11: '.#wwww#wwwwww#wwvv#.',
    12: '.#wwww#wwwwww#wwvv#.',
    13: '.#wwwwbwwwwwwwwwvv#.',
    14: '.#wwwwbwww##wwwvvV#.',
    15: '..#wwwww##ww##wvvV#..'.slice(0, 20),
  }, { anim: seq(8, (f) => [[6, 13 + Math.min(3, f >> 1), ['b']]]) }),

  face_bulk: face({
    9: '.#WW#wwwwwwwwww#vv#.',
    10: '.#Www##wwwwww##wwv#.',
    11: '.#wwww#wwwwww#wwvv#.',
    12: '.#ww###wwwwww###vv#.',
    13: '.#wwww########wwvvV#'.slice(0, 20),
    14: '.#wwww#WW##WW#wwvvV#'.slice(0, 20),
    15: '..#wwww######wwvvV#.'.slice(0, 20),
  }),
};
