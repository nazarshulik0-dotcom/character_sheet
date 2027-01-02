/**
 * ЕНТРОПІЯ — Контролер мінімалістичного інтерфейсу (hud_controller.js)
 * Рендерить: хлібні крихти, висувний GM Dock, картку інспектора, нижній тулбар
 * та висувну панель кубиків «Вітрувія». Усі користувацькі рядки екрануються.
 */

import { SECTORS, MARKER_CATEGORIES } from '../data/world_lore.js';
import { SECTOR1_CONFIG, SECTOR1_SUBZONES, SECTOR1_STRUCTURES } from '../data/sector1_gardens.js';
import { VITRUVIA_STATS, getActiveFloor, computeVitruviaPool, getCrystalFaceSvg } from '../engine/tabletop_engine.js';

export function esc(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class HudController {
  constructor(app) {
    this.app = app;
    this.el = {
      crumbContinent: document.getElementById('crumbContinent'),
      crumbSepRegion: document.getElementById('crumbSepRegion'),
      crumbRegion: document.getElementById('crumbRegion'),
      crumbSepTabletop: document.getElementById('crumbSepTabletop'),
      crumbTabletop: document.getElementById('crumbTabletop'),
      btnToggleGmDock: document.getElementById('btnToggleGmDock'),
      btnLightingToggle: document.getElementById('btnLightingToggle'),
      lightingIcon: document.getElementById('lightingIcon'),
      lightingLabel: document.getElementById('lightingLabel'),
      btnRoleToggle: document.getElementById('btnRoleToggle'),
      roleLabel: document.getElementById('roleLabel'),
      syncDot: document.getElementById('syncDot'),
      gmDock: document.getElementById('gmDock'),
      gmDockTabs: document.getElementById('gmDockTabs'),
      gmDockBody: document.getElementById('gmDockBody'),
      inspectorPanel: document.getElementById('inspectorPanel'),
      inspectorKind: document.getElementById('inspectorKind'),
      inspectorTitle: document.getElementById('inspectorTitle'),
      inspectorBody: document.getElementById('inspectorBody'),
      regionLegend: document.getElementById('regionLegend'),
      floorSwitcher: document.getElementById('floorSwitcher'),
      bottomDock: document.getElementById('bottomDock'),
      routeBanner: document.getElementById('routeBanner'),
      routeBannerText: document.getElementById('routeBannerText'),
      scaleIndicator: document.getElementById('scaleIndicator'),
      scaleBar: document.getElementById('scaleBar'),
      scaleLabel: document.getElementById('scaleLabel'),
      diceDrawer: document.getElementById('diceDrawer'),
      diceDrawerBody: document.getElementById('diceDrawerBody'),
      toastContainer: document.getElementById('toastContainer'),
    };
  }

  toast(msg) {
    const node = document.createElement('div');
    node.className = 'toast-msg';
    node.textContent = msg;
    this.el.toastContainer.appendChild(node);
    setTimeout(() => {
      node.style.opacity = '0';
      node.style.transition = 'opacity 0.2s';
      setTimeout(() => node.remove(), 220);
    }, 2600);
  }

  renderAll() {
    const st = this.app.state;
    const isGM = st.role === 'gm';

    // Theme attribute
    document.documentElement.setAttribute('data-lighting', st.lighting);
    this.el.lightingIcon.textContent = st.lighting === 'bionight' ? '☾' : '☀';
    this.el.lightingLabel.textContent = st.lighting === 'bionight' ? 'Біо-ніч' : 'День';
    this.el.btnLightingToggle.classList.toggle('is-bio', st.lighting === 'bionight');

    // Role & sync
    this.el.btnRoleToggle.classList.toggle('is-gm', isGM);
    this.el.btnRoleToggle.classList.toggle('is-player', !isGM);
    this.el.roleLabel.textContent = isGM ? 'Майстер' : 'Гравець';
    this.el.syncDot.classList.toggle('is-online', !!st.syncOnline);

    // GM Dock button visibility
    this.el.btnToggleGmDock.hidden = !isGM;
    if (!isGM) {
      st.gmDockOpen = false;
    }
    this.el.gmDock.classList.toggle('is-collapsed', !st.gmDockOpen || !isGM);
    this.el.btnToggleGmDock.classList.toggle('is-active', st.gmDockOpen && isGM);

    // Breadcrumbs
    this.el.crumbContinent.classList.toggle('is-active', st.tier === 'continent');
    const showReg = st.tier === 'region' || st.tier === 'tabletop';
    this.el.crumbSepRegion.hidden = !showReg;
    this.el.crumbRegion.hidden = !showReg;
    this.el.crumbRegion.classList.toggle('is-active', st.tier === 'region');
    const showTt = st.tier === 'tabletop';
    this.el.crumbSepTabletop.hidden = !showTt;
    this.el.crumbTabletop.hidden = !showTt;
    this.el.crumbTabletop.classList.toggle('is-active', showTt);
    if (showTt && st.tabletop.blueprint) {
      this.el.crumbTabletop.textContent = st.tabletop.blueprint.title;
    }

    this.renderBottomDock();
    this.renderRegionLegend();
    this.renderFloorSwitcher();
    if (isGM && st.gmDockOpen) this.renderGmDock();
    this.renderInspector();
    this.renderRouteBanner();
    this.renderDiceDrawer();
  }

  renderRegionLegend() {
    const el = this.el.regionLegend;
    if (!el) return;
    const st = this.app.state;
    if (st.tier !== 'region') {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    const cur = st.regionFilter || 'all';
    const bioCount = SECTOR1_STRUCTURES.filter((s) => s.kind === 'biodome_mega' || s.kind === 'biodome_medium').length;
    const ruinCount = SECTOR1_STRUCTURES.filter((s) => s.kind === 'ruin_major' || s.kind === 'ruin_minor').length;
    const storyCount = SECTOR1_STRUCTURES.length - bioCount - ruinCount;
    const items = [
      { id: 'all', label: 'Всі', dot: '#ebe6da' },
      { id: 'biodome', label: `Куполи (${bioCount})`, dot: '#34d399' },
      { id: 'ruin', label: `Руїни (${ruinCount})`, dot: '#e5c074' },
      { id: 'story', label: `Локації (${storyCount})`, dot: '#7dd3fc' },
    ];
    el.innerHTML = items
      .map(
        (it) => `<button type="button" class="legend-chip ${cur === it.id ? 'is-active' : ''}" data-rfilter="${it.id}">
          <span class="legend-dot" style="background:${it.dot}"></span>${it.label}
        </button>`
      )
      .join('');
    el.querySelectorAll('[data-rfilter]').forEach((b) => {
      b.addEventListener('click', () => this.app.setRegionFilter(b.dataset.rfilter));
    });
  }

  renderFloorSwitcher() {
    const el = this.el.floorSwitcher;
    if (!el) return;
    const st = this.app.state;
    const bp = st.tabletop.blueprint;
    if (st.tier !== 'tabletop' || !bp?.floors?.length) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    const activeFl = getActiveFloor(bp, st.tabletop.activeFloorId);
    const activeId = activeFl?.id;
    const tokens = st.tabletop.tokens || [];
    const tokensElsewhere = tokens.some((t) => t.kind === 'player' && t.floorId && t.floorId !== activeId);

    el.innerHTML = `
      <div class="floor-switcher-title">Яруси (${bp.floors.length})</div>
      ${bp.floors
        .map((fl) => {
          const count = tokens.filter((t) => (t.floorId || bp.defaultFloorId) === fl.id).length;
          return `<button type="button" class="floor-btn ${fl.id === activeId ? 'is-active' : ''}" data-floor-id="${fl.id}">
            <div class="floor-btn-top">
              <span>${esc(fl.levelLabel)}</span>
              <span class="floor-elev">${esc(fl.elevationM)}</span>
            </div>
            <div class="floor-btn-name">${esc(fl.name)}${count ? ` <span class="floor-tk-badge">${count}</span>` : ''}</div>
          </button>`;
        })
        .join('')}
      ${
        tokensElsewhere
          ? `<button type="button" class="floor-move-btn" id="btnMoveMyTokenFloor">⇅ ${st.role === 'gm' ? 'Перенести загін сюди' : 'Перенести фішку сюди'}</button>`
          : ''
      }
    `;
    el.querySelectorAll('[data-floor-id]').forEach((b) => {
      b.addEventListener('click', () => this.app.setTabletopFloor(b.dataset.floorId, st.role === 'gm'));
    });
    el.querySelector('#btnMoveMyTokenFloor')?.addEventListener('click', () => {
      this.app.moveTokensToFloor(activeId, st.role === 'gm' ? 'all' : 'mine');
    });
  }

  updateScaleBar(viewW, viewH) {
    const st = this.app.state;
    if (st.tier === 'continent') {
      this.el.scaleIndicator.hidden = true;
      return;
    }
    this.el.scaleIndicator.hidden = false;
    if (st.tier === 'region') {
      const ppk = this.app.ensureRegionRenderer().getPxPerKm(viewW, viewH, this.app.cameras.region);
      const pxPerDisplayKm = ppk / (SECTOR1_CONFIG.displayKmScale || 1);
      const kmChoices = [0.5, 1, 2, 5, 10, 20, 30];
      let chosen = 20;
      for (const c of kmChoices) {
        if (c * pxPerDisplayKm >= 55 && c * pxPerDisplayKm <= 170) {
          chosen = c;
          break;
        }
      }
      this.el.scaleBar.style.width = `${Math.round(chosen * pxPerDisplayKm)}px`;
      this.el.scaleLabel.textContent = `${chosen} км`;
    } else if (st.tier === 'tabletop' && st.tabletop.blueprint) {
      const ppm = this.app.tabletopEngine.getPxPerMeter(viewW, viewH, this.app.cameras.tabletop, st.tabletop.blueprint);
      const mChoices = [2, 3, 5, 10, 15];
      let chosen = 5;
      for (const c of mChoices) {
        if (c * ppm >= 55 && c * ppm <= 170) {
          chosen = c;
          break;
        }
      }
      this.el.scaleBar.style.width = `${Math.round(chosen * ppm)}px`;
      this.el.scaleLabel.textContent = `${chosen} м`;
    }
  }

  renderRouteBanner() {
    const st = this.app.state;
    if (st.tier === 'region' && (st.tool === 'ruler' || st.routePoints.length > 0)) {
      const stats = this.app.ensureRegionRenderer().computeRouteStats(st.routePoints);
      if (st.routePoints.length < 2) {
        this.el.routeBannerText.innerHTML = `Маршрут: поставте ${st.routePoints.length === 0 ? 'першу' : 'наступну'} точку на карті`;
      } else {
        this.el.routeBannerText.innerHTML = `Шлях: <strong>${stats.km.toFixed(1)} км</strong> · ~<strong>${stats.hours.toFixed(1)} год</strong> · Ризик: <strong>${esc(stats.hazard)}</strong>`;
      }
      this.el.routeBanner.classList.remove('is-hidden');
    } else {
      this.el.routeBanner.classList.add('is-hidden');
    }
  }

  renderBottomDock() {
    const st = this.app.state;
    const isGM = st.role === 'gm';
    const zoom = Math.round(this.app.getActiveCamera().zoom * 100);
    let html = '';

    if (st.tier === 'continent') {
      html = `
        <button type="button" class="dock-action ${st.tool === 'pan' ? 'is-active' : ''}" data-tool="pan">↖ Огляд</button>
        <button type="button" class="dock-action is-amber ${st.tool === 'ping' ? 'is-active' : ''}" data-tool="ping">◎ Ping</button>
        <span class="dock-sep"></span>
        <button type="button" class="dock-action" data-action="enter-sector-1">↳ Карантинні Сади</button>
        <span class="dock-sep"></span>
        <span class="zoom-readout">${zoom}%</span>
        <button type="button" class="dock-action" data-action="reset-cam">⌖</button>
      `;
    } else if (st.tier === 'region') {
      const camZoom = this.app.cameras.region.zoom;
      const lod = camZoom < 1.12 ? 'LOD 1' : camZoom < 2.3 ? 'LOD 2' : camZoom < 4.2 ? 'LOD 3' : 'LOD 4';
      html = `
        <button type="button" class="dock-action ${st.tool === 'pan' ? 'is-active' : ''}" data-tool="pan">↖ Огляд</button>
        <button type="button" class="dock-action ${st.tool === 'ruler' ? 'is-active' : ''}" data-tool="ruler">📏 Маршрут</button>
        <button type="button" class="dock-action is-amber ${st.tool === 'ping' ? 'is-active' : ''}" data-tool="ping">◎ Ping</button>
        ${isGM ? `<button type="button" class="dock-action ${st.tool === 'move_party' ? 'is-active' : ''}" data-tool="move_party">✦ Загін</button>` : ''}
        <span class="dock-sep"></span>
        <button type="button" class="dock-action" data-action="open-glade-tabletop">⊞ Стіл</button>
        <span class="dock-sep"></span>
        <span class="zoom-readout">${lod} · ${zoom}%</span>
        <button type="button" class="dock-action" data-action="reset-cam">⌖</button>
      `;
    } else {
      const g = st.tabletop.gridType;
      html = `
        <button type="button" class="dock-action ${st.tool === 'pan' ? 'is-active' : ''}" data-tool="pan">↖ Токени</button>
        <button type="button" class="dock-action ${st.tool === 'measure_line' ? 'is-active' : ''}" data-tool="measure_line">📏 Лінія</button>
        <button type="button" class="dock-action ${st.tool === 'measure_circle' ? 'is-active' : ''}" data-tool="measure_circle">◯ Коло</button>
        <button type="button" class="dock-action ${st.tool === 'measure_cone' ? 'is-active' : ''}" data-tool="measure_cone">◺ Конус</button>
        <span class="dock-sep"></span>
        <button type="button" class="dock-action ${g === 'square' ? 'is-amber is-active' : ''}" data-grid="square">▦</button>
        <button type="button" class="dock-action ${g === 'hex' ? 'is-amber is-active' : ''}" data-grid="hex">⬡</button>
        <button type="button" class="dock-action ${g === 'none' ? 'is-amber is-active' : ''}" data-grid="none">▢</button>
        <span class="dock-sep"></span>
        <button type="button" class="dock-action ${st.diceOpen ? 'is-active' : ''}" data-action="toggle-dice">◈ Кубики</button>
        <span class="zoom-readout">${zoom}%</span>
      `;
    }

    this.el.bottomDock.innerHTML = html;
    this.el.bottomDock.querySelectorAll('[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => this.app.setTool(btn.dataset.tool));
    });
    this.el.bottomDock.querySelectorAll('[data-grid]').forEach((btn) => {
      btn.addEventListener('click', () => this.app.setTabletopGrid(btn.dataset.grid));
    });
    this.el.bottomDock.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => this.app.handleQuickAction(btn.dataset.action));
    });
  }

  renderGmDock() {
    const st = this.app.state;
    const tabs =
      st.tier === 'tabletop'
        ? [
            { id: 'scene', label: 'Сцена' },
            { id: 'rooms', label: 'Кімнати' },
            { id: 'tokens', label: 'Токени' },
          ]
        : [
            { id: 'mist', label: 'Димка' },
            { id: 'markers', label: 'Мітки' },
            { id: 'sync', label: 'Синк' },
          ];

    if (!tabs.some((t) => t.id === st.gmTab)) st.gmTab = tabs[0].id;
    this.el.gmDockTabs.innerHTML = tabs
      .map((t) => `<button type="button" class="dock-tab ${st.gmTab === t.id ? 'is-active' : ''}" data-tab="${t.id}">${t.label}</button>`)
      .join('');
    this.el.gmDockTabs.querySelectorAll('[data-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        st.gmTab = b.dataset.tab;
        this.renderGmDock();
      });
    });

    const body = this.el.gmDockBody;
    if (st.tier === 'continent' && st.gmTab === 'mist') {
      body.innerHTML = `
        <div class="btn-row">
          <button type="button" class="panel-btn is-jade" id="gmRevealAllSectors">Розвіяти все</button>
          <button type="button" class="panel-btn" id="gmHideAllSectors">Тільки Сектор I</button>
        </div>
        <div class="section-label">Сектори Ковчега</div>
        ${SECTORS.map((s) => {
          const open = !!st.unlockedSectors[s.id];
          return `
            <div class="list-item">
              <span class="color-swatch" style="background:${s.accent}"></span>
              <div class="list-item-main" data-focus-sector="${s.id}">
                <div class="list-item-title">${s.id === 0 ? '0' : s.numeral} · ${esc(s.shortName)}</div>
                <div class="list-item-sub">${esc(s.subtitle)}</div>
              </div>
              <button type="button" class="toggle-chip ${open ? 'is-open' : 'is-mist'}" data-toggle-sector="${s.id}">${open ? 'Відкрито' : 'Димка'}</button>
            </div>
          `;
        }).join('')}
      `;
      body.querySelector('#gmRevealAllSectors').addEventListener('click', () => this.app.setAllSectors(true));
      body.querySelector('#gmHideAllSectors').addEventListener('click', () => this.app.setAllSectors(false));
      body.querySelectorAll('[data-toggle-sector]').forEach((b) => {
        b.addEventListener('click', () => this.app.toggleSectorMist(Number(b.dataset.toggleSector)));
      });
      body.querySelectorAll('[data-focus-sector]').forEach((b) => {
        b.addEventListener('click', () => {
          const sid = Number(b.dataset.focusSector);
          if (sid === 1) this.app.enterRegion(1);
          else this.app.selectSector(sid);
        });
      });
    } else if (st.tier === 'region' && st.gmTab === 'mist') {
      body.innerHTML = `
        <div class="btn-row">
          <button type="button" class="panel-btn is-jade" id="gmRevealAllSz">Відкрити всі</button>
          <button type="button" class="panel-btn" id="gmHideAllSz">Сховати в димку</button>
        </div>
        <div class="section-label">Підзони Карантинних Садів (8)</div>
        ${SECTOR1_SUBZONES.map((sz) => {
          const open = !!st.unlockedSubzones[sz.id];
          return `
            <div class="list-item">
              <div class="list-item-main" data-focus-sz="${sz.id}">
                <div class="list-item-title">${esc(sz.name)}</div>
                <div class="list-item-sub">Швидк. ×${sz.speedMult} · Ризик: ${esc(sz.hazard)}</div>
              </div>
              <button type="button" class="toggle-chip ${open ? 'is-open' : 'is-mist'}" data-toggle-sz="${sz.id}">${open ? 'Відкрито' : 'Димка'}</button>
            </div>
          `;
        }).join('')}
        <div class="divider-line"></div>
        <div class="section-label">Ключові структури</div>
        <div class="btn-row">
          <button type="button" class="panel-btn is-primary" id="gmJumpEden">Едем-Альфа</button>
          <button type="button" class="panel-btn" id="gmJumpHelios">Геліос-04</button>
        </div>
      `;
      body.querySelector('#gmRevealAllSz').addEventListener('click', () => this.app.setAllSubzones(true));
      body.querySelector('#gmHideAllSz').addEventListener('click', () => this.app.setAllSubzones(false));
      body.querySelectorAll('[data-toggle-sz]').forEach((b) => {
        b.addEventListener('click', () => this.app.toggleSubzoneMist(b.dataset.toggleSz));
      });
      body.querySelectorAll('[data-focus-sz]').forEach((b) => {
        b.addEventListener('click', () => {
          const sz = SECTOR1_SUBZONES.find((z) => z.id === b.dataset.focusSz);
          if (sz) this.app.focusRegionPoint(sz.center.x, sz.center.y, 1.35);
        });
      });
      body.querySelector('#gmJumpEden').addEventListener('click', () => this.app.focusRegionPoint(-1.8, 1.4, 2.2));
      body.querySelector('#gmJumpHelios').addEventListener('click', () => this.app.focusRegionPoint(-13.4, -10.2, 2.1));
    } else if (st.gmTab === 'markers') {
      const catOptions = Object.entries(MARKER_CATEGORIES)
        .map(([k, v]) => `<option value="${k}" ${st.markerDraft.category === k ? 'selected' : ''}>${v.glyph} ${esc(v.label)}</option>`)
        .join('');
      const list = st.tier === 'continent' ? st.continentMarkers : st.regionMarkers;
      body.innerHTML = `
        <button type="button" class="panel-btn ${st.tool === 'place_marker' ? 'is-active' : 'is-primary'}" id="gmTogglePlace">
          ${st.tool === 'place_marker' ? '✓ Клікніть по карті для мітки' : '+ Поставити нову мітку'}
        </button>
        <div class="field-group">
          <label for="mkDraftTitle">Назва нової мітки</label>
          <input id="mkDraftTitle" class="field-input" value="${esc(st.markerDraft.title)}" placeholder="Наприклад: Вхід до шлюзу" />
        </div>
        <div class="field-group">
          <label for="mkDraftCat">Категорія</label>
          <select id="mkDraftCat" class="field-select">${catOptions}</select>
        </div>
        <div class="field-group">
          <label for="mkDraftNotes">Нотатки</label>
          <textarea id="mkDraftNotes" class="field-textarea" placeholder="Опис або підказка...">${esc(st.markerDraft.notes)}</textarea>
        </div>
        <label class="inline-check">
          <input type="checkbox" id="mkDraftGmOnly" ${st.markerDraft.gmOnly ? 'checked' : ''} />
          <span>Тільки для Майстра (приховано від гравців)</span>
        </label>
        <div class="divider-line"></div>
        <div class="section-label">Мітки (${list.length})</div>
        ${list.map((m) => {
          const cat = MARKER_CATEGORIES[m.category] || MARKER_CATEGORIES.note;
          return `
            <div class="list-item">
              <span class="color-swatch" style="background:${cat.color}"></span>
              <div class="list-item-main" data-sel-marker="${m.id}">
                <div class="list-item-title">${m.gmOnly ? '🔒 ' : ''}${esc(m.title)}</div>
                <div class="list-item-sub">${esc(cat.label)}</div>
              </div>
              <button type="button" class="toggle-chip" data-del-marker="${m.id}">✕</button>
            </div>
          `;
        }).join('')}
      `;
      body.querySelector('#gmTogglePlace').addEventListener('click', () => {
        this.app.setTool(st.tool === 'place_marker' ? 'pan' : 'place_marker');
      });
      body.querySelector('#mkDraftTitle').addEventListener('input', (e) => { st.markerDraft.title = e.target.value; });
      body.querySelector('#mkDraftCat').addEventListener('change', (e) => { st.markerDraft.category = e.target.value; });
      body.querySelector('#mkDraftNotes').addEventListener('input', (e) => { st.markerDraft.notes = e.target.value; });
      body.querySelector('#mkDraftGmOnly').addEventListener('change', (e) => { st.markerDraft.gmOnly = e.target.checked; });
      body.querySelectorAll('[data-sel-marker]').forEach((b) => {
        b.addEventListener('click', () => this.app.selectMarkerById(b.dataset.selMarker));
      });
      body.querySelectorAll('[data-del-marker]').forEach((b) => {
        b.addEventListener('click', () => this.app.deleteMarkerById(b.dataset.delMarker));
      });
    } else if (st.gmTab === 'sync') {
      body.innerHTML = `
        <div class="mini-stat-row"><span>Кімната:</span><strong>${esc(this.app.sync.roomCode)}</strong></div>
        <div class="mini-stat-row"><span>MQTT:</span><strong style="color:${st.syncOnline ? 'var(--accent-jade)' : 'var(--text-muted)'}">${st.syncOnline ? 'Онлайн' : 'Локально'}</strong></div>
        <div class="divider-line"></div>
        <button type="button" class="panel-btn is-primary" id="gmPullCamera">◎ Притягнути камери гравців</button>
        <button type="button" class="panel-btn is-jade" id="gmPushState">↻ Розіслати стан кімнати</button>
        <div class="divider-line"></div>
        <div class="section-label">Резервна копія стану</div>
        <div class="btn-row">
          <button type="button" class="panel-btn" id="gmExportJson">↓ Експорт JSON</button>
          <button type="button" class="panel-btn" id="gmImportJson">↑ Імпорт JSON</button>
        </div>
        <button type="button" class="panel-btn is-danger" id="gmResetLocal">Скинути до базової карти</button>
      `;
      body.querySelector('#gmPullCamera').addEventListener('click', () => this.app.pullPlayersCamera());
      body.querySelector('#gmPushState').addEventListener('click', () => this.app.broadcastFullState(true));
      body.querySelector('#gmExportJson').addEventListener('click', () => this.app.exportMapJson());
      body.querySelector('#gmImportJson').addEventListener('click', () => document.getElementById('hiddenJsonImport').click());
      body.querySelector('#gmResetLocal').addEventListener('click', () => this.app.resetLocalState());
    } else if (st.tier === 'tabletop' && st.gmTab === 'scene') {
      const bp = st.tabletop.blueprint;
      const structOptions = SECTOR1_STRUCTURES.map(
        (s) => `<option value="${s.id}" ${st.tabletop.structureId === s.id ? 'selected' : ''}>${esc(s.title)}</option>`
      ).join('');
      body.innerHTML = `
        <div class="field-group">
          <label for="ttPresetSelect">Локація (Blueprint із карти)</label>
          <select id="ttPresetSelect" class="field-select">${structOptions}</select>
        </div>
        <div class="mini-stat-row"><span>Архетип:</span><strong>${esc(bp?.archetype || '—')}</strong></div>
        <div class="mini-stat-row"><span>Розмір:</span><strong>${bp?.widthM || 40}×${bp?.heightM || 32} м · ${bp?.floors?.length || 1} ярус.</strong></div>
        <div class="section-label">Сітка</div>
        <div class="btn-row-3">
          <button type="button" class="panel-btn ${st.tabletop.gridType === 'square' ? 'is-active' : ''}" data-tt-grid="square">Квадрати</button>
          <button type="button" class="panel-btn ${st.tabletop.gridType === 'hex' ? 'is-active' : ''}" data-tt-grid="hex">Гекси</button>
          <button type="button" class="panel-btn ${st.tabletop.gridType === 'none' ? 'is-active' : ''}" data-tt-grid="none">Немає</button>
        </div>
        <div class="divider-line"></div>
        <div class="section-label">Власна battlemap-підкладка</div>
        <div class="btn-row">
          <button type="button" class="panel-btn" id="ttUploadBg">↑ Завантажити фото</button>
          <button type="button" class="panel-btn" id="ttClearBg">Blueprint</button>
        </div>
        <button type="button" class="panel-btn is-primary" id="ttSummonParty">◎ Перевести сюди гравців</button>
      `;
      body.querySelector('#ttPresetSelect').addEventListener('change', (e) => {
        const s = SECTOR1_STRUCTURES.find((x) => x.id === e.target.value);
        if (s) this.app.openTabletop(s, true);
      });
      body.querySelectorAll('[data-tt-grid]').forEach((b) => {
        b.addEventListener('click', () => this.app.setTabletopGrid(b.dataset.ttGrid));
      });
      body.querySelector('#ttUploadBg').addEventListener('click', () => document.getElementById('hiddenBgUpload').click());
      body.querySelector('#ttClearBg').addEventListener('click', () => {
        this.app.tabletopEngine.setCustomBackground('');
        this.toast('Повернуто архітектурний Blueprint.');
      });
      body.querySelector('#ttSummonParty').addEventListener('click', () => this.app.summonPlayersToTabletop());
    } else if (st.tier === 'tabletop' && st.gmTab === 'rooms') {
      const fl = getActiveFloor(st.tabletop.blueprint, st.tabletop.activeFloorId);
      const rooms = fl?.rooms || [];
      body.innerHTML = `
        <div class="mini-stat-row"><span>Поточний ярус:</span><strong>${esc(fl?.levelLabel || '—')} (${esc(fl?.elevationM || '0 м')})</strong></div>
        <div class="btn-row">
          <button type="button" class="panel-btn is-jade" id="ttOpenAllRooms">Відкрити все</button>
          <button type="button" class="panel-btn" id="ttLockAllRooms">Сховати в туман</button>
        </div>
        <div class="section-label">Зони / кімнати (${rooms.length})</div>
        ${rooms.map((rm) => {
          const sizeLbl = rm.circle
            ? `Ø ${Math.round(rm.circle.r * 2)} м`
            : rm.poly?.length
              ? `Контур (${rm.poly.length} т.)`
              : `${Math.round(rm.w || 0)}×${Math.round(rm.h || 0)} м`;
          return `
          <div class="list-item">
            <div class="list-item-main">
              <div class="list-item-title">${esc(rm.name)}</div>
              <div class="list-item-sub">${sizeLbl}</div>
            </div>
            <button type="button" class="toggle-chip ${rm.unlocked ? 'is-open' : 'is-mist'}" data-toggle-room="${rm.id}">
              ${rm.unlocked ? 'Видно' : 'Туман'}
            </button>
          </div>
        `;
        }).join('')}
      `;
      body.querySelector('#ttOpenAllRooms').addEventListener('click', () => this.app.setAllTabletopRooms(true));
      body.querySelector('#ttLockAllRooms').addEventListener('click', () => this.app.setAllTabletopRooms(false));
      body.querySelectorAll('[data-toggle-room]').forEach((b) => {
        b.addEventListener('click', () => this.app.toggleTabletopRoom(b.dataset.toggleRoom));
      });
    } else if (st.tier === 'tabletop' && st.gmTab === 'tokens') {
      const bp = st.tabletop.blueprint;
      const tokens = st.tabletop.tokens || [];
      body.innerHTML = `
        <div class="btn-row">
          <button type="button" class="panel-btn is-primary" id="ttAddEnemy">+ Ворог / Фауна</button>
          <button type="button" class="panel-btn is-jade" id="ttSyncChars">↻ Герої з Листа</button>
        </div>
        <div class="section-label">Токени на сцені (${tokens.length})</div>
        ${tokens.map((tk) => {
          const fl = bp?.floors?.find((f) => f.id === tk.floorId);
          return `
          <div class="list-item">
            <span class="color-swatch" style="background:${tk.color}"></span>
            <div class="list-item-main" data-sel-tk="${tk.id}">
              <div class="list-item-title">${esc(tk.name)}</div>
              <div class="list-item-sub">HP ${tk.hp}/${tk.maxHp} · ${tk.kind === 'player' ? 'Гравець' : 'Загроза'}${fl ? ` · ${esc(fl.levelLabel)}` : ''}</div>
            </div>
            <button type="button" class="toggle-chip" data-hp-minus="${tk.id}">−</button>
            <button type="button" class="toggle-chip" data-hp-plus="${tk.id}">+</button>
            <button type="button" class="toggle-chip" data-del-tk="${tk.id}">✕</button>
          </div>
        `;
        }).join('')}
      `;
      body.querySelector('#ttAddEnemy').addEventListener('click', () => this.app.spawnEnemyToken());
      body.querySelector('#ttSyncChars').addEventListener('click', () => this.app.syncTokensFromCharacters(true));
      body.querySelectorAll('[data-sel-tk]').forEach((b) => {
        b.addEventListener('click', () => {
          st.tabletop.selectedTokenId = b.dataset.selTk;
          this.renderInspector();
        });
      });
      body.querySelectorAll('[data-hp-minus]').forEach((b) => {
        b.addEventListener('click', () => this.app.adjustTokenHp(b.dataset.hpMinus, -10));
      });
      body.querySelectorAll('[data-hp-plus]').forEach((b) => {
        b.addEventListener('click', () => this.app.adjustTokenHp(b.dataset.hpPlus, 10));
      });
      body.querySelectorAll('[data-del-tk]').forEach((b) => {
        b.addEventListener('click', () => this.app.deleteToken(b.dataset.delTk));
      });
    }
  }

  renderInspector() {
    const st = this.app.state;
    const sel = st.selected;
    const isGM = st.role === 'gm';

    if (!sel) {
      this.el.inspectorPanel.classList.add('is-hidden');
      return;
    }

    if (sel.type === 'sector') {
      const sec = SECTORS[sel.id];
      if (!sec) return;
      const open = !!st.unlockedSectors[sec.id];
      this.el.inspectorKind.textContent = sec.id === 0 ? 'Центральне Ядро' : `Сектор ${sec.numeral}`;
      this.el.inspectorTitle.textContent = sec.name;
      this.el.inspectorBody.innerHTML = `
        <p class="inspector-desc">${esc(sec.description)}</p>
        <div class="meta-grid">
          <div class="meta-box"><div class="meta-box-k">Маяк</div><div class="meta-box-v">${esc(sec.archangel)}</div></div>
          <div class="meta-box"><div class="meta-box-k">Загроза</div><div class="meta-box-v">${esc(sec.hazard)}</div></div>
          <div class="meta-box"><div class="meta-box-k">Древні руїни</div><div class="meta-box-v">${sec.ruinCount}</div></div>
          <div class="meta-box"><div class="meta-box-k">Статус</div><div class="meta-box-v">${open ? 'Відкрито' : 'У димці'}</div></div>
        </div>
        ${sec.hasRegionMap && (open || isGM) ? `<button type="button" class="panel-btn is-jade" id="insEnterRegion">↳ Увійти в регіон (120×158 км)</button>` : ''}
        ${isGM ? `<button type="button" class="panel-btn" id="insToggleSecMist">${open ? 'Сховати у димку' : 'Розвіяти димку сектора'}</button>` : ''}
      `;
      this.el.inspectorBody.querySelector('#insEnterRegion')?.addEventListener('click', () => this.app.enterRegion(sec.id));
      this.el.inspectorBody.querySelector('#insToggleSecMist')?.addEventListener('click', () => this.app.toggleSectorMist(sec.id));
      this.el.inspectorPanel.classList.remove('is-hidden');
      return;
    }

    if (sel.type === 'structure') {
      const s = SECTOR1_STRUCTURES.find((x) => x.id === sel.id);
      if (!s) return;
      const cat = MARKER_CATEGORIES[s.category] || MARKER_CATEGORIES.note;
      const dispScale = SECTOR1_CONFIG.displayKmScale || 1;
      const dispDiam = (s.radiusKm * 2 * dispScale * 0.64).toFixed(1);
      this.el.inspectorKind.textContent = `${cat.glyph} ${s.subtitle || cat.label}`;
      this.el.inspectorTitle.textContent = s.title;
      this.el.inspectorBody.innerHTML = `
        <p class="inspector-desc">${esc(s.description)}</p>
        <div class="meta-grid">
          <div class="meta-box"><div class="meta-box-k">Масштаб</div><div class="meta-box-v">Ø ${dispDiam} км</div></div>
          <div class="meta-box"><div class="meta-box-k">Інтерʼєр</div><div class="meta-box-v">Blueprint</div></div>
        </div>
        ${isGM && s.gmNotes ? `<div class="meta-box" style="border-color:var(--border-accent);"><div class="meta-box-k" style="color:var(--accent-amber);">Нотатка Майстра</div><div class="inspector-desc" style="font-size:11.5px;margin-top:3px;">${esc(s.gmNotes)}</div></div>` : ''}
        <button type="button" class="panel-btn is-primary" id="insOpenTabletop">⊞ Відкрити Тактичний Стіл</button>
        ${isGM ? `<button type="button" class="panel-btn" id="insMovePartyHere">✦ Перемістити загін сюди</button>` : ''}
      `;
      this.el.inspectorBody.querySelector('#insOpenTabletop').addEventListener('click', () => this.app.openTabletop(s, true));
      this.el.inspectorBody.querySelector('#insMovePartyHere')?.addEventListener('click', () => this.app.movePartyTo(s.x, s.y));
      this.el.inspectorPanel.classList.remove('is-hidden');
      return;
    }

    if (sel.type === 'continent_marker' || sel.type === 'region_marker') {
      const list = sel.type === 'continent_marker' ? st.continentMarkers : st.regionMarkers;
      const m = list.find((x) => x.id === sel.id);
      if (!m) return;
      const cat = MARKER_CATEGORIES[m.category] || MARKER_CATEGORIES.note;
      this.el.inspectorKind.textContent = m.gmOnly ? `🔒 Секретна мітка · ${cat.label}` : cat.label;
      this.el.inspectorTitle.textContent = m.title;
      this.el.inspectorBody.innerHTML = `
        <p class="inspector-desc">${esc(m.notes || 'Опис відсутній.')}</p>
        ${isGM && sel.type === 'region_marker' ? `<button type="button" class="panel-btn is-primary" id="insMarkerTabletop">⊞ Стіл на цій точці</button>` : ''}
        ${isGM ? `<button type="button" class="panel-btn is-danger" id="insDelMarker">Видалити мітку</button>` : ''}
      `;
      this.el.inspectorBody.querySelector('#insMarkerTabletop')?.addEventListener('click', () => {
        this.app.openTabletop({ id: m.id, title: m.title, blueprintType: 'forest_glade' }, true);
      });
      this.el.inspectorBody.querySelector('#insDelMarker')?.addEventListener('click', () => this.app.deleteMarkerById(m.id));
      this.el.inspectorPanel.classList.remove('is-hidden');
      return;
    }

    this.el.inspectorPanel.classList.add('is-hidden');
  }

  renderDiceDrawer() {
    const st = this.app.state;
    const show = st.tier === 'tabletop' && st.diceOpen;
    this.el.diceDrawer.classList.toggle('is-hidden', !show);
    if (!show) return;

    const char = this.app.getActiveCharacter();
    const statId = st.dice.statId || 'combat';
    const info = computeVitruviaPool(char, statId, st.dice.extraMod || 0);
    const last = st.dice.lastRoll;

    this.el.diceDrawerBody.innerHTML = `
      <div class="mini-stat-row">
        <span>Персонаж: <strong>${esc(char?.name || 'Дослідник (базовий пул)')}</strong></span>
        <span>Пул: <strong style="color:var(--accent-jade);">${info.pool} куб.</strong>${info.flatBonus ? ` (+${info.flatBonus})` : ''}</span>
      </div>
      <div class="dice-stats-grid">
        ${VITRUVIA_STATS.map((s) => `
          <button type="button" class="dice-stat-btn ${s.id === statId ? 'is-active' : ''}" data-stat="${s.id}">
            <span>${s.icon} ${s.name}</span>
            <span style="font-family:var(--font-mono);color:var(--accent-amber);">${char?.stats?.[s.id] ?? 2}</span>
          </button>
        `).join('')}
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <div style="display:flex;align-items:center;gap:6px;">
          <span style="font-size:11px;color:var(--text-muted);">Модифікатор:</span>
          <button type="button" class="toggle-chip" id="diceModMinus">−</button>
          <span style="font-family:var(--font-mono);font-size:12px;min-width:26px;text-align:center;">${info.extraMod >= 0 ? `+${info.extraMod}` : info.extraMod}</span>
          <button type="button" class="toggle-chip" id="diceModPlus">+</button>
        </div>
        <button type="button" class="panel-btn is-jade" id="btnRollDice" style="width:auto;padding:0 18px;">Кинути (${info.pool})</button>
      </div>
      <div class="dice-tray-results">
        ${
          last
            ? `
              ${last.dice.map((d) => `
                <div class="die-tile is-${d.mode} is-rolling">
                  ${getCrystalFaceSvg(d.mode)}
                  <span style="font-family:var(--font-mono);font-size:9px;color:var(--text-secondary);">+${d.points}</span>
                </div>
              `).join('')}
              <div style="margin-left:8px;font-family:var(--font-mono);font-size:12px;color:var(--text-primary);">
                Успіхи: <strong style="color:var(--accent-jade);font-size:15px;">${last.total}</strong>
                ${last.crits ? `<span style="color:var(--accent-amber);font-size:10px;display:block;">Крист. ×${last.crits}</span>` : ''}
              </div>
            `
            : `<span style="font-size:11.5px;color:var(--text-muted);">Оберіть характеристику та киньте кристалічні кубики «Вітрувія».</span>`
        }
      </div>
    `;

    this.el.diceDrawerBody.querySelectorAll('[data-stat]').forEach((b) => {
      b.addEventListener('click', () => {
        st.dice.statId = b.dataset.stat;
        this.renderDiceDrawer();
      });
    });
    this.el.diceDrawerBody.querySelector('#diceModMinus').addEventListener('click', () => {
      st.dice.extraMod = Math.max(-5, (st.dice.extraMod || 0) - 1);
      this.renderDiceDrawer();
    });
    this.el.diceDrawerBody.querySelector('#diceModPlus').addEventListener('click', () => {
      st.dice.extraMod = Math.min(8, (st.dice.extraMod || 0) + 1);
      this.renderDiceDrawer();
    });
    this.el.diceDrawerBody.querySelector('#btnRollDice').addEventListener('click', () => {
      this.app.executeDiceRoll();
    });
  }
}
