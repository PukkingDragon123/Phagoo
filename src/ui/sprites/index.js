// Hand-pixeled icon set registry. Every icon is a 20×20 character grid (one char = one pixel) in the shared palette.
// name → { g: group, px: rows, pal?, anim?, glint? }. Aliases map extra names onto an existing sprite.
import faces from './faces.js';
import abilities from './abilities.js';
import passives from './passives.js';
import parts from './parts.js';
import items from './items.js';
import enemies from './enemies.js';
import trophies from './trophies.js';
import weapons from './weapons.js';
import slots from './slots.js';
import skills from './skills.js';
import * as ARS from '../../game/arsenal.js';

export { PX, rasterize, upscale, validate } from './raster.js';
export { PAL } from './palette.js';

export const SPRITES = { ...abilities, ...passives, ...parts, ...items, ...enemies, ...trophies, ...faces, ...slots, ...weapons, ...skills };

// weapon icons are authored as wpn_<id>; story.js/HUD also probe gun_<id> and w_<id>
export const ALIAS = {};
for (const id of ARS.WEAPON_ORDER || ['ab_rifle']) if (SPRITES['wpn_' + id]) { ALIAS['gun_' + id] = 'wpn_' + id; ALIAS['w_' + id] = 'wpn_' + id; }
