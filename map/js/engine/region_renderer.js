/**
 * ЕНТРОПІЯ — Рендерер Регіону «Сектор I: Карантинні Сади» (Рівень 2, v2.2)
 *  - Витягнутий органічний клин 50 × 66 км (1:1 проєкція із карти Континенту ark_geography.js).
 *  - Жодних «пляжів/моря» по боках: захід = реальні землі Сектора VIII (Іскажоні Джунглі),
 *    схід = реальні землі Сектора II (Іржаві Пустки), північ = океан + 2 острівці,
 *    південь = кільцевий канал, титановий міст Брами та купол Цитаделі «СІЕЛЬ».
 *  - Живописний рельєф у стилі Genshin/Sumeru: схили-скелі, AO річок, органічні басейни,
 *    запечений килим лісових крон (видимий уже на LOD 1) і тінисті естакади монорейки.
 *  - 23 повноцінні архітектурні споруди (вид зверху, жодних кружечків-заглушок для світу!).
 *  - Екранне рознесення колізій підписів (AABB Label De-Collision).
 */

import { SeededNoise2D, mulberry32, smoothstep, lerp, clamp, pointInPolygon } from './noise.js';
import {
  SECTOR1_CONFIG,
  SECTOR1_SUBZONES,
  SECTOR1_STRUCTURES,
  SECTOR1_FAUNA_ZONES,
  SECTOR1_RIVERS,
  SECTOR1_MONORAIL,
  SECTOR1_TRAILS,
} from '../data/sector1_gardens.js';
import { MARKER_CATEGORIES } from '../data/world_lore.js';
import { sampleArkContinent, regionKmToContinent, distToPolyline, ARK_SEA_LEVEL } from './ark_geography.js';
import { drawAtlasSprite } from './art_assets.js';

const REG_BAKE_W = 1350;
const REG_BAKE_H = 1782;
const REG_COARSE_W = 250;
const REG_COARSE_H = 330;
const REG_MASK_W = 400;
const REG_MASK_H = 528;

export class RegionRenderer {
  constructor(mistCanvas, artAssets = null) {
    this.mistCanvas = mistCanvas;
    this.artAssets = artAssets || null;
    this.noise = new SeededNoise2D(5501);
    this.detailNoise = new SeededNoise2D(8821);
    this.grainNoise = new SeededNoise2D(6113);

    this.dayCanvas = document.createElement('canvas');
    this.nightCanvas = document.createElement('canvas');
    this.dayCanvas.width = this.nightCanvas.width = REG_BAKE_W;
    this.dayCanvas.height = this.nightCanvas.height = REG_BAKE_H;

    this.mistMaskCanvas = document.createElement('canvas');
    this.mistMaskCanvas.width = REG_MASK_W;
    this.mistMaskCanvas.height = REG_MASK_H;
    this.mistCompositeCanvas = document.createElement('canvas');
    this.mistCompositeCanvas.width = REG_MASK_W;
    this.mistCompositeCanvas.height = REG_MASK_H;
    this.cachedUnlockSig = '';

    this.subzoneGrid = new Int8Array(REG_MASK_W * REG_MASK_H);
    this.s1MaskGrid = new Float32Array(REG_MASK_W * REG_MASK_H);

    // Кешоване грубе поле з ark_geography.js (250×330 -> плавна білінійна інтерполяція у 1350×1782)
    this.coarseElev = new Float32Array(REG_COARSE_W * REG_COARSE_H);
    this.coarseLand = new Float32Array(REG_COARSE_W * REG_COARSE_H);
    this.coarseBorder = new Float32Array(REG_COARSE_W * REG_COARSE_H);
    this.coarseMoat = new Float32Array(REG_COARSE_W * REG_COARSE_H);
    this.coarseRWarped = new Float32Array(REG_COARSE_W * REG_COARSE_H);
    this.coarseSector = new Int8Array(REG_COARSE_W * REG_COARSE_H);
    this.coarseBridge = new Uint8Array(REG_COARSE_W * REG_COARSE_H);

    this.paintedBioAnchors = [];

    this.sampleCoarseContinentField();
    this.bakeSubzoneGrid();
    this.forestProps = this.generateAlienForest();
    this.bakeBaseTerrain();
    if (this.artAssets?.sector1Day) {
      this.applyPaintedArt(this.artAssets);
    }
  }

  applyPaintedArt(art) {
    this.artAssets = art;
    if (art?.sector1Day) {
      this.bakePaintedTerrain(art);
    }
  }

  bakePaintedTerrain(art) {
    const dCtx = this.dayCanvas.getContext('2d');
    dCtx.clearRect(0, 0, REG_BAKE_W, REG_BAKE_H);
    dCtx.drawImage(art.sector1Day, 0, 0, REG_BAKE_W, REG_BAKE_H);

    const dayImg = dCtx.getImageData(0, 0, REG_BAKE_W, REG_BAKE_H);
    const dd = dayImg.data;

    const nCtx = this.nightCanvas.getContext('2d');
    nCtx.clearRect(0, 0, REG_BAKE_W, REG_BAKE_H);
    nCtx.drawImage(art.sector1Day, 0, 0, REG_BAKE_W, REG_BAKE_H);

    const nImg = nCtx.getImageData(0, 0, REG_BAKE_W, REG_BAKE_H);
    const nd = nImg.data;
    const { halfW, halfH } = SECTOR1_CONFIG;

    for (let y = 0; y < REG_BAKE_H; y++) {
      const ny = y / REG_BAKE_H;
      const my = Math.min(REG_MASK_H - 1, Math.floor(ny * REG_MASK_H));
      for (let x = 0; x < REG_BAKE_W; x++) {
        const nx = x / REG_BAKE_W;
        const mx = Math.min(REG_MASK_W - 1, Math.floor(nx * REG_MASK_W));
        const onS1 = this.s1MaskGrid[my * REG_MASK_W + mx] > 0.35;

        const o = (y * REG_BAKE_W + x) * 4;
        const a = nd[o + 3];
        if (a < 4) continue;
        const r = nd[o];
        const g = nd[o + 1];
        const b = nd[o + 2];

        const isRidge = r > 145 && g > 142 && b > 138 && Math.abs(r - g) < 22 && Math.abs(g - b) < 24;
        const isCyanWater = b > r + 18 && b > 108 && g > 92;
        const bioCyanTeal = onS1 && g > 105 && b > 88 && g + b > r * 2.25;
        const bioEmerald = onS1 && g > 126 && g > r * 1.36 && b > 62;
        const bioVioletCrimson = (onS1 || nx < 0.42) && r > 118 && b > 82 && r > g * 1.28;
        const isGoldenCitadel = ny > 0.86 && r > 175 && g > 155;

        let nr = r * 0.25 + 4;
        let ng = g * 0.36 + 9;
        let nb = b * 0.56 + 18;

        if (isRidge) {
          nr = r * 0.36 + 10;
          ng = g * 0.44 + 16;
          nb = b * 0.62 + 26;
        } else if (bioCyanTeal) {
          nr = r * 0.62;
          ng = g * 1.02 + 24;
          nb = b * 1.12 + 34;
        } else if (bioEmerald) {
          nr = r * 0.50;
          ng = g * 0.88 + 20;
          nb = b * 0.96 + 22;
        } else if (bioVioletCrimson) {
          nr = r * 0.82 + 26;
          ng = g * 0.44 + 6;
          nb = b * 0.84 + 28;
        } else if (isCyanWater) {
          nr = r * 0.32 + 4;
          ng = g * 0.58 + 22;
          nb = b * 0.82 + 42;
        } else if (isGoldenCitadel) {
          nr = r * 0.46 + 22;
          ng = g * 0.48 + 20;
          nb = b * 0.58 + 16;
        }
        nd[o] = clamp(Math.round(nr), 0, 255);
        nd[o + 1] = clamp(Math.round(ng), 0, 255);
        nd[o + 2] = clamp(Math.round(nb), 0, 255);
      }
    }
    nCtx.putImageData(nImg, 0, 0);

    // Витягуємо біолюмінесцентні якорі безпосередньо з пікселів намальованої карти (0% розсинхрону!)
    const anchors = [];
    const stride = 14;
    for (let cy = 0; cy < REG_BAKE_H; cy += stride) {
      const yEnd = Math.min(REG_BAKE_H, cy + stride);
      for (let cx = 0; cx < REG_BAKE_W; cx += stride) {
        const xEnd = Math.min(REG_BAKE_W, cx + stride);
        let bestScore = 0;
        let bestX = -1;
        let bestY = -1;
        let bestR = 0, bestG = 0, bestB = 0;
        let bestKind = '';

        for (let y = cy; y < yEnd; y += 2) {
          const my = Math.min(REG_MASK_H - 1, Math.floor((y / REG_BAKE_H) * REG_MASK_H));
          for (let x = cx; x < xEnd; x += 2) {
            const mx = Math.min(REG_MASK_W - 1, Math.floor((x / REG_BAKE_W) * REG_MASK_W));
            const onS1 = this.s1MaskGrid[my * REG_MASK_W + mx] > 0.35;
            if (!onS1 && x > REG_BAKE_W * 0.42) continue;
            const o = (y * REG_BAKE_W + x) * 4;
            if (dd[o + 3] < 200) continue;
            const r = dd[o], g = dd[o + 1], b = dd[o + 2];

            // Пропускаємо світлі сірі скельні піки та золотисту Цитадель
            if (r > 140 && g > 138 && b > 134 && Math.abs(r - g) < 24 && Math.abs(g - b) < 26) continue;
            if (y > REG_BAKE_H * 0.85) continue;

            let score = 0;
            let kind = '';
            if (onS1 && g > 108 && b > 90 && g + b > r * 2.28) {
              score = g + b - r * 1.4;
              kind = 'cyan';
            } else if (onS1 && g > 132 && g > r * 1.38 && b > 64) {
              score = g * 1.35 - r * 0.9;
              kind = 'emerald';
            } else if (r > 122 && b > 86 && r > g * 1.32 && (onS1 || x < REG_BAKE_W * 0.42)) {
              score = r + b - g * 1.5;
              kind = 'crimson';
            }
            if (score > bestScore) {
              bestScore = score;
              bestX = x;
              bestY = y;
              bestR = r; bestG = g; bestB = b;
              bestKind = kind;
            }
          }
        }
        if (bestX < 0 || bestScore < 72) continue;

        const wx = (bestX / (REG_BAKE_W - 1)) * 2 * halfW - halfW;
        const wy = (bestY / (REG_BAKE_H - 1)) * 2 * halfH - halfH;
        const f = this.sampleFieldAtKm(wx, wy);
        if (f.elev < ARK_SEA_LEVEL + 0.04 || f.sectorId === 0 || (f.moatDist < 0.022 && !f.onBridge)) continue;

        // Відхиляємо русла річок та 3 великі чаші озер
        if (
          Math.hypot((wx + 13.4) / 4.2, (wy + 10.2) / 3.4) < 1.0 ||
          Math.hypot((wx - 13.6) / 4.6, (wy + 11.8) / 3.6) < 1.0 ||
          Math.hypot((wx - 6.4) / 1.7, (wy - 8.6) / 1.35) < 1.0
        ) continue;
        let inWater = false;
        for (let ri = 0; ri < SECTOR1_RIVERS.length; ri++) {
          const d = distToPolyline(wx, wy, SECTOR1_RIVERS[ri]);
          const halfR = ri === 0 ? lerp(0.85, 1.55, d.tAlong) : 0.85;
          if (d.dist < halfR) { inWater = true; break; }
        }
        if (inWater) continue;

        // Відхиляємо внутрішні площі споруд
        let inStruct = false;
        for (let sIdx = 0; sIdx < SECTOR1_STRUCTURES.length; sIdx++) {
          const s = SECTOR1_STRUCTURES[sIdx];
          if (Math.hypot(wx - s.x, wy - s.y) < s.radiusKm * 0.85) { inStruct = true; break; }
        }
        if (inStruct) continue;

        const hash = Math.abs((bestX * 73856093) ^ (bestY * 19349663));
        const inMushGrove =
          Math.hypot(wx - 11.4, wy + 0.6) < 5.6 || Math.hypot(wx + 10.2, wy - 11.8) < 4.5;
        let spriteKey = 'vtt_tree';
        let glowCol = '64, 224, 218';
        if (bestKind === 'crimson') {
          spriteKey = 'vtt_tree_crimson';
          glowCol = '232, 92, 168';
        } else if (inMushGrove || (bestKind === 'cyan' && bestB > bestG * 0.96)) {
          spriteKey = 'vtt_mushroom';
          glowCol = bestB > 180 ? '138, 178, 255' : '72, 232, 228';
        } else if (bestKind === 'cyan') {
          spriteKey = hash % 2 === 0 ? 'vtt_tree_prism' : 'vtt_tree_umbrella';
          glowCol = hash % 2 === 0 ? '78, 238, 224' : '92, 206, 240';
        } else {
          const pick = hash % 3;
          spriteKey = pick === 0 ? 'vtt_tree' : pick === 1 ? 'vtt_tree_umbrella' : 'vtt_tree_prism';
          glowCol = pick === 0 ? '72, 228, 198' : '78, 232, 222';
        }
        anchors.push({
          x: wx,
          y: wy,
          r: 0.14 + (hash % 13) * 0.01,
          rot: ((hash % 628) / 100),
          spriteKey,
          glowCol,
          phase: (hash % 628) / 100,
        });
      }
    }
    this.paintedBioAnchors = anchors;

    // Делікатні стежки, естакади монорейки та межі підзон поверх живописного полотна
    for (const [tCtx, isNight] of [[dCtx, false], [nCtx, true]]) {
      tCtx.save();
      tCtx.lineCap = 'round';
      tCtx.lineJoin = 'round';
      for (const trail of SECTOR1_TRAILS) {
        this.strokeSmoothSpline(tCtx, trail, isNight ? 'rgba(6, 14, 20, 0.34)' : 'rgba(28, 32, 22, 0.24)', 6.0);
        this.strokeSmoothSpline(tCtx, trail, isNight ? 'rgba(202, 192, 166, 0.16)' : 'rgba(232, 218, 184, 0.34)', 2.6);
      }
      for (const rail of SECTOR1_MONORAIL) {
        tCtx.save();
        tCtx.translate(3.5, 4.5);
        tCtx.setLineDash([22, 8]);
        this.strokeSmoothSpline(tCtx, rail, 'rgba(2, 6, 10, 0.38)', 5.6);
        tCtx.restore();

        tCtx.save();
        tCtx.setLineDash([22, 8]);
        this.strokeSmoothSpline(tCtx, rail, isNight ? 'rgba(30, 53, 64, 0.72)' : 'rgba(72, 82, 86, 0.68)', 4.6);
        this.strokeSmoothSpline(tCtx, rail, isNight ? 'rgba(186, 230, 253, 0.42)' : 'rgba(232, 238, 236, 0.58)', 2.0);
        tCtx.setLineDash([]);
        tCtx.restore();
      }
      tCtx.strokeStyle = isNight ? 'rgba(125, 211, 252, 0.12)' : 'rgba(240, 232, 214, 0.14)';
      tCtx.lineWidth = 1.2;
      tCtx.setLineDash([6, 10]);
      for (const sz of SECTOR1_SUBZONES) {
        tCtx.beginPath();
        sz.polygon.forEach(([px, py], idx) => {
          const [bx, by] = this.kmToBake(px, py);
          if (idx === 0) tCtx.moveTo(bx, by);
          else tCtx.lineTo(bx, by);
        });
        tCtx.closePath();
        tCtx.stroke();
      }
      tCtx.setLineDash([]);
      tCtx.restore();
    }
  }

  sampleCoarseContinentField() {
    const { halfW, halfH } = SECTOR1_CONFIG;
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
    for (let py = 0; py < REG_COARSE_H; py++) {
      const wy = (py / (REG_COARSE_H - 1)) * 2 * halfH - halfH;
      for (let px = 0; px < REG_COARSE_W; px++) {
        const wx = (px / (REG_COARSE_W - 1)) * 2 * halfW - halfW;
        const c = regionKmToContinent(wx, wy);
        sampleArkContinent(c.x, c.y, out);
        const i = py * REG_COARSE_W + px;
        this.coarseElev[i] = out.elev;
        this.coarseLand[i] = out.land;
        this.coarseBorder[i] = out.borderDist;
        this.coarseMoat[i] = out.moatDist;
        this.coarseRWarped[i] = out.rWarped;
        this.coarseSector[i] = out.sectorId;
        this.coarseBridge[i] = out.onCielNorthBridge ? 1 : 0;
      }
    }
  }

  sampleFieldAtKm(wx, wy) {
    const { halfW, halfH } = SECTOR1_CONFIG;
    const fx = clamp(((wx + halfW) / (halfW * 2)) * (REG_COARSE_W - 1), 0, REG_COARSE_W - 1.001);
    const fy = clamp(((wy + halfH) / (halfH * 2)) * (REG_COARSE_H - 1), 0, REG_COARSE_H - 1.001);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const i00 = y0 * REG_COARSE_W + x0;
    const i10 = i00 + 1;
    const i01 = i00 + REG_COARSE_W;
    const i11 = i01 + 1;
    const bl = (arr) => lerp(lerp(arr[i00], arr[i10], tx), lerp(arr[i01], arr[i11], tx), ty);
    const nx = tx > 0.5 ? x0 + 1 : x0;
    const ny = ty > 0.5 ? y0 + 1 : y0;
    const ni = ny * REG_COARSE_W + nx;
    return {
      elev: bl(this.coarseElev),
      land: bl(this.coarseLand),
      borderDist: bl(this.coarseBorder),
      moatDist: bl(this.coarseMoat),
      rWarped: bl(this.coarseRWarped),
      sectorId: this.coarseSector[ni],
      onBridge: this.coarseBridge[ni] === 1,
    };
  }

  generateAlienForest() {
    const rand = mulberry32(314159);
    const props = [];
    const { halfW, halfH } = SECTOR1_CONFIG;

    for (let i = 0; i < 4200; i++) {
      const x = (rand() * 2 - 1) * (halfW - 1.0);
      const y = (rand() * 2 - 1) * (halfH - 1.0);
      const f = this.sampleFieldAtKm(x, y);
      if (f.elev < ARK_SEA_LEVEL + 0.03 || f.sectorId === 0 || (f.moatDist < 0.02 && !f.onBridge)) continue;
      // На сусідніх секторах VIII та II рідше, щоб підкреслити зміну біому
      if (f.sectorId === 2 && rand() < 0.85) continue;

      let blocked = false;
      for (let sIdx = 0; sIdx < SECTOR1_STRUCTURES.length; sIdx++) {
        const s = SECTOR1_STRUCTURES[sIdx];
        const pad = s.kind === 'biodome_mega' ? s.radiusKm * 1.12 : s.radiusKm * 1.18;
        if (Math.hypot(x - s.x, y - s.y) < pad) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      // Не ставимо дерева прямо в руслі річок
      let inRiver = false;
      for (let ri = 0; ri < SECTOR1_RIVERS.length; ri++) {
        const d = distToPolyline(x, y, SECTOR1_RIVERS[ri]);
        const halfR = ri === 0 ? lerp(0.55, 1.3, d.tAlong) : 0.55;
        if (d.dist < halfR) {
          inRiver = true;
          break;
        }
      }
      if (inRiver) continue;

      const density = this.noise.fbm(x * 0.14 + 3.2, y * 0.14 - 1.8, 3);
      if (density < 0.34 && f.sectorId === 1) continue;

      const kindRoll = rand();
      const nearMutation = Math.hypot(x + 7.4, y - 20.6) < 5.4 || f.sectorId === 8;
      const nearMushrooms = Math.hypot(x - 11.4, y + 0.6) < 5.6 || Math.hypot(x + 10.2, y - 11.8) < 4.5;
      let type = 'canopy';
      if (f.sectorId === 2) type = 'dead_scrub';
      else if (nearMutation && rand() < 0.72) type = 'crimson';
      else if (nearMushrooms && kindRoll < 0.58) type = 'mushroom';
      else if (kindRoll > 0.84) type = 'crystal_fern';
      else if (kindRoll > 0.6) type = 'spiral_tree';

      props.push({
        x,
        y,
        r: type === 'dead_scrub' ? 0.2 + rand() * 0.25 : 0.28 + rand() * 0.44,
        rot: rand() * Math.PI * 2,
        type,
        shade: 0.84 + rand() * 0.32,
        glow: type === 'mushroom' || type === 'crystal_fern' || rand() > 0.72,
      });
    }
    return props;
  }

  bakeSubzoneGrid() {
    const { halfW, halfH } = SECTOR1_CONFIG;
    for (let py = 0; py < REG_MASK_H; py++) {
      const wy = (py / (REG_MASK_H - 1)) * 2 * halfH - halfH;
      for (let px = 0; px < REG_MASK_W; px++) {
        const wx = (px / (REG_MASK_W - 1)) * 2 * halfW - halfW;
        const f = this.sampleFieldAtKm(wx, wy);
        const onS1 = f.sectorId === 1 && f.elev >= ARK_SEA_LEVEL - 0.02 && f.moatDist > 0.014;
        this.s1MaskGrid[py * REG_MASK_W + px] = onS1 ? 1.0 : 0.0;
        let found = -1;
        for (let i = 0; i < SECTOR1_SUBZONES.length; i++) {
          if (pointInPolygon(wx, wy, SECTOR1_SUBZONES[i].polygon)) {
            found = i;
            break;
          }
        }
        if (found === -1) {
          let bestD = Infinity;
          for (let i = 0; i < SECTOR1_SUBZONES.length; i++) {
            const c = SECTOR1_SUBZONES[i].center;
            const d = Math.hypot(wx - c.x, wy - c.y);
            if (d < bestD) {
              bestD = d;
              found = i;
            }
          }
        }
        this.subzoneGrid[py * REG_MASK_W + px] = found;
      }
    }
  }

  bakeBaseTerrain() {
    const dCtx = this.dayCanvas.getContext('2d');
    const nCtx = this.nightCanvas.getContext('2d');
    const dImg = dCtx.createImageData(REG_BAKE_W, REG_BAKE_H);
    const nImg = nCtx.createImageData(REG_BAKE_W, REG_BAKE_H);
    const dd = dImg.data;
    const nd = nImg.data;
    const { halfW, halfH } = SECTOR1_CONFIG;

    const elevBuf = new Float32Array(REG_BAKE_W * REG_BAKE_H);
    const sidBuf = new Int8Array(REG_BAKE_W * REG_BAKE_H);
    const isOceanBuf = new Uint8Array(REG_BAKE_W * REG_BAKE_H);
    const isMoatBuf = new Uint8Array(REG_BAKE_W * REG_BAKE_H);
    const bridgeBuf = new Uint8Array(REG_BAKE_W * REG_BAKE_H);
    const landBuf = new Float32Array(REG_BAKE_W * REG_BAKE_H);
    const borderBuf = new Float32Array(REG_BAKE_W * REG_BAKE_H);
    const moatDistBuf = new Float32Array(REG_BAKE_W * REG_BAKE_H);
    const rWarpBuf = new Float32Array(REG_BAKE_W * REG_BAKE_H);

    // 1. Повнороздільний рельєф (1000×1320) із грубої проєкції + дрібної регіональної деталізації
    for (let py = 0; py < REG_BAKE_H; py++) {
      const wy = (py / (REG_BAKE_H - 1)) * 2 * halfH - halfH;
      const fy = clamp(((wy + halfH) / (halfH * 2)) * (REG_COARSE_H - 1), 0, REG_COARSE_H - 1.001);
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const ny = ty > 0.5 ? y0 + 1 : y0;
      const contY = -0.535 + wy / 80.0;

      for (let px = 0; px < REG_BAKE_W; px++) {
        const wx = (px / (REG_BAKE_W - 1)) * 2 * halfW - halfW;
        const fx = clamp(((wx + halfW) / (halfW * 2)) * (REG_COARSE_W - 1), 0, REG_COARSE_W - 1.001);
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const nx = tx > 0.5 ? x0 + 1 : x0;
        const c00 = y0 * REG_COARSE_W + x0;
        const c10 = c00 + 1;
        const c01 = c00 + REG_COARSE_W;
        const c11 = c01 + 1;
        const ni = ny * REG_COARSE_W + nx;

        const cElev = lerp(lerp(this.coarseElev[c00], this.coarseElev[c10], tx), lerp(this.coarseElev[c01], this.coarseElev[c11], tx), ty);
        const cLand = lerp(lerp(this.coarseLand[c00], this.coarseLand[c10], tx), lerp(this.coarseLand[c01], this.coarseLand[c11], tx), ty);
        const cBorder = lerp(lerp(this.coarseBorder[c00], this.coarseBorder[c10], tx), lerp(this.coarseBorder[c01], this.coarseBorder[c11], tx), ty);
        const cMoat = lerp(lerp(this.coarseMoat[c00], this.coarseMoat[c10], tx), lerp(this.coarseMoat[c01], this.coarseMoat[c11], tx), ty);
        const cRWarp = lerp(lerp(this.coarseRWarped[c00], this.coarseRWarped[c10], tx), lerp(this.coarseRWarped[c01], this.coarseRWarped[c11], tx), ty);
        const sid = this.coarseSector[ni];
        const onBr = this.coarseBridge[ni];
        const isMoat = cMoat < 0.0155 && !onBr;
        // КЛЮЧОВЕ ПРАВИЛО: Море буває ТІЛЬКИ на півночі (cy < -0.50)! Боки = реальна суша сусідніх секторів!
        const isOcean = cLand < 0.34 && !isMoat && sid !== 0 && contY < -0.49;

        const i = py * REG_BAKE_W + px;
        sidBuf[i] = sid;
        isOceanBuf[i] = isOcean ? 1 : 0;
        isMoatBuf[i] = isMoat ? 1 : 0;
        bridgeBuf[i] = onBr;
        landBuf[i] = cLand;
        borderBuf[i] = cBorder;
        moatDistBuf[i] = cMoat;
        rWarpBuf[i] = cRWarp;

        if (isOcean || isMoat) {
          elevBuf[i] = 0.04;
          continue;
        }
        if (sid === 0) {
          elevBuf[i] = 0.72 + this.detailNoise.ridgedFbm(wx * 0.25, wy * 0.25, 2) * 0.1;
          continue;
        }

        // Багатошаровий домен-деформований рельєф у стилі Genshin/Sumeru
        const warpX = wx + (this.noise.fbm(wx * 0.08 + 1.4, wy * 0.08 - 2.3, 2) - 0.5) * 4.2;
        const warpY = wy + (this.noise.fbm(wx * 0.08 - 3.1, wy * 0.08 + 1.8, 2) - 0.5) * 4.2;
        const n1 = this.noise.fbm(warpX * 0.095 + 2.1, warpY * 0.095 + 4.3, 4);
        const n2 = this.detailNoise.ridgedFbm(warpX * 0.22 - 1.4, warpY * 0.22 + 0.9, 3);
        const northLift = smoothstep(22, -16, wy) * 0.18;
        const craterDip = Math.exp(-((wx + 13.4) ** 2 + (wy + 10.2) ** 2) / 26) * 0.28;
        const eastGorge = Math.exp(-((wx - 13.6) ** 2 + (wy + 11.8) ** 2) / 22) * 0.34;
        const borderRidge = Math.exp(-Math.pow(cBorder / 0.026, 2)) * (0.28 + 0.3 * n2);

        let e = cElev * 0.34 + n1 * 0.42 + n2 * 0.18 + northLift - craterDip - eastGorge + borderRidge;
        if (onBr) e = 0.62;
        elevBuf[i] = clamp(e, 0.06, 1.35);
      }
    }

    // 2. Живописне забарвлення: тераси, скельні схили, хребти сусідів, прикордонний морок
    for (let py = 0; py < REG_BAKE_H; py++) {
      const wy = (py / (REG_BAKE_H - 1)) * 2 * halfH - halfH;
      const yUp = Math.max(0, py - 1) * REG_BAKE_W;
      const yDn = Math.min(REG_BAKE_H - 1, py + 1) * REG_BAKE_W;
      const row = py * REG_BAKE_W;

      for (let px = 0; px < REG_BAKE_W; px++) {
        const wx = (px / (REG_BAKE_W - 1)) * 2 * halfW - halfW;
        const i = row + px;
        const idx4 = i * 4;
        const e = elevBuf[i];
        const sid = sidBuf[i];
        const isOcean = isOceanBuf[i] === 1;
        const isMoat = isMoatBuf[i] === 1;
        const onBr = bridgeBuf[i] === 1;
        const cLand = landBuf[i];
        const cBorder = borderBuf[i];
        const cMoat = moatDistBuf[i];
        const cRWarp = rWarpBuf[i];

        const ex = elevBuf[row + Math.min(REG_BAKE_W - 1, px + 1)] - elevBuf[row + Math.max(0, px - 1)];
        const ey = elevBuf[yDn + px] - elevBuf[yUp + px];
        const slope = Math.hypot(ex, ey);
        const grain = (this.grainNoise.sample(wx * 2.1, wy * 2.1) - 0.5) * 12;

        // М'який прозорий край лише вздовж далекого північного моря та нижнього краю Сіель
        const southAlpha = smoothstep(32.9, 30.8, wy);
        const sideShroud = smoothstep(24.8, 17.5, Math.abs(wx));
        let alpha = 255;
        let r, g, b, nr, ng, nb;

        if (sid === 0) {
          // Світле ядро та енергетичний купол Цитаделі «СІЕЛЬ»
          const rim = smoothstep(0.11, 0.175, cRWarp);
          r = lerp(188, 118, rim) + grain * 0.4;
          g = lerp(176, 202, rim) + grain * 0.4;
          b = lerp(148, 214, rim) + grain * 0.4;
          nr = lerp(42, 34, rim);
          ng = lerp(56, 112, rim);
          nb = lerp(74, 148, rim);
          const arcLine = Math.abs(Math.sin(cRWarp * 185)) > 0.96 ? 1.15 : 1.0;
          const spoke = Math.abs(Math.sin(Math.atan2(wy + 42.8, wx) * 12)) > 0.988 ? 1.1 : 1.0;
          r *= arcLine * spoke; g *= arcLine * spoke; b *= arcLine * spoke;
          nr *= arcLine * spoke; ng *= arcLine * spoke; nb *= arcLine * spoke;
          alpha = Math.round(255 * southAlpha);
        } else if (isMoat) {
          // Кільцевий канал навколо «СІЕЛЬ»
          const band = clamp(1.0 - cMoat / 0.0155, 0, 1);
          r = lerp(18, 54, band);
          g = lerp(62, 136, band);
          b = lerp(88, 168, band);
          nr = lerp(8, 28, band);
          ng = lerp(42, 134, band);
          nb = lerp(68, 178, band);
          alpha = Math.round(255 * southAlpha);
        } else if (isOcean) {
          // Північне прибережне море Ковчега (розчиняється у глибокий океан)
          const shelf = smoothstep(0.05, 0.34, cLand);
          const foam = cLand > 0.25 && cLand < 0.35 ? smoothstep(0.25, 0.34, cLand) : 0;
          const wave = Math.sin(wy * 3.1 + Math.sin(wx * 0.9) * 1.4) * 0.5 + 0.5;
          r = lerp(10, 38, shelf) + foam * 116 + wave * shelf * 6;
          g = lerp(26, 98, shelf) + foam * 108 + wave * shelf * 10;
          b = lerp(42, 122, shelf) + foam * 98 + wave * shelf * 12;
          nr = lerp(5, 18, shelf) + foam * 44;
          ng = lerp(14, 58, shelf) + foam * 80;
          nb = lerp(24, 86, shelf) + foam * 102;
          alpha = Math.round(255 * smoothstep(0.02, 0.28, cLand + 0.08));
        } else {
          // Суша: реальний біом залежно від сектора (I = Сади, VIII = Іскажоні Джунглі, II = Іржаві Пустки)
          const levels = 7;
          const stepped = Math.floor(e * levels) / levels;
          const frac = (e * levels) % 1;
          const cliffRim = frac < 0.075 ? 0.80 : frac > 0.935 ? 1.07 : 1.0;
          const light = clamp(0.95 + (-ex * 3.0 - ey * 3.0) * 14, 0.54, 1.32) * cliffRim;
          const forestPatch = this.detailNoise.fbm(wx * 0.26 + 8.1, wy * 0.26 - 3.2, 3);
          const isCliff = slope > 0.026;
          const cliffAmt = isCliff ? smoothstep(0.026, 0.068, slope) : 0;

          if (sid === 8) {
            // Західний сусід: Сектор VIII «Іскажоні Джунглі» (земля, хребти, багряні тріщини — БЕЗ моря!)
            const vein = this.detailNoise.ridgedFbm(wx * 0.32 + 4.1, wy * 0.32 - 1.2, 3);
            r = lerp(58, 98, stepped) + grain * 0.8;
            g = lerp(40, 62, stepped) + grain * 0.5;
            b = lerp(48, 68, stepped) + grain * 0.6;
            if (vein > 0.68) {
              const vt = smoothstep(0.68, 0.9, vein);
              r = lerp(r, 178, vt * 0.55);
              g = lerp(g, 74, vt * 0.42);
              b = lerp(b, 82, vt * 0.44);
            }
            // Скельна порода на крутих хребтах
            r = lerp(r, 88, cliffAmt * 0.55);
            g = lerp(g, 68, cliffAmt * 0.5);
            b = lerp(b, 72, cliffAmt * 0.5);
            r *= light; g *= light; b *= light;
            // Приглушуємо сусідній сектор мʼяким картографічним затемненням до краю
            const dim = lerp(0.56, 0.86, clamp(1 - smoothstep(0.0, 0.07, cBorder), 0, 1)) * lerp(0.28, 1.0, sideShroud);
            r = lerp(9, r, dim);
            g = lerp(13, g, dim);
            b = lerp(18, b, dim);
            nr = r * 0.36 + (vein > 0.72 ? 28 : 0);
            ng = g * 0.28;
            nb = b * 0.38;
            alpha = Math.round(255 * southAlpha * smoothstep(24.9, 23.0, Math.abs(wx)));
          } else if (sid === 2) {
            // Східний сусід: Сектор II «Іржаві Пустки» (шлакові плато та дюни — БЕЗ моря!)
            const dune = Math.sin((wx * 0.55 - wy * 0.32) * 1.9 + forestPatch * 3.8) * 0.5 + 0.5;
            r = lerp(88, 146, stepped) + dune * 18 + grain * 0.8;
            g = lerp(62, 102, stepped) + dune * 10 + grain * 0.6;
            b = lerp(42, 68, stepped) + dune * 5 + grain * 0.5;
            r = lerp(r, 108, cliffAmt * 0.52);
            g = lerp(g, 82, cliffAmt * 0.52);
            b = lerp(b, 64, cliffAmt * 0.52);
            r *= light; g *= light; b *= light;
            const dim = lerp(0.58, 0.88, clamp(1 - smoothstep(0.0, 0.07, cBorder), 0, 1)) * lerp(0.28, 1.0, sideShroud);
            r = lerp(11, r, dim);
            g = lerp(14, g, dim);
            b = lerp(19, b, dim);
            nr = r * 0.38;
            ng = g * 0.3;
            nb = b * 0.28;
            alpha = Math.round(255 * southAlpha * smoothstep(24.9, 23.0, Math.abs(wx)));
          } else {
            // Сектор I: Карантинні Сади (живописна смарагдово-хвойна палітра Sumeru)
            r = lerp(34, 78, stepped) + forestPatch * 16 + grain * 0.7;
            g = lerp(74, 134, stepped) + forestPatch * 22 + grain * 0.8;
            b = lerp(58, 92, stepped) + forestPatch * 8 + grain * 0.5;

            // Теплі вапняково-базальтові схили на перепадах терас
            if (cliffAmt > 0.02) {
              const striation = Math.sin(e * 48 + wx * 0.5) * 0.5 + 0.5;
              const cr = lerp(96, 134, striation);
              const cg = lerp(96, 128, striation);
              const cb = lerp(88, 114, striation);
              r = lerp(r, cr, cliffAmt * 0.72);
              g = lerp(g, cg, cliffAmt * 0.72);
              b = lerp(b, cb, cliffAmt * 0.72);
            }

            // Високогірне каміння біля Маяка та прикордонних хребтів
            if (stepped > 0.68 || cBorder < 0.024) {
              const rock = Math.max(smoothstep(0.68, 0.94, stepped), 1 - smoothstep(0.0, 0.026, cBorder));
              r = lerp(r, 128, rock * 0.55);
              g = lerp(g, 128, rock * 0.48);
              b = lerp(b, 118, rock * 0.48);
            }

            // Багряна тінь розлому біля Тріщини Периметра
            const mutation = Math.exp(-((wx + 7.4) ** 2 + (wy - 20.6) ** 2) / 26);
            if (mutation > 0.06) {
              r = lerp(r, 134, mutation * 0.58);
              g = lerp(g, 52, mutation * 0.52);
              b = lerp(b, 68, mutation * 0.5);
            }

            // Північний берег (піщано-галькова кромка ЛИШЕ біля північного моря!)
            if (wy < -16 && cLand < 0.52) {
              const beach = smoothstep(0.52, 0.34, cLand);
              r = lerp(r, 158, beach * 0.55);
              g = lerp(g, 162, beach * 0.52);
              b = lerp(b, 138, beach * 0.48);
            }

            // Титановий міст Північної Брами «СІЕЛЬ»
            if (onBr) {
              r = 166; g = 174; b = 178;
            }

            r *= light; g *= light; b *= light;
            const bioPatch = smoothstep(0.52, 0.78, forestPatch);
            nr = r * 0.24 + mutation * 32;
            ng = g * 0.34 + bioPatch * 30;
            nb = b * 0.44 + bioPatch * 36;
            alpha = Math.round(255 * southAlpha);
          }
        }

        dd[idx4] = clamp(r, 0, 255);
        dd[idx4 + 1] = clamp(g, 0, 255);
        dd[idx4 + 2] = clamp(b, 0, 255);
        dd[idx4 + 3] = alpha;

        nd[idx4] = clamp(nr, 0, 255);
        nd[idx4 + 1] = clamp(ng, 0, 255);
        nd[idx4 + 2] = clamp(nb, 0, 255);
        nd[idx4 + 3] = alpha;
      }
    }

    dCtx.putImageData(dImg, 0, 0);
    nCtx.putImageData(nImg, 0, 0);

    // 3. Запікаємо органічні басейни, річки, стежки, естакади монорейки та густий килим лісу!
    this.bakeVectorGeographyAndCanopy(dCtx, false);
    this.bakeVectorGeographyAndCanopy(nCtx, true);
  }

  kmToBake(wx, wy) {
    const { halfW, halfH } = SECTOR1_CONFIG;
    return [((wx + halfW) / (halfW * 2)) * REG_BAKE_W, ((wy + halfH) / (halfH * 2)) * REG_BAKE_H];
  }

  bakeOrganicPool(ctx, cx, cy, rx, ry, seedOffset, isNight) {
    const pts = [];
    const steps = 32;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const wob =
        0.84 +
        0.18 * this.detailNoise.fbm(Math.cos(a) * 1.4 + seedOffset, Math.sin(a) * 1.4 - seedOffset, 3) +
        0.08 * Math.sin(a * 3 + seedOffset);
      pts.push(this.kmToBake(cx + Math.cos(a) * rx * wob, cy + Math.sin(a) * ry * wob));
    }
    const drawPoly = (scale, offsetX, offsetY) => {
      const [bcx, bcy] = this.kmToBake(cx, cy);
      ctx.beginPath();
      pts.forEach(([px, py], i) => {
        const x = bcx + (px - bcx) * scale + offsetX;
        const y = bcy + (py - bcy) * scale + offsetY;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
    };

    // Скельний берег / тінь западини
    drawPoly(1.13, 0, 2);
    ctx.fillStyle = isNight ? 'rgba(4, 14, 20, 0.72)' : 'rgba(26, 42, 38, 0.56)';
    ctx.fill();

    // Мілководна облямівка
    drawPoly(1.03, 0, 0);
    ctx.fillStyle = isNight ? 'rgba(28, 128, 152, 0.72)' : '#2f7e90';
    ctx.fill();

    // Середня глибина
    drawPoly(0.84, 0, 0);
    ctx.fillStyle = isNight ? 'rgba(18, 92, 118, 0.85)' : '#1e5b70';
    ctx.fill();

    // Глибока чаша
    drawPoly(0.56, 0, 1);
    ctx.fillStyle = isNight ? 'rgba(14, 58, 82, 0.92)' : '#144154';
    ctx.fill();

    // Тонка біла лінія прибою
    drawPoly(1.0, 0, 0);
    ctx.strokeStyle = isNight ? 'rgba(125, 211, 252, 0.34)' : 'rgba(186, 238, 246, 0.42)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  bakeVectorGeographyAndCanopy(targetCtx, isNight) {
    const ppkX = REG_BAKE_W / SECTOR1_CONFIG.widthKm;

    // 1. Запечений килим лісових крон (щоб уже на LOD 1 карта виглядала соковито й детально, немов Genshin!)
    targetCtx.save();
    for (let i = 0; i < this.forestProps.length; i++) {
      const t = this.forestProps[i];
      if (t.type === 'dead_scrub') continue;
      const [bx, by] = this.kmToBake(t.x, t.y);
      const rad = Math.max(2.6, t.r * ppkX * 0.96);

      // Мʼяка тінь крони на південний схід
      targetCtx.fillStyle = isNight ? 'rgba(2, 8, 12, 0.42)' : 'rgba(8, 22, 16, 0.36)';
      targetCtx.beginPath();
      targetCtx.arc(bx + rad * 0.36, by + rad * 0.42, rad * 0.95, 0, Math.PI * 2);
      targetCtx.fill();

      // Темна база крони + освітлена північно-західна верхівка
      let cBase, cTop;
      if (t.type === 'mushroom') {
        cBase = isNight ? '#1c6d6b' : '#3a8c84';
        cTop = isNight ? '#5eead4' : '#7fd8cc';
      } else if (t.type === 'crimson') {
        cBase = isNight ? '#4f2430' : '#763b42';
        cTop = isNight ? '#9f4650' : '#a85a5e';
      } else if (t.type === 'crystal_fern') {
        cBase = isNight ? '#165260' : '#368a7f';
        cTop = isNight ? '#67e8f9' : '#85dfd0';
      } else {
        cBase = isNight ? '#10342e' : t.type === 'spiral_tree' ? '#245d44' : '#1b4938';
        cTop = isNight ? '#1f685a' : t.type === 'spiral_tree' ? '#428e64' : '#327252';
      }

      targetCtx.fillStyle = cBase;
      targetCtx.beginPath();
      targetCtx.arc(bx, by, rad, 0, Math.PI * 2);
      targetCtx.fill();

      targetCtx.fillStyle = cTop;
      targetCtx.beginPath();
      targetCtx.arc(bx - rad * 0.2, by - rad * 0.22, rad * 0.62, 0, Math.PI * 2);
      targetCtx.fill();
    }
    targetCtx.restore();

    // 2. Органічні водні басейни (Затоплені Шпилі, кратер Геліос-04, Джерело Аури)
    this.bakeOrganicPool(targetCtx, 13.6, -11.8, 4.3, 3.2, 2.1, isNight);
    this.bakeOrganicPool(targetCtx, -13.4, -10.2, 3.8, 3.0, 5.4, isNight);
    this.bakeOrganicPool(targetCtx, 6.4, 8.6, 1.45, 1.15, 8.2, isNight);

    // 3. Єдина річкова мережа з плавним розширенням русла (1:1 з картою Континенту)
    targetCtx.save();
    targetCtx.lineCap = 'round';
    targetCtx.lineJoin = 'round';
    for (let ri = 0; ri < SECTOR1_RIVERS.length; ri++) {
      const river = SECTOR1_RIVERS[ri];
      const isMain = ri === 0;
      // Малюємо сегментами з плавним наростанням товщини
      for (let i = 0; i < river.length - 1; i++) {
        const t = i / (river.length - 1);
        const w = isMain ? lerp(9, 26, Math.pow(t, 1.25)) : lerp(6, 12, t);
        const [x1, y1] = this.kmToBake(river[i][0], river[i][1]);
        const [x2, y2] = this.kmToBake(river[i + 1][0], river[i + 1][1]);
        // Тіньові береги (AO)
        targetCtx.strokeStyle = isNight ? 'rgba(6, 28, 38, 0.85)' : 'rgba(18, 48, 46, 0.65)';
        targetCtx.lineWidth = w + 7;
        targetCtx.beginPath();
        targetCtx.moveTo(x1, y1);
        targetCtx.lineTo(x2, y2);
        targetCtx.stroke();

        // Глибока вода
        targetCtx.strokeStyle = isNight ? '#0e4c64' : '#1a4c60';
        targetCtx.lineWidth = w + 2;
        targetCtx.beginPath();
        targetCtx.moveTo(x1, y1);
        targetCtx.lineTo(x2, y2);
        targetCtx.stroke();

        // Світла течія
        targetCtx.strokeStyle = isNight ? 'rgba(52, 186, 232, 0.72)' : '#3d9cb4';
        targetCtx.lineWidth = w * 0.62;
        targetCtx.beginPath();
        targetCtx.moveTo(x1, y1);
        targetCtx.lineTo(x2, y2);
        targetCtx.stroke();

        // Відблиск поверхні
        targetCtx.strokeStyle = isNight ? 'rgba(165, 243, 252, 0.34)' : 'rgba(202, 244, 250, 0.44)';
        targetCtx.lineWidth = Math.max(1.5, w * 0.16);
        targetCtx.beginPath();
        targetCtx.moveTo(x1, y1);
        targetCtx.lineTo(x2, y2);
        targetCtx.stroke();
      }
    }

    // Дельта / естуарій «Смарагдового Потоку» у Північному морі
    const [ex, ey] = this.kmToBake(2.6, -22.2);
    const estGrad = targetCtx.createRadialGradient(ex, ey, 5, ex, ey - 10, 52);
    if (isNight) {
      estGrad.addColorStop(0, 'rgba(56, 189, 248, 0.56)');
      estGrad.addColorStop(1, 'rgba(14, 58, 78, 0)');
    } else {
      estGrad.addColorStop(0, 'rgba(72, 172, 192, 0.72)');
      estGrad.addColorStop(1, 'rgba(26, 78, 98, 0)');
    }
    targetCtx.fillStyle = estGrad;
    targetCtx.beginPath();
    targetCtx.ellipse(ex, ey - 6, 46, 26, -0.08, 0, Math.PI * 2);
    targetCtx.fill();

    // 4. Торні стежки (камʼяно-земляні дороги між локаціями)
    for (const trail of SECTOR1_TRAILS) {
      this.strokeSmoothSpline(targetCtx, trail, isNight ? 'rgba(12, 22, 28, 0.5)' : 'rgba(28, 36, 28, 0.35)', 6.2);
      this.strokeSmoothSpline(targetCtx, trail, isNight ? 'rgba(202, 192, 166, 0.25)' : 'rgba(222, 210, 182, 0.52)', 3.1);
    }

    // 5. Естакади монорейки (подвійна титанова балка з тінню на землі й опорами)
    for (const rail of SECTOR1_MONORAIL) {
      targetCtx.save();
      targetCtx.translate(4, 5);
      targetCtx.setLineDash([18, 6]);
      this.strokeSmoothSpline(targetCtx, rail, 'rgba(2, 6, 10, 0.45)', 6.0);
      targetCtx.restore();

      targetCtx.save();
      targetCtx.setLineDash([18, 6]);
      this.strokeSmoothSpline(targetCtx, rail, isNight ? '#1e3540' : '#4a5458', 5.2);
      this.strokeSmoothSpline(targetCtx, rail, isNight ? 'rgba(186, 230, 253, 0.46)' : 'rgba(222, 228, 226, 0.72)', 2.4);
      targetCtx.setLineDash([]);
      targetCtx.restore();
    }

    // 6. Делікатні межі підзон усередині Сектора I
    targetCtx.strokeStyle = isNight ? 'rgba(125, 211, 252, 0.14)' : 'rgba(235, 230, 218, 0.18)';
    targetCtx.lineWidth = 1.1;
    targetCtx.setLineDash([5, 7]);
    for (const sz of SECTOR1_SUBZONES) {
      targetCtx.beginPath();
      sz.polygon.forEach(([px, py], idx) => {
        const [bx, by] = this.kmToBake(px, py);
        if (idx === 0) targetCtx.moveTo(bx, by);
        else targetCtx.lineTo(bx, by);
      });
      targetCtx.closePath();
      targetCtx.stroke();
    }
    targetCtx.setLineDash([]);
    targetCtx.restore();
  }

  strokeSmoothSpline(ctx, pts, color, width) {
    if (pts.length < 2) return;
    ctx.beginPath();
    const mapped = pts.map(([x, y]) => this.kmToBake(x, y));
    ctx.moveTo(mapped[0][0], mapped[0][1]);
    for (let i = 1; i < mapped.length - 1; i++) {
      const mx = (mapped[i][0] + mapped[i + 1][0]) * 0.5;
      const my = (mapped[i][1] + mapped[i + 1][1]) * 0.5;
      ctx.quadraticCurveTo(mapped[i][0], mapped[i][1], mx, my);
    }
    const last = mapped[mapped.length - 1];
    ctx.lineTo(last[0], last[1]);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  ensureMistMask(unlockedSubzones) {
    const sig = SECTOR1_SUBZONES.map((s) => (unlockedSubzones[s.id] ? '1' : '0')).join('');
    if (sig === this.cachedUnlockSig) return;
    this.cachedUnlockSig = sig;

    const raw = document.createElement('canvas');
    raw.width = REG_MASK_W;
    raw.height = REG_MASK_H;
    const rCtx = raw.getContext('2d');
    const img = rCtx.createImageData(REG_MASK_W, REG_MASK_H);
    const d = img.data;
    for (let i = 0; i < REG_MASK_W * REG_MASK_H; i++) {
      const szIdx = this.subzoneGrid[i];
      const sz = SECTOR1_SUBZONES[szIdx];
      const locked = sz && !unlockedSubzones[sz.id];
      const onS1 = this.s1MaskGrid[i];
      const o = i * 4;
      if (locked && onS1 > 0.1) {
        d[o] = 255;
        d[o + 1] = 255;
        d[o + 2] = 255;
        d[o + 3] = 240;
      }
    }
    rCtx.putImageData(img, 0, 0);

    const mCtx = this.mistMaskCanvas.getContext('2d');
    mCtx.clearRect(0, 0, REG_MASK_W, REG_MASK_H);
    mCtx.filter = 'blur(12px)';
    mCtx.drawImage(raw, 0, 0);
    mCtx.filter = 'none';
  }

  getPxPerKm(viewW, viewH, camera) {
    const baseFit = Math.min(viewW / SECTOR1_CONFIG.widthKm, viewH / SECTOR1_CONFIG.heightKm) * 0.96;
    return baseFit * camera.zoom;
  }

  worldToScreen(wx, wy, viewW, viewH, camera) {
    const ppk = this.getPxPerKm(viewW, viewH, camera);
    return {
      x: viewW * 0.5 + (wx - camera.x) * ppk,
      y: viewH * 0.5 + (wy - camera.y) * ppk,
    };
  }

  screenToWorld(sx, sy, viewW, viewH, camera) {
    const ppk = this.getPxPerKm(viewW, viewH, camera);
    return {
      x: camera.x + (sx - viewW * 0.5) / ppk,
      y: camera.y + (sy - viewH * 0.5) / ppk,
    };
  }

  getSubzoneAt(wx, wy) {
    const { halfW, halfH } = SECTOR1_CONFIG;
    if (Math.abs(wx) > halfW || Math.abs(wy) > halfH) return SECTOR1_SUBZONES[0];
    const px = clamp(Math.round(((wx + halfW) / (halfW * 2)) * (REG_MASK_W - 1)), 0, REG_MASK_W - 1);
    const py = clamp(Math.round(((wy + halfH) / (halfH * 2)) * (REG_MASK_H - 1)), 0, REG_MASK_H - 1);
    return SECTOR1_SUBZONES[this.subzoneGrid[py * REG_MASK_W + px]] || SECTOR1_SUBZONES[0];
  }

  getStructureVisualRadius(st, ppk) {
    let minPx = 9.5;
    if (st.kind === 'biodome_mega') minPx = 20;
    else if (st.kind === 'ruin_major') minPx = 18;
    else if (st.kind === 'beacon' || st.blueprintType === 'sector_ridge_gate' || st.blueprintType === 'ciel_gate_fortress') minPx = 15;
    else if (st.kind === 'metro' || st.kind === 'biodome_medium') minPx = 11.5;
    return Math.max(minPx, st.radiusKm * 0.64 * ppk);
  }

  getStructureFilterGroup(st) {
    if (st.kind === 'biodome_mega' || st.kind === 'biodome_medium') return 'biodome';
    if (st.kind === 'ruin_major' || st.kind === 'ruin_minor') return 'ruin';
    return 'story';
  }

  render(ctx, viewW, viewH, camera, state, timeSec) {
    const isNight = state.lighting === 'bionight';
    const isGM = state.role === 'gm';
    const ppk = this.getPxPerKm(viewW, viewH, camera);
    const { halfW, halfH, widthKm, heightKm } = SECTOR1_CONFIG;
    const lod = camera.zoom < 1.12 ? 1 : camera.zoom < 2.3 ? 2 : camera.zoom < 4.2 ? 3 : 4;

    const topLeft = this.worldToScreen(-halfW, -halfH, viewW, viewH, camera);
    const mapW = widthKm * ppk;
    const mapH = heightKm * ppk;

    // 1. Фон океану / простору, привʼязаний до світових координат карти (без «гуляння»)
    const bgGrad = ctx.createRadialGradient(
      topLeft.x + mapW * 0.5,
      topLeft.y + mapH * 0.44,
      mapW * 0.12,
      topLeft.x + mapW * 0.5,
      topLeft.y + mapH * 0.44,
      Math.max(mapW, mapH) * 0.95
    );
    if (isNight) {
      bgGrad.addColorStop(0, '#091822');
      bgGrad.addColorStop(0.55, '#050e16');
      bgGrad.addColorStop(1, '#02060b');
    } else {
      bgGrad.addColorStop(0, '#0e222b');
      bgGrad.addColorStop(0.58, '#08131a');
      bgGrad.addColorStop(1, '#04090e');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, viewW, viewH);

    // 2. Базова запечена топографія (витягнутий клин, хребти, сусідні сектори, річки, монорейка)
    ctx.drawImage(isNight ? this.nightCanvas : this.dayCanvas, topLeft.x, topLeft.y, mapW, mapH);

    // 3. Делікатна біолюмінесцентна флора, привʼязана до пікселів малюнка (LOD 2+)
    if (lod >= 2) {
      this.drawAlienForestOverlay(ctx, viewW, viewH, camera, ppk, isNight, lod, timeSec);
    }

    // 4. Ареали неземної фауни (LOD 2+)
    if (lod >= 2) {
      this.drawFaunaZones(ctx, viewW, viewH, camera, ppk, state, isNight);
    }

    // 5. Усі 25 повноцінних архітектурних споруд (включно з міжсекторними брамами)
    const structureBoxes = this.drawStructures(ctx, viewW, viewH, camera, ppk, state, isNight, lod, timeSec);

    // 6. Користувацькі маркери ГМ / гравців (лише вони використовують пін-гліфи)
    this.drawCustomMarkers(ctx, viewW, viewH, camera, state, isNight);

    // 7. Жива димка підзон (відсічена лише по Сектору I)
    this.ensureMistMask(state.unlockedSubzones);
    const mc = this.mistCompositeCanvas;
    const mCtx = mc.getContext('2d');
    mCtx.clearRect(0, 0, mc.width, mc.height);
    mCtx.globalCompositeOperation = 'source-over';
    mCtx.globalAlpha = 1;
    mCtx.drawImage(this.mistMaskCanvas, 0, 0);
    mCtx.globalCompositeOperation = 'source-atop';
    mCtx.fillStyle = isNight ? 'rgba(9, 20, 28, 0.8)' : 'rgba(176, 194, 198, 0.6)';
    mCtx.fillRect(0, 0, mc.width, mc.height);
    mCtx.globalAlpha = isNight ? 0.56 : 0.72;
    const ox = ((timeSec * 8) % mc.width + mc.width) % mc.width;
    const oy = ((timeSec * 3.2) % mc.height + mc.height) % mc.height;
    for (let ty = -1; ty <= 0; ty++) {
      for (let tx = -1; tx <= 0; tx++) {
        mCtx.drawImage(this.mistCanvas, ox + tx * mc.width, oy + ty * mc.height, mc.width, mc.height);
      }
    }
    mCtx.globalCompositeOperation = 'source-over';

    ctx.save();
    ctx.globalAlpha = isGM ? 0.42 : 0.92;
    ctx.drawImage(mc, topLeft.x, topLeft.y, mapW, mapH);
    ctx.restore();

    // 8. Прикордонні підписи сусідніх секторів, океану та Сіель
    this.drawBorderNeighborLabels(ctx, viewW, viewH, camera, isNight);

    // 9. Єдиний прохід підписів з авто-рознесенням колізій (AABB De-Collision)
    this.drawRegionLabels(ctx, viewW, viewH, camera, state, isNight, lod, structureBoxes);

    // 10. Лінійка маршруту
    this.drawRouteRuler(ctx, viewW, viewH, camera, state.routePoints);

    // 11. Фішка загону дослідників
    this.drawPartyToken(ctx, viewW, viewH, camera, state.partyPos, isNight, timeSec);

    // 12. Живі Ping-кільця
    this.drawPings(ctx, viewW, viewH, camera, state.pings, timeSec);
  }

  drawBorderNeighborLabels(ctx, viewW, viewH, camera, isNight) {
    ctx.save();
    ctx.font = '600 10.5px "Cinzel", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const items = [
      { x: 0, y: -30.8, text: '↑ ПІВНІЧНЕ МОРЕ КОВЧЕГА', rot: 0, color: isNight ? 'rgba(103,232,249,0.62)' : 'rgba(140,214,228,0.68)' },
      { x: 0, y: 31.3, text: '↓ ЦИТАДЕЛЬ «СІЕЛЬ» (СЕКТОР 0)', rot: 0, color: 'rgba(226,194,117,0.82)' },
      { x: -22.2, y: -2.0, text: '← СЕКТОР VIII: ІСКАЖОНІ ДЖУНГЛІ', rot: -Math.PI / 2, color: 'rgba(217,120,104,0.72)' },
      { x: 22.2, y: -2.0, text: 'СЕКТОР II: ІРЖАВІ ПУСТКИ →', rot: Math.PI / 2, color: 'rgba(214,154,104,0.72)' },
    ];
    for (const it of items) {
      const p = this.worldToScreen(it.x, it.y, viewW, viewH, camera);
      if (p.x < -180 || p.x > viewW + 180 || p.y < -120 || p.y > viewH + 120) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(it.rot);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(4, 9, 15, 0.72)';
      ctx.strokeText(it.text, 0, 0);
      ctx.fillStyle = it.color;
      ctx.fillText(it.text, 0, 0);
      ctx.restore();
    }
    const rv = this.worldToScreen(2.2, -11.4, viewW, viewH, camera);
    if (rv.x > 0 && rv.x < viewW && rv.y > 0 && rv.y < viewH) {
      ctx.save();
      ctx.translate(rv.x, rv.y);
      ctx.rotate(-1.45);
      ctx.font = 'italic 600 9.5px "Inter", sans-serif';
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(4, 12, 18, 0.75)';
      ctx.strokeText('Смарагдовий Потік', 0, 0);
      ctx.fillStyle = isNight ? 'rgba(125,211,252,0.72)' : 'rgba(202,244,250,0.78)';
      ctx.fillText('Смарагдовий Потік', 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  drawAlienForestOverlay(ctx, viewW, viewH, camera, ppk, isNight, lod, timeSec) {
    const viewMinX = camera.x - (viewW * 0.5) / ppk - 1.2;
    const viewMaxX = camera.x + (viewW * 0.5) / ppk + 1.2;
    const viewMinY = camera.y - (viewH * 0.5) / ppk - 1.2;
    const viewMaxY = camera.y + (viewH * 0.5) / ppk + 1.2;
    const hasAtlas = !!this.artAssets?.structuresAtlas;

    // Коли атлас і мальована карта готові — використовуємо ТІЛЬКИ піксельно привʼязані якорі!
    if (hasAtlas && this.paintedBioAnchors.length > 0) {
      ctx.save();
      for (let i = 0; i < this.paintedBioAnchors.length; i++) {
        const a = this.paintedBioAnchors[i];
        if (a.x < viewMinX || a.x > viewMaxX || a.y < viewMinY || a.y > viewMaxY) continue;
        if (lod === 2 && i % 3 !== 0) continue;

        const s = this.worldToScreen(a.x, a.y, viewW, viewH, camera);
        const rad = Math.max(2.2, a.r * ppk);

        if (isNight) {
          const pulse = 0.55 + 0.45 * Math.sin(timeSec * 1.25 + a.phase);
          const alpha = (lod === 2 ? 0.16 : 0.26) * pulse;
          const haloR = clamp(rad * (lod === 2 ? 1.5 : 1.9), 4, 24);
          const hg = ctx.createRadialGradient(s.x, s.y, 0.5, s.x, s.y, haloR);
          hg.addColorStop(0, `rgba(${a.glowCol}, ${alpha.toFixed(3)})`);
          hg.addColorStop(1, `rgba(${a.glowCol}, 0)`);
          ctx.fillStyle = hg;
          ctx.beginPath();
          ctx.arc(s.x, s.y, haloR, 0, Math.PI * 2);
          ctx.fill();
        }

        if (lod >= 3) {
          const sz = clamp(rad * 2.1, 7, 26);
          ctx.save();
          ctx.globalAlpha = isNight ? 0.78 : 0.72;
          ctx.translate(s.x, s.y);
          ctx.rotate(a.rot);
          drawAtlasSprite(ctx, this.artAssets, a.spriteKey, isNight, -sz * 0.5, -sz * 0.5, sz, sz);
          ctx.restore();
        }
      }
      ctx.restore();
      return;
    }

    ctx.save();
    for (let i = 0; i < this.forestProps.length; i++) {
      const t = this.forestProps[i];
      if (t.x < viewMinX || t.x > viewMaxX || t.y < viewMinY || t.y > viewMaxY) continue;
      if (lod === 2 && i % 4 !== 0) continue;
      if (t.type === 'dead_scrub') continue;

      const s = this.worldToScreen(t.x, t.y, viewW, viewH, camera);
      const rad = Math.max(2.6, t.r * ppk);

      if (t.type === 'mushroom') {
        ctx.fillStyle = isNight ? 'rgba(46, 230, 182, 0.74)' : '#4ca89c';
        ctx.beginPath();
        ctx.arc(s.x, s.y, rad * 0.92, 0, Math.PI * 2);
        ctx.fill();
        if (lod >= 3) {
          ctx.strokeStyle = isNight ? 'rgba(165, 243, 252, 0.55)' : 'rgba(224, 250, 244, 0.55)';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = isNight ? 'rgba(186, 250, 255, 0.9)' : '#b4f2e8';
          ctx.beginPath();
          ctx.arc(s.x, s.y, rad * 0.34, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (t.type === 'crystal_fern') {
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(t.rot);
        for (let k = 0; k < 5; k++) {
          ctx.rotate((Math.PI * 2) / 5);
          ctx.fillStyle = isNight ? 'rgba(45, 212, 191, 0.72)' : 'rgba(72, 186, 168, 0.78)';
          ctx.beginPath();
          ctx.ellipse(rad * 0.56, 0, rad * 0.58, rad * 0.19, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = isNight ? '#ccfbf1' : '#e6fffa';
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(1.2, rad * 0.18), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (isNight && t.glow && Math.sin(timeSec * 1.4 + i) > 0.42) {
        ctx.fillStyle = 'rgba(52, 211, 153, 0.25)';
        ctx.beginPath();
        ctx.arc(s.x, s.y, rad * 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  drawFaunaZones(ctx, viewW, viewH, camera, ppk, state, isNight) {
    const isGM = state.role === 'gm';
    ctx.save();
    for (const fz of SECTOR1_FAUNA_ZONES) {
      const sz = this.getSubzoneAt(fz.x, fz.y);
      if (!state.unlockedSubzones[sz.id] && !isGM) continue;
      const p = this.worldToScreen(fz.x, fz.y, viewW, viewH, camera);
      const r = fz.radius * ppk;
      ctx.strokeStyle = isNight ? 'rgba(134, 239, 172, 0.26)' : 'rgba(134, 239, 172, 0.34)';
      ctx.fillStyle = isNight ? 'rgba(52, 211, 153, 0.04)' : 'rgba(52, 211, 153, 0.055)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '500 10px "Inter", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = isNight ? 'rgba(167, 243, 208, 0.72)' : 'rgba(218, 242, 224, 0.78)';
      ctx.fillText(`✿ ${fz.name}`, p.x, p.y - r + 13);
    }
    ctx.restore();
  }

  drawStructures(ctx, viewW, viewH, camera, ppk, state, isNight, lod, timeSec) {
    const isGM = state.role === 'gm';
    const filter = state.regionFilter || 'all';
    const rendered = [];

    for (const st of SECTOR1_STRUCTURES) {
      if (st.gmOnly && !isGM) continue;
      const unlocked = !!state.unlockedSubzones[st.subzoneId];
      if (
        !unlocked &&
        !isGM &&
        st.kind !== 'biodome_mega' &&
        st.kind !== 'beacon' &&
        st.blueprintType !== 'ciel_gate_fortress' &&
        st.blueprintType !== 'sector_ridge_gate'
      ) {
        continue;
      }

      const group = this.getStructureFilterGroup(st);
      const isFilterMatch = filter === 'all' || filter === group;
      const isSelected = state.selected?.type === 'structure' && state.selected?.id === st.id;
      const isHovered = state.hoveredStructureId === st.id;
      const s = this.worldToScreen(st.x, st.y, viewW, viewH, camera);
      const r = this.getStructureVisualRadius(st, ppk);

      // Відсікаємо далеко за екраном
      if (s.x < -r * 2.5 || s.x > viewW + r * 2.5 || s.y < -r * 2.5 || s.y > viewH + r * 2.5) continue;

      ctx.save();
      ctx.globalAlpha = isFilterMatch || isSelected || isHovered ? 1 : 0.22;
      ctx.translate(s.x, s.y);

      if (isHovered && !isSelected) {
        ctx.strokeStyle = 'rgba(245, 223, 170, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.18, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      this.drawArchitecturalStructure(ctx, st, r, isNight, lod, isSelected || isHovered, timeSec);
      ctx.restore();

      rendered.push({ st, sx: s.x, sy: s.y, r, group, isFilterMatch, isSelected, isHovered });
    }

    return rendered;
  }

  /**
   * Повноцінні архітектурні мініатюри (вид зверху) для всіх 23 локацій Сектора I.
   */
  drawArchitecturalStructure(ctx, st, r, isNight, lod, isHi, timeSec) {
    if (this.artAssets?.structuresAtlas && this.drawPaintedStructure(ctx, st, r, isNight, isHi, timeSec, lod)) {
      return;
    }

    const bp = st.blueprintType;
    const strokeHi = '#f5dfaa';

    if (bp === 'biodome_mega') {
      this.drawBioDomeMega(ctx, r, st.intact ?? 0.78, isNight, lod, isHi);
    } else if (bp === 'biodome_medium') {
      this.drawBioDomeMedium(ctx, r, st.domeVariant || 'standard', st.intact ?? 0.75, isNight, lod, isHi);
    } else if (bp === 'beacon_raphael') {
      this.drawBeaconRaphael(ctx, r, isNight, isHi, timeSec);
    } else if (bp === 'metro_wagon_hub') {
      this.drawMetroWagonHub(ctx, r, st.angle || 0, isNight, isHi, timeSec);
    } else if (bp === 'ruin_orbital_ring') {
      this.drawOrbitalRing(ctx, r, st.angle || 0, isNight, lod, isHi, timeSec);
    } else if (bp === 'ruin_hex_spire') {
      this.drawHexSpires(ctx, r, st.angle || 0, isNight, isHi, timeSec);
    } else if (bp === 'ruin_megamachine_ribs') {
      this.drawMegamachineRibs(ctx, r, st.angle || 0, isNight, isHi, timeSec);
    } else if (bp === 'ruin_cryo_vault') {
      this.drawCryoVault(ctx, r, st.angle || 0, isNight, isHi);
    } else if (bp === 'ruin_relay_pylon') {
      this.drawRelayPylon(ctx, r, st.angle || 0, isNight, isHi, timeSec);
    } else if (bp === 'ruin_memory_well') {
      this.drawMemoryWell(ctx, r, isNight, isHi, timeSec);
    } else if (bp === 'stela_plaza') {
      this.drawStelaPlaza(ctx, r, isNight, isHi, timeSec);
    } else if (bp === 'crystal_spring') {
      this.drawCrystalSpring(ctx, r, isNight, isHi, timeSec);
    } else if (bp === 'drone_depot') {
      this.drawDroneDepot(ctx, r, st.angle || 0, isNight, isHi);
    } else if (bp === 'aqueduct_bridge') {
      this.drawAqueductBridge(ctx, r, st.angle || 0, isNight, isHi);
    } else if (bp === 'drainage_pier') {
      this.drawDrainagePier(ctx, r, isNight, isHi);
    } else if (bp === 'perimeter_breach') {
      this.drawPerimeterBreach(ctx, r, st.angle || -0.62, isNight, isHi, timeSec);
    } else if (bp === 'ciel_gate_fortress') {
      this.drawCielGateFortress(ctx, r, isNight, isHi, timeSec);
    } else if (bp === 'sector_ridge_gate') {
      this.drawSectorRidgeGate(ctx, r, st.angle || 0, isNight, isHi, timeSec);
    } else {
      // Резерв: камʼяний шестигранник замість пін-іконки
      this.drawHex(ctx, 0, 0, r * 0.72, isHi ? strokeHi : '#d4a853', '#2d373d');
    }
  }

  drawSectorRidgeGate(ctx, r, angle, isNight, isHi, timeSec) {
    ctx.save();
    ctx.rotate(angle);
    // Горизонтальна дорога перевалу
    ctx.fillStyle = isNight ? '#1f2b32' : '#6c767a';
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#d4a853';
    ctx.lineWidth = 1.4;
    ctx.fillRect(-r * 1.15, -r * 0.36, r * 2.3, r * 0.72);
    ctx.strokeRect(-r * 1.15, -r * 0.36, r * 2.3, r * 0.72);
    // Парні шестигранні бастіони зверху та знизу
    this.drawHex(ctx, 0, -r * 0.62, r * 0.34, isHi ? '#f5dfaa' : '#d4a853', isNight ? '#1d2d36' : '#56646c');
    this.drawHex(ctx, 0, r * 0.62, r * 0.34, isHi ? '#f5dfaa' : '#d4a853', isNight ? '#1d2d36' : '#56646c');
    // Вертикальна карантинна завіса
    const pulse = 0.65 + 0.35 * Math.sin(timeSec * 2.4);
    ctx.strokeStyle = `rgba(125, 235, 255, ${(0.8 * pulse).toFixed(2)})`;
    ctx.lineWidth = Math.max(2, r * 0.1);
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.48);
    ctx.lineTo(0, r * 0.48);
    ctx.stroke();
    ctx.restore();
  }

  drawStructureCompoundBase(ctx, st, r, isNight, lod, timeSec) {
    if (lod < 2) return;
    const bp = st.blueprintType;
    const strokeMain = isNight ? 'rgba(125, 211, 252, 0.28)' : 'rgba(222, 214, 192, 0.36)';
    const strokeGold = isNight ? 'rgba(212, 168, 83, 0.32)' : 'rgba(212, 168, 83, 0.42)';
    const fillPad = isNight ? 'rgba(10, 22, 30, 0.34)' : 'rgba(42, 54, 52, 0.24)';

    ctx.save();
    if (bp === 'biodome_mega' || bp === 'biodome_medium') {
      const arms = bp === 'biodome_mega' ? 6 : 4;
      // Радіальні доріжки-причали комплексу
      ctx.strokeStyle = strokeMain;
      ctx.lineWidth = Math.max(2, r * 0.1);
      for (let i = 0; i < arms; i++) {
        const a = (i * Math.PI * 2) / arms + (bp === 'biodome_medium' ? Math.PI / 4 : 0);
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.96, Math.sin(a) * r * 0.96);
        ctx.lineTo(Math.cos(a) * r * 1.48, Math.sin(a) * r * 1.48);
        ctx.stroke();
      }
      // Зовнішнє кільце утримання
      ctx.fillStyle = fillPad;
      ctx.strokeStyle = isNight ? 'rgba(52, 211, 153, 0.28)' : 'rgba(167, 243, 208, 0.34)';
      ctx.lineWidth = Math.max(1.2, r * 0.045);
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (isNight) {
        const p = 0.55 + 0.45 * Math.sin(timeSec * 1.4 + (st.x || 0));
        ctx.strokeStyle = `rgba(94, 234, 212, ${(0.22 * p).toFixed(2)})`;
        ctx.setLineDash([6, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.36, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (bp === 'ruin_orbital_ring' || bp === 'ruin_hex_spire') {
      ctx.rotate(st.angle || 0);
      ctx.strokeStyle = strokeGold;
      ctx.lineWidth = Math.max(1.4, r * 0.055);
      for (let i = 0; i < 3; i++) {
        const a0 = i * ((Math.PI * 2) / 3) + 0.18;
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.34, a0, a0 + 1.32);
        ctx.stroke();
        const mx = Math.cos(a0 + 0.66) * r * 1.42;
        const my = Math.sin(a0 + 0.66) * r * 1.42;
        ctx.fillStyle = isNight ? 'rgba(251, 191, 36, 0.55)' : 'rgba(212, 168, 83, 0.65)';
        ctx.beginPath();
        ctx.arc(mx, my, Math.max(1.8, r * 0.07), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (bp === 'beacon_raphael') {
      // 8-кутний камʼяний еспланадний двір і 4 енергоканали
      ctx.strokeStyle = isNight ? 'rgba(103, 232, 249, 0.36)' : 'rgba(125, 211, 252, 0.32)';
      ctx.lineWidth = Math.max(1.8, r * 0.07);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9);
        ctx.lineTo(Math.cos(a) * r * 1.48, Math.sin(a) * r * 1.48);
        ctx.stroke();
      }
      ctx.fillStyle = fillPad;
      ctx.strokeStyle = strokeGold;
      ctx.lineWidth = Math.max(1.2, r * 0.045);
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4 - Math.PI / 8;
        const px = Math.cos(a) * r * 1.32;
        const py = Math.sin(a) * r * 1.32;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (bp === 'sector_ridge_gate' || bp === 'ciel_gate_fortress') {
      ctx.rotate(bp === 'sector_ridge_gate' ? st.angle || 0 : 0);
      ctx.fillStyle = fillPad;
      ctx.strokeStyle = strokeGold;
      ctx.lineWidth = Math.max(1.4, r * 0.05);
      if (bp === 'sector_ridge_gate') {
        ctx.fillRect(-r * 1.44, -r * 0.44, r * 2.88, r * 0.88);
        ctx.strokeRect(-r * 1.44, -r * 0.44, r * 2.88, r * 0.88);
        for (const [px, py] of [[-r * 1.4, -r * 0.46], [-r * 1.4, r * 0.46], [r * 1.4, -r * 0.46], [r * 1.4, r * 0.46]]) {
          ctx.fillStyle = '#67e8f9';
          ctx.beginPath();
          ctx.arc(px, py, Math.max(2, r * 0.08), 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.fillRect(-r * 1.25, -r * 0.56, r * 2.5, r * 1.12);
        ctx.strokeRect(-r * 1.25, -r * 0.56, r * 2.5, r * 1.12);
      }
    }
    ctx.restore();
  }

  getPaintedSpriteMeta(st) {
    const bp = st.blueprintType;
    if (bp === 'biodome_mega') return { key: 'biodome_mega', scale: 2.38, rot: 0 };
    if (bp === 'biodome_medium') {
      if (st.domeVariant === 'miko') return { key: 'biodome_miko', scale: 2.34, rot: 0 };
      if (st.domeVariant === 'hydro' || st.domeVariant === 'cryo_flora') return { key: 'biodome_hydro', scale: 2.34, rot: 0 };
      return { key: 'biodome_standard', scale: 2.34, rot: 0 };
    }
    const map = {
      beacon_raphael: { key: 'beacon_raphael', scale: 2.42, rot: 0 },
      metro_wagon_hub: { key: 'metro_wagon_hub', scale: 2.58, rot: st.angle || 0 },
      ruin_orbital_ring: { key: 'ruin_orbital_ring', scale: 2.44, rot: st.angle || 0 },
      ruin_hex_spire: { key: 'ruin_hex_spire', scale: 2.44, rot: st.angle || 0 },
      ruin_megamachine_ribs: { key: 'ruin_megamachine_ribs', scale: 2.52, rot: st.angle || 0 },
      ruin_cryo_vault: { key: 'ruin_cryo_vault', scale: 2.42, rot: st.angle || 0 },
      ruin_relay_pylon: { key: 'ruin_relay_pylon', scale: 2.42, rot: st.angle || 0 },
      ruin_memory_well: { key: 'ruin_memory_well', scale: 2.38, rot: st.angle || 0 },
      stela_plaza: { key: 'stela_plaza', scale: 2.36, rot: 0 },
      crystal_spring: { key: 'crystal_spring', scale: 2.38, rot: 0 },
      drone_depot: { key: 'drone_depot', scale: 2.48, rot: st.angle || 0 },
      aqueduct_bridge: { key: 'aqueduct_bridge', scale: 2.66, rot: st.angle || 0 },
      drainage_pier: { key: 'drainage_pier', scale: 2.5, rot: 0 },
      perimeter_breach: { key: 'perimeter_breach', scale: 2.44, rot: st.angle || -0.62 },
      ciel_gate_fortress: { key: 'ciel_gate_fortress', scale: 2.62, rot: 0 },
      sector_ridge_gate: { key: 'sector_ridge_gate', scale: 2.68, rot: st.angle || 0 },
    };
    return map[bp] || null;
  }

  drawPaintedStructure(ctx, st, r, isNight, isHi, timeSec, lod = 1) {
    const meta = this.getPaintedSpriteMeta(st);
    if (!meta) return false;
    const bp = st.blueprintType;
    const sz = r * meta.scale;

    // 0. Розгорнута терасна основа комплексу (LOD 2+) для масштабу Сумеру
    this.drawStructureCompoundBase(ctx, st, r, isNight, lod, timeSec);

    // 1. Обертовий подвійний світловий промінь Маяка ПІД вежею
    if (bp === 'beacon_raphael') {
      ctx.save();
      ctx.rotate(timeSec * 0.42);
      const beamR = r * 3.1;
      const beam = ctx.createRadialGradient(0, 0, r * 0.14, 0, 0, beamR);
      beam.addColorStop(0, isNight ? 'rgba(125, 240, 255, 0.48)' : 'rgba(103, 232, 249, 0.30)');
      beam.addColorStop(0.55, isNight ? 'rgba(56, 189, 248, 0.18)' : 'rgba(103, 232, 249, 0.10)');
      beam.addColorStop(1, 'rgba(103, 232, 249, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, beamR, -0.24, 0.24);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, beamR, Math.PI - 0.24, Math.PI + 0.24);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 2. Мʼяка контактна тінь на землі
    ctx.fillStyle = isNight ? 'rgba(2, 6, 12, 0.56)' : 'rgba(8, 16, 14, 0.38)';
    ctx.beginPath();
    ctx.ellipse(r * 0.08, r * 0.12, r * 1.04, r * 0.96, 0, 0, Math.PI * 2);
    ctx.fill();

    // 3. Золоте виділення при виборі або наведенні
    if (isHi) {
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 223, 170, 0.9)';
      ctx.lineWidth = 2.2;
      ctx.shadowColor = 'rgba(245, 223, 170, 0.55)';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Художньо намальована архітектурна мініатюра з атласу
    ctx.save();
    if (meta.rot) ctx.rotate(meta.rot);
    const drawn = drawAtlasSprite(ctx, this.artAssets, meta.key, isNight, -sz * 0.5, -sz * 0.5, sz, sz);
    ctx.restore();
    if (!drawn) return false;

    // 5. Легкі акценти підтипів середніх куполів
    if (bp === 'biodome_medium' && st.domeVariant === 'cryo_flora') {
      ctx.strokeStyle = isNight ? 'rgba(186, 230, 253, 0.6)' : 'rgba(224, 242, 254, 0.58)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.96, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (bp === 'biodome_medium' && st.domeVariant === 'seed_vault') {
      ctx.strokeStyle = isNight ? 'rgba(245, 223, 170, 0.52)' : 'rgba(212, 168, 83, 0.58)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.98, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 6. Живі анімації поверх ілюстрацій
    if (bp === 'beacon_raphael') {
      const pulse = 0.72 + 0.28 * Math.sin(timeSec * 3.0);
      const core = ctx.createRadialGradient(0, 0, 1, 0, 0, r * 0.52);
      core.addColorStop(0, `rgba(224, 252, 255, ${(0.92 * pulse).toFixed(2)})`);
      core.addColorStop(0.45, `rgba(103, 232, 249, ${(0.42 * pulse).toFixed(2)})`);
      core.addColorStop(1, 'rgba(103, 232, 249, 0)');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2);
      ctx.fill();
    } else if (bp === 'metro_wagon_hub') {
      const flick = 0.75 + 0.25 * Math.sin(timeSec * 7.2) * Math.cos(timeSec * 3.1);
      ctx.save();
      ctx.rotate(meta.rot);
      const fx = -r * 0.14;
      const fy = r * 0.52;
      const fg = ctx.createRadialGradient(fx, fy, 1, fx, fy, r * 0.42);
      fg.addColorStop(0, `rgba(255, 214, 120, ${(0.88 * flick).toFixed(2)})`);
      fg.addColorStop(0.45, `rgba(249, 115, 22, ${(0.42 * flick).toFixed(2)})`);
      fg.addColorStop(1, 'rgba(249, 115, 22, 0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(fx, fy, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (
      bp === 'ruin_orbital_ring' ||
      bp === 'ruin_hex_spire' ||
      bp === 'ruin_megamachine_ribs' ||
      bp === 'ruin_relay_pylon'
    ) {
      const pulse = 0.55 + 0.45 * Math.sin(timeSec * 2.2 + (st.x || 0));
      const ox = bp === 'ruin_megamachine_ribs' ? r * 0.44 : 0;
      ctx.save();
      ctx.rotate(meta.rot);
      const ag = ctx.createRadialGradient(ox, 0, 1, ox, 0, r * 0.55);
      ag.addColorStop(0, `rgba(253, 214, 118, ${(0.42 * pulse).toFixed(2)})`);
      ag.addColorStop(1, 'rgba(217, 119, 6, 0)');
      ctx.fillStyle = ag;
      ctx.beginPath();
      ctx.arc(ox, 0, r * 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (bp === 'perimeter_breach') {
      const pulse = 0.65 + 0.35 * Math.sin(timeSec * 3.2);
      const rg = ctx.createRadialGradient(0, 0, 1, 0, 0, r * 0.72);
      rg.addColorStop(0, `rgba(255, 92, 138, ${(0.58 * pulse).toFixed(2)})`);
      rg.addColorStop(0.5, `rgba(225, 29, 72, ${(0.22 * pulse).toFixed(2)})`);
      rg.addColorStop(1, 'rgba(225, 29, 72, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
      ctx.fill();
    } else if (bp === 'ciel_gate_fortress') {
      const pulse = 0.6 + 0.4 * Math.sin(timeSec * 2.0);
      ctx.strokeStyle = `rgba(125, 235, 255, ${(0.68 * pulse).toFixed(2)})`;
      ctx.lineWidth = Math.max(2, r * 0.08);
      ctx.beginPath();
      ctx.moveTo(-r * 0.52, r * 0.96);
      ctx.lineTo(r * 0.52, r * 0.96);
      ctx.stroke();
    } else if (bp === 'sector_ridge_gate') {
      const pulse = 0.62 + 0.38 * Math.sin(timeSec * 2.4 + (st.x || 0));
      ctx.save();
      ctx.rotate(meta.rot);
      ctx.strokeStyle = `rgba(125, 235, 255, ${(0.82 * pulse).toFixed(2)})`;
      ctx.lineWidth = Math.max(2, r * 0.09);
      ctx.shadowColor = 'rgba(56, 189, 248, 0.7)';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.58);
      ctx.lineTo(0, r * 0.58);
      ctx.stroke();
      ctx.restore();
    } else if (bp === 'stela_plaza' || bp === 'crystal_spring' || bp === 'ruin_memory_well') {
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 2.1 + (st.y || 0));
      const col = bp === 'crystal_spring' ? '52, 211, 153' : '103, 232, 249';
      const sg = ctx.createRadialGradient(0, 0, 1, 0, 0, r * 0.56);
      sg.addColorStop(0, `rgba(${col}, ${(0.42 * pulse).toFixed(2)})`);
      sg.addColorStop(1, `rgba(${col}, 0)`);
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
      ctx.fill();
    }
    return true;
  }

  drawBioDomeMega(ctx, r, intact, isNight, lod, isHi) {
    // 4 виносні шлюзові вежі (ПН/ПД/ЗХ/СХ)
    ctx.fillStyle = 'rgba(2, 6, 12, 0.48)';
    ctx.beginPath();
    ctx.arc(r * 0.1, r * 0.12, r * 1.08, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      ctx.fillStyle = isNight ? '#1c2b33' : '#4a585c';
      ctx.strokeStyle = isHi ? '#f5dfaa' : '#9eb8b2';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(-r * 0.16, r * 0.9, r * 0.32, r * 0.24, 3);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Зовнішнє камʼяне кільце-бастіон
    ctx.fillStyle = isNight ? '#16282b' : '#3d5150';
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.03, 0, Math.PI * 2);
    ctx.fill();

    // Внутрішня біосфера та скляний градієнт
    const g = ctx.createRadialGradient(-r * 0.28, -r * 0.28, r * 0.08, 0, 0, r);
    if (isNight) {
      g.addColorStop(0, 'rgba(72, 234, 186, 0.48)');
      g.addColorStop(0.65, 'rgba(18, 92, 88, 0.62)');
      g.addColorStop(1, 'rgba(8, 34, 40, 0.9)');
    } else {
      g.addColorStop(0, 'rgba(164, 240, 224, 0.64)');
      g.addColorStop(0.62, 'rgba(54, 144, 120, 0.68)');
      g.addColorStop(1, 'rgba(20, 64, 58, 0.88)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.96, 0, Math.PI * 2);
    ctx.fill();

    // Внутрішній водний канал і Дерево-Серце під склом
    ctx.strokeStyle = isNight ? 'rgba(56, 189, 248, 0.52)' : 'rgba(104, 212, 228, 0.58)';
    ctx.lineWidth = Math.max(2, r * 0.08);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = isNight ? '#1b6d54' : '#2d8c5f';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2);
    ctx.fill();

    // Геодезичні ребра (12 променів + 2 пояси)
    ctx.strokeStyle = isNight ? 'rgba(186, 246, 255, 0.58)' : 'rgba(238, 248, 244, 0.72)';
    ctx.lineWidth = 1.45;
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.2, Math.sin(a) * r * 0.2);
      ctx.lineTo(Math.cos(a) * r * 0.96, Math.sin(a) * r * 0.96);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.58, 0, Math.PI * 2);
    ctx.stroke();

    // Пробоїни скла з лісовими гілками
    if (intact < 0.88 && lod >= 1) {
      ctx.fillStyle = isNight ? 'rgba(14, 48, 38, 0.78)' : 'rgba(28, 76, 48, 0.78)';
      ctx.beginPath();
      ctx.moveTo(r * 0.42, -r * 0.14);
      ctx.arc(0, 0, r * 0.94, -0.45, 0.34);
      ctx.closePath();
      ctx.fill();
    }

    ctx.lineWidth = isHi ? 3 : 2.2;
    ctx.strokeStyle = isHi ? '#f5dfaa' : isNight ? '#5eead4' : '#d0eae2';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.98, 0, Math.PI * 2);
    ctx.stroke();
  }

  drawBioDomeMedium(ctx, r, variant, intact, isNight, lod, isHi) {
    // Тінь
    ctx.fillStyle = 'rgba(2, 6, 12, 0.44)';
    ctx.beginPath();
    ctx.arc(r * 0.1, r * 0.12, r * 1.02, 0, Math.PI * 2);
    ctx.fill();

    // Південний тамбур-шлюз
    ctx.fillStyle = isNight ? '#1c2a32' : '#4a575b';
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#b2ccc6';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(-r * 0.24, r * 0.78, r * 0.48, r * 0.34, 2.5);
    ctx.fill();
    ctx.stroke();

    // Варіантна внутрішня заливка купола
    const g = ctx.createRadialGradient(-r * 0.24, -r * 0.24, r * 0.08, 0, 0, r);
    if (variant === 'miko') {
      g.addColorStop(0, isNight ? 'rgba(130, 232, 248, 0.52)' : 'rgba(148, 224, 214, 0.6)');
      g.addColorStop(0.65, isNight ? 'rgba(42, 74, 118, 0.68)' : 'rgba(54, 102, 112, 0.72)');
      g.addColorStop(1, 'rgba(16, 36, 48, 0.88)');
    } else if (variant === 'hydro') {
      g.addColorStop(0, isNight ? 'rgba(56, 189, 248, 0.58)' : 'rgba(125, 220, 238, 0.68)');
      g.addColorStop(0.65, isNight ? 'rgba(18, 92, 128, 0.72)' : 'rgba(42, 128, 152, 0.74)');
      g.addColorStop(1, 'rgba(14, 46, 60, 0.9)');
    } else {
      g.addColorStop(0, isNight ? 'rgba(52, 211, 153, 0.42)' : 'rgba(144, 232, 214, 0.58)');
      g.addColorStop(0.65, isNight ? 'rgba(18, 92, 88, 0.6)' : 'rgba(58, 138, 118, 0.68)');
      g.addColorStop(1, 'rgba(20, 62, 56, 0.86)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.94, 0, Math.PI * 2);
    ctx.fill();

    // Унікальний інтерʼєр крізь скло
    if (variant === 'miko') {
      for (const [mx, my, mr] of [[-0.25, -0.18, 0.24], [0.24, 0.14, 0.2], [0.05, -0.32, 0.15]]) {
        ctx.fillStyle = isNight ? 'rgba(110, 242, 248, 0.78)' : '#7de0d8';
        ctx.beginPath();
        ctx.arc(mx * r, my * r, mr * r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (variant === 'hydro') {
      ctx.strokeStyle = isNight ? '#7dd3fc' : '#bae6fd';
      ctx.lineWidth = Math.max(1.5, r * 0.08);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.44, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Ребра купола
    ctx.strokeStyle = isNight ? 'rgba(165, 243, 252, 0.5)' : 'rgba(235, 244, 240, 0.66)';
    ctx.lineWidth = 1.05;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r * 0.94, Math.sin(a) * r * 0.94);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.54, 0, Math.PI * 2);
    ctx.stroke();

    if (intact < 0.7 && lod >= 2) {
      ctx.fillStyle = 'rgba(24, 58, 42, 0.72)';
      ctx.beginPath();
      ctx.moveTo(r * 0.2, -r * 0.1);
      ctx.arc(0, 0, r * 0.92, -1.0, -0.2);
      ctx.closePath();
      ctx.fill();
    }

    ctx.lineWidth = isHi ? 2.6 : 1.7;
    ctx.strokeStyle = isHi ? '#f5dfaa' : variant === 'hydro' ? '#7dd3fc' : isNight ? '#5eead4' : '#cde6de';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.94, 0, Math.PI * 2);
    ctx.stroke();
  }

  drawBeaconRaphael(ctx, r, isNight, isHi, timeSec) {
    // 1. Повільно обертові подвійні обʼємні промені Маяка!
    ctx.save();
    ctx.rotate(timeSec * 0.35);
    const bLen = r * 2.35;
    const beamGrad = ctx.createRadialGradient(0, 0, r * 0.18, 0, 0, bLen);
    beamGrad.addColorStop(0, isNight ? 'rgba(103, 232, 249, 0.44)' : 'rgba(125, 211, 252, 0.32)');
    beamGrad.addColorStop(0.55, isNight ? 'rgba(56, 189, 248, 0.14)' : 'rgba(125, 211, 252, 0.1)');
    beamGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = beamGrad;
    for (const baseAng of [0, Math.PI]) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, bLen, baseAng - 0.22, baseAng + 0.22);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 2. Тінь цитаделі та довга тінь шпиля на південний схід
    ctx.fillStyle = 'rgba(2, 6, 12, 0.48)';
    ctx.beginPath();
    ctx.moveTo(-r * 0.18, -r * 0.18);
    ctx.lineTo(r * 1.18, r * 1.05);
    ctx.lineTo(r * 0.92, r * 1.25);
    ctx.lineTo(-r * 0.22, r * 0.15);
    ctx.closePath();
    ctx.fill();

    // 3. Південні парадні сходи
    ctx.fillStyle = '#5c6a72';
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.fillRect(-r * 0.2, r * 0.72, r * 0.4, r * 0.46);
    ctx.strokeRect(-r * 0.2, r * 0.72, r * 0.4, r * 0.46);

    // 4. 4 стабілізаторні бічні крила (ПН/ПД/ЗХ/СХ)
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      ctx.fillStyle = isNight ? '#1b313e' : '#4a606c';
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.roundRect(-r * 0.15, r * 0.56, r * 0.3, r * 0.52, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isNight ? '#67e8f9' : '#bae6fd';
      ctx.fillRect(-r * 0.04, r * 0.62, r * 0.08, r * 0.38);
      ctx.restore();
    }

    // 5. 8-променева зоряна камʼяно-латунна цитадель
    ctx.fillStyle = isNight ? '#182b36' : '#d2d4ce';
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#d4a853';
    ctx.lineWidth = isHi ? 2.4 : 1.7;
    ctx.beginPath();
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI) / 8;
      const rad = k % 2 === 0 ? r * 0.92 : r * 0.6;
      if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 6. Концентричні яруси вежі Маяка
    ctx.fillStyle = isNight ? '#132a38' : '#334d5b';
    ctx.strokeStyle = '#67e8f9';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isNight ? '#1b4a62' : '#4a7082';
    ctx.strokeStyle = '#d4a853';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 7. Кристалічний ліхтар шпиля
    const pulse = 0.85 + 0.15 * Math.sin(timeSec * 3.0);
    ctx.fillStyle = `rgba(165, 243, 252, ${pulse.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.08, 0, Math.PI * 2);
    ctx.fill();
  }

  drawMetroWagonHub(ctx, r, angle, isNight, isHi, timeSec) {
    ctx.save();
    ctx.rotate(angle);
    // Тінь під естакадою
    ctx.fillStyle = 'rgba(2, 6, 12, 0.48)';
    ctx.fillRect(-r * 1.15 + 3, -r * 0.28 + 5, r * 2.15, r * 0.62);

    // Зруйнована бетонна естакада (обірвана на сході/півночі)
    ctx.fillStyle = isNight ? '#1c242a' : '#4a5256';
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#9aa6aa';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-r * 1.18, -r * 0.32);
    ctx.lineTo(r * 0.88, -r * 0.32);
    ctx.lineTo(r * 1.05, -r * 0.1);
    ctx.lineTo(r * 0.78, r * 0.14);
    ctx.lineTo(r * 0.96, r * 0.32);
    ctx.lineTo(-r * 1.18, r * 0.32);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Колії
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-r * 1.15, -r * 0.12);
    ctx.lineTo(r * 0.85, -r * 0.12);
    ctx.moveTo(-r * 1.15, r * 0.12);
    ctx.lineTo(r * 0.8, r * 0.12);
    ctx.stroke();

    // Корпус вагона метро (зчленований, сріблясто-смарагдова смуга)
    ctx.fillStyle = isNight ? '#243642' : '#cfd6d8';
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#34d399';
    ctx.lineWidth = isHi ? 2.2 : 1.6;
    ctx.beginPath();
    ctx.roundRect(-r * 0.74, -r * 0.24, r * 1.38, r * 0.48, r * 0.12);
    ctx.fill();
    ctx.stroke();

    // Смарагдова смуга та дахові кондиціонери
    ctx.fillStyle = '#10b981';
    ctx.fillRect(-r * 0.66, -r * 0.05, r * 1.22, r * 0.1);
    ctx.fillStyle = '#475569';
    ctx.fillRect(-r * 0.42, -r * 0.18, r * 0.28, r * 0.1);
    ctx.fillRect(r * 0.1, -r * 0.18, r * 0.28, r * 0.1);

    // Сяючі вікна кабіни
    ctx.fillStyle = isNight ? 'rgba(253, 230, 138, 0.9)' : '#fbbf24';
    ctx.fillRect(r * 0.5, -r * 0.16, r * 0.09, r * 0.32);

    // Намет та тепле багаття біля естакади
    const fire = 0.8 + 0.2 * Math.sin(timeSec * 5.2);
    const fg = ctx.createRadialGradient(-r * 0.1, r * 0.66, 1, -r * 0.1, r * 0.66, r * 0.42 * fire);
    fg.addColorStop(0, 'rgba(251, 191, 36, 0.9)');
    fg.addColorStop(1, 'rgba(251, 146, 60, 0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.arc(-r * 0.1, r * 0.66, r * 0.42 * fire, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawOrbitalRing(ctx, r, angle, isNight, lod, isHi, timeSec) {
    ctx.save();
    ctx.rotate(angle);
    const glow = 0.65 + 0.35 * Math.sin(timeSec * 2.0);
    // Тінь гігантської арки
    ctx.strokeStyle = 'rgba(2, 6, 12, 0.58)';
    ctx.lineWidth = Math.max(8, r * 0.28);
    ctx.beginPath();
    ctx.arc(4, 5, r * 0.78, 0.42, Math.PI * 1.7);
    ctx.stroke();

    // Розірвана C-подібна титанова дуга
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#858074';
    ctx.lineWidth = Math.max(7, r * 0.22);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0.42, Math.PI * 1.7);
    ctx.stroke();

    // Внутрішня темна палуба
    ctx.strokeStyle = isNight ? '#1b2228' : '#3a4044';
    ctx.lineWidth = Math.max(4.5, r * 0.14);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0.44, Math.PI * 1.68);
    ctx.stroke();

    // Пульсуючі бурштинові енергоканали
    ctx.strokeStyle = `rgba(212, 168, 83, ${isNight ? 0.92 * glow : 0.78})`;
    ctx.lineWidth = Math.max(1.6, r * 0.045);
    ctx.setLineDash([r * 0.16, r * 0.1]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0.46, Math.PI * 1.66);
    ctx.stroke();
    ctx.setLineDash([]);

    // Запечатане ядро супутника в центрі кратера
    this.drawHex(ctx, -r * 0.08, 0, r * 0.2, isHi ? '#f5dfaa' : '#d4a853', isNight ? '#14262e' : '#323c40');

    // Старі поперечні ребра + гігантське коріння
    if (lod >= 2) {
      for (let i = 0; i < 6; i++) {
        const a = 0.65 + i * 0.62;
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = '#484e52';
        ctx.fillRect(r * 0.62, -2.5, r * 0.3, 5);
        ctx.restore();
      }
      ctx.strokeStyle = '#2d5c42';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-r * 0.95, r * 0.28);
      ctx.quadraticCurveTo(-r * 0.68, r * 0.08, -r * 0.56, r * 0.35);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawHexSpires(ctx, r, angle, isNight, isHi, timeSec) {
    ctx.save();
    ctx.rotate(angle);
    const glow = 0.65 + 0.35 * Math.sin(timeSec * 2.2);
    const towers = [
      { x: 0, y: 0, s: 0.42 },
      { x: -r * 0.54, y: r * 0.26, s: 0.26 },
      { x: r * 0.5, y: r * 0.22, s: 0.25 },
      { x: r * 0.1, y: -r * 0.54, s: 0.24 },
    ];

    // Підвісні містки між вежами
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#9aa6aa';
    ctx.lineWidth = Math.max(3, r * 0.1);
    for (let i = 1; i < towers.length; i++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(towers[i].x, towers[i].y);
      ctx.stroke();
    }

    // Тіні й 4 шестигранні моноліти
    for (const tw of towers) {
      ctx.fillStyle = 'rgba(2, 6, 12, 0.45)';
      ctx.beginPath();
      ctx.arc(tw.x + 3, tw.y + 4, r * tw.s * 0.96, 0, Math.PI * 2);
      ctx.fill();
      this.drawHex(ctx, tw.x, tw.y, r * tw.s, isHi ? '#f5dfaa' : '#b2b8ba', isNight ? '#1c2a32' : '#404a50');
      this.drawHex(ctx, tw.x, tw.y, r * tw.s * 0.52, '#d4a853', isNight ? `rgba(212, 168, 83, ${0.42 * glow})` : '#2b363c');
    }
    ctx.restore();
  }

  drawMegamachineRibs(ctx, r, angle, isNight, isHi, timeSec) {
    ctx.save();
    ctx.rotate(angle);
    // Темна траншея
    ctx.fillStyle = isNight ? 'rgba(8, 16, 20, 0.8)' : 'rgba(26, 36, 32, 0.72)';
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.02, r * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();

    // Центральний хребет
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#6c7478';
    ctx.lineWidth = Math.max(3, r * 0.14);
    ctx.beginPath();
    ctx.moveTo(-r * 0.92, 0);
    ctx.lineTo(r * 0.92, 0);
    ctx.stroke();

    // 5 пар вигнутих титанових ребер
    for (let i = -2; i <= 2; i++) {
      const rx = i * r * 0.36;
      const rw = r * (0.48 - Math.abs(i) * 0.06);
      ctx.strokeStyle = 'rgba(2, 6, 10, 0.48)';
      ctx.lineWidth = Math.max(3, r * 0.12);
      ctx.beginPath();
      ctx.moveTo(rx + 2, -rw + 3);
      ctx.quadraticCurveTo(rx + r * 0.12 + 2, 3, rx + 2, rw + 3);
      ctx.stroke();

      ctx.strokeStyle = isHi ? '#f5dfaa' : '#9ca4a8';
      ctx.lineWidth = Math.max(2.6, r * 0.1);
      ctx.beginPath();
      ctx.moveTo(rx, -rw);
      ctx.quadraticCurveTo(rx + r * 0.12, 0, rx, rw);
      ctx.stroke();
    }

    // Люк-ядро на краю
    const pulse = 0.6 + 0.4 * Math.sin(timeSec * 2.5);
    ctx.fillStyle = `rgba(212, 168, 83, ${pulse.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(r * 0.68, 0, r * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawCryoVault(ctx, r, angle, isNight, isHi) {
    ctx.save();
    ctx.rotate(angle);
    // Скельний уступ на півночі
    ctx.fillStyle = isNight ? '#1b262c' : '#585c58';
    ctx.strokeStyle = '#333b3e';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-r * 0.95, -r * 0.1);
    ctx.lineTo(-r * 0.6, -r * 0.72);
    ctx.lineTo(r * 0.65, -r * 0.7);
    ctx.lineTo(r * 0.95, -r * 0.05);
    ctx.lineTo(r * 0.55, r * 0.25);
    ctx.lineTo(-r * 0.55, r * 0.25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Морозний майданчик попереду
    ctx.fillStyle = isNight ? 'rgba(56, 189, 248, 0.24)' : 'rgba(186, 230, 253, 0.42)';
    ctx.beginPath();
    ctx.ellipse(0, r * 0.46, r * 0.62, r * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();

    // Гексагональні гермодвері
    this.drawHex(ctx, 0, r * 0.18, r * 0.42, isHi ? '#f5dfaa' : '#7dd3fc', isNight ? '#102430' : '#2d404c');

    // Гігантське коріння, що розриває двері
    ctx.strokeStyle = '#3b2e26';
    ctx.lineWidth = Math.max(2.2, r * 0.09);
    ctx.beginPath();
    ctx.moveTo(-r * 0.62, -r * 0.5);
    ctx.quadraticCurveTo(-r * 0.24, r * 0.04, -r * 0.1, r * 0.48);
    ctx.moveTo(r * 0.56, -r * 0.45);
    ctx.quadraticCurveTo(r * 0.22, -r * 0.02, r * 0.28, r * 0.38);
    ctx.stroke();
    ctx.restore();
  }

  drawRelayPylon(ctx, r, angle, isNight, isHi, timeSec) {
    ctx.save();
    ctx.rotate(angle);
    // 3 опорні бункери трикутника
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#9ca3af';
    ctx.lineWidth = 1.4;
    ctx.fillStyle = '#2d373d';
    const anchors = [[0, -r * 0.72], [-r * 0.64, r * 0.42], [r * 0.64, r * 0.42]];
    for (const [ax, ay] of anchors) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(ax, ay);
      ctx.stroke();
      ctx.beginPath();
      ctx.rect(ax - r * 0.12, ay - r * 0.12, r * 0.24, r * 0.24);
      ctx.fill();
      ctx.stroke();
    }

    // Повалена параболічна тарілка антени поруч
    ctx.fillStyle = isNight ? '#243038' : '#b8bec2';
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#64748b';
    ctx.beginPath();
    ctx.ellipse(r * 0.42, -r * 0.32, r * 0.34, r * 0.22, 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Центральний пілон + блимаючий золотий маячок
    this.drawHex(ctx, 0, 0, r * 0.28, isHi ? '#f5dfaa' : '#d4a853', '#1e272e');
    const blink = Math.sin(timeSec * 3.8) > 0.25 ? 1 : 0.25;
    ctx.fillStyle = `rgba(251, 191, 36, ${blink})`;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawMemoryWell(ctx, r, isNight, isHi, timeSec) {
    const pulse = 0.7 + 0.3 * Math.sin(timeSec * 2.2);
    // Концентричні сходи шестигранної шахти вглиб землі
    this.drawHex(ctx, 0, 0, r * 0.92, isHi ? '#f5dfaa' : '#7dd3fc', isNight ? '#1c2b34' : '#58666a');
    this.drawHex(ctx, 0, 0, r * 0.68, `rgba(103, 232, 249, ${(0.7 * pulse).toFixed(2)})`, isNight ? '#102028' : '#323f44');
    this.drawHex(ctx, 0, 0, r * 0.44, '#d4a853', '#0a161e');
    this.drawHex(ctx, 0, 0, r * 0.22, 'rgba(103,232,249,0.55)', '#040a10');

    // Гвинтові сходинки по краю провалу
    ctx.strokeStyle = '#9aa6aa';
    ctx.lineWidth = 1.1;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.44, Math.sin(a) * r * 0.44);
      ctx.lineTo(Math.cos(a + 0.18) * r * 0.68, Math.sin(a + 0.18) * r * 0.68);
      ctx.stroke();
    }
  }

  drawStelaPlaza(ctx, r, isNight, isHi, timeSec) {
    // Круглий заглиблений амфітеатр
    ctx.fillStyle = isNight ? '#18242b' : '#6c7470';
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#d4a853';
    ctx.lineWidth = isHi ? 2.2 : 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = isNight ? 'rgba(125, 211, 252, 0.42)' : 'rgba(235, 230, 218, 0.48)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.64, 0, Math.PI * 2);
    ctx.stroke();

    // 4 стовпи перекладу
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72, r * 0.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Тінь обеліска + ромбоподібна Стела
    ctx.fillStyle = 'rgba(2, 6, 12, 0.5)';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.18);
    ctx.lineTo(r * 0.62, r * 0.55);
    ctx.lineTo(r * 0.44, r * 0.65);
    ctx.lineTo(-r * 0.12, r * 0.1);
    ctx.closePath();
    ctx.fill();

    const pulse = 0.78 + 0.22 * Math.sin(timeSec * 2.8);
    ctx.fillStyle = `rgba(103, 232, 249, ${pulse.toFixed(2)})`;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.34);
    ctx.lineTo(r * 0.22, 0);
    ctx.lineTo(0, r * 0.34);
    ctx.lineTo(-r * 0.22, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  drawCrystalSpring(ctx, r, isNight, isHi, timeSec) {
    // 3 каскадні травертинові басейни
    const pools = [
      { x: -r * 0.2, y: -r * 0.18, rad: r * 0.62 },
      { x: r * 0.32, y: r * 0.18, rad: r * 0.48 },
      { x: -r * 0.25, y: r * 0.42, rad: r * 0.34 },
    ];
    for (const p of pools) {
      ctx.fillStyle = isNight ? 'rgba(16, 118, 112, 0.85)' : '#2fa49e';
      ctx.strokeStyle = isHi ? '#f5dfaa' : '#99f6e4';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Друзи смарагдових Аура-кристалів
    const pulse = 0.8 + 0.2 * Math.sin(timeSec * 3.1);
    const shards = [[-r * 0.1, -r * 0.15, -0.4], [r * 0.12, -r * 0.04, 0.5], [r * 0.3, r * 0.2, 1.1], [-r * 0.34, r * 0.35, -1.0]];
    for (const [sx, sy, rot] of shards) {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(rot);
      ctx.fillStyle = `rgba(52, 211, 153, ${pulse.toFixed(2)})`;
      ctx.strokeStyle = '#d1fae5';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.34);
      ctx.lineTo(r * 0.12, 0);
      ctx.lineTo(0, r * 0.16);
      ctx.lineTo(-r * 0.12, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  drawDroneDepot(ctx, r, angle, isNight, isHi) {
    ctx.save();
    ctx.rotate(angle);
    // Бетонний перон майданчика
    ctx.fillStyle = isNight ? '#1e272e' : '#646c6e';
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.fillRect(-r * 0.9, -r * 0.58, r * 1.8, r * 1.26);
    ctx.strokeRect(-r * 0.9, -r * 0.58, r * 1.8, r * 1.26);

    // Ребристий арковий дах ангару «E-44»
    ctx.fillStyle = isNight ? '#26363e' : '#4a5a60';
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#d4a853';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(-r * 0.78, -r * 0.52, r * 1.56, r * 0.66, 3);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)';
    ctx.lineWidth = 1;
    for (let k = -2; k <= 2; k++) {
      const rx = k * r * 0.28;
      ctx.beginPath();
      ctx.moveTo(rx, -r * 0.52);
      ctx.lineTo(rx, r * 0.14);
      ctx.stroke();
    }

    // 3 дрімаючих автоматони-агрономи на пероні
    for (const dx of [-r * 0.44, 0, r * 0.44]) {
      ctx.fillStyle = '#d97706';
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(dx, r * 0.4, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  drawAqueductBridge(ctx, r, angle, isNight, isHi) {
    ctx.save();
    ctx.rotate(angle);
    // Тінь мосту над водою
    ctx.fillStyle = 'rgba(2, 6, 12, 0.48)';
    ctx.fillRect(-r * 1.25 + 2, -r * 0.32 + 5, r * 2.5, r * 0.64);

    // Водно-монорейкова палуба
    ctx.fillStyle = isNight ? '#243640' : '#8a9494';
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#cbd5e1';
    ctx.lineWidth = 1.6;
    ctx.fillRect(-r * 1.28, -r * 0.32, r * 2.56, r * 0.64);
    ctx.strokeRect(-r * 1.28, -r * 0.32, r * 2.56, r * 0.64);

    // Блакитний жолоб акведука всередині
    ctx.fillStyle = isNight ? '#0e7490' : '#38bdf8';
    ctx.fillRect(-r * 1.25, -r * 0.11, r * 2.5, r * 0.22);

    // Центральний восьмикутний бастіон-оглядовий
    this.drawHex(ctx, 0, 0, r * 0.46, isHi ? '#f5dfaa' : '#d4a853', isNight ? '#1b2c36' : '#58686c');
    ctx.restore();
  }

  drawDrainagePier(ctx, r, isNight, isHi) {
    // Головний пірс і два бічні хвилерізи в океан (на північ = -y)
    ctx.fillStyle = isNight ? '#203038' : '#707c80';
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.fillRect(-r * 0.36, -r * 0.98, r * 0.72, r * 1.66);
    ctx.strokeRect(-r * 0.36, -r * 0.98, r * 0.72, r * 1.66);

    ctx.fillRect(-r * 0.88, -r * 0.98, r * 1.76, r * 0.28);
    ctx.strokeRect(-r * 0.88, -r * 0.98, r * 1.76, r * 0.28);

    // Дві шахти водозабірних турбін
    for (const tx of [-r * 0.56, r * 0.56]) {
      ctx.fillStyle = '#0c4a6e';
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(tx, -r * 0.84, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // Поперечна кранова балка
    ctx.fillStyle = '#d4a853';
    ctx.fillRect(-r * 0.44, -r * 0.28, r * 0.88, r * 0.14);
  }

  drawPerimeterBreach(ctx, r, angle, isNight, isHi, timeSec) {
    ctx.save();
    ctx.rotate(angle);
    // Багряна тріщина розлому
    const pulse = 0.72 + 0.28 * Math.sin(timeSec * 3.4);
    const rg = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 0.95);
    rg.addColorStop(0, `rgba(244, 63, 94, ${(0.88 * pulse).toFixed(2)})`);
    rg.addColorStop(0.5, 'rgba(190, 62, 82, 0.34)');
    rg.addColorStop(1, 'rgba(190, 62, 82, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.95, 0, Math.PI * 2);
    ctx.fill();

    // Дві половини розірваної титанової стіни
    ctx.fillStyle = isNight ? '#242e34' : '#525b60';
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.fillRect(-r * 1.15, -r * 0.18, r * 0.84, r * 0.36);
    ctx.strokeRect(-r * 1.15, -r * 0.18, r * 0.84, r * 0.36);
    ctx.fillRect(r * 0.31, -r * 0.18, r * 0.84, r * 0.36);
    ctx.strokeRect(r * 0.31, -r * 0.18, r * 0.84, r * 0.36);

    // Розколота блискавка аномалії
    ctx.strokeStyle = '#fda4af';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-r * 0.22, -r * 0.56);
    ctx.lineTo(r * 0.08, -r * 0.14);
    ctx.lineTo(-r * 0.12, r * 0.16);
    ctx.lineTo(r * 0.18, r * 0.58);
    ctx.stroke();
    ctx.restore();
  }

  drawCielGateFortress(ctx, r, isNight, isHi, timeSec) {
    // Північна площа-контрольний пункт
    ctx.fillStyle = isNight ? '#1c2b34' : '#7a8486';
    ctx.strokeStyle = isHi ? '#f5dfaa' : '#d4a853';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(-r * 0.82, -r * 0.62, r * 1.64, r * 0.58, 3);
    ctx.fill();
    ctx.stroke();

    // Широка титанова естакада-міст над ровом «СІЕЛЬ»
    ctx.fillStyle = isNight ? '#243640' : '#9ca6aa';
    ctx.fillRect(-r * 0.44, -r * 0.1, r * 0.88, r * 1.1);
    ctx.strokeRect(-r * 0.44, -r * 0.1, r * 0.88, r * 1.1);

    // Вежі-пілони обабіч Брами
    for (const tx of [-r * 0.6, r * 0.6]) {
      this.drawHex(ctx, tx, r * 0.3, r * 0.28, isHi ? '#f5dfaa' : '#e2c275', isNight ? '#162834' : '#4a5a64');
    }

    // Енергетична золотисто-бірюзова арка шлюзу
    const pulse = 0.78 + 0.22 * Math.sin(timeSec * 2.6);
    ctx.strokeStyle = `rgba(103, 232, 249, ${pulse.toFixed(2)})`;
    ctx.lineWidth = Math.max(3, r * 0.14);
    ctx.beginPath();
    ctx.moveTo(-r * 0.52, r * 0.92);
    ctx.lineTo(r * 0.52, r * 0.92);
    ctx.stroke();
  }

  drawHex(ctx, x, y, rad, stroke, fill) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 6;
      const px = x + Math.cos(a) * rad;
      const py = y + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }

  drawCustomMarkers(ctx, viewW, viewH, camera, state, isNight) {
    const isGM = state.role === 'gm';
    for (const m of state.regionMarkers) {
      if (m.gmOnly && !isGM) continue;
      const sz = this.getSubzoneAt(m.x, m.y);
      if (!state.unlockedSubzones[sz.id] && !isGM) continue;

      const s = this.worldToScreen(m.x, m.y, viewW, viewH, camera);
      const cat = MARKER_CATEGORIES[m.category] || MARKER_CATEGORIES.note;
      const isSelected = state.selected?.type === 'region_marker' && state.selected?.id === m.id;
      ctx.save();
      ctx.beginPath();
      ctx.arc(s.x, s.y, isSelected ? 9 : 7, 0, Math.PI * 2);
      ctx.fillStyle = m.gmOnly ? '#3b1919' : '#09121a';
      ctx.fill();
      ctx.lineWidth = isSelected ? 2.2 : 1.5;
      ctx.strokeStyle = isSelected ? '#ebe6da' : cat.color;
      ctx.stroke();
      ctx.font = '700 9px sans-serif';
      ctx.fillStyle = cat.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cat.glyph, s.x, s.y + 0.5);
      if (isSelected || camera.zoom > 1.2) {
        ctx.font = '600 10px "Inter", sans-serif';
        ctx.strokeStyle = 'rgba(4, 9, 15, 0.88)';
        ctx.lineWidth = 3;
        ctx.strokeText(m.title, s.x, s.y - 14);
        ctx.fillStyle = isNight ? '#bae6fd' : '#ebe6da';
        ctx.fillText(m.title, s.x, s.y - 14);
      }
      ctx.restore();
    }
  }

  /**
   * Єдиний прохід підписів з екранною перевіркою колізій (AABB),
   * щоб жодні пігулки-назви й заголовки підзон не наїжджали один на одного.
   */
  drawRegionLabels(ctx, viewW, viewH, camera, state, isNight, lod, renderedStructures) {
    const isGM = state.role === 'gm';
    const filter = state.regionFilter || 'all';
    const occupied = [];

    const overlaps = (box) => {
      for (let i = 0; i < occupied.length; i++) {
        const o = occupied[i];
        if (box.x < o.x + o.w && box.x + box.w > o.x && box.y < o.y + o.h && box.y + box.h > o.y) {
          return true;
        }
      }
      return false;
    };

    // Спочатку резервуємо силуети всіх видимих споруд, щоб підписи їх не перекривали
    for (const item of renderedStructures) {
      if (!item.isFilterMatch && !item.isSelected && !item.isHovered) continue;
      const rr = item.r * 0.72;
      occupied.push({ x: item.sx - rr, y: item.sy - rr, w: rr * 2, h: rr * 2 });
    }

    // 1. Пігулки назв структур (пріоритет: вибрана → під курсором → LOD 1 → решта)
    const labelCandidates = renderedStructures
      .filter((it) => {
        if (!it.isFilterMatch && !it.isSelected && !it.isHovered) return false;
        if (it.isSelected || it.isHovered) return true;
        if (filter !== 'all' && it.isFilterMatch) return true;
        if (lod === 1) return it.st.lod === 1;
        return true;
      })
      .sort((a, b) => {
        const pa = (a.isSelected ? 100 : 0) + (a.isHovered ? 50 : 0) + (a.st.lod === 1 ? 10 : 0);
        const pb = (b.isSelected ? 100 : 0) + (b.isHovered ? 50 : 0) + (b.st.lod === 1 ? 10 : 0);
        return pb - pa;
      });

    ctx.save();
    for (const item of labelCandidates) {
      const { st, sx, sy, r, group, isSelected, isHovered } = item;
      const isMajor = st.kind === 'biodome_mega' || st.kind === 'ruin_major' || st.kind === 'beacon';
      ctx.font = isMajor ? '700 10.5px "Cinzel", Georgia, serif' : '600 9.5px "Inter", sans-serif';
      const label = st.title;
      const tw = ctx.measureText(label).width;
      const padX = 7;
      const pillW = tw + padX * 2 + 10;
      const pillH = isMajor ? 19 : 16;

      const offY = r * 0.96 + pillH * 0.5 + 4;
      const offX = r * 0.96 + pillW * 0.5 + 6;
      const slots = [
        [sx, sy + offY],
        [sx, sy - offY],
        [sx + offX, sy],
        [sx - offX, sy],
        [sx, sy + offY + 20],
        [sx, sy - offY - 20],
      ];

      let chosen = null;
      for (const [cx, cy] of slots) {
        const bx = cx - pillW / 2;
        const by = cy - pillH / 2;
        if (bx < 8 || bx + pillW > viewW - 8 || by < 48 || by + pillH > viewH - 54) continue;
        const box = { x: bx - 2, y: by - 2, w: pillW + 4, h: pillH + 4 };
        if (!overlaps(box)) {
          chosen = { cx, cy, bx, by, box };
          break;
        }
      }
      if (!chosen && (isSelected || isHovered)) {
        const cx = sx;
        const cy = sy + offY;
        const bx = cx - pillW / 2;
        const by = cy - pillH / 2;
        chosen = { cx, cy, bx, by, box: { x: bx, y: by, w: pillW, h: pillH } };
      }
      if (!chosen) continue;
      occupied.push(chosen.box);

      ctx.fillStyle = isSelected || isHovered
        ? 'rgba(28, 44, 54, 0.9)'
        : isNight
          ? 'rgba(6, 16, 26, 0.72)'
          : 'rgba(10, 22, 32, 0.68)';
      ctx.strokeStyle = isSelected || isHovered
        ? '#f5dfaa'
        : group === 'ruin'
          ? 'rgba(212, 168, 83, 0.5)'
          : group === 'biodome'
            ? 'rgba(52, 211, 153, 0.45)'
            : 'rgba(125, 211, 252, 0.45)';
      ctx.lineWidth = isSelected ? 1.5 : 1;
      ctx.beginPath();
      ctx.roundRect(chosen.bx, chosen.by, pillW, pillH, pillH / 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = group === 'biodome' ? '#34d399' : group === 'ruin' ? '#e5c074' : '#7dd3fc';
      ctx.beginPath();
      ctx.arc(chosen.bx + 7.5, chosen.cy, 2.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isSelected || isHovered ? '#f5dfaa' : group === 'ruin' ? '#f3dfa8' : '#f1ede3';
      ctx.fillText(label, chosen.bx + 14, chosen.cy + 0.5);
    }

    // 2. Атмосферні заголовки підзон (лише LOD 1–2 і лише там, де не перекривають споруд/пігулок)
    if (lod <= 2) {
      ctx.font = '600 10px "Cinzel", Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const sz of SECTOR1_SUBZONES) {
        const unlocked = !!state.unlockedSubzones[sz.id];
        const basePt = this.worldToScreen(sz.center.x, sz.center.y, viewW, viewH, camera);
        if (!unlocked && !isGM) {
          ctx.fillStyle = 'rgba(235, 230, 218, 0.36)';
          ctx.fillText('···', basePt.x, basePt.y);
          continue;
        }
        const txt = sz.name.toUpperCase();
        const tw = ctx.measureText(txt).width;
        const th = 14;
        let placed = null;
        for (const dy of [-26, 26, -48, 48, 0]) {
          const box = { x: basePt.x - tw / 2 - 2, y: basePt.y + dy - th / 2 - 2, w: tw + 4, h: th + 4 };
          if (!overlaps(box)) {
            placed = { x: basePt.x, y: basePt.y + dy, box };
            break;
          }
        }
        if (!placed) continue;
        occupied.push(placed.box);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(4, 9, 15, 0.65)';
        ctx.strokeText(txt, placed.x, placed.y);
        ctx.fillStyle = isNight ? 'rgba(186, 230, 253, 0.46)' : 'rgba(235, 230, 218, 0.56)';
        ctx.fillText(txt, placed.x, placed.y);
      }
    }
    ctx.restore();
  }

  drawRouteRuler(ctx, viewW, viewH, camera, pts) {
    if (!pts || pts.length === 0) return;
    ctx.save();
    ctx.strokeStyle = '#d4a853';
    ctx.lineWidth = 2.6;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    pts.forEach((p, idx) => {
      const s = this.worldToScreen(p.x, p.y, viewW, viewH, camera);
      if (idx === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    for (let i = 0; i < pts.length; i++) {
      const s = this.worldToScreen(pts[i].x, pts[i].y, viewW, viewH, camera);
      ctx.fillStyle = '#09121a';
      ctx.strokeStyle = '#d4a853';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  computeRouteStats(pts) {
    if (!pts || pts.length < 2) return { km: 0, hours: 0, hazard: '—' };
    let totalKm = 0;
    let totalHours = 0;
    const rank = { 'Низька': 1, 'Помірна': 2, 'Середня': 2, 'Висока': 3, 'Дуже висока': 4 };
    let maxHazard = 'Низька';
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const segKm = Math.hypot(b.x - a.x, b.y - a.y) * (SECTOR1_CONFIG.displayKmScale || 1);
      const midSz = this.getSubzoneAt((a.x + b.x) * 0.5, (a.y + b.y) * 0.5);
      const speed = SECTOR1_CONFIG.baseWalkSpeedKmH * (midSz?.speedMult || 0.8);
      totalKm += segKm;
      totalHours += segKm / speed;
      if ((rank[midSz?.hazard] || 1) > (rank[maxHazard] || 1)) {
        maxHazard = midSz.hazard;
      }
    }
    return { km: totalKm, hours: totalHours, hazard: maxHazard };
  }

  drawPartyToken(ctx, viewW, viewH, camera, partyPos, isNight, timeSec) {
    const s = this.worldToScreen(partyPos.x, partyPos.y, viewW, viewH, camera);
    const pulse = 1 + 0.14 * Math.sin(timeSec * 3.0);
    ctx.save();
    ctx.strokeStyle = isNight ? 'rgba(56, 189, 248, 0.58)' : 'rgba(52, 211, 153, 0.65)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 13 * pulse, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#09121a';
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ebe6da';
    ctx.font = '700 9.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✦', s.x, s.y + 0.5);
    ctx.restore();
  }

  drawPings(ctx, viewW, viewH, camera, pings, timeSec) {
    if (!pings || !pings.length) return;
    for (const p of pings) {
      if (p.tier !== 'region') continue;
      const age = timeSec - p.createdAt;
      if (age < 0 || age > 3.2) continue;
      const s = this.worldToScreen(p.x, p.y, viewW, viewH, camera);
      const t = (age % 1.05) / 1.05;
      const alpha = (1 - t) * (1 - age / 3.4);
      ctx.save();
      ctx.strokeStyle = `rgba(212, 168, 83, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 10 + t * 58, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  hitTest(wx, wy, viewW, viewH, camera, state) {
    const ppk = this.getPxPerKm(viewW, viewH, camera);
    const isGM = state.role === 'gm';
    const padKm = 12 / ppk;

    if (Math.hypot(wx - state.partyPos.x, wy - state.partyPos.y) <= Math.max(0.7, padKm)) {
      return { type: 'party', id: 'party', data: state.partyPos };
    }
    for (const m of state.regionMarkers) {
      if (m.gmOnly && !isGM) continue;
      const sz = this.getSubzoneAt(m.x, m.y);
      if (!state.unlockedSubzones[sz.id] && !isGM) continue;
      if (Math.hypot(wx - m.x, wy - m.y) <= padKm) {
        return { type: 'region_marker', id: m.id, data: m };
      }
    }
    for (const st of SECTOR1_STRUCTURES) {
      if (st.gmOnly && !isGM) continue;
      const unlocked = !!state.unlockedSubzones[st.subzoneId];
      if (!unlocked && !isGM && st.kind !== 'biodome_mega' && st.kind !== 'beacon' && st.blueprintType !== 'ciel_gate_fortress' && st.blueprintType !== 'sector_ridge_gate') continue;
      const visKm = this.getStructureVisualRadius(st, ppk) / ppk;
      if (Math.hypot(wx - st.x, wy - st.y) <= Math.max(visKm * 0.96, st.radiusKm)) {
        return { type: 'structure', id: st.id, data: st };
      }
    }
    return null;
  }
}
