// Game design data: mutations, enemies, upgrade tree, trophies.
export const MUTATIONS = {
  // actives
  bulk_up: { type: 'active', name: 'Bulk Up', icon: 'bulk_up', cd: 14, desc: 'Transform into a hilariously jacked PHAGOO for 5s: +50% max health & damage. Spin/dash disabled while swole.', lv: ['5s, +50%', '6s, +60%', '7s, +70% & knockback immunity'] },
  poison_spit: { type: 'active', name: 'Poison Spit', icon: 'poison_spit', cd: 1.1, desc: 'Spray a toxic glob toward the cursor. Poisons enemies and dissolves fat deposits.', lv: ['3 globs', '5 globs, +poison', '7 globs, lingering puddle'] },
  corkscrew_drill: { type: 'active', name: 'Corkscrew Drill', icon: 'corkscrew_drill', cd: 2.2, desc: 'Spin into a living drill and bore forward. Pierces membrane barriers and enemies.', lv: ['short drill', 'longer drill', 'drill leaves shockwaves'] },
  toxic_cyclone: { type: 'active', name: 'Toxic Cyclone', icon: 'toxic_cyclone', cd: 6, desc: 'MERGED: a spinning tornado of poison that shreds and poisons everything around you.', merged: true, lv: ['3s cyclone', '4s cyclone', '5s, pulls enemies in'] },
  iron_fist: { type: 'active', name: 'Iron Fist', icon: 'iron_fist', cd: 8, desc: 'MERGED: armor your fist with crab chitin and deliver a colossal punch that shatters clots.', merged: true, lv: ['heavy', 'heavier', 'heaviest'] },
  // passives
  thick_membrane: { type: 'passive', name: 'Thick Membrane', icon: 'thick_membrane', desc: '+15% max health per level. Your membrane gets fluffier.', lv: ['+15% HP', '+30% HP', '+45% HP & -10% dmg taken'] },
  chain_combo: { type: 'passive', name: 'Chain Combo', icon: 'chain_combo', desc: 'Faster punches. Every 4th jab is a free double hit.', lv: ['+12% punch speed', '+24%', '+36%'] },
  flagella_boost: { type: 'passive', name: 'Flagella Boost', icon: 'flagella_boost', desc: 'Grow a tiny whip-tail: faster swimming, stronger against currents.', lv: ['+15% speed', '+25% speed', '+35% & swim through strong currents'] },
  crab_claw: { type: 'passive', name: 'Crab Claw', icon: 'crab_claw', desc: 'Your fist sprouts a pincer: +20% damage, punches break armor faster.', lv: ['+20% dmg', '+30% dmg', '+40% dmg & armor-break'] },
  sticky_membrane: { type: 'passive', name: 'Sticky Membrane', icon: 'sticky_membrane', desc: 'Engulf faster and stick to walls against currents.', lv: ['+30% engulf', '+60% engulf', 'instant grab on stunned'] },
  regen: { type: 'passive', name: 'Regeneration', icon: 'regen', desc: 'Slowly regenerate health while not taking damage.', lv: ['0.6%/s', '1%/s', '1.5%/s'] },
  glucose_sense: { type: 'passive', name: 'Glucose Sense', icon: 'glucose_sense', desc: '+30% glucose from everything. Sugar sparkles from farther away.', lv: ['+30%', '+50%', '+70%'] },
};
export const MERGES = [
  { a: 'poison_spit', b: 'spin_push', out: 'toxic_cyclone', need: 2, cost: { glucose: 120, enzyme: 1 } },
  { a: 'bulk_up', b: 'crab_claw', out: 'iron_fist', need: 1, cost: { glucose: 150, enzyme: 2 } },
];
// Enemy archetypes (stats are base; variants scale)
export const ENEMIES = {
  staph: { name: 'Staphylo Grape', hp: 34, dmg: 9, speed: 2.4, r: 0.6, exp: 8, glucose: 5, mats: { protein: 1 }, digest: 2.2, mutation: 'thick_membrane', mutChance: 0.35, icon: 'enemy_staph', desc: 'Grape-cluster bacteria. Bumbles toward you in clumps.' },
  strep: { name: 'Strepto Chain', hp: 48, dmg: 11, speed: 3.2, r: 0.45, exp: 12, glucose: 7, mats: { protein: 2 }, digest: 3, mutation: 'chain_combo', mutChance: 0.4, icon: 'enemy_strep', desc: 'A chain of cocci that whips like a snake.' },
  ecoli: { name: 'Speedy E. Coli', hp: 30, dmg: 10, speed: 6, r: 0.55, exp: 10, glucose: 6, mats: { protein: 1, lipid: 1 }, digest: 2.4, mutation: 'flagella_boost', mutChance: 0.45, icon: 'enemy_ecoli', desc: 'Rod with a whip-tail. Darts at you, then flees.' },
  toxin: { name: 'Toxin Bacillus', hp: 55, dmg: 8, speed: 2, r: 0.65, exp: 16, glucose: 9, mats: { protein: 2, lipid: 1 }, digest: 3.5, mutation: 'poison_spit', mutChance: 1, icon: 'enemy_toxin', desc: 'Leaks green toxin clouds and spits poison. Eat it to steal its venom.' },
  spiro: { name: 'Corkscrew Spirochete', hp: 70, dmg: 13, speed: 5, r: 0.5, exp: 22, glucose: 12, mats: { protein: 2, enzyme: 1 }, digest: 4, mutation: 'corkscrew_drill', mutChance: 1, icon: 'enemy_spirochete', desc: 'Clings to walls, then drills straight at you.' },
  crab: { name: 'Carcino-Crab', hp: 95, dmg: 15, speed: 3, r: 0.95, exp: 30, glucose: 16, mats: { protein: 3, lipid: 1 }, digest: 5, mutation: 'crab_claw', mutChance: 0.5, icon: 'enemy_crab', desc: 'Cancer minion with an armored front. Hit it from behind or break its guard with a charged punch.' },
  biofilm: { name: 'Biofilm Colony', hp: 140, dmg: 8, speed: 0, r: 1.3, exp: 26, glucose: 30, mats: { lipid: 2 }, digest: 0, inedible: 'Too big and slimy to swallow!', icon: 'enemy_biofilm', desc: 'A slimy city of bacteria. Spawns minions and spits slime.' },
  shadow: { name: 'Shadow Tumor', hp: 9999, dmg: 30, speed: 3.6, r: 2.2, exp: 0, glucose: 0, inedible: 'Cancer cells cannot be eaten... RUN!', icon: 'enemy_cancer', desc: 'A wandering cancer mass. Invulnerable. Avoid its gaze.' },
  dummy: { name: 'Practice Germ', hp: 30, dmg: 0, speed: 0.6, r: 0.6, exp: 5, glucose: 3, mats: { protein: 1 }, digest: 1.6, mutation: null, icon: 'enemy_staph', desc: 'Captain Myo\'s very tired training germ.' },
  boss_plaque: { name: 'Gingivore', hp: 1400, dmg: 20, r: 3.5, exp: 300, glucose: 260, mats: { protein: 10, lipid: 6, enzyme: 4 }, digest: 6, icon: 'enemy_boss_plaque', desc: 'The Plaque Titan. A gum-rotting colossus of bacteria and tartar.' },
};
// Upgrade tree: part -> nodes. cost {glucose, protein, lipid, enzyme}. req: node ids.
export const PARTS = {
  membrane: { name: 'Membrane', icon: 'part_membrane', desc: 'Your squishy outer skin. More membrane = more health.', nodes: [
    { id: 'mem1', name: 'Plump Membrane', desc: '+20 max health', cost: { glucose: 40, protein: 2 }, fx: { hp: 20 } },
    { id: 'mem2', name: 'Double Layer', desc: '+25 max health', cost: { glucose: 90, protein: 4, lipid: 1 }, req: ['mem1'], fx: { hp: 25 } },
    { id: 'mem3', name: 'Lipid Armor', desc: 'Take 12% less damage', cost: { glucose: 140, lipid: 4 }, req: ['mem2'], fx: { armor: 0.12 } },
    { id: 'mem4', name: 'Self-Repair', desc: 'Regenerate 0.5% health per second', cost: { glucose: 200, protein: 4, enzyme: 1 }, req: ['mem2'], fx: { regen: 0.005 } },
  ] },
  arms: { name: 'Pseudopod Arms', icon: 'part_arms', desc: 'Stretchy punching arms made of membrane.', nodes: [
    { id: 'arm1', name: 'Firm Fists', desc: '+20% punch damage', cost: { glucose: 45, protein: 2 }, fx: { dmg: 0.2 } },
    { id: 'arm2', name: 'Long Stretch', desc: '+30% punch reach', cost: { glucose: 80, protein: 3 }, req: ['arm1'], fx: { reach: 0.3 } },
    { id: 'arm3', name: 'Quick Charge', desc: 'Stretch punch charges 40% faster', cost: { glucose: 110, protein: 3, lipid: 1 }, req: ['arm1'], fx: { charge: 0.4 } },
    { id: 'arm4', name: 'Mega Mitts', desc: 'Huge fists: +25% damage, bigger hitbox', cost: { glucose: 220, protein: 6, enzyme: 1 }, req: ['arm2', 'arm3'], fx: { dmg: 0.25, fist: 0.35 } },
  ] },
  shield: { name: 'Shield', icon: 'part_shield', desc: 'Your arm morphs into a membrane shield.', nodes: [
    { id: 'sh1', name: 'Tough Shield', desc: '+40% shield durability', cost: { glucose: 40, lipid: 1 }, fx: { shield: 0.4 } },
    { id: 'sh2', name: 'Fast Recovery', desc: 'Shield regenerates 60% faster', cost: { glucose: 70, lipid: 2 }, req: ['sh1'], fx: { shieldRegen: 0.6 } },
    { id: 'sh3', name: 'Perfect Parry', desc: 'Raise shield just before a hit to stun the attacker', cost: { glucose: 160, protein: 3, enzyme: 1 }, req: ['sh1'], fx: { parry: 1 } },
  ] },
  stomach: { name: 'Digestive Vacuole', icon: 'part_stomach', desc: 'Where food goes to become power.', nodes: [
    { id: 'st1', name: 'Strong Enzymes', desc: 'Digest 35% faster', cost: { glucose: 50, protein: 2 }, fx: { digest: 0.35 } },
    { id: 'st2', name: 'Nutrient Sponge', desc: 'Eating heals 60% more', cost: { glucose: 80, lipid: 2 }, req: ['st1'], fx: { eatHeal: 0.6 } },
    { id: 'st3', name: 'Second Vacuole', desc: 'Hold 2 meals at once', cost: { glucose: 180, protein: 4, lipid: 2, enzyme: 1 }, req: ['st1'], fx: { stomach: 1 } },
  ] },
  nucleus: { name: 'Nucleus', icon: 'part_nucleus', desc: 'Your DNA command center. Unlocks mutation slots.', nodes: [
    { id: 'nu1', name: 'Gene Slot II (Active)', desc: '+1 active mutation slot', cost: { glucose: 120, protein: 3, enzyme: 1 }, fx: { aslot: 1 } },
    { id: 'nu2', name: 'Gene Slot II (Passive)', desc: '+1 passive mutation slot', cost: { glucose: 100, protein: 3 }, fx: { pslot: 1 } },
    { id: 'nu3', name: 'Gene Slot III (Active)', desc: '+1 active mutation slot', cost: { glucose: 260, protein: 6, enzyme: 3 }, req: ['nu1'], fx: { aslot: 1 } },
    { id: 'nu4', name: 'Gene Slot III (Passive)', desc: '+1 passive mutation slot', cost: { glucose: 240, protein: 6, enzyme: 2 }, req: ['nu2'], fx: { pslot: 1 } },
    { id: 'nu5', name: 'Fast Learner', desc: '+25% EXP from eating', cost: { glucose: 90, enzyme: 1 }, fx: { exp: 0.25 } },
  ] },
  flagella: { name: 'Locomotion', icon: 'part_flagella', desc: 'How you swim through the blood.', nodes: [
    { id: 'fl1', name: 'Smooth Glide', desc: '+12% swim speed', cost: { glucose: 40, lipid: 1 }, fx: { speed: 0.12 } },
    { id: 'fl2', name: 'Spin Master', desc: 'Spin push charges faster & hits harder', cost: { glucose: 90, protein: 2, lipid: 1 }, req: ['fl1'], fx: { spin: 0.4 } },
    { id: 'fl3', name: 'Rocket Dash', desc: 'Spin dash travels 40% farther', cost: { glucose: 150, lipid: 3 }, req: ['fl2'], fx: { dash: 0.4 } },
  ] },
};
export const TROPHIES = {
  first_bite: { name: 'First Bite', desc: 'Engulf your very first germ.', icon: 'trophy_first_bite' },
  family: { name: 'Family Time', desc: 'Talk to both parents before the explosion.', icon: 'trophy_family' },
  gym: { name: 'Gym Rat', desc: 'Finish Captain Myo\'s training.', icon: 'trophy_gym' },
  glutton: { name: 'Bottomless Vacuole', desc: 'Eat 25 enemies.', icon: 'trophy_glutton' },
  explorer: { name: 'Vascular Explorer', desc: 'Visit every room of the Bloodstream.', icon: 'trophy_explorer' },
  boss1: { name: 'Plaque Breaker', desc: 'Defeat Gingivore.', icon: 'trophy_boss1' },
  secret: { name: 'Hidden Capillary', desc: 'Find a secret passage.', icon: 'trophy_secret' },
  rich: { name: 'Sugar Rush', desc: 'Hold 500 glucose at once.', icon: 'trophy_rich' },
};
