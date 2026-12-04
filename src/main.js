// PHAGOO boot: engine → asset load + 3D icon bake (loading screen) → title → game.
import './ui/theme.css';
import { engine } from './core/engine.js';
import { input } from './core/input.js';
import { loadAssets } from './gfx/assets.js';
import { buildIcons, ICONS, getIcon } from './ui/icons3d.js';
import { UI } from './ui/menus.js';
import { LoadScene } from './ui/loadScene.js';
import { HUD } from './ui/hud.js';
import { LoadoutScreen } from './ui/loadout.js';
import { MapView } from './ui/mapview.js';
import { Game } from './game/game.js';
import { installAbilities } from './game/abilities.js';
import { S, settings, bus } from './game/state.js';
import { Face, faceDecal } from './gfx/face.js';
import audio from './audio/audio.js';

const root = document.getElementById('ui');
engine.init(document.getElementById('gl'));
try { engine.setPixelMode?.(settings.pixel || 'crisp'); } catch (e) { console.warn('pixel mode', e); }
engine.onLate(() => input.endFrame());
engine.start(); window.__engine = engine;

const ui = new UI(root);
const map = new MapView(ui);
const loadout = new LoadoutScreen(ui);
// Tab / pause-menu GENOME / LOADOUT all open the one GENE EXPRESSION RIG screen (skill tree first; ARSENAL + KIT tabs)
ui.upgrade = () => loadout.toggle({ tab: 'tree' }); ui.map = () => map.toggle(); ui.loadout = (o) => loadout.toggle(o);
// LOADOUT: COMBAT emits 'loadout:open' (L key / clicking your own cell out of combat); the screen emits 'loadout:close'
bus.on('loadout:open', (o) => { if (!loadout.isOpen) loadout.open(o || {}); }); window.__loadout = loadout;
const qp = new URLSearchParams(location.search);

ui.onStart = async (cont) => {
  ui.game?.teardown(); const g = (ui.game = new Game(ui)); g.FaceClass = Face; g.faceDecal = faceDecal; installAbilities(g);
  g.hud = new HUD(g, root); g.nurseMenu = (n) => ui.nurseMenu(n);
  const room = qp.get('room') || (cont ? S.room : 'home');
  if (cont && S.checkpoint && S.checkpoint.room === room) await g.loadRoom(room, null, { at: [S.checkpoint.x + 1.8, S.checkpoint.y], instant: true });
  else await g.loadRoom(room, qp.get('door'), { instant: true });
  if (cont) g.hud.fadeFrom(1.2);
  window.__game = g;
};

(async () => {
  const L = new LoadScene(); try { audio.init?.(); } catch {}
  const unlockAudio = () => { try { audio.init(); } catch {} removeEventListener('pointerdown', unlockAudio); removeEventListener('keydown', unlockAudio); };
  addEventListener('pointerdown', unlockAudio); addEventListener('keydown', unlockAudio);
  await loadAssets((p) => L.set(p * 0.6));
  await buildIcons((p) => L.set(0.6 + p * 0.4));
  window.__ready = true; window.__icons = { ICONS, getIcon };
  if (qp.has('skip')) { try { audio.init(); } catch {} L.kill(); if (qp.get('room')) { ui.titleEl = document.createElement('div'); ui.menuScene = { dispose() {}, push: 0, dive: 0 }; await ui.onStart(qp.has('cont')); } else ui.mainMenu(); return; }
  L.set(1); await L.done(); ui.mainMenu(); L.reveal();
})();
