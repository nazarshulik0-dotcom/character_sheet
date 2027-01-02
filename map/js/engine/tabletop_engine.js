/**
 * ЕНТРОПІЯ — Єдиний Тактичний Стіл VTT (Рівень 3, заміна ZONA.html і ZONA_DANGER.html)
 *  - Узгоджені архітектурні Blueprint-и, що відповідають зовнішньому вигляду об'єкта на карті.
 *  - Перемикач сітки: Квадратна / Гексагональна / Без сітки.
 *  - Підкладка власної battlemap-картинки від Майстра.
 *  - Туман окремих кімнат, токени гравців і ворогів/фауни, лінійка дистанцій та AoE (Коло/Конус).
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

/**
 * Генерує архітектурний план (Blueprint) у метрах відповідно до зовнішньої структури на карті.
 */
export function buildStructureBlueprint(structure) {
  const type = structure?.blueprintType || 'forest_glade';
  const title = structure?.title || 'Тактична сцена';

  if (type === 'biodome_mega') {
    return {
      title,
      archetype: 'Мега-Біокупол',
      widthM: 56,
      heightM: 56,
      cellSizeM: 2,
      defaultGrid: 'hex',
      rooms: [
        { id: 'rm_south_gate', name: 'Південний Шлюз', x: 21, y: 42, w: 14, h: 12, unlocked: true },
        { id: 'rm_central_atrium', name: 'Центральний Атріум «Едем»', x: 14, y: 14, w: 28, h: 28, unlocked: true },
        { id: 'rm_west_grove', name: 'Західна Гідропоніка', x: 2, y: 15, w: 12, h: 26, unlocked: false },
        { id: 'rm_east_lab', name: 'Східний Сектор Культур', x: 42, y: 15, w: 12, h: 26, unlocked: false },
        { id: 'rm_north_core', name: 'Ядро Клімат-Контролю', x: 18, y: 2, w: 20, h: 12, unlocked: false },
      ],
      shapes: [
        { kind: 'circle', cx: 28, cy: 28, r: 25, fillDay: '#1c3b34', fillNight: '#0c2224', stroke: '#6cb8a6', lw: 0.9 },
        { kind: 'circle', cx: 28, cy: 28, r: 15, fillDay: '#224a40', fillNight: '#112e30', stroke: 'rgba(165,243,252,0.28)', lw: 0.35 },
        { kind: 'circle', cx: 28, cy: 28, r: 5.5, fillDay: '#276878', fillNight: '#155064', stroke: '#67e8f9', lw: 0.35 },
        { kind: 'spokes', cx: 28, cy: 28, r: 25, count: 12, color: 'rgba(220,238,232,0.16)' },
        { kind: 'rect', x: 24.5, y: 47, w: 7, h: 7, fillDay: '#2c353a', fillNight: '#151c22', stroke: '#b8ccc6', lw: 0.45 },
        { kind: 'rect', x: 24.5, y: 3, w: 7, h: 7, fillDay: '#2d373d', fillNight: '#18222a', stroke: '#d4a853', lw: 0.4 },
      ],
      props: [
        { kind: 'tree', x: 18, y: 22, r: 2.2 },
        { kind: 'tree', x: 38, y: 20, r: 2.5 },
        { kind: 'tree', x: 19, y: 37, r: 2.0 },
        { kind: 'tree', x: 37, y: 36, r: 2.1 },
        { kind: 'planter', x: 10, y: 22, w: 3.6, h: 1.8 },
        { kind: 'planter', x: 10, y: 32, w: 3.6, h: 1.8 },
        { kind: 'planter', x: 46, y: 22, w: 3.6, h: 1.8 },
        { kind: 'planter', x: 46, y: 32, w: 3.6, h: 1.8 },
        { kind: 'console', x: 28, y: 7.5, w: 3.4, h: 1.4 },
      ],
      spawnPoints: [
        { x: 26, y: 49 },
        { x: 28, y: 49.5 },
        { x: 30, y: 49 },
        { x: 28, y: 47 },
      ],
    };
  }

  if (type === 'biodome_medium') {
    return {
      title,
      archetype: 'Біокупол / Оранжерея',
      widthM: 36,
      heightM: 36,
      cellSizeM: 1.5,
      defaultGrid: 'square',
      rooms: [
        { id: 'rm_airlock', name: 'Шлюз Входу', x: 13, y: 27, w: 10, h: 8, unlocked: true },
        { id: 'rm_dome', name: 'Зала Оранжереї', x: 4, y: 5, w: 28, h: 22, unlocked: true },
        { id: 'rm_pod', name: 'Секція Інкубаторів', x: 11, y: 1, w: 14, h: 8, unlocked: false },
      ],
      shapes: [
        { kind: 'circle', cx: 18, cy: 17, r: 14.5, fillDay: '#1e4238', fillNight: '#0c2325', stroke: '#7ac8b8', lw: 0.7 },
        { kind: 'circle', cx: 18, cy: 17, r: 4.0, fillDay: '#2d6878', fillNight: '#124658', stroke: '#67e8f9', lw: 0.28 },
        { kind: 'spokes', cx: 18, cy: 17, r: 14.5, count: 8, color: 'rgba(220,242,236,0.18)' },
        { kind: 'rect', x: 15, y: 29, w: 6, h: 5, fillDay: '#2e383d', fillNight: '#151e24', stroke: '#a9c4bd', lw: 0.4 },
      ],
      props: [
        { kind: 'planter', x: 11, y: 13, w: 4, h: 1.6 },
        { kind: 'planter', x: 25, y: 13, w: 4, h: 1.6 },
        { kind: 'planter', x: 11, y: 21, w: 4, h: 1.6 },
        { kind: 'planter', x: 25, y: 21, w: 4, h: 1.6 },
        { kind: 'tree', x: 18, y: 10, r: 1.8 },
        { kind: 'console', x: 18, y: 5.5, w: 2.6, h: 1.2 },
      ],
      spawnPoints: [
        { x: 16.5, y: 31 },
        { x: 18.5, y: 31 },
        { x: 19.5, y: 29.5 },
        { x: 17, y: 29.5 },
      ],
    };
  }

  if (type === 'metro_estacada') {
    return {
      title,
      archetype: 'Вагон Метро / Естакада',
      widthM: 44,
      heightM: 28,
      cellSizeM: 1.5,
      defaultGrid: 'square',
      rooms: [
        { id: 'rm_glade', name: 'Галявина Естакади', x: 1, y: 1, w: 42, h: 11, unlocked: true },
        { id: 'rm_wagon', name: 'Інтерʼєр Вагона Метро', x: 8, y: 11, w: 28, h: 6.5, unlocked: true },
        { id: 'rm_south_edge', name: 'Урвище під Монорейкою', x: 1, y: 17.5, w: 42, h: 9.5, unlocked: false },
      ],
      shapes: [
        { kind: 'rect', x: 0, y: 0, w: 44, h: 28, fillDay: '#1e3a30', fillNight: '#0c1c1b', stroke: 'none', lw: 0 },
        { kind: 'rect', x: 2, y: 9.5, w: 40, h: 9, fillDay: '#353c40', fillNight: '#1c2328', stroke: '#78848a', lw: 0.35 },
        { kind: 'rect', x: 9, y: 11.4, w: 26, h: 5.2, fillDay: '#464d52', fillNight: '#232c33', stroke: '#cbd5e1', lw: 0.45 },
        { kind: 'rect', x: 10.5, y: 12.2, w: 23, h: 3.6, fillDay: '#263038', fillNight: '#141e26', stroke: '#94a3b8', lw: 0.18 },
      ],
      props: [
        { kind: 'tree', x: 6, y: 5, r: 2.3 },
        { kind: 'tree', x: 35, y: 4.5, r: 2.1 },
        { kind: 'tree', x: 15, y: 23, r: 2.4 },
        { kind: 'tree', x: 31, y: 22.5, r: 2.0 },
        { kind: 'crate', x: 13, y: 13, w: 1.4, h: 1.1 },
        { kind: 'crate', x: 28, y: 14.8, w: 1.4, h: 1.1 },
        { kind: 'campfire', x: 22, y: 6.8, r: 1.0 },
      ],
      spawnPoints: [
        { x: 18, y: 14 },
        { x: 21, y: 14 },
        { x: 24, y: 14 },
        { x: 22, y: 8.5 },
      ],
    };
  }

  if (type === 'ruin_orbital_ring') {
    return {
      title,
      archetype: 'Орбітальне Кільце (Horizon)',
      widthM: 52,
      heightM: 52,
      cellSizeM: 2,
      defaultGrid: 'hex',
      rooms: [
        { id: 'rm_crater_entry', name: 'Південний Провал', x: 14, y: 36, w: 24, h: 14, unlocked: true },
        { id: 'rm_ring_hall', name: 'Галерея Титанового Кільця', x: 6, y: 10, w: 40, h: 26, unlocked: true },
        { id: 'rm_vault_core', name: 'Ядро Супутника «Геліос»', x: 18, y: 18, w: 16, h: 16, unlocked: false },
      ],
      shapes: [
        { kind: 'rect', x: 0, y: 0, w: 52, h: 52, fillDay: '#203330', fillNight: '#0c161b', stroke: 'none', lw: 0 },
        { kind: 'circle', cx: 26, cy: 26, r: 21, fillDay: 'rgba(54,60,64,0.88)', fillNight: 'rgba(22,28,34,0.9)', stroke: '#d4a853', lw: 1.1 },
        { kind: 'circle', cx: 26, cy: 26, r: 14, fillDay: '#283636', fillNight: '#111a20', stroke: 'rgba(212,168,83,0.45)', lw: 0.4 },
        { kind: 'hex', cx: 26, cy: 26, r: 8, fillDay: '#32393d', fillNight: '#1a2026', stroke: '#d4a853', lw: 0.55 },
      ],
      props: [
        { kind: 'pillar', x: 14, y: 16, r: 1.5 },
        { kind: 'pillar', x: 38, y: 16, r: 1.5 },
        { kind: 'pillar', x: 14, y: 36, r: 1.5 },
        { kind: 'pillar', x: 38, y: 36, r: 1.5 },
        { kind: 'console', x: 26, y: 26, w: 3.2, h: 3.2 },
        { kind: 'tree', x: 8, y: 8, r: 2.5 },
        { kind: 'tree', x: 44, y: 42, r: 2.6 },
      ],
      spawnPoints: [
        { x: 23, y: 42 },
        { x: 26, y: 42 },
        { x: 29, y: 42 },
        { x: 26, y: 39 },
      ],
    };
  }

  if (type === 'ruin_hex_spire' || type === 'ruin_minor_vault') {
    const isMajor = type === 'ruin_hex_spire';
    const sz = isMajor ? 48 : 34;
    const mid = sz / 2;
    return {
      title,
      archetype: isMajor ? 'Гексагональні Шпилі Предтеч' : 'Мала Руїна Предтеч',
      widthM: sz,
      heightM: sz,
      cellSizeM: isMajor ? 2 : 1.5,
      defaultGrid: 'hex',
      rooms: [
        { id: 'rm_bridge', name: isMajor ? 'Південний Шлюзовий Міст' : 'Вхідний Портал', x: mid - 7, y: sz - 12, w: 14, h: 11, unlocked: true },
        { id: 'rm_hex_main', name: isMajor ? 'Головний Шестигранник' : 'Підземний Склеп', x: mid - 12, y: mid - 12, w: 24, h: 22, unlocked: true },
        { id: 'rm_inner', name: 'Внутрішня Камера', x: mid - 6, y: 3, w: 12, h: 10, unlocked: false },
      ],
      shapes: [
        { kind: 'rect', x: 0, y: 0, w: sz, h: sz, fillDay: isMajor ? '#1b4754' : '#242e30', fillNight: isMajor ? '#0a202b' : '#0d1418', stroke: 'none', lw: 0 },
        { kind: 'hex', cx: mid, cy: mid, r: isMajor ? 16 : 11, fillDay: '#394044', fillNight: '#1c2228', stroke: '#d4a853', lw: 0.7 },
        { kind: 'hex', cx: mid, cy: mid, r: isMajor ? 7.5 : 5.0, fillDay: '#2a3035', fillNight: '#13191e', stroke: 'rgba(212,168,83,0.5)', lw: 0.3 },
        { kind: 'rect', x: mid - 3.2, y: mid + (isMajor ? 13 : 8.5), w: 6.4, h: 9, fillDay: '#464d52', fillNight: '#212930', stroke: '#9aa4a8', lw: 0.3 },
      ],
      props: [
        { kind: 'pillar', x: mid - 6, y: mid - 5, r: 1.2 },
        { kind: 'pillar', x: mid + 6, y: mid - 5, r: 1.2 },
        { kind: 'pillar', x: mid - 6, y: mid + 5, r: 1.2 },
        { kind: 'pillar', x: mid + 6, y: mid + 5, r: 1.2 },
        { kind: 'console', x: mid, y: mid, w: 2.6, h: 1.4 },
      ],
      spawnPoints: [
        { x: mid - 1.5, y: sz - 6 },
        { x: mid + 1.5, y: sz - 6 },
        { x: mid, y: sz - 8 },
      ],
    };
  }

  if (type === 'beacon_plaza') {
    return {
      title,
      archetype: 'Площа Маяка / Брама',
      widthM: 44,
      heightM: 44,
      cellSizeM: 2,
      defaultGrid: 'square',
      rooms: [
        { id: 'rm_plaza', name: 'Кругова Площа', x: 4, y: 4, w: 36, h: 36, unlocked: true },
        { id: 'rm_spire', name: 'Основа Вежі Маяка', x: 16, y: 16, w: 12, h: 12, unlocked: false },
      ],
      shapes: [
        { kind: 'rect', x: 0, y: 0, w: 44, h: 44, fillDay: '#213f36', fillNight: '#0b181d', stroke: 'none', lw: 0 },
        { kind: 'circle', cx: 22, cy: 22, r: 17, fillDay: '#394649', fillNight: '#172229', stroke: '#67e8f9', lw: 0.5 },
        { kind: 'circle', cx: 22, cy: 22, r: 6.2, fillDay: '#1e3a46', fillNight: '#0f2f3d', stroke: '#d4a853', lw: 0.6 },
        { kind: 'spokes', cx: 22, cy: 22, r: 17, count: 8, color: 'rgba(103,232,249,0.22)' },
      ],
      props: [
        { kind: 'pillar', x: 12, y: 12, r: 1.3 },
        { kind: 'pillar', x: 32, y: 12, r: 1.3 },
        { kind: 'pillar', x: 12, y: 32, r: 1.3 },
        { kind: 'pillar', x: 32, y: 32, r: 1.3 },
        { kind: 'console', x: 22, y: 22, w: 3.0, h: 3.0 },
      ],
      spawnPoints: [
        { x: 20, y: 35 },
        { x: 22, y: 35 },
        { x: 24, y: 35 },
      ],
    };
  }

  // За замовчуванням: Лісова галявина Карантинних Садів
  return {
    title,
    archetype: 'Дика Галявина Садів',
    widthM: 40,
    heightM: 32,
    cellSizeM: 1.5,
    defaultGrid: 'square',
    rooms: [{ id: 'rm_glade_all', name: 'Лісова Галявина', x: 0, y: 0, w: 40, h: 32, unlocked: true }],
    shapes: [
      { kind: 'rect', x: 0, y: 0, w: 40, h: 32, fillDay: '#1f3f33', fillNight: '#0b1c1d', stroke: 'none', lw: 0 },
      { kind: 'circle', cx: 20, cy: 16, r: 9.5, fillDay: '#285240', fillNight: '#102a29', stroke: 'rgba(134,239,172,0.2)', lw: 0.3 },
    ],
    props: [
      { kind: 'tree', x: 7, y: 6, r: 2.5 },
      { kind: 'tree', x: 33, y: 7, r: 2.8 },
      { kind: 'tree', x: 6, y: 26, r: 2.4 },
      { kind: 'tree', x: 34, y: 25, r: 2.5 },
      { kind: 'tree', x: 14, y: 27, r: 1.8 },
      { kind: 'campfire', x: 20, y: 16, r: 1.1 },
    ],
    spawnPoints: [
      { x: 18, y: 20 },
      { x: 20, y: 20 },
      { x: 22, y: 20 },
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
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(tl.x + 8, tl.y + 10, boardW, boardH);

    // Підкладка сцени: користувацьке фото battlemap або Blueprint
    ctx.fillStyle = isNight ? '#09131a' : '#142321';
    ctx.fillRect(tl.x, tl.y, boardW, boardH);

    if (this.customBgImg) {
      ctx.drawImage(this.customBgImg, tl.x, tl.y, boardW, boardH);
    } else {
      this.drawBlueprint(ctx, tl.x, tl.y, ppm, bp, isNight);
    }

    // Сітка (квадрати / гекси / без сітки)
    if (tt.gridType === 'square') {
      this.drawSquareGrid(ctx, tl.x, tl.y, bp.widthM, bp.heightM, bp.cellSizeM, ppm, isNight);
    } else if (tt.gridType === 'hex') {
      this.drawHexGrid(ctx, tl.x, tl.y, bp.widthM, bp.heightM, bp.cellSizeM, ppm, isNight);
    }

    // Архітектурні укриття / дерева / консолі
    if (!this.customBgImg) {
      this.drawProps(ctx, tl.x, tl.y, ppm, bp, isNight, timeSec);
    }

    // Туман окремих кімнат
    this.drawRoomFog(ctx, tl.x, tl.y, ppm, bp.rooms, isGM, isNight);

    // Лінійка / AoE
    if (tt.measure) {
      this.drawMeasureOverlay(ctx, viewW, viewH, camera, bp, tt.measure);
    }

    // Токени
    this.drawTokens(ctx, viewW, viewH, camera, bp, ppm, tt.tokens, tt.selectedTokenId, state.activeCharId, isGM);

    // Рамка карти
    ctx.strokeStyle = isNight ? 'rgba(125,211,252,0.22)' : 'rgba(235,230,218,0.18)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(tl.x, tl.y, boardW, boardH);
    ctx.restore();
  }

  drawBlueprint(ctx, ox, oy, ppm, bp, isNight) {
    for (const sh of bp.shapes) {
      if (sh.kind === 'rect') {
        ctx.fillStyle = isNight ? sh.fillNight : sh.fillDay;
        ctx.fillRect(ox + sh.x * ppm, oy + sh.y * ppm, sh.w * ppm, sh.h * ppm);
        if (sh.stroke && sh.stroke !== 'none') {
          ctx.strokeStyle = sh.stroke;
          ctx.lineWidth = Math.max(1, sh.lw * ppm);
          ctx.strokeRect(ox + sh.x * ppm, oy + sh.y * ppm, sh.w * ppm, sh.h * ppm);
        }
      } else if (sh.kind === 'circle') {
        ctx.beginPath();
        ctx.arc(ox + sh.cx * ppm, oy + sh.cy * ppm, sh.r * ppm, 0, Math.PI * 2);
        ctx.fillStyle = isNight ? sh.fillNight : sh.fillDay;
        ctx.fill();
        ctx.strokeStyle = sh.stroke;
        ctx.lineWidth = Math.max(1, sh.lw * ppm);
        ctx.stroke();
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
        ctx.lineWidth = Math.max(1.2, sh.lw * ppm);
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

  drawProps(ctx, ox, oy, ppm, bp, isNight, timeSec) {
    for (const p of bp.props || []) {
      const px = ox + p.x * ppm;
      const py = oy + p.y * ppm;
      if (p.kind === 'tree') {
        const r = p.r * ppm;
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.arc(px + r * 0.2, py + r * 0.22, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = isNight ? '#154e44' : '#266146';
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = isNight ? 'rgba(94,234,212,0.4)' : 'rgba(134,239,172,0.32)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else if (p.kind === 'pillar') {
        const r = p.r * ppm;
        ctx.fillStyle = isNight ? '#1c242b' : '#4f565b';
        ctx.strokeStyle = '#d4a853';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (p.kind === 'planter' || p.kind === 'crate' || p.kind === 'console') {
        const w = p.w * ppm;
        const h = p.h * ppm;
        ctx.fillStyle = p.kind === 'planter' ? (isNight ? '#123e36' : '#2e7255') : p.kind === 'console' ? '#1e2c36' : '#4c463c';
        ctx.strokeStyle = p.kind === 'console' ? '#67e8f9' : 'rgba(235,230,218,0.35)';
        ctx.lineWidth = 1.2;
        ctx.fillRect(px - w / 2, py - h / 2, w, h);
        ctx.strokeRect(px - w / 2, py - h / 2, w, h);
      } else if (p.kind === 'campfire') {
        const pulse = 0.85 + 0.15 * Math.sin(timeSec * 5.2);
        const r = p.r * ppm * pulse;
        const g = ctx.createRadialGradient(px, py, 2, px, py, r * 2.2);
        g.addColorStop(0, 'rgba(245, 180, 78, 0.72)');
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
    ctx.strokeStyle = isNight ? 'rgba(125,211,252,0.14)' : 'rgba(235,230,218,0.14)';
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
    const r = (cellM * 0.58) * ppm;
    if (r < 7) return;
    const dx = r * 1.5;
    const dy = r * Math.sqrt(3);
    const maxW = wM * ppm;
    const maxH = hM * ppm;
    ctx.strokeStyle = isNight ? 'rgba(125,211,252,0.15)' : 'rgba(235,230,218,0.15)';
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
          ? 'rgba(10, 20, 30, 0.48)'
          : 'rgba(18, 28, 36, 0.52)'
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

  drawMeasureOverlay(ctx, viewW, viewH, camera, bp, m) {
    const a = this.worldToScreen(m.ax, m.ay, viewW, viewH, camera, bp);
    const b = this.worldToScreen(m.bx, m.by, viewW, viewH, camera, bp);
    const distM = Math.hypot(m.bx - m.ax, m.by - m.ay);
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
      const halfSpread = Math.PI / 6; // 60° cone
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

    ctx.strokeStyle = '#ebe6da';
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
    const label = `${distM.toFixed(1)} м (${cells} кл.)`;
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(7, 14, 21, 0.9)';
    ctx.fillRect(mx - 58, my - 10, 116, 18);
    ctx.fillStyle = '#d4a853';
    ctx.fillText(label, mx, my + 2);
    ctx.restore();
  }

  drawTokens(ctx, viewW, viewH, camera, bp, ppm, tokens, selectedId, activeCharId, isGM) {
    for (const tk of tokens || []) {
      const p = this.worldToScreen(tk.x, tk.y, viewW, viewH, camera, bp);
      const r = Math.max(11, (tk.sizeM || 1.3) * 0.5 * ppm);
      const isSelected = tk.id === selectedId;
      const isMine = tk.charId && tk.charId === activeCharId;

      ctx.save();
      // Підсвітка виділеного токена
      if (isSelected || isMine) {
        ctx.strokeStyle = isSelected ? '#ebe6da' : '#34d399';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 4, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Тінь + корпус токена
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.arc(p.x + 2, p.y + 3, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = tk.color || '#34d399';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.lineWidth = 2;
      ctx.strokeStyle = '#09121a';
      ctx.stroke();

      // Ініціали
      const initials = (tk.name || '?').trim().slice(0, 2).toUpperCase();
      ctx.font = `700 ${Math.max(10, Math.round(r * 0.72))}px "Inter", sans-serif`;
      ctx.fillStyle = '#071018';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initials, p.x, p.y + 0.5);

      // Смуга HP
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

      // Ім'я під токеном
      ctx.font = '600 10.5px "Inter", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(4,9,15,0.92)';
      ctx.strokeText(tk.name, p.x, p.y + r + 11);
      ctx.fillStyle = isGM && tk.kind === 'enemy' ? '#f5b7aa' : '#ebe6da';
      ctx.fillText(tk.name, p.x, p.y + r + 11);
      ctx.restore();
    }
  }

  hitTestToken(wx, wy, viewW, viewH, camera, bp, tokens) {
    const ppm = this.getPxPerMeter(viewW, viewH, camera, bp);
    for (let i = tokens.length - 1; i >= 0; i--) {
      const tk = tokens[i];
      const hitR = Math.max(0.9, (tk.sizeM || 1.3) * 0.55, 13 / ppm);
      if (Math.hypot(wx - tk.x, wy - tk.y) <= hitR) return tk;
    }
    return null;
  }
}
