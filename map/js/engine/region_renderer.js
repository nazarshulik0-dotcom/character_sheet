/**
 * ЕНТРОПІЯ — Рендерер Регіону «Сектор I: Карантинні Сади» (Рівень 2, масштаб Sumeru ~48×42 км)
 * 3 семантичні рівні деталізації (LOD):
 *  - LOD 1 (zoom < 0.9): терасована топографія, ліси, підзони, «Едем-Альфа», Маяк I, 2 глобальні руїни, загін.
 *  - LOD 2 (0.9..1.9): усі 8 біокуполів, 4 малі руїни, пам'ятки, монорейка, стежки, ареали неземної фауни.
 *  - LOD 3 (zoom >= 1.9): індивідуальні крони дивних дерев, гігантські гриби, геодезичні ребра куполів та деталі Horizon-руїн.
 */

import { SeededNoise2D, mulberry32, smoothstep, lerp, clamp, pointInPolygon, distToPolygonEdge } from './noise.js';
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

const BAKE_W = 1152;
const BAKE_H = 1008;

export class RegionRenderer {
  constructor(mistCanvas) {
    this.mistCanvas = mistCanvas;
    this.noise = new SeededNoise2D(5501);
    this.detailNoise = new SeededNoise2D(8821);

    this.dayCanvas = document.createElement('canvas');
    this.nightCanvas = document.createElement('canvas');
    this.dayCanvas.width = this.nightCanvas.width = BAKE_W;
    this.dayCanvas.height = this.nightCanvas.height = BAKE_H;

    this.mistMaskCanvas = document.createElement('canvas');
    this.mistMaskCanvas.width = 512;
    this.mistMaskCanvas.height = 448;
    this.mistCompositeCanvas = document.createElement('canvas');
    this.mistCompositeCanvas.width = 512;
    this.mistCompositeCanvas.height = 448;
    this.cachedUnlockSig = '';

    this.subzoneGrid = new Int8Array(512 * 448);
    this.forestProps = this.generateAlienForest();
    this.bakeSubzoneGrid();
    this.bakeBaseTerrain();
  }

  // Генерує ~1 900 неземних дерев, грибних стовпів та папоротей (рендеряться з culling на LOD 3)
  generateAlienForest() {
    const rand = mulberry32(314159);
    const props = [];
    const { halfW, halfH } = SECTOR1_CONFIG;

    for (let i = 0; i < 2100; i++) {
      const x = (rand() * 2 - 1) * (halfW - 1.2);
      const y = (rand() * 2 - 1) * (halfH - 1.2);

      // Пропускаємо центри великих споруд, щоб дерева не росли всередині скла чи кілець
      let blocked = false;
      for (const s of SECTOR1_STRUCTURES) {
        const clearance = s.kind === 'biodome_mega' ? s.radiusKm * 1.15 : s.radiusKm * 1.08;
        if (Math.hypot(x - s.x, y - s.y) < clearance) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      const density = this.noise.fbm(x * 0.14 + 3.2, y * 0.14 - 1.8, 3);
      if (density < 0.36) continue;

      const kindRoll = rand();
      const nearMutation = Math.hypot(x + 11.2, y - 16.0) < 5.5;
      const nearMushrooms = Math.hypot(x - 11.8, y + 1.4) < 5.2 || Math.hypot(x + 16.8, y - 9.6) < 4.5;
      let type = 'canopy';
      if (nearMutation) type = 'crimson';
      else if (nearMushrooms && kindRoll < 0.58) type = 'mushroom';
      else if (kindRoll > 0.84) type = 'crystal_fern';
      else if (kindRoll > 0.62) type = 'spiral_tree';

      props.push({
        x,
        y,
        r: 0.24 + rand() * 0.38,
        rot: rand() * Math.PI * 2,
        type,
        glow: type === 'mushroom' || type === 'crystal_fern' || rand() > 0.72,
      });
    }
    return props;
  }

  bakeSubzoneGrid() {
    const W = 512;
    const H = 448;
    const { halfW, halfH } = SECTOR1_CONFIG;
    for (let py = 0; py < H; py++) {
      const wy = (py / (H - 1)) * 2 * halfH - halfH;
      for (let px = 0; px < W; px++) {
        const wx = (px / (W - 1)) * 2 * halfW - halfW;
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
        this.subzoneGrid[py * W + px] = found;
      }
    }
  }

  bakeBaseTerrain() {
    const dCtx = this.dayCanvas.getContext('2d');
    const nCtx = this.nightCanvas.getContext('2d');
    const dImg = dCtx.createImageData(BAKE_W, BAKE_H);
    const nImg = nCtx.createImageData(BAKE_W, BAKE_H);
    const dd = dImg.data;
    const nd = nImg.data;
    const { halfW, halfH } = SECTOR1_CONFIG;

    const elevBuf = new Float32Array(BAKE_W * BAKE_H);
    for (let py = 0; py < BAKE_H; py++) {
      const wy = (py / (BAKE_H - 1)) * 2 * halfH - halfH;
      for (let px = 0; px < BAKE_W; px++) {
        const wx = (px / (BAKE_W - 1)) * 2 * halfW - halfW;
        const n1 = this.noise.fbm(wx * 0.08 + 2.1, wy * 0.08 + 4.3, 4);
        const n2 = this.detailNoise.ridgedFbm(wx * 0.16 - 1.4, wy * 0.16 + 0.9, 3);
        // Підйом рельєфу на північ до Маяка та легка западина навколо Едем-Альфа
        const northLift = smoothstep(16, -20, wy) * 0.28;
        const craterDip = Math.exp(-((wx + 14.8) ** 2 + (wy + 8.6) ** 2) / 36) * 0.26;
        const eastGorge = Math.exp(-((wx - 15.6) ** 2 + (wy + 10.8) ** 2) / 28) * 0.3;
        const edgeRim = smoothstep(0.76, 1.0, Math.hypot(wx / halfW, wy / halfH)) * 0.32;
        elevBuf[py * BAKE_W + px] = clamp(n1 * 0.62 + n2 * 0.22 + northLift - craterDip - eastGorge + edgeRim, 0, 1.2);
      }
    }

    // Genshin-style stepped terrace shading + lush botanical palette
    for (let py = 0; py < BAKE_H; py++) {
      const wy = (py / (BAKE_H - 1)) * 2 * halfH - halfH;
      for (let px = 0; px < BAKE_W; px++) {
        const wx = (px / (BAKE_W - 1)) * 2 * halfW - halfW;
        const i = py * BAKE_W + px;
        const e = elevBuf[i];
        const ex = elevBuf[py * BAKE_W + Math.min(BAKE_W - 1, px + 1)] - elevBuf[py * BAKE_W + Math.max(0, px - 1)];
        const ey = elevBuf[Math.min(BAKE_H - 1, py + 1) * BAKE_W + px] - elevBuf[Math.max(0, py - 1) * BAKE_W + px];

        // Квантовані тераси (стиль топографії Sumeru)
        const levels = 7;
        const stepped = Math.floor(e * levels) / levels;
        const frac = (e * levels) % 1;
        const cliffEdge = frac < 0.085 ? 0.78 : 1.0;
        const shade = clamp(0.95 + (-ex * 2.2 - ey * 2.2) * 16, 0.62, 1.26) * cliffEdge;

        // Базовий тон лісу та терас
        const forest = this.detailNoise.fbm(wx * 0.22 + 8.1, wy * 0.22 - 3.2, 3);
        const mutation = Math.exp(-((wx + 11.4) ** 2 + (wy - 16.0) ** 2) / 38);

        let r = lerp(34, 72, stepped) + forest * 14;
        let g = lerp(74, 126, stepped) + forest * 20;
        let b = lerp(60, 88, stepped) + forest * 8;

        // Тепле каміння на високих плато
        if (stepped > 0.66) {
          const rock = smoothstep(0.66, 0.92, stepped);
          r = lerp(r, 126, rock * 0.55);
          g = lerp(g, 128, rock * 0.45);
          b = lerp(b, 118, rock * 0.45);
        }
        // Тінь від багряної тріщини на межі з Іскажоними Джунглями
        if (mutation > 0.06) {
          r = lerp(r, 128, mutation * 0.58);
          g = lerp(g, 56, mutation * 0.52);
          b = lerp(b, 68, mutation * 0.48);
        }

        const idx4 = i * 4;
        dd[idx4] = clamp(r * shade, 0, 255);
        dd[idx4 + 1] = clamp(g * shade, 0, 255);
        dd[idx4 + 2] = clamp(b * shade, 0, 255);
        dd[idx4 + 3] = 255;

        // Нічний шар (біолюмінесцентний мох і вода)
        const bioPatch = smoothstep(0.55, 0.78, forest);
        nd[idx4] = clamp(r * 0.24 * shade + mutation * 28, 0, 255);
        nd[idx4 + 1] = clamp(g * 0.34 * shade + bioPatch * 28, 0, 255);
        nd[idx4 + 2] = clamp(b * 0.44 * shade + bioPatch * 34, 0, 255);
        nd[idx4 + 3] = 255;
      }
    }

    dCtx.putImageData(dImg, 0, 0);
    nCtx.putImageData(nImg, 0, 0);

    // Запікаємо річки, стежки, естакади монорейки та водойми у стилі Genshin
    this.bakeVectorGeography(dCtx, false);
    this.bakeVectorGeography(nCtx, true);
  }

  kmToBake(wx, wy) {
    const { halfW, halfH } = SECTOR1_CONFIG;
    return [((wx + halfW) / (halfW * 2)) * BAKE_W, ((wy + halfH) / (halfH * 2)) * BAKE_H];
  }

  bakeVectorGeography(ctx, isNight) {
    ctx.save();
    // Водні басейни біля Східних Шпилів і Кратера Геліос
    const pools = [
      { x: 15.6, y: -10.8, rx: 4.5, ry: 3.1 },
      { x: 7.2, y: 7.8, rx: 1.5, ry: 1.1 },
      { x: -14.8, y: -8.6, rx: 3.6, ry: 2.8 },
    ];
    for (const p of pools) {
      const [px, py] = this.kmToBake(p.x, p.y);
      const sx = (p.rx / SECTOR1_CONFIG.widthKm) * BAKE_W;
      const sy = (p.ry / SECTOR1_CONFIG.heightKm) * BAKE_H;
      const grad = ctx.createRadialGradient(px, py, sx * 0.2, px, py, sx);
      if (isNight) {
        grad.addColorStop(0, 'rgba(34, 211, 238, 0.55)');
        grad.addColorStop(1, 'rgba(8, 38, 52, 0.72)');
      } else {
        grad.addColorStop(0, '#3a8ea0');
        grad.addColorStop(1, '#1e5266');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(px, py, sx, sy, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Річки / гідроканали
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const river of SECTOR1_RIVERS) {
      this.strokeSmoothSpline(ctx, river, isNight ? 'rgba(18, 92, 114, 0.85)' : '#21586c', 16);
      this.strokeSmoothSpline(ctx, river, isNight ? 'rgba(56, 189, 248, 0.55)' : '#4ca4b8', 8);
    }

    // Стежки
    for (const trail of SECTOR1_TRAILS) {
      this.strokeSmoothSpline(ctx, trail, isNight ? 'rgba(212, 198, 168, 0.16)' : 'rgba(218, 206, 178, 0.38)', 4);
    }

    // Старі лінії монорейки (подвійна титанова балка з розривами)
    ctx.save();
    ctx.setLineDash([16, 6]);
    for (const rail of SECTOR1_MONORAIL) {
      this.strokeSmoothSpline(ctx, rail, isNight ? 'rgba(186, 230, 253, 0.28)' : 'rgba(210, 214, 212, 0.42)', 5.5);
    }
    ctx.setLineDash([]);
    ctx.restore();

    // Плавні межі підзон
    ctx.strokeStyle = isNight ? 'rgba(125, 211, 252, 0.16)' : 'rgba(235, 230, 218, 0.22)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 6]);
    for (const sz of SECTOR1_SUBZONES) {
      ctx.beginPath();
      sz.polygon.forEach(([px, py], idx) => {
        const [bx, by] = this.kmToBake(px, py);
        if (idx === 0) ctx.moveTo(bx, by);
        else ctx.lineTo(bx, by);
      });
      ctx.closePath();
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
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

    const W = 512;
    const H = 448;
    const raw = document.createElement('canvas');
    raw.width = W;
    raw.height = H;
    const rCtx = raw.getContext('2d');
    const img = rCtx.createImageData(W, H);
    const d = img.data;
    for (let i = 0; i < W * H; i++) {
      const szIdx = this.subzoneGrid[i];
      const sz = SECTOR1_SUBZONES[szIdx];
      const locked = sz && !unlockedSubzones[sz.id];
      const o = i * 4;
      if (locked) {
        d[o] = 255;
        d[o + 1] = 255;
        d[o + 2] = 255;
        d[o + 3] = 244;
      }
    }
    rCtx.putImageData(img, 0, 0);

    const mCtx = this.mistMaskCanvas.getContext('2d');
    mCtx.clearRect(0, 0, W, H);
    mCtx.filter = 'blur(14px)';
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
    const px = clamp(Math.round(((wx + halfW) / (halfW * 2)) * 511), 0, 511);
    const py = clamp(Math.round(((wy + halfH) / (halfH * 2)) * 447), 0, 447);
    return SECTOR1_SUBZONES[this.subzoneGrid[py * 512 + px]] || SECTOR1_SUBZONES[0];
  }

  render(ctx, viewW, viewH, camera, state, timeSec) {
    const isNight = state.lighting === 'bionight';
    const isGM = state.role === 'gm';
    const ppk = this.getPxPerKm(viewW, viewH, camera);
    const { halfW, halfH, widthKm, heightKm } = SECTOR1_CONFIG;
    const lod = camera.zoom < 0.9 ? 1 : camera.zoom < 1.9 ? 2 : 3;

    // 1. Фон
    ctx.fillStyle = isNight ? '#040a0e' : '#0b191d';
    ctx.fillRect(0, 0, viewW, viewH);

    const topLeft = this.worldToScreen(-halfW, -halfH, viewW, viewH, camera);
    const mapW = widthKm * ppk;
    const mapH = heightKm * ppk;

    // 2. Базова запечена топографія
    ctx.drawImage(isNight ? this.nightCanvas : this.dayCanvas, topLeft.x, topLeft.y, mapW, mapH);

    // 3. Деталізовані ліси (LOD 2/3 з viewport culling)
    if (lod >= 2) {
      this.drawAlienForest(ctx, viewW, viewH, camera, ppk, isNight, lod, timeSec);
    }

    // 4. Ареали неземної фауни (LOD 2+)
    if (lod >= 2) {
      this.drawFaunaZones(ctx, viewW, viewH, camera, ppk, state, isNight);
    }

    // 5. Усі споруди, біокуполи та древні руїни в стилі Horizon
    this.drawStructures(ctx, viewW, viewH, camera, ppk, state, isNight, lod, timeSec);

    // 6. Користувацькі маркери ГМ / гравців
    this.drawCustomMarkers(ctx, viewW, viewH, camera, state, isNight);

    // 7. Жива димка підзон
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

    // 8. Назви підзон
    this.drawSubzoneLabels(ctx, viewW, viewH, camera, state, isNight, lod);

    // 9. Лінійка маршруту експедиції
    this.drawRouteRuler(ctx, viewW, viewH, camera, state.routePoints);

    // 10. Фішка загону дослідників
    this.drawPartyToken(ctx, viewW, viewH, camera, state.partyPos, isNight, timeSec);

    // 11. Живі Ping-кільця
    this.drawPings(ctx, viewW, viewH, camera, state.pings, timeSec);
  }

  drawAlienForest(ctx, viewW, viewH, camera, ppk, isNight, lod, timeSec) {
    const viewMinX = camera.x - viewW * 0.5 / ppk - 1.2;
    const viewMaxX = camera.x + viewW * 0.5 / ppk + 1.2;
    const viewMinY = camera.y - viewH * 0.5 / ppk - 1.2;
    const viewMaxY = camera.y + viewH * 0.5 / ppk + 1.2;

    ctx.save();
    for (let i = 0; i < this.forestProps.length; i++) {
      const t = this.forestProps[i];
      if (t.x < viewMinX || t.x > viewMaxX || t.y < viewMinY || t.y > viewMaxY) continue;
      if (lod === 2 && i % 3 !== 0) continue; // Легша щільність на середньому зумі

      const s = this.worldToScreen(t.x, t.y, viewW, viewH, camera);
      const rad = Math.max(2.2, t.r * ppk);

      // М'яка тінь
      if (lod === 3) {
        ctx.fillStyle = 'rgba(2, 6, 10, 0.34)';
        ctx.beginPath();
        ctx.arc(s.x + rad * 0.25, s.y + rad * 0.3, rad * 0.95, 0, Math.PI * 2);
        ctx.fill();
      }

      if (t.type === 'mushroom') {
        ctx.fillStyle = isNight ? 'rgba(46, 230, 182, 0.72)' : '#4ca89c';
        ctx.beginPath();
        ctx.arc(s.x, s.y, rad * 0.95, 0, Math.PI * 2);
        ctx.fill();
        if (lod === 3) {
          ctx.fillStyle = isNight ? 'rgba(186, 250, 255, 0.85)' : '#9ce8dd';
          ctx.beginPath();
          ctx.arc(s.x, s.y, rad * 0.34, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (t.type === 'crimson') {
        ctx.fillStyle = isNight ? 'rgba(217, 108, 90, 0.55)' : '#8d484d';
        ctx.beginPath();
        ctx.arc(s.x, s.y, rad * 0.9, 0, Math.PI * 2);
        ctx.fill();
      } else if (t.type === 'crystal_fern') {
        ctx.fillStyle = isNight ? 'rgba(56, 189, 248, 0.62)' : '#52b4a6';
        ctx.beginPath();
        for (let k = 0; k < 5; k++) {
          const a = t.rot + (k * Math.PI * 2) / 5;
          const x = s.x + Math.cos(a) * rad * 1.1;
          const y = s.y + Math.sin(a) * rad * 1.1;
          if (k === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = isNight
          ? t.glow && Math.sin(timeSec + i) > 0.35
            ? '#1d6f5c'
            : '#143c35'
          : t.type === 'spiral_tree'
            ? '#2f7254'
            : '#245843';
        ctx.beginPath();
        ctx.arc(s.x, s.y, rad, 0, Math.PI * 2);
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
      ctx.strokeStyle = isNight ? 'rgba(134, 239, 172, 0.25)' : 'rgba(134, 239, 172, 0.32)';
      ctx.fillStyle = isNight ? 'rgba(52, 211, 153, 0.05)' : 'rgba(52, 211, 153, 0.06)';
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
    for (const st of SECTOR1_STRUCTURES) {
      if (st.gmOnly && !isGM) continue;
      if (st.lod > lod && st.kind !== 'biodome_mega' && st.kind !== 'ruin_major' && st.kind !== 'beacon' && st.kind !== 'metro') {
        continue;
      }
      const unlocked = !!state.unlockedSubzones[st.subzoneId];
      if (!unlocked && !isGM && st.kind !== 'biodome_mega' && st.kind !== 'beacon') continue;

      const s = this.worldToScreen(st.x, st.y, viewW, viewH, camera);
      const r = Math.max(8, st.radiusKm * ppk);
      const isSelected = state.selected?.type === 'structure' && state.selected?.id === st.id;

      ctx.save();
      ctx.translate(s.x, s.y);

      if (st.kind === 'biodome_mega' || st.kind === 'biodome_medium') {
        this.drawBioDome(ctx, r, st.intact ?? 0.75, st.kind === 'biodome_mega', isNight, lod, isSelected);
      } else if (st.kind === 'ruin_major') {
        this.drawHorizonRuin(ctx, r, st.angle || 0, st.blueprintType, isNight, lod, isSelected, timeSec);
      } else if (st.kind === 'ruin_minor') {
        this.drawMinorRuin(ctx, r, st.angle || 0, isNight, isSelected);
      } else {
        this.drawLandmarkGlyph(ctx, st, isSelected, isNight, timeSec);
      }

      // Підпис
      if (isSelected || st.lod === 1 || lod >= 2) {
        const dy = st.kind === 'biodome_mega' ? r + 15 : st.kind === 'ruin_major' ? r * 0.92 + 14 : Math.max(18, r + 12);
        ctx.font = st.kind === 'biodome_mega' || st.kind === 'ruin_major' ? '700 11.5px "Cinzel", Georgia, serif' : '600 10.5px "Inter", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(4, 9, 15, 0.9)';
        ctx.strokeText(st.title, 0, dy);
        ctx.fillStyle = isSelected ? '#f5dfaa' : st.kind === 'ruin_major' ? '#e5c074' : '#ebe6da';
        ctx.fillText(st.title, 0, dy);
      }

      ctx.restore();
    }
  }

  drawBioDome(ctx, r, intact, isMega, isNight, lod, isSelected) {
    // Зовнішня тінь і фундамент
    ctx.fillStyle = 'rgba(2, 6, 12, 0.44)';
    ctx.beginPath();
    ctx.arc(r * 0.08, r * 0.1, r * 1.03, 0, Math.PI * 2);
    ctx.fill();

    // Підлога з густою зеленню всередині купола
    const g = ctx.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.08, 0, 0, r);
    if (isNight) {
      g.addColorStop(0, 'rgba(52, 211, 153, 0.42)');
      g.addColorStop(0.65, 'rgba(18, 92, 88, 0.56)');
      g.addColorStop(1, 'rgba(8, 36, 42, 0.85)');
    } else {
      g.addColorStop(0, 'rgba(140, 232, 214, 0.58)');
      g.addColorStop(0.65, 'rgba(58, 138, 118, 0.62)');
      g.addColorStop(1, 'rgba(22, 68, 62, 0.84)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Геодезичні ребра купола
    const spokes = isMega ? 12 : 8;
    ctx.strokeStyle = isNight ? 'rgba(165, 243, 252, 0.55)' : 'rgba(235, 242, 238, 0.68)';
    ctx.lineWidth = isMega ? 1.6 : 1.1;
    for (let i = 0; i < spokes; i++) {
      const a = (i * Math.PI * 2) / spokes;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * (isMega ? 0.22 : 0.15), Math.sin(a) * r * (isMega ? 0.22 : 0.15));
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2);
    ctx.stroke();
    if (isMega) {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Пошкоджені сектори для атмосферності
    if (intact < 0.88 && lod >= 2) {
      ctx.fillStyle = isNight ? 'rgba(16, 48, 38, 0.72)' : 'rgba(28, 72, 48, 0.7)';
      ctx.beginPath();
      ctx.moveTo(r * 0.35, -r * 0.15);
      ctx.arc(0, 0, r * 0.96, -0.5, 0.35);
      ctx.closePath();
      ctx.fill();
    }

    // Зовнішнє кільце
    ctx.lineWidth = isSelected ? 3 : isMega ? 2.4 : 1.6;
    ctx.strokeStyle = isSelected ? '#f5dfaa' : isNight ? '#5eead4' : '#c8e3dc';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  drawHorizonRuin(ctx, r, angle, bpType, isNight, lod, isSelected, timeSec) {
    ctx.save();
    ctx.rotate(angle);
    const glow = 0.65 + 0.35 * Math.sin(timeSec * 2.0);

    if (bpType === 'ruin_orbital_ring') {
      // Напівзасипане гігантське орбітальне кільце Предтеч
      ctx.strokeStyle = 'rgba(2, 6, 12, 0.55)';
      ctx.lineWidth = Math.max(6, r * 0.26);
      ctx.beginPath();
      ctx.arc(3, 4, r * 0.82, 0.4, Math.PI * 1.72);
      ctx.stroke();

      ctx.strokeStyle = isSelected ? '#f5dfaa' : '#8d877a';
      ctx.lineWidth = Math.max(5, r * 0.2);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.82, 0.4, Math.PI * 1.72);
      ctx.stroke();

      ctx.strokeStyle = `rgba(212, 168, 83, ${isNight ? 0.88 * glow : 0.72})`;
      ctx.lineWidth = Math.max(1.5, r * 0.05);
      ctx.setLineDash([r * 0.18, r * 0.12]);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.82, 0.45, Math.PI * 1.68);
      ctx.stroke();
      ctx.setLineDash([]);

      // Внутрішні титанові ребра
      if (lod >= 2) {
        for (let i = 0; i < 6; i++) {
          const a = 0.6 + i * 0.68;
          ctx.fillStyle = '#3c4246';
          ctx.fillRect(Math.cos(a) * r * 0.68 - 3, Math.sin(a) * r * 0.68 - 3, 6, r * 0.28);
        }
      }
    } else {
      // Затоплені шестигранні шпилі Гео-Котельні
      const offsets = [
        { x: 0, y: 0, s: 0.46 },
        { x: -r * 0.44, y: r * 0.26, s: 0.3 },
        { x: r * 0.42, y: r * 0.2, s: 0.28 },
        { x: r * 0.12, y: -r * 0.45, s: 0.26 },
      ];
      for (const o of offsets) {
        this.drawHex(ctx, o.x, o.y, r * o.s, isSelected ? '#f5dfaa' : '#969a9c', isNight ? `rgba(212, 168, 83, ${0.28 * glow})` : 'rgba(54, 62, 68, 0.88)');
      }
    }
    ctx.restore();
  }

  drawMinorRuin(ctx, r, angle, isNight, isSelected) {
    ctx.save();
    ctx.rotate(angle);
    this.drawHex(ctx, 0, 0, Math.max(9, r * 0.72), isSelected ? '#f5dfaa' : '#d4a853', isNight ? 'rgba(28, 32, 38, 0.9)' : 'rgba(52, 56, 58, 0.85)');
    ctx.fillStyle = isNight ? 'rgba(212, 168, 83, 0.8)' : '#d4a853';
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(2.5, r * 0.18), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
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
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }

  drawLandmarkGlyph(ctx, st, isSelected, isNight, timeSec) {
    const cat = MARKER_CATEGORIES[st.category] || MARKER_CATEGORIES.note;
    const isBeacon = st.category === 'beacon';
    const pulse = isBeacon ? 0.86 + 0.14 * Math.sin(timeSec * 2.4) : 1;

    ctx.beginPath();
    ctx.arc(0, 0, (isSelected ? 17 : isBeacon ? 14 : 11) * pulse, 0, Math.PI * 2);
    ctx.fillStyle = isSelected ? 'rgba(212, 168, 83, 0.25)' : isNight ? 'rgba(56, 189, 248, 0.18)' : 'rgba(10, 20, 28, 0.52)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, 0, isBeacon ? 10 : 8, 0, Math.PI * 2);
    ctx.fillStyle = '#09121a';
    ctx.fill();
    ctx.lineWidth = isSelected ? 2.4 : 1.6;
    ctx.strokeStyle = isSelected ? '#ebe6da' : cat.color;
    ctx.stroke();

    ctx.font = '700 10px sans-serif';
    ctx.fillStyle = cat.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(cat.glyph, 0, 0.5);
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

  drawSubzoneLabels(ctx, viewW, viewH, camera, state, isNight, lod) {
    if (lod >= 3) return; // На близькому зумі не захаращуємо крони лісів
    const isGM = state.role === 'gm';
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const sz of SECTOR1_SUBZONES) {
      const unlocked = !!state.unlockedSubzones[sz.id];
      const s = this.worldToScreen(sz.center.x, sz.center.y - (sz.id === 'sz_central_domes' ? 4.4 : 0), viewW, viewH, camera);
      if (!unlocked && !isGM) {
        ctx.font = '600 11px "Cinzel", Georgia, serif';
        ctx.fillStyle = 'rgba(235, 230, 218, 0.36)';
        ctx.fillText('···', s.x, s.y);
        continue;
      }
      ctx.font = '600 11px "Cinzel", Georgia, serif';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(4, 9, 15, 0.72)';
      ctx.strokeText(sz.name.toUpperCase(), s.x, s.y);
      ctx.fillStyle = unlocked
        ? isNight
          ? 'rgba(186, 230, 253, 0.52)'
          : 'rgba(235, 230, 218, 0.6)'
        : 'rgba(235, 230, 218, 0.38)';
      ctx.fillText(sz.name.toUpperCase(), s.x, s.y);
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
      const segKm = Math.hypot(b.x - a.x, b.y - a.y);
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
    ctx.strokeStyle = isNight ? 'rgba(56, 189, 248, 0.55)' : 'rgba(52, 211, 153, 0.6)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 13 * pulse, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#09121a';
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ebe6da';
    ctx.font = '700 10px sans-serif';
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

    // 1. Фішка загону
    if (Math.hypot(wx - state.partyPos.x, wy - state.partyPos.y) <= Math.max(0.65, padKm)) {
      return { type: 'party', id: 'party', data: state.partyPos };
    }
    // 2. Користувацькі маркери
    for (const m of state.regionMarkers) {
      if (m.gmOnly && !isGM) continue;
      const sz = this.getSubzoneAt(m.x, m.y);
      if (!state.unlockedSubzones[sz.id] && !isGM) continue;
      if (Math.hypot(wx - m.x, wy - m.y) <= padKm) {
        return { type: 'region_marker', id: m.id, data: m };
      }
    }
    // 3. Структури / біокуполи / руїни
    for (const st of SECTOR1_STRUCTURES) {
      if (st.gmOnly && !isGM) continue;
      const unlocked = !!state.unlockedSubzones[st.subzoneId];
      if (!unlocked && !isGM && st.kind !== 'biodome_mega' && st.kind !== 'beacon') continue;
      const hitR = Math.max(st.radiusKm, padKm * 1.15);
      if (Math.hypot(wx - st.x, wy - st.y) <= hitR) {
        return { type: 'structure', id: st.id, data: st };
      }
    }
    return null;
  }
}
