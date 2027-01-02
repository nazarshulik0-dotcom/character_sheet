/**
 * ЕНТРОПІЯ — Головний координатор Інтерактивної Карти v2 (app.js)
 * Три безшовні рівні:
 *   1. Continent (Ковчег Вавилонії)
 *   2. Region (Сектор I: Карантинні Сади, масштаб Sumeru ~48×42 км)
 *   3. Tabletop (Єдиний Тактичний Стіл VTT з Blueprint-ами та кубиками Вітрувія)
 */

import { SECTORS, CONTINENT_DEFAULT_MARKERS } from './data/world_lore.js';
import { SECTOR1_CONFIG, SECTOR1_SUBZONES, SECTOR1_STRUCTURES } from './data/sector1_gardens.js';
import { createMistTextureCanvas, clamp } from './engine/noise.js';
import { ContinentRenderer } from './engine/continent_renderer.js';
import { RegionRenderer } from './engine/region_renderer.js';
import { TabletopEngine, buildStructureBlueprint, getActiveFloor, computeVitruviaPool, rollVitruviaDice, VITRUVIA_STATS } from './engine/tabletop_engine.js';
import { loadMapArtAssets } from './engine/art_assets.js';
import { MapSync } from './sync/map_sync.js';
import { HudController } from './ui/hud_controller.js';

const GM_FALLBACK_KEY = 'ентропія';

function parseUrlParams() {
  const qs = new URLSearchParams(window.location.search);
  const roleParam = (qs.get('role') || qs.get('mode') || '').toLowerCase();
  const isGmUrl = roleParam === 'gm' || roleParam === 'admin' || qs.get('admin') === 'true' || window.location.hash === '#admin';
  const storedRole = (() => {
    try { return sessionStorage.getItem('entropia_user_role') || localStorage.getItem('entropia_user_role') || ''; } catch (_) { return ''; }
  })();
  return {
    role: isGmUrl || (!roleParam && storedRole === 'gm') ? 'gm' : 'player',
    roomCode: qs.get('room') || 'entropia-main',
  };
}

class EntropiaMapApp {
  constructor() {
    const params = parseUrlParams();
    this.canvas = document.getElementById('mapViewportCanvas');
    this.ctx = this.canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;

    this.cameras = {
      continent: { x: 0, y: 0, zoom: 1.0, tx: 0, ty: 0, tzoom: 1.0 },
      region: { x: 0, y: 0, zoom: 0.96, tx: 0, ty: 0, tzoom: 0.96 },
      tabletop: { x: 22, y: 16, zoom: 1.0, tx: 22, ty: 16, tzoom: 1.0 },
    };

    const defaultSectors = {};
    SECTORS.forEach((s) => { defaultSectors[s.id] = !!s.defaultUnlocked; });
    const defaultSubzones = {};
    SECTOR1_SUBZONES.forEach((sz) => { defaultSubzones[sz.id] = !!sz.defaultUnlocked; });

    this.state = {
      tier: 'continent',
      role: params.role,
      lighting: 'day',
      tool: 'pan',
      gmDockOpen: params.role === 'gm',
      gmTab: 'mist',
      syncOnline: false,
      unlockedSectors: defaultSectors,
      unlockedSubzones: defaultSubzones,
      continentMarkers: structuredClone(CONTINENT_DEFAULT_MARKERS),
      regionMarkers: [],
      partyPos: { x: 4.6, y: 15.8, label: 'Загін Дослідників' },
      routePoints: [],
      hoveredSectorId: null,
      hoveredStructureId: null,
      regionFilter: 'all',
      selected: null,
      pings: [],
      characters: [],
      activeCharId: null,
      markerDraft: { title: '', category: 'note', notes: '', gmOnly: false },
      diceOpen: false,
      dice: { statId: 'combat', extraMod: 0, lastRoll: null },
      tabletop: {
        structureId: 's1_eden_alpha',
        blueprint: null,
        activeFloorId: null,
        gridType: 'hex',
        tokens: [],
        selectedTokenId: null,
        measure: null,
        dragMeasure: null,
      },
    };

    this.drag = {
      active: false,
      mode: 'pan',
      startX: 0,
      startY: 0,
      moved: false,
      startCamX: 0,
      startCamY: 0,
      dragOriginX: 0,
      dragOriginY: 0,
      tokenId: null,
    };

    this.artAssets = null;
    this.hud = new HudController(this);
    this.sync = new MapSync(params.roomCode, (ev, src) => this.handleSyncEvent(ev, src));
    this.hydrateSavedState();

    this.startTime = performance.now();
    this.lastFrameTime = this.startTime;
    this.rafId = 0;

    this.bootAsync();
  }

  ensureRegionRenderer() {
    if (!this.regionRenderer) {
      this.regionRenderer = new RegionRenderer(this.mistCanvas, this.artAssets);
    }
    return this.regionRenderer;
  }

  bootAsync() {
    const bootText = document.getElementById('bootStatusText');
    const bootOverlay = document.getElementById('bootOverlay');

    requestAnimationFrame(() => {
      bootText.textContent = 'Генерація хмарної димки та берегової лінії...';
      this.mistCanvas = createMistTextureCanvas(256, 4201);
      this.continentRenderer = new ContinentRenderer(this.mistCanvas);
      this.continentRenderer.ensureMarkersOnLand(this.state.continentMarkers);
      this.tabletopEngine = new TabletopEngine();
      this.state.characters = this.sync.loadCachedCharacters();
      if (this.state.characters.length) this.state.activeCharId = this.state.characters[0].id;

      loadMapArtAssets((art) => {
        this.artAssets = art;
        if (this.continentRenderer?.applyPaintedArt) this.continentRenderer.applyPaintedArt(art);
        if (this.regionRenderer?.applyPaintedArt) this.regionRenderer.applyPaintedArt(art);
        if (this.tabletopEngine?.applyPaintedArt) this.tabletopEngine.applyPaintedArt(art);
      });

      this.bindEvents();
      this.resize();
      this.hud.renderAll();
      this.hud.updateScaleBar(this.viewW, this.viewH);

      bootOverlay.classList.add('is-done');
      this.startLoop();

      // Тиха фонова підготовка регіонального рендерера після першого рендера
      setTimeout(() => this.ensureRegionRenderer(), 150);
    });
  }

  hydrateSavedState() {
    const saved = this.sync.loadSavedState();
    if (!saved || typeof saved !== 'object') return;
    if (saved.unlockedSectors) Object.assign(this.state.unlockedSectors, saved.unlockedSectors);
    if (saved.unlockedSubzones) Object.assign(this.state.unlockedSubzones, saved.unlockedSubzones);
    if (saved.lighting) this.state.lighting = saved.lighting;
    if (Array.isArray(saved.regionMarkers)) this.state.regionMarkers = saved.regionMarkers;

    // Міграція на єдину геометрію v2.2: зберігаємо користувацькі мітки mk_*, оновлюємо вбудовані маяки/координати
    if ((saved.version || 2) < 22) {
      const customCont = Array.isArray(saved.continentMarkers)
        ? saved.continentMarkers.filter((m) => String(m?.id || '').startsWith('mk_'))
        : [];
      this.state.continentMarkers = [...structuredClone(CONTINENT_DEFAULT_MARKERS), ...customCont];
      this.state.partyPos = { x: 4.6, y: 15.8, label: 'Загін Дослідників' };
    } else {
      if (Array.isArray(saved.continentMarkers)) this.state.continentMarkers = saved.continentMarkers;
      if (saved.partyPos) this.state.partyPos = saved.partyPos;
    }
  }

  getSerializableState() {
    return {
      version: 22,
      updatedAt: Date.now(),
      lighting: this.state.lighting,
      unlockedSectors: this.state.unlockedSectors,
      unlockedSubzones: this.state.unlockedSubzones,
      continentMarkers: this.state.continentMarkers,
      regionMarkers: this.state.regionMarkers,
      partyPos: this.state.partyPos,
    };
  }

  persistAndBroadcast(extra = {}) {
    const snap = this.getSerializableState();
    this.sync.saveState(snap);
    if (this.state.role === 'gm' || extra.forceBroadcast) {
      this.sync.publish({ type: 'MAP_V2_STATE', state: snap }, { persistMqtt: true });
    }
  }

  broadcastFullState(showToast = false) {
    const snap = this.getSerializableState();
    this.sync.saveState(snap);
    this.sync.publish({ type: 'MAP_V2_STATE', state: snap }, { persistMqtt: true });
    if (showToast) this.hud.toast('Стан карти надіслано всім гравцям.');
  }

  getActiveCamera() {
    return this.cameras[this.state.tier];
  }

  getActiveCharacter() {
    const chars = this.state.characters || [];
    return chars.find((c) => c.id === this.state.activeCharId) || chars[0] || null;
  }

  bindEvents() {
    window.addEventListener('resize', () => this.resize());

    // Гарячі клавіші (KeyH працює і при англійській H, і при українській Р!)
    window.addEventListener('keydown', (e) => {
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable) return;
      if (e.code === 'KeyH') {
        e.preventDefault();
        this.toggleHud();
      } else if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        this.toggleHud();
      } else if (e.key === 'Escape') {
        if (this.state.tool !== 'pan') this.setTool('pan');
        else if (this.state.selected) { this.state.selected = null; this.hud.renderInspector(); }
      }
    });

    // Top bar actions
    document.getElementById('btnBrandHome').addEventListener('click', () => this.setTier('continent'));
    document.getElementById('crumbContinent').addEventListener('click', () => this.setTier('continent'));
    document.getElementById('crumbRegion').addEventListener('click', () => this.setTier('region'));
    document.getElementById('btnHideHud').addEventListener('click', () => this.toggleHud());
    document.getElementById('btnRestoreHud').addEventListener('click', () => this.toggleHud());
    document.getElementById('btnToggleGmDock').addEventListener('click', () => {
      this.state.gmDockOpen = !this.state.gmDockOpen;
      this.hud.renderAll();
    });
    document.getElementById('btnCloseGmDock').addEventListener('click', () => {
      this.state.gmDockOpen = false;
      this.hud.renderAll();
    });
    document.getElementById('btnCloseInspector').addEventListener('click', () => {
      this.state.selected = null;
      this.hud.renderInspector();
    });
    document.getElementById('btnCloseDice').addEventListener('click', () => {
      this.state.diceOpen = false;
      this.hud.renderAll();
    });
    document.getElementById('btnClearRoute').addEventListener('click', () => {
      this.state.routePoints = [];
      this.hud.renderRouteBanner();
    });
    document.getElementById('btnLightingToggle').addEventListener('click', () => {
      this.state.lighting = this.state.lighting === 'day' ? 'bionight' : 'day';
      this.persistAndBroadcast();
      this.hud.renderAll();
      this.hud.toast(this.state.lighting === 'bionight' ? 'Біолюмінесцентна ніч активована.' : 'Денне освітлення.');
    });

    // Role / GM auth dialog
    const dialog = document.getElementById('gmAuthDialog');
    const authErr = document.getElementById('gmAuthError');
    const passIn = document.getElementById('gmPassInput');
    document.getElementById('btnRoleToggle').addEventListener('click', () => {
      if (this.state.role === 'gm') {
        this.state.role = 'player';
        this.state.gmDockOpen = false;
        this.hud.renderAll();
        this.hud.toast('Режим перегляду Гравця.');
      } else {
        authErr.hidden = true;
        passIn.value = '';
        dialog.showModal();
      }
    });
    document.getElementById('btnGmAuthCancel').addEventListener('click', () => dialog.close());
    document.getElementById('gmAuthForm').addEventListener('submit', (e) => {
      e.preventDefault();
      if (passIn.value.trim().toLowerCase() === GM_FALLBACK_KEY) {
        this.state.role = 'gm';
        this.state.gmDockOpen = true;
        dialog.close();
        this.hud.renderAll();
        this.hud.toast('Консоль Майстра розблоковано.');
      } else {
        authErr.hidden = false;
      }
    });

    // File uploads
    document.getElementById('hiddenJsonImport').addEventListener('change', (e) => this.handleJsonImport(e));
    document.getElementById('hiddenBgUpload').addEventListener('change', (e) => this.handleBgUpload(e));

    // Canvas pointer gestures
    this.canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    window.addEventListener('pointermove', (e) => this.onPointerMove(e));
    window.addEventListener('pointerup', (e) => this.onPointerUp(e));
    this.canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
  }

  toggleHud() {
    document.body.classList.toggle('hud-hidden');
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;
    this.canvas.width = Math.round(this.viewW * this.dpr);
    this.canvas.height = Math.round(this.viewH * this.dpr);
    this.canvas.style.width = `${this.viewW}px`;
    this.canvas.style.height = `${this.viewH}px`;
    if (this.regionRenderer) this.hud.updateScaleBar(this.viewW, this.viewH);
  }

  setTier(tier) {
    if (tier === 'region') this.ensureRegionRenderer();
    this.state.tier = tier;
    this.state.selected = null;
    this.state.tool = 'pan';
    this.state.tabletop.measure = null;
    this.hud.renderAll();
    this.hud.updateScaleBar(this.viewW, this.viewH);
  }

  enterRegion(sectorId = 1) {
    if (sectorId !== 1) return;
    this.ensureRegionRenderer();
    this.state.tier = 'region';
    this.state.selected = null;
    this.state.tool = 'pan';
    this.hud.renderAll();
    this.hud.updateScaleBar(this.viewW, this.viewH);
    this.hud.toast('Сектор I: Карантинні Сади (120×158 км)');
  }

  focusRegionPoint(x, y, zoom = 1.6) {
    const cam = this.cameras.region;
    cam.tx = x;
    cam.ty = y;
    cam.tzoom = clamp(zoom, 0.55, 7.5);
  }

  setRegionFilter(filter) {
    this.state.regionFilter = filter || 'all';
    this.hud.renderRegionLegend();
  }

  setTabletopFloor(floorId, syncToPlayers = false) {
    const bp = this.state.tabletop.blueprint;
    if (!bp?.floors?.some((f) => f.id === floorId)) return;
    this.state.tabletop.activeFloorId = floorId;
    this.state.tabletop.measure = null;
    this.state.tabletop.dragMeasure = null;
    this.hud.renderAll();
    const fl = getActiveFloor(bp, floorId);
    if (fl) this.hud.toast(`${fl.levelLabel} (${fl.elevationM}): ${fl.name}`);
    if (syncToPlayers && this.state.role === 'gm') {
      this.sync.publish({ type: 'TABLETOP_FLOOR', floorId });
    }
  }

  moveTokensToFloor(floorId, mode = 'mine') {
    const bp = this.state.tabletop.blueprint;
    if (!bp?.floors?.some((f) => f.id === floorId)) return;
    const fl = getActiveFloor(bp, floorId);
    const lift = fl?.lifts?.[0];
    let moved = 0;
    this.state.tabletop.tokens.forEach((tk, idx) => {
      const shouldMove =
        mode === 'all'
          ? tk.kind === 'player'
          : mode === 'selected'
            ? tk.id === this.state.tabletop.selectedTokenId
            : tk.kind === 'player' && (!this.state.activeCharId || tk.charId === this.state.activeCharId || idx === 0);
      if (!shouldMove) return;
      tk.floorId = floorId;
      if (lift) {
        tk.x = clamp(lift.x + (idx % 2 === 0 ? -0.9 : 0.9), 2, bp.widthM - 2);
        tk.y = clamp(lift.y + 1.4, 2, bp.heightM - 2);
      }
      moved += 1;
    });
    if (moved > 0) {
      this.sync.publish({ type: 'TABLETOP_TOKENS', tokens: this.state.tabletop.tokens });
      this.hud.renderFloorSwitcher();
      if (this.state.gmDockOpen) this.hud.renderGmDock();
      this.hud.toast(`Перенесено фішок на ${fl.levelLabel}: ${moved}`);
    }
  }

  openTabletop(structure, syncToPlayers = false) {
    const bp = buildStructureBlueprint(structure);
    this.state.tabletop.structureId = structure?.id || 'custom';
    this.state.tabletop.blueprint = bp;
    this.state.tabletop.activeFloorId = bp.defaultFloorId || bp.floors?.[0]?.id || 'f1';
    this.state.tabletop.gridType = bp.defaultGrid || 'square';
    this.state.tabletop.measure = null;
    this.state.tabletop.dragMeasure = null;
    this.state.tabletop.selectedTokenId = null;
    this.tabletopEngine.setCustomBackground('');

    const cam = this.cameras.tabletop;
    cam.x = cam.tx = bp.widthM / 2;
    cam.y = cam.ty = bp.heightM / 2;
    cam.zoom = cam.tzoom = 1.0;

    this.syncTokensFromCharacters(false);
    this.state.tier = 'tabletop';
    this.state.selected = null;
    this.state.tool = 'pan';
    this.hud.renderAll();
    this.hud.updateScaleBar(this.viewW, this.viewH);
    this.hud.toast(`Тактичний стіл: ${bp.title} (${bp.floors.length} ярус.)`);

    if (syncToPlayers && this.state.role === 'gm') {
      this.sync.publish({ type: 'OPEN_TABLETOP', structureId: structure.id, title: structure.title, blueprintType: structure.blueprintType });
    }
  }

  summonPlayersToTabletop() {
    const s = SECTOR1_STRUCTURES.find((x) => x.id === this.state.tabletop.structureId) || {
      id: 'glade',
      title: this.state.tabletop.blueprint?.title || 'Галявина',
      blueprintType: 'forest_glade',
    };
    this.sync.publish({ type: 'OPEN_TABLETOP', structureId: s.id, title: s.title, blueprintType: s.blueprintType });
    this.hud.toast('Гравцям надіслано перехід на цей стіл.');
  }

  syncTokensFromCharacters(notify = false) {
    const bp = this.state.tabletop.blueprint;
    if (!bp) return;
    const defaultFloor = this.state.tabletop.activeFloorId || bp.defaultFloorId || 'f1';
    const existingByChar = new Map(
      (this.state.tabletop.tokens || []).filter((t) => t.kind === 'player').map((t) => [t.charId, t])
    );
    const existingEnemies = (this.state.tabletop.tokens || []).filter((t) => t.kind !== 'player');
    const chars = this.state.characters.length
      ? this.state.characters
      : [
          { id: 'demo_op', name: 'Оперативник', hp: 100, maxHp: 100 },
          { id: 'demo_ally', name: 'Напарник', hp: 85, maxHp: 100 },
        ];

    const playerTokens = chars.map((c, idx) => {
      const charId = c.id || `p_${idx}`;
      const prev = existingByChar.get(charId);
      const sp = bp.spawnPoints[idx % bp.spawnPoints.length] || { x: bp.widthM / 2 + idx * 1.6, y: bp.heightM - 6 };
      return {
        id: `tk_p_${charId}`,
        charId,
        name: c.name || `Гравець ${idx + 1}`,
        kind: 'player',
        color: idx % 2 === 0 ? '#34d399' : '#7dd3fc',
        sizeM: 1.35,
        hp: Number(c.hp ?? 100),
        maxHp: Number(c.maxHp ?? 100),
        floorId: notify && prev?.floorId ? prev.floorId : defaultFloor,
        x: notify && prev ? prev.x : sp.x,
        y: notify && prev ? prev.y : sp.y,
      };
    });

    if (!this.state.activeCharId && playerTokens.length) {
      this.state.activeCharId = playerTokens[0].charId;
    }

    this.state.tabletop.tokens = [...playerTokens, ...existingEnemies];
    if (notify) {
      this.hud.renderAll();
      this.hud.toast(`Синхронізовано персонажів: ${playerTokens.length}`);
    }
  }

  spawnEnemyToken() {
    const bp = this.state.tabletop.blueprint;
    if (!bp) return;
    const flId = this.state.tabletop.activeFloorId || bp.defaultFloorId || 'f1';
    const count = this.state.tabletop.tokens.filter((t) => t.kind === 'enemy').length + 1;
    this.state.tabletop.tokens.push({
      id: `tk_e_${Date.now()}_${count}`,
      name: `Загроза ${count}`,
      kind: 'enemy',
      color: '#d96c5a',
      sizeM: 1.5,
      hp: 60,
      maxHp: 60,
      floorId: flId,
      x: bp.widthM / 2 + (Math.random() - 0.5) * 6,
      y: bp.heightM / 2 + (Math.random() - 0.5) * 6,
    });
    this.sync.publish({ type: 'TABLETOP_TOKENS', tokens: this.state.tabletop.tokens });
    this.hud.renderFloorSwitcher();
    this.hud.renderGmDock();
  }

  adjustTokenHp(tokenId, delta) {
    const tk = this.state.tabletop.tokens.find((t) => t.id === tokenId);
    if (!tk) return;
    tk.hp = clamp((Number(tk.hp) || 0) + delta, 0, tk.maxHp);
    this.sync.publish({ type: 'TABLETOP_TOKENS', tokens: this.state.tabletop.tokens });
    this.hud.renderGmDock();
  }

  deleteToken(tokenId) {
    this.state.tabletop.tokens = this.state.tabletop.tokens.filter((t) => t.id !== tokenId);
    this.sync.publish({ type: 'TABLETOP_TOKENS', tokens: this.state.tabletop.tokens });
    this.hud.renderFloorSwitcher();
    this.hud.renderGmDock();
  }

  setTabletopGrid(type) {
    this.state.tabletop.gridType = type;
    this.hud.renderAll();
  }

  toggleTabletopRoom(roomId) {
    const fl = getActiveFloor(this.state.tabletop.blueprint, this.state.tabletop.activeFloorId);
    const rm = fl?.rooms?.find((r) => r.id === roomId);
    if (!rm) return;
    rm.unlocked = !rm.unlocked;
    this.sync.publish({ type: 'TABLETOP_ROOMS', floorId: fl.id, rooms: fl.rooms });
    this.hud.renderGmDock();
  }

  setAllTabletopRooms(open) {
    const fl = getActiveFloor(this.state.tabletop.blueprint, this.state.tabletop.activeFloorId);
    if (!fl) return;
    (fl.rooms || []).forEach((r) => { r.unlocked = open; });
    this.sync.publish({ type: 'TABLETOP_ROOMS', floorId: fl.id, rooms: fl.rooms });
    this.hud.renderGmDock();
  }

  executeDiceRoll() {
    const char = this.getActiveCharacter();
    const statId = this.state.dice.statId || 'combat';
    const info = computeVitruviaPool(char, statId, this.state.dice.extraMod || 0);
    const res = rollVitruviaDice(info.pool, info.flatBonus);
    this.state.dice.lastRoll = res;
    this.hud.renderDiceDrawer();

    const statName = VITRUVIA_STATS.find((s) => s.id === statId)?.name || statId;
    this.sync.publish(
      {
        type: 'DICE_ROLL',
        charName: char?.name || 'Оперативник',
        statId,
        statName,
        ...res,
      },
      { includeRollTopic: true }
    );
    this.hud.toast(`${statName}: ${res.total} успіхів (${res.pool} куб.)`);
  }

  setTool(tool) {
    this.state.tool = tool;
    this.canvas.classList.toggle('is-crosshair', tool === 'ping' || tool === 'ruler' || tool === 'place_marker' || tool === 'move_party' || tool.startsWith('measure_'));
    if (tool !== 'ruler' && this.state.tier === 'region') {
      this.hud.renderRouteBanner();
    }
    this.hud.renderAll();
  }

  handleQuickAction(action) {
    if (action === 'enter-sector-1') this.enterRegion(1);
    else if (action === 'open-glade-tabletop') {
      const eden = SECTOR1_STRUCTURES.find((x) => x.id === 's1_eden_alpha');
      this.openTabletop(eden, false);
    } else if (action === 'toggle-dice') {
      this.state.diceOpen = !this.state.diceOpen;
      this.hud.renderAll();
    } else if (action === 'reset-cam') {
      const c = this.getActiveCamera();
      if (this.state.tier === 'tabletop' && this.state.tabletop.blueprint) {
        c.tx = this.state.tabletop.blueprint.widthM / 2;
        c.ty = this.state.tabletop.blueprint.heightM / 2;
        c.tzoom = 1.0;
      } else {
        c.tx = 0;
        c.ty = 0;
        c.tzoom = this.state.tier === 'region' ? 0.96 : 1.0;
      }
    }
  }

  toggleSectorMist(sid) {
    this.state.unlockedSectors[sid] = !this.state.unlockedSectors[sid];
    this.persistAndBroadcast();
    this.hud.renderAll();
  }

  setAllSectors(open) {
    SECTORS.forEach((s) => { this.state.unlockedSectors[s.id] = open || s.id === 1; });
    this.persistAndBroadcast();
    this.hud.renderAll();
  }

  toggleSubzoneMist(szId) {
    this.state.unlockedSubzones[szId] = !this.state.unlockedSubzones[szId];
    this.persistAndBroadcast();
    this.hud.renderAll();
  }

  setAllSubzones(open) {
    SECTOR1_SUBZONES.forEach((sz) => { this.state.unlockedSubzones[sz.id] = open; });
    this.persistAndBroadcast();
    this.hud.renderAll();
  }

  selectSector(sid) {
    this.state.selected = { type: 'sector', id: sid };
    this.hud.renderInspector();
  }

  selectMarkerById(id) {
    const type = this.state.tier === 'continent' ? 'continent_marker' : 'region_marker';
    this.state.selected = { type, id };
    this.hud.renderInspector();
  }

  deleteMarkerById(id) {
    if (this.state.tier === 'continent') {
      this.state.continentMarkers = this.state.continentMarkers.filter((m) => m.id !== id);
    } else {
      this.state.regionMarkers = this.state.regionMarkers.filter((m) => m.id !== id);
    }
    this.state.selected = null;
    this.persistAndBroadcast();
    this.hud.renderAll();
    this.hud.toast('Мітку видалено.');
  }

  movePartyTo(x, y) {
    this.state.partyPos = { ...this.state.partyPos, x, y };
    this.persistAndBroadcast();
    this.hud.toast('Загін переміщено.');
  }

  triggerPing(tier, x, y) {
    const timeSec = (performance.now() - this.startTime) * 0.001;
    this.state.pings.push({ tier, x, y, createdAt: timeSec });
    if (this.state.pings.length > 8) this.state.pings.shift();
    this.sync.publish({ type: 'MAP_PING', tier, x, y });
  }

  pullPlayersCamera() {
    const cam = this.getActiveCamera();
    this.sync.publish({ type: 'FOCUS_CAMERA', tier: this.state.tier, x: cam.x, y: cam.y, zoom: cam.zoom });
    this.hud.toast('Надіслано фокус камери гравцям.');
  }

  exportMapJson() {
    this.sync.exportJson(this.getSerializableState());
    this.hud.toast('Експортовано JSON карти.');
  }

  handleJsonImport(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (data.unlockedSectors) this.state.unlockedSectors = data.unlockedSectors;
        if (data.unlockedSubzones) this.state.unlockedSubzones = data.unlockedSubzones;
        if (Array.isArray(data.continentMarkers)) this.state.continentMarkers = data.continentMarkers;
        if (Array.isArray(data.regionMarkers)) this.state.regionMarkers = data.regionMarkers;
        if (data.partyPos) this.state.partyPos = data.partyPos;
        this.persistAndBroadcast();
        this.hud.renderAll();
        this.hud.toast('Стан карти імпортовано.');
      } catch (_) {
        this.hud.toast('Невірний формат JSON.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  handleBgUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      this.tabletopEngine.setCustomBackground(reader.result);
      this.hud.toast('Власну battlemap-підкладку завантажено.');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  resetLocalState() {
    try { localStorage.removeItem('entropia_map_v2_state'); } catch (_) {}
    SECTORS.forEach((s) => { this.state.unlockedSectors[s.id] = !!s.defaultUnlocked; });
    SECTOR1_SUBZONES.forEach((sz) => { this.state.unlockedSubzones[sz.id] = !!sz.defaultUnlocked; });
    this.state.continentMarkers = structuredClone(CONTINENT_DEFAULT_MARKERS);
    this.state.regionMarkers = [];
    this.state.partyPos = { x: 4.6, y: 15.8, label: 'Загін Дослідників' };
    this.persistAndBroadcast();
    this.hud.renderAll();
    this.hud.toast('Карту скинуто до базового стану.');
  }

  handleSyncEvent(ev) {
    if (ev.type === 'SYNC_STATUS') {
      this.state.syncOnline = !!ev.online;
      this.hud.renderAll();
    } else if (ev.type === 'CHARACTER_UPDATE' && ev.character) {
      const idx = this.state.characters.findIndex((c) => c.id === ev.character.id);
      if (idx >= 0) this.state.characters[idx] = ev.character;
      else this.state.characters.push(ev.character);
      if (!this.state.activeCharId) this.state.activeCharId = ev.character.id;
      if (ev.role === 'gm' || ev.role === 'player') {
        // Авто-оновлення ролі при роботі всередині iframe Листа Персонажа
        if (window.parent && window.parent !== window) {
          this.state.role = ev.role;
        }
      }
      if (this.state.tier === 'tabletop') this.hud.renderDiceDrawer();
    } else if (ev.type === 'ALL_CHARACTERS_SYNC' && Array.isArray(ev.characters)) {
      this.state.characters = ev.characters;
      if (ev.characters.length && !this.state.activeCharId) this.state.activeCharId = ev.characters[0].id;
      if (this.state.tier === 'tabletop') this.syncTokensFromCharacters(false);
    } else if (ev.type === 'MAP_V2_STATE' && ev.state) {
      if (ev.state.unlockedSectors) this.state.unlockedSectors = ev.state.unlockedSectors;
      if (ev.state.unlockedSubzones) this.state.unlockedSubzones = ev.state.unlockedSubzones;
      if (Array.isArray(ev.state.continentMarkers)) this.state.continentMarkers = ev.state.continentMarkers;
      if (Array.isArray(ev.state.regionMarkers)) this.state.regionMarkers = ev.state.regionMarkers;
      if (ev.state.partyPos) this.state.partyPos = ev.state.partyPos;
      if (ev.state.lighting) this.state.lighting = ev.state.lighting;
      this.sync.saveState(ev.state);
      this.hud.renderAll();
    } else if (ev.type === 'MAP_PING') {
      const timeSec = (performance.now() - this.startTime) * 0.001;
      this.state.pings.push({ tier: ev.tier, x: ev.x, y: ev.y, createdAt: timeSec });
    } else if (ev.type === 'FOCUS_CAMERA' && this.state.role !== 'gm') {
      if (ev.tier === 'region') this.ensureRegionRenderer();
      this.state.tier = ev.tier;
      const c = this.cameras[ev.tier];
      if (c) { c.tx = ev.x; c.ty = ev.y; c.tzoom = ev.zoom; }
      this.hud.renderAll();
    } else if (ev.type === 'OPEN_TABLETOP' && this.state.role !== 'gm') {
      const stObj = SECTOR1_STRUCTURES.find((s) => s.id === ev.structureId) || { id: ev.structureId, title: ev.title, blueprintType: ev.blueprintType };
      this.openTabletop(stObj, false);
    } else if (ev.type === 'TABLETOP_TOKENS' && Array.isArray(ev.tokens)) {
      this.state.tabletop.tokens = ev.tokens;
      this.hud.renderFloorSwitcher();
      if (this.state.tier === 'tabletop' && this.state.gmDockOpen) this.hud.renderGmDock();
    } else if (ev.type === 'TABLETOP_FLOOR' && ev.floorId && this.state.role !== 'gm') {
      this.setTabletopFloor(ev.floorId, false);
    } else if (ev.type === 'TABLETOP_ROOMS' && Array.isArray(ev.rooms) && this.state.tabletop.blueprint) {
      const fl = getActiveFloor(this.state.tabletop.blueprint, ev.floorId || this.state.tabletop.activeFloorId);
      if (fl) fl.rooms = ev.rooms;
      if (this.state.tier === 'tabletop' && this.state.gmDockOpen) this.hud.renderGmDock();
    }
  }

  onPointerDown(e) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const cam = this.getActiveCamera();

    // Alt + Click = миттєвий Ping на будь-якому рівні
    if (e.altKey && this.state.tier !== 'tabletop') {
      const w = this.state.tier === 'continent'
        ? this.continentRenderer.screenToWorld(sx, sy, this.viewW, this.viewH, cam)
        : this.regionRenderer.screenToWorld(sx, sy, this.viewW, this.viewH, cam);
      this.triggerPing(this.state.tier, w.x, w.y);
      return;
    }

    this.drag = {
      active: true,
      mode: 'pan',
      startX: sx,
      startY: sy,
      moved: false,
      startCamX: cam.tx,
      startCamY: cam.ty,
      dragOriginX: 0,
      dragOriginY: 0,
      tokenId: null,
    };

    if (this.state.tier === 'tabletop') {
      const bp = this.state.tabletop.blueprint;
      const fl = getActiveFloor(bp, this.state.tabletop.activeFloorId);
      const w = this.tabletopEngine.screenToWorld(sx, sy, this.viewW, this.viewH, cam, bp);
      if (this.state.tool.startsWith('measure_')) {
        const mode = this.state.tool.replace('measure_', '');
        this.drag.mode = 'measure';
        this.state.tabletop.measure = { mode, ax: w.x, ay: w.y, bx: w.x, by: w.y };
        return;
      }
      const tk = this.tabletopEngine.hitTestToken(w.x, w.y, this.viewW, this.viewH, cam, bp, this.state.tabletop.tokens, fl?.id);
      if (tk && (this.state.role === 'gm' || tk.kind === 'player')) {
        this.drag.mode = 'token';
        this.drag.tokenId = tk.id;
        this.drag.dragOriginX = tk.x;
        this.drag.dragOriginY = tk.y;
        this.state.tabletop.selectedTokenId = tk.id;
        this.state.tabletop.dragMeasure = { ax: tk.x, ay: tk.y, bx: tk.x, by: tk.y };
        this.canvas.classList.add('is-dragging');
        return;
      } else if (tk) {
        this.state.tabletop.selectedTokenId = tk.id;
        this.hud.toast('Лише Майстер може рухати ворожі фішки.');
      }
    }

    this.canvas.classList.add('is-dragging');
  }

  onPointerMove(e) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const cam = this.getActiveCamera();

    // Підсвітка сектора або структури під курсором
    if (!this.drag.active && this.state.tier === 'continent') {
      const w = this.continentRenderer.screenToWorld(sx, sy, this.viewW, this.viewH, cam);
      this.state.hoveredSectorId = this.continentRenderer.getSectorAtWorld(w.x, w.y);
      this.state.hoveredStructureId = null;
      this.canvas.classList.toggle('is-pointer', this.state.hoveredSectorId !== null && this.state.tool === 'pan');
      return;
    }
    if (!this.drag.active && this.state.tier === 'region' && this.regionRenderer) {
      const w = this.regionRenderer.screenToWorld(sx, sy, this.viewW, this.viewH, cam);
      const hit = this.regionRenderer.hitTest(w.x, w.y, this.viewW, this.viewH, cam, this.state);
      this.state.hoveredStructureId = hit?.type === 'structure' ? hit.id : null;
      this.canvas.classList.toggle('is-pointer', hit !== null && this.state.tool === 'pan');
      return;
    }

    if (!this.drag.active) return;
    const dx = sx - this.drag.startX;
    const dy = sy - this.drag.startY;
    if (Math.hypot(dx, dy) > 4) this.drag.moved = true;

    if (this.drag.mode === 'measure' && this.state.tabletop.measure) {
      const w = this.tabletopEngine.screenToWorld(sx, sy, this.viewW, this.viewH, cam, this.state.tabletop.blueprint);
      this.state.tabletop.measure.bx = w.x;
      this.state.tabletop.measure.by = w.y;
    } else if (this.drag.mode === 'token' && this.drag.tokenId) {
      const bp = this.state.tabletop.blueprint;
      const w = this.tabletopEngine.screenToWorld(sx, sy, this.viewW, this.viewH, cam, bp);
      const tk = this.state.tabletop.tokens.find((t) => t.id === this.drag.tokenId);
      if (tk) {
        let nx = w.x;
        let ny = w.y;
        // Легка прив'язка до половини клітинки (Shift вимикає прив'язку)
        if (!e.shiftKey && this.state.tabletop.gridType !== 'none') {
          const snap = (bp.cellSizeM || 1.5) * 0.5;
          nx = Math.round(nx / snap) * snap;
          ny = Math.round(ny / snap) * snap;
        }
        tk.x = clamp(nx, 1, bp.widthM - 1);
        tk.y = clamp(ny, 1, bp.heightM - 1);
        this.state.tabletop.dragMeasure = {
          ax: this.drag.dragOriginX,
          ay: this.drag.dragOriginY,
          bx: tk.x,
          by: tk.y,
        };
      }
    } else if (this.drag.mode === 'pan') {
      if (this.state.tier === 'continent') {
        const baseR = Math.min(this.viewW, this.viewH) * 0.44 * cam.zoom;
        cam.tx = clamp(this.drag.startCamX - dx / baseR, -1.1, 1.1);
        cam.ty = clamp(this.drag.startCamY - dy / baseR, -1.1, 1.1);
      } else if (this.state.tier === 'region') {
        const ppk = this.regionRenderer.getPxPerKm(this.viewW, this.viewH, cam);
        cam.tx = clamp(this.drag.startCamX - dx / ppk, -SECTOR1_CONFIG.halfW, SECTOR1_CONFIG.halfW);
        cam.ty = clamp(this.drag.startCamY - dy / ppk, -SECTOR1_CONFIG.halfH, SECTOR1_CONFIG.halfH);
      } else if (this.state.tier === 'tabletop') {
        const bp = this.state.tabletop.blueprint;
        const ppm = this.tabletopEngine.getPxPerMeter(this.viewW, this.viewH, cam, bp);
        cam.tx = clamp(this.drag.startCamX - dx / ppm, 0, bp.widthM);
        cam.ty = clamp(this.drag.startCamY - dy / ppm, 0, bp.heightM);
      }
    }
  }

  onPointerUp(e) {
    if (!this.drag.active) return;
    const wasMoved = this.drag.moved;
    const mode = this.drag.mode;
    const draggedTokenId = this.drag.tokenId;
    this.drag.active = false;
    this.canvas.classList.remove('is-dragging');
    this.state.tabletop.dragMeasure = null;

    if (mode === 'token' && wasMoved) {
      this.sync.publish({ type: 'TABLETOP_TOKENS', tokens: this.state.tabletop.tokens });
      const tk = this.state.tabletop.tokens.find((t) => t.id === draggedTokenId);
      const fl = getActiveFloor(this.state.tabletop.blueprint, this.state.tabletop.activeFloorId);
      if (tk && fl?.lifts?.length) {
        const onLift = fl.lifts.some((lf) => Math.hypot(tk.x - lf.x, tk.y - lf.y) <= (lf.r || 1.7) + 0.9);
        if (onLift) this.hud.toast('⇅ Фішка біля ліфта/сходів — обери інший ярус праворуч!');
      }
      return;
    }
    if (wasMoved || mode === 'measure') return;

    // Чистий клік
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    this.handleClick(sx, sy);
  }

  handleClick(sx, sy) {
    const cam = this.getActiveCamera();
    if (this.state.tier === 'continent') {
      const w = this.continentRenderer.screenToWorld(sx, sy, this.viewW, this.viewH, cam);
      if (this.state.tool === 'ping') {
        this.triggerPing('continent', w.x, w.y);
        return;
      }
      if (this.state.tool === 'place_marker' && this.state.role === 'gm') {
        this.placeMarker(w.x, w.y, 'continent');
        return;
      }
      const mk = this.continentRenderer.hitTestMarker(w.x, w.y, this.viewW, this.viewH, cam, this.state);
      if (mk) {
        this.state.selected = { type: 'continent_marker', id: mk.id };
        this.hud.renderInspector();
        return;
      }
      const sid = this.continentRenderer.getSectorAtWorld(w.x, w.y);
      if (sid !== null) {
        this.selectSector(sid);
      } else {
        this.state.selected = null;
        this.hud.renderInspector();
      }
    } else if (this.state.tier === 'region') {
      const w = this.regionRenderer.screenToWorld(sx, sy, this.viewW, this.viewH, cam);
      if (this.state.tool === 'ping') {
        this.triggerPing('region', w.x, w.y);
        return;
      }
      if (this.state.tool === 'ruler') {
        this.state.routePoints.push({ x: w.x, y: w.y });
        this.hud.renderRouteBanner();
        return;
      }
      if (this.state.tool === 'move_party' && this.state.role === 'gm') {
        this.movePartyTo(w.x, w.y);
        this.setTool('pan');
        return;
      }
      if (this.state.tool === 'place_marker' && this.state.role === 'gm') {
        this.placeMarker(w.x, w.y, 'region');
        return;
      }
      const hit = this.regionRenderer.hitTest(w.x, w.y, this.viewW, this.viewH, cam, this.state);
      if (hit && (hit.type === 'structure' || hit.type === 'region_marker')) {
        this.state.selected = { type: hit.type, id: hit.id };
        this.hud.renderInspector();
      } else {
        this.state.selected = null;
        this.hud.renderInspector();
      }
    }
  }

  placeMarker(x, y, tier) {
    const d = this.state.markerDraft;
    const id = `mk_${Date.now()}_${Math.floor(Math.random() * 999)}`;
    const entry = {
      id,
      x,
      y,
      category: d.category || 'note',
      title: (d.title || '').trim() || 'Нова мітка',
      notes: (d.notes || '').trim(),
      gmOnly: !!d.gmOnly,
      sectorId: tier === 'continent' ? (this.continentRenderer.getSectorAtWorld(x, y) ?? 1) : 1,
    };
    if (tier === 'continent') this.state.continentMarkers.push(entry);
    else this.state.regionMarkers.push(entry);
    this.state.selected = { type: tier === 'continent' ? 'continent_marker' : 'region_marker', id };
    this.state.markerDraft.title = '';
    this.state.markerDraft.notes = '';
    this.setTool('pan');
    this.persistAndBroadcast();
    this.hud.toast('Мітку додано.');
  }

  onWheel(e) {
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const cam = this.getActiveCamera();
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    const minZ = this.state.tier === 'region' ? 0.6 : 0.65;
    const maxZ = this.state.tier === 'region' ? 7.5 : 3.8;
    const targetCam = { x: cam.tx, y: cam.ty, zoom: cam.tzoom };

    if (this.state.tier === 'continent') {
      const wBefore = this.continentRenderer.screenToWorld(sx, sy, this.viewW, this.viewH, targetCam);
      cam.tzoom = clamp(cam.tzoom * factor, minZ, maxZ);
      const baseR = Math.min(this.viewW, this.viewH) * 0.44 * cam.tzoom;
      cam.tx = clamp(wBefore.x - (sx - this.viewW * 0.5) / baseR, -1.1, 1.1);
      cam.ty = clamp(wBefore.y - (sy - this.viewH * 0.5) / baseR, -1.1, 1.1);
    } else if (this.state.tier === 'region' && this.regionRenderer) {
      const wBefore = this.regionRenderer.screenToWorld(sx, sy, this.viewW, this.viewH, targetCam);
      cam.tzoom = clamp(cam.tzoom * factor, minZ, maxZ);
      const ppk = this.regionRenderer.getPxPerKm(this.viewW, this.viewH, { x: cam.tx, y: cam.ty, zoom: cam.tzoom });
      cam.tx = clamp(wBefore.x - (sx - this.viewW * 0.5) / ppk, -SECTOR1_CONFIG.halfW, SECTOR1_CONFIG.halfW);
      cam.ty = clamp(wBefore.y - (sy - this.viewH * 0.5) / ppk, -SECTOR1_CONFIG.halfH, SECTOR1_CONFIG.halfH);
    } else if (this.state.tier === 'tabletop' && this.state.tabletop.blueprint) {
      const bp = this.state.tabletop.blueprint;
      const wBefore = this.tabletopEngine.screenToWorld(sx, sy, this.viewW, this.viewH, targetCam, bp);
      cam.tzoom = clamp(cam.tzoom * factor, minZ, maxZ);
      const ppm = this.tabletopEngine.getPxPerMeter(this.viewW, this.viewH, { x: cam.tx, y: cam.ty, zoom: cam.tzoom }, bp);
      cam.tx = clamp(wBefore.x - (sx - this.viewW * 0.5) / ppm, 0, bp.widthM);
      cam.ty = clamp(wBefore.y - (sy - this.viewH * 0.5) / ppm, 0, bp.heightM);
    } else {
      cam.tzoom = clamp(cam.tzoom * factor, minZ, maxZ);
    }
  }

  startLoop() {
    const tick = (now) => {
      const dt = Math.min(0.05, (now - this.lastFrameTime) * 0.001);
      this.lastFrameTime = now;
      const timeSec = (now - this.startTime) * 0.001;

      // Плавна інерція камери
      const cam = this.getActiveCamera();
      const k = 1 - Math.exp(-dt * 12);
      const prevZoom = cam.zoom;
      cam.x += (cam.tx - cam.x) * k;
      cam.y += (cam.ty - cam.y) * k;
      cam.zoom += (cam.tzoom - cam.zoom) * k;

      if (Math.abs(cam.zoom - prevZoom) > 0.004) {
        this.hud.updateScaleBar(this.viewW, this.viewH);
        const zr = this.hud.el.bottomDock.querySelector('.zoom-readout');
        if (zr) {
          if (this.state.tier === 'region') {
            const lod = cam.zoom < 1.12 ? 'LOD 1' : cam.zoom < 2.3 ? 'LOD 2' : cam.zoom < 4.2 ? 'LOD 3' : 'LOD 4';
            zr.textContent = `${lod} · ${Math.round(cam.zoom * 100)}%`;
          } else {
            zr.textContent = `${Math.round(cam.zoom * 100)}%`;
          }
        }
      }

      // Прибираємо старі пінги
      if (this.state.pings.length) {
        this.state.pings = this.state.pings.filter((p) => timeSec - p.createdAt < 3.4);
      }

      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      if (this.state.tier === 'continent') {
        this.continentRenderer.render(this.ctx, this.viewW, this.viewH, cam, this.state, timeSec);
      } else if (this.state.tier === 'region') {
        this.ensureRegionRenderer().render(this.ctx, this.viewW, this.viewH, cam, this.state, timeSec);
      } else {
        this.tabletopEngine.render(this.ctx, this.viewW, this.viewH, cam, this.state, timeSec);
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__entropiaMapApp = new EntropiaMapApp();
});
