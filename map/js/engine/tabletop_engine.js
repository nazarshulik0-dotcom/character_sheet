/**
 * ЕНТРОПІЯ — Єдиний Тактичний Стіл VTT (Рівень 3, v2.1)
 *  - Багаторівневі архітектурні Blueprint-и (2–4 яруси/поверхи на великі споруди).
 *  - Деталізовані елементи: подвійні стіни, шлюзи, ⇅ ліфти/сходи, перила містків, підписи зон.
 *  - Ефект висоти (ghostBelow) на верхніх поверхах та містках крон.
 *  - Вільне перетягування дружніх фішок гравцем із живою лінійкою переміщення.
 *  - Перемикач сітки: Квадратна / Гексагональна / Без сітки + власна battlemap-підкладка.
 *  - Канонічний 2D-рушій кристалічних кубиків «Вітрувій» (1× +2, 2× +1, 3× 0).
 */

export const VITRUVIA_STATS = [
  { id: 'health', name: "Здоров'я", icon: '♥' },
  { id: 'attention', name: 'Уважність', icon: '◉' },
  { id: 'combat', name: 'Битва', icon: '⚔' },
  { id: 'agility', name: 'Спритність', icon: '◈' },
  { id: 'thinking', name: 'Мислення', icon: '◆' },
  { id: 'social', name: 'Спілкування', icon: '◎' },
];

const DIE_FACES = [
  { points: 2, mode: 'full' },
  { points: 1, mode: 'half' },
  { points: 1, mode: 'half' },
  { points: 0, mode: 'empty' },
  { points: 0, mode: 'empty' },
  { points: 0, mode: 'empty' },
];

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
      idx = buf[0] % DIE_FACES.length;
    } else {
      idx = Math.floor(Math.random() * DIE_FACES.length);
    }
    const f = DIE_FACES[idx];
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
 * Генерує багаторівневий архітектурний план (Blueprint) у метрах відповідно до споруди на карті.
 * Поверхи відсортовані зверху вниз (найвищий ярус перший у списку).
 */
export function buildStructureBlueprint(structure) {
  const type = structure?.blueprintType || 'forest_glade';
  const title = structure?.title || 'Тактична сцена';

  if (type === 'biodome_mega') {
    return {
      title,
      archetype: 'Мега-Біокупол (4 яруси)',
      widthM: 56,
      heightM: 56,
      cellSizeM: 2,
      defaultGrid: 'hex',
      defaultFloorId: 'f1',
      spawnPoints: [
        { x: 25.5, y: 49.5 },
        { x: 28, y: 50 },
        { x: 30.5, y: 49.5 },
        { x: 28, y: 47.5 },
      ],
      floors: [
        {
          id: 'f3',
          levelLabel: 'Ярус 3',
          elevationM: '+48 м',
          name: 'Обсерваторія Клімат-Ядра',
          ghostBelow: true,
          rooms: [
            { id: 'f3_core', name: 'Зенітне Клімат-Ядро', x: 16, y: 16, w: 24, h: 24, unlocked: true },
            { id: 'f3_vents', name: 'Сонячні Жалюзі (ПН/ПД)', x: 20, y: 4, w: 16, h: 12, unlocked: false },
          ],
          shapes: [
            { kind: 'circle', cx: 28, cy: 28, r: 12.5, fillDay: 'rgba(30,52,58,0.92)', fillNight: 'rgba(11,24,32,0.94)', stroke: '#d4a853', lw: 0.7 },
            { kind: 'ring', cx: 28, cy: 28, rOuter: 18.5, rInner: 15.2, fillDay: 'rgba(42,60,64,0.88)', fillNight: 'rgba(18,28,36,0.9)', stroke: '#67e8f9', lw: 0.35, railing: true },
            { kind: 'rect', x: 26, y: 9.5, w: 4, h: 6.5, fillDay: '#35484e', fillNight: '#17262e', stroke: '#93c5fd', lw: 0.3, railing: true },
            { kind: 'rect', x: 26, y: 40, w: 4, h: 6.5, fillDay: '#35484e', fillNight: '#17262e', stroke: '#93c5fd', lw: 0.3, railing: true },
            { kind: 'rect', x: 9.5, y: 26, w: 6.5, h: 4, fillDay: '#35484e', fillNight: '#17262e', stroke: '#93c5fd', lw: 0.3, railing: true },
            { kind: 'rect', x: 40, y: 26, w: 6.5, h: 4, fillDay: '#35484e', fillNight: '#17262e', stroke: '#93c5fd', lw: 0.3, railing: true },
            { kind: 'circle', cx: 28, cy: 28, r: 4.5, fillDay: '#1e5062', fillNight: '#0e4258', stroke: '#67e8f9', lw: 0.5 },
          ],
          walls: [
            { x1: 15.5, y1: 15.5, x2: 15.5, y2: 15.5 },
          ],
          doors: [
            { x: 28, y: 15.6, w: 3.2, horiz: true, label: 'МІСТ ПН' },
            { x: 28, y: 40.4, w: 3.2, horiz: true, label: 'МІСТ ПД' },
          ],
          lifts: [{ x: 28, y: 21.2, r: 1.9, label: '⇅ ЛІФТ' }],
          props: [
            { kind: 'console', x: 24, y: 28, w: 2.8, h: 1.4 },
            { kind: 'console', x: 32, y: 28, w: 2.8, h: 1.4 },
            { kind: 'turbine', x: 28, y: 10.5, r: 2.0 },
            { kind: 'turbine', x: 28, y: 45.5, r: 2.0 },
            { kind: 'turbine', x: 10.5, y: 28, r: 2.0 },
            { kind: 'turbine', x: 45.5, y: 28, r: 2.0 },
          ],
          labels: [
            { x: 28, y: 28, text: 'КЛІМАТ-ЯДРО' },
            { x: 28, y: 6.8, text: 'СОНЯЧНІ ЖАЛЮЗІ' },
            { x: 28, y: 49.2, text: 'ПІВДЕННИЙ ЖАЛЮЗІ' },
            { x: 11.5, y: 22.8, text: 'БЕЗОДНЯ КУПОЛА (−48м)', muted: true },
          ],
        },
        {
          id: 'f2',
          levelLabel: 'Ярус 2',
          elevationM: '+24 м',
          name: 'Підвісні Містки Крони',
          ghostBelow: true,
          rooms: [
            { id: 'f2_ring', name: 'Кільцеві Містки', x: 6, y: 6, w: 44, h: 44, unlocked: true },
            { id: 'f2_east_breach', name: 'Пролом у Склі (Схід)', x: 42, y: 16, w: 12, h: 20, unlocked: false },
          ],
          shapes: [
            { kind: 'ring', cx: 28, cy: 28, rOuter: 20.5, rInner: 16.5, fillDay: 'rgba(42,66,62,0.9)', fillNight: 'rgba(18,32,36,0.92)', stroke: '#7dd3fc', lw: 0.35, railing: true },
            { kind: 'rect', x: 26, y: 8.5, w: 4, h: 39, fillDay: 'rgba(48,68,66,0.9)', fillNight: 'rgba(20,34,38,0.9)', stroke: '#a5f3fc', lw: 0.25, railing: true },
            { kind: 'rect', x: 8.5, y: 26, w: 39, h: 4, fillDay: 'rgba(48,68,66,0.9)', fillNight: 'rgba(20,34,38,0.9)', stroke: '#a5f3fc', lw: 0.25, railing: true },
            { kind: 'circle', cx: 28, cy: 28, r: 6.2, fillDay: '#2c4840', fillNight: '#12282a', stroke: '#34d399', lw: 0.45 },
            { kind: 'circle', cx: 12, cy: 17, r: 3.8, fillDay: '#263a3e', fillNight: '#132128', stroke: '#6cb8a6', lw: 0.4 },
            { kind: 'circle', cx: 44, cy: 18, r: 4.1, fillDay: '#353e3e', fillNight: '#192226', stroke: '#d4a853', lw: 0.45 },
            { kind: 'circle', cx: 43, cy: 38, r: 3.6, fillDay: '#263a3e', fillNight: '#132128', stroke: '#6cb8a6', lw: 0.4 },
          ],
          walls: [],
          doors: [{ x: 43.2, y: 28, w: 3.2, horiz: false, label: 'КАПСУЛА' }],
          lifts: [
            { x: 28, y: 24.4, r: 1.9, label: '⇅ ЛІФТ' },
            { x: 28, y: 46.2, r: 1.7, label: '⇅ СХОДИ' },
          ],
          props: [
            { kind: 'tree', x: 18.5, y: 18.5, r: 3.1 },
            { kind: 'tree', x: 37.5, y: 19.5, r: 2.9 },
            { kind: 'tree', x: 19, y: 37.5, r: 2.8 },
            { kind: 'tree', x: 36.5, y: 36.5, r: 2.6 },
            { kind: 'cryo_pod', x: 11.2, y: 16.5, w: 1.5, h: 2.6 },
            { kind: 'cryo_pod', x: 13.0, y: 16.5, w: 1.5, h: 2.6 },
            { kind: 'console', x: 44.5, y: 17.5, w: 2.6, h: 1.4 },
          ],
          labels: [
            { x: 12, y: 11.6, text: 'ЛАБ. КРОНИ' },
            { x: 44, y: 12.2, text: 'ПРОЛОМ СКЛА' },
            { x: 43, y: 43.2, text: 'БОТАН. ПОСТ' },
            { x: 28, y: 31.8, text: 'ЦЕНТР. СТОВБУР' },
            { x: 17, y: 23.2, text: 'АТРІУМ ВНИЗУ (−24м)', muted: true },
          ],
        },
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '0 м',
          name: 'Головний Атріум та Шлюзи',
          ghostBelow: false,
          rooms: [
            { id: 'rm_south_gate', name: 'Південний Шлюз', x: 21, y: 42, w: 14, h: 12, unlocked: true },
            { id: 'rm_central_atrium', name: 'Центральний Атріум «Едем»', x: 14, y: 14, w: 28, h: 28, unlocked: true },
            { id: 'rm_west_grove', name: 'Західна Гідропоніка', x: 2, y: 15, w: 12, h: 26, unlocked: false },
            { id: 'rm_east_lab', name: 'Східний Сектор Культур', x: 42, y: 15, w: 12, h: 26, unlocked: false },
            { id: 'rm_north_core', name: 'Північний Шлюз та Пульт', x: 18, y: 2, w: 20, h: 12, unlocked: false },
          ],
          shapes: [
            { kind: 'circle', cx: 28, cy: 28, r: 25, fillDay: '#1c3b34', fillNight: '#0c2224', stroke: '#6cb8a6', lw: 1.0 },
            { kind: 'circle', cx: 28, cy: 28, r: 15.2, fillDay: '#224a40', fillNight: '#112e30', stroke: 'rgba(165,243,252,0.34)', lw: 0.45 },
            { kind: 'spokes', cx: 28, cy: 28, r: 25, count: 12, color: 'rgba(220,238,232,0.12)' },
            // Зручні кам'яні алеї-хрестовина
            { kind: 'rect', x: 25.5, y: 10, w: 5, h: 38, fillDay: '#2d3b3e', fillNight: '#162328', stroke: 'rgba(235,230,218,0.2)', lw: 0.2 },
            { kind: 'rect', x: 8, y: 25.5, w: 40, h: 5, fillDay: '#2d3b3e', fillNight: '#162328', stroke: 'rgba(235,230,218,0.2)', lw: 0.2 },
            // Шлюзові відсіки
            { kind: 'rect', x: 23.5, y: 46.5, w: 9, h: 7.5, fillDay: '#2c353a', fillNight: '#151c22', stroke: '#b8ccc6', lw: 0.55 },
            { kind: 'rect', x: 23.5, y: 2.5, w: 9, h: 7.5, fillDay: '#2d373d', fillNight: '#18222a', stroke: '#d4a853', lw: 0.5 },
            // Водний кільцевий канал навколо центрального дерева
            { kind: 'ring', cx: 28, cy: 28, rOuter: 6.4, rInner: 4.1, fillDay: '#287285', fillNight: '#124c62', stroke: '#67e8f9', lw: 0.35 },
            { kind: 'circle', cx: 28, cy: 28, r: 4.1, fillDay: '#2b473a', fillNight: '#112520', stroke: '#34d399', lw: 0.4 },
          ],
          walls: [
            { x1: 14, y1: 15, x2: 14, y2: 24.8 },
            { x1: 14, y1: 31.2, x2: 14, y2: 41 },
            { x1: 42, y1: 15, x2: 42, y2: 24.8 },
            { x1: 42, y1: 31.2, x2: 42, y2: 41 },
          ],
          doors: [
            { x: 28, y: 46.5, w: 4.2, horiz: true, label: 'ШЛЮЗ ПД' },
            { x: 28, y: 10.0, w: 4.2, horiz: true, label: 'ШЛЮЗ ПН' },
            { x: 14, y: 28, w: 4.0, horiz: false, label: 'ДВЕРІ' },
            { x: 42, y: 28, w: 4.0, horiz: false, label: 'ДВЕРІ' },
          ],
          lifts: [
            { x: 28, y: 24.4, r: 1.9, label: '⇅ ЛІФТ' },
            { x: 28, y: 49.5, r: 1.5, label: '⇅' },
          ],
          props: [
            { kind: 'tree', x: 19, y: 20, r: 2.3 },
            { kind: 'tree', x: 37, y: 20, r: 2.4 },
            { kind: 'tree', x: 19, y: 36, r: 2.2 },
            { kind: 'tree', x: 37, y: 36, r: 2.3 },
            { kind: 'planter', x: 8.8, y: 20.5, w: 4.4, h: 1.9 },
            { kind: 'planter', x: 8.8, y: 35.5, w: 4.4, h: 1.9 },
            { kind: 'cryo_pod', x: 46.2, y: 20, w: 1.6, h: 2.7 },
            { kind: 'cryo_pod', x: 48.2, y: 20, w: 1.6, h: 2.7 },
            { kind: 'cryo_pod', x: 46.2, y: 36, w: 1.6, h: 2.7 },
            { kind: 'cryo_pod', x: 48.2, y: 36, w: 1.6, h: 2.7 },
            { kind: 'console', x: 28, y: 5.8, w: 3.6, h: 1.5 },
          ],
          labels: [
            { x: 28, y: 28.4, text: 'АТРІУМ' },
            { x: 8.8, y: 28, text: 'ГІДРОПОНІКА' },
            { x: 47.2, y: 28, text: 'ЛАБОРАТОРІЯ' },
            { x: 28, y: 52.3, text: 'ВХІД / ШЛЮЗ' },
            { x: 28, y: 4.0, text: 'ПУЛЬТ СЕКТОРА' },
          ],
        },
        {
          id: 'f0',
          levelLabel: 'Ярус −1',
          elevationM: '−14 м',
          name: 'Корінний Колектор',
          ghostBelow: false,
          rooms: [
            { id: 'f0_cistern', name: 'Підземна Цистерна', x: 12, y: 12, w: 32, h: 32, unlocked: true },
            { id: 'f0_tunnel', name: 'Дренажний Тунель', x: 2, y: 22, w: 14, h: 12, unlocked: false },
          ],
          shapes: [
            { kind: 'circle', cx: 28, cy: 28, r: 21, fillDay: '#122830', fillNight: '#08141c', stroke: '#4ca4b8', lw: 0.7 },
            { kind: 'circle', cx: 28, cy: 28, r: 14.5, fillDay: '#194858', fillNight: '#0b3244', stroke: '#38bdf8', lw: 0.4 },
            { kind: 'circle', cx: 28, cy: 28, r: 5.2, fillDay: '#2c3436', fillNight: '#151c20', stroke: '#d4a853', lw: 0.45 },
            { kind: 'rect', x: 26, y: 10, w: 4, h: 36, fillDay: '#353e42', fillNight: '#182127', stroke: '#94a3b8', lw: 0.25, railing: true },
            { kind: 'rect', x: 10, y: 26, w: 36, h: 4, fillDay: '#353e42', fillNight: '#182127', stroke: '#94a3b8', lw: 0.25, railing: true },
            { kind: 'rect', x: 2, y: 24.5, w: 9, h: 7, fillDay: '#293034', fillNight: '#12181d', stroke: '#7c8a92', lw: 0.4 },
          ],
          walls: [],
          doors: [{ x: 11, y: 28, w: 3.4, horiz: false, label: 'ГЕРМОДВЕРІ' }],
          lifts: [{ x: 28, y: 24.4, r: 1.9, label: '⇅ ЛІФТ' }],
          props: [
            { kind: 'turbine', x: 18, y: 18, r: 2.3 },
            { kind: 'turbine', x: 38, y: 18, r: 2.3 },
            { kind: 'turbine', x: 18, y: 38, r: 2.3 },
            { kind: 'turbine', x: 38, y: 38, r: 2.3 },
            { kind: 'console', x: 28, y: 29.8, w: 2.6, h: 1.2 },
          ],
          labels: [
            { x: 28, y: 12.6, text: 'БІО-ЦИСТЕРНА' },
            { x: 6.4, y: 28, text: 'ТУНЕЛЬ' },
            { x: 28, y: 42.5, text: 'НАСОСНИЙ ЯРУС' },
          ],
        },
      ],
    };
  }

  if (type === 'beacon_plaza') {
    return {
      title,
      archetype: 'Вежа Маяка (4 поверхи)',
      widthM: 44,
      heightM: 44,
      cellSizeM: 2,
      defaultGrid: 'square',
      defaultFloorId: 'f1',
      spawnPoints: [
        { x: 19.5, y: 35.5 },
        { x: 22, y: 36 },
        { x: 24.5, y: 35.5 },
      ],
      floors: [
        {
          id: 'f4',
          levelLabel: 'Поверх 4',
          elevationM: '+60 м',
          name: 'Резонатор Маяка',
          ghostBelow: true,
          rooms: [{ id: 'f4_top', name: 'Вершина Шпиля', x: 10, y: 10, w: 24, h: 24, unlocked: true }],
          shapes: [
            { kind: 'circle', cx: 22, cy: 22, r: 10.5, fillDay: '#203b48', fillNight: '#0c2636', stroke: '#67e8f9', lw: 0.7 },
            { kind: 'hex', cx: 22, cy: 22, r: 6.2, fillDay: '#1e4e62', fillNight: '#0e3c52', stroke: '#d4a853', lw: 0.55 },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 22, y: 28.5, r: 1.7, label: '⇅ ЛІФТ' }],
          props: [
            { kind: 'pillar', x: 16, y: 16, r: 1.1 },
            { kind: 'pillar', x: 28, y: 16, r: 1.1 },
            { kind: 'pillar', x: 16, y: 28, r: 1.1 },
            { kind: 'pillar', x: 28, y: 28, r: 1.1 },
            { kind: 'console', x: 22, y: 22, w: 3.0, h: 3.0 },
          ],
          labels: [{ x: 22, y: 14.5, text: 'ЯДРО МАЯКА' }, { x: 22, y: 34.5, text: 'ОБРИВ (+60 м)', muted: true }],
        },
        {
          id: 'f3',
          levelLabel: 'Поверх 3',
          elevationM: '+36 м',
          name: 'Галерея Архангела',
          ghostBelow: true,
          rooms: [
            { id: 'f3_arch', name: 'Архів Сигналів', x: 10, y: 10, w: 24, h: 24, unlocked: true },
          ],
          shapes: [
            { kind: 'hex', cx: 22, cy: 22, r: 13.5, fillDay: '#2b3e46', fillNight: '#122029', stroke: '#d4a853', lw: 0.6 },
            { kind: 'circle', cx: 22, cy: 22, r: 5.5, fillDay: '#1c3440', fillNight: '#0b1e28', stroke: '#67e8f9', lw: 0.35 },
          ],
          walls: [],
          doors: [{ x: 22, y: 33.6, w: 3.2, horiz: true, label: 'БАЛКОН' }],
          lifts: [{ x: 22, y: 28.5, r: 1.7, label: '⇅ ЛІФТ' }],
          props: [
            { kind: 'console', x: 16, y: 22, w: 2.4, h: 1.3 },
            { kind: 'console', x: 28, y: 22, w: 2.4, h: 1.3 },
            { kind: 'cryo_pod', x: 22, y: 12.8, w: 2.2, h: 1.5 },
          ],
          labels: [{ x: 22, y: 22, text: 'ГАЛЕРЕЯ І' }, { x: 22, y: 10.6, text: 'АРХІВ РАФАЇЛЯ' }],
        },
        {
          id: 'f2',
          levelLabel: 'Поверх 2',
          elevationM: '+18 м',
          name: 'Зала Енергоконтурів',
          ghostBelow: true,
          rooms: [
            { id: 'f2_power', name: 'Турбінна Палата', x: 8, y: 8, w: 28, h: 28, unlocked: true },
          ],
          shapes: [
            { kind: 'circle', cx: 22, cy: 22, r: 14.5, fillDay: '#2c373d', fillNight: '#131d24', stroke: '#67e8f9', lw: 0.55 },
            { kind: 'spokes', cx: 22, cy: 22, r: 14.5, count: 6, color: 'rgba(212,168,83,0.2)' },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 22, y: 29.0, r: 1.8, label: '⇅ ЛІФТ' }],
          props: [
            { kind: 'turbine', x: 14.5, y: 18, r: 2.2 },
            { kind: 'turbine', x: 29.5, y: 18, r: 2.2 },
            { kind: 'turbine', x: 22, y: 12, r: 2.0 },
            { kind: 'console', x: 22, y: 22, w: 2.8, h: 1.4 },
          ],
          labels: [{ x: 22, y: 25.4, text: 'ЕНЕРГОКОНТУРИ' }],
        },
        {
          id: 'f1',
          levelLabel: 'Поверх 1',
          elevationM: '0 м',
          name: 'Кругова Площа та Вхід',
          ghostBelow: false,
          rooms: [
            { id: 'rm_plaza', name: 'Кругова Площа', x: 4, y: 4, w: 36, h: 36, unlocked: true },
            { id: 'rm_spire', name: 'Фойє Вежі Маяка', x: 15, y: 15, w: 14, h: 14, unlocked: false },
          ],
          shapes: [
            { kind: 'rect', x: 0, y: 0, w: 44, h: 44, fillDay: '#213f36', fillNight: '#0b181d', stroke: 'none', lw: 0 },
            { kind: 'circle', cx: 22, cy: 22, r: 17.5, fillDay: '#394649', fillNight: '#172229', stroke: '#67e8f9', lw: 0.55 },
            { kind: 'spokes', cx: 22, cy: 22, r: 17.5, count: 8, color: 'rgba(103,232,249,0.2)' },
            { kind: 'circle', cx: 22, cy: 22, r: 7.4, fillDay: '#1e3a46', fillNight: '#0f2f3d', stroke: '#d4a853', lw: 0.7 },
          ],
          walls: [],
          doors: [{ x: 22, y: 29.4, w: 3.6, horiz: true, label: 'ШЛЮЗ ВЕЖІ' }],
          lifts: [{ x: 22, y: 25.4, r: 1.7, label: '⇅ ЛІФТ' }],
          props: [
            { kind: 'pillar', x: 11, y: 11, r: 1.3 },
            { kind: 'pillar', x: 33, y: 11, r: 1.3 },
            { kind: 'pillar', x: 11, y: 33, r: 1.3 },
            { kind: 'pillar', x: 33, y: 33, r: 1.3 },
            { kind: 'console', x: 22, y: 20.5, w: 2.8, h: 1.5 },
            { kind: 'tree', x: 5, y: 7, r: 2.3 },
            { kind: 'tree', x: 39, y: 37, r: 2.4 },
          ],
          labels: [{ x: 22, y: 33.4, text: 'КРУГОВА ПЛОЩА' }, { x: 22, y: 17.4, text: 'ВЕЖА' }],
        },
      ],
    };
  }

  if (type === 'ruin_orbital_ring' || type === 'ruin_hex_spire') {
    const isRing = type === 'ruin_orbital_ring';
    const sz = isRing ? 52 : 48;
    const mid = sz / 2;
    return {
      title,
      archetype: isRing ? 'Орбітальне Кільце (3 яруси)' : 'Гексагональні Шпилі (3 яруси)',
      widthM: sz,
      heightM: sz,
      cellSizeM: 2,
      defaultGrid: 'hex',
      defaultFloorId: 'f1',
      spawnPoints: [
        { x: mid - 2.5, y: sz - 9.5 },
        { x: mid, y: sz - 9.5 },
        { x: mid + 2.5, y: sz - 9.5 },
      ],
      floors: [
        {
          id: 'f2',
          levelLabel: 'Ярус 2',
          elevationM: '+16 м',
          name: isRing ? 'Титанова Дуга Огляду' : 'Верхній Шпиль',
          ghostBelow: true,
          rooms: [{ id: 'f2_arch', name: 'Верхній Ярус', x: 8, y: 8, w: sz - 16, h: sz - 16, unlocked: true }],
          shapes: isRing
            ? [
                { kind: 'ring', cx: mid, cy: mid, rOuter: 19.5, rInner: 14.5, fillDay: '#3d4347', fillNight: '#1d242a', stroke: '#d4a853', lw: 0.7, railing: true },
                { kind: 'rect', x: mid - 2.2, y: mid - 19, w: 4.4, h: 12, fillDay: '#373e42', fillNight: '#1a2026', stroke: '#d4a853', lw: 0.35, railing: true },
              ]
            : [
                { kind: 'hex', cx: mid, cy: mid, r: 9.5, fillDay: '#3d4347', fillNight: '#1d242a', stroke: '#d4a853', lw: 0.7 },
                { kind: 'rect', x: mid - 16, y: mid - 2, w: 32, h: 4, fillDay: '#383f44', fillNight: '#1a2026', stroke: '#9aa4a8', lw: 0.3, railing: true },
              ],
          walls: [],
          doors: [],
          lifts: [{ x: mid, y: isRing ? mid - 16.5 : mid + 5.2, r: 1.8, label: '⇅ СХОДИ' }],
          props: [
            { kind: 'console', x: mid, y: isRing ? mid - 17 : mid, w: 2.8, h: 1.5 },
            { kind: 'pillar', x: mid - 11, y: mid, r: 1.2 },
            { kind: 'pillar', x: mid + 11, y: mid, r: 1.2 },
          ],
          labels: [{ x: mid, y: mid + 1, text: isRing ? 'ПРУЖИНА ПРОВАЛУ (−16 м)' : 'ВЕРШИНА ШПИЛЯ', muted: isRing }],
        },
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '0 м',
          name: isRing ? 'Головна Галерея Кільця' : 'Головний Шестигранник',
          ghostBelow: false,
          rooms: [
            { id: 'rm_entry', name: 'Південний Шлюз', x: mid - 10, y: sz - 15, w: 20, h: 13, unlocked: true },
            { id: 'rm_main', name: isRing ? 'Галерея Кільця' : 'Шестигранна Зала', x: 6, y: 8, w: sz - 12, h: sz - 22, unlocked: true },
            { id: 'rm_core', name: 'Запечатане Ядро', x: mid - 8, y: mid - 8, w: 16, h: 16, unlocked: false },
          ],
          shapes: isRing
            ? [
                { kind: 'rect', x: 0, y: 0, w: sz, h: sz, fillDay: '#203330', fillNight: '#0c161b', stroke: 'none', lw: 0 },
                { kind: 'circle', cx: mid, cy: mid, r: 21, fillDay: 'rgba(54,60,64,0.9)', fillNight: 'rgba(22,28,34,0.92)', stroke: '#d4a853', lw: 1.1 },
                { kind: 'circle', cx: mid, cy: mid, r: 14, fillDay: '#283636', fillNight: '#111a20', stroke: 'rgba(212,168,83,0.45)', lw: 0.4 },
                { kind: 'hex', cx: mid, cy: mid, r: 8, fillDay: '#32393d', fillNight: '#1a2026', stroke: '#d4a853', lw: 0.55 },
              ]
            : [
                { kind: 'rect', x: 0, y: 0, w: sz, h: sz, fillDay: '#1b4754', fillNight: '#0a202b', stroke: 'none', lw: 0 },
                { kind: 'hex', cx: mid, cy: mid, r: 16, fillDay: '#394044', fillNight: '#1c2228', stroke: '#d4a853', lw: 0.75 },
                { kind: 'hex', cx: mid, cy: mid, r: 7.5, fillDay: '#2a3035', fillNight: '#13191e', stroke: 'rgba(212,168,83,0.5)', lw: 0.35 },
                { kind: 'rect', x: mid - 3.2, y: mid + 13, w: 6.4, h: 9, fillDay: '#464d52', fillNight: '#212930', stroke: '#9aa4a8', lw: 0.35, railing: true },
              ],
          walls: [],
          doors: [{ x: mid, y: mid + (isRing ? 8.0 : 12.8), w: 3.4, horiz: true, label: 'ШЛЮЗ' }],
          lifts: [{ x: mid, y: isRing ? mid - 16.5 : mid + 5.2, r: 1.8, label: '⇅ СХОДИ' }],
          props: [
            { kind: 'pillar', x: mid - 11, y: mid - 9, r: 1.4 },
            { kind: 'pillar', x: mid + 11, y: mid - 9, r: 1.4 },
            { kind: 'pillar', x: mid - 11, y: mid + 9, r: 1.4 },
            { kind: 'pillar', x: mid + 11, y: mid + 9, r: 1.4 },
            { kind: 'console', x: mid, y: mid, w: 3.2, h: 3.2 },
            { kind: 'tree', x: 7, y: 7, r: 2.5 },
            { kind: 'tree', x: sz - 7, y: sz - 8, r: 2.4 },
          ],
          labels: [
            { x: mid, y: mid - 4.4, text: 'ЯДРО ПРЕДТЕЧ' },
            { x: mid, y: sz - 5.2, text: 'ВХІД / МІСТ' },
          ],
        },
        {
          id: 'f0',
          levelLabel: 'Ярус −1',
          elevationM: '−12 м',
          name: 'Затоплений Склеп',
          ghostBelow: false,
          rooms: [{ id: 'f0_vault', name: 'Нижнє Сховище', x: 8, y: 8, w: sz - 16, h: sz - 16, unlocked: true }],
          shapes: [
            { kind: 'rect', x: 0, y: 0, w: sz, h: sz, fillDay: '#10242c', fillNight: '#061016', stroke: 'none', lw: 0 },
            { kind: 'hex', cx: mid, cy: mid, r: 14, fillDay: '#1d4454', fillNight: '#0d2e3d', stroke: '#d4a853', lw: 0.6 },
            { kind: 'rect', x: mid - 2.6, y: mid - 12, w: 5.2, h: 24, fillDay: '#353e42', fillNight: '#182127', stroke: '#9aa4a8', lw: 0.3, railing: true },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: mid, y: mid + 5.2, r: 1.8, label: '⇅ СХОДИ' }],
          props: [
            { kind: 'turbine', x: mid - 8, y: mid, r: 2.1 },
            { kind: 'turbine', x: mid + 8, y: mid, r: 2.1 },
            { kind: 'cryo_pod', x: mid, y: mid - 8, w: 2.8, h: 1.6 },
          ],
          labels: [{ x: mid, y: mid + 11.2, text: 'ЗАТОПЛЕНА КАМЕРА' }],
        },
      ],
    };
  }

  if (type === 'biodome_medium') {
    return {
      title,
      archetype: 'Біокупол / Оранжерея (3 яруси)',
      widthM: 36,
      heightM: 36,
      cellSizeM: 1.5,
      defaultGrid: 'square',
      defaultFloorId: 'f1',
      spawnPoints: [
        { x: 16.5, y: 31 },
        { x: 18.5, y: 31 },
        { x: 19.5, y: 29.5 },
      ],
      floors: [
        {
          id: 'f2',
          levelLabel: 'Ярус 2',
          elevationM: '+10 м',
          name: 'Кільцева Галерея',
          ghostBelow: true,
          rooms: [{ id: 'f2_gal', name: 'Балкон Оранжереї', x: 5, y: 5, w: 26, h: 24, unlocked: true }],
          shapes: [
            { kind: 'ring', cx: 18, cy: 17, rOuter: 13.5, rInner: 9.8, fillDay: 'rgba(42,66,62,0.9)', fillNight: 'rgba(18,32,36,0.92)', stroke: '#7ac8b8', lw: 0.4, railing: true },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 18, y: 6.2, r: 1.6, label: '⇅ СХОДИ' }],
          props: [
            { kind: 'console', x: 18, y: 28.4, w: 2.5, h: 1.2 },
            { kind: 'tree', x: 18, y: 17, r: 2.8 },
          ],
          labels: [{ x: 18, y: 22.8, text: 'АТРІУМ ВНИЗУ (−10 м)', muted: true }],
        },
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '0 м',
          name: 'Зала Оранжереї',
          ghostBelow: false,
          rooms: [
            { id: 'rm_airlock', name: 'Шлюз Входу', x: 13, y: 27, w: 10, h: 8, unlocked: true },
            { id: 'rm_dome', name: 'Зала Оранжереї', x: 4, y: 5, w: 28, h: 22, unlocked: true },
            { id: 'rm_pod', name: 'Секція Інкубаторів', x: 11, y: 1, w: 14, h: 8, unlocked: false },
          ],
          shapes: [
            { kind: 'circle', cx: 18, cy: 17, r: 14.5, fillDay: '#1e4238', fillNight: '#0c2325', stroke: '#7ac8b8', lw: 0.75 },
            { kind: 'circle', cx: 18, cy: 17, r: 4.0, fillDay: '#2d6878', fillNight: '#124658', stroke: '#67e8f9', lw: 0.3 },
            { kind: 'spokes', cx: 18, cy: 17, r: 14.5, count: 8, color: 'rgba(220,242,236,0.16)' },
            { kind: 'rect', x: 14.5, y: 28.5, w: 7, h: 5.5, fillDay: '#2e383d', fillNight: '#151e24', stroke: '#a9c4bd', lw: 0.45 },
          ],
          walls: [],
          doors: [{ x: 18, y: 28.5, w: 3.4, horiz: true, label: 'ШЛЮЗ' }],
          lifts: [{ x: 18, y: 6.2, r: 1.6, label: '⇅ СХОДИ' }],
          props: [
            { kind: 'planter', x: 10.5, y: 13, w: 4.2, h: 1.7 },
            { kind: 'planter', x: 25.5, y: 13, w: 4.2, h: 1.7 },
            { kind: 'planter', x: 10.5, y: 21, w: 4.2, h: 1.7 },
            { kind: 'planter', x: 25.5, y: 21, w: 4.2, h: 1.7 },
            { kind: 'tree', x: 18, y: 11.2, r: 1.8 },
            { kind: 'console', x: 18, y: 5.2, w: 2.6, h: 1.2 },
          ],
          labels: [{ x: 18, y: 17, text: 'БАСЕЙН' }, { x: 18, y: 31.8, text: 'ШЛЮЗ' }],
        },
        {
          id: 'f0',
          levelLabel: 'Ярус −1',
          elevationM: '−6 м',
          name: 'Технічний Підвал',
          ghostBelow: false,
          rooms: [{ id: 'f0_sub', name: 'Насосна', x: 7, y: 7, w: 22, h: 22, unlocked: true }],
          shapes: [
            { kind: 'circle', cx: 18, cy: 17, r: 11.5, fillDay: '#1e2c32', fillNight: '#0c161c', stroke: '#4ca4b8', lw: 0.6 },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 18, y: 6.8, r: 1.6, label: '⇅ СХОДИ' }],
          props: [
            { kind: 'turbine', x: 13, y: 17, r: 1.9 },
            { kind: 'turbine', x: 23, y: 17, r: 1.9 },
            { kind: 'crate', x: 18, y: 23, w: 2.0, h: 1.4 },
          ],
          labels: [{ x: 18, y: 17, text: 'ФІЛЬТРИ ТА НАСОСИ' }],
        },
      ],
    };
  }

  if (type === 'ruin_minor_vault') {
    return {
      title,
      archetype: 'Мала Руїна Предтеч (2 яруси)',
      widthM: 34,
      heightM: 34,
      cellSizeM: 1.5,
      defaultGrid: 'hex',
      defaultFloorId: 'f1',
      spawnPoints: [
        { x: 15.5, y: 28 },
        { x: 17, y: 28.5 },
        { x: 18.5, y: 28 },
      ],
      floors: [
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '0 м',
          name: 'Вхідний Портал',
          ghostBelow: false,
          rooms: [
            { id: 'rm_portal', name: 'Портал Руїни', x: 6, y: 6, w: 22, h: 22, unlocked: true },
          ],
          shapes: [
            { kind: 'rect', x: 0, y: 0, w: 34, h: 34, fillDay: '#242e30', fillNight: '#0d1418', stroke: 'none', lw: 0 },
            { kind: 'hex', cx: 17, cy: 17, r: 11.5, fillDay: '#394044', fillNight: '#1c2228', stroke: '#d4a853', lw: 0.7 },
            { kind: 'rect', x: 14, y: 24.5, w: 6, h: 8, fillDay: '#464d52', fillNight: '#212930', stroke: '#9aa4a8', lw: 0.35, railing: true },
          ],
          walls: [],
          doors: [{ x: 17, y: 24.6, w: 3.2, horiz: true, label: 'ДВЕРІ' }],
          lifts: [{ x: 17, y: 12.2, r: 1.6, label: '⇅ ЛЮК' }],
          props: [
            { kind: 'pillar', x: 11.5, y: 13.5, r: 1.1 },
            { kind: 'pillar', x: 22.5, y: 13.5, r: 1.1 },
            { kind: 'console', x: 17, y: 17, w: 2.6, h: 1.4 },
          ],
          labels: [{ x: 17, y: 20.8, text: 'ПОРТАЛ' }],
        },
        {
          id: 'f0',
          levelLabel: 'Ярус −1',
          elevationM: '−8 м',
          name: 'Підземний Склеп',
          ghostBelow: false,
          rooms: [{ id: 'rm_crypt', name: 'Камера Сховища', x: 8, y: 8, w: 18, h: 18, unlocked: true }],
          shapes: [
            { kind: 'hex', cx: 17, cy: 17, r: 9.2, fillDay: '#2a3035', fillNight: '#12181e', stroke: '#d4a853', lw: 0.65 },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 17, y: 12.2, r: 1.6, label: '⇅ ЛЮК' }],
          props: [
            { kind: 'cryo_pod', x: 13, y: 18, w: 1.6, h: 2.5 },
            { kind: 'cryo_pod', x: 21, y: 18, w: 1.6, h: 2.5 },
            { kind: 'crate', x: 17, y: 21.5, w: 2.0, h: 1.2 },
          ],
          labels: [{ x: 17, y: 16.5, text: 'СКЛЕП' }],
        },
      ],
    };
  }

  if (type === 'metro_estacada') {
    return {
      title,
      archetype: 'Естакада і Вагон (2 яруси)',
      widthM: 44,
      heightM: 28,
      cellSizeM: 1.5,
      defaultGrid: 'square',
      defaultFloorId: 'f1',
      spawnPoints: [
        { x: 18, y: 14 },
        { x: 21, y: 14 },
        { x: 24, y: 14 },
      ],
      floors: [
        {
          id: 'f1',
          levelLabel: 'Ярус 1',
          elevationM: '+9 м',
          name: 'Естакада та Вагон Метро',
          ghostBelow: true,
          rooms: [
            { id: 'rm_wagon', name: 'Інтерʼєр Вагона Метро', x: 8, y: 10.5, w: 28, h: 7, unlocked: true },
            { id: 'rm_rail_end', name: 'Зруйнований Край Моста', x: 34, y: 9, w: 9, h: 10, unlocked: false },
          ],
          shapes: [
            { kind: 'rect', x: 1, y: 9.0, w: 42, h: 10, fillDay: '#353c40', fillNight: '#1c2328', stroke: '#78848a', lw: 0.4, railing: true },
            { kind: 'rect', x: 9, y: 11.2, w: 26, h: 5.6, fillDay: '#464d52', fillNight: '#232c33', stroke: '#cbd5e1', lw: 0.5 },
            { kind: 'rect', x: 10.4, y: 12.1, w: 23.2, h: 3.8, fillDay: '#263038', fillNight: '#141e26', stroke: '#94a3b8', lw: 0.2 },
          ],
          walls: [],
          doors: [
            { x: 16, y: 11.2, w: 2.2, horiz: true, label: 'ДВЕРІ' },
            { x: 28, y: 16.8, w: 2.2, horiz: true, label: 'ДВЕРІ' },
          ],
          lifts: [{ x: 16, y: 19.2, r: 1.4, label: '⇅ ТРОС' }],
          props: [
            { kind: 'crate', x: 13, y: 13, w: 1.4, h: 1.1 },
            { kind: 'crate', x: 28, y: 14.8, w: 1.4, h: 1.1 },
            { kind: 'console', x: 11.5, y: 14, w: 1.2, h: 2.4 },
          ],
          labels: [
            { x: 22, y: 14, text: 'ВАГОН МЕТРО' },
            { x: 22, y: 4.5, text: 'ЛІС ВНИЗУ (−9 м)', muted: true },
          ],
        },
        {
          id: 'f0',
          levelLabel: 'Ярус 0',
          elevationM: '0 м',
          name: 'Земля під Опорами',
          ghostBelow: false,
          rooms: [{ id: 'rm_ground', name: 'Лісова Галявина під Естакадою', x: 1, y: 1, w: 42, h: 26, unlocked: true }],
          shapes: [
            { kind: 'rect', x: 0, y: 0, w: 44, h: 28, fillDay: '#1e3a30', fillNight: '#0c1c1b', stroke: 'none', lw: 0 },
            { kind: 'rect', x: 1, y: 11.5, w: 42, h: 5, fillDay: 'rgba(10,16,20,0.45)', fillNight: 'rgba(0,0,0,0.55)', stroke: 'rgba(148,163,184,0.2)', lw: 0.2 },
          ],
          walls: [],
          doors: [],
          lifts: [{ x: 16, y: 19.2, r: 1.4, label: '⇅ ТРОС' }],
          props: [
            { kind: 'pillar', x: 9, y: 14, r: 1.4 },
            { kind: 'pillar', x: 22, y: 14, r: 1.4 },
            { kind: 'pillar', x: 35, y: 14, r: 1.4 },
            { kind: 'tree', x: 6, y: 5, r: 2.3 },
            { kind: 'tree', x: 35, y: 4.5, r: 2.1 },
            { kind: 'tree', x: 14, y: 23, r: 2.4 },
            { kind: 'tree', x: 31, y: 22.5, r: 2.0 },
            { kind: 'campfire', x: 22, y: 6.8, r: 1.0 },
          ],
          labels: [{ x: 22, y: 23.2, text: 'ГАЛЯВИНА ПІД МОСТОМ' }, { x: 22, y: 14, text: 'ТІНЬ ЕСТАКАДИ', muted: true }],
        },
      ],
    };
  }

  // Лісова галявина Карантинних Садів (1 рівень)
  return {
    title,
    archetype: 'Дика Галявина Садів',
    widthM: 40,
    heightM: 32,
    cellSizeM: 1.5,
    defaultGrid: 'square',
    defaultFloorId: 'f1',
    spawnPoints: [
      { x: 18, y: 20 },
      { x: 20, y: 20 },
      { x: 22, y: 20 },
    ],
    floors: [
      {
        id: 'f1',
        levelLabel: 'Ярус 0',
        elevationM: '0 м',
        name: 'Лісова Галявина',
        ghostBelow: false,
        rooms: [{ id: 'rm_glade_all', name: 'Лісова Галявина', x: 0, y: 0, w: 40, h: 32, unlocked: true }],
        shapes: [
          { kind: 'rect', x: 0, y: 0, w: 40, h: 32, fillDay: '#1f3f33', fillNight: '#0b1c1d', stroke: 'none', lw: 0 },
          { kind: 'circle', cx: 20, cy: 16, r: 9.5, fillDay: '#285240', fillNight: '#102a29', stroke: 'rgba(134,239,172,0.2)', lw: 0.3 },
          { kind: 'circle', cx: 31, cy: 11, r: 4.5, fillDay: '#24667a', fillNight: '#103c4e', stroke: '#67e8f9', lw: 0.25 },
        ],
        walls: [],
        doors: [],
        lifts: [],
        props: [
          { kind: 'tree', x: 7, y: 6, r: 2.5 },
          { kind: 'tree', x: 33, y: 25, r: 2.6 },
          { kind: 'tree', x: 6, y: 26, r: 2.4 },
          { kind: 'tree', x: 14, y: 27, r: 1.8 },
          { kind: 'pillar', x: 11, y: 12, r: 1.3 },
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

    ctx.fillStyle = isNight ? '#04080d' : '#081016';
    ctx.fillRect(0, 0, viewW, viewH);

    const tl = this.worldToScreen(0, 0, viewW, viewH, camera, bp);
    const boardW = bp.widthM * ppm;
    const boardH = bp.heightM * ppm;

    ctx.save();
    // Тінь стола
    ctx.fillStyle = 'rgba(0,0,0,0.48)';
    ctx.fillRect(tl.x + 8, tl.y + 10, boardW, boardH);

    // Підкладка сцени
    ctx.fillStyle = floor.ghostBelow ? (isNight ? '#060c12' : '#0d1820') : isNight ? '#09131a' : '#142321';
    ctx.fillRect(tl.x, tl.y, boardW, boardH);

    if (this.customBgImg) {
      ctx.drawImage(this.customBgImg, tl.x, tl.y, boardW, boardH);
    } else {
      // Якщо це верхній ярус — прозоро просвічує контур базового поверху внизу (відчуття висоти!)
      if (floor.ghostBelow) {
        const baseFloor = bp.floors.find((f) => f.id === bp.defaultFloorId) || bp.floors[bp.floors.length - 1];
        if (baseFloor && baseFloor.id !== floor.id) {
          ctx.save();
          ctx.globalAlpha = 0.24;
          this.drawFloorShapes(ctx, tl.x, tl.y, ppm, baseFloor, isNight);
          ctx.restore();
          ctx.fillStyle = isNight ? 'rgba(4, 10, 18, 0.56)' : 'rgba(8, 18, 26, 0.52)';
          ctx.fillRect(tl.x, tl.y, boardW, boardH);
        }
      }
      this.drawFloorShapes(ctx, tl.x, tl.y, ppm, floor, isNight);
      this.drawWalls(ctx, tl.x, tl.y, ppm, floor.walls || [], isNight);
    }

    // Сітка (квадрати / гекси / без сітки)
    if (tt.gridType === 'square') {
      this.drawSquareGrid(ctx, tl.x, tl.y, bp.widthM, bp.heightM, bp.cellSizeM, ppm, isNight);
    } else if (tt.gridType === 'hex') {
      this.drawHexGrid(ctx, tl.x, tl.y, bp.widthM, bp.heightM, bp.cellSizeM, ppm, isNight);
    }

    // Деталізовані об'єкти, шлюзи, ліфти та підписи приміщень
    if (!this.customBgImg) {
      this.drawProps(ctx, tl.x, tl.y, ppm, floor, isNight, timeSec);
      this.drawDoors(ctx, tl.x, tl.y, ppm, floor.doors || [], isNight);
      this.drawLifts(ctx, tl.x, tl.y, ppm, floor.lifts || [], isNight, timeSec);
      this.drawFloorLabels(ctx, tl.x, tl.y, ppm, floor.labels || [], isNight);
    }

    // Туман кімнат поточного поверху
    this.drawRoomFog(ctx, tl.x, tl.y, ppm, floor.rooms, isGM, isNight);

    // Лінійка / AoE (або жива лінійка переміщення фішки)
    if (tt.measure) {
      this.drawMeasureOverlay(ctx, viewW, viewH, camera, bp, tt.measure);
    }
    if (tt.dragMeasure) {
      this.drawMeasureOverlay(ctx, viewW, viewH, camera, bp, { mode: 'line', ...tt.dragMeasure }, '#34d399');
    }

    // Токени лише поточного поверху
    const floorTokens = (tt.tokens || []).filter((t) => !t.floorId || t.floorId === floor.id);
    this.drawTokens(ctx, viewW, viewH, camera, bp, ppm, floorTokens, tt.selectedTokenId, state.activeCharId, isGM, state.role);

    // Рамка карти + маркер поверху
    ctx.strokeStyle = isNight ? 'rgba(125,211,252,0.28)' : 'rgba(235,230,218,0.22)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(tl.x, tl.y, boardW, boardH);
    ctx.restore();
  }

  drawFloorShapes(ctx, ox, oy, ppm, floor, isNight) {
    for (const sh of floor.shapes || []) {
      if (sh.kind === 'rect') {
        ctx.fillStyle = isNight ? sh.fillNight : sh.fillDay;
        ctx.fillRect(ox + sh.x * ppm, oy + sh.y * ppm, sh.w * ppm, sh.h * ppm);
        if (sh.stroke && sh.stroke !== 'none') {
          ctx.strokeStyle = sh.stroke;
          ctx.lineWidth = Math.max(1.2, (sh.lw || 0.3) * ppm);
          if (sh.railing) ctx.setLineDash([5, 3]);
          ctx.strokeRect(ox + sh.x * ppm, oy + sh.y * ppm, sh.w * ppm, sh.h * ppm);
          ctx.setLineDash([]);
        }
      } else if (sh.kind === 'circle') {
        ctx.beginPath();
        ctx.arc(ox + sh.cx * ppm, oy + sh.cy * ppm, sh.r * ppm, 0, Math.PI * 2);
        ctx.fillStyle = isNight ? sh.fillNight : sh.fillDay;
        ctx.fill();
        if (sh.stroke && sh.stroke !== 'none') {
          ctx.strokeStyle = sh.stroke;
          ctx.lineWidth = Math.max(1.2, (sh.lw || 0.4) * ppm);
          ctx.stroke();
        }
      } else if (sh.kind === 'ring') {
        ctx.beginPath();
        ctx.arc(ox + sh.cx * ppm, oy + sh.cy * ppm, sh.rOuter * ppm, 0, Math.PI * 2, false);
        ctx.arc(ox + sh.cx * ppm, oy + sh.cy * ppm, sh.rInner * ppm, 0, Math.PI * 2, true);
        ctx.fillStyle = isNight ? sh.fillNight : sh.fillDay;
        ctx.fill();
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
      } else if (sh.kind === 'hex') {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3 - Math.PI / 6;
          const x = ox + (sh.cx + Math.cos(a) * sh.r) * ppm;
          const y = oy + (sh.cy + Math.sin(a) * sh.r) * ppm;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fillStyle = isNight ? sh.fillNight : sh.fillDay;
        ctx.fill();
        ctx.strokeStyle = sh.stroke;
        ctx.lineWidth = Math.max(1.4, (sh.lw || 0.5) * ppm);
        ctx.stroke();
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
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = Math.max(4, 0.52 * ppm);
      ctx.beginPath();
      ctx.moveTo(ox + w.x1 * ppm + 1.5, oy + w.y1 * ppm + 2);
      ctx.lineTo(ox + w.x2 * ppm + 1.5, oy + w.y2 * ppm + 2);
      ctx.stroke();

      ctx.strokeStyle = isNight ? '#5eead4' : '#cbd5e1';
      ctx.lineWidth = Math.max(2.5, 0.34 * ppm);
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
      ctx.fillStyle = lb.muted
        ? 'rgba(203, 213, 225, 0.45)'
        : isNight
          ? 'rgba(186, 230, 253, 0.65)'
          : 'rgba(235, 230, 218, 0.62)';
      ctx.fillText(lb.text, px, py);
    }
    ctx.restore();
  }

  drawProps(ctx, ox, oy, ppm, floor, isNight, timeSec) {
    for (const p of floor.props || []) {
      const px = ox + p.x * ppm;
      const py = oy + p.y * ppm;
      if (p.kind === 'tree') {
        const r = p.r * ppm;
        ctx.fillStyle = 'rgba(0,0,0,0.34)';
        ctx.beginPath();
        ctx.arc(px + r * 0.22, py + r * 0.26, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = isNight ? '#124a40' : '#225e44';
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = isNight ? '#1c6d5c' : '#32825a';
        ctx.beginPath();
        ctx.arc(px - r * 0.18, py - r * 0.18, r * 0.66, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = isNight ? 'rgba(94,234,212,0.44)' : 'rgba(134,239,172,0.38)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.stroke();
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
        ctx.strokeStyle = 'rgba(103,232,249,0.6)';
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
        // Сіянці всередині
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
        const g = ctx.createRadialGradient(px, py, 2, px, py, r * 2.2);
        g.addColorStop(0, 'rgba(245, 180, 78, 0.78)');
        g.addColorStop(1, 'rgba(245, 180, 78, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, r * 2.2, 0, Math.PI * 2);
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
      const rx = ox + rm.x * ppm;
      const ry = oy + rm.y * ppm;
      const rw = rm.w * ppm;
      const rh = rm.h * ppm;
      ctx.fillStyle = isGM
        ? isNight
          ? 'rgba(10, 20, 30, 0.44)'
          : 'rgba(18, 28, 36, 0.48)'
        : 'rgba(6, 12, 18, 0.94)';
      ctx.fillRect(rx, ry, rw, rh);
      if (isGM) {
        ctx.strokeStyle = 'rgba(212,168,83,0.45)';
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 1.4;
        ctx.strokeRect(rx + 1, ry + 1, rw - 2, rh - 2);
        ctx.setLineDash([]);
        ctx.font = '600 11px "Inter", sans-serif';
        ctx.fillStyle = '#e5c074';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`🔒 ${rm.name}`, rx + rw / 2, ry + rh / 2);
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
