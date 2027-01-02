/**
 * ЕНТРОПІЯ — Рендерер Континенту (Рівень 1: Ковчег Вавилонії)
 *  - Несиметричний дикий континент, вирощений поверх стародавнього кільцевого фундаменту Ковчега.
 *  - Природні географічні межі секторів (гірські хребти, розломи, річки — жодних прямих ліній).
 *  - Жива об'ємна димка туману війни (2 шари плаваючих хмар + м'які розмиті краї).
 *  - Силуети руїн Предтеч (Horizon) та біокуполів, маркери, Live Ping.
 */

import { SeededNoise2D, smoothstep, lerp, clamp } from './noise.js';
import { SECTORS, CONTINENT_RUIN_SILHOUETTES, MARKER_CATEGORIES } from '../data/world_lore.js';

const BAKE_SIZE = 768;
const WORLD_SPAN = 1.0; // Координати світу x, y в [-1..1]

export class ContinentRenderer {
  constructor(mistCanvas) {
    this.mistCanvas = mistCanvas;
    this.noise = new SeededNoise2D(2027);
    this.warpNoise = new SeededNoise2D(9107);
    this.borderNoise = new SeededNoise2D(4513);

    this.terrainDayCanvas = document.createElement('canvas');
    this.terrainNightCanvas = document.createElement('canvas');
    this.terrainDayCanvas.width = this.terrainNightCanvas.width = BAKE_SIZE;
    this.terrainDayCanvas.height = this.terrainNightCanvas.height = BAKE_SIZE;

    // Зберігаємо карту секторів і висот для швидкого hit-test та маски димки
    this.sectorMap = new Int8Array(BAKE_SIZE * BAKE_SIZE);
    this.elevMap = new Float32Array(BAKE_SIZE * BAKE_SIZE);
    this.mistMaskCanvas = document.createElement('canvas');
    this.mistMaskCanvas.width = this.mistMaskCanvas.height = 512;
    this.mistCompositeCanvas = document.createElement('canvas');
    this.mistCompositeCanvas.width = this.mistCompositeCanvas.height = 512;
    this.cachedUnlockSig = '';

    this.bakeTerrain();
  }

  sampleSectorAndBorder(wx, wy) {
    const r = Math.hypot(wx, wy);
    // Внутрішній кільцевий рів Цитаделі Сіель із легким природним викривленням
    const innerWarp = (this.borderNoise.fbm(wx * 4.5 + 3.1, wy * 4.5 - 1.7, 3) - 0.5) * 0.036;
    if (r + innerWarp < 0.19) {
      const distEdge = Math.abs(r + innerWarp - 0.19);
      return { sectorId: 0, borderDist: distEdge, isInnerMoat: distEdge < 0.018 };
    }

    // Природне викривлення кута сектора (хребти, річкові вододіли, тектонічні розломи)
    const warpLarge = (this.borderNoise.fbm(wx * 2.15 + 1.4, wy * 2.15 + 5.2, 4) - 0.5) * 0.62;
    const warpFine = (this.warpNoise.fbm(wx * 5.6 - 2.3, wy * 5.6 + 3.4, 3) - 0.5) * 0.14;
    const angDeg = (Math.atan2(wy, wx) * 180) / Math.PI + (warpLarge + warpFine) * 44;

    // Початковий кут Сектора I = -90° (Північ), крок 45°
    const shifted = ((angDeg + 112.5) % 360 + 360) % 360;
    const sectorIdx = Math.floor(shifted / 45) + 1; // 1..8
    const posInSector = shifted % 45;
    const degToEdge = Math.min(posInSector, 45 - posInSector);
    const borderDist = (degToEdge * Math.PI) / 180 * Math.max(0.18, r);
    const moatDist = Math.abs(r + innerWarp - 0.19);
    return {
      sectorId: sectorIdx,
      borderDist: Math.min(borderDist, moatDist),
      isInnerMoat: moatDist < 0.018,
    };
  }

  sampleElevation(wx, wy) {
    // Базовий асиметричний дикий континент на основі кільця Ковчега
    const wX = wx + (this.warpNoise.fbm(wx * 1.9 + 4.1, wy * 1.9 - 2.8, 3) - 0.5) * 0.24;
    const wY = wy + (this.warpNoise.fbm(wx * 1.9 - 3.3, wy * 1.9 + 1.9, 3) - 0.5) * 0.24;
    const rBase = Math.hypot(wX * 0.96, wY * 1.03);

    // Асиметричні півострови, фіорди та розколоті уламки архіпелагу
    const theta = Math.atan2(wy, wx);
    const asym =
      0.11 * Math.sin(theta * 2.0 + 0.6) +
      0.075 * Math.cos(theta * 3.0 - 0.9) +
      0.045 * Math.sin(theta * 5.0 + 1.8) -
      0.08 * Math.exp(-Math.pow((theta - 0.78) * 1.7, 2)) + // Глибока затока на південному сході
      0.07 * Math.exp(-Math.pow((theta + 1.55) * 1.6, 2)) + // Північний мис Карантинних Садів
      0.21 * Math.exp(-Math.pow((theta + 0.785) * 1.45, 2)); // Повноцінний північно-східний мис Сектора II (Іржаві Пустки)

    const coastNoise = (this.noise.fbm(wX * 3.1 + 7.2, wY * 3.1 - 4.4, 5) - 0.5) * 0.34;
    const fineArchipelago = (this.noise.ridgedFbm(wx * 7.2 + 2.0, wy * 7.2 + 8.1, 3) - 0.55) * 0.14;
    const shelfRadius = 0.72 + asym + coastNoise;

    let land = 1.0 - smoothstep(shelfRadius - 0.13, shelfRadius + 0.06, rBase);
    // Острови-уламки біля краю (додаткові шлакові острівці біля Сектора II)
    const isSector2Zone = theta > -1.18 && theta < -0.35;
    if (rBase > shelfRadius - 0.04 && rBase < shelfRadius + (isSector2Zone ? 0.21 : 0.17)) {
      land = Math.max(
        land,
        smoothstep(isSector2Zone ? 0.0 : 0.02, 0.13, fineArchipelago) *
          (1 - smoothstep(shelfRadius, shelfRadius + (isSector2Zone ? 0.21 : 0.17), rBase)) *
          (isSector2Zone ? 0.78 : 0.68)
      );
    }

    // Рельєф, хребти, природні кордони секторів
    const sb = this.sampleSectorAndBorder(wx, wy);
    let elev = land * (0.28 + 0.52 * this.noise.fbm(wX * 4.2 + 11.1, wY * 4.2 - 7.3, 5));

    if (land > 0.05) {
      // Хребти вздовж тектонічних меж секторів (утворюють природний поділ)
      const ridgeNoise = this.noise.ridgedFbm(wx * 8.5 + 1.1, wy * 8.5 + 2.9, 4);
      const borderMountain = Math.exp(-Math.pow(sb.borderDist / 0.042, 2)) * (0.32 + 0.32 * ridgeNoise);
      if (sb.sectorId !== 0) {
        elev += borderMountain * land;
      }
      // Внутрішній кільцевий канал навколо Цитаделі Сіель
      const moat = Math.exp(-Math.pow((Math.hypot(wx, wy) - 0.19) / 0.014, 2));
      if (moat > 0.25) {
        elev = lerp(elev, 0.03, smoothstep(0.25, 0.85, moat));
      }
      // Піднята платформа Сіель у центрі
      if (sb.sectorId === 0) {
        elev = Math.max(elev, 0.58 + 0.14 * ridgeNoise);
      }
    }

    // Головна річка Сектора I («Смарагдовий Потік» — узгоджена з картою регіону Рівня 2)
    let isRiver = false;
    if (wy <= -0.19 && wy >= -0.78 && land > 0.2) {
      const s1RiverX = 0.038 + 0.032 * Math.sin((wy + 0.19) * 9.0) + 0.014 * Math.sin(wy * 22.0);
      const riverHalfW = wy < -0.62 ? 0.014 : 0.0085;
      if (Math.abs(wx - s1RiverX) < riverHalfW) {
        isRiver = true;
        elev = Math.min(elev, 0.105);
      }
    }

    // Природна річкова мережа / каньйони вглиб континенту
    if (!isRiver) {
      const riverField = Math.abs(this.warpNoise.fbm(wx * 3.4 - 5.1, wy * 3.4 + 2.4, 4) - 0.5);
      isRiver = sb.sectorId !== 0 && land > 0.3 && elev < 0.72 && riverField < 0.011 && Math.hypot(wx, wy) > 0.22;
      if (isRiver) {
        elev = Math.min(elev, 0.09);
      }
    }

    return { elev: clamp(elev, 0, 1.25), sectorId: sb.sectorId, borderDist: sb.borderDist, isRiver };
  }

  bakeTerrain() {
    const dCtx = this.terrainDayCanvas.getContext('2d');
    const nCtx = this.terrainNightCanvas.getContext('2d');
    const dImg = dCtx.createImageData(BAKE_SIZE, BAKE_SIZE);
    const nImg = nCtx.createImageData(BAKE_SIZE, BAKE_SIZE);
    const dd = dImg.data;
    const nd = nImg.data;

    // 1. Розрахунок висот і секторів
    for (let py = 0; py < BAKE_SIZE; py++) {
      const wy = (py / (BAKE_SIZE - 1)) * 2 - 1;
      for (let px = 0; px < BAKE_SIZE; px++) {
        const wx = (px / (BAKE_SIZE - 1)) * 2 - 1;
        const { elev, sectorId } = this.sampleElevation(wx, wy);
        const i = py * BAKE_SIZE + px;
        this.elevMap[i] = elev;
        this.sectorMap[i] = sectorId;
      }
    }

    // 2. Розфарбування біомів + Directional NW hillshading + контурні лінії висот
    const seaLevel = 0.14;
    for (let py = 0; py < BAKE_SIZE; py++) {
      const wy = (py / (BAKE_SIZE - 1)) * 2 - 1;
      for (let px = 0; px < BAKE_SIZE; px++) {
        const wx = (px / (BAKE_SIZE - 1)) * 2 - 1;
        const rDist = Math.hypot(wx, wy);
        const boxEdge = Math.max(Math.abs(wx), Math.abs(wy));
        const i = py * BAKE_SIZE + px;
        const e = this.elevMap[i];
        const sid = this.sectorMap[i];
        const sec = SECTORS[sid] || SECTORS[1];
        const idx4 = i * 4;

        // Градієнт рельєфу для освітлення NW → SE
        const ex = this.elevMap[py * BAKE_SIZE + Math.min(BAKE_SIZE - 1, px + 1)] - this.elevMap[py * BAKE_SIZE + Math.max(0, px - 1)];
        const ey = this.elevMap[Math.min(BAKE_SIZE - 1, py + 1) * BAKE_SIZE + px] - this.elevMap[Math.max(0, py - 1) * BAKE_SIZE + px];
        const shade = clamp(1.0 + (-ex * 1.9 - ey * 1.9) * 14.0, 0.56, 1.32);

        let r, g, b, nr, ng, nb, pixelAlpha;
        if (e < seaLevel) {
          // Глибокий океан, шельф та затоки (плавно розчиняються у фон океану)
          const depth = clamp(e / seaLevel, 0, 1);
          const shelfAlpha = smoothstep(0.28, 0.96, depth) * (1 - smoothstep(0.74, 0.96, Math.max(rDist * 0.92, boxEdge)));
          pixelAlpha = Math.round(255 * clamp(shelfAlpha, 0, 1));
          r = lerp(9, 25, depth * depth);
          g = lerp(20, 56, depth * depth);
          b = lerp(31, 74, depth * depth);
          // Піниста тонка лінія прибою біля берега
          if (e > seaLevel - 0.012) {
            const foam = smoothstep(seaLevel - 0.012, seaLevel, e);
            r = lerp(r, 152, foam * 0.48);
            g = lerp(g, 198, foam * 0.48);
            b = lerp(b, 206, foam * 0.48);
          }
          nr = r * 0.52;
          ng = g * 0.62;
          nb = b * 0.78;
        } else {
          // Суша + плавне змішування з сусіднім біомом
          pixelAlpha = Math.round(255 * (1 - smoothstep(0.93, 0.995, boxEdge)));
          const hNorm = clamp((e - seaLevel) / 0.86, 0, 1);
          let br = lerp(sec.biomeColor[0], sec.biomeHigh[0], smoothstep(0.15, 0.85, hNorm));
          let bg = lerp(sec.biomeColor[1], sec.biomeHigh[1], smoothstep(0.15, 0.85, hNorm));
          let bb = lerp(sec.biomeColor[2], sec.biomeHigh[2], smoothstep(0.15, 0.85, hNorm));

          // Високогір'я / кам'яні хребти
          if (hNorm > 0.72) {
            const peak = smoothstep(0.72, 1.0, hNorm);
            br = lerp(br, 192, peak * 0.62);
            bg = lerp(bg, 188, peak * 0.62);
            bb = lerp(bb, 178, peak * 0.58);
          }

          // Делікатні топографічні ізолінії
          const contourPos = (hNorm * 11) % 1;
          const contour = contourPos < 0.055 ? 0.88 : 1.0;

          // Сектор VIII («Іскажоні Джунглі»): органічні розломи кольору
          if (sid === 8) {
            const vein = this.warpNoise.ridgedFbm(wx * 9.5, wy * 9.5, 3);
            if (vein > 0.72) {
              const vt = smoothstep(0.72, 0.9, vein);
              br = lerp(br, 198, vt * 0.55);
              bg = lerp(bg, 94, vt * 0.42);
              bb = lerp(bb, 88, vt * 0.45);
            }
          }

          r = br * shade * contour;
          g = bg * shade * contour;
          b = bb * shade * contour;

          // Нічна палітра (біолюмінесцентні акценти у Секторі I та Секторі 0)
          const nBase = sec.biomeNight;
          nr = lerp(nBase[0], br * 0.28, hNorm * 0.55) * shade;
          ng = lerp(nBase[1], bg * 0.34, hNorm * 0.55) * shade;
          nb = lerp(nBase[2], bb * 0.42, hNorm * 0.55) * shade;
          if (sid === 1 && hNorm > 0.16 && hNorm < 0.62) {
            const spore = this.noise.fbm((px / BAKE_SIZE) * 18, (py / BAKE_SIZE) * 18, 2);
            if (spore > 0.58) {
              const sp = smoothstep(0.58, 0.74, spore);
              ng += sp * 36;
              nb += sp * 28;
            }
          }
          if (sid === 8) {
            const warpGlow = this.warpNoise.ridgedFbm((px / BAKE_SIZE) * 16, (py / BAKE_SIZE) * 16, 2);
            if (warpGlow > 0.76) {
              nr += 44 * smoothstep(0.76, 0.9, warpGlow);
              nb += 22 * smoothstep(0.76, 0.9, warpGlow);
            }
          }
        }

        dd[idx4] = clamp(r, 0, 255);
        dd[idx4 + 1] = clamp(g, 0, 255);
        dd[idx4 + 2] = clamp(b, 0, 255);
        dd[idx4 + 3] = pixelAlpha;

        nd[idx4] = clamp(nr, 0, 255);
        nd[idx4 + 1] = clamp(ng, 0, 255);
        nd[idx4 + 2] = clamp(nb, 0, 255);
        nd[idx4 + 3] = pixelAlpha;
      }
    }

    dCtx.putImageData(dImg, 0, 0);
    nCtx.putImageData(nImg, 0, 0);
    this.drawSubtleArkTraces(dCtx, false);
    this.drawSubtleArkTraces(nCtx, true);
  }

  // Тонкі напівстерті контури стародавньої геометрії Ковчега під дикою природою
  drawSubtleArkTraces(ctx, isNight) {
    const cx = BAKE_SIZE / 2;
    const cy = BAKE_SIZE / 2;
    ctx.save();
    ctx.strokeStyle = isNight ? 'rgba(125, 211, 252, 0.16)' : 'rgba(212, 168, 83, 0.16)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(cx, cy, BAKE_SIZE * 0.095, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = isNight ? 'rgba(56, 189, 248, 0.09)' : 'rgba(235, 230, 218, 0.09)';
    ctx.setLineDash([6, 16]);
    ctx.beginPath();
    ctx.arc(cx, cy, BAKE_SIZE * 0.315, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Загальні силуети руїн Предтеч на поверхні материка
    for (const ruin of CONTINENT_RUIN_SILHOUETTES) {
      const rx = ((ruin.x + 1) / 2) * BAKE_SIZE;
      const ry = ((ruin.y + 1) / 2) * BAKE_SIZE;
      const rad = ruin.size === 'major' ? 14 : 7;
      ctx.save();
      ctx.translate(rx, ry);
      ctx.rotate(ruin.angle || 0);
      ctx.strokeStyle = isNight ? 'rgba(212, 168, 83, 0.38)' : 'rgba(212, 168, 83, 0.48)';
      ctx.lineWidth = ruin.size === 'major' ? 1.8 : 1.1;
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0.3, Math.PI * 1.65);
      ctx.stroke();
      ctx.fillStyle = isNight ? 'rgba(212, 168, 83, 0.18)' : 'rgba(42, 34, 24, 0.55)';
      ctx.beginPath();
      ctx.moveTo(0, -rad * 0.6);
      ctx.lineTo(rad * 0.5, 0);
      ctx.lineTo(0, rad * 0.6);
      ctx.lineTo(-rad * 0.5, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  ensureMistMask(unlockedSectors) {
    const sig = SECTORS.map((s) => (unlockedSectors[s.id] ? '1' : '0')).join('');
    if (sig === this.cachedUnlockSig) return;
    this.cachedUnlockSig = sig;

    const M = this.mistMaskCanvas.width;
    const raw = document.createElement('canvas');
    raw.width = raw.height = M;
    const rCtx = raw.getContext('2d');
    const img = rCtx.createImageData(M, M);
    const d = img.data;

    for (let py = 0; py < M; py++) {
      const sy = Math.min(BAKE_SIZE - 1, Math.round((py / (M - 1)) * (BAKE_SIZE - 1)));
      for (let px = 0; px < M; px++) {
        const sx = Math.min(BAKE_SIZE - 1, Math.round((px / (M - 1)) * (BAKE_SIZE - 1)));
        const idx = sy * BAKE_SIZE + sx;
        const sid = this.sectorMap[idx];
        const elev = this.elevMap[idx];
        const isLocked = !unlockedSectors[sid];
        const out = (py * M + px) * 4;
        if (isLocked && elev > 0.08) {
          d[out] = 255;
          d[out + 1] = 255;
          d[out + 2] = 255;
          // Легка прозорість на вершинах піків, щоб крізь димку проглядав рельєф
          d[out + 3] = elev > 0.68 ? 195 : 242;
        } else {
          d[out + 3] = 0;
        }
      }
    }
    rCtx.putImageData(img, 0, 0);

    // Розмиваємо маску для плавного розсіювання димки по природних хребтах
    const mCtx = this.mistMaskCanvas.getContext('2d');
    mCtx.clearRect(0, 0, M, M);
    mCtx.filter = 'blur(11px)';
    mCtx.drawImage(raw, 0, 0);
    mCtx.filter = 'none';
  }

  getSectorAtWorld(wx, wy) {
    if (Math.abs(wx) > WORLD_SPAN || Math.abs(wy) > WORLD_SPAN) return null;
    const px = clamp(Math.round(((wx + 1) / 2) * (BAKE_SIZE - 1)), 0, BAKE_SIZE - 1);
    const py = clamp(Math.round(((wy + 1) / 2) * (BAKE_SIZE - 1)), 0, BAKE_SIZE - 1);
    const elev = this.elevMap[py * BAKE_SIZE + px];
    if (elev < 0.14) return null;
    return this.sectorMap[py * BAKE_SIZE + px];
  }

  render(ctx, viewW, viewH, camera, state, timeSec) {
    const isNight = state.lighting === 'bionight';
    const isGM = state.role === 'gm';
    const baseRadius = Math.min(viewW, viewH) * 0.44 * camera.zoom;
    const cx = viewW * 0.5 - camera.x * baseRadius;
    const cy = viewH * 0.5 - camera.y * baseRadius;

    // 1. Фон океану з легким картографічним градієнтом
    const bg = ctx.createRadialGradient(cx, cy, baseRadius * 0.15, cx, cy, Math.max(viewW, viewH) * 0.9);
    if (isNight) {
      bg.addColorStop(0, '#0c1c28');
      bg.addColorStop(0.6, '#07111a');
      bg.addColorStop(1, '#04090f');
    } else {
      bg.addColorStop(0, '#122633');
      bg.addColorStop(0.58, '#0a1620');
      bg.addColorStop(1, '#060d14');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, viewW, viewH);

    // Тонкі навігаційні кільця (відчуття картографічного атласу Ковчега)
    ctx.save();
    ctx.strokeStyle = isNight ? 'rgba(125, 211, 252, 0.06)' : 'rgba(235, 230, 218, 0.05)';
    ctx.lineWidth = 1;
    for (const rr of [0.85, 1.05, 1.28]) {
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // 2. Запечений рельєф континенту
    const srcCanvas = isNight ? this.terrainNightCanvas : this.terrainDayCanvas;
    ctx.drawImage(srcCanvas, cx - baseRadius, cy - baseRadius, baseRadius * 2, baseRadius * 2);

    // 3. Компас сторін світу на воді
    this.drawCompassRose(ctx, cx, cy, baseRadius, isNight);

    // 4. Жива об'ємна димка туману війни на закритих секторах
    this.ensureMistMask(state.unlockedSectors);
    const mc = this.mistCompositeCanvas;
    const mCtx = mc.getContext('2d');
    const M = mc.width;
    mCtx.clearRect(0, 0, M, M);
    mCtx.globalCompositeOperation = 'source-over';
    mCtx.globalAlpha = 1;
    mCtx.drawImage(this.mistMaskCanvas, 0, 0);

    // Підкладка димки + 2 повільно пливучі хмарні шари
    mCtx.globalCompositeOperation = 'source-atop';
    mCtx.fillStyle = isNight ? 'rgba(12, 24, 34, 0.78)' : 'rgba(182, 196, 206, 0.56)';
    mCtx.fillRect(0, 0, M, M);

    const drift1X = ((timeSec * 9) % M);
    const drift1Y = ((timeSec * 3.5) % M);
    mCtx.globalAlpha = isNight ? 0.55 : 0.72;
    this.drawTiledImage(mCtx, this.mistCanvas, drift1X, drift1Y, M, M);

    const drift2X = (M - ((timeSec * 5.2) % M));
    const drift2Y = ((timeSec * 6.4) % M);
    mCtx.globalAlpha = isNight ? 0.42 : 0.52;
    this.drawTiledImage(mCtx, this.mistCanvas, drift2X, drift2Y, M, M);
    mCtx.globalAlpha = 1;
    mCtx.globalCompositeOperation = 'source-over';

    ctx.save();
    // Для Майстра димка напівпрозора, щоб бачити карту під нею
    ctx.globalAlpha = isGM ? 0.46 : 0.94;
    ctx.drawImage(mc, cx - baseRadius, cy - baseRadius, baseRadius * 2, baseRadius * 2);
    ctx.restore();

    // 5. Назви секторів (акуратна картографічна типографіка)
    this.drawSectorLabels(ctx, cx, cy, baseRadius, state, isNight);

    // 6. Маркери континенту
    this.drawMarkers(ctx, cx, cy, baseRadius, state, isNight, timeSec);

    // 7. Живі Ping-кільця
    this.drawPings(ctx, cx, cy, baseRadius, state.pings, timeSec);
  }

  drawTiledImage(ctx, img, ox, oy, w, h) {
    const iw = img.width;
    const ih = img.height;
    const startX = (((ox % iw) + iw) % iw) - iw;
    const startY = (((oy % ih) + ih) % ih) - ih;
    for (let y = startY; y < h; y += ih) {
      for (let x = startX; x < w; x += iw) {
        ctx.drawImage(img, x, y);
      }
    }
  }

  drawCompassRose(ctx, cx, cy, baseRadius, isNight) {
    const r = baseRadius * 0.94;
    ctx.save();
    ctx.font = '600 11px "Cinzel", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isNight ? 'rgba(125, 211, 252, 0.45)' : 'rgba(212, 168, 83, 0.52)';
    const pts = [
      { l: 'ПН', a: -Math.PI / 2 },
      { l: 'СХ', a: 0 },
      { l: 'ПД', a: Math.PI / 2 },
      { l: 'ЗХ', a: Math.PI },
    ];
    for (const p of pts) {
      ctx.fillText(p.l, cx + Math.cos(p.a) * r, cy + Math.sin(p.a) * r);
    }
    ctx.restore();
  }

  drawSectorLabels(ctx, cx, cy, baseRadius, state, isNight) {
    const isGM = state.role === 'gm';
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const sec of SECTORS) {
      const unlocked = !!state.unlockedSectors[sec.id];
      const hovered = state.hoveredSectorId === sec.id;
      let lx = cx;
      let ly = cy;
      if (sec.id !== 0) {
        const rad = (sec.baseAngleDeg * Math.PI) / 180;
        const dist = baseRadius * 0.46;
        lx = cx + Math.cos(rad) * dist;
        ly = cy + Math.sin(rad) * dist;
      }

      if (!unlocked && !isGM) {
        // Для гравців над закритою димкою лише ледь помітний римський номер сектора
        ctx.font = '600 12px "Cinzel", Georgia, serif';
        ctx.fillStyle = isNight ? 'rgba(148, 178, 198, 0.48)' : 'rgba(235, 230, 218, 0.56)';
        ctx.fillText(sec.id === 0 ? '0' : sec.numeral, lx, ly);
        continue;
      }

      const title = sec.id === 0 ? 'СІЕЛЬ' : `${sec.numeral} · ${sec.shortName}`;
      ctx.font = hovered || sec.hasRegionMap ? '700 12px "Cinzel", Georgia, serif' : '600 11px "Cinzel", Georgia, serif';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(4, 9, 15, 0.85)';
      ctx.strokeText(title, lx, ly);
      ctx.fillStyle = hovered
        ? '#f5dfaa'
        : unlocked
          ? sec.id === 1
            ? '#a7f3d0'
            : '#ebe6da'
          : 'rgba(235, 230, 218, 0.55)';
      ctx.fillText(title, lx, ly);

      if (sec.hasRegionMap && unlocked) {
        ctx.font = '500 9.5px "Inter", sans-serif';
        ctx.fillStyle = isNight ? 'rgba(103, 232, 249, 0.85)' : 'rgba(52, 211, 153, 0.9)';
        ctx.strokeText('Клік — увійти в регіон', lx, ly + 15);
        ctx.fillText('Клік — увійти в регіон', lx, ly + 15);
      }
    }
    ctx.restore();
  }

  drawMarkers(ctx, cx, cy, baseRadius, state, isNight, timeSec) {
    const isGM = state.role === 'gm';
    for (const m of state.continentMarkers) {
      if (m.gmOnly && !isGM) continue;
      if (m.sectorId !== undefined && !state.unlockedSectors[m.sectorId] && !isGM) continue;

      const sx = cx + m.x * baseRadius;
      const sy = cy + m.y * baseRadius;
      const cat = MARKER_CATEGORIES[m.category] || MARKER_CATEGORIES.note;
      const isSelected = state.selected?.type === 'continent_marker' && state.selected?.id === m.id;
      const isBeacon = m.category === 'beacon' || m.category === 'ciel';
      const pulse = isBeacon ? 0.82 + 0.18 * Math.sin(timeSec * 2.2 + sx * 0.02) : 1;

      ctx.save();
      if (isSelected || isBeacon) {
        ctx.beginPath();
        ctx.arc(sx, sy, isSelected ? 15 : 11 * pulse, 0, Math.PI * 2);
        ctx.fillStyle = isSelected ? 'rgba(212, 168, 83, 0.25)' : isNight ? 'rgba(56, 189, 248, 0.18)' : 'rgba(212, 168, 83, 0.14)';
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(sx, sy, isSelected ? 8.5 : 6.5, 0, Math.PI * 2);
      ctx.fillStyle = m.gmOnly ? '#3b1c1c' : '#09121a';
      ctx.fill();
      ctx.lineWidth = isSelected ? 2.2 : 1.5;
      ctx.strokeStyle = isSelected ? '#ebe6da' : cat.color;
      ctx.stroke();

      ctx.font = '700 9px sans-serif';
      ctx.fillStyle = cat.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cat.glyph, sx, sy + 0.5);

      if (isSelected) {
        ctx.font = '600 11px "Inter", sans-serif';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(4, 9, 15, 0.9)';
        ctx.strokeText(m.title, sx, sy - 16);
        ctx.fillStyle = '#ebe6da';
        ctx.fillText(m.title, sx, sy - 16);
      }
      ctx.restore();
    }
  }

  drawPings(ctx, cx, cy, baseRadius, pings, timeSec) {
    if (!pings || !pings.length) return;
    for (const p of pings) {
      if (p.tier !== 'continent') continue;
      const age = timeSec - p.createdAt;
      if (age < 0 || age > 3.2) continue;
      const sx = cx + p.x * baseRadius;
      const sy = cy + p.y * baseRadius;
      const t = (age % 1.05) / 1.05;
      const alpha = (1 - t) * (1 - age / 3.4);
      ctx.save();
      ctx.strokeStyle = `rgba(212, 168, 83, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(sx, sy, 10 + t * 52, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  screenToWorld(sx, sy, viewW, viewH, camera) {
    const baseRadius = Math.min(viewW, viewH) * 0.44 * camera.zoom;
    const cx = viewW * 0.5 - camera.x * baseRadius;
    const cy = viewH * 0.5 - camera.y * baseRadius;
    return { x: (sx - cx) / baseRadius, y: (sy - cy) / baseRadius };
  }

  hitTestMarker(wx, wy, viewW, viewH, camera, state) {
    const baseRadius = Math.min(viewW, viewH) * 0.44 * camera.zoom;
    const hitWorldR = 14 / baseRadius;
    const isGM = state.role === 'gm';
    for (const m of state.continentMarkers) {
      if (m.gmOnly && !isGM) continue;
      if (m.sectorId !== undefined && !state.unlockedSectors[m.sectorId] && !isGM) continue;
      if (Math.hypot(wx - m.x, wy - m.y) <= hitWorldR) return m;
    }
    return null;
  }
}
