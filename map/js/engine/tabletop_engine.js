/**
 * ЕНТРОПІЯ — Єдиний Тактичний Стіл VTT (Рівень 3, v2.2)
 *  - 17 унікальних багаторівневих Blueprint-ів, 1:1 узгоджених із силуетами всіх 23 споруд на карті регіону.
 *  - Нові архітектурні примітиви: poly (із сіткою плитки та тінню), arc_ring (розірвані арки), water, stairs, path.
 *  - Кешована процедурна підкладка середовища (ліс, кратер, скелі, узбережжя, метал) замість пласких квадратів.
 *  - Полігональний і круговий туман кімнат (ідеально повторює форму круглих куполів і шестигранників).
 *  - Розширені обʼєкти: beacon_core, mushroom_giant, crystal_cluster, automaton, stela_obelisk, root_mass, rubble, holo_table, bench.
 *  - Канонічний 2D-рушій кристалічних кубиків «Вітрувій» (1× +2, 2× +1, 3× 0).
 */

import { SeededNoise2D } from './noise.js';
import { drawAtlasSprite } from './art_assets.js';

export const VITRUVIA_STATS = [
  { id: 'health', name: "Здоров'я", icon: '♥' },
  { id: 'attention', name: 'Уважність', icon: '◉' },
  { id: 'combat', name: 'Битва', icon: '⚔' },
  { id: 'agility', name: 'Спритність', icon: '◈' },
  { id: 'thinking', name: 'Мислення', icon: '◆' },
  { id: 'social', name: 'Спілкування', icon: '◎' },
];

const TT_DIE_FACES = [
  { points: 2, mode: 'full' },
  { points: 1, mode: 'half' },
  { points: 1, mode: 'half' },
  { points: 0, mode: 'empty' },
  { points: 0, mode: 'empty' },
  { points: 0, mode: 'empty' },
];

const TT_BACKDROP_NOISE = new SeededNoise2D(9923);

function ttHexPts(cx, cy, r, rot = -Math.PI / 6) {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const a = rot + (i * Math.PI) / 3;
    pts.push([Number((cx + Math.cos(a) * r).toFixed(2)), Number((cy + Math.sin(a) * r).toFixed(2))]);
  }
  return pts;
}

function ttStarPts(cx, cy, rOut, rIn, points = 8, rot = -Math.PI / 2) {
  const pts = [];
  for (let i = 0; i < points * 2; i++) {
    const a = rot + (i * Math.PI) / points;
    const rad = i % 2 === 0 ? rOut : rIn;
    pts.push([Number((cx + Math.cos(a) * rad).toFixed(2)), Number((cy + Math.sin(a) * rad).toFixed(2))]);
  }
  return pts;
}

export function computeVitruviaPool(char, statId, extraMod = 0) {
  const base = Number(char?.stats?.[statId] ?? 2);
  const wounds = (char?.wounds?.[statId] || []).filter(Boolean).length;
  const woundPenalty = Math.floor(wounds / 2);
  const skills = (char?.skills || []).filter(
    (sk) => sk && sk.effectType !== 'none' && (sk.effectType === 'passive' || sk.active) && (sk.statId === statId || sk.statId === 'any')
  );
  const skillDiceMod = skills.reduce((acc, sk) => acc + (Number(sk.diceMod) || 0), 0);
  const flatBonus = skills.reduce((acc, sk) => acc + (Number(sk.flatBonus) || 0), 0);
  const pool = Math.max(0, base - woundPenalty + skillDiceMod + (Number(extraMod) || 0));
  return { base, wounds, woundPenalty, skillDiceMod, flatBonus, extraMod: Number(extraMod) || 0, pool, activeSkills: skills };
}

export function rollVitruviaDice(pool, flatBonus = 0) {
  const dice = [];
  let sum = 0;
  let crits = 0;
  for (let i = 0; i < pool; i++) {
    let idx;
    if (window.crypto?.getRandomValues) {
      const buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      idx = buf[0] % TT_DIE_FACES.length;
    } else {
      idx = Math.floor(Math.random() * TT_DIE_FACES.length);
    }
    const f = TT_DIE_FACES[idx];
    dice.push({ points: f.points, mode: f.mode });
    sum += f.points;
    if (f.points === 2) crits += 1;
  }
  return { dice, rawSum: sum, flatBonus, total: sum + flatBonus, crits, pool, rolledAt: Date.now() };
}

export function getCrystalFaceSvg(mode) {
  if (mode === 'full') {
    return `<svg viewBox="0 0 32 32" width="24" height="24" aria-hidden="true">
      <polygon points="16,2 28,16 16,30 4,16" fill="rgba(52,211,153,0.28)" stroke="#34d399" stroke-width="1.8" stroke-linejoin="round"/>
      <polygon points="16,7 23,16 16,25 9,16" fill="#34d399"/>
      <circle cx="16" cy="16" r="2" fill="#071018"/>
    </svg>`;
  }
  if (mode === 'half') {
    return `<svg viewBox="0 0 32 32" width="24" height="24" aria-hidden="true">
      <polygon points="16,2 28,16 16,30 4,16" fill="none" stroke="rgba(212,168,83,0.45)" stroke-width="1.4" stroke-dasharray="2.5 2"/>
      <polygon points="16,2 16,30 4,16" fill="rgba(212,168,83,0.28)" stroke="#d4a853" stroke-width="1.6"/>
      <polygon points="16,8 16,24 9,16" fill="#d4a853"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 32 32" width="24" height="24" aria-hidden="true">
    <polygon points="16,5 26,16 16,27 6,16" fill="none" stroke="#475569" stroke-width="1.4"/>
    <line x1="11" y1="16" x2="21" y2="16" stroke="#64748b" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`;
}

export function getActiveFloor(bp, activeFloorId) {
  if (!bp?.floors?.length) return null;
  return bp.floors.find((f) => f.id === activeFloorId) || bp.floors.find((f) => f.id === bp.defaultFloorId) || bp.floors[0];
}

/**
 * Генерує багаторівневий Blueprint у метрах відповідно до точного силуету споруди на карті регіону.
 */
export function buildStructureBlueprint(structure) {
  const type = structure?.blueprintType || 'forest_glade';
  const variant = structure?.domeVariant || 'standard';
  const title = structure?.title || 'Тактична сцена';

  // === 1. МЕГА-БІОКУПОЛ «ЕДЕМ-АЛЬФА» (4 яруси, 4 шлюзові вежі, кільцевий канал, пролом корінням) ===
  if (type === 'biodome_mega') {
    return {
      title,
      archetype: 'Мега-Біокупол (4 яруси)',
      biome: 'forest',
      widthM: 60,
      heightM: 60,
      cellSizeM: 2,
      defaultGrid: 'hex',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 27.5, y: 53.5 }, { x: 30, y: 54 }, { x: 32.5, y: 53.5 }, { x: 30, y: 51.5 }],
      floors: [
        {
          id: 'f3',
          levelLabel: 'Ярус 3',
          elevationM: '+48 м',
          name: 'Обсерваторія Клімат-Ядра',
          biome: 'void',
          ghostBelow: true,
          rooms: [
            { id: 'f3_core', name: 'Зенітне Клімат-Ядро', circle: { cx: 30, cy: 30, r: 12.6 }, unlocked: true },
            { id: 'f3_vents', name: 'Північні Жалюзі', x: 22, y: 5, w: 16, h: 12, unlocked: false },
          ],
          shapes: [
            { kind: 'ring', cx: 30, cy: 30, rOuter: 19.5, rInner: 16.0, fillDay: '#354b52', fillNight: '#16252e', stroke: '#67e8f9', lw: 0.32, railing: true },
            { kind: 'rect', x: 27.8, y: 9.5, w: 4.4, h: 7.5, fillDay: '#35484e', fillNight: '#17262e', stroke: '#93c5fd', lw: 0.28, railing: true },
            { kind: 'rect', x: 27.8, y: 43, w: 4.4, h: 7.5, fillDay: '#35484e', fillNight: '#17262e', stroke: '#93c5fd', lw: 0.28, railing: true },
            { kind: 'rect', x: 9.5, y: 27.8, w: 7.5, h: 4.4, fillDay: '#35484e', fillNight: '#17262e', stroke: '#93c5fd', lw: 0.28, railing: true },
            { kind: 'rect', x: 43, y: 27.8, w: 7.5, h: 4.4, fillDay: '#35484e', fillNight: '#17262e', stroke: '#93c5fd', lw: 0.28, railing: true },
            { kind: 'circle', cx: 30, cy: 30, r: 12.6, fillDay: '#27424a', fillNight: '#10222c', stroke: '#d4a853', lw: 0.65, shadow: true },
            { kind: 'water', cx: 30, cy: 30, r: 4.4, foam: true },
          ],
          walls: [],
          doors: [{ x: 30, y: 17.4, w: 3.4, horiz: true, label: 'МІСТ ПН' }, { x: 30, y: 42.6, w: 3.4, horiz: true, label: 'МІСТ ПД' }],
          lifts: [{ x: 30, y: 22.8, r: 1.9, label: '⇅ ЛІФТ' }],
          props: [
            { kind: 'holo_table', x: 30, y: 30, r: 2.3 },
            { kind: 'console', x: 24.5, y: 30, w: 2.6, h: 1.3 },
            { kind: 'console', x: 35.5, y: 30, w: 2.6, h: 1.3 },
            { kind: 'turbine', x: 30, y: 10.6, r: 2.1 },
            { kind: 'turbine', x: 30, y: 49.4, r: 2.1 },
            { kind: 'turbine', x: 10.6, y: 30, r: 2.1 },
            { kind: 'turbine', x: 49.4, y: 30, r: 2.1 },
          ],
          labels: [{ x: 30, y: 35.8, text: 'КЛІМАТ-ЯДРО' }, { x: 30, y: 7.4, text: 'СОНЯЧНІ ЖАЛЮЗІ' }, { x: 13.5, y: 21.5, text: 'БЕЗОДНЯ (−48м)', muted: true }],
        },
        {
          id: 'f2',
          levelLabel: 'Ярус 2',
          elevationM: '+24 м',
          name: 'Підвісні Містки Крони',
          biome: 'void',
          ghostBelow: true,
          rooms: [
            { id: 'f2_ring', name: 'Кільцеві Містки', circle: { cx: 30, cy: 30, r: 22.5 }, unlocked: true },
            { id: 'f2_east_breach', name: 'Пролом у Склі', x: 44, y: 18, w: 12, h: 20, unlocked: false },
          ],
          shapes: [
            { kind: 'ring', cx: 30, cy: 30, rOuter: 21.8, rInner: 17.6, fillDay: '#2d4b46', fillNight: '#14262c', stroke: '#7dd3fc', lw: 0.35, railing: true, shadow: true },
            { kind: 'rect', x: 28, y: 9.5, w: 4, h: 41, fillDay: '#35504c', fillNight: '#16282e', stroke: '#a5f3fc', lw: 0.25, railing: true },
            { kind: 'rect', x: 9.5, y: 28, w: 41, h: 4, fillDay: '#35504c', fillNight: '#16282e', stroke: '#a5f3fc', lw: 0.25, railing: true },
            { kind: 'circle', cx: 30, cy: 30, r: 6.4, fillDay: '#2c4840', fillNight: '#12282a', stroke: '#34d399', lw: 0.45 },
            { kind: 'circle', cx: 13.5, cy: 17.5, r: 4.0, fillDay: '#273c40', fillNight: '#132128', stroke: '#6cb8a6', lw: 0.4 },
            { kind: 'circle', cx: 46.5, cy: 19.5, r: 4.2, fillDay: '#383d3b', fillNight: '#1b2226', stroke: '#d4a853', lw: 0.45 },
          ],
          walls: [],
          doors: [{ x: 44.5, y: 30, w: 3.2, horiz: false, label: 'ПРОЛОМ' }],
          lifts: [{ x: 30, y: 26.2, r: 1.9, label: '⇅ ЛІФТ' }, { x: 30, y: 49.0, r: 1.7, label: '⇅ СХОДИ' }],
          props: [
            { kind: 'tree', x: 19.5, y: 19.5, r: 3.2 },
            { kind: 'tree', x: 40.5, y: 20.5, r: 3.0 },
            { kind: 'tree', x: 20, y: 40, r: 2.9 },
            { kind: 'tree', x: 39.5, y: 39.5, r: 2.8 },
            { kind: 'root_mass', x: 50.2, y: 24, r: 2.6 },
            { kind: 'cryo_pod', x: 12.6, y: 17.2, w: 1.5, h: 2.6 },
            { kind: 'cryo_pod', x: 14.5, y: 17.2, w: 1.5, h: 2.6 },
            { kind: 'console', x: 46.5, y: 19.5, w: 2.6, h: 1.4 },
          ],
          labels: [{ x: 13.5, y: 12.2, text: 'ЛАБ. КРОНИ' }, { x: 46.5, y: 13.6, text: 'ПРОЛОМ СКЛА' }, { x: 30, y: 33.8, text: 'ДЕРЕВО-СЕРЦЕ' }],
        },
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '0 м',
          name: 'Головний Атріум та 4 Шлюзи',
          biome: 'forest',
          ghostBelow: false,
          rooms: [
            { id: 'rm_south_gate', name: 'Південний Шлюз', x: 24, y: 49, w: 12, h: 9, unlocked: true },
            { id: 'rm_central_atrium', name: 'Атріум «Едем»', circle: { cx: 30, cy: 30, r: 16.5 }, unlocked: true },
            { id: 'rm_west_grove', name: 'Західна Гідропоніка', x: 4, y: 18, w: 12, h: 24, unlocked: false },
            { id: 'rm_east_lab', name: 'Східна Біо-Лабораторія', x: 44, y: 18, w: 12, h: 24, unlocked: false },
            { id: 'rm_north_core', name: 'Північний Пульт', x: 22, y: 3, w: 16, h: 11, unlocked: false },
          ],
          shapes: [
            { kind: 'path', pts: [[30, 60], [30, 52]], width: 5.5, color: 'rgba(182, 174, 152, 0.45)' },
            { kind: 'path', pts: [[0, 30], [7, 30]], width: 4.5, color: 'rgba(182, 174, 152, 0.42)' },
            { kind: 'path', pts: [[53, 30], [60, 30]], width: 4.5, color: 'rgba(182, 174, 152, 0.42)' },
            { kind: 'circle', cx: 30, cy: 30, r: 24.5, fillDay: '#1e3e35', fillNight: '#0c2224', stroke: '#8fbcb0', lw: 1.0, shadow: true },
            { kind: 'circle', cx: 30, cy: 30, r: 15.6, fillDay: '#244e42', fillNight: '#112e30', stroke: 'rgba(165,243,252,0.34)', lw: 0.4 },
            { kind: 'spokes', cx: 30, cy: 30, r: 24.5, count: 12, color: 'rgba(220,238,232,0.12)' },
            { kind: 'rect', x: 27.6, y: 9, w: 4.8, h: 42, fillDay: '#324246', fillNight: '#162328', stroke: 'rgba(235,230,218,0.22)', lw: 0.2 },
            { kind: 'rect', x: 9, y: 27.6, w: 42, h: 4.8, fillDay: '#324246', fillNight: '#162328', stroke: 'rgba(235,230,218,0.22)', lw: 0.2 },
            // 4 виносні шлюзові бастіони (1:1 з картою регіону)
            { kind: 'rect', x: 25.5, y: 50.5, w: 9, h: 7.2, fillDay: '#344046', fillNight: '#151f26', stroke: '#cbd5e1', lw: 0.5, shadow: true },
            { kind: 'rect', x: 25.5, y: 2.3, w: 9, h: 7.2, fillDay: '#344046', fillNight: '#18222a', stroke: '#d4a853', lw: 0.5, shadow: true },
            { kind: 'rect', x: 2.3, y: 25.5, w: 7.2, h: 9, fillDay: '#344046', fillNight: '#151f26', stroke: '#a9c4bd', lw: 0.5, shadow: true },
            { kind: 'rect', x: 50.5, y: 25.5, w: 7.2, h: 9, fillDay: '#344046', fillNight: '#151f26', stroke: '#d4a853', lw: 0.5, shadow: true },
            // Кільцевий канал і дерево-серце
            { kind: 'ring', cx: 30, cy: 30, rOuter: 6.8, rInner: 4.2, fillDay: '#28788a', fillNight: '#124c62', stroke: '#67e8f9', lw: 0.35 },
            { kind: 'circle', cx: 30, cy: 30, r: 4.2, fillDay: '#2d4b3c', fillNight: '#112520', stroke: '#34d399', lw: 0.4 },
          ],
          walls: [
            { x1: 16, y1: 17, x2: 16, y2: 27.2 }, { x1: 16, y1: 32.8, x2: 16, y2: 43 },
            { x1: 44, y1: 17, x2: 44, y2: 27.2 }, { x1: 44, y1: 32.8, x2: 44, y2: 43 },
          ],
          doors: [
            { x: 30, y: 50.5, w: 4.2, horiz: true, label: 'ШЛЮЗ ПД' },
            { x: 30, y: 9.5, w: 4.2, horiz: true, label: 'ШЛЮЗ ПН' },
            { x: 16, y: 30, w: 4.0, horiz: false, label: 'ДВЕРІ' },
            { x: 44, y: 30, w: 4.0, horiz: false, label: 'ДВЕРІ' },
          ],
          lifts: [{ x: 30, y: 26.2, r: 1.9, label: '⇅ ЛІФТ' }, { x: 30, y: 53.5, r: 1.4, label: '⇅' }],
          props: [
            { kind: 'tree', x: 20.5, y: 20.5, r: 2.5 }, { kind: 'tree', x: 39.5, y: 20.5, r: 2.5 },
            { kind: 'tree', x: 20.5, y: 39.5, r: 2.4 }, { kind: 'tree', x: 39.5, y: 39.5, r: 2.4 },
            { kind: 'tree', x: 7, y: 8, r: 2.8 }, { kind: 'tree', x: 52, y: 52, r: 2.9 },
            { kind: 'tree', x: 8, y: 52, r: 2.6 }, { kind: 'root_mass', x: 50.5, y: 22.5, r: 2.8 },
            { kind: 'planter', x: 12.2, y: 22.5, w: 4.4, h: 1.9 }, { kind: 'planter', x: 12.2, y: 37.5, w: 4.4, h: 1.9 },
            { kind: 'cryo_pod', x: 47.2, y: 22, w: 1.6, h: 2.7 }, { kind: 'cryo_pod', x: 49.2, y: 22, w: 1.6, h: 2.7 },
            { kind: 'cryo_pod', x: 47.2, y: 38, w: 1.6, h: 2.7 }, { kind: 'console', x: 30, y: 5.5, w: 3.6, h: 1.4 },
          ],
          labels: [{ x: 30, y: 30.6, text: 'АТРІУМ' }, { x: 11.8, y: 30, text: 'ГІДРОПОНІКА' }, { x: 48.2, y: 30, text: 'ЛАБОРАТОРІЯ' }, { x: 30, y: 55.8, text: 'ШЛЮЗ ПД' }],
        },
        {
          id: 'f0',
          levelLabel: 'Ярус −1',
          elevationM: '−14 м',
          name: 'Корінний Колектор',
          biome: 'underground',
          ghostBelow: false,
          rooms: [{ id: 'f0_cistern', name: 'Підземна Цистерна', circle: { cx: 30, cy: 30, r: 22 }, unlocked: true }],
          shapes: [
            { kind: 'circle', cx: 30, cy: 30, r: 21.5, fillDay: '#142a32', fillNight: '#08141c', stroke: '#4ca4b8', lw: 0.7 },
            { kind: 'water', cx: 30, cy: 30, r: 15.2, foam: false },
            { kind: 'circle', cx: 30, cy: 30, r: 5.6, fillDay: '#2c363a', fillNight: '#151c20', stroke: '#d4a853', lw: 0.45 },
            { kind: 'rect', x: 28, y: 10, w: 4, h: 40, fillDay: '#353e42', fillNight: '#182127', stroke: '#94a3b8', lw: 0.25, railing: true },
            { kind: 'rect', x: 10, y: 28, w: 40, h: 4, fillDay: '#353e42', fillNight: '#182127', stroke: '#94a3b8', lw: 0.25, railing: true },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 30, y: 26.2, r: 1.9, label: '⇅ ЛІФТ' }],
          props: [
            { kind: 'turbine', x: 19, y: 19, r: 2.3 }, { kind: 'turbine', x: 41, y: 19, r: 2.3 },
            { kind: 'turbine', x: 19, y: 41, r: 2.3 }, { kind: 'turbine', x: 41, y: 41, r: 2.3 },
            { kind: 'console', x: 30, y: 32, w: 2.6, h: 1.2 },
          ],
          labels: [{ x: 30, y: 13.4, text: 'БІО-ЦИСТЕРНА' }, { x: 30, y: 45, text: 'НАСОСНИЙ ЯРУС' }],
        },
      ],
    };
  }

  // === 2. МАЯК АРХАНГЕЛА I: РАФАЇЛЬ (8-променева зірка, 4 крила, парадні сходи, 4 поверхи) ===
  if (type === 'beacon_raphael' || type === 'beacon_plaza') {
    const starOuter = ttStarPts(24, 24, 18.2, 11.4, 8, -Math.PI / 2);
    const wingLen = 4.6;
    return {
      title,
      archetype: 'Зіркова Цитадель-Маяк (4 поверхи)',
      biome: 'cliff',
      widthM: 48,
      heightM: 48,
      cellSizeM: 2,
      defaultGrid: 'square',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 22, y: 42 }, { x: 24, y: 43 }, { x: 26, y: 42 }],
      floors: [
        {
          id: 'f4',
          levelLabel: 'Поверх 4',
          elevationM: '+64 м',
          name: 'Зенітний Ліхтар і Резонатор',
          biome: 'void',
          ghostBelow: true,
          rooms: [{ id: 'f4_top', name: 'Вершина Шпиля', circle: { cx: 24, cy: 24, r: 12 }, unlocked: true }],
          shapes: [
            { kind: 'poly', pts: ttStarPts(24, 24, 11.2, 7.6, 8), fillDay: '#2d4652', fillNight: '#0e2432', stroke: '#67e8f9', lw: 0.65, shadow: true, tileGrid: true },
            { kind: 'circle', cx: 24, cy: 24, r: 5.4, fillDay: '#1e4e62', fillNight: '#0e3c52', stroke: '#d4a853', lw: 0.5 },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 24, y: 29.8, r: 1.7, label: '⇅ ЛІФТ' }],
          props: [
            { kind: 'beacon_core', x: 24, y: 24, r: 3.4 },
            { kind: 'pillar', x: 18.5, y: 18.5, r: 1.1 }, { kind: 'pillar', x: 29.5, y: 18.5, r: 1.1 },
            { kind: 'pillar', x: 18.5, y: 29.5, r: 1.1 }, { kind: 'pillar', x: 29.5, y: 29.5, r: 1.1 },
          ],
          labels: [{ x: 24, y: 14.5, text: 'КРИСТАЛ-РЕЗОНАТОР' }, { x: 24, y: 38.5, text: 'ВИСОТА +64 м', muted: true }],
        },
        {
          id: 'f3',
          levelLabel: 'Поверх 3',
          elevationM: '+36 м',
          name: 'Галерея Архангела Рафаїля',
          biome: 'void',
          ghostBelow: true,
          rooms: [{ id: 'f3_arch', name: 'Архів Сигналів', circle: { cx: 24, cy: 24, r: 13.5 }, unlocked: true }],
          shapes: [
            { kind: 'poly', pts: ttHexPts(24, 24, 13.2, 0), fillDay: '#354852', fillNight: '#122029', stroke: '#d4a853', lw: 0.6, shadow: true, tileGrid: true },
            { kind: 'circle', cx: 24, cy: 24, r: 5.5, fillDay: '#1b3644', fillNight: '#0b1e28', stroke: '#67e8f9', lw: 0.35 },
          ],
          walls: [],
          doors: [{ x: 24, y: 35.4, w: 3.4, horiz: true, label: 'БАЛКОН' }],
          lifts: [{ x: 24, y: 29.8, r: 1.7, label: '⇅ ЛІФТ' }],
          props: [
            { kind: 'holo_table', x: 24, y: 24, r: 2.4 },
            { kind: 'console', x: 16.5, y: 24, w: 2.4, h: 1.3 },
            { kind: 'console', x: 31.5, y: 24, w: 2.4, h: 1.3 },
            { kind: 'cryo_pod', x: 24, y: 14.5, w: 2.2, h: 1.5 },
          ],
          labels: [{ x: 24, y: 19.2, text: 'ГАЛЕРЕЯ І' }, { x: 24, y: 12.2, text: 'АРХІВ РАФАЇЛЯ' }],
        },
        {
          id: 'f2',
          levelLabel: 'Поверх 2',
          elevationM: '+18 м',
          name: 'Зала Енергоконтурів',
          biome: 'void',
          ghostBelow: true,
          rooms: [{ id: 'f2_power', name: 'Турбінна Палата', circle: { cx: 24, cy: 24, r: 14.8 }, unlocked: true }],
          shapes: [
            { kind: 'poly', pts: ttStarPts(24, 24, 15.2, 10.6, 8), fillDay: '#324048', fillNight: '#131d24', stroke: '#67e8f9', lw: 0.55, shadow: true, tileGrid: true },
            { kind: 'spokes', cx: 24, cy: 24, r: 14.2, count: 8, color: 'rgba(212,168,83,0.22)' },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 24, y: 29.8, r: 1.8, label: '⇅ ЛІФТ' }],
          props: [
            { kind: 'turbine', x: 16.5, y: 20, r: 2.1 },
            { kind: 'turbine', x: 31.5, y: 20, r: 2.1 },
            { kind: 'turbine', x: 24, y: 13.5, r: 2.0 },
            { kind: 'console', x: 24, y: 24, w: 2.8, h: 1.4 },
          ],
          labels: [{ x: 24, y: 26.8, text: 'СТАБІЛІЗАТОРИ' }],
        },
        {
          id: 'f1',
          levelLabel: 'Поверх 1',
          elevationM: '0 м',
          name: '8-Променева Площа і Вежа',
          biome: 'cliff',
          ghostBelow: false,
          rooms: [
            { id: 'rm_plaza', name: 'Зіркова Площа', poly: starOuter, unlocked: true },
            { id: 'rm_spire', name: 'Фойє Вежі Маяка', circle: { cx: 24, cy: 24, r: 8.6 }, unlocked: false },
          ],
          shapes: [
            { kind: 'path', pts: [[24, 48], [24, 38]], width: 6.2, color: 'rgba(182, 188, 190, 0.36)' },
            // 4 стабілізаторні крила (1:1 з картою регіону!)
            { kind: 'rect', x: 21.5, y: 2.6, w: 5, h: wingLen + 2.5, fillDay: '#425662', fillNight: '#1b2c36', stroke: '#67e8f9', lw: 0.4, shadow: true },
            { kind: 'rect', x: 21.5, y: 38.2, w: 5, h: 4.5, fillDay: '#425662', fillNight: '#1b2c36', stroke: '#67e8f9', lw: 0.4, shadow: true },
            { kind: 'rect', x: 2.6, y: 21.5, w: wingLen + 2.5, h: 5, fillDay: '#425662', fillNight: '#1b2c36', stroke: '#67e8f9', lw: 0.4, shadow: true },
            { kind: 'rect', x: 38.2, y: 21.5, w: wingLen + 2.5, h: 5, fillDay: '#425662', fillNight: '#1b2c36', stroke: '#67e8f9', lw: 0.4, shadow: true },
            // 8-променева цитадель
            { kind: 'poly', pts: starOuter, fillDay: '#4a5a60', fillNight: '#182832', stroke: '#d4a853', lw: 0.72, shadow: true, tileGrid: true },
            { kind: 'spokes', cx: 24, cy: 24, r: 17.6, count: 8, color: 'rgba(103,232,249,0.22)' },
            // Парадні сходи на півдні
            { kind: 'stairs', x: 21.2, y: 40.0, w: 5.6, h: 5.2, dir: 'N' },
            // Центральна основа вежі Маяка
            { kind: 'circle', cx: 24, cy: 24, r: 8.6, fillDay: '#22404e', fillNight: '#102d3c', stroke: '#d4a853', lw: 0.7, shadow: true },
          ],
          walls: [],
          doors: [{ x: 24, y: 32.5, w: 3.8, horiz: true, label: 'ШЛЮЗ ВЕЖІ' }],
          lifts: [{ x: 24, y: 28.4, r: 1.7, label: '⇅ ЛІФТ' }],
          props: [
            { kind: 'beacon_core', x: 24, y: 24, r: 2.2 },
            { kind: 'pillar', x: 14, y: 14, r: 1.3 }, { kind: 'pillar', x: 34, y: 14, r: 1.3 },
            { kind: 'pillar', x: 14, y: 34, r: 1.3 }, { kind: 'pillar', x: 34, y: 34, r: 1.3 },
            { kind: 'tree', x: 5.5, y: 6.5, r: 2.5 }, { kind: 'tree', x: 42.5, y: 7, r: 2.3 },
            { kind: 'tree', x: 6, y: 41.5, r: 2.5 }, { kind: 'tree', x: 42, y: 41, r: 2.6 },
          ],
          labels: [{ x: 24, y: 36.2, text: 'ЗІРКОВА ПЛОЩА' }, { x: 24, y: 18.2, text: 'ОСНОВА ВЕЖІ' }, { x: 24, y: 5.0, text: 'СТАБ. ПН' }],
        },
      ],
    };
  }

  // === 3. ОРБІТАЛЬНЕ КІЛЬЦЕ «ГЕЛІОС-04» (СПРАВЖНЯ РОЗІРВАНА C-ПОДІБНА АРКА В КРАТЕРІ!) ===
  if (type === 'ruin_orbital_ring') {
    return {
      title,
      archetype: 'Орбітальне Кільце в кратері (3 яруси)',
      biome: 'crater',
      widthM: 56,
      heightM: 56,
      cellSizeM: 2,
      defaultGrid: 'hex',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 25, y: 48 }, { x: 28, y: 49 }, { x: 31, y: 48 }],
      floors: [
        {
          id: 'f2',
          levelLabel: 'Ярус 2',
          elevationM: '+18 м',
          name: 'Верхній Хребет C-Арки',
          biome: 'void',
          ghostBelow: true,
          rooms: [{ id: 'f2_arch', name: 'Зламана Титанова Дуга', x: 6, y: 6, w: 44, h: 44, unlocked: true }],
          shapes: [
            { kind: 'arc_ring', cx: 28, cy: 28, rOuter: 20.5, rInner: 14.8, a0: 0.42, a1: Math.PI * 1.7, fillDay: '#464d52', fillNight: '#1d242a', stroke: '#d4a853', lw: 0.65, railing: true, shadow: true },
            { kind: 'rect', x: 22, y: 10.2, w: 10, h: 4.4, fillDay: '#373e42', fillNight: '#1a2026', stroke: '#d4a853', lw: 0.35, railing: true },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 27, y: 12.4, r: 1.8, label: '⇅ СХОДИ' }],
          props: [
            { kind: 'console', x: 14, y: 18, w: 2.6, h: 1.4 },
            { kind: 'rubble', x: 42, y: 14, r: 2.4 },
            { kind: 'rubble', x: 42, y: 37, r: 2.4 },
            { kind: 'root_mass', x: 10.5, y: 31, r: 2.8 },
          ],
          labels: [{ x: 28, y: 28, text: 'ЗАТОПЛЕНИЙ КРАТЕР (−18 м)', muted: true }, { x: 44, y: 26, text: 'РОЗЛОМ АРКИ' }],
        },
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '0 м',
          name: 'C-Арка та Затоплений Кратер',
          biome: 'crater',
          ghostBelow: false,
          rooms: [
            { id: 'rm_shore', name: 'Берег Кратера', x: 10, y: 38, w: 36, h: 16, unlocked: true },
            { id: 'rm_arc_hull', name: 'Коридори Дуги «Геліос»', circle: { cx: 28, cy: 28, r: 22 }, unlocked: true },
            { id: 'rm_core', name: 'Ядро Супутника', circle: { cx: 26, cy: 28, r: 6.4 }, unlocked: false },
          ],
          shapes: [
            { kind: 'water', cx: 28, cy: 28, r: 20.5, foam: true },
            // Кореневий місток із берега до ядра
            { kind: 'path', pts: [[28, 52], [27, 42], [26, 33]], width: 4.2, color: '#584838' },
            // Справжня C-подібна арка (1:1 з картою регіону!)
            { kind: 'arc_ring', cx: 28, cy: 28, rOuter: 21.8, rInner: 14.5, a0: 0.42, a1: Math.PI * 1.7, fillDay: '#42484c', fillNight: '#1c2329', stroke: '#d4a853', lw: 0.85, shadow: true },
            // Острів-Ядро супутника
            { kind: 'poly', pts: ttHexPts(26, 28, 6.4), fillDay: '#353e42', fillNight: '#1a242c', stroke: '#d4a853', lw: 0.65, shadow: true, tileGrid: true },
            { kind: 'rect', x: 24.4, y: 33.2, w: 3.2, h: 9.2, fillDay: '#4c5256', fillNight: '#21282e', stroke: '#9aa4a8', lw: 0.3, railing: true },
          ],
          walls: [],
          doors: [{ x: 26, y: 33.4, w: 3.2, horiz: true, label: 'ШЛЮЗ ЯДРА' }],
          lifts: [{ x: 27, y: 12.4, r: 1.8, label: '⇅ СХОДИ' }],
          props: [
            { kind: 'holo_table', x: 26, y: 28, r: 2.1 },
            { kind: 'rubble', x: 42, y: 14, r: 2.6 }, { kind: 'rubble', x: 42, y: 38, r: 2.5 },
            { kind: 'root_mass', x: 10.5, y: 32, r: 3.0 },
            { kind: 'tree', x: 6.5, y: 46, r: 2.8 }, { kind: 'tree', x: 49, y: 47, r: 2.8 },
            { kind: 'tree', x: 7, y: 9, r: 2.6 },
            { kind: 'campfire', x: 30.5, y: 47.5, r: 1.0 },
          ],
          labels: [{ x: 26, y: 22.8, text: 'ЯДРО СУПУТНИКА' }, { x: 12, y: 23, text: 'ГАЛЕРЕЯ ДУГИ' }, { x: 45.5, y: 26, text: 'ПРОЛИВ' }],
        },
        {
          id: 'f0',
          levelLabel: 'Ярус −1',
          elevationM: '−12 м',
          name: 'Затоплена Граві-Камера',
          biome: 'underground',
          ghostBelow: false,
          rooms: [{ id: 'f0_vault', name: 'Нижній Контур', x: 10, y: 10, w: 36, h: 36, unlocked: true }],
          shapes: [
            { kind: 'water', cx: 28, cy: 28, r: 22, foam: false },
            { kind: 'arc_ring', cx: 28, cy: 28, rOuter: 17.5, rInner: 12.2, a0: 0.65, a1: Math.PI * 1.55, fillDay: '#2c363b', fillNight: '#131d24', stroke: '#67e8f9', lw: 0.5 },
            { kind: 'poly', pts: ttHexPts(26, 28, 7.2), fillDay: '#26343c', fillNight: '#111d24', stroke: '#d4a853', lw: 0.6, tileGrid: true },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 26, y: 23.2, r: 1.8, label: '⇅ СХОДИ' }],
          props: [
            { kind: 'turbine', x: 15, y: 26, r: 2.1 },
            { kind: 'cryo_pod', x: 26, y: 31, w: 2.8, h: 1.6 },
          ],
          labels: [{ x: 26, y: 28, text: 'ГРАВІ-КОТУШКА' }],
        },
      ],
    };
  }

  // === 4. ЗАТОПЛЕНІ ШПИЛІ ГЕО-КОТЕЛЬНІ (4 ШЕСТИГРАННИКИ + МІСТКИ НАД ПРІРВОЮ!) ===
  if (type === 'ruin_hex_spire') {
    const centers = [
      { cx: 26, cy: 26, r: 9.2, lbl: 'ГОЛОВНИЙ ШПИЛЬ' },
      { cx: 12, cy: 33, r: 5.8, lbl: 'ЗАХ. ВЕЖА' },
      { cx: 40, cy: 32, r: 5.6, lbl: 'СХ. ВЕЖА' },
      { cx: 28.5, cy: 10.5, r: 5.4, lbl: 'ПН. ВЕЖА' },
    ];
    return {
      title,
      archetype: '4 Гекса-Шпилі над ущелиною (3 яруси)',
      biome: 'water_chasm',
      widthM: 52,
      heightM: 52,
      cellSizeM: 2,
      defaultGrid: 'hex',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 24, y: 46 }, { x: 26, y: 46.5 }, { x: 28, y: 46 }],
      floors: [
        {
          id: 'f2',
          levelLabel: 'Ярус 2',
          elevationM: '+20 м',
          name: 'Верхівки та Ребра Охолодження',
          biome: 'void',
          ghostBelow: true,
          rooms: [{ id: 'f2_spires', name: 'Містки Шпилів', x: 4, y: 4, w: 44, h: 44, unlocked: true }],
          shapes: [
            { kind: 'path', pts: [[26, 26], [12, 33]], width: 3.0, color: '#64748b' },
            { kind: 'path', pts: [[26, 26], [40, 32]], width: 3.0, color: '#64748b' },
            { kind: 'path', pts: [[26, 26], [28.5, 10.5]], width: 3.0, color: '#64748b' },
            ...centers.map((c) => ({ kind: 'poly', pts: ttHexPts(c.cx, c.cy, c.r * 0.85), fillDay: '#3e474d', fillNight: '#1a2228', stroke: '#d4a853', lw: 0.55, shadow: true, tileGrid: true })),
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 26, y: 31.2, r: 1.7, label: '⇅ СХОДИ' }],
          props: [
            { kind: 'turbine', x: 26, y: 26, r: 2.8 },
            { kind: 'console', x: 12, y: 33, w: 2.2, h: 1.2 },
            { kind: 'console', x: 40, y: 32, w: 2.2, h: 1.2 },
          ],
          labels: [{ x: 26, y: 19.6, text: 'КОРОНА ШПИЛЯ' }, { x: 12, y: 41.5, text: 'БЕЗОДНЯ (−20 м)', muted: true }],
        },
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '0 м',
          name: '4 Вежі над Гео-Прірвою',
          biome: 'water_chasm',
          ghostBelow: false,
          rooms: [
            { id: 'rm_bridge_in', name: 'Південний Міст', x: 20, y: 36, w: 12, h: 14, unlocked: true },
            { id: 'rm_hub_hex', name: 'Головна Котельня', poly: ttHexPts(26, 26, 9.2), unlocked: true },
            { id: 'rm_sat_west', name: 'Західний Шпиль', poly: ttHexPts(12, 33, 5.8), unlocked: false },
            { id: 'rm_sat_east', name: 'Східний Шпиль (Шлюз II)', poly: ttHexPts(40, 32, 5.6), unlocked: false },
          ],
          shapes: [
            // Південний міст підходу
            { kind: 'rect', x: 23.2, y: 34, w: 5.6, h: 17, fillDay: '#465056', fillNight: '#212930', stroke: '#9aa4a8', lw: 0.35, railing: true, shadow: true },
            // 3 підвісні титанові містки між 4 баштами (1:1 з картою!)
            { kind: 'path', pts: [[26, 26], [12, 33]], width: 3.6, color: '#64748b' },
            { kind: 'path', pts: [[26, 26], [40, 32]], width: 3.6, color: '#64748b' },
            { kind: 'path', pts: [[26, 26], [28.5, 10.5]], width: 3.6, color: '#64748b' },
            ...centers.map((c) => ({ kind: 'poly', pts: ttHexPts(c.cx, c.cy, c.r), fillDay: '#3d464c', fillNight: '#1c242b', stroke: '#d4a853', lw: 0.72, shadow: true, tileGrid: true })),
            { kind: 'poly', pts: ttHexPts(26, 26, 4.4), fillDay: '#1c4452', fillNight: '#0c3040', stroke: '#67e8f9', lw: 0.45 },
          ],
          walls: [],
          doors: [{ x: 26, y: 34.8, w: 3.4, horiz: true, label: 'ШЛЮЗ' }],
          lifts: [{ x: 26, y: 31.2, r: 1.7, label: '⇅ СХОДИ' }],
          props: [
            { kind: 'turbine', x: 26, y: 26, r: 2.2 },
            { kind: 'turbine', x: 12, y: 33, r: 1.8 },
            { kind: 'turbine', x: 40, y: 32, r: 1.8 },
            { kind: 'console', x: 28.5, y: 10.5, w: 2.4, h: 1.3 },
          ],
          labels: centers.map((c) => ({ x: c.cx, y: c.cy + c.r + 2.2, text: c.lbl })),
        },
        {
          id: 'f0',
          levelLabel: 'Ярус −1',
          elevationM: '−14 м',
          name: 'Затоплені Тунелі Сектора II',
          biome: 'underground',
          ghostBelow: false,
          rooms: [{ id: 'f0_sub', name: 'Нижній Колектор', x: 8, y: 8, w: 36, h: 36, unlocked: true }],
          shapes: [
            { kind: 'water', cx: 26, cy: 26, r: 22, foam: false },
            { kind: 'poly', pts: ttHexPts(26, 26, 10.5), fillDay: '#2c363c', fillNight: '#121c24', stroke: '#d4a853', lw: 0.6, tileGrid: true },
            { kind: 'rect', x: 35, y: 23.8, w: 15, h: 4.4, fillDay: '#353e42', fillNight: '#182127', stroke: '#d4a853', lw: 0.35, railing: true },
          ],
          walls: [],
          doors: [{ x: 49.2, y: 26, w: 3.4, horiz: false, label: 'ДО СЕК. II' }],
          lifts: [{ x: 26, y: 31.2, r: 1.7, label: '⇅ СХОДИ' }],
          props: [{ kind: 'cryo_pod', x: 22, y: 24, w: 1.6, h: 2.6 }, { kind: 'crate', x: 30, y: 24, w: 2.0, h: 1.4 }],
          labels: [{ x: 26, y: 26, text: 'ШЛЮЗ ТЕПЛООБМІНУ' }],
        },
      ],
    };
  }

  // === 5. ВАГОН МЕТРО (СТАРТОВИЙ ХАБ: ЕСТАКАДА З ОБРИВОМ + МЕБЛЬОВАНИЙ ВАГОН + ТАБІР ВНИЗУ) ===
  if (type === 'metro_wagon_hub' || type === 'metro_estacada') {
    return {
      title,
      archetype: 'Естакада та Вагон Метро (2 яруси)',
      biome: 'forest',
      widthM: 46,
      heightM: 30,
      cellSizeM: 1.5,
      defaultGrid: 'square',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 18, y: 15 }, { x: 21, y: 15 }, { x: 24, y: 15 }],
      floors: [
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '+9 м',
          name: 'Естакада і Вагон Метро',
          biome: 'forest',
          ghostBelow: true,
          rooms: [
            { id: 'rm_wagon', name: 'Салон Вагона Метро', x: 9, y: 11.5, w: 25, h: 7, unlocked: true },
            { id: 'rm_rail_end', name: 'Обірваний Край Моста', x: 34, y: 9, w: 10, h: 12, unlocked: false },
          ],
          shapes: [
            // Обірвана естакада (1:1 з картою)
            { kind: 'poly', pts: [[1, 9.5], [39.5, 9.5], [42.8, 12.8], [38.2, 16.5], [41.5, 20.5], [1, 20.5]], fillDay: '#3e464a', fillNight: '#1c2328', stroke: '#94a3b8', lw: 0.45, shadow: true },
            { kind: 'path', pts: [[1, 12.8], [39.5, 12.8]], width: 0.35, color: '#cbd5e1' },
            { kind: 'path', pts: [[1, 17.2], [38.5, 17.2]], width: 0.35, color: '#cbd5e1' },
            // Кузов вагона метро
            { kind: 'rect', x: 9.5, y: 11.8, w: 24, h: 6.4, fillDay: '#cfd6d8', fillNight: '#273842', stroke: '#34d399', lw: 0.55, shadow: true },
            { kind: 'rect', x: 10.6, y: 12.5, w: 21.8, h: 5.0, fillDay: '#26323a', fillNight: '#121d26', stroke: '#94a3b8', lw: 0.2 },
            { kind: 'rect', x: 31.2, y: 12.6, w: 2.0, h: 4.8, fillDay: '#3b4a52', fillNight: '#1c2a32', stroke: '#fbbf24', lw: 0.25 },
          ],
          walls: [],
          doors: [
            { x: 16.5, y: 11.8, w: 2.2, horiz: true, label: 'ДВЕРІ' },
            { x: 26.5, y: 18.2, w: 2.2, horiz: true, label: 'ДВЕРІ' },
          ],
          lifts: [{ x: 16.5, y: 20.8, r: 1.4, label: '⇅ ТРОС' }],
          props: [
            { kind: 'bench', x: 15, y: 13.3, w: 4.5, h: 0.9 },
            { kind: 'bench', x: 23.5, y: 13.3, w: 4.5, h: 0.9 },
            { kind: 'bench', x: 15, y: 16.7, w: 4.5, h: 0.9 },
            { kind: 'crate', x: 24.5, y: 16.2, w: 1.4, h: 1.1 },
            { kind: 'console', x: 32.1, y: 15, w: 1.1, h: 2.8 },
            { kind: 'rubble', x: 40.5, y: 15, r: 1.8 },
          ],
          labels: [{ x: 20.5, y: 15, text: 'ВАГОН МЕТРО' }, { x: 31.8, y: 10.6, text: 'КАБІНА' }, { x: 22, y: 4.8, text: 'ЛІСОВА ГАЛЯВИНА ВНИЗУ (−9 м)', muted: true }],
        },
        {
          id: 'f0',
          levelLabel: 'Ярус 0',
          elevationM: '0 м',
          name: 'Табір під Опорами',
          biome: 'forest',
          ghostBelow: false,
          rooms: [{ id: 'rm_ground', name: 'Галявина під Естакадою', x: 1, y: 1, w: 44, h: 28, unlocked: true }],
          shapes: [
            { kind: 'rect', x: 1, y: 11.8, w: 40, h: 6.4, fillDay: 'rgba(8,14,18,0.4)', fillNight: 'rgba(0,0,0,0.55)', stroke: 'rgba(148,163,184,0.2)', lw: 0.18 },
            { kind: 'path', pts: [[0, 24], [14, 22], [24, 24], [46, 20]], width: 2.4, color: 'rgba(218, 206, 178, 0.36)' },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 16.5, y: 20.8, r: 1.4, label: '⇅ ТРОС' }],
          props: [
            { kind: 'pillar', x: 9, y: 15, r: 1.4 }, { kind: 'pillar', x: 22, y: 15, r: 1.4 }, { kind: 'pillar', x: 35, y: 15, r: 1.4 },
            { kind: 'campfire', x: 22, y: 23.2, r: 1.2 },
            { kind: 'crate', x: 19.2, y: 23.8, w: 1.5, h: 1.1 },
            { kind: 'rubble', x: 40.5, y: 15, r: 2.3 },
            { kind: 'tree', x: 6, y: 5.5, r: 2.5 }, { kind: 'tree', x: 37, y: 5, r: 2.3 },
            { kind: 'tree', x: 7, y: 25, r: 2.6 }, { kind: 'tree', x: 39, y: 24.5, r: 2.5 },
          ],
          labels: [{ x: 22, y: 26.8, text: 'ТАБІР ДОСЛІДНИКІВ' }, { x: 22, y: 15, text: 'ТІНЬ ЕСТАКАДИ', muted: true }],
        },
      ],
    };
  }

  // === 6. РЕБРА МЕГАМАШИНИ ПРЕДТЕЧ (5 ПАР ДУГ-РЕБЕР У ТРАНШЕЇ) ===
  if (type === 'ruin_megamachine_ribs') {
    const ribShapes = [10, 16, 22, 28, 34].map((rx, idx) => ({
      kind: 'rect', x: rx - 1.2, y: 7 + Math.abs(idx - 2) * 1.4, w: 2.4, h: 20 - Math.abs(idx - 2) * 2.8, fillDay: '#5c6468', fillNight: '#283036', stroke: '#cbd5e1', lw: 0.35, shadow: true,
    }));
    return {
      title,
      archetype: 'Скелет Мегамашини (2 яруси)',
      biome: 'forest',
      widthM: 46,
      heightM: 34,
      cellSizeM: 1.5,
      defaultGrid: 'hex',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 5, y: 17 }, { x: 7, y: 16 }, { x: 7, y: 18 }],
      floors: [
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '0 м',
          name: 'Траншея 5 Титанових Ребер',
          biome: 'forest',
          ghostBelow: false,
          rooms: [{ id: 'rm_trench', name: 'Грудний Розлом', x: 4, y: 5, w: 38, h: 24, unlocked: true }],
          shapes: [
            { kind: 'poly', pts: [[4, 17], [12, 9], [36, 9], [42, 17], [36, 25], [12, 25]], fillDay: '#26302d', fillNight: '#0d1517', stroke: '#6c7478', lw: 0.45 },
            { kind: 'rect', x: 6, y: 15.6, w: 34, h: 2.8, fillDay: '#424a4e', fillNight: '#1c2328', stroke: '#d4a853', lw: 0.35 },
            ...ribShapes,
          ],
          walls: [],
          doors: [{ x: 38, y: 17, w: 3.0, horiz: false, label: 'ЧЕРЕП-ЛЮК' }],
          lifts: [{ x: 34.5, y: 17, r: 1.6, label: '⇅ ЛЮК' }],
          props: [
            { kind: 'console', x: 22, y: 17, w: 2.4, h: 1.4 },
            { kind: 'rubble', x: 13, y: 12, r: 1.8 }, { kind: 'rubble', x: 26, y: 22, r: 1.8 },
            { kind: 'tree', x: 6, y: 6, r: 2.4 }, { kind: 'tree', x: 40, y: 28, r: 2.6 },
          ],
          labels: [{ x: 22, y: 28.8, text: 'ХРЕБЕТ МЕГАМАШИНИ' }, { x: 39, y: 12.2, text: 'ЛЮК СХОВИЩА' }],
        },
        {
          id: 'f0',
          levelLabel: 'Ярус −1',
          elevationM: '−9 м',
          name: 'Ядро Мегамашини',
          biome: 'underground',
          ghostBelow: false,
          rooms: [{ id: 'rm_core', name: 'Камера Торса', x: 10, y: 8, w: 26, h: 18, unlocked: true }],
          shapes: [
            { kind: 'poly', pts: ttHexPts(23, 17, 10.5, 0), fillDay: '#2d353a', fillNight: '#12181e', stroke: '#d4a853', lw: 0.6, tileGrid: true },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 30, y: 17, r: 1.6, label: '⇅ ЛЮК' }],
          props: [{ kind: 'turbine', x: 20, y: 17, r: 2.6 }, { kind: 'crate', x: 25, y: 13, w: 2.0, h: 1.4 }],
          labels: [{ x: 20, y: 22.8, text: 'СХЕМА ЖИВЛЕННЯ' }],
        },
      ],
    };
  }

  // === 7. КРІО-СКЛЕП ПІД КОРІННЯМ (СКЕЛЬНИЙ ПОРТАЛ + ЗАМОРОЖЕНІ КРІО-ЗАЛИ) ===
  if (type === 'ruin_cryo_vault') {
    return {
      title,
      archetype: 'Кріо-Склеп у скелі (2 яруси)',
      biome: 'cliff',
      widthM: 40,
      heightM: 38,
      cellSizeM: 1.5,
      defaultGrid: 'hex',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 18, y: 32 }, { x: 20, y: 33 }, { x: 22, y: 32 }],
      floors: [
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '0 м',
          name: 'Корінний Портал Склепу',
          biome: 'cliff',
          ghostBelow: false,
          rooms: [{ id: 'rm_fore', name: 'Морозний Вхід', x: 4, y: 4, w: 32, h: 30, unlocked: true }],
          shapes: [
            { kind: 'poly', pts: [[0, 0], [40, 0], [40, 14], [30, 16], [20, 12], [10, 16], [0, 13]], fillDay: '#4c5250', fillNight: '#1c2428', stroke: '#333b3e', lw: 0.6, shadow: true },
            { kind: 'circle', cx: 20, cy: 23, r: 8.5, fillDay: 'rgba(148, 210, 238, 0.34)', fillNight: 'rgba(56, 189, 248, 0.2)', stroke: '#7dd3fc', lw: 0.3 },
            { kind: 'poly', pts: ttHexPts(20, 15.5, 5.2), fillDay: '#324450', fillNight: '#12222c', stroke: '#7dd3fc', lw: 0.65, shadow: true },
          ],
          walls: [],
          doors: [{ x: 20, y: 20.2, w: 3.4, horiz: true, label: 'ГЕРМОШЛЮЗ' }],
          lifts: [{ x: 20, y: 15.5, r: 1.7, label: '⇅ ЛІФТ' }],
          props: [
            { kind: 'root_mass', x: 14.5, y: 15.5, r: 2.8 },
            { kind: 'root_mass', x: 25.5, y: 14.8, r: 2.6 },
            { kind: 'rubble', x: 12, y: 26, r: 1.8 },
            { kind: 'tree', x: 5, y: 29, r: 2.6 }, { kind: 'tree', x: 35, y: 28, r: 2.7 },
          ],
          labels: [{ x: 20, y: 7.5, text: 'СКЕЛЬНИЙ УСТУП' }, { x: 20, y: 25.8, text: 'ІНЕЙ ТА ПАМОРОЗЬ' }],
        },
        {
          id: 'f0',
          levelLabel: 'Ярус −1',
          elevationM: '−10 м',
          name: 'Гексагональна Кріо-Зала',
          biome: 'underground',
          ghostBelow: false,
          rooms: [{ id: 'rm_cryo', name: 'Стазис-Комплекс', circle: { cx: 20, cy: 19, r: 15 }, unlocked: true }],
          shapes: [
            { kind: 'poly', pts: ttHexPts(20, 19, 13.5), fillDay: '#223844', fillNight: '#0d1c26', stroke: '#7dd3fc', lw: 0.65, tileGrid: true },
            { kind: 'poly', pts: ttHexPts(20, 19, 5.5), fillDay: '#18303d', fillNight: '#0a1620', stroke: '#d4a853', lw: 0.45 },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 20, y: 15.5, r: 1.6, label: '⇅ ЛІФТ' }],
          props: [
            { kind: 'cryo_pod', x: 12, y: 16, w: 1.6, h: 2.6 }, { kind: 'cryo_pod', x: 12, y: 22, w: 1.6, h: 2.6 },
            { kind: 'cryo_pod', x: 28, y: 16, w: 1.6, h: 2.6 }, { kind: 'cryo_pod', x: 28, y: 22, w: 1.6, h: 2.6 },
            { kind: 'console', x: 20, y: 20.5, w: 2.8, h: 1.4 },
          ],
          labels: [{ x: 20, y: 28.5, text: 'КАПСУЛИ СТАЗИСУ' }],
        },
      ],
    };
  }

  // === 8. ЗАРОСЛИЙ РЕТРАНСЛЯТОР ШЛЮЗУ (ТРИКУТНИЙ ПІЛОН + ПОВАЛЕНА ТАРІЛКА) ===
  if (type === 'ruin_relay_pylon') {
    return {
      title,
      archetype: 'Триангулярний Ретранслятор (2 яруси)',
      biome: 'cliff',
      widthM: 42,
      heightM: 42,
      cellSizeM: 1.5,
      defaultGrid: 'square',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 19, y: 34 }, { x: 21, y: 35 }, { x: 23, y: 34 }],
      floors: [
        {
          id: 'f2',
          levelLabel: 'Ярус 2',
          elevationM: '+22 м',
          name: 'Ферма Антени й Маячок',
          biome: 'void',
          ghostBelow: true,
          rooms: [{ id: 'rm_top', name: 'Передавач', x: 12, y: 12, w: 18, h: 18, unlocked: true }],
          shapes: [
            { kind: 'poly', pts: ttHexPts(21, 21, 6.2), fillDay: '#3e464a', fillNight: '#1c242a', stroke: '#d4a853', lw: 0.6, shadow: true },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 21, y: 24.4, r: 1.5, label: '⇅ ДРАБ.' }],
          props: [{ kind: 'beacon_core', x: 21, y: 20, r: 1.8 }, { kind: 'console', x: 21, y: 16.8, w: 2.2, h: 1.2 }],
          labels: [{ x: 21, y: 12.6, text: 'СИГНАЛ ДО ГЕЛІОС-04' }],
        },
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '0 м',
          name: 'Опори та Повалена Тарілка',
          biome: 'cliff',
          ghostBelow: false,
          rooms: [{ id: 'rm_base', name: 'База Ретранслятора', x: 2, y: 2, w: 38, h: 38, unlocked: true }],
          shapes: [
            { kind: 'path', pts: [[21, 21], [21, 8]], width: 1.2, color: '#94a3b8' },
            { kind: 'path', pts: [[21, 21], [10, 29]], width: 1.2, color: '#94a3b8' },
            { kind: 'path', pts: [[21, 21], [32, 29]], width: 1.2, color: '#94a3b8' },
            { kind: 'rect', x: 18.5, y: 5.5, w: 5, h: 5, fillDay: '#3b444a', fillNight: '#1a2228', stroke: '#d4a853', lw: 0.4, shadow: true },
            { kind: 'rect', x: 7.5, y: 26.5, w: 5, h: 5, fillDay: '#3b444a', fillNight: '#1a2228', stroke: '#d4a853', lw: 0.4, shadow: true },
            { kind: 'rect', x: 29.5, y: 26.5, w: 5, h: 5, fillDay: '#3b444a', fillNight: '#1a2228', stroke: '#d4a853', lw: 0.4, shadow: true },
            // Повалена параболічна тарілка
            { kind: 'circle', cx: 31, cy: 14, r: 5.8, fillDay: '#9aa4a8', fillNight: '#2c3840', stroke: '#64748b', lw: 0.55, shadow: true },
            { kind: 'poly', pts: ttHexPts(21, 21, 5.4), fillDay: '#424c52', fillNight: '#1d262d', stroke: '#d4a853', lw: 0.65, shadow: true, tileGrid: true },
          ],
          walls: [],
          doors: [{ x: 21, y: 25.8, w: 2.8, horiz: true, label: 'ПУЛЬТ' }],
          lifts: [{ x: 21, y: 22.8, r: 1.5, label: '⇅ ДРАБ.' }],
          props: [
            { kind: 'console', x: 21, y: 19.2, w: 2.6, h: 1.3 },
            { kind: 'rubble', x: 26, y: 18, r: 1.8 },
            { kind: 'tree', x: 6, y: 10, r: 2.5 }, { kind: 'tree', x: 36, y: 36, r: 2.6 },
          ],
          labels: [{ x: 31, y: 14, text: 'ТАРІЛКА' }, { x: 21, y: 3.4, text: 'ЯКІР ПН' }],
        },
      ],
    };
  }

  // === 9. ГЕКСАГОНАЛЬНИЙ КОЛОДЯЗЬ ПАМʼЯТІ (3 КОНЦЕНТРИЧНІ ШАХТИ) ===
  if (type === 'ruin_memory_well') {
    return {
      title,
      archetype: 'Колодязь Памʼяті (3 яруси вглиб)',
      biome: 'forest',
      widthM: 38,
      heightM: 38,
      cellSizeM: 1.5,
      defaultGrid: 'hex',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 17, y: 32 }, { x: 19, y: 33 }, { x: 21, y: 32 }],
      floors: [
        {
          id: 'f1',
          levelLabel: 'Ярус 0',
          elevationM: '0 м',
          name: 'Зовнішній Край Провалу',
          biome: 'forest',
          ghostBelow: false,
          rooms: [{ id: 'rm_rim', name: 'Рунова Тераса', x: 2, y: 2, w: 34, h: 34, unlocked: true }],
          shapes: [
            { kind: 'poly', pts: ttHexPts(19, 19, 13.5), fillDay: '#465256', fillNight: '#1c2830', stroke: '#7dd3fc', lw: 0.65, shadow: true, tileGrid: true },
            { kind: 'poly', pts: ttHexPts(19, 19, 9.2), fillDay: '#1c2830', fillNight: '#0c141c', stroke: '#d4a853', lw: 0.5 },
            { kind: 'poly', pts: ttHexPts(19, 19, 5.2), fillDay: '#070e14', fillNight: '#03060a', stroke: '#67e8f9', lw: 0.35 },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 19, y: 11.4, r: 1.6, label: '⇅ СХОДИ' }],
          props: [
            { kind: 'pillar', x: 8, y: 12, r: 1.2 }, { kind: 'pillar', x: 30, y: 12, r: 1.2 },
            { kind: 'tree', x: 5, y: 31, r: 2.6 }, { kind: 'tree', x: 33, y: 30, r: 2.5 },
          ],
          labels: [{ x: 19, y: 19, text: 'ШАХТА (−24 м)', muted: true }, { x: 19, y: 31.2, text: 'ГВИНТОВИЙ СПУСК' }],
        },
        {
          id: 'f0',
          levelLabel: 'Ярус −1',
          elevationM: '−12 м',
          name: 'Галерея Відлуння',
          biome: 'underground',
          ghostBelow: true,
          rooms: [{ id: 'rm_mid', name: 'Проміжний Карниз', circle: { cx: 19, cy: 19, r: 12 }, unlocked: true }],
          shapes: [
            { kind: 'poly', pts: ttHexPts(19, 19, 11.5), fillDay: '#2c3a42', fillNight: '#121d26', stroke: '#7dd3fc', lw: 0.55, tileGrid: true },
            { kind: 'poly', pts: ttHexPts(19, 19, 6.2), fillDay: '#081018', fillNight: '#03060a', stroke: '#d4a853', lw: 0.4 },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 19, y: 10.6, r: 1.6, label: '⇅ СХОДИ' }],
          props: [{ kind: 'console', x: 11.4, y: 19, w: 1.8, h: 2.2 }, { kind: 'console', x: 26.6, y: 19, w: 1.8, h: 2.2 }],
          labels: [{ x: 19, y: 19, text: 'ПРОСТІР (−12 м)', muted: true }],
        },
        {
          id: 'fb',
          levelLabel: 'Ярус −2',
          elevationM: '−24 м',
          name: 'Термінал Голосів',
          biome: 'underground',
          ghostBelow: false,
          rooms: [{ id: 'rm_bot', name: 'Затоплене Дно', circle: { cx: 19, cy: 19, r: 10 }, unlocked: true }],
          shapes: [
            { kind: 'water', cx: 19, cy: 19, r: 10.2, foam: true },
            { kind: 'poly', pts: ttHexPts(19, 19, 5.2), fillDay: '#2c3a42', fillNight: '#111e28', stroke: '#67e8f9', lw: 0.55, tileGrid: true },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 19, y: 15.2, r: 1.5, label: '⇅ СХОДИ' }],
          props: [{ kind: 'stela_obelisk', x: 19, y: 19, r: 2.0 }],
          labels: [{ x: 19, y: 23.2, text: 'ЗАПИС ГОЛОСУ' }],
        },
      ],
    };
  }

  // === 10. СТЕЛА ПЕРШОМОВИ «АЛЬФА-1» ===
  if (type === 'stela_plaza') {
    return {
      title,
      archetype: 'Амфітеатр Стели Першомови',
      biome: 'forest',
      widthM: 36,
      heightM: 36,
      cellSizeM: 1.5,
      defaultGrid: 'square',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 16, y: 30 }, { x: 18, y: 31 }, { x: 20, y: 30 }],
      floors: [
        {
          id: 'f1',
          levelLabel: 'Ярус 0',
          elevationM: '0 м',
          name: 'Амфітеатр Перекладу',
          biome: 'forest',
          ghostBelow: false,
          rooms: [{ id: 'rm_all', name: 'Камʼяна Площа', x: 2, y: 2, w: 32, h: 32, unlocked: true }],
          shapes: [
            { kind: 'path', pts: [[18, 36], [18, 28]], width: 4.5, color: 'rgba(218, 206, 178, 0.42)' },
            { kind: 'circle', cx: 18, cy: 18, r: 12.2, fillDay: '#4c5452', fillNight: '#1a262c', stroke: '#d4a853', lw: 0.65, shadow: true },
            { kind: 'circle', cx: 18, cy: 18, r: 8.4, fillDay: '#3d4648', fillNight: '#131d24', stroke: '#67e8f9', lw: 0.35 },
            { kind: 'spokes', cx: 18, cy: 18, r: 12.2, count: 8, color: 'rgba(235,230,218,0.16)' },
          ],
          walls: [],
          doors: [],
          lifts: [],
          props: [
            { kind: 'stela_obelisk', x: 18, y: 18, r: 2.6 },
            { kind: 'pillar', x: 10.5, y: 10.5, r: 1.2 }, { kind: 'pillar', x: 25.5, y: 10.5, r: 1.2 },
            { kind: 'pillar', x: 10.5, y: 25.5, r: 1.2 }, { kind: 'pillar', x: 25.5, y: 25.5, r: 1.2 },
            { kind: 'tree', x: 4.5, y: 6, r: 2.6 }, { kind: 'tree', x: 31.5, y: 6, r: 2.5 },
            { kind: 'tree', x: 5, y: 30, r: 2.4 }, { kind: 'tree', x: 31, y: 31, r: 2.6 },
          ],
          labels: [{ x: 18, y: 22.8, text: 'СТЕЛА «АЛЬФА-1»' }],
        },
      ],
    };
  }

  // === 11. ДЖЕРЕЛО СМАРАГДОВОЇ АУРИ ===
  if (type === 'crystal_spring') {
    return {
      title,
      archetype: 'Травертинові Ставки та Аура-Кристали',
      biome: 'forest',
      widthM: 38,
      heightM: 34,
      cellSizeM: 1.5,
      defaultGrid: 'hex',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 16, y: 28 }, { x: 18, y: 29 }, { x: 20, y: 28 }],
      floors: [
        {
          id: 'f1',
          levelLabel: 'Ярус 0',
          elevationM: '0 м',
          name: 'Грот Живих Кристалів',
          biome: 'forest',
          ghostBelow: false,
          rooms: [{ id: 'rm_spring', name: 'Смарагдова Лагуна', x: 2, y: 2, w: 34, h: 30, unlocked: true }],
          shapes: [
            { kind: 'water', cx: 15, cy: 14, r: 9.2, foam: true },
            { kind: 'water', cx: 25, cy: 19, r: 7.4, foam: true },
            { kind: 'water', cx: 15, cy: 23, r: 5.4, foam: true },
            { kind: 'circle', cx: 19, cy: 17, r: 2.6, fillDay: '#52625e', fillNight: '#20302e', stroke: '#99f6e4', lw: 0.3, shadow: true },
          ],
          walls: [],
          doors: [],
          lifts: [],
          props: [
            { kind: 'crystal_cluster', x: 14, y: 12, r: 2.1 },
            { kind: 'crystal_cluster', x: 26, y: 18.5, r: 2.2 },
            { kind: 'crystal_cluster', x: 15, y: 23.5, r: 1.7 },
            { kind: 'tree', x: 5.5, y: 7, r: 2.8 }, { kind: 'tree', x: 32, y: 7, r: 2.6 },
            { kind: 'tree', x: 5.5, y: 28, r: 2.7 }, { kind: 'tree', x: 32.5, y: 28, r: 2.6 },
          ],
          labels: [{ x: 15, y: 7.8, text: 'ВЕРХНЯ ЧАША' }, { x: 25, y: 24.5, text: 'АУРА-КРИСТАЛИ' }],
        },
      ],
    };
  }

  // === 12. ДЕПО ДРОНІВ-САДІВНИКІВ (АНГАР «E-44») ===
  if (type === 'drone_depot') {
    return {
      title,
      archetype: 'Ангар «E-44» та Депо (2 яруси)',
      biome: 'forest',
      widthM: 44,
      heightM: 38,
      cellSizeM: 1.5,
      defaultGrid: 'square',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 20, y: 33 }, { x: 22, y: 33.5 }, { x: 24, y: 33 }],
      floors: [
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '0 м',
          name: 'Перон «E-44» і Ангар',
          biome: 'forest',
          ghostBelow: false,
          rooms: [
            { id: 'rm_apron', name: 'Зарядний Перон', x: 6, y: 20, w: 32, h: 15, unlocked: true },
            { id: 'rm_hangar', name: 'Ангар «E-44»', x: 8, y: 5, w: 28, h: 15, unlocked: true },
            { id: 'rm_office', name: 'Кімната Контролю', x: 28, y: 5, w: 8, h: 7, unlocked: false },
          ],
          shapes: [
            { kind: 'rect', x: 6, y: 20, w: 32, h: 14, fillDay: '#525c5e', fillNight: '#1d252a', stroke: '#94a3b8', lw: 0.4, tileGrid: true, shadow: true },
            { kind: 'rect', x: 8, y: 5, w: 28, h: 15, fillDay: '#354046', fillNight: '#141d24', stroke: '#d4a853', lw: 0.6, tileGrid: true, shadow: true },
            { kind: 'rect', x: 28, y: 5, w: 8, h: 7, fillDay: '#2a363e', fillNight: '#111a20', stroke: '#67e8f9', lw: 0.4 },
          ],
          walls: [{ x1: 28, y1: 5, x2: 28, y2: 12 }, { x1: 28, y1: 12, x2: 36, y2: 12 }],
          doors: [{ x: 22, y: 20, w: 6.5, horiz: true, label: 'ВОРОТА E-44' }],
          lifts: [{ x: 11.5, y: 8.5, r: 1.5, label: '⇅ ПІДВАЛ' }],
          props: [
            { kind: 'automaton', x: 13.5, y: 26, r: 1.9 },
            { kind: 'automaton', x: 22, y: 26, r: 1.9 },
            { kind: 'automaton', x: 30.5, y: 26, r: 1.9 },
            { kind: 'console', x: 32, y: 8.5, w: 2.6, h: 1.3 },
            { kind: 'crate', x: 13, y: 15, w: 2.0, h: 1.4 },
            { kind: 'crate', x: 16, y: 15, w: 2.0, h: 1.4 },
            { kind: 'tree', x: 3, y: 9, r: 2.4 }, { kind: 'tree', x: 41, y: 31, r: 2.5 },
          ],
          labels: [{ x: 20, y: 11, text: 'АНГАР «E-44»' }, { x: 22, y: 31, text: 'ЗАРЯДНИЙ МАЙДАНЧИК' }],
        },
        {
          id: 'f0',
          levelLabel: 'Ярус −1',
          elevationM: '−5 м',
          name: 'Акумуляторний Підвал',
          biome: 'underground',
          ghostBelow: false,
          rooms: [{ id: 'rm_bat', name: 'Секція Живлення', x: 9, y: 9, w: 26, h: 20, unlocked: true }],
          shapes: [{ kind: 'rect', x: 9, y: 9, w: 26, h: 20, fillDay: '#222e34', fillNight: '#0d151c', stroke: '#eab308', lw: 0.55, tileGrid: true }],
          walls: [],
          doors: [],
          lifts: [{ x: 12.5, y: 12.5, r: 1.5, label: '⇅ ПІДВАЛ' }],
          props: [{ kind: 'turbine', x: 22, y: 19, r: 2.6 }, { kind: 'console', x: 29, y: 19, w: 2.4, h: 1.4 }],
          labels: [{ x: 22, y: 25.5, text: 'ШИНА ЗАРЯДУ ДРОНІВ' }],
        },
      ],
    };
  }

  // === 13. ОГЛЯДОВИЙ МІСТ АКВЕДУКА (2 ЯРУСИ НАД УЩЕЛИНОЮ РІЧКИ) ===
  if (type === 'aqueduct_bridge') {
    return {
      title,
      archetype: 'Дворівневий Міст Акведука (2 яруси)',
      biome: 'water_chasm',
      widthM: 52,
      heightM: 32,
      cellSizeM: 1.5,
      defaultGrid: 'square',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 4, y: 16 }, { x: 6, y: 14.5 }, { x: 6, y: 17.5 }],
      floors: [
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '+16 м',
          name: 'Монорейка й Оглядовий Бастіон',
          biome: 'water_chasm',
          ghostBelow: true,
          rooms: [{ id: 'rm_deck', name: 'Верхній Настил Моста', x: 1, y: 10, w: 50, h: 12, unlocked: true }],
          shapes: [
            { kind: 'rect', x: 0, y: 11.2, w: 52, h: 9.6, fillDay: '#5c6668', fillNight: '#212b32', stroke: '#cbd5e1', lw: 0.45, railing: true, shadow: true },
            { kind: 'poly', pts: ttHexPts(26, 16, 6.2), fillDay: '#465256', fillNight: '#1c2a32', stroke: '#d4a853', lw: 0.65, shadow: true, tileGrid: true },
            { kind: 'path', pts: [[0, 14.2], [52, 14.2]], width: 0.35, color: '#e2e8f0' },
            { kind: 'path', pts: [[0, 17.8], [52, 17.8]], width: 0.35, color: '#e2e8f0' },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 26, y: 16, r: 1.7, label: '⇅ СХОДИ' }],
          props: [{ kind: 'pillar', x: 12, y: 12.2, r: 0.9 }, { kind: 'pillar', x: 40, y: 19.8, r: 0.9 }, { kind: 'crate', x: 22.8, y: 13.8, w: 1.4, h: 1.1 }],
          labels: [{ x: 26, y: 8.2, text: 'БАСТІОН АКВЕДУКА' }, { x: 10, y: 26, text: 'СМАРАГДОВИЙ ПОТІК (−16 м)', muted: true }],
        },
        {
          id: 'f0',
          levelLabel: 'Ярус 0',
          elevationM: '0 м',
          name: 'Жолоб Води й Опори',
          biome: 'water_chasm',
          ghostBelow: false,
          rooms: [{ id: 'rm_river', name: 'Річкова Ущелина', x: 1, y: 1, w: 50, h: 30, unlocked: true }],
          shapes: [
            { kind: 'rect', x: 0, y: 13.2, w: 52, h: 5.6, fillDay: '#328ea8', fillNight: '#12546e', stroke: '#99f6e4', lw: 0.35 },
            { kind: 'poly', pts: ttHexPts(26, 16, 4.6), fillDay: '#465256', fillNight: '#1c2a32', stroke: '#d4a853', lw: 0.5 },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 26, y: 16, r: 1.7, label: '⇅ СХОДИ' }],
          props: [{ kind: 'pillar', x: 11, y: 16, r: 1.5 }, { kind: 'pillar', x: 41, y: 16, r: 1.5 }],
          labels: [{ x: 16, y: 16, text: 'ЖОЛОБ АКВЕДУКА' }],
        },
      ],
    };
  }

  // === 14. ПІВНІЧНИЙ ДРЕНАЖНИЙ ПІРС (МОРЕ, ХВИЛЕРІЗИ Й ДВІ ТУРБІНИ) ===
  if (type === 'drainage_pier') {
    return {
      title,
      archetype: 'Північний Пірс і Турбіни (2 яруси)',
      biome: 'ocean_shore',
      widthM: 44,
      heightM: 44,
      cellSizeM: 1.5,
      defaultGrid: 'square',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 20, y: 38 }, { x: 22, y: 39 }, { x: 24, y: 38 }],
      floors: [
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '0 м',
          name: 'Хвилерізи та Водозабір',
          biome: 'ocean_shore',
          ghostBelow: false,
          rooms: [{ id: 'rm_pier', name: 'Пірс і Причал', x: 4, y: 4, w: 36, h: 36, unlocked: true }],
          shapes: [
            // Південний скельний берег
            { kind: 'poly', pts: [[0, 31], [44, 30], [44, 44], [0, 44]], fillDay: '#4c5450', fillNight: '#1c2426', stroke: '#8c948c', lw: 0.4 },
            // Т-подібний титановий пірс (1:1 з картою!)
            { kind: 'rect', x: 16.5, y: 8, w: 11, h: 26, fillDay: '#5c6668', fillNight: '#202e36', stroke: '#cbd5e1', lw: 0.5, shadow: true, tileGrid: true },
            { kind: 'rect', x: 5, y: 7, w: 34, h: 6.2, fillDay: '#5c6668', fillNight: '#202e36', stroke: '#cbd5e1', lw: 0.5, shadow: true, tileGrid: true },
            // 2 шахти турбін
            { kind: 'water', cx: 10.5, cy: 10.1, r: 4.2, foam: true },
            { kind: 'water', cx: 33.5, cy: 10.1, r: 4.2, foam: true },
            // Кранова балка
            { kind: 'rect', x: 15.5, y: 19.5, w: 13, h: 2.2, fillDay: '#b48b42', fillNight: '#685024', stroke: '#f5dfaa', lw: 0.35 },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 22, y: 14.5, r: 1.5, label: '⇅ ШЛЮЗ' }],
          props: [
            { kind: 'turbine', x: 10.5, y: 10.1, r: 3.1 },
            { kind: 'turbine', x: 33.5, y: 10.1, r: 3.1 },
            { kind: 'crate', x: 19, y: 27, w: 2.0, h: 1.3 },
            { kind: 'tree', x: 5, y: 37, r: 2.4 }, { kind: 'tree', x: 39, y: 37, r: 2.3 },
          ],
          labels: [{ x: 22, y: 4.5, text: 'ПІВНІЧНЕ МОРЕ КОВЧЕГА', muted: true }, { x: 22, y: 37, text: 'СЛІДИ ЧОВНА' }],
        },
        {
          id: 'f0',
          levelLabel: 'Ярус −1',
          elevationM: '−7 м',
          name: 'Підводні Канали Роторів',
          biome: 'underground',
          ghostBelow: false,
          rooms: [{ id: 'rm_sub', name: 'Шлюз Турбін', x: 6, y: 8, w: 32, h: 22, unlocked: true }],
          shapes: [
            { kind: 'water', cx: 22, cy: 19, r: 16, foam: false },
            { kind: 'rect', x: 17.5, y: 10, w: 9, h: 18, fillDay: '#354046', fillNight: '#152028', stroke: '#67e8f9', lw: 0.45 },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 22, y: 14.5, r: 1.5, label: '⇅ ШЛЮЗ' }],
          props: [{ kind: 'turbine', x: 11, y: 14, r: 2.6 }, { kind: 'turbine', x: 33, y: 14, r: 2.6 }],
          labels: [{ x: 22, y: 24, text: 'ШЛЮЗОВА КАМЕРА' }],
        },
      ],
    };
  }

  // === 15. ТРІЩИНА КАРАНТИННОГО ПЕРИМЕТРА (РОЗДЕРТА СТІНА + БАГРЯНИЙ РОЗЛОМ) ===
  if (type === 'perimeter_breach') {
    return {
      title,
      archetype: 'Розколотий Барʼєр Периметра (2 яруси)',
      biome: 'mutation',
      widthM: 46,
      heightM: 42,
      cellSizeM: 1.5,
      defaultGrid: 'square',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 36, y: 31 }, { x: 38, y: 33 }, { x: 34, y: 33 }],
      floors: [
        {
          id: 'f2',
          levelLabel: 'Ярус 2',
          elevationM: '+12 м',
          name: 'Гребінь Розірваної Стіни',
          biome: 'void',
          ghostBelow: true,
          rooms: [{ id: 'rm_wall', name: 'Верхній Бастіон', x: 4, y: 4, w: 38, h: 34, unlocked: true }],
          shapes: [
            { kind: 'poly', pts: [[2, 30], [16, 20], [18, 24], [4, 34]], fillDay: '#4b555c', fillNight: '#20262c', stroke: '#cbd5e1', lw: 0.45, railing: true, shadow: true },
            { kind: 'poly', pts: [[26, 12], [41, 2], [44, 6], [29, 16]], fillDay: '#4b555c', fillNight: '#20262c', stroke: '#cbd5e1', lw: 0.45, railing: true, shadow: true },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 32, y: 11, r: 1.5, label: '⇅ СХОДИ' }],
          props: [{ kind: 'rubble', x: 18, y: 20, r: 2.2 }, { kind: 'rubble', x: 25, y: 15, r: 2.2 }],
          labels: [{ x: 22, y: 19, text: 'БАГРЯНИЙ ПРОВАЛ (−12 м)', muted: true }],
        },
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '0 м',
          name: 'Пролом у Сектор VIII',
          biome: 'mutation',
          ghostBelow: false,
          rooms: [
            { id: 'rm_east', name: 'Сторона Карантинних Садів', x: 22, y: 16, w: 22, h: 24, unlocked: true },
            { id: 'rm_west', name: 'Межа Іскажоних Джунглів', x: 2, y: 2, w: 22, h: 22, unlocked: false },
          ],
          shapes: [
            // Багряна зона розлому (1:1 з картою!)
            { kind: 'circle', cx: 22, cy: 19, r: 9.2, fillDay: 'rgba(190, 62, 82, 0.36)', fillNight: 'rgba(244, 63, 94, 0.25)', stroke: '#f43f5e', lw: 0.45 },
            // Дві частини розірваної діагональної стіни
            { kind: 'poly', pts: [[1, 31], [16, 20], [18.5, 23.5], [3.5, 34.5]], fillDay: '#465056', fillNight: '#20262c', stroke: '#94a3b8', lw: 0.55, shadow: true },
            { kind: 'poly', pts: [[26, 12], [41.5, 1.5], [44, 5], [28.5, 15.5]], fillDay: '#465056', fillNight: '#20262c', stroke: '#94a3b8', lw: 0.55, shadow: true },
            { kind: 'path', pts: [[18, 25], [21.5, 20.5], [20.5, 16], [26, 12.5]], width: 1.4, color: '#fda4af' },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 32, y: 11, r: 1.5, label: '⇅ СХОДИ' }],
          props: [
            { kind: 'rubble', x: 18, y: 24, r: 2.0 }, { kind: 'rubble', x: 25, y: 15, r: 2.0 },
            { kind: 'tree', x: 8, y: 9, r: 2.8 }, { kind: 'tree', x: 36, y: 34, r: 2.7 },
          ],
          labels: [{ x: 10, y: 6.5, text: 'ІСКАЖОНІ ДЖУНГЛІ (VIII)' }, { x: 35, y: 37, text: 'КАРАНТИННІ САДИ (I)' }],
        },
      ],
    };
  }

  // === 16. ПІВНІЧНА БРАМА КУПОЛА «СІЕЛЬ» (МІСТ НАД РОВОМ + 2 БАШТИ-ПІЛОНИ) ===
  if (type === 'ciel_gate_fortress') {
    return {
      title,
      archetype: 'Фортеця Брами «СІЕЛЬ» (2 яруси)',
      biome: 'ciel_moat',
      widthM: 50,
      heightM: 46,
      cellSizeM: 2,
      defaultGrid: 'square',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 23, y: 8 }, { x: 25, y: 7 }, { x: 27, y: 8 }],
      floors: [
        {
          id: 'f2',
          levelLabel: 'Ярус 2',
          elevationM: '+14 м',
          name: 'Пілони Контролю та Арка',
          biome: 'void',
          ghostBelow: true,
          rooms: [{ id: 'rm_over', name: 'Оглядові Вежі', x: 8, y: 14, w: 34, h: 20, unlocked: true }],
          shapes: [
            { kind: 'rect', x: 12, y: 24, w: 26, h: 4.4, fillDay: '#46545c', fillNight: '#1c2b34', stroke: '#d4a853', lw: 0.4, railing: true, shadow: true },
            { kind: 'poly', pts: ttHexPts(13, 26.2, 5.2), fillDay: '#526268', fillNight: '#1c2f3b', stroke: '#e2c275', lw: 0.65, shadow: true, tileGrid: true },
            { kind: 'poly', pts: ttHexPts(37, 26.2, 5.2), fillDay: '#526268', fillNight: '#1c2f3b', stroke: '#e2c275', lw: 0.65, shadow: true, tileGrid: true },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 13, y: 26.2, r: 1.6, label: '⇅ ЛІФТ' }, { x: 37, y: 26.2, r: 1.6, label: '⇅ ЛІФТ' }],
          props: [{ kind: 'console', x: 25, y: 26.2, w: 3.4, h: 1.5 }],
          labels: [{ x: 25, y: 21.5, text: 'МІСТ КОНТРОЛЮ' }, { x: 25, y: 34, text: 'РІВ «СІЕЛЬ» (−14 м)', muted: true }],
        },
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '0 м',
          name: 'Естакада і Зачинений Шлюз',
          biome: 'ciel_moat',
          ghostBelow: false,
          rooms: [
            { id: 'rm_north_plaza', name: 'Північний Блокпост', x: 6, y: 2, w: 38, h: 14, unlocked: true },
            { id: 'rm_bridge', name: 'Міст над Ровом «СІЕЛЬ»', x: 16, y: 16, w: 18, h: 20, unlocked: true },
            { id: 'rm_sluice', name: 'Стіна Барʼєра Сіель', x: 4, y: 36, w: 42, h: 10, unlocked: false },
          ],
          shapes: [
            // Північний берег (Карантинні Сади)
            { kind: 'poly', pts: [[0, 0], [50, 0], [50, 14.5], [0, 14.5]], fillDay: '#2c4c3e', fillNight: '#0e2220', stroke: '#8fbcb0', lw: 0.35 },
            // Контрольна площа
            { kind: 'rect', x: 10, y: 4.5, w: 30, h: 10.5, fillDay: '#5c6668', fillNight: '#1c2a32', stroke: '#d4a853', lw: 0.55, tileGrid: true, shadow: true },
            // Титановий міст над ровом (1:1 з картою!)
            { kind: 'rect', x: 18.5, y: 14.5, w: 13, h: 23.5, fillDay: '#687478', fillNight: '#24343e', stroke: '#cbd5e1', lw: 0.55, tileGrid: true, shadow: true },
            // Дві вежі-пілони
            { kind: 'poly', pts: ttHexPts(13, 26.2, 5.2), fillDay: '#526268', fillNight: '#1c2f3b', stroke: '#e2c275', lw: 0.65, shadow: true, tileGrid: true },
            { kind: 'poly', pts: ttHexPts(37, 26.2, 5.2), fillDay: '#526268', fillNight: '#1c2f3b', stroke: '#e2c275', lw: 0.65, shadow: true, tileGrid: true },
            // Купольна стіна Цитаделі «СІЕЛЬ»
            { kind: 'poly', pts: [[0, 38], [50, 38], [50, 46], [0, 46]], fillDay: '#b4a88e', fillNight: '#2c3d4c', stroke: '#67e8f9', lw: 0.85 },
          ],
          walls: [],
          doors: [{ x: 25, y: 38, w: 8.6, horiz: true, label: 'ЕНЕРГО-ШЛЮЗ СІЕЛЬ' }],
          lifts: [{ x: 13, y: 26.2, r: 1.6, label: '⇅ ЛІФТ' }, { x: 37, y: 26.2, r: 1.6, label: '⇅ ЛІФТ' }],
          props: [
            { kind: 'pillar', x: 16, y: 13, r: 1.1 }, { kind: 'pillar', x: 34, y: 13, r: 1.1 },
            { kind: 'console', x: 25, y: 11.5, w: 3.4, h: 1.4 },
            { kind: 'tree', x: 4, y: 6, r: 2.6 }, { kind: 'tree', x: 46, y: 6, r: 2.5 },
          ],
          labels: [{ x: 25, y: 7.5, text: 'КОНТРОЛЬНИЙ ПУНКТ' }, { x: 25, y: 42.2, text: 'ЦИТАДЕЛЬ «СІЕЛЬ» (СЕКТОР 0)' }],
        },
      ],
    };
  }

  // === 16b. МІЖСЕКТОРНА ГІРСЬКА БРАМА-ПЕРЕВАЛ (ШЛЮЗ VIII / ШЛЮЗ II, 3 ЯРУСИ) ===
  if (type === 'sector_ridge_gate') {
    const isWest = structure?.gateTargetSector === 8 || (structure?.x || 0) < 0;
    const targetSectorLabel = isWest ? 'СЕКТОР VIII: ІСКАЖОНІ ДЖУНГЛІ' : 'СЕКТОР II: ІРЖАВІ ПУСТКИ';
    const sector1SideX = isWest ? 42 : 10;
    const outerSideX = isWest ? 10 : 42;
    return {
      title,
      archetype: `Міжсекторна Гірська Брама (${isWest ? 'Шлюз VIII' : 'Шлюз II'}, 3 яруси)`,
      biome: isWest ? 'mutation' : 'cliff',
      widthM: 52,
      heightM: 38,
      cellSizeM: 1.5,
      defaultGrid: 'square',
      defaultFloorId: 'f1',
      spawnPoints: isWest
        ? [{ x: 37, y: 17 }, { x: 39, y: 19 }, { x: 37, y: 21 }]
        : [{ x: 15, y: 17 }, { x: 13, y: 19 }, { x: 15, y: 21 }],
      floors: [
        {
          id: 'f2',
          levelLabel: 'Ярус 2',
          elevationM: '+16 м',
          name: 'Вартові Бастіони та Верхній Парапет',
          biome: 'cliff',
          ghostBelow: true,
          rooms: [
            { id: 'rm_gate_parapet', name: 'Верхній Парапет', x: 20, y: 4, w: 12, h: 30, unlocked: true },
          ],
          shapes: [
            { kind: 'rect', x: 22, y: 9, w: 8, h: 20, fillDay: '#46545c', fillNight: '#1c2b34', stroke: '#d4a853', lw: 0.45, railing: true, shadow: true, tileGrid: true },
            { kind: 'poly', pts: ttHexPts(26, 9, 5.4), fillDay: '#526268', fillNight: '#1c2f3b', stroke: '#e2c275', lw: 0.65, shadow: true, tileGrid: true },
            { kind: 'poly', pts: ttHexPts(26, 29, 5.4), fillDay: '#526268', fillNight: '#1c2f3b', stroke: '#e2c275', lw: 0.65, shadow: true, tileGrid: true },
          ],
          walls: [],
          doors: [],
          lifts: [
            { x: 26, y: 9, r: 1.55, label: '⇅ ЛІФТ' },
            { x: 26, y: 29, r: 1.55, label: '⇅ ЛІФТ' },
          ],
          props: [
            { kind: 'console', x: 26, y: 19, w: 2.8, h: 1.5 },
            { kind: 'pillar', x: 23.2, y: 15, r: 0.9 }, { kind: 'pillar', x: 28.8, y: 23, r: 0.9 },
          ],
          labels: [
            { x: 26, y: 3.0, text: 'ПІВНІЧНИЙ ХРЕБЕТ (+24 м)', muted: true },
            { x: 26, y: 19, text: 'МІСТОК НАД ШЛЮЗОМ' },
            { x: 26, y: 35.0, text: 'ПІВДЕННИЙ ХРЕБЕТ (+24 м)', muted: true },
          ],
        },
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '0 м',
          name: 'Гірський Перевал і Карантинний Шлюз',
          biome: isWest ? 'mutation' : 'cliff',
          ghostBelow: false,
          rooms: [
            {
              id: 'rm_pass_s1',
              name: 'Підхід з боку Сектора I',
              x: isWest ? 26 : 0,
              y: 10,
              w: 26,
              h: 18,
              unlocked: true,
            },
            {
              id: 'rm_bastion_n',
              name: 'Північний Бастіон',
              circle: { cx: 26, cy: 9, r: 5.5 },
              unlocked: false,
            },
            {
              id: 'rm_bastion_s',
              name: 'Південний Бастіон',
              circle: { cx: 26, cy: 29, r: 5.5 },
              unlocked: false,
            },
            {
              id: 'rm_pass_out',
              name: `Шлях до ${isWest ? 'Сектора VIII' : 'Сектора II'}`,
              x: isWest ? 0 : 26,
              y: 10,
              w: 26,
              h: 18,
              unlocked: false,
            },
          ],
          shapes: [
            // Північні та південні скельні уступи перевалу
            { kind: 'poly', surface: 'cliff', pts: [[0, 0], [52, 0], [52, 9], [32, 11.8], [20, 11.8], [0, 9]], fillDay: '#3e4648', fillNight: '#18222a', stroke: '#8f9aa0', lw: 0.55 },
            { kind: 'poly', surface: 'cliff', pts: [[0, 29], [20, 26.2], [32, 26.2], [52, 29], [52, 38], [0, 38]], fillDay: '#3e4648', fillNight: '#18222a', stroke: '#8f9aa0', lw: 0.55 },
            // Горизонтальна камʼяно-титанова дорога перевалу (1:1 зі спрайтом sector_ridge_gate!)
            { kind: 'rect', x: 0, y: 12, w: 52, h: 14, fillDay: '#5f696e', fillNight: '#1e2c36', stroke: '#d4a853', lw: 0.55, tileGrid: true, shadow: true },
            // Центральна вертикальна рама гермоворіт
            { kind: 'rect', x: 24.4, y: 11.5, w: 3.2, h: 15, fillDay: '#3a464e', fillNight: '#162430', stroke: '#67e8f9', lw: 0.72 },
            // Парні шестигранні вартові бастіони
            { kind: 'poly', pts: ttHexPts(26, 9, 5.4), fillDay: '#526268', fillNight: '#1c2f3b', stroke: '#e2c275', lw: 0.65, shadow: true, tileGrid: true },
            { kind: 'poly', pts: ttHexPts(26, 29, 5.4), fillDay: '#526268', fillNight: '#1c2f3b', stroke: '#e2c275', lw: 0.65, shadow: true, tileGrid: true },
          ],
          walls: [
            { x1: 26, y1: 11.5, x2: 26, y2: 14.5 },
            { x1: 26, y1: 23.5, x2: 26, y2: 26.5 },
          ],
          doors: [{ x: 26, y: 19, w: 9.0, horiz: false, label: 'КАРАНТИННИЙ ШЛЮЗ' }],
          lifts: [
            { x: 26, y: 9, r: 1.55, label: '⇅ ЛІФТ' },
            { x: 26, y: 29, r: 1.55, label: '⇅ ЛІФТ' },
          ],
          props: [
            { kind: 'console', x: isWest ? 30.8 : 21.2, y: 15.2, w: 2.6, h: 1.2 },
            { kind: 'pillar', x: 20, y: 14, r: 1.0 }, { kind: 'pillar', x: 32, y: 14, r: 1.0 },
            { kind: 'pillar', x: 20, y: 24, r: 1.0 }, { kind: 'pillar', x: 32, y: 24, r: 1.0 },
            { kind: 'tree', x: sector1SideX, y: 5.5, r: 2.6 },
            { kind: 'tree', x: sector1SideX, y: 32.5, r: 2.6 },
            { kind: 'rubble', x: outerSideX, y: 6.2, r: 2.1 },
            { kind: 'rubble', x: outerSideX, y: 31.8, r: 2.2 },
          ],
          labels: [
            { x: sector1SideX, y: 24.0, text: 'СЕКТОР I: КАРАНТИННІ САДИ' },
            { x: outerSideX, y: 24.0, text: targetSectorLabel },
          ],
        },
        {
          id: 'f0',
          levelLabel: 'Ярус −1',
          elevationM: '−10 м',
          name: 'Карантинний Бункер Дезактивації',
          biome: 'underground',
          ghostBelow: false,
          rooms: [
            { id: 'rm_decon_chamber', name: 'Камера Фільтрації', x: 14, y: 12, w: 24, h: 14, unlocked: true },
            { id: 'rm_bypass', name: 'Аварійний Обхідний Тунель', x: 4, y: 15, w: 10, h: 8, unlocked: false },
          ],
          shapes: [
            { kind: 'rect', x: 4, y: 15.5, w: 44, h: 7, fillDay: '#26343c', fillNight: '#101c24', stroke: '#4ca4b8', lw: 0.45, tileGrid: true },
            { kind: 'rect', x: 16, y: 11, w: 20, h: 16, fillDay: '#2c3d46', fillNight: '#14222c', stroke: '#67e8f9', lw: 0.65, shadow: true, tileGrid: true },
          ],
          walls: [],
          doors: [
            { x: 16, y: 19, w: 3.4, horiz: false, label: 'ГЕРМОДВЕРІ' },
            { x: 36, y: 19, w: 3.4, horiz: false, label: 'ГЕРМОДВЕРІ' },
          ],
          lifts: [
            { x: 26, y: 13.5, r: 1.5, label: '⇅ ПН' },
            { x: 26, y: 24.5, r: 1.5, label: '⇅ ПД' },
          ],
          props: [
            { kind: 'turbine', x: 20.5, y: 19, r: 2.1 },
            { kind: 'turbine', x: 31.5, y: 19, r: 2.1 },
            { kind: 'console', x: 26, y: 19, w: 2.6, h: 1.2 },
            { kind: 'crate', x: 18, y: 13.2, w: 2.0, h: 1.2 },
          ],
          labels: [{ x: 26, y: 19, text: 'БЛОК ДЕЗАКТИВАЦІЇ' }],
        },
      ],
    };
  }

  // === 17. СЕРЕДНІЙ БІОКУПОЛ / ОРАНЖЕРЕЯ (standard / miko / hydro / cryo_flora / seed_vault) ===
  if (type === 'biodome_medium') {
    const isMiko = variant === 'miko';
    const isHydro = variant === 'hydro';
    return {
      title,
      archetype: isMiko ? 'Міко-Купол (3 яруси)' : isHydro ? 'Гідро-Купол (3 яруси)' : 'Оранжерея (3 яруси)',
      biome: 'forest',
      widthM: 40,
      heightM: 40,
      cellSizeM: 1.5,
      defaultGrid: 'square',
      defaultFloorId: 'f1',
      spawnPoints: [{ x: 18, y: 35.5 }, { x: 20, y: 36 }, { x: 22, y: 35.5 }],
      floors: [
        {
          id: 'f2',
          levelLabel: 'Ярус 2',
          elevationM: '+10 м',
          name: 'Кільцева Галерея',
          biome: 'void',
          ghostBelow: true,
          rooms: [{ id: 'f2_gal', name: 'Балкон Купола', circle: { cx: 20, cy: 19, r: 15 }, unlocked: true }],
          shapes: [
            { kind: 'ring', cx: 20, cy: 19, rOuter: 14.2, rInner: 10.2, fillDay: '#2d4b46', fillNight: '#12262c', stroke: isHydro ? '#7dd3fc' : '#7ac8b8', lw: 0.4, railing: true, shadow: true },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 20, y: 7.4, r: 1.6, label: '⇅ СХОДИ' }],
          props: [
            { kind: 'console', x: 20, y: 31.2, w: 2.6, h: 1.3 },
            isMiko ? { kind: 'mushroom_giant', x: 20, y: 19, r: 3.8 } : { kind: 'tree', x: 20, y: 19, r: 3.0 },
          ],
          labels: [{ x: 20, y: 24.8, text: 'АТРІУМ ВНИЗУ (−10 м)', muted: true }],
        },
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '0 м',
          name: isMiko ? 'Заросла Грибниця' : isHydro ? 'Водоочисна Біосфера' : 'Зала Оранжереї',
          biome: 'forest',
          ghostBelow: false,
          rooms: [
            { id: 'rm_airlock', name: 'Південний Тамбур', x: 15, y: 30, w: 10, h: 8, unlocked: true },
            { id: 'rm_dome', name: 'Зала Купола', circle: { cx: 20, cy: 19, r: 15 }, unlocked: true },
            { id: 'rm_pod', name: 'Північна Секція', x: 12, y: 2, w: 16, h: 9, unlocked: false },
          ],
          shapes: [
            { kind: 'path', pts: [[20, 40], [20, 32]], width: 4.4, color: 'rgba(218, 206, 178, 0.36)' },
            { kind: 'circle', cx: 20, cy: 19, r: 15.2, fillDay: isMiko ? '#233b42' : isHydro ? '#1e4250' : '#1e4438', fillNight: isMiko ? '#10202e' : isHydro ? '#0b2330' : '#0c2325', stroke: isHydro ? '#7dd3fc' : '#7ac8b8', lw: 0.78, shadow: true },
            isHydro
              ? { kind: 'water', cx: 20, cy: 19, r: 9.2, foam: true }
              : { kind: 'water', cx: 20, cy: 19, r: 4.2, foam: true },
            { kind: 'spokes', cx: 20, cy: 19, r: 15.2, count: 8, color: 'rgba(220,242,236,0.16)' },
            // Виступаючий південний тамбур (1:1 з картою регіону!)
            { kind: 'rect', x: 16.2, y: 31.2, w: 7.6, h: 5.8, fillDay: '#354248', fillNight: '#151e24', stroke: '#cbd5e1', lw: 0.5, shadow: true },
          ],
          walls: [],
          doors: [{ x: 20, y: 31.2, w: 3.4, horiz: true, label: 'ШЛЮЗ' }],
          lifts: [{ x: 20, y: 7.4, r: 1.6, label: '⇅ СХОДИ' }],
          props: isMiko
            ? [
                { kind: 'mushroom_giant', x: 13.5, y: 15, r: 2.9 },
                { kind: 'mushroom_giant', x: 26.5, y: 16.5, r: 2.6 },
                { kind: 'mushroom_giant', x: 14.5, y: 24.5, r: 2.2 },
                { kind: 'mushroom_giant', x: 25.5, y: 24, r: 2.3 },
                { kind: 'root_mass', x: 29.5, y: 10, r: 2.2 },
                { kind: 'tree', x: 5, y: 8, r: 2.6 }, { kind: 'tree', x: 35, y: 32, r: 2.7 },
              ]
            : isHydro
              ? [
                  { kind: 'turbine', x: 14, y: 19, r: 2.0 }, { kind: 'turbine', x: 26, y: 19, r: 2.0 },
                  { kind: 'console', x: 20, y: 6.2, w: 2.8, h: 1.3 },
                  { kind: 'tree', x: 5, y: 8, r: 2.5 }, { kind: 'tree', x: 35, y: 32, r: 2.5 },
                ]
              : [
                  { kind: 'planter', x: 12, y: 14.5, w: 4.2, h: 1.8 }, { kind: 'planter', x: 28, y: 14.5, w: 4.2, h: 1.8 },
                  { kind: 'planter', x: 12, y: 23.5, w: 4.2, h: 1.8 }, { kind: 'planter', x: 28, y: 23.5, w: 4.2, h: 1.8 },
                  { kind: 'tree', x: 20, y: 12.2, r: 1.9 }, { kind: 'console', x: 20, y: 6.2, w: 2.6, h: 1.2 },
                  { kind: 'tree', x: 4.5, y: 8, r: 2.5 }, { kind: 'tree', x: 35.5, y: 32, r: 2.6 },
                ],
          labels: [{ x: 20, y: 19, text: isMiko ? 'ГРИБНИЦЯ' : isHydro ? 'ОЧИСНИЙ БАСЕЙН' : 'БАСЕЙН' }, { x: 20, y: 34.4, text: 'ШЛЮЗ' }],
        },
        {
          id: 'f0',
          levelLabel: 'Ярус −1',
          elevationM: '−6 м',
          name: 'Технічний Підвал',
          biome: 'underground',
          ghostBelow: false,
          rooms: [{ id: 'f0_sub', name: 'Насосна', circle: { cx: 20, cy: 19, r: 12 }, unlocked: true }],
          shapes: [{ kind: 'circle', cx: 20, cy: 19, r: 11.8, fillDay: '#1e2c32', fillNight: '#0c161c', stroke: '#4ca4b8', lw: 0.6 }],
          walls: [],
          doors: [],
          lifts: [{ x: 20, y: 9.0, r: 1.6, label: '⇅ СХОДИ' }],
          props: [{ kind: 'turbine', x: 14.5, y: 19, r: 2.0 }, { kind: 'turbine', x: 25.5, y: 19, r: 2.0 }, { kind: 'crate', x: 20, y: 25, w: 2.0, h: 1.4 }],
          labels: [{ x: 20, y: 19, text: 'ФІЛЬТРИ ТА НАСОСИ' }],
        },
      ],
    };
  }

  // Резерв: лісова галявина
  return {
    title,
    archetype: 'Дика Галявина Садів',
    biome: 'forest',
    widthM: 40,
    heightM: 32,
    cellSizeM: 1.5,
    defaultGrid: 'square',
    defaultFloorId: 'f1',
    spawnPoints: [{ x: 18, y: 20 }, { x: 20, y: 20 }, { x: 22, y: 20 }],
    floors: [
      {
        id: 'f1',
        levelLabel: 'Ярус 0',
        elevationM: '0 м',
        name: 'Лісова Галявина',
        biome: 'forest',
        ghostBelow: false,
        rooms: [{ id: 'rm_glade_all', name: 'Лісова Галявина', x: 0, y: 0, w: 40, h: 32, unlocked: true }],
        shapes: [
          { kind: 'circle', cx: 20, cy: 16, r: 9.5, fillDay: 'rgba(64, 108, 82, 0.42)', fillNight: 'rgba(18, 48, 42, 0.46)', stroke: 'rgba(134,239,172,0.2)', lw: 0.28 },
          { kind: 'water', cx: 31, cy: 11, r: 4.5, foam: true },
        ],
        walls: [],
        doors: [],
        lifts: [],
        props: [
          { kind: 'tree', x: 7, y: 6, r: 2.5 }, { kind: 'tree', x: 33, y: 25, r: 2.6 },
          { kind: 'tree', x: 6, y: 26, r: 2.4 }, { kind: 'pillar', x: 11, y: 12, r: 1.3 },
          { kind: 'campfire', x: 20, y: 16, r: 1.1 },
        ],
        labels: [{ x: 20, y: 19.2, text: 'ТАБІР' }, { x: 31, y: 11, text: 'СТРУМОК' }],
      },
    ],
  };
}

export class TabletopEngine {
  constructor() {
    this.customBgImg = null;
    this.customBgSrc = '';
    this.artAssets = null;
    this.backdropCanvas = document.createElement('canvas');
    this.backdropKey = '';
  }

  applyPaintedArt(art) {
    this.artAssets = art;
    this.backdropKey = '';
  }

  getSurfacePattern(ctx, surfaceKey, ppm, ox = 0, oy = 0, isNight = false) {
    const src =
      (isNight && this.artAssets?.ttSurfacesNight?.[surfaceKey]) ||
      this.artAssets?.ttSurfaces?.[surfaceKey];
    if (!src) return null;
    const pat = ctx.createPattern(src, 'repeat');
    if (pat && typeof DOMMatrix !== 'undefined' && typeof pat.setTransform === 'function') {
      const targetWorldM =
        surfaceKey === 'water'
          ? 12
          : surfaceKey === 'forest' || surfaceKey === 'cliff'
            ? 10
            : 9;
      const scale = Math.max(0.05, (targetWorldM * ppm) / 512);
      pat.setTransform(new DOMMatrix([scale, 0, 0, scale, ox, oy]));
    }
    return pat;
  }

  drawWorldLockedGround(ctx, ox, oy, boardW, boardH, ppm, bp, floor, isNight) {
    const biome = floor.biome || bp.biome || 'forest';
    let surfaceKey = 'forest';
    let tint = 'rgba(0,0,0,0)';
    if (biome === 'cliff' || biome === 'crater') {
      surfaceKey = 'cliff';
      tint = biome === 'crater' ? 'rgba(18, 34, 28, 0.24)' : 'rgba(12, 18, 22, 0.14)';
    } else if (biome === 'water_chasm' || biome === 'ciel_moat' || biome === 'ocean_shore') {
      surfaceKey = 'water';
      tint = 'rgba(6, 26, 38, 0.18)';
    } else if (biome === 'underground' || biome === 'void') {
      surfaceKey = 'tech';
      tint = biome === 'void' ? 'rgba(4, 10, 18, 0.72)' : 'rgba(8, 16, 24, 0.44)';
    } else if (biome === 'mutation') {
      surfaceKey = 'forest';
      tint = 'rgba(86, 18, 36, 0.24)';
    }

    const pat = this.getSurfacePattern(ctx, surfaceKey, ppm, ox, oy, isNight);
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, boardW, boardH);
    ctx.clip();

    ctx.fillStyle = pat || (isNight ? '#0a1922' : '#1a2e28');
    ctx.fillRect(ox, oy, boardW, boardH);

    if (tint !== 'rgba(0,0,0,0)') {
      ctx.fillStyle = tint;
      ctx.fillRect(ox, oy, boardW, boardH);
    }
    if (biome === 'mutation') {
      const mg = ctx.createLinearGradient(ox, oy, ox + boardW, oy + boardH);
      mg.addColorStop(0, 'rgba(148, 28, 62, 0.34)');
      mg.addColorStop(0.55, 'rgba(64, 20, 42, 0.08)');
      mg.addColorStop(1, 'rgba(12, 34, 28, 0.12)');
      ctx.fillStyle = mg;
      ctx.fillRect(ox, oy, boardW, boardH);
    }
    // Світова радіальна віньєтка (привʼязана до центру карти, не до екрану)
    const vig = ctx.createRadialGradient(
      ox + boardW * 0.5,
      oy + boardH * 0.5,
      Math.min(boardW, boardH) * 0.28,
      ox + boardW * 0.5,
      oy + boardH * 0.5,
      Math.hypot(boardW, boardH) * 0.58
    );
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, isNight ? 'rgba(2, 6, 14, 0.58)' : 'rgba(4, 10, 12, 0.38)');
    ctx.fillStyle = vig;
    ctx.fillRect(ox, oy, boardW, boardH);
    ctx.restore();
  }

  setCustomBackground(dataUrl) {
    this.customBgSrc = dataUrl || '';
    if (!dataUrl) {
      this.customBgImg = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      this.customBgImg = img;
    };
    img.src = dataUrl;
  }

  ensureBackdrop(bp, floor, isNight) {
    const biome = floor.biome || bp.biome || 'forest';
    const hasArt = !!this.artAssets?.ttSurfaces;
    const key = `${bp.title}|${floor.id}|${biome}|${isNight ? 'N' : 'D'}|${hasArt ? 'A' : 'P'}`;
    if (this.backdropKey === key) return this.backdropCanvas;
    this.backdropKey = key;

    const W = hasArt ? 512 : 384;
    const H = Math.max(hasArt ? 320 : 224, Math.round((W * bp.heightM) / bp.widthM));
    this.backdropCanvas.width = W;
    this.backdropCanvas.height = H;
    const ctx = this.backdropCanvas.getContext('2d');

    if (hasArt) {
      const surf = this.artAssets.ttSurfaces;
      let tile = surf.forest;
      let tint = 'rgba(0,0,0,0)';
      if (biome === 'cliff' || biome === 'crater') {
        tile = surf.cliff;
        tint = biome === 'crater' ? 'rgba(18, 34, 28, 0.24)' : 'rgba(12, 18, 22, 0.14)';
      } else if (biome === 'water_chasm' || biome === 'ciel_moat' || biome === 'ocean_shore') {
        tile = surf.water;
        tint = 'rgba(6, 26, 38, 0.18)';
      } else if (biome === 'underground' || biome === 'void') {
        tile = surf.tech;
        tint = biome === 'void' ? 'rgba(4, 10, 18, 0.72)' : 'rgba(8, 16, 24, 0.44)';
      } else if (biome === 'mutation') {
        tile = surf.forest;
        tint = 'rgba(86, 18, 36, 0.28)';
      }

      const pat = ctx.createPattern(tile, 'repeat');
      if (pat && typeof DOMMatrix !== 'undefined' && typeof pat.setTransform === 'function') {
        const s = 0.56;
        pat.setTransform(new DOMMatrix().scale(s, s));
      }
      ctx.fillStyle = pat || '#1a2e28';
      ctx.fillRect(0, 0, W, H);

      // Біомне тонування
      if (tint !== 'rgba(0,0,0,0)') {
        ctx.fillStyle = tint;
        ctx.fillRect(0, 0, W, H);
      }
      if (biome === 'mutation') {
        const mg = ctx.createLinearGradient(0, 0, W, H);
        mg.addColorStop(0, 'rgba(148, 28, 62, 0.34)');
        mg.addColorStop(0.55, 'rgba(64, 20, 42, 0.08)');
        mg.addColorStop(1, 'rgba(12, 34, 28, 0.12)');
        ctx.fillStyle = mg;
        ctx.fillRect(0, 0, W, H);
      }
      // Нічний світловий градієнт
      if (isNight) {
        ctx.fillStyle = 'rgba(6, 18, 34, 0.52)';
        ctx.fillRect(0, 0, W, H);
      }
      // Мʼяка віньєтка для глибини VTT-дошки
      const vig = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.24, W * 0.5, H * 0.5, Math.hypot(W, H) * 0.56);
      vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vig.addColorStop(1, isNight ? 'rgba(2, 6, 14, 0.62)' : 'rgba(4, 10, 12, 0.42)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);
      return this.backdropCanvas;
    }

    const img = ctx.createImageData(W, H);
    const d = img.data;

    for (let y = 0; y < H; y++) {
      const ny = y / H;
      for (let x = 0; x < W; x++) {
        const nx = x / W;
        const n1 = TT_BACKDROP_NOISE.fbm(nx * 7 + 1.3, ny * 7 - 2.1, 3);
        const n2 = TT_BACKDROP_NOISE.fbm(nx * 20 - 3.4, ny * 20 + 4.2, 2);
        const vig = 1 - Math.min(0.45, Math.hypot(nx - 0.5, ny - 0.5) * 0.72);
        let r = 26, g = 46, b = 38;

        if (biome === 'void') {
          r = 8 + n1 * 8; g = 16 + n1 * 12; b = 24 + n1 * 14;
        } else if (biome === 'underground') {
          r = 12 + n1 * 14; g = 22 + n1 * 18; b = 28 + n1 * 20;
        } else if (biome === 'crater') {
          r = 34 + n1 * 24 + n2 * 10; g = 48 + n1 * 26 + n2 * 10; b = 42 + n1 * 20;
        } else if (biome === 'cliff') {
          r = 46 + n1 * 32 + n2 * 12; g = 56 + n1 * 32 + n2 * 10; b = 54 + n1 * 26;
        } else if (biome === 'water_chasm' || biome === 'ciel_moat' || biome === 'ocean_shore') {
          const wave = Math.sin(ny * 26 + n1 * 4.5) * 0.5 + 0.5;
          r = 16 + wave * 12 + n1 * 12; g = 52 + wave * 24 + n1 * 18; b = 74 + wave * 26 + n1 * 22;
        } else if (biome === 'mutation') {
          const mix = Math.min(1, Math.max(0, 1.35 - (nx + ny) * 0.9));
          r = 32 + mix * 46 + n1 * 18; g = 60 - mix * 28 + n1 * 18; b = 46 + mix * 10 + n1 * 14;
        } else {
          // Соковитий лісовий ґрунт Карантинних Садів
          r = 26 + n1 * 22 + n2 * 10;
          g = 56 + n1 * 34 + n2 * 14;
          b = 42 + n1 * 18 + n2 * 6;
        }

        if (isNight) {
          r *= 0.42; g *= 0.52; b *= 0.64;
        }
        const i = (y * W + x) * 4;
        d[i] = Math.min(255, Math.max(0, r * vig));
        d[i + 1] = Math.min(255, Math.max(0, g * vig));
        d[i + 2] = Math.min(255, Math.max(0, b * vig));
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return this.backdropCanvas;
  }

  getPxPerMeter(viewW, viewH, camera, bp) {
    const base = Math.min(viewW / bp.widthM, viewH / bp.heightM) * 0.88;
    return base * camera.zoom;
  }

  worldToScreen(wx, wy, viewW, viewH, camera, bp) {
    const ppm = this.getPxPerMeter(viewW, viewH, camera, bp);
    return {
      x: viewW * 0.5 + (wx - camera.x) * ppm,
      y: viewH * 0.5 + (wy - camera.y) * ppm,
    };
  }

  screenToWorld(sx, sy, viewW, viewH, camera, bp) {
    const ppm = this.getPxPerMeter(viewW, viewH, camera, bp);
    return {
      x: camera.x + (sx - viewW * 0.5) / ppm,
      y: camera.y + (sy - viewH * 0.5) / ppm,
    };
  }

  render(ctx, viewW, viewH, camera, state, timeSec) {
    const tt = state.tabletop;
    const bp = tt.blueprint;
    if (!bp) return;
    const floor = getActiveFloor(bp, tt.activeFloorId);
    if (!floor) return;

    const isNight = state.lighting === 'bionight';
    const isGM = state.role === 'gm';
    const ppm = this.getPxPerMeter(viewW, viewH, camera, bp);

    ctx.fillStyle = isNight ? '#04080d' : '#071015';
    ctx.fillRect(0, 0, viewW, viewH);

    const tl = this.worldToScreen(0, 0, viewW, viewH, camera, bp);
    const boardW = bp.widthM * ppm;
    const boardH = bp.heightM * ppm;

    ctx.save();
    // Тінь стола
    ctx.fillStyle = 'rgba(0,0,0,0.52)';
    ctx.fillRect(tl.x + 8, tl.y + 10, boardW, boardH);

    // Кешована живописна підкладка біому
    if (this.customBgImg) {
      ctx.drawImage(this.customBgImg, tl.x, tl.y, boardW, boardH);
    } else {
      if (this.artAssets?.ttSurfaces) {
        this.drawWorldLockedGround(ctx, tl.x, tl.y, boardW, boardH, ppm, bp, floor, isNight);
      } else {
        ctx.drawImage(this.ensureBackdrop(bp, floor, isNight), tl.x, tl.y, boardW, boardH);
      }

      if (floor.ghostBelow) {
        const baseFloor = bp.floors.find((f) => f.id === bp.defaultFloorId) || bp.floors[bp.floors.length - 1];
        if (baseFloor && baseFloor.id !== floor.id) {
          ctx.save();
          ctx.globalAlpha = 0.22;
          this.drawFloorShapes(ctx, tl.x, tl.y, ppm, baseFloor, isNight, timeSec);
          ctx.restore();
          ctx.fillStyle = isNight ? 'rgba(4, 10, 18, 0.52)' : 'rgba(8, 18, 26, 0.46)';
          ctx.fillRect(tl.x, tl.y, boardW, boardH);
        }
      }
      this.drawFloorShapes(ctx, tl.x, tl.y, ppm, floor, isNight, timeSec);
      this.drawWalls(ctx, tl.x, tl.y, ppm, floor.walls || [], isNight);
    }

    // Сітка
    if (tt.gridType === 'square') {
      this.drawSquareGrid(ctx, tl.x, tl.y, bp.widthM, bp.heightM, bp.cellSizeM, ppm, isNight);
    } else if (tt.gridType === 'hex') {
      this.drawHexGrid(ctx, tl.x, tl.y, bp.widthM, bp.heightM, bp.cellSizeM, ppm, isNight);
    }

    // Обʼєкти, двері, ліфти та підписи приміщень
    if (!this.customBgImg) {
      this.drawProps(ctx, tl.x, tl.y, ppm, floor, isNight, timeSec);
      this.drawDoors(ctx, tl.x, tl.y, ppm, floor.doors || [], isNight);
      this.drawLifts(ctx, tl.x, tl.y, ppm, floor.lifts || [], isNight, timeSec);
      this.drawFloorLabels(ctx, tl.x, tl.y, ppm, floor.labels || [], isNight);
    }

    // Полігональний / круговий туман кімнат
    this.drawRoomFog(ctx, tl.x, tl.y, ppm, floor.rooms, isGM, isNight);

    // Лінійки / AoE
    if (tt.measure) {
      this.drawMeasureOverlay(ctx, viewW, viewH, camera, bp, tt.measure);
    }
    if (tt.dragMeasure) {
      this.drawMeasureOverlay(ctx, viewW, viewH, camera, bp, { mode: 'line', ...tt.dragMeasure }, '#34d399');
    }

    // Токени поточного ярусу
    const floorTokens = (tt.tokens || []).filter((t) => !t.floorId || t.floorId === floor.id);
    this.drawTokens(ctx, viewW, viewH, camera, bp, ppm, floorTokens, tt.selectedTokenId, state.activeCharId, isGM, state.role);

    ctx.strokeStyle = isNight ? 'rgba(125,211,252,0.28)' : 'rgba(235,230,218,0.24)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(tl.x, tl.y, boardW, boardH);
    ctx.restore();
  }

  drawTileLinesClipped(ctx, ox, oy, ppm, stepM = 2.0) {
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    const step = stepM * ppm;
    if (step >= 8) {
      const b = ctx.canvas;
      const startX = (((ox % step) + step) % step) - step;
      const startY = (((oy % step) + step) % step) - step;
      for (let x = startX; x < b.width; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, b.height);
        ctx.stroke();
      }
      for (let y = startY; y < b.height; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(b.width, y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawFloorShapes(ctx, ox, oy, ppm, floor, isNight, timeSec) {
    const techPat = this.getSurfacePattern(ctx, 'tech', ppm, ox, oy, isNight);
    const cliffPat = this.getSurfacePattern(ctx, 'cliff', ppm, ox, oy, isNight);
    const waterPat = this.getSurfacePattern(ctx, 'water', ppm, ox, oy, isNight);
    const fillArchitectural = (fillCol, overridePat = null) => {
      const pat = overridePat || techPat;
      if (!pat) {
        ctx.fillStyle = fillCol;
        ctx.fill();
        return;
      }
      ctx.save();
      ctx.fillStyle = pat;
      ctx.fill();
      ctx.globalAlpha = isNight ? 0.56 : overridePat ? 0.28 : 0.44;
      ctx.fillStyle = fillCol;
      ctx.fill();
      ctx.restore();
    };

    for (const sh of floor.shapes || []) {
      if (sh.kind === 'path') {
        if (!sh.pts?.length) continue;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = sh.color || 'rgba(218, 206, 178, 0.4)';
        ctx.lineWidth = Math.max(1.5, (sh.width || 2) * ppm);
        if (sh.dashed) ctx.setLineDash([6, 4]);
        ctx.beginPath();
        sh.pts.forEach(([px, py], i) => {
          const sx = ox + px * ppm;
          const sy = oy + py * ppm;
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      } else if (sh.kind === 'water') {
        const cx = ox + sh.cx * ppm;
        const cy = oy + sh.cy * ppm;
        const r = sh.r * ppm;
        const wg = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
        if (isNight) {
          wg.addColorStop(0, 'rgba(14, 76, 100, 0.65)');
          wg.addColorStop(0.7, 'rgba(10, 51, 70, 0.72)');
          wg.addColorStop(1, 'rgba(16, 80, 104, 0.85)');
        } else {
          wg.addColorStop(0, 'rgba(30, 100, 120, 0.35)');
          wg.addColorStop(0.72, 'rgba(23, 72, 90, 0.42)');
          wg.addColorStop(1, 'rgba(60, 150, 172, 0.65)');
        }
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        if (waterPat) {
          ctx.save();
          ctx.fillStyle = waterPat;
          ctx.fill();
          ctx.fillStyle = wg;
          ctx.fill();
          ctx.restore();
        } else {
          ctx.fillStyle = wg;
          ctx.fill();
        }
        if (sh.foam) {
          ctx.strokeStyle = isNight ? 'rgba(125,211,252,0.38)' : 'rgba(202,244,250,0.55)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(cx, cy, r * (0.94 + 0.02 * Math.sin(timeSec * 1.8)), 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (sh.kind === 'stairs') {
        const sx = ox + sh.x * ppm;
        const sy = oy + sh.y * ppm;
        const sw = sh.w * ppm;
        const shh = sh.h * ppm;
        ctx.beginPath();
        ctx.rect(sx, sy, sw, shh);
        fillArchitectural(isNight ? '#1b2830' : '#4a565a');
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1.3;
        ctx.strokeRect(sx, sy, sw, shh);
        const steps = 6;
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
        ctx.lineWidth = 1;
        for (let k = 1; k < steps; k++) {
          const y = sy + (k / steps) * shh;
          ctx.beginPath();
          ctx.moveTo(sx + 2, y);
          ctx.lineTo(sx + sw - 2, y);
          ctx.stroke();
        }
      } else if (sh.kind === 'rect') {
        const sx = ox + sh.x * ppm;
        const sy = oy + sh.y * ppm;
        const sw = sh.w * ppm;
        const shh = sh.h * ppm;
        if (sh.shadow) {
          ctx.fillStyle = 'rgba(0,0,0,0.36)';
          ctx.fillRect(sx + 5, sy + 6, sw, shh);
        }
        ctx.beginPath();
        ctx.rect(sx, sy, sw, shh);
        fillArchitectural(isNight ? sh.fillNight : sh.fillDay);
        if (sh.tileGrid) {
          ctx.beginPath();
          ctx.rect(sx, sy, sw, shh);
          this.drawTileLinesClipped(ctx, ox, oy, ppm, 2);
        }
        if (sh.stroke && sh.stroke !== 'none') {
          ctx.strokeStyle = sh.stroke;
          ctx.lineWidth = Math.max(1.2, (sh.lw || 0.3) * ppm);
          if (sh.railing) ctx.setLineDash([5, 3]);
          ctx.strokeRect(sx, sy, sw, shh);
          ctx.setLineDash([]);
        }
      } else if (sh.kind === 'circle') {
        const cx = ox + sh.cx * ppm;
        const cy = oy + sh.cy * ppm;
        const r = sh.r * ppm;
        if (sh.shadow) {
          ctx.fillStyle = 'rgba(0,0,0,0.38)';
          ctx.beginPath();
          ctx.arc(cx + 5, cy + 6, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        fillArchitectural(isNight ? sh.fillNight : sh.fillDay);
        if (sh.stroke && sh.stroke !== 'none') {
          ctx.strokeStyle = sh.stroke;
          ctx.lineWidth = Math.max(1.2, (sh.lw || 0.4) * ppm);
          ctx.stroke();
        }
      } else if (sh.kind === 'ring') {
        ctx.beginPath();
        ctx.arc(ox + sh.cx * ppm, oy + sh.cy * ppm, sh.rOuter * ppm, 0, Math.PI * 2, false);
        ctx.arc(ox + sh.cx * ppm, oy + sh.cy * ppm, sh.rInner * ppm, 0, Math.PI * 2, true);
        fillArchitectural(isNight ? sh.fillNight : sh.fillDay);
        ctx.strokeStyle = sh.stroke;
        ctx.lineWidth = Math.max(1.1, (sh.lw || 0.3) * ppm);
        if (sh.railing) ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(ox + sh.cx * ppm, oy + sh.cy * ppm, sh.rOuter * ppm, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ox + sh.cx * ppm, oy + sh.cy * ppm, sh.rInner * ppm, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (sh.kind === 'arc_ring') {
        const cx = ox + sh.cx * ppm;
        const cy = oy + sh.cy * ppm;
        const ro = sh.rOuter * ppm;
        const ri = sh.rInner * ppm;
        const traceArc = (oxOff, oyOff) => {
          ctx.beginPath();
          ctx.arc(cx + oxOff, cy + oyOff, ro, sh.a0, sh.a1, false);
          ctx.arc(cx + oxOff, cy + oyOff, ri, sh.a1, sh.a0, true);
          ctx.closePath();
        };
        if (sh.shadow) {
          traceArc(6, 7);
          ctx.fillStyle = 'rgba(0,0,0,0.44)';
          ctx.fill();
        }
        traceArc(0, 0);
        fillArchitectural(isNight ? sh.fillNight : sh.fillDay);
        ctx.strokeStyle = sh.stroke || '#d4a853';
        ctx.lineWidth = Math.max(1.5, (sh.lw || 0.45) * ppm);
        if (sh.railing) ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (sh.kind === 'poly') {
        if (!sh.pts?.length) continue;
        const tracePoly = (dx, dy) => {
          ctx.beginPath();
          sh.pts.forEach(([px, py], i) => {
            const x = ox + px * ppm + dx;
            const y = oy + py * ppm + dy;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.closePath();
        };
        if (sh.shadow) {
          tracePoly(5, 6);
          ctx.fillStyle = 'rgba(0,0,0,0.4)';
          ctx.fill();
        }
        tracePoly(0, 0);
        fillArchitectural(isNight ? sh.fillNight : sh.fillDay, sh.surface === 'cliff' ? cliffPat : null);
        if (sh.tileGrid) {
          tracePoly(0, 0);
          this.drawTileLinesClipped(ctx, ox, oy, ppm, 2);
        }
        if (sh.stroke && sh.stroke !== 'none') {
          tracePoly(0, 0);
          ctx.strokeStyle = sh.stroke;
          ctx.lineWidth = Math.max(1.3, (sh.lw || 0.45) * ppm);
          if (sh.railing) ctx.setLineDash([5, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      } else if (sh.kind === 'spokes') {
        ctx.strokeStyle = sh.color;
        ctx.lineWidth = 1.2;
        for (let i = 0; i < sh.count; i++) {
          const a = (i * Math.PI * 2) / sh.count;
          ctx.beginPath();
          ctx.moveTo(ox + sh.cx * ppm, oy + sh.cy * ppm);
          ctx.lineTo(ox + (sh.cx + Math.cos(a) * sh.r) * ppm, oy + (sh.cy + Math.sin(a) * sh.r) * ppm);
          ctx.stroke();
        }
      }
    }
  }

  drawWalls(ctx, ox, oy, ppm, walls, isNight) {
    if (!walls.length) return;
    ctx.save();
    ctx.lineCap = 'round';
    for (const w of walls) {
      if (w.x1 === w.x2 && w.y1 === w.y2) continue;
      ctx.strokeStyle = 'rgba(0,0,0,0.52)';
      ctx.lineWidth = Math.max(4, 0.56 * ppm);
      ctx.beginPath();
      ctx.moveTo(ox + w.x1 * ppm + 1.5, oy + w.y1 * ppm + 2);
      ctx.lineTo(ox + w.x2 * ppm + 1.5, oy + w.y2 * ppm + 2);
      ctx.stroke();

      ctx.strokeStyle = isNight ? '#5eead4' : '#cbd5e1';
      ctx.lineWidth = Math.max(2.6, 0.36 * ppm);
      ctx.beginPath();
      ctx.moveTo(ox + w.x1 * ppm, oy + w.y1 * ppm);
      ctx.lineTo(ox + w.x2 * ppm, oy + w.y2 * ppm);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawDoors(ctx, ox, oy, ppm, doors, isNight) {
    if (!doors.length) return;
    ctx.save();
    for (const d of doors) {
      const px = ox + d.x * ppm;
      const py = oy + d.y * ppm;
      const len = (d.w || 3) * ppm;
      ctx.fillStyle = isNight ? '#0e3c4a' : '#244e5a';
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 1.6;
      if (d.horiz) {
        ctx.fillRect(px - len / 2, py - 4, len, 8);
        ctx.strokeRect(px - len / 2, py - 4, len, 8);
      } else {
        ctx.fillRect(px - 4, py - len / 2, 8, len);
        ctx.strokeRect(px - 4, py - len / 2, 8, len);
      }
      if (d.label && ppm > 8) {
        ctx.font = '700 8.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#a5f3fc';
        ctx.fillText(d.label, px, py + (d.horiz ? -10 : -len / 2 - 8));
      }
    }
    ctx.restore();
  }

  drawLifts(ctx, ox, oy, ppm, lifts, isNight, timeSec) {
    if (!lifts.length) return;
    const pulse = 0.8 + 0.2 * Math.sin(timeSec * 3.0);
    ctx.save();
    for (const lf of lifts) {
      const px = ox + lf.x * ppm;
      const py = oy + lf.y * ppm;
      const r = Math.max(10, (lf.r || 1.7) * ppm);
      ctx.fillStyle = isNight ? 'rgba(212, 168, 83, 0.22)' : 'rgba(212, 168, 83, 0.26)';
      ctx.strokeStyle = `rgba(245, 223, 170, ${0.72 * pulse})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(px - r, py - r, r * 2, r * 2, r * 0.35);
      ctx.fill();
      ctx.stroke();

      ctx.font = `700 ${Math.max(10, Math.round(r * 0.72))}px "Inter", sans-serif`;
      ctx.fillStyle = '#f5dfaa';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⇅', px, py + 0.5);

      if (lf.label && ppm > 7) {
        ctx.font = '700 8.5px "JetBrains Mono", monospace';
        ctx.fillStyle = '#f5dfaa';
        ctx.fillText(lf.label.replace('⇅ ', ''), px, py + r + 8);
      }
    }
    ctx.restore();
  }

  drawFloorLabels(ctx, ox, oy, ppm, labels, isNight) {
    if (!labels.length || ppm < 6.5) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const lb of labels) {
      const px = ox + lb.x * ppm;
      const py = oy + lb.y * ppm;
      ctx.font = lb.muted ? 'italic 600 9.5px "Inter", sans-serif' : '700 10px "Cinzel", Georgia, serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(4, 9, 15, 0.72)';
      ctx.strokeText(lb.text, px, py);
      ctx.fillStyle = lb.muted
        ? 'rgba(203, 213, 225, 0.52)'
        : isNight
          ? 'rgba(186, 230, 253, 0.72)'
          : 'rgba(235, 230, 218, 0.74)';
      ctx.fillText(lb.text, px, py);
    }
    ctx.restore();
  }

  drawProps(ctx, ox, oy, ppm, floor, isNight, timeSec) {
    const hasAtlas = !!this.artAssets?.structuresAtlas;
    const isMutationBiome = (floor.biome || '') === 'mutation';
    for (const p of floor.props || []) {
      const px = ox + p.x * ppm;
      const py = oy + p.y * ppm;
      if (p.kind === 'tree') {
        const r = p.r * ppm;
        const hash = Math.abs(Math.round(p.x * 7 + p.y * 13));
        const treeKey = isMutationBiome
          ? 'vtt_tree_crimson'
          : hash % 3 === 0
            ? 'vtt_tree'
            : hash % 3 === 1
              ? 'vtt_tree_prism'
              : 'vtt_tree_umbrella';
        if (isNight) {
          const pulse = 0.62 + 0.38 * Math.sin(timeSec * 1.6 + p.x * 0.7);
          const col = isMutationBiome ? '232, 92, 168' : hash % 3 === 1 ? '78, 238, 224' : '64, 218, 214';
          const hg = ctx.createRadialGradient(px, py, r * 0.1, px, py, r * 1.75);
          hg.addColorStop(0, `rgba(${col}, ${(0.34 * pulse).toFixed(2)})`);
          hg.addColorStop(1, `rgba(${col}, 0)`);
          ctx.fillStyle = hg;
          ctx.beginPath();
          ctx.arc(px, py, r * 1.75, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(0,0,0,0.36)';
        ctx.beginPath();
        ctx.arc(px + r * 0.22, py + r * 0.26, r * 0.96, 0, Math.PI * 2);
        ctx.fill();
        if (hasAtlas) {
          const sz = r * 2.55;
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(((p.x * 1.37 + p.y * 0.91) % 6.283));
          drawAtlasSprite(ctx, this.artAssets, treeKey, isNight, -sz * 0.5, -sz * 0.5, sz, sz);
          ctx.restore();
        } else {
          // 3-пелюсткова крона
          for (const [dx, dy, sr, col] of [
            [-0.22, -0.18, 0.72, isNight ? '#155447' : '#286e4d'],
            [0.26, -0.1, 0.68, isNight ? '#124a40' : '#225e44'],
            [0, 0.22, 0.74, isNight ? '#0e3c36' : '#1b4f3a'],
          ]) {
            ctx.fillStyle = col;
            ctx.beginPath();
            ctx.arc(px + dx * r, py + dy * r, sr * r, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = isNight ? '#217c69' : '#3d9868';
          ctx.beginPath();
          ctx.arc(px - r * 0.16, py - r * 0.18, r * 0.45, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (p.kind === 'mushroom_giant') {
        const r = p.r * ppm;
        if (isNight) {
          const pulse = 0.62 + 0.38 * Math.sin(timeSec * 1.5 + p.x * 0.9);
          const hg = ctx.createRadialGradient(px, py, r * 0.1, px, py, r * 1.8);
          hg.addColorStop(0, `rgba(116, 224, 248, ${(0.38 * pulse).toFixed(2)})`);
          hg.addColorStop(1, 'rgba(116, 224, 248, 0)');
          ctx.fillStyle = hg;
          ctx.beginPath();
          ctx.arc(px, py, r * 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(0,0,0,0.38)';
        ctx.beginPath();
        ctx.arc(px + r * 0.18, py + r * 0.22, r * 0.96, 0, Math.PI * 2);
        ctx.fill();
        if (hasAtlas) {
          const sz = r * 2.55;
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(((p.x * 2.13 - p.y * 0.77) % 6.283));
          drawAtlasSprite(ctx, this.artAssets, 'vtt_mushroom', isNight, -sz * 0.5, -sz * 0.5, sz, sz);
          ctx.restore();
        } else {
          const mg = ctx.createRadialGradient(px - r * 0.2, py - r * 0.2, r * 0.1, px, py, r);
          mg.addColorStop(0, isNight ? '#99f6e4' : '#a7f3d0');
          mg.addColorStop(0.65, isNight ? '#2ea8a4' : '#409890');
          mg.addColorStop(1, '#1a4c56');
          ctx.fillStyle = mg;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(204, 251, 241, 0.5)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      } else if (p.kind === 'crystal_cluster') {
        const r = p.r * ppm;
        const pulse = 0.8 + 0.2 * Math.sin(timeSec * 3.0 + p.x);
        for (const [dx, dy, ang, s] of [[0, -0.15, -0.2, 1], [-0.38, 0.2, -0.8, 0.72], [0.4, 0.18, 0.75, 0.76]]) {
          ctx.save();
          ctx.translate(px + dx * r, py + dy * r);
          ctx.rotate(ang);
          ctx.fillStyle = `rgba(52, 211, 153, ${pulse.toFixed(2)})`;
          ctx.strokeStyle = '#d1fae5';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(0, -r * 0.65 * s);
          ctx.lineTo(r * 0.25 * s, 0);
          ctx.lineTo(0, r * 0.35 * s);
          ctx.lineTo(-r * 0.25 * s, 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      } else if (p.kind === 'beacon_core') {
        const r = p.r * ppm;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(timeSec * 0.45);
        const bg = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 3.2);
        bg.addColorStop(0, 'rgba(103, 232, 249, 0.55)');
        bg.addColorStop(1, 'rgba(103, 232, 249, 0)');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.moveTo(0, 0); ctx.arc(0, 0, r * 3.2, -0.24, 0.24); ctx.closePath(); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(0, 0); ctx.arc(0, 0, r * 3.2, Math.PI - 0.24, Math.PI + 0.24); ctx.closePath(); ctx.fill();
        ctx.restore();
        ctx.fillStyle = '#a5f3fc';
        ctx.strokeStyle = '#f5dfaa';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, r * 0.72, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (p.kind === 'stela_obelisk') {
        const r = p.r * ppm;
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath();
        ctx.moveTo(px, py - r * 0.4); ctx.lineTo(px + r * 1.4, py + r * 1.1); ctx.lineTo(px + r * 0.9, py + r * 1.3); ctx.lineTo(px - r * 0.2, py + r * 0.2); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#67e8f9';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(px, py - r); ctx.lineTo(px + r * 0.62, py); ctx.lineTo(px, py + r); ctx.lineTo(px - r * 0.62, py); ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (p.kind === 'automaton') {
        const r = p.r * ppm;
        ctx.fillStyle = '#3f3f46';
        ctx.strokeStyle = '#eab308';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(px, py, r * 0.85, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#d97706';
        ctx.beginPath();
        ctx.arc(px, py, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'holo_table') {
        const r = p.r * ppm;
        ctx.fillStyle = '#142632';
        ctx.strokeStyle = '#67e8f9';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = 'rgba(103,232,249,0.5)';
        ctx.beginPath();
        ctx.arc(px, py, r * 0.56, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'root_mass') {
        const r = p.r * ppm;
        ctx.save();
        ctx.translate(px, py);
        ctx.lineCap = 'round';
        const branches = [
          [[-0.95, -0.35], [-0.25, -0.1], [0.22, 0.2], [0.92, 0.55], 0.26],
          [[-0.7, 0.55], [-0.15, 0.15], [0.35, -0.25], [0.85, -0.62], 0.22],
          [[-0.1, -0.92], [0.05, -0.25], [-0.22, 0.3], [-0.38, 0.88], 0.18],
          [[0.38, 0.85], [0.18, 0.35], [0.55, 0.12], [0.88, 0.1], 0.14],
        ];
        // Тінь під корінням
        ctx.strokeStyle = 'rgba(0,0,0,0.42)';
        for (const [p0, c1, c2, p1, w] of branches) {
          ctx.lineWidth = Math.max(2, r * w);
          ctx.beginPath();
          ctx.moveTo(p0[0] * r + 2, p0[1] * r + 3);
          ctx.bezierCurveTo(c1[0] * r + 2, c1[1] * r + 3, c2[0] * r + 2, c2[1] * r + 3, p1[0] * r + 2, p1[1] * r + 3);
          ctx.stroke();
        }
        // Основна кора + світлі волокна
        for (const [p0, c1, c2, p1, w] of branches) {
          ctx.strokeStyle = '#3b2c22';
          ctx.lineWidth = Math.max(2, r * w);
          ctx.beginPath();
          ctx.moveTo(p0[0] * r, p0[1] * r);
          ctx.bezierCurveTo(c1[0] * r, c1[1] * r, c2[0] * r, c2[1] * r, p1[0] * r, p1[1] * r);
          ctx.stroke();

          ctx.strokeStyle = '#6c5340';
          ctx.lineWidth = Math.max(1, r * w * 0.34);
          ctx.beginPath();
          ctx.moveTo(p0[0] * r - 1, p0[1] * r - 1);
          ctx.bezierCurveTo(c1[0] * r - 1, c1[1] * r - 1, c2[0] * r - 1, c2[1] * r - 1, p1[0] * r - 1, p1[1] * r - 1);
          ctx.stroke();
        }
        // Плями моху на вузлі
        ctx.fillStyle = isNight ? 'rgba(34, 128, 92, 0.7)' : 'rgba(58, 138, 86, 0.78)';
        ctx.beginPath();
        ctx.arc(-r * 0.08, r * 0.04, r * 0.28, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (p.kind === 'rubble') {
        const r = p.r * ppm;
        ctx.fillStyle = '#4a5256';
        ctx.strokeStyle = '#1f262a';
        ctx.lineWidth = 1;
        for (const [dx, dy, sr] of [[-0.4, -0.2, 0.42], [0.35, -0.25, 0.34], [0.1, 0.36, 0.4], [-0.25, 0.35, 0.28]]) {
          ctx.beginPath();
          ctx.arc(px + dx * r, py + dy * r, sr * r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else if (p.kind === 'bench') {
        const w = p.w * ppm;
        const h = p.h * ppm;
        ctx.fillStyle = '#475569';
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1;
        ctx.fillRect(px - w / 2, py - h / 2, w, h);
        ctx.strokeRect(px - w / 2, py - h / 2, w, h);
      } else if (p.kind === 'pillar') {
        const r = p.r * ppm;
        ctx.fillStyle = isNight ? '#1a232a' : '#4a5258';
        ctx.strokeStyle = '#d4a853';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3 - Math.PI / 6;
          if (i === 0) ctx.moveTo(px + Math.cos(a) * r, py + Math.sin(a) * r);
          else ctx.lineTo(px + Math.cos(a) * r, py + Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(212,168,83,0.45)';
        ctx.beginPath();
        ctx.arc(px, py, r * 0.28, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'turbine') {
        const r = p.r * ppm;
        ctx.fillStyle = '#1f2933';
        ctx.strokeStyle = '#67e8f9';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(timeSec * 0.45);
        ctx.strokeStyle = 'rgba(103,232,249,0.65)';
        ctx.lineWidth = 1.8;
        for (let i = 0; i < 4; i++) {
          ctx.rotate(Math.PI / 2);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(r * 0.78, 0);
          ctx.stroke();
        }
        ctx.restore();
      } else if (p.kind === 'planter') {
        const w = p.w * ppm;
        const h = p.h * ppm;
        ctx.fillStyle = isNight ? '#113a32' : '#266147';
        ctx.strokeStyle = '#7ac8b8';
        ctx.lineWidth = 1.3;
        ctx.fillRect(px - w / 2, py - h / 2, w, h);
        ctx.strokeRect(px - w / 2, py - h / 2, w, h);
        ctx.fillStyle = isNight ? '#5eead4' : '#86efac';
        for (let s = 0; s < 4; s++) {
          const sx = px - w * 0.34 + (s / 3) * w * 0.68;
          ctx.beginPath();
          ctx.arc(sx, py, Math.max(2, h * 0.16), 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (p.kind === 'cryo_pod') {
        const w = p.w * ppm;
        const h = p.h * ppm;
        ctx.fillStyle = '#18242e';
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.roundRect(px - w / 2, py - h / 2, w, h, Math.min(w, h) * 0.35);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(56,189,248,0.45)';
        ctx.fillRect(px - w * 0.25, py - h * 0.32, w * 0.5, h * 0.64);
      } else if (p.kind === 'crate' || p.kind === 'console') {
        const w = p.w * ppm;
        const h = p.h * ppm;
        ctx.fillStyle = p.kind === 'console' ? '#1c2b36' : '#4c463c';
        ctx.strokeStyle = p.kind === 'console' ? '#67e8f9' : 'rgba(235,230,218,0.4)';
        ctx.lineWidth = 1.3;
        ctx.fillRect(px - w / 2, py - h / 2, w, h);
        ctx.strokeRect(px - w / 2, py - h / 2, w, h);
        if (p.kind === 'console') {
          ctx.fillStyle = 'rgba(103,232,249,0.7)';
          ctx.fillRect(px - w * 0.32, py - h * 0.2, w * 0.64, h * 0.24);
        }
      } else if (p.kind === 'campfire') {
        const pulse = 0.85 + 0.15 * Math.sin(timeSec * 5.2);
        const r = p.r * ppm * pulse;
        const g = ctx.createRadialGradient(px, py, 2, px, py, r * 2.4);
        g.addColorStop(0, 'rgba(245, 180, 78, 0.85)');
        g.addColorStop(1, 'rgba(245, 180, 78, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, r * 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  drawSquareGrid(ctx, ox, oy, wM, hM, cellM, ppm, isNight) {
    const step = cellM * ppm;
    if (step < 8) return;
    ctx.strokeStyle = isNight ? 'rgba(125,211,252,0.12)' : 'rgba(235,230,218,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= wM + 0.001; x += cellM) {
      const sx = ox + x * ppm;
      ctx.moveTo(sx, oy);
      ctx.lineTo(sx, oy + hM * ppm);
    }
    for (let y = 0; y <= hM + 0.001; y += cellM) {
      const sy = oy + y * ppm;
      ctx.moveTo(ox, sy);
      ctx.lineTo(ox + wM * ppm, sy);
    }
    ctx.stroke();
  }

  drawHexGrid(ctx, ox, oy, wM, hM, cellM, ppm, isNight) {
    const r = cellM * 0.58 * ppm;
    if (r < 7) return;
    const dx = r * 1.5;
    const dy = r * Math.sqrt(3);
    const maxW = wM * ppm;
    const maxH = hM * ppm;
    ctx.strokeStyle = isNight ? 'rgba(125,211,252,0.13)' : 'rgba(235,230,218,0.13)';
    ctx.lineWidth = 1;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, maxW, maxH);
    ctx.clip();
    ctx.beginPath();
    let col = 0;
    for (let cx = 0; cx <= maxW + r; cx += dx, col++) {
      const yOff = (col % 2) * (dy * 0.5);
      for (let cy = -dy; cy <= maxH + dy; cy += dy) {
        const px = ox + cx;
        const py = oy + cy + yOff;
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          const vx = px + Math.cos(a) * r;
          const vy = py + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  drawRoomFog(ctx, ox, oy, ppm, rooms, isGM, isNight) {
    for (const rm of rooms || []) {
      if (rm.unlocked) continue;
      let cx = 0, cy = 0;
      ctx.beginPath();
      if (rm.circle) {
        cx = ox + rm.circle.cx * ppm;
        cy = oy + rm.circle.cy * ppm;
        ctx.arc(cx, cy, rm.circle.r * ppm, 0, Math.PI * 2);
      } else if (rm.poly?.length) {
        rm.poly.forEach(([px, py], i) => {
          const sx = ox + px * ppm;
          const sy = oy + py * ppm;
          cx += sx; cy += sy;
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.closePath();
        cx /= rm.poly.length;
        cy /= rm.poly.length;
      } else {
        const rx = ox + rm.x * ppm;
        const ry = oy + rm.y * ppm;
        const rw = rm.w * ppm;
        const rh = rm.h * ppm;
        cx = rx + rw / 2;
        cy = ry + rh / 2;
        ctx.rect(rx, ry, rw, rh);
      }

      ctx.fillStyle = isGM
        ? isNight ? 'rgba(10, 20, 30, 0.44)' : 'rgba(18, 28, 36, 0.48)'
        : 'rgba(6, 12, 18, 0.94)';
      ctx.fill();
      if (isGM) {
        ctx.strokeStyle = 'rgba(212,168,83,0.48)';
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '600 10.5px "Inter", sans-serif';
        ctx.fillStyle = '#e5c074';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`🔒 ${rm.name}`, cx, cy);
      }
    }
  }

  drawMeasureOverlay(ctx, viewW, viewH, camera, bp, m, accentColor = '#d4a853') {
    const a = this.worldToScreen(m.ax, m.ay, viewW, viewH, camera, bp);
    const b = this.worldToScreen(m.bx, m.by, viewW, viewH, camera, bp);
    const distM = Math.hypot(m.bx - m.ax, m.by - m.ay);
    if (distM < 0.05) return;
    const ppm = this.getPxPerMeter(viewW, viewH, camera, bp);

    ctx.save();
    if (m.mode === 'circle') {
      ctx.fillStyle = 'rgba(212,168,83,0.16)';
      ctx.strokeStyle = '#d4a853';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(a.x, a.y, distM * ppm, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (m.mode === 'cone') {
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const halfSpread = Math.PI / 6;
      ctx.fillStyle = 'rgba(217,108,90,0.18)';
      ctx.strokeStyle = '#d96c5a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.arc(a.x, a.y, distM * ppm, ang - halfSpread, ang + halfSpread);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2 - 12;
    const cells = (distM / (bp.cellSizeM || 1.5)).toFixed(1);
    const label = `${accentColor === '#34d399' ? '→ ' : ''}${distM.toFixed(1)} м (${cells} кл.)`;
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(7, 14, 21, 0.9)';
    ctx.beginPath();
    ctx.roundRect(mx - 64, my - 10, 128, 19, 9);
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = accentColor;
    ctx.fillText(label, mx, my + 2.5);
    ctx.restore();
  }

  drawTokens(ctx, viewW, viewH, camera, bp, ppm, tokens, selectedId, activeCharId, isGM, role) {
    for (const tk of tokens || []) {
      const p = this.worldToScreen(tk.x, tk.y, viewW, viewH, camera, bp);
      const r = Math.max(11, (tk.sizeM || 1.3) * 0.5 * ppm);
      const isSelected = tk.id === selectedId;
      const isFriendly = tk.kind === 'player';
      const isMovableByMe = isGM || isFriendly;

      ctx.save();
      if (isSelected || (role !== 'gm' && isFriendly)) {
        ctx.strokeStyle = isSelected ? '#ebe6da' : 'rgba(52,211,153,0.75)';
        ctx.lineWidth = isSelected ? 2.4 : 1.6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 4, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.arc(p.x + 2, p.y + 3, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = tk.color || '#34d399';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.lineWidth = isMovableByMe ? 2 : 1.5;
      ctx.strokeStyle = isMovableByMe ? '#09121a' : '#2a1a1a';
      ctx.stroke();

      const initials = (tk.name || '?').trim().slice(0, 2).toUpperCase();
      ctx.font = `700 ${Math.max(10, Math.round(r * 0.72))}px "Inter", sans-serif`;
      ctx.fillStyle = '#071018';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initials, p.x, p.y + 0.5);

      const maxHp = Math.max(1, Number(tk.maxHp ?? 100));
      const hp = Math.max(0, Math.min(maxHp, Number(tk.hp ?? maxHp)));
      const bw = Math.max(26, r * 2.2);
      const bh = 4;
      const bx = p.x - bw / 2;
      const by = p.y - r - 9;
      ctx.fillStyle = 'rgba(4,9,15,0.85)';
      ctx.fillRect(bx, by, bw, bh);
      const ratio = hp / maxHp;
      ctx.fillStyle = ratio > 0.5 ? '#34d399' : ratio > 0.25 ? '#d4a853' : '#d96c5a';
      ctx.fillRect(bx, by, bw * ratio, bh);

      ctx.font = '600 10.5px "Inter", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(4,9,15,0.92)';
      ctx.strokeText(tk.name, p.x, p.y + r + 11);
      ctx.fillStyle = tk.kind === 'enemy' ? '#f5b7aa' : '#ebe6da';
      ctx.fillText(tk.name, p.x, p.y + r + 11);
      ctx.restore();
    }
  }

  hitTestToken(wx, wy, viewW, viewH, camera, bp, tokens, activeFloorId) {
    const ppm = this.getPxPerMeter(viewW, viewH, camera, bp);
    for (let i = tokens.length - 1; i >= 0; i--) {
      const tk = tokens[i];
      if (activeFloorId && tk.floorId && tk.floorId !== activeFloorId) continue;
      const hitR = Math.max(1.0, (tk.sizeM || 1.3) * 0.58, 15 / ppm);
      if (Math.hypot(wx - tk.x, wy - tk.y) <= hitR) return tk;
    }
    return null;
  }
}
