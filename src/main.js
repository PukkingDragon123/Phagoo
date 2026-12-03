// PHAGOO boot: engine → asset load + 3D icon bake (loading screen) → title → game.
import { engine } from './core/engine.js';
import { input } from './core/input.js';
import { loadAssets } from './gfx/assets.js';
import { buildIcons, ICONS, getIcon } from './ui/icons3d.js';
import { UI } from './ui/menus.js';
import { HUD } from './ui/hud.js';
import { UpgradeScreen } from './ui/upgrade.js';
import { MapView } from './ui/mapview.js';
import { Game } from './game/game.js';
import { installAbilities } from './game/abilities.js';
import { S, settings } from './game/state.js';
import { Face, faceDecal } from './gfx/face.js';
import audio from './audio/audio.js';

const root = document.getElementById('ui');
engine.init(document.getElementById('gl'));
engine.onLate(() => input.endFrame());
engine.start(); window.__engine = engine;

const ui = new UI(root);
const upg = new UpgradeScreen(ui), map = new MapView(ui);
ui.upgrade = () => upg.toggle(); ui.map = () => map.toggle();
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
  const L = ui.loading(); try { audio.init?.(); } catch {}
  await loadAssets((p) => L.set(p * 0.6));
  await buildIcons((p) => L.set(0.6 + p * 0.4));
  window.__ready = true; window.__icons = { ICONS, getIcon };
  if (qp.has('skip')) { try { audio.init(); } catch {} document.querySelector('.screen.loading')?.remove(); if (qp.get('room')) { ui.titleEl = document.createElement('div'); ui.menuScene = { dispose() {}, push: 0, dive: 0 }; await ui.onStart(qp.has('cont')); } else ui.mainMenu(); return; }
  await L.done(); ui.mainMenu();
})();
