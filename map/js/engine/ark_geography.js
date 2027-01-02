/**
 * ЕНТРОПІЯ — Єдина географія Ковчега Вавилонії (ark_geography.js)
 * Спільна математична модель форми континенту, секторних кордонів, річок Сектора I
 * та ізотропної проєкції 1:1 між картою Континенту (Рівень 1) і картою Регіону (Рівень 2).
 */

import { SeededNoise2D, smoothstep, lerp, clamp } from './noise.js';

export const SECTOR1_PROJECTION = {
  cx0: 0.0,
  cy0: -0.535,
  kmPerUnit: 80.0,
  widthKm: 50,
  heightKm: 66,
  halfW: 25,
  halfH: 33,
};

const ARK_NOISE = new SeededNoise2D(2027);
const ARK_WARP_NOISE = new SeededNoise2D(9107);
const ARK_BORDER_NOISE = new SeededNoise2D(4513);

// Кути поділу 8 секторів (сума = 360°), зміщені від -109.0° (західна межа Сектора I):
// S1: 38° (-109..-71, центр -90° ПН), S2: 53° (-71..-18, центр -44.5°),
// S3: 43°, S4: 44°, S5: 44°, S6: 45°, S7: 45°, S8: 48° (-157..-109, центр -133°)
export const ARK_SECTOR_CUTS = [0, 38, 91, 134, 178, 222, 267, 312, 360];
export const ARK_SECTOR_SHIFT_DEG = 109.0;
export const ARK_MOAT_RADIUS = 0.185;
export const ARK_SEA_LEVEL = 0.14;

export function regionKmToContinent(rx, ry) {
  return {
    x: SECTOR1_PROJECTION.cx0 + rx / SECTOR1_PROJECTION.kmPerUnit,
    y: SECTOR1_PROJECTION.cy0 + ry / SECTOR1_PROJECTION.kmPerUnit,
  };
}

export function continentToRegionKm(cx, cy) {
  return {
    x: (cx - SECTOR1_PROJECTION.cx0) * SECTOR1_PROJECTION.kmPerUnit,
    y: (cy - SECTOR1_PROJECTION.cy0) * SECTOR1_PROJECTION.kmPerUnit,
  };
}

// Єдина річкова мережа Сектора I (у км карти регіону; автоматично проєктується на континент)
export const ARK_SECTOR1_RIVERS_KM = [
  // 0: Головний «Смарагдовий Потік» (від рову Сіель східніше Брами до естуарію в Північному морі)
  [
    [2.0, 27.2],
    [2.5, 21.8],
    [3.1, 15.2],
    [2.9, 9.5],
    [2.5, 4.8],
    [1.8, 1.2],
    [1.6, -3.8],
    [1.5, -8.5],
    [1.9, -13.6],
    [2.2, -18.0],
    [2.5, -21.4],
    [2.6, -24.2],
  ],
  // 1: Західна притока (із кратера «Геліос-04» до центру долини)
  [
    [-11.8, -8.8],
    [-9.2, -6.4],
    [-6.6, -4.0],
    [-4.8, -2.2],
    [-1.4, -0.3],
    [1.8, 1.2],
  ],
  // 2: Південно-західна притока (із Західних Скляних Нетрів)
  [
    [-11.2, 10.5],
    [-8.4, 9.0],
    [-5.6, 8.2],
    [-1.4, 8.9],
    [2.9, 9.5],
  ],
  // 3: Східна притока (із каньйону Затоплених Шпилів)
  [
    [13.0, -9.6],
    [12.4, -7.2],
    [11.6, -4.8],
    [11.2, -0.6],
    [10.7, 3.2],
    [8.8, 5.8],
    [6.8, 7.6],
    [4.6, 8.7],
    [2.9, 9.5],
  ],
];

// Північні прибережні острівці біля Сектора I (у координатах континенту, єдині для обох карт)
export const ARK_NORTH_ISLETS = [
  { rx: -11.6, ry: -27.2, radX: 2.35, radY: 1.05, rot: -0.18 },
  { rx: 11.0, ry: -26.4, radX: 2.55, radY: 1.15, rot: 0.14 },
];

// Попередньо спроєктовані річки в координатах континенту для швидкого пошуку відстані
const ARK_SECTOR1_RIVERS_CONT = ARK_SECTOR1_RIVERS_KM.map((pts) =>
  pts.map(([rx, ry]) => [
    SECTOR1_PROJECTION.cx0 + rx / SECTOR1_PROJECTION.kmPerUnit,
    SECTOR1_PROJECTION.cy0 + ry / SECTOR1_PROJECTION.kmPerUnit,
  ])
);

/**
 * Швидка відстань від точки (px, py) до ламаної pts без алокації тимчасових масивів.
 * Повертає мінімальну відстань та нормалізований параметр tAlong ∈ [0..1].
 */
export function distToPolyline(px, py, pts) {
  let minD2 = Infinity;
  let bestT = 0;
  const segCount = pts.length - 1;
  for (let i = 0; i < segCount; i++) {
    const x1 = pts[i][0];
    const y1 = pts[i][1];
    const x2 = pts[i + 1][0];
    const y2 = pts[i + 1][1];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy || 1e-12;
    let t = ((px - x1) * dx + (py - y1) * dy) / len2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const ex = px - (x1 + t * dx);
    const ey = py - (y1 + t * dy);
    const d2 = ex * ex + ey * ey;
    if (d2 < minD2) {
      minD2 = d2;
      bestT = (i + t) / segCount;
    }
  }
  return { dist: Math.sqrt(minD2), tAlong: bestT };
}

function arkDistToPolylineSq(px, py, pts, out) {
  let minD2 = Infinity;
  let bestT = 0;
  const segCount = pts.length - 1;
  for (let i = 0; i < segCount; i++) {
    const x1 = pts[i][0];
    const y1 = pts[i][1];
    const dx = pts[i + 1][0] - x1;
    const dy = pts[i + 1][1] - y1;
    const len2 = dx * dx + dy * dy || 1e-12;
    let t = ((px - x1) * dx + (py - y1) * dy) / len2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const ex = px - (x1 + t * dx);
    const ey = py - (y1 + t * dy);
    const d2 = ex * ex + ey * ey;
    if (d2 < minD2) {
      minD2 = d2;
      bestT = (i + t) / segCount;
    }
  }
  out.dist = Math.sqrt(minD2);
  out.tAlong = bestT;
}

const ARK_TMP_RIV = { dist: 0, tAlong: 0 };

export function sampleArkSectorAndBorder(wx, wy) {
  const r = Math.hypot(wx, wy);
  const innerWarp = (ARK_BORDER_NOISE.fbm(wx * 4.5 + 3.1, wy * 4.5 - 1.7, 3) - 0.5) * 0.028;
  const rWarped = r + innerWarp;
  const moatDist = Math.abs(rWarped - ARK_MOAT_RADIUS);
  const onCielNorthBridge = wy < -0.13 && wy > -0.24 && Math.abs(wx) < 0.014;
  const isMoat = moatDist < 0.016 && !onCielNorthBridge;

  if (rWarped < ARK_MOAT_RADIUS) {
    return {
      sectorId: 0,
      borderDist: moatDist,
      moatDist,
      rWarped,
      isMoat,
      onCielNorthBridge,
    };
  }

  const warpLarge = (ARK_BORDER_NOISE.fbm(wx * 2.15 + 1.4, wy * 2.15 + 5.2, 4) - 0.5) * 0.34;
  const warpFine = (ARK_WARP_NOISE.fbm(wx * 5.6 - 2.3, wy * 5.6 + 3.4, 3) - 0.5) * 0.09;
  const angDeg = (Math.atan2(wy, wx) * 180) / Math.PI + (warpLarge + warpFine) * 36;
  const shifted = (((angDeg + ARK_SECTOR_SHIFT_DEG) % 360) + 360) % 360;

  let sectorId = 1;
  let degToEdge = 45;
  for (let i = 0; i < 8; i++) {
    const a0 = ARK_SECTOR_CUTS[i];
    const a1 = ARK_SECTOR_CUTS[i + 1];
    if (shifted >= a0 && shifted < a1) {
      sectorId = i + 1;
      const d0 = shifted - a0;
      const d1 = a1 - shifted;
      degToEdge = d0 < d1 ? d0 : d1;
      break;
    }
  }
  const sectorBorderDist = ((degToEdge * Math.PI) / 180) * (r > 0.18 ? r : 0.18);
  return {
    sectorId,
    borderDist: sectorBorderDist < moatDist ? sectorBorderDist : moatDist,
    moatDist,
    rWarped,
    isMoat,
    onCielNorthBridge,
  };
}

/**
 * Єдиний семплер висоти, суші, секторів і річок для Континенту та Регіону Сектора I.
 * Якщо передано outObj, записує поля в нього без створення нового об'єкта.
 */
export function sampleArkContinent(wx, wy, outObj = null) {
  const wX = wx + (ARK_WARP_NOISE.fbm(wx * 1.9 + 4.1, wy * 1.9 - 2.8, 3) - 0.5) * 0.21;
  const wY = wy + (ARK_WARP_NOISE.fbm(wx * 1.9 - 3.3, wy * 1.9 + 1.9, 3) - 0.5) * 0.21;
  const rBase = Math.hypot(wX * 0.96, wY * 1.02);
  const theta = Math.atan2(wy, wx);

  const dS1 = theta + 1.57;
  const dS2 = theta + 0.66;
  const dS4 = theta - 0.82;
  const dS5 = theta - 1.57;
  const asym =
    0.09 * Math.sin(theta * 2.0 + 0.6) +
    0.06 * Math.cos(theta * 3.0 - 0.9) +
    0.04 * Math.sin(theta * 5.0 + 1.8) -
    0.06 * Math.exp(-(dS4 * 1.8) * (dS4 * 1.8)) +
    0.095 * Math.exp(-(dS1 * 1.95) * (dS1 * 1.95)) + // Витягнутий північний півострів Сектора I
    0.305 * Math.exp(-(dS2 * 1.18) * (dS2 * 1.18)) + // Розширений пустельний масив Сектора II («Іржаві Пустки»)
    0.215 * Math.exp(-(dS5 * 1.38) * (dS5 * 1.38)); // Південний півострів Сектора V (Маяк V на суші)

  const coastNoise = (ARK_NOISE.fbm(wX * 3.1 + 7.2, wY * 3.1 - 4.4, 5) - 0.5) * 0.28;
  const shelfRadius = Math.min(0.9, 0.72 + asym + coastNoise);

  let land = 1.0 - smoothstep(shelfRadius - 0.13, shelfRadius + 0.055, rBase);

  // Острівці-уламки архіпелагу біля узбережжя
  const isSector2Zone = theta > -1.24 && theta < -0.28;
  const archExt = isSector2Zone ? 0.15 : 0.13;
  if (rBase > shelfRadius - 0.03 && rBase < shelfRadius + archExt) {
    const fineArch = (ARK_NOISE.ridgedFbm(wx * 7.2 + 2.0, wy * 7.2 + 8.1, 3) - 0.56) * 0.14;
    const isl =
      smoothstep(isSector2Zone ? 0.0 : 0.025, 0.13, fineArch) *
      (1 - smoothstep(shelfRadius, shelfRadius + archExt, rBase)) *
      (isSector2Zone ? 0.78 : 0.65);
    if (isl > land) land = isl;
  }

  // Гарантовані 2 північні острівці біля узбережжя Сектора I (спільні для двох карт)
  if (wy < -0.78 && Math.abs(wx) < 0.28) {
    const rx = (wx - SECTOR1_PROJECTION.cx0) * SECTOR1_PROJECTION.kmPerUnit;
    const ry = (wy - SECTOR1_PROJECTION.cy0) * SECTOR1_PROJECTION.kmPerUnit;
    for (let k = 0; k < ARK_NORTH_ISLETS.length; k++) {
      const iso = ARK_NORTH_ISLETS[k];
      const dx = rx - iso.rx;
      const dy = ry - iso.ry;
      const ca = Math.cos(-iso.rot);
      const sa = Math.sin(-iso.rot);
      const lx = (dx * ca - dy * sa) / iso.radX;
      const ly = (dx * sa + dy * ca) / iso.radY;
      const wobble = (ARK_NOISE.fbm(rx * 0.45 + k * 5.2, ry * 0.45 - 1.3, 2) - 0.5) * 0.32;
      const d = Math.hypot(lx, ly) + wobble;
      if (d < 1.05) {
        const iv = 1.0 - smoothstep(0.62, 1.02, d);
        if (iv > land) land = iv;
      }
    }
  }

  // Жорсткий м'який запас від краю текстури [-1..1], щоб жоден материк не обрізався
  const boxEdge = Math.max(Math.abs(wx), Math.abs(wy));
  if (boxEdge > 0.9) {
    land *= 1.0 - smoothstep(0.9, 0.97, boxEdge);
  }

  const sb = sampleArkSectorAndBorder(wx, wy);
  let elev = land * (0.28 + 0.52 * ARK_NOISE.fbm(wX * 4.2 + 11.1, wY * 4.2 - 7.3, 5));

  if (land > 0.05) {
    const ridgeNoise = ARK_NOISE.ridgedFbm(wx * 8.5 + 1.1, wy * 8.5 + 2.9, 4);
    const borderMountain = Math.exp(-Math.pow(sb.borderDist / 0.04, 2)) * (0.31 + 0.32 * ridgeNoise);
    if (sb.sectorId !== 0) {
      elev += borderMountain * land;
    }
    // Внутрішній кільцевий канал (рів) навколо Цитаделі «СІЕЛЬ»
    if (sb.moatDist < 0.036 && !sb.onCielNorthBridge) {
      const moatFactor = Math.exp(-Math.pow(sb.moatDist / 0.013, 2));
      if (moatFactor > 0.22) {
        elev = lerp(elev, 0.028, smoothstep(0.22, 0.84, moatFactor));
      }
    }
    if (sb.onCielNorthBridge) {
      elev = Math.max(elev, 0.44);
    }
    if (sb.sectorId === 0) {
      elev = Math.max(elev, 0.58 + 0.14 * ridgeNoise);
    }
  }

  // Спільна річкова мережа Сектора I (плавне розширення естуарію без стрибків!)
  let isRiver = false;
  let riverDepth = 0;
  if (wy <= -0.17 && wy >= -0.92 && Math.abs(wx) <= 0.32 && land > 0.18 && sb.sectorId !== 0) {
    for (let ri = 0; ri < ARK_SECTOR1_RIVERS_CONT.length; ri++) {
      arkDistToPolylineSq(wx, wy, ARK_SECTOR1_RIVERS_CONT[ri], ARK_TMP_RIV);
      const isMain = ri === 0;
      const halfW = isMain
        ? lerp(0.0042, 0.0138, Math.pow(ARK_TMP_RIV.tAlong, 1.35))
        : lerp(0.0028, 0.0054, ARK_TMP_RIV.tAlong);
      if (ARK_TMP_RIV.dist < halfW * 1.45) {
        const carve = 1.0 - smoothstep(halfW * 0.65, halfW * 1.45, ARK_TMP_RIV.dist);
        if (carve > riverDepth) riverDepth = carve;
        if (ARK_TMP_RIV.dist < halfW && !sb.onCielNorthBridge) {
          isRiver = true;
          elev = Math.min(elev, lerp(0.115, 0.06, carve));
        }
      }
    }
  }

  // Природні річки в інших секторах (у Секторі I — вимкнено, щоб збігалося 1:1 із картою регіону!)
  if (!isRiver && sb.sectorId !== 0 && sb.sectorId !== 1 && land > 0.3 && elev < 0.72 && Math.hypot(wx, wy) > 0.22) {
    const riverField = Math.abs(ARK_WARP_NOISE.fbm(wx * 3.4 - 5.1, wy * 3.4 + 2.4, 4) - 0.5);
    if (riverField < 0.0105) {
      isRiver = true;
      elev = Math.min(elev, 0.092);
    }
  }

  const finalElev = clamp(elev, 0, 1.25);
  if (outObj) {
    outObj.elev = finalElev;
    outObj.land = land;
    outObj.sectorId = sb.sectorId;
    outObj.borderDist = sb.borderDist;
    outObj.moatDist = sb.moatDist;
    outObj.rWarped = sb.rWarped;
    outObj.isMoat = sb.isMoat;
    outObj.onCielNorthBridge = sb.onCielNorthBridge;
    outObj.isRiver = isRiver;
    outObj.riverDepth = riverDepth;
    return outObj;
  }
  return {
    elev: finalElev,
    land,
    sectorId: sb.sectorId,
    borderDist: sb.borderDist,
    moatDist: sb.moatDist,
    rWarped: sb.rWarped,
    isMoat: sb.isMoat,
    onCielNorthBridge: sb.onCielNorthBridge,
    isRiver,
    riverDepth,
  };
}

/**
 * Гарантує, що координата маркера або руїни знаходиться на твердій суші всередині потрібного сектора.
 */
export function snapToSectorLand(wx, wy, targetSectorId, minElev = 0.24) {
  const probe = sampleArkContinent(wx, wy);
  if (probe.sectorId === targetSectorId && probe.elev >= minElev && !probe.isRiver && !probe.isMoat) {
    return { x: wx, y: wy, snapped: false };
  }
  let best = null;
  let bestDist = Infinity;
  const angles = 24;
  for (let r = 0.015; r <= 0.34; r += 0.015) {
    for (let a = 0; a < angles; a++) {
      const ang = (a * Math.PI * 2) / angles;
      const cx = wx + Math.cos(ang) * r;
      const cy = wy + Math.sin(ang) * r;
      if (Math.abs(cx) > 0.9 || Math.abs(cy) > 0.9) continue;
      const s = sampleArkContinent(cx, cy);
      if (s.sectorId === targetSectorId && s.elev >= minElev && !s.isRiver && !s.isMoat) {
        if (r < bestDist) {
          bestDist = r;
          best = { x: cx, y: cy, snapped: true };
        }
      }
    }
    if (best) return best;
  }
  // Запасний варіант: зсув ближче до центру материка
  const dist = Math.hypot(wx, wy) || 1;
  return { x: (wx / dist) * 0.45, y: (wy / dist) * 0.45, snapped: true };
}
