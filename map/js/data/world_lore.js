/**
 * ЕНТРОПІЯ — Канонічні дані Континенту «Ковчег Вавилонії» (9 секторів)
 * Природні географічні сектори навколо Центрального Бар'єра Сіель (Сектор 0).
 * Маркери Сектора I проєктуються 1:1 із SECTOR1_STRUCTURES через regionKmToContinent.
 * Сектор VIII перейменовано на «Іскажоні Джунглі».
 */

import { regionKmToContinent } from '../engine/ark_geography.js';

function s1Pt(rx, ry) {
  const p = regionKmToContinent(rx, ry);
  return { x: Number(p.x.toFixed(4)), y: Number(p.y.toFixed(4)) };
}

export const SECTORS = [
  {
    id: 0,
    numeral: '0',
    name: 'Цитадель «СІЕЛЬ»',
    shortName: 'СІЕЛЬ',
    subtitle: 'Центральне Ядро Ковчега',
    baseAngleDeg: null,
    accent: '#e2c275',
    biomeColor: [188, 174, 146],
    biomeHigh: [232, 224, 206],
    biomeNight: [38, 52, 68],
    defaultUnlocked: false,
    hasRegionMap: false,
    archangel: 'СІЕЛЬ (Центральне Ядро)',
    hazard: 'Ізольовано куполом',
    description:
      'Головна цитадель і високотехнологічне ядро Вавилонії, відокремлене кільцевим каналом та напівпрозорим барʼєром. Усі шляхи до 8 Маяків Архангелів сходяться до її брам.',
    ruinCount: 2,
  },
  {
    id: 1,
    numeral: 'I',
    name: 'Карантинні Сади',
    shortName: 'Карантинні Сади',
    subtitle: 'Зарослі оранжереї та неземні ліси',
    baseAngleDeg: -90, // North (-109..-71)
    accent: '#34d399',
    biomeColor: [42, 106, 84],
    biomeHigh: [96, 158, 116],
    biomeNight: [14, 42, 40],
    defaultUnlocked: true,
    hasRegionMap: true,
    archangel: 'Архангел I: РАФАЇЛЬ',
    hazard: 'Помірна — Висока',
    description:
      'Величезний заповідник здичавілої флори Вавилонії: гігантські біокуполи-оранжереї, глибокі терасовані долини, канали з біолюмінесцентною водою та руїни Предтеч, обплетені корінням.',
    ruinCount: 6,
  },
  {
    id: 2,
    numeral: 'II',
    name: 'Іржаві Пустки',
    shortName: 'Іржаві Пустки',
    subtitle: 'Механічний некрополь і шлакові пустелі',
    baseAngleDeg: -44.5, // NE (-71..-18)
    accent: '#c9885b',
    biomeColor: [122, 82, 54],
    biomeHigh: [176, 128, 86],
    biomeNight: [36, 26, 20],
    defaultUnlocked: false,
    hasRegionMap: false,
    archangel: 'Архангел II',
    hazard: 'Висока',
    description:
      'Інженерний контур Ковчега, що давно зупинився. Огорожі з окисленого титану, широкі дюни іржавого піску, сухі балки гігантських маніпуляторів та пил, просочений статикою.',
    ruinCount: 5,
  },
  {
    id: 3,
    numeral: 'III',
    name: 'Кристалічні Солончаки',
    shortName: 'Солончаки',
    subtitle: 'Акустичний резонатор і дзеркальні пустелі',
    baseAngleDeg: 3.5, // East (-18..25)
    accent: '#7dd3fc',
    biomeColor: [148, 168, 178],
    biomeHigh: [212, 226, 232],
    biomeNight: [32, 48, 66],
    defaultUnlocked: false,
    hasRegionMap: false,
    archangel: 'Архангел III: УРІЇЛ',
    hazard: 'Середня',
    description:
      'Широкі плато, вкриті сіллю та резонуючими друзами кварцу. Будь-який гучний звук розноситься тут кілометрами, змушуючи кристалічні колони співати.',
    ruinCount: 4,
  },
  {
    id: 4,
    numeral: 'IV',
    name: 'Затока Застиглого Припливу',
    shortName: 'Застиглий Приплив',
    subtitle: 'Гідросферні доки та затоплені тераси',
    baseAngleDeg: 47, // SE (25..69)
    accent: '#38bdf8',
    biomeColor: [42, 92, 118],
    biomeHigh: [84, 138, 158],
    biomeNight: [12, 30, 48],
    defaultUnlocked: false,
    hasRegionMap: false,
    archangel: 'Архангел IV',
    hazard: 'Висока',
    description:
      'Мережа обвалених шлюзів, коралових шельфів і припливних ущелин, де морська вода завмерла в гравітаційних кишенях старої техніки.',
    ruinCount: 5,
  },
  {
    id: 5,
    numeral: 'V',
    name: 'Примарний Мегаполіс',
    shortName: 'Примарний Мегаполіс',
    subtitle: 'Порожні квартали та відлуння мережі',
    baseAngleDeg: 91, // South (69..113)
    accent: '#a8b5c7',
    biomeColor: [74, 84, 98],
    biomeHigh: [128, 138, 152],
    biomeNight: [20, 26, 36],
    defaultUnlocked: false,
    hasRegionMap: false,
    archangel: 'Архангел V',
    hazard: 'Критична',
    description:
      'Нескінченні бетонні каньйони покинутих житлових секторів. Старі голограми все ще відтворюють розклади поїздів для мешканців, яких немає століттями.',
    ruinCount: 6,
  },
  {
    id: 6,
    numeral: 'VI',
    name: 'Грозові Топи',
    shortName: 'Грозові Топи',
    subtitle: 'Торфʼяні озера та індукційні шторми',
    baseAngleDeg: 135.5, // SW (113..158)
    accent: '#5ea3b5',
    biomeColor: [52, 78, 76],
    biomeHigh: [94, 118, 110],
    biomeNight: [14, 26, 30],
    defaultUnlocked: false,
    hasRegionMap: false,
    archangel: 'Архангел VI',
    hazard: 'Висока',
    description:
      'Безкраї болота, пронизані мідними громовідводами минулої епохи. Розряди бʼють у воду без попередження, створюючи світні острівці плазми.',
    ruinCount: 4,
  },
  {
    id: 7,
    numeral: 'VII',
    name: 'Ліс Великих Дерев',
    shortName: 'Великі Дерева',
    subtitle: 'Багатовікові велетні й піднебесні містки',
    baseAngleDeg: -179.5, // West (158..203)
    accent: '#68b074',
    biomeColor: [38, 86, 56],
    biomeHigh: [82, 132, 86],
    biomeNight: [12, 32, 24],
    defaultUnlocked: false,
    hasRegionMap: false,
    archangel: 'Архангел VII',
    hazard: 'Помірна',
    description:
      'Первісний ліс, стовбури якого проростають вище хмарного шару. На кронах залишилися підвісні станції спостереження.',
    ruinCount: 5,
  },
  {
    id: 8,
    numeral: 'VIII',
    name: 'Іскажоні Джунглі',
    shortName: 'Іскажоні Джунглі',
    subtitle: 'Аномальна біосфера та розломи форми',
    baseAngleDeg: -133, // NW (-157..-109)
    accent: '#d96c5a',
    biomeColor: [84, 62, 68],
    biomeHigh: [138, 88, 92],
    biomeNight: [32, 18, 28],
    defaultUnlocked: false,
    hasRegionMap: false,
    archangel: 'Архангел VIII',
    hazard: 'Екстремальна',
    description:
      'Зона спотвореної матерії на північному заході материка. Рослинність переплітається з гравітаційними аномаліями та викривляє простір на межі з Карантинними Садами.',
    ruinCount: 6,
  },
];

export const CONTINENT_DEFAULT_MARKERS = [
  {
    id: 'c_ciel_core',
    x: 0,
    y: 0,
    sectorId: 0,
    category: 'ciel',
    title: 'Цитадель «СІЕЛЬ»',
    notes: 'Центральне ядро Ковчега Вавилонії. Ізольоване барʼєром та внутрішнім кільцевим каналом.',
    gmOnly: false,
  },
  // === СЕКТОР I — 1:1 із SECTOR1_STRUCTURES ===
  {
    id: 'c_beacon_1',
    ...s1Pt(-1.4, -17.2),
    sectorId: 1,
    category: 'beacon',
    title: 'Маяк I — РАФАЇЛЬ',
    notes: 'Периметральний стабілізатор реальності Сектора I (Карантинні Сади).',
    gmOnly: false,
  },
  {
    id: 'c_metro_start',
    ...s1Pt(4.6, 15.8),
    sectorId: 1,
    category: 'metro',
    title: 'Вагон Метро (Точка Початку)',
    notes: 'Стартовий мобільний хаб групи дослідників серед розбитої естакади Карантинних Садів.',
    gmOnly: false,
  },
  {
    id: 'c_eden_alpha',
    ...s1Pt(-1.8, 1.4),
    sectorId: 1,
    category: 'biodome',
    title: 'Мега-Біокупол «Едем-Альфа»',
    notes: 'Центральна оранжерея Карантинних Садів — гігантський напівзруйнований геодезичний купол.',
    gmOnly: false,
  },
  {
    id: 'c_ruin_s1_global_a',
    ...s1Pt(-13.4, -10.2),
    sectorId: 1,
    category: 'ruin_major',
    title: 'Орбітальне Кільце «Геліос-04»',
    notes: 'Глобальна древня руїна Предтеч на заході Карантинних Садів.',
    gmOnly: false,
  },
  {
    id: 'c_ruin_s1_global_b',
    ...s1Pt(13.6, -11.8),
    sectorId: 1,
    category: 'ruin_major',
    title: 'Затоплені Шпилі Гео-Котельні',
    notes: 'Глобальна древня руїна над каньйоном східної тераси Сектора I.',
    gmOnly: false,
  },
  {
    id: 'c_gm_breach',
    ...s1Pt(-7.4, 20.6),
    sectorId: 1,
    category: 'anomaly',
    title: 'Тріщина Карантинного Периметра',
    notes: 'Прихована нотатка ГМ: старі шлюзи пропускають багряні спори викривлення з Іскажоних Джунглів.',
    gmOnly: true,
  },
  // === МАЯКИ СЕКТОРІВ II–VIII (надійно на суші, з авто-привʼязкою у ContinentRenderer) ===
  {
    id: 'c_beacon_2',
    x: 0.44,
    y: -0.43,
    sectorId: 2,
    category: 'beacon',
    title: 'Маяк II',
    notes: 'Стабілізатор реальності Сектора II (Іржаві Пустки).',
    gmOnly: false,
  },
  {
    id: 'c_beacon_3',
    x: 0.56,
    y: 0.04,
    sectorId: 3,
    category: 'beacon',
    title: 'Маяк III — УРІЇЛ',
    notes: 'Стабілізатор реальності Сектора III (Кристалічні Солончаки).',
    gmOnly: false,
  },
  {
    id: 'c_beacon_4',
    x: 0.39,
    y: 0.42,
    sectorId: 4,
    category: 'beacon',
    title: 'Маяк IV',
    notes: 'Стабілізатор реальності Сектора IV (Затока Застиглого Припливу).',
    gmOnly: false,
  },
  {
    id: 'c_beacon_5',
    x: -0.02,
    y: 0.56,
    sectorId: 5,
    category: 'beacon',
    title: 'Маяк V',
    notes: 'Стабілізатор реальності Сектора V (Примарний Мегаполіс).',
    gmOnly: false,
  },
  {
    id: 'c_beacon_6',
    x: -0.43,
    y: 0.43,
    sectorId: 6,
    category: 'beacon',
    title: 'Маяк VI',
    notes: 'Стабілізатор реальності Сектора VI (Грозові Топи).',
    gmOnly: false,
  },
  {
    id: 'c_beacon_7',
    x: -0.56,
    y: 0.0,
    sectorId: 7,
    category: 'beacon',
    title: 'Маяк VII',
    notes: 'Стабілізатор реальності Сектора VII (Ліс Великих Дерев).',
    gmOnly: false,
  },
  {
    id: 'c_beacon_8',
    x: -0.41,
    y: -0.44,
    sectorId: 8,
    category: 'beacon',
    title: 'Маяк VIII',
    notes: 'Стабілізатор реальності Сектора VIII (Іскажоні Джунглі).',
    gmOnly: false,
  },
];

// Глобальні силуети руїн Предтеч на континенті (декоративно-лорні маркери в стилі Horizon)
export const CONTINENT_RUIN_SILHOUETTES = [
  { x: 0.31, y: -0.26, sectorId: 2, size: 'major', angle: 0.4, label: 'Ребра Верфі-2' },
  { x: 0.54, y: -0.24, sectorId: 2, size: 'minor', angle: 1.1 },
  { x: 0.46, y: 0.08, sectorId: 3, size: 'major', angle: -0.3, label: 'Камертонний Кільце-Шпиль' },
  { x: 0.32, y: 0.27, sectorId: 4, size: 'major', angle: 0.9, label: 'Ворота Доку IV' },
  { x: 0.49, y: 0.33, sectorId: 4, size: 'minor', angle: 2.1 },
  { x: 0.11, y: 0.47, sectorId: 5, size: 'major', angle: 0.15, label: 'Зруйнована Естакада' },
  { x: -0.14, y: 0.48, sectorId: 5, size: 'minor', angle: -0.7 },
  { x: -0.33, y: 0.31, sectorId: 6, size: 'major', angle: 0.65, label: 'Громова Башта' },
  { x: -0.46, y: 0.10, sectorId: 7, size: 'major', angle: -0.5, label: 'Станція Корони' },
  { x: -0.42, y: -0.10, sectorId: 7, size: 'minor', angle: 1.4 },
  { x: -0.33, y: -0.34, sectorId: 8, size: 'major', angle: 0.25, label: 'Розщеплена Піраміда' },
  { x: -0.52, y: -0.28, sectorId: 8, size: 'minor', angle: -1.1 },
];

export const MARKER_CATEGORIES = {
  ciel: { label: 'Ядро СІЕЛЬ', color: '#e2c275', glyph: '◈' },
  beacon: { label: 'Маяк Архангела', color: '#67e8f9', glyph: '▲' },
  metro: { label: 'Вагон Метро / Хаб', color: '#34d399', glyph: '⬢' },
  biodome: { label: 'Біокупол / Оранжерея', color: '#5eead4', glyph: '◎' },
  ruin_major: { label: 'Глобальна Руїна', color: '#d4a853', glyph: '✦' },
  ruin_minor: { label: 'Мала Руїна', color: '#c4a66a', glyph: '◇' },
  terminal: { label: 'Стела / Шлюз', color: '#7dd3fc', glyph: '◆' },
  crystal: { label: 'Аура-кристал', color: '#34d399', glyph: '✧' },
  camp: { label: 'Табір / Міст', color: '#cbd5e1', glyph: '⌂' },
  automaton: { label: 'Автоматони / Депо', color: '#eab308', glyph: '⚙' },
  anomaly: { label: 'Аномалія / Загроза', color: '#d96c5a', glyph: '⚠' },
  fauna: { label: 'Ареал фауни', color: '#86efac', glyph: '✿' },
  note: { label: 'Нотатка', color: '#ebe6da', glyph: '●' },
};

export function getSectorById(id) {
  return SECTORS.find((s) => s.id === Number(id)) || SECTORS[1];
}
