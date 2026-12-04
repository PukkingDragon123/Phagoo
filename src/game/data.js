// Game design data: mutations, enemies, upgrade tree, trophies.
export const MUTATIONS = {
  // actives
  bulk_up: { type: 'active', name: 'Bulk Up', icon: 'bulk_up', cd: 14, desc: 'Transform into a hilariously jacked PHAGOO for 5s: +50% max health & damage. Spin/dash disabled while swole.', lv: ['5s, +50%', '6s, +60%', '7s, +70% & knockback immunity'] },
  poison_spit: { type: 'active', name: 'Poison Spit', icon: 'poison_spit', cd: 1.1, desc: 'Spray a toxic glob toward the cursor. Poisons enemies and dissolves fat deposits.', lv: ['3 globs', '5 globs, +poison', '7 globs, lingering puddle'] },
  corkscrew_drill: { type: 'active', name: 'Corkscrew Drill', icon: 'corkscrew_drill', cd: 2.2, desc: 'Spin into a living drill and bore forward. Pierces membrane barriers and enemies.', lv: ['short drill', 'longer drill', 'drill leaves shockwaves'] },
  toxic_cyclone: { type: 'active', name: 'Toxic Cyclone', icon: 'toxic_cyclone', cd: 6, desc: 'MERGED: a spinning tornado of poison that shreds and poisons everything around you.', merged: true, lv: ['3s cyclone', '4s cyclone', '5s, pulls enemies in'] },
  iron_fist: { type: 'active', name: 'Iron Fist', icon: 'iron_fist', cd: 8, desc: 'MERGED: armor your fist with crab chitin and deliver a colossal punch that shatters clots.', merged: true, lv: ['heavy', 'heavier', 'heaviest'] },
  spore_cloud: { type: 'active', name: 'Spore Puff', icon: 'spore_cloud', cd: 7, desc: 'Burst into a choking cloud of borrowed spores. Germs inside are poisoned and slowed to a crawl. Melts fat, too.', lv: ['3s cloud', '4s, wider cloud', '5s, the cloud follows you'] },
  phage_swarm: { type: 'active', name: 'Phage Swarm', icon: 'phage_swarm', cd: 5, desc: 'Copy the virus trick: fire tiny homing phages that hunt down the nearest germs.', lv: ['3 phages', '5 phages', '7 phages that poison'] },
  mite_pounce: { type: 'active', name: 'Mite Pounce', icon: 'mite_pounce', cd: 3.5, desc: 'Leap toward the cursor like a dust mite and belly-slam the ground with a shockwave. Invulnerable mid-air.', lv: ['short pounce', 'longer leap, harder slam', 'the slam stuns everything'] },
  // passives
  thick_membrane: { type: 'passive', name: 'Thick Membrane', icon: 'thick_membrane', desc: '+15% max health per level. Your membrane gets fluffier.', lv: ['+15% HP', '+30% HP', '+45% HP & -10% dmg taken'] },
  chain_combo: { type: 'passive', name: 'Chain Combo', icon: 'chain_combo', desc: 'Faster punches. Every 4th jab is a free double hit.', lv: ['+12% punch speed', '+24%', '+36%'] },
  flagella_boost: { type: 'passive', name: 'Flagella Boost', icon: 'flagella_boost', desc: 'Grow a tiny whip-tail: faster swimming, stronger against currents.', lv: ['+15% speed', '+25% speed', '+35% & swim through strong currents'] },
  crab_claw: { type: 'passive', name: 'Crab Claw', icon: 'crab_claw', desc: 'Your fist sprouts a pincer: +20% damage, punches break armor faster.', lv: ['+20% dmg', '+30% dmg', '+40% dmg & armor-break'] },
  sticky_membrane: { type: 'passive', name: 'Sticky Membrane', icon: 'sticky_membrane', desc: 'Engulf faster and stick to walls against currents.', lv: ['+30% engulf', '+60% engulf', 'instant grab on stunned'] },
  regen: { type: 'passive', name: 'Regeneration', icon: 'regen', desc: 'Slowly regenerate health while not taking damage.', lv: ['0.6%/s', '1%/s', '1.5%/s'] },
  acid_blood: { type: 'passive', name: 'Acid Blood', icon: 'acid_blood', desc: 'Stolen from H. pylori: stomach acid can\'t hurt you and poison wears off faster.', lv: ['acid immunity', '+ poison lasts 40% shorter', '+ attackers get burned'] },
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
  crab: { name: 'Carcino-Crab', hp: 95, dmg: 15, speed: 3, r: 0.95, exp: 30, glucose: 16, mats: { protein: 3, lipid: 1 }, digest: 5, mutation: 'crab_claw', mutChance: 0.5, icon: 'enemy_crab', desc: 'Cancer minion with an armored front that deflects bullets. Flank it, use a marksman round, or break its guard with a charged punch.' },
  biofilm: { name: 'Biofilm Colony', hp: 140, dmg: 8, speed: 0, r: 1.3, exp: 26, glucose: 30, mats: { lipid: 2 }, digest: 0, inedible: 'Too big and slimy to swallow!', icon: 'enemy_biofilm', desc: 'A slimy city of bacteria. Spawns minions and spits slime. Peroxide grenades melt it fast.' },
  shadow: { name: 'Shadow Tumor', hp: 9999, dmg: 30, speed: 3.6, r: 2.2, exp: 0, glucose: 0, inedible: 'Cancer cells cannot be eaten... RUN!', icon: 'enemy_cancer', desc: 'A wandering cancer mass. Invulnerable, even to bullets. Avoid its gaze.' },
  dummy: { name: 'Practice Germ', hp: 30, dmg: 0, speed: 0.6, r: 0.6, exp: 5, glucose: 3, mats: { protein: 1 }, digest: 1.6, mutation: null, icon: 'enemy_staph', desc: 'Captain Myo\'s very tired training germ.' },
  spore: { name: 'Puffball Spore', hp: 22, dmg: 6, speed: 1.6, r: 0.55, exp: 9, glucose: 5, mats: { lipid: 1 }, digest: 2, mutation: 'spore_cloud', mutChance: 0.35, icon: 'enemy_spore', desc: 'A drifting fungal spore. Rides the air, then puffs a choking cloud when you get close.' },
  virus: { name: 'Capsid Phage', hp: 26, dmg: 5, speed: 3.2, r: 0.5, exp: 12, glucose: 6, mats: { protein: 2 }, digest: 2.4, mutation: 'phage_swarm', mutChance: 0.35, icon: 'enemy_virus', desc: 'A hopping virus on spider legs. Latches onto your membrane and drains you. SPIN to shake it off!' },
  pylori: { name: 'Helico Pylori', hp: 60, dmg: 11, speed: 4.2, r: 0.55, exp: 20, glucose: 11, mats: { protein: 2, enzyme: 1 }, digest: 3.5, mutation: 'acid_blood', mutChance: 0.5, acidproof: true, icon: 'enemy_pylori', desc: 'A corkscrew stomach germ that laughs at acid. Circles, spits acid, then screws straight at you.' },
  mite: { name: 'Dust Mite Queen', hp: 130, dmg: 16, speed: 3.4, r: 1.1, exp: 60, glucose: 40, mats: { protein: 4, lipid: 2, enzyme: 2 }, digest: 5, mutation: 'mite_pounce', mutChance: 1, icon: 'enemy_mite', desc: 'An eight-legged lung squatter. Charges, stomps and lays spore eggs.' },
  boss_plaque: { name: 'Gingivore', hp: 1400, dmg: 20, r: 3.5, exp: 300, glucose: 260, mats: { protein: 10, lipid: 6, enzyme: 4 }, digest: 6, icon: 'enemy_boss_plaque', desc: 'The Plaque Titan. A gum-rotting colossus of bacteria and tartar.' },
  boss_tar: { name: 'Smoggorath', hp: 1800, dmg: 22, r: 3.6, exp: 420, glucose: 340, mats: { protein: 12, lipid: 8, enzyme: 6 }, digest: 6, icon: 'enemy_boss_tar', desc: 'The Tar Titan. A wheezing mass of soot squatting in the bronchi. Malignus left it behind.' },
};
// Boss variants built on the Gingivore rig (boss.js): look, projectiles, minions and extra attacks.
export const BOSSES = {
  boss_plaque: { name: 'GINGIVORE', title: 'The Plaque Titan' },
  boss_tar: { name: 'SMOGGORATH', title: 'The Tar Titan', recolor: { body: 0x5a4a48, plate: 0x3a3236, tent: 0x4a3a3c, sheen: 0xffa070 }, roar: 0xff9a50, smoke: 0x2e2628, tint: 0x3a3034, tintA: 0.12, core: 0xff7a30, light: 0xffa060, proj: 'tar', spit: 0x4a4044, minions: ['spore', 'virus'], smog: true, enrage: 0x7a3420 },
};
// Upgrade tree: part -> nodes. cost {glucose, protein, lipid, enzyme}. req: node ids.
export const PARTS = {
  membrane: { name: 'Membrane', icon: 'part_membrane', desc: 'Your squishy outer skin. More membrane = more health.', nodes: [
    { id: 'mem1', name: 'Plump Membrane', desc: '+20 max health', cost: { glucose: 40, protein: 2 }, fx: { hp: 20 } },
    { id: 'mem2', name: 'Double Layer', desc: '+25 max health', cost: { glucose: 90, protein: 4, lipid: 1 }, req: ['mem1'], fx: { hp: 25 } },
    { id: 'mem3', name: 'Lipid Armor', desc: 'Take 12% less damage', cost: { glucose: 140, lipid: 4 }, req: ['mem2'], fx: { armor: 0.12 } },
    { id: 'mem4', name: 'Self-Repair', desc: 'Regenerate 0.5% health per second', cost: { glucose: 200, protein: 4, enzyme: 1 }, req: ['mem2'], fx: { regen: 0.005 } },
  ] },
  arms: { name: 'Pseudopod Arms', icon: 'part_arms', desc: 'Stretchy punching arms made of membrane. Punch with RIGHT CLICK.', nodes: [
    { id: 'arm1', name: 'Firm Fists', desc: '+20% punch damage', cost: { glucose: 45, protein: 2 }, fx: { dmg: 0.2 } },
    { id: 'arm2', name: 'Long Stretch', desc: '+30% punch reach', cost: { glucose: 80, protein: 3 }, req: ['arm1'], fx: { reach: 0.3 } },
    { id: 'arm3', name: 'Quick Charge', desc: 'Stretch punch charges 40% faster', cost: { glucose: 110, protein: 3, lipid: 1 }, req: ['arm1'], fx: { charge: 0.4 } },
    { id: 'arm4', name: 'Mega Mitts', desc: 'Huge fists: +25% damage, bigger hitbox', cost: { glucose: 220, protein: 6, enzyme: 1 }, req: ['arm2', 'arm3'], fx: { dmg: 0.25, fist: 0.35 } },
  ] },
  shield: { name: 'Shield', icon: 'part_shield', desc: 'Your arm morphs into a membrane shield. Hold F to raise it.', nodes: [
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
  granules: { name: 'Granules', icon: 'part_granules', desc: 'Tiny sacs of enzymes & venom packed in your cytoplasm. A neutrophil\'s secret weapons.', nodes: [
    { id: 'gr1', icon: 'protein', name: 'Enzyme Granules', desc: 'Digested germs give +1 bonus protein', cost: { glucose: 60, protein: 2 }, fx: { bonusMat: 1 } },
    { id: 'gr2', icon: 'poison_spit', name: 'Venom Granules', desc: 'Your poison eats germs alive: 6 damage per second', cost: { glucose: 110, protein: 3, lipid: 1 }, req: ['gr1'], fx: { venom: 6 } },
    { id: 'gr3', icon: 'part_granules', name: 'Degranulate', desc: 'Charged punches spray 3 enzyme shards on impact', cost: { glucose: 140, protein: 4, enzyme: 1 }, req: ['gr1'], fx: { shards: 3 } },
    { id: 'gr4', icon: 'toxic_cyclone', name: 'Oxidative Burst', desc: 'Spin push poisons everything it hits', cost: { glucose: 230, protein: 5, enzyme: 2 }, req: ['gr2', 'gr3'], fx: { spinPoison: 2.5 } },
  ] },
  lysosome: { name: 'Lysosome', icon: 'part_lysosome', desc: 'Your little acid bag. Breaks things down \u2014 just never point it at yourself.', nodes: [
    { id: 'ly1', icon: 'acid_blood', name: 'Acid Lining', desc: 'Take 50% less damage from acid & poison', cost: { glucose: 70, lipid: 2 }, fx: { acidRes: 0.5 } },
    { id: 'ly2', icon: 'glucose', name: 'Recycler', desc: 'Digesting germs gives +40% glucose', cost: { glucose: 90, protein: 2, lipid: 1 }, fx: { digestGlu: 0.4 } },
    { id: 'ly3', icon: 'part_lysosome', name: 'Autophagy', desc: 'Below 30% health, regenerate 2% per second', cost: { glucose: 170, lipid: 3, enzyme: 1 }, req: ['ly1'], fx: { lowRegen: 0.02 } },
    { id: 'ly4', icon: 'engulf', name: 'Lytic Grip', desc: 'Engulf 35% faster; dizzy germs stay dizzy 50% longer', cost: { glucose: 150, protein: 3, lipid: 2 }, req: ['ly2'], fx: { engulf: 0.35, weakT: 0.5 } },
  ] },
  mito: { name: 'Mitochondria', icon: 'part_mito', desc: 'The powerhouse of the cell! Burns sugar into pure hustle.', nodes: [
    { id: 'mi1', icon: 'part_mito', name: 'Powerhouse', desc: 'Mutation cooldowns 12% shorter', cost: { glucose: 80, protein: 1, lipid: 1 }, fx: { cdr: 0.12 } },
    { id: 'mi2', icon: 'swim_boost', name: 'Sugar Rush', desc: 'Sprinting (SHIFT) is 15% faster', cost: { glucose: 70, lipid: 2 }, fx: { sprint: 0.15 } },
    { id: 'mi3', icon: 'enzyme', name: 'ATP Overdrive', desc: 'Mutation cooldowns a further 13% shorter', cost: { glucose: 200, protein: 3, enzyme: 2 }, req: ['mi1'], fx: { cdr: 0.13 } },
    { id: 'mi4', icon: 'regen', name: 'Second Wind', desc: 'A broken shield no longer stuns you, and heals 30', cost: { glucose: 160, lipid: 3, enzyme: 1 }, req: ['mi2'], fx: { secondWind: 1 } },
  ] },
  // single sidearm, upgraded here instead of swapping weapons (fx read by gun.js)
  gun: { name: 'Antibody Blaster', icon: 'wpn_ab_rifle', desc: 'Your one and only gun. Upgrade it, never replace it.', nodes: [
    { id: 'gn1', icon: 'wpn_ab_rifle', name: 'Hardened Rounds', desc: 'Shots deal 25% more damage', cost: { glucose: 50, protein: 2 }, fx: { gunDmg: 0.25 } },
    { id: 'gn2', icon: 'ammo', name: 'Extended Mag', desc: '+8 rounds per magazine', cost: { glucose: 70, protein: 2, lipid: 1 }, req: ['gn1'], fx: { gunMag: 8 } },
    { id: 'gn3', icon: 'chain_combo', name: 'Rapid Cycler', desc: 'Fire 25% faster', cost: { glucose: 90, protein: 3 }, req: ['gn1'], fx: { gunRate: 0.25 } },
    { id: 'gn4', icon: 'swim_boost', name: 'Speed Loader', desc: 'Reload 35% faster', cost: { glucose: 110, lipid: 2, enzyme: 1 }, req: ['gn2'], fx: { gunReload: 0.35 } },
    { id: 'gn5', icon: 'phage_swarm', name: 'Split Antibodies', desc: 'Every shot fans out into 3 rounds', cost: { glucose: 180, protein: 4, enzyme: 2 }, req: ['gn3'], fx: { gunSplit: 1 } },
    { id: 'gn6', icon: 'corkscrew_drill', name: 'Piercing Tips', desc: 'Rounds punch through every germ in a line', cost: { glucose: 200, protein: 4, lipid: 2 }, req: ['gn4'], fx: { gunPierce: 1 } },
    { id: 'gn7', icon: 'acid_blood', name: 'Oxidizer Core', desc: 'Rounds burst on impact, splashing nearby germs', cost: { glucose: 320, enzyme: 5, lipid: 3 }, req: ['gn5', 'gn6'], fx: { gunBlast: 1 } },
  ] },
};
export const TROPHIES = {
  first_bite: { name: 'First Bite', desc: 'Engulf your very first germ.', icon: 'trophy_first_bite' },
  family: { name: 'Family Time', desc: 'Talk to both parents before the explosion.', icon: 'trophy_family' },
  gym: { name: 'Gym Rat', desc: 'Finish Captain Myo\'s training.', icon: 'trophy_gym' },
  glutton: { name: 'Bottomless Vacuole', desc: 'Eat 25 enemies.', icon: 'trophy_glutton' },
  explorer: { name: 'Vascular Explorer', desc: 'Visit every room of the Bloodstream.', icon: 'trophy_explorer' },
  boss1: { name: 'Plaque Breaker', desc: 'Defeat Gingivore.', icon: 'trophy_boss1' },
  boss2: { name: 'Smog Buster', desc: 'Defeat Smoggorath.', icon: 'trophy_boss2' },
  crossroads: { name: 'Crossroads Cartographer', desc: 'Visit every room of the Crossroads.', icon: 'trophy_crossroads' },
  secret: { name: 'Hidden Capillary', desc: 'Find a secret passage.', icon: 'trophy_secret' },
  rich: { name: 'Sugar Rush', desc: 'Hold 500 glucose at once.', icon: 'trophy_rich' },
};
