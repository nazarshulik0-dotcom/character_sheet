/**
 * ЕНТРОПІЯ — Рендерер Континенту (Рівень 1: Ковчег Вавилонії, v2.2)
 *  - Використовує спільну геометрію ark_geography.js (1:1 форма Сектора I, річки й острівці).
 *  - Розширені Іржаві Пустки (Сектор II) та гарантована привʼязка всіх Маяків і руїн до суші.
 *  - Збагачена фактура біомів: дюни/тріщини Сектора II, грані солончаків III, квартали V, лісовий килим I/VII.
 *  - Мініатюрні архітектурні силуети (вежа Маяка з променем, геодезичний купол, кільця руїн).
 */

import { SeededNoise2D, smoothstep, lerp, clamp } from './noise.js';
import { SECTORS, CONTINENT_RUIN_SILHOUETTES, MARKER_CATEGORIES } from '../data/world_lore.js';
import { sampleArkContinent, snapToSectorLand, regionKmToContinent, ARK_SEA_LEVEL } from './ark_geography.js';
import { drawAtlasSprite } from './art_assets.js';

const CONT_BAKE_SIZE = 768;
const CONT_WORLD_SPAN = 1.0;

export class ContinentRenderer {
  constructor(mistCanvas) {
    this.mistCanvas = mistCanvas;
    this.artAssets = null;
    this.texNoise = new SeededNoise2D(7331);
    this.detailNoise = new SeededNoise2D(3917);

    this.terrainDayCanvas = document.createElement('canvas');
    this.terrainNightCanvas = document.createElement('canvas');
    this.terrainDayCanvas.width = this.terrainNightCanvas.width = CONT_BAKE_SIZE;
    this.terrainDayCanvas.height = this.terrainNightCanvas.height = CONT_BAKE_SIZE;

    this.sectorMap = new Int8Array(CONT_BAKE_SIZE * CONT_BAKE_SIZE);
    this.elevMap = new Float32Array(CONT_BAKE_SIZE * CONT_BAKE_SIZE);
    this.riverMap = new Float32Array(CONT_BAKE_SIZE * CONT_BAKE_SIZE);
    this.mistMaskCanvas = document.createElement('canvas');
    this.mistMaskCanvas.width = this.mistMaskCanvas.height = 512;
    this.mistCompositeCanvas = document.createElement('canvas');
    this.mistCompositeCanvas.width = this.mistCompositeCanvas.height = 512;
    this.cachedUnlockSig = '';

    // Попередньо перевіряємо та привʼязуємо декоративні силуети руїн до суші
    this.validatedRuins = CONTINENT_RUIN_SILHOUETTES.map((ruin) => {
      const snapped = snapToSectorLand(ruin.x, ruin.y, ruin.sectorId, 0.24);
      return { ...ruin, x: snapped.x, y: snapped.y };
    });

    this.bakeTerrain();
  }

  applyPaintedArt(art) {
    this.artAssets = art;
    if (!art?.continentDay) return;

    const dCtx = this.terrainDayCanvas.getContext('2d');
    dCtx.clearRect(0, 0, CONT_BAKE_SIZE, CONT_BAKE_SIZE);
    dCtx.drawImage(art.continentDay, 0, 0, CONT_BAKE_SIZE, CONT_BAKE_SIZE);

    const nCtx = this.terrainNightCanvas.getContext('2d');
    nCtx.clearRect(0, 0, CONT_BAKE_SIZE, CONT_BAKE_SIZE);
    nCtx.drawImage(art.continentDay, 0, 0, CONT_BAKE_SIZE, CONT_BAKE_SIZE);
    const nImg = nCtx.getImageData(0, 0, CONT_BAKE_SIZE, CONT_BAKE_SIZE);
    const nd = nImg.data;
    for (let i = 0; i < CONT_BAKE_SIZE * CONT_BAKE_SIZE; i++) {
      const o = i * 4;
      const a = nd[o + 3];
      if (a < 4) continue;
      const r = nd[o];
      const g = nd[o + 1];
      const b = nd[o + 2];
      const sid = this.sectorMap[i];
      const rv = this.riverMap[i];
      let nr = r * 0.25 + 3;
      let ng = g * 0.37 + 8;
      let nb = b * 0.56 + 16;
      if (rv > 0.45 || (b > 130 && g > 105 && b > r + 25)) {
        ng += 32;
        nb += 48;
      } else if (sid === 1 && g > r + 18) {
        const sp = this.texNoise.fbm((i % CONT_BAKE_SIZE) * 0.03, Math.floor(i / CONT_BAKE_SIZE) * 0.03, 2);
        if (sp > 0.56) {
          ng += (sp - 0.56) * 140;
          nb += (sp - 0.56) * 110;
        }
      } else if (sid === 8 && r > g + 26) {
        nr += 38;
        nb += 18;
      } else if (sid === 0 && r > 175 && g > 155) {
        nr += 24;
        ng += 24;
        nb += 20;
      }
      nd[o] = clamp(Math.round(nr), 0, 255);
      nd[o + 1] = clamp(Math.round(ng), 0, 255);
      nd[o + 2] = clamp(Math.round(nb), 0, 255);
    }
    nCtx.putImageData(nImg, 0, 0);

    // Дуже делікатні кільця Ковчега поверх живопису (без перекриття арт-деталей)
    dCtx.save();
    dCtx.globalAlpha = 0.5;
    this.drawSubtleArkTraces(dCtx, false);
    dCtx.restore();
    nCtx.save();
    nCtx.globalAlpha = 0.65;
    this.drawSubtleArkTraces(nCtx, true);
    nCtx.restore();
  }

  sampleElevation(wx, wy) {
    return sampleArkContinent(wx, wy);
  }

  ensureMarkersOnLand(markers) {
    if (!Array.isArray(markers)) return;
    for (const m of markers) {
      if (m.category === 'ciel' || m.sectorId === 0 || m.sectorId === undefined) continue;
      const snapped = snapToSectorLand(m.x, m.y, m.sectorId, 0.22);
      if (snapped.snapped) {
        m.x = Number(snapped.x.toFixed(4));
        m.y = Number(snapped.y.toFixed(4));
      }
    }
  }

  bakeTerrain() {
    const dCtx = this.terrainDayCanvas.getContext('2d');
    const nCtx = this.terrainNightCanvas.getContext('2d');
    const dImg = dCtx.createImageData(CONT_BAKE_SIZE, CONT_BAKE_SIZE);
    const nImg = nCtx.createImageData(CONT_BAKE_SIZE, CONT_BAKE_SIZE);
    const dd = dImg.data;
    const nd = nImg.data;

    const out = {
      elev: 0,
      land: 0,
      sectorId: 0,
      borderDist: 0,
      moatDist: 0,
      rWarped: 0,
      isMoat: false,
      onCielNorthBridge: false,
      isRiver: false,
      riverDepth: 0,
    };

    // 1. Розрахунок висот, секторів та річкових западин із єдиної моделі ark_geography.js
    for (let py = 0; py < CONT_BAKE_SIZE; py++) {
      const wy = (py / (CONT_BAKE_SIZE - 1)) * 2 - 1;
      for (let px = 0; px < CONT_BAKE_SIZE; px++) {
        const wx = (px / (CONT_BAKE_SIZE - 1)) * 2 - 1;
        sampleArkContinent(wx, wy, out);
        const i = py * CONT_BAKE_SIZE + px;
        this.elevMap[i] = out.elev;
        this.sectorMap[i] = out.sectorId;
        this.riverMap[i] = out.isRiver ? 1.0 : out.riverDepth * 0.7;
      }
    }

    // 2. Фактурне забарвлення біомів + NW hillshading + AO долин + топографічні ізолінії
    for (let py = 0; py < CONT_BAKE_SIZE; py++) {
      const wy = (py / (CONT_BAKE_SIZE - 1)) * 2 - 1;
      for (let px = 0; px < CONT_BAKE_SIZE; px++) {
        const wx = (px / (CONT_BAKE_SIZE - 1)) * 2 - 1;
        const rDist = Math.hypot(wx, wy);
        const boxEdge = Math.max(Math.abs(wx), Math.abs(wy));
        const i = py * CONT_BAKE_SIZE + px;
        const e = this.elevMap[i];
        const sid = this.sectorMap[i];
        const rv = this.riverMap[i];
        const sec = SECTORS[sid] || SECTORS[1];
        const idx4 = i * 4;

        const ex = this.elevMap[py * CONT_BAKE_SIZE + Math.min(CONT_BAKE_SIZE - 1, px + 1)] - this.elevMap[py * CONT_BAKE_SIZE + Math.max(0, px - 1)];
        const ey = this.elevMap[Math.min(CONT_BAKE_SIZE - 1, py + 1) * CONT_BAKE_SIZE + px] - this.elevMap[Math.max(0, py - 1) * CONT_BAKE_SIZE + px];
        const slope = Math.hypot(ex, ey);
        const shade = clamp(1.0 + (-ex * 2.1 - ey * 2.1) * 16.0, 0.52, 1.34);

        let r, g, b, nr, ng, nb, pixelAlpha;
        if (e < ARK_SEA_LEVEL) {
          // Глибокий океан, шельф, річкові русла та рів Сіель
          const depth = clamp(e / ARK_SEA_LEVEL, 0, 1);
          const isInlandWater = rv > 0.35 || (rDist > 0.16 && rDist < 0.22);
          const shelfAlpha = isInlandWater
            ? 1.0
            : smoothstep(0.24, 0.94, depth) * (1 - smoothstep(0.82, 0.98, Math.max(rDist * 0.94, boxEdge)));
          pixelAlpha = Math.round(255 * clamp(shelfAlpha, 0, 1));
          r = lerp(10, 32, depth * depth);
          g = lerp(24, 72, depth * depth);
          b = lerp(38, 96, depth * depth);
          if (rv > 0.5) {
            r = lerp(r, 48, 0.55);
            g = lerp(g, 134, 0.62);
            b = lerp(b, 158, 0.62);
          } else if (e > ARK_SEA_LEVEL - 0.014) {
            const foam = smoothstep(ARK_SEA_LEVEL - 0.014, ARK_SEA_LEVEL, e);
            r = lerp(r, 158, foam * 0.52);
            g = lerp(g, 204, foam * 0.52);
            b = lerp(b, 212, foam * 0.52);
          }
          nr = r * 0.48;
          ng = g * 0.66;
          nb = b * 0.84;
        } else {
          pixelAlpha = Math.round(255 * (1 - smoothstep(0.92, 0.99, boxEdge)));
          const hNorm = clamp((e - ARK_SEA_LEVEL) / 0.86, 0, 1);
          const micro = (this.detailNoise.fbm(wx * 26, wy * 26, 2) - 0.5) * 16;

          let br = lerp(sec.biomeColor[0], sec.biomeHigh[0], smoothstep(0.14, 0.82, hNorm)) + micro * 0.7;
          let bg = lerp(sec.biomeColor[1], sec.biomeHigh[1], smoothstep(0.14, 0.82, hNorm)) + micro * 0.8;
          let bb = lerp(sec.biomeColor[2], sec.biomeHigh[2], smoothstep(0.14, 0.82, hNorm)) + micro * 0.6;

          // Секторні текстури для живописного вигляду
          if (sid === 1 || sid === 7) {
            // Густий лісовий килим (дрібнозерниста крона)
            const canopy = this.texNoise.fbm(wx * 22 + 3.1, wy * 22 - 1.4, 3);
            if (canopy > 0.48 && hNorm < 0.68) {
              const cf = smoothstep(0.48, 0.78, canopy);
              br = lerp(br, 26, cf * 0.36);
              bg = lerp(bg, 82, cf * 0.32);
              bb = lerp(bb, 58, cf * 0.28);
            }
          } else if (sid === 2) {
            // Іржаві Пустки: вітрові дюни та темні шлакові смуги
            const dune = Math.sin((wx * 1.4 - wy * 0.9) * 32 + this.texNoise.fbm(wx * 8, wy * 8, 2) * 5.2);
            const rustBoost = dune * 0.5 + 0.5;
            br += rustBoost * 24 - 8;
            bg += rustBoost * 15 - 5;
            bb += rustBoost * 6 - 3;
          } else if (sid === 3) {
            // Кристалічні Солончаки: дзеркальні фасети кварцу
            const shard = this.texNoise.ridgedFbm(wx * 14 + 2.2, wy * 14 - 3.8, 3);
            if (shard > 0.64) {
              const sf = smoothstep(0.64, 0.88, shard);
              br = lerp(br, 224, sf * 0.45);
              bg = lerp(bg, 244, sf * 0.48);
              bb = lerp(bb, 252, sf * 0.52);
            }
          } else if (sid === 5) {
            // Примарний Мегаполіс: слабка сітка кварталів під пилом
            const gx = Math.abs((((wx + 2) * 28) % 1) - 0.5);
            const gy = Math.abs((((wy + 2) * 28) % 1) - 0.5);
            if (gx > 0.41 || gy > 0.41) {
              br *= 0.84;
              bg *= 0.85;
              bb *= 0.88;
            }
          } else if (sid === 8) {
            // Іскажоні Джунглі: багряні аномальні розломи
            const vein = this.detailNoise.ridgedFbm(wx * 10.5, wy * 10.5, 3);
            if (vein > 0.7) {
              const vt = smoothstep(0.7, 0.9, vein);
              br = lerp(br, 198, vt * 0.56);
              bg = lerp(bg, 88, vt * 0.44);
              bb = lerp(bb, 88, vt * 0.46);
            }
          }

          // Скельні схили та хребти між секторами
          if (slope > 0.04) {
            const cliff = smoothstep(0.04, 0.11, slope);
            br = lerp(br, 118, cliff * 0.46);
            bg = lerp(bg, 114, cliff * 0.44);
            bb = lerp(bb, 108, cliff * 0.42);
          }
          if (hNorm > 0.72) {
            const peak = smoothstep(0.72, 1.0, hNorm);
            br = lerp(br, 198, peak * 0.62);
            bg = lerp(bg, 192, peak * 0.6);
            bb = lerp(bb, 182, peak * 0.56);
          }

          // Затінення річкових берегів (ambient occlusion)
          const bankAo = rv > 0.05 ? lerp(1.0, 0.68, clamp(rv, 0, 1)) : 1.0;

          // Тонкі топографічні ізолінії
          const contourPos = (hNorm * 11) % 1;
          const contour = contourPos < 0.05 ? 0.88 : 1.0;

          r = br * shade * contour * bankAo;
          g = bg * shade * contour * bankAo;
          b = bb * shade * contour * bankAo;

          // Нічна палітра
          const nBase = sec.biomeNight;
          nr = lerp(nBase[0], br * 0.27, hNorm * 0.55) * shade * bankAo;
          ng = lerp(nBase[1], bg * 0.34, hNorm * 0.55) * shade * bankAo;
          nb = lerp(nBase[2], bb * 0.42, hNorm * 0.55) * shade * bankAo;
          if (sid === 1 && hNorm > 0.15 && hNorm < 0.64) {
            const spore = this.texNoise.fbm((px / CONT_BAKE_SIZE) * 20, (py / CONT_BAKE_SIZE) * 20, 2);
            if (spore > 0.56) {
              const sp = smoothstep(0.56, 0.74, spore);
              ng += sp * 38;
              nb += sp * 30;
            }
          }
          if (sid === 8) {
            const warpGlow = this.detailNoise.ridgedFbm((px / CONT_BAKE_SIZE) * 16, (py / CONT_BAKE_SIZE) * 16, 2);
            if (warpGlow > 0.75) {
              nr += 48 * smoothstep(0.75, 0.9, warpGlow);
              nb += 22 * smoothstep(0.75, 0.9, warpGlow);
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

  drawSubtleArkTraces(ctx, isNight) {
    const cx = CONT_BAKE_SIZE / 2;
    const cy = CONT_BAKE_SIZE / 2;
    ctx.save();
    ctx.strokeStyle = isNight ? 'rgba(125, 211, 252, 0.16)' : 'rgba(212, 168, 83, 0.16)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(cx, cy, CONT_BAKE_SIZE * 0.0925, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = isNight ? 'rgba(56, 189, 248, 0.08)' : 'rgba(235, 230, 218, 0.09)';
    ctx.setLineDash([6, 16]);
    ctx.beginPath();
    ctx.arc(cx, cy, CONT_BAKE_SIZE * 0.305, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Загальні силуети руїн Предтеч на поверхні материка
    for (const ruin of this.validatedRuins) {
      const rx = ((ruin.x + 1) / 2) * CONT_BAKE_SIZE;
      const ry = ((ruin.y + 1) / 2) * CONT_BAKE_SIZE;
      const rad = ruin.size === 'major' ? 13 : 6.5;
      ctx.save();
      ctx.translate(rx, ry);
      ctx.rotate(ruin.angle || 0);
      ctx.strokeStyle = isNight ? 'rgba(212, 168, 83, 0.42)' : 'rgba(212, 168, 83, 0.52)';
      ctx.lineWidth = ruin.size === 'major' ? 1.8 : 1.1;
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0.32, Math.PI * 1.65);
      ctx.stroke();
      ctx.fillStyle = isNight ? 'rgba(212, 168, 83, 0.2)' : 'rgba(38, 30, 22, 0.6)';
      ctx.beginPath();
      ctx.moveTo(0, -rad * 0.58);
      ctx.lineTo(rad * 0.48, 0);
      ctx.lineTo(0, rad * 0.58);
      ctx.lineTo(-rad * 0.48, 0);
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
      const sy = Math.min(CONT_BAKE_SIZE - 1, Math.round((py / (M - 1)) * (CONT_BAKE_SIZE - 1)));
      for (let px = 0; px < M; px++) {
        const sx = Math.min(CONT_BAKE_SIZE - 1, Math.round((px / (M - 1)) * (CONT_BAKE_SIZE - 1)));
        const idx = sy * CONT_BAKE_SIZE + sx;
        const sid = this.sectorMap[idx];
        const elev = this.elevMap[idx];
        const isLocked = !unlockedSectors[sid];
        const out = (py * M + px) * 4;
        if (isLocked && elev > 0.08) {
          d[out] = 255;
          d[out + 1] = 255;
          d[out + 2] = 255;
          d[out + 3] = elev > 0.68 ? 195 : 242;
        } else {
          d[out + 3] = 0;
        }
      }
    }
    rCtx.putImageData(img, 0, 0);

    const mCtx = this.mistMaskCanvas.getContext('2d');
    mCtx.clearRect(0, 0, M, M);
    mCtx.filter = 'blur(11px)';
    mCtx.drawImage(raw, 0, 0);
    mCtx.filter = 'none';
  }

  getSectorAtWorld(wx, wy) {
    if (Math.abs(wx) > CONT_WORLD_SPAN || Math.abs(wy) > CONT_WORLD_SPAN) return null;
    const px = clamp(Math.round(((wx + 1) / 2) * (CONT_BAKE_SIZE - 1)), 0, CONT_BAKE_SIZE - 1);
    const py = clamp(Math.round(((wy + 1) / 2) * (CONT_BAKE_SIZE - 1)), 0, CONT_BAKE_SIZE - 1);
    const elev = this.elevMap[py * CONT_BAKE_SIZE + px];
    if (elev < ARK_SEA_LEVEL) return null;
    return this.sectorMap[py * CONT_BAKE_SIZE + px];
  }

  render(ctx, viewW, viewH, camera, state, timeSec) {
    const isNight = state.lighting === 'bionight';
    const isGM = state.role === 'gm';
    const baseRadius = Math.min(viewW, viewH) * 0.44 * camera.zoom;
    const cx = viewW * 0.5 - camera.x * baseRadius;
    const cy = viewH * 0.5 - camera.y * baseRadius;

    // 1. Фон океану
    const bg = ctx.createRadialGradient(
      cx,
      cy,
      baseRadius * 0.15,
      cx,
      cy,
      Math.max(baseRadius * 2.2, Math.max(viewW, viewH) * 0.9)
    );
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

    // Навігаційні кільця Ковчега
    ctx.save();
    ctx.strokeStyle = isNight ? 'rgba(125, 211, 252, 0.06)' : 'rgba(235, 230, 218, 0.05)';
    ctx.lineWidth = 1;
    for (const rr of [0.85, 1.04, 1.26]) {
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // 2. Запечений рельєф континенту
    const srcCanvas = isNight ? this.terrainNightCanvas : this.terrainDayCanvas;
    ctx.drawImage(srcCanvas, cx - baseRadius, cy - baseRadius, baseRadius * 2, baseRadius * 2);

    // 3. Компас
    this.drawCompassRose(ctx, cx, cy, baseRadius, isNight);

    // 4. Жива об'ємна димка туману війни
    this.ensureMistMask(state.unlockedSectors);
    const mc = this.mistCompositeCanvas;
    const mCtx = mc.getContext('2d');
    const M = mc.width;
    mCtx.clearRect(0, 0, M, M);
    mCtx.globalCompositeOperation = 'source-over';
    mCtx.globalAlpha = 1;
    mCtx.drawImage(this.mistMaskCanvas, 0, 0);

    mCtx.globalCompositeOperation = 'source-atop';
    mCtx.fillStyle = isNight ? 'rgba(12, 24, 34, 0.78)' : 'rgba(182, 196, 206, 0.56)';
    mCtx.fillRect(0, 0, M, M);

    const drift1X = (timeSec * 9) % M;
    const drift1Y = (timeSec * 3.5) % M;
    mCtx.globalAlpha = isNight ? 0.55 : 0.72;
    this.drawTiledImage(mCtx, this.mistCanvas, drift1X, drift1Y, M, M);

    const drift2X = M - ((timeSec * 5.2) % M);
    const drift2Y = (timeSec * 6.4) % M;
    mCtx.globalAlpha = isNight ? 0.42 : 0.52;
    this.drawTiledImage(mCtx, this.mistCanvas, drift2X, drift2Y, M, M);
    mCtx.globalAlpha = 1;
    mCtx.globalCompositeOperation = 'source-over';

    ctx.save();
    ctx.globalAlpha = isGM ? 0.44 : 0.94;
    ctx.drawImage(mc, cx - baseRadius, cy - baseRadius, baseRadius * 2, baseRadius * 2);
    ctx.restore();

    // 5. Назви секторів
    this.drawSectorLabels(ctx, cx, cy, baseRadius, state, isNight);

    // 6. Міні-архітектурні маркери континенту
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
    const r = baseRadius * 0.95;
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
        const dist = baseRadius * (sec.id === 1 ? 0.73 : 0.45);
        lx = cx + Math.cos(rad) * dist;
        ly = cy + Math.sin(rad) * dist;
      }

      if (!unlocked && !isGM) {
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

      ctx.save();
      ctx.translate(sx, sy);

      if (m.category === 'beacon') {
        // Мʼякий обертовий подвійний промінь Маяка (завжди живий)
        const ang = timeSec * 0.55 + m.x * 4;
        ctx.save();
        ctx.rotate(ang);
        const beam = ctx.createRadialGradient(0, 0, 2, 0, 0, isNight ? 28 : 24);
        beam.addColorStop(0, isNight ? 'rgba(103, 232, 249, 0.52)' : 'rgba(103, 232, 249, 0.34)');
        beam.addColorStop(1, 'rgba(103, 232, 249, 0)');
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, isNight ? 28 : 24, -0.28, 0.28);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, isNight ? 28 : 24, Math.PI - 0.28, Math.PI + 0.28);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        const sz = isSelected ? 28 : 24;
        if (isSelected) {
          ctx.strokeStyle = '#f5dfaa';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(0, 0, sz * 0.56, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (drawAtlasSprite(ctx, this.artAssets, 'beacon_raphael', isNight, -sz * 0.5, -sz * 0.5, sz, sz)) {
          const corePulse = 0.72 + 0.28 * Math.sin(timeSec * 2.8 + m.x * 5);
          const coreGlow = ctx.createRadialGradient(0, 0, 0.5, 0, 0, 7);
          coreGlow.addColorStop(0, `rgba(186, 250, 255, ${(0.88 * corePulse).toFixed(2)})`);
          coreGlow.addColorStop(1, 'rgba(103, 232, 249, 0)');
          ctx.fillStyle = coreGlow;
          ctx.beginPath();
          ctx.arc(0, 0, 7, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // 8-кутна платформа-основа (резерв до завантаження атласу)
          ctx.fillStyle = isSelected ? '#2e4a56' : '#0b1822';
          ctx.strokeStyle = isSelected ? '#f5dfaa' : '#67e8f9';
          ctx.lineWidth = isSelected ? 2 : 1.3;
          ctx.beginPath();
          for (let k = 0; k < 8; k++) {
            const a = (k * Math.PI) / 4;
            const r = k % 2 === 0 ? 9.5 : 5.8;
            if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
            else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#a5f3fc';
          ctx.beginPath();
          ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (m.category === 'biodome') {
        const sz = isSelected ? 28 : 24;
        ctx.fillStyle = 'rgba(2, 8, 12, 0.42)';
        ctx.beginPath();
        ctx.arc(1.5, 2.5, sz * 0.42, 0, Math.PI * 2);
        ctx.fill();
        if (isSelected) {
          ctx.strokeStyle = '#f5dfaa';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(0, 0, sz * 0.56, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (!drawAtlasSprite(ctx, this.artAssets, 'biodome_mega', isNight, -sz * 0.5, -sz * 0.5, sz, sz)) {
          const r = isSelected ? 11 : 9.5;
          ctx.fillStyle = isNight ? 'rgba(16, 78, 72, 0.85)' : 'rgba(66, 152, 128, 0.78)';
          ctx.strokeStyle = isSelected ? '#f5dfaa' : '#a7f3d0';
          ctx.lineWidth = isSelected ? 2 : 1.4;
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = 'rgba(235, 248, 244, 0.65)';
          ctx.lineWidth = 0.85;
          for (let k = 0; k < 6; k++) {
            const a = (k * Math.PI) / 3;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
            ctx.stroke();
          }
        }
      } else if (m.category === 'ruin_major') {
        const sz = isSelected ? 26 : 22;
        const pulse = 0.55 + 0.45 * Math.sin(timeSec * 2.1 + m.x * 7);
        const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, sz * 0.62);
        aura.addColorStop(0, `rgba(245, 198, 92, ${(0.28 * pulse).toFixed(2)})`);
        aura.addColorStop(1, 'rgba(212, 168, 83, 0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(0, 0, sz * 0.62, 0, Math.PI * 2);
        ctx.fill();
        if (isSelected) {
          ctx.strokeStyle = '#f5dfaa';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(0, 0, sz * 0.56, 0, Math.PI * 2);
          ctx.stroke();
        }
        const ruinKey = Math.abs(Math.round((m.x + m.y) * 10) + (m.sectorId || 0)) % 2 === 0
          ? 'ruin_orbital_ring'
          : 'ruin_hex_spire';
        if (!drawAtlasSprite(ctx, this.artAssets, ruinKey, isNight, -sz * 0.5, -sz * 0.5, sz, sz)) {
          const r = isSelected ? 10 : 8.5;
          ctx.strokeStyle = isSelected ? '#f5dfaa' : '#d4a853';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.arc(0, 0, r, 0.35, Math.PI * 1.72);
          ctx.stroke();
          ctx.fillStyle = '#1b2024';
          ctx.beginPath();
          ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        if (isSelected) {
          ctx.beginPath();
          ctx.arc(0, 0, 14, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(212, 168, 83, 0.25)';
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(0, 0, isSelected ? 8.2 : 6.2, 0, Math.PI * 2);
        ctx.fillStyle = m.gmOnly ? '#3b1c1c' : '#09121a';
        ctx.fill();
        ctx.lineWidth = isSelected ? 2.2 : 1.5;
        ctx.strokeStyle = isSelected ? '#ebe6da' : cat.color;
        ctx.stroke();
        ctx.font = '700 8.5px sans-serif';
        ctx.fillStyle = cat.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cat.glyph, 0, 0.5);
      }

      if (isSelected) {
        ctx.font = '600 11px "Inter", sans-serif';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(4, 9, 15, 0.9)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeText(m.title, 0, -17);
        ctx.fillStyle = '#ebe6da';
        ctx.fillText(m.title, 0, -17);
      }
      ctx.restore();
    }

    // Міні-силуети міжсекторних гірських брам-перевалів Сектора I (узгодження Рівень 1 ↔ Рівень 2)
    if (this.artAssets?.structuresAtlas && (isGM || state.unlockedSectors[1])) {
      const gates = [
        { rx: -18.2, ry: -4.6, rot: -0.48 },
        { rx: 15.7, ry: 0.6, rot: 0.45 },
      ];
      for (const g of gates) {
        const c = regionKmToContinent(g.rx, g.ry);
        const gx = cx + c.x * baseRadius;
        const gy = cy + c.y * baseRadius;
        ctx.save();
        ctx.translate(gx, gy);
        ctx.rotate(g.rot);
        drawAtlasSprite(ctx, this.artAssets, 'sector_ridge_gate', isNight, -7, -7, 14, 14);
        ctx.restore();
      }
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
