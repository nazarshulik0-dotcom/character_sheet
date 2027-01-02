/**
 * ЕНТРОПІЯ — Завантажувач художніх ілюстрацій та текстур (art_assets.js, v2.3)
 * Працює і з зовнішніми ./assets/*.webp у репозиторії, і з base64-даними
 * window.__ENTROPIA_INLINE_ASSETS в автономному HTML-превʼю.
 */

export const ART_ATLAS_CELL = 256;

export const ART_ATLAS_SLOTS = {
  biodome_mega: [0, 0],
  beacon_raphael: [1, 0],
  ruin_orbital_ring: [2, 0],
  ruin_hex_spire: [3, 0],
  biodome_standard: [4, 0],
  biodome_miko: [0, 1],
  biodome_hydro: [1, 1],
  ciel_gate_fortress: [2, 1],
  metro_wagon_hub: [3, 1],
  drone_depot: [4, 1],
  aqueduct_bridge: [0, 2],
  drainage_pier: [1, 2],
  ruin_megamachine_ribs: [2, 2],
  ruin_cryo_vault: [3, 2],
  ruin_relay_pylon: [4, 2],
  ruin_memory_well: [0, 3],
  stela_plaza: [1, 3],
  crystal_spring: [2, 3],
  perimeter_breach: [3, 3],
  vtt_tree: [4, 3],
  vtt_mushroom: [0, 4],
  vtt_tree_prism: [1, 4],
  vtt_tree_umbrella: [2, 4],
  vtt_tree_crimson: [3, 4],
  sector_ridge_gate: [4, 4],
};

function artLoadImg(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function artSliceSurface(sheetImg, col, row, size = 512) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.drawImage(sheetImg, col * size, row * size, size, size, 0, 0, size, size);
  return c;
}

function artBuildNightSurface(dayCanvas, kind) {
  const w = dayCanvas.width;
  const h = dayCanvas.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.drawImage(dayCanvas, 0, 0);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const isBioForest = kind === 'forest' && g > 125 && b > 105 && g + b > r * 2.15;
    const isBioTech =
      kind === 'tech' &&
      ((b > 145 && g > 125 && b > r + 15) || (r > 155 && g > 120 && b < 105));
    const isBioWater = kind === 'water' && b > 140 && g > 125 && b + g > r * 2.3;
    if (isBioForest) {
      d[i] = Math.min(255, Math.round(r * 0.92));
      d[i + 1] = Math.min(255, Math.round(g * 1.18 + 8));
      d[i + 2] = Math.min(255, Math.round(b * 1.24 + 12));
    } else if (isBioTech) {
      d[i] = Math.min(255, Math.round(r * 1.04));
      d[i + 1] = Math.min(255, Math.round(g * 1.08));
      d[i + 2] = Math.min(255, Math.round(b * 1.12));
    } else if (isBioWater) {
      d[i] = Math.min(255, Math.round(r * 0.65));
      d[i + 1] = Math.min(255, Math.round(g * 1.05 + 6));
      d[i + 2] = Math.min(255, Math.round(b * 1.16 + 14));
    } else {
      d[i] = Math.round(r * 0.32 + 4);
      d[i + 1] = Math.round(g * 0.44 + 9);
      d[i + 2] = Math.round(b * 0.6 + 16);
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function artBuildNightAtlas(dayAtlasImg) {
  const w = dayAtlasImg.naturalWidth || dayAtlasImg.width;
  const h = dayAtlasImg.naturalHeight || dayAtlasImg.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.drawImage(dayAtlasImg, 0, 0);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a === 0) continue;
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const lum = r * 0.299 + g * 0.587 + b * 0.114;
    // Зберігаємо та підсилюємо біолюмінесцентні прожилки дерев, грибів, рун, ліхтарів і розлому
    const isCyanTeal = g > 138 && b > 115 && g + b > r * 2.2;
    const isVioletMag = r > 145 && b > 125 && r + b > g * 2.2;
    const isAmber = r > 185 && g > 120 && b < 110;
    const isCore = lum > 212;
    if (isCyanTeal || isVioletMag || isAmber || isCore) {
      d[i] = Math.min(255, Math.round(r * (isVioletMag ? 1.18 : 1.14)));
      d[i + 1] = Math.min(255, Math.round(g * (isCyanTeal ? 1.2 : 1.14)));
      d[i + 2] = Math.min(255, Math.round(b * (isCyanTeal || isVioletMag ? 1.22 : 1.14)));
    } else {
      d[i] = Math.round(r * 0.36 + 4);
      d[i + 1] = Math.round(g * 0.46 + 9);
      d[i + 2] = Math.round(b * 0.64 + 16);
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

export function drawAtlasSprite(ctx, art, spriteKey, isNight, dx, dy, dw, dh) {
  const slot = ART_ATLAS_SLOTS[spriteKey];
  const src = isNight ? art?.structuresAtlasNight || art?.structuresAtlas : art?.structuresAtlas;
  if (!slot || !src) return false;
  ctx.drawImage(
    src,
    slot[0] * ART_ATLAS_CELL,
    slot[1] * ART_ATLAS_CELL,
    ART_ATLAS_CELL,
    ART_ATLAS_CELL,
    dx,
    dy,
    dw,
    dh
  );
  return true;
}

export function loadMapArtAssets(onReady) {
  const inline = (typeof window !== 'undefined' && window.__ENTROPIA_INLINE_ASSETS) || null;
  const pick = (key, path) => (inline && inline[key]) ? inline[key] : path;

  const jobs = {
    continentDay: artLoadImg(pick('continent_day', './assets/continent_day.webp')),
    sector1Day: artLoadImg(pick('sector1_day', './assets/sector1_day.webp')),
    structuresAtlas: artLoadImg(pick('structures_atlas', './assets/structures_atlas.webp')),
    ttSurfacesSheet: artLoadImg(pick('tt_surfaces', './assets/tt_surfaces.webp')),
  };

  Promise.allSettled(Object.entries(jobs).map(([k, p]) => p.then((img) => [k, img]))).then((results) => {
    const loaded = {};
    for (const r of results) {
      if (r.status === 'fulfilled') {
        const [k, img] = r.value;
        loaded[k] = img;
      }
    }
    const ttSurfaces = loaded.ttSurfacesSheet
      ? {
          forest: artSliceSurface(loaded.ttSurfacesSheet, 0, 0, 512),
          cliff: artSliceSurface(loaded.ttSurfacesSheet, 1, 0, 512),
          tech: artSliceSurface(loaded.ttSurfacesSheet, 0, 1, 512),
          water: artSliceSurface(loaded.ttSurfacesSheet, 1, 1, 512),
        }
      : null;
    const ttSurfacesNight = ttSurfaces
      ? {
          forest: artBuildNightSurface(ttSurfaces.forest, 'forest'),
          cliff: artBuildNightSurface(ttSurfaces.cliff, 'cliff'),
          tech: artBuildNightSurface(ttSurfaces.tech, 'tech'),
          water: artBuildNightSurface(ttSurfaces.water, 'water'),
        }
      : null;
    const art = {
      ready: Object.keys(loaded).length > 0,
      continentDay: loaded.continentDay || null,
      sector1Day: loaded.sector1Day || null,
      structuresAtlas: loaded.structuresAtlas || null,
      structuresAtlasNight: loaded.structuresAtlas ? artBuildNightAtlas(loaded.structuresAtlas) : null,
      ttSurfaces,
      ttSurfacesNight,
    };
    if (typeof onReady === 'function') onReady(art);
  });
}
