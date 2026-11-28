/**
 * ВІТРУВІЙ • ЕНТРОПІЯ v3.4
 * Модуль 3: Комунікаційний хаб та інтеграції (aether_hub.js)
 * Склад:
 *  - EntropiaRustBridge (шлюз під майбутній ./pkg/entropia_sheet_wasm.js)
 *  - AetherLazyLoader (лінивий запуск та вивантаження iframe aether.html)
 *  - SkinsSyncController (живий слот #aether-skin-slot + анти-петля + дебаунс 350мс)
 *  - EntropiaBridge installer (безпечне розширення без перезапису)
 *  - IrminsulGateway + RaphaelAI (хроніка подій для Ірмінсуля та Рафаїла)
 *  - Міст передачі персонажа у «ЕТЕР» та «Карту Ентропії»
 */

(function () {
  'use strict';

  const ARK_SYNC_CHANNEL_NAME = 'entropia_ark_sync_channel';
  const IRMINSUL_CHANNEL_NAME = 'entropia_irminsul_channel';
  const IRMINSUL_STORAGE_KEY = 'entropia_irminsul_chronicle';
  const IRMINSUL_SITE_URL = 'https://nazarshulik0-dotcom.github.io/NRI_IRMINSUL/';

  const DEFAULT_STATS = [
    { id: 'health',    name: "Здоров'я",    icon: '❤️' },
    { id: 'attention', name: 'Уважність',   icon: '👁️' },
    { id: 'combat',    name: 'Битва',       icon: '💪' },
    { id: 'agility',   name: 'Спритність',  icon: '🦶' },
    { id: 'thinking',  name: 'Мислення',    icon: '🧠' },
    { id: 'social',    name: 'Спілкування', icon: '🎭' }
  ];

  // Спільний CLIENT_ID (узгоджений із sync_core.js) та локальне сховище blob-посилань аудіо
  const CLIENT_ID = window.ENTROPIA_CLIENT_ID || ('dev_' + Math.random().toString(36).slice(2, 10));
  window.ENTROPIA_CLIENT_ID = CLIENT_ID;
  window.ENTROPIA_LOCAL_AUDIO_BLOBS = window.ENTROPIA_LOCAL_AUDIO_BLOBS || {};

  const arkSyncChannel = ('BroadcastChannel' in window) ? new BroadcastChannel(ARK_SYNC_CHANNEL_NAME) : null;
  const irminsulChannel = ('BroadcastChannel' in window) ? new BroadcastChannel(IRMINSUL_CHANNEL_NAME) : null;

  function getState() {
    return window.state || null;
  }

  function getStatsList() {
    return (Array.isArray(window.STATS) && window.STATS.length) ? window.STATS : DEFAULT_STATS;
  }

  function safeSaveLocal() {
    if (typeof window.saveLocalBackup === 'function') {
      try { window.saveLocalBackup(); } catch (_) {}
    }
  }

  function safeRender() {
    if (typeof window.safeRenderApp === 'function') {
      try { window.safeRenderApp(); } catch (_) {}
    }
  }

  function calcHpSafe(char) {
    if (typeof window.calculateCharacterHpNumbers === 'function') {
      return window.calculateCharacterHpNumbers(char);
    }
    return { hp: Number(char?.hp ?? 100), maxHp: Number(char?.maxHp ?? 100) };
  }

  function getStageSafe(char) {
    if (typeof window.getCurrentHealthStageName === 'function') {
      return window.getCurrentHealthStageName(char);
    }
    return 'Здоровий';
  }

  function isCurrentUserGM() {
    const st = getState();
    if (!st) return false;
    if (st.session?.loggedIn) return st.session.role === 'gm';
    return st.loginForm?.role === 'gm';
  }

  function getCurrentSheetCharacter() {
    if (typeof window.getActiveCharacter === 'function') {
      const active = window.getActiveCharacter();
      if (active) return active;
    }
    const st = getState();
    const chars = Object.values(st?.characters || {});
    const firstPlayer = chars.find(c => c && !c.isNpc);
    if (firstPlayer) {
      return (typeof window.normalizeCharacter === 'function')
        ? window.normalizeCharacter(firstPlayer)
        : firstPlayer;
    }
    return {
      id: 'char_gm',
      name: st?.session?.loginName || 'Оперативник',
      hp: 100,
      maxHp: 100,
      stats: { health: 4, attention: 4, combat: 4, agility: 4, thinking: 4, social: 4 },
      skills: [],
      avatarUrl: ''
    };
  }

  /********************************************************************
   * 1. ШЛЮЗ RUST/WASM ОПТИМІЗАТОРА ТА ВІЗУАЛІЗАТОРА
   * Контракт: ./pkg/entropia_sheet_wasm.js
   *  - compute_dice_pool(base, wounds, skill_mod, extra_mod)
   *  - roll_vitruvium_batch(dice_count)
   *  - init_bio_canvas(canvas_id)
   *  - update_visualizer_state(hp_ratio)
   ********************************************************************/
  const EntropiaRustBridge = {
    wasmInstance: null,
    isReady: false,
    wasmModulePath: './pkg/entropia_sheet_wasm.js',

    async init() {
      try {
        const mod = await import(this.wasmModulePath);
        if (mod && typeof mod.default === 'function') {
          await mod.default();
        }
        this.wasmInstance = mod;
        this.isReady = true;
        console.log('🦀 [EntropiaRustBridge] Rust/WASM модуль активовано.');
        if (typeof mod.init_bio_canvas === 'function') {
          mod.init_bio_canvas('rust-bio-visualizer-canvas');
        }
      } catch (_) {
        // Тихий JS-фолбек, поки .wasm ще не зібрано в /pkg/
        this.isReady = false;
      }
    },

    computePool(baseStat, woundCount, skillDiceMod, extraMod) {
      if (this.isReady && this.wasmInstance && typeof this.wasmInstance.compute_dice_pool === 'function') {
        try {
          return this.wasmInstance.compute_dice_pool(baseStat, woundCount, skillDiceMod, extraMod);
        } catch (_) {}
      }
      const penalty = Math.floor((Number(woundCount) || 0) / 2);
      return Math.max(0, Number(baseStat || 1) - penalty + Number(skillDiceMod || 0) + Number(extraMod || 0));
    },

    rollDiceBatch(diceCount) {
      if (this.isReady && this.wasmInstance && typeof this.wasmInstance.roll_vitruvium_batch === 'function') {
        try {
          const raw = this.wasmInstance.roll_vitruvium_batch(diceCount);
          if (Array.isArray(raw)) return raw;
        } catch (_) {}
      }
      const faces = [
        { points: 2, mode: 'full' },
        { points: 1, mode: 'half' },
        { points: 1, mode: 'half' },
        { points: 0, mode: 'empty' },
        { points: 0, mode: 'empty' },
        { points: 0, mode: 'empty' }
      ];
      const out = [];
      for (let i = 0; i < diceCount; i++) {
        out.push(faces[Math.floor(Math.random() * faces.length)]);
      }
      return out;
    },

    notifyVisualizerState(char) {
      if (!this.isReady || !this.wasmInstance || !char) return;
      if (typeof this.wasmInstance.update_visualizer_state === 'function') {
        const { hp, maxHp } = calcHpSafe(char);
        const ratio = maxHp > 0 ? hp / maxHp : 1.0;
        try { this.wasmInstance.update_visualizer_state(ratio); } catch (_) {}
      }
    }
  };

  /********************************************************************
   * 2. ЛІНИВИЙ ЗАВАНТАЖУВАЧ «ЕТЕРУ» (НЕ ГРУЗИТЬ IFRAME ДО КЛІКУ)
   ********************************************************************/
  const AetherLazyLoader = (function () {
    let isLoaded = false;

    function ensureLoaded() {
      const iframe = document.getElementById('aether-iframe');
      if (!iframe) return false;
      if (!isLoaded) {
        const targetSrc = iframe.getAttribute('data-src') || 'aether.html';
        iframe.setAttribute('src', targetSrc);
        isLoaded = true;
        iframe.onload = () => {
          setTimeout(() => {
            broadcastCharacterToAether(getCurrentSheetCharacter(), isCurrentUserGM());
            const st = getState();
            if (st?.visualSkinState && iframe.contentWindow) {
              try { iframe.contentWindow.postMessage(st.visualSkinState, '*'); } catch (_) {}
            }
          }, 350);
        };
      }
      return true;
    }

    function updateVisibility() {
      const container = document.getElementById('aether-tab-container');
      const st = getState();
      if (!container || !st) return;

      const shouldShow = !!(st.session?.loggedIn && st.session.activeTab === 'aether');
      if (shouldShow) {
        ensureLoaded();
        container.classList.remove('is-hidden');
      } else {
        container.classList.add('is-hidden');
      }
    }

    function unload() {
      const iframe = document.getElementById('aether-iframe');
      if (iframe) {
        iframe.onload = null;
        iframe.setAttribute('src', 'about:blank');
      }
      isLoaded = false;
      const st = getState();
      if (st?.session && st.session.activeTab === 'aether') {
        st.session.activeTab = 'all';
        safeRender();
      }
    }

    function getLoadedWindow() {
      if (!isLoaded) return null;
      const iframe = document.getElementById('aether-iframe');
      return (iframe && iframe.contentWindow) ? iframe.contentWindow : null;
    }

    return {
      ensureLoaded,
      updateVisibility,
      unload,
      getLoadedWindow,
      isReady: () => isLoaded
    };
  })();

  /********************************************************************
   * 3. КОНТРОЛЕР AETHER_SKINS.JS (ЖИВИЙ СЛОТ + АНТИ-ПЕТЛЯ + ДЕБАУНС)
   ********************************************************************/
  const SkinsSyncController = (function () {
    let lastAppliedGmMode = null;
    let lastSyncedStamp = 0;
    let lastSyncedHash = '';
    let isApplyingRemote = false;
    let cloudDebounceTimer = null;
    let hooksBound = false;

    // Єдиний постійний слот і прихована парковка, щоб #aether-skin-slot завжди існував у DOM
    let parkingEl = null;
    const persistentSlotEl = document.createElement('div');
    persistentSlotEl.id = 'aether-skin-slot';
    persistentSlotEl.className = 'gm-only items-center';

    function ensureParkingInBody() {
      if (!parkingEl && document.body) {
        parkingEl = document.createElement('div');
        parkingEl.id = 'aether-skin-parking';
        parkingEl.style.display = 'none';
        document.body.appendChild(parkingEl);
      }
      if (parkingEl && !persistentSlotEl.parentNode) {
        parkingEl.appendChild(persistentSlotEl);
      }
    }

    function quickHash(obj) {
      try { return JSON.stringify(obj); } catch (_) { return String(Date.now()); }
    }

    // Викликається перед root.innerHTML = ... у safeRenderApp()
    function detachSlotBeforeRender() {
      ensureParkingInBody();
      if (parkingEl && persistentSlotEl.parentNode !== parkingEl) {
        parkingEl.appendChild(persistentSlotEl);
      }
    }

    // Викликається після root.innerHTML = ... — вставляє живий слот у якір шапки
    function reattachSlotAfterRender() {
      ensureParkingInBody();
      const anchor = document.getElementById('aether-skin-anchor');
      if (anchor && anchor.parentNode) {
        anchor.replaceWith(persistentSlotEl);
      }
    }

    // Оновлює GM-доступ ТІЛЬКИ коли роль реально змінилася (без зайвих MutationObserver-циклів)
    function syncGmRole(force = false) {
      const st = getState();
      const isGM = !!(st?.session?.loggedIn && st.session.role === 'gm');
      if (!force && isGM === lastAppliedGmMode) return;
      lastAppliedGmMode = isGM;

      document.body.classList.toggle('gm-mode', isGM);
      if (window.AetherSkins && typeof window.AetherSkins.setGMMode === 'function') {
        try { window.AetherSkins.setGMMode(isGM); } catch (_) {}
      }
    }

    // Відправка скіна від Майстра: локально/iframe одразу, у хмару — з дебаунсом 350 мс
    function broadcastFromGM(skinPayload, pushToCloud = true) {
      if (isApplyingRemote || !skinPayload || typeof skinPayload !== 'object') return;
      const st = getState();
      if (!st) return;

      const skinData = skinPayload.state || skinPayload.skin || skinPayload;
      const hash = quickHash(skinData);
      const stamp = Number(skinPayload.updatedAt) || Date.now();

      if (hash === lastSyncedHash && stamp <= lastSyncedStamp) return;
      lastSyncedHash = hash;
      lastSyncedStamp = stamp;

      const packet = {
        type: 'AETHER_SKIN_FORCE_SYNC',
        senderId: CLIENT_ID,
        state: skinData,
        skin: skinData,
        updatedAt: stamp
      };

      st.visualSkinState = packet;

      const aetherWin = AetherLazyLoader.getLoadedWindow();
      if (aetherWin) {
        try { aetherWin.postMessage(packet, '*'); } catch (_) {}
      }

      if (arkSyncChannel) {
        try { arkSyncChannel.postMessage(packet); } catch (_) {}
      }

      if (pushToCloud && isCurrentUserGM()) {
        if (cloudDebounceTimer) clearTimeout(cloudDebounceTimer);
        cloudDebounceTimer = setTimeout(() => {
          if (window.NetworkCore && typeof window.NetworkCore.syncSkin === 'function') {
            window.NetworkCore.syncSkin();
          } else {
            safeSaveLocal();
          }
        }, 350);
      } else {
        safeSaveLocal();
      }
    }

    // Застосування скіна, який прийшов від Майстра з хмари або сусідньої вкладки
    function applyRemote(syncPacket) {
      if (!syncPacket || typeof syncPacket !== 'object') return;
      if (syncPacket.senderId && syncPacket.senderId === CLIENT_ID) return;

      const st = getState();
      const skinData = syncPacket.state || syncPacket.skin;
      if (!st || !skinData) return;

      const incTime = Number(syncPacket.updatedAt) || Date.now();
      const hash = quickHash(skinData);
      if (incTime <= lastSyncedStamp || hash === lastSyncedHash) return;

      lastSyncedStamp = incTime;
      lastSyncedHash = hash;

      const cleanPacket = {
        type: 'AETHER_SKIN_FORCE_SYNC',
        senderId: syncPacket.senderId || 'remote',
        state: skinData,
        skin: skinData,
        updatedAt: incTime
      };

      st.visualSkinState = cleanPacket;
      safeSaveLocal();

      // Блокуємо onSkinChange на час застосування, щоб уникнути відскоку назад у мережу
      isApplyingRemote = true;
      try {
        if (window.AetherSkins) {
          if (typeof window.AetherSkins.applyRemoteState === 'function') {
            window.AetherSkins.applyRemoteState(skinData, incTime);
          } else if (typeof window.AetherSkins.applyRemoteSkin === 'function') {
            window.AetherSkins.applyRemoteSkin(skinData);
          } else if (typeof window.AetherSkins.importState === 'function') {
            window.AetherSkins.importState(skinData);
          }
        }
      } catch (_) {
      } finally {
        setTimeout(() => { isApplyingRemote = false; }, 120);
      }

      const aetherWin = AetherLazyLoader.getLoadedWindow();
      if (aetherWin) {
        try { aetherWin.postMessage(cleanPacket, '*'); } catch (_) {}
      }
    }

    // Одноразова прив'язка після підключення aether_skins.js
    function bindAfterLoad() {
      ensureParkingInBody();
      if (hooksBound || !window.AetherSkins) return;
      hooksBound = true;

      syncGmRole(true);

      if (typeof window.AetherSkins.onSkinChange === 'function') {
        window.AetherSkins.onSkinChange((skinState, updatedAt) => {
          if (isApplyingRemote) return;
          const isGM = (typeof window.AetherSkins.isCurrentUserGM === 'function')
            ? window.AetherSkins.isCurrentUserGM()
            : isCurrentUserGM();
          if (!isGM) return;

          broadcastFromGM({ state: skinState, updatedAt: Number(updatedAt) || Date.now() }, true);
        });
      }

      // Відновлюємо збережений скін кімнати без зайвого запису в хмару
      const st = getState();
      if (st?.visualSkinState) {
        const saved = st.visualSkinState;
        const sData = saved.state || saved.skin;
        if (sData) {
          lastSyncedStamp = Number(saved.updatedAt) || Date.now();
          lastSyncedHash = quickHash(sData);
          isApplyingRemote = true;
          try {
            if (typeof window.AetherSkins.applyRemoteState === 'function') {
              window.AetherSkins.applyRemoteState(sData, lastSyncedStamp);
            } else if (typeof window.AetherSkins.applyRemoteSkin === 'function') {
              window.AetherSkins.applyRemoteSkin(sData);
            }
          } catch (_) {
          } finally {
            setTimeout(() => { isApplyingRemote = false; }, 120);
          }
        }
      }
    }

    return {
      ensureParkingInBody,
      detachSlotBeforeRender,
      reattachSlotAfterRender,
      syncGmRole,
      broadcastFromGM,
      applyRemote,
      bindAfterLoad
    };
  })();

  /********************************************************************
   * 4. ШЛЮЗ «ІРМІНСУЛЬ» ТА КОНТЕКСТ «РАФАЇЛА»
   ********************************************************************/
  const IrminsulGateway = {
    recordEvent(eventType, details = {}) {
      const st = getState();
      const char = (typeof window.getActiveCharacter === 'function') ? window.getActiveCharacter() : null;
      const entry = {
        id: 'irm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        timestamp: Date.now(),
        time: new Date().toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        roomCode: st?.roomCode || 'entropia-main',
        eventType,
        actorRole: st?.session?.role || 'player',
        actorLogin: st?.session?.loginName || 'Невідомий',
        characterId: char?.id || null,
        characterName: char?.name || null,
        details
      };

      if (st) {
        st.irminsulLog = [entry, ...(st.irminsulLog || [])].slice(0, 120);
        try { localStorage.setItem(IRMINSUL_STORAGE_KEY, JSON.stringify(st.irminsulLog)); } catch (_) {}
      }

      if (irminsulChannel) {
        try { irminsulChannel.postMessage({ type: 'IRMINSUL_EVENT', senderId: CLIENT_ID, entry }); } catch (_) {}
      }
      if (arkSyncChannel) {
        try { arkSyncChannel.postMessage({ type: 'IRMINSUL_EVENT', senderId: CLIENT_ID, entry }); } catch (_) {}
      }
      if (window.NetworkCore && typeof window.NetworkCore.publishIrminsulEvent === 'function') {
        window.NetworkCore.publishIrminsulEvent(entry);
      }

      try {
        window.dispatchEvent(new CustomEvent('entropia:irminsul_event', { detail: entry }));
      } catch (_) {}

      if (Array.isArray(RaphaelAI._listeners)) {
        RaphaelAI._listeners.forEach(fn => {
          try { fn(entry, RaphaelAI.getContext()); } catch (_) {}
        });
      }
      return entry;
    },

    getChronicle() {
      return getState()?.irminsulLog || [];
    },

    openExternalSite() {
      window.open(IRMINSUL_SITE_URL, '_blank', 'noopener,noreferrer');
    }
  };

  const RaphaelAI = {
    _listeners: [],
    onEvent(callback) {
      if (typeof callback === 'function') this._listeners.push(callback);
    },
    getContext() {
      const st = getState();
      const char = (typeof window.getActiveCharacter === 'function') ? window.getActiveCharacter() : null;
      return {
        timestamp: Date.now(),
        roomCode: st?.roomCode || 'entropia-main',
        userRole: st?.session?.role || 'player',
        loginName: st?.session?.loginName || '',
        activeCharacter: char ? buildCharacterBridgeObject(char) : null,
        allCharactersSummary: Object.values(st?.characters || {}).map(c => {
          const { hp, maxHp } = calcHpSafe(c);
          return {
            id: c.id,
            name: c.name,
            isNpc: !!c.isNpc,
            healthStage: getStageSafe(c),
            hp,
            maxHp
          };
        }),
        narrativeLocks: st?.narrativeLocks || {},
        recentRolls: (st?.campaignRollLogs || []).slice(0, 10),
        recentIrminsulEvents: (st?.irminsulLog || []).slice(0, 15)
      };
    }
  };

  /********************************************************************
   * 5. МІСТ ПЕРЕДАЧІ ПЕРСОНАЖА В «ЕТЕР» ТА «КАРТУ ЕНТРОПІЇ»
   ********************************************************************/
  function buildCharacterBridgeObject(char) {
    if (!char) return null;
    const { hp, maxHp } = calcHpSafe(char);
    char.hp = hp;
    char.maxHp = maxHp;

    const diceModifiers = {};
    const statsList = getStatsList();
    const diceEng = window.EntropiaDiceEngine;

    statsList.forEach(st => {
      const penalty = diceEng
        ? diceEng.getWoundPenalty(char, st.id)
        : Math.floor(((char.wounds?.[st.id] || []).filter(Boolean).length) / 2);

      const modObj = diceEng
        ? diceEng.getActiveSkillModifiers(char, st.id)
        : { diceMod: 0, flatBonus: 0 };

      const totalPool = diceEng
        ? diceEng.getDicePool(char, st.id, false)
        : Math.max(0, Number(char.stats?.[st.id] || 1) - penalty + modObj.diceMod);

      diceModifiers[st.id] = {
        base: Number(char.stats?.[st.id] || 1),
        woundPenalty: -penalty,
        skillDiceMod: modObj.diceMod,
        flatBonus: modObj.flatBonus,
        totalMod: modObj.diceMod - penalty,
        totalPool
      };
    });

    return {
      id: char.id || 'char_1',
      owner: char.owner || 'гравець',
      name: char.name || char.callsign || 'Оперативник',
      callsign: char.name || 'Оперативник',
      archetype: char.archetype || '',
      isNpc: !!char.isNpc,
      hp: Number(hp),
      currentHp: Number(hp),
      maxHp: Number(maxHp),
      stats: { ...(char.stats || {}) },
      skills: (char.skills || []).map(sk => ({ ...sk })),
      avatarUrl: char.avatarUrl || '',
      diceModifiers,
      wounds: char.wounds,
      hpGrid: char.hpGrid,
      healthStage: getStageSafe(char),
      inspiration: char.inspiration?.count || 0,
      privacy: char.privacy,
      lastRoll: (char.rollLog && char.rollLog[0]) ? char.rollLog[0] : null,
      updatedAt: char.updatedAt || Date.now()
    };
  }

  function broadcastCharacterToAether(charData, isMaster) {
    const st = getState();
    const rawChar = charData || getCurrentSheetCharacter();
    const gmFlag = (typeof isMaster === 'boolean') ? isMaster : isCurrentUserGM();
    const enriched = buildCharacterBridgeObject(rawChar) || {
      id: rawChar?.id || 'char_1',
      name: rawChar?.name || rawChar?.callsign || 'Оперативник',
      hp: Number(rawChar?.hp ?? rawChar?.currentHp ?? 100),
      maxHp: Number(rawChar?.maxHp ?? 100)
    };

    const payload = {
      type: 'CHARACTER_UPDATE',
      senderId: CLIENT_ID,
      roomCode: st?.roomCode || 'entropia-main',
      role: gmFlag ? 'gm' : 'player',
      character: {
        id: enriched.id || 'char_1',
        name: enriched.name || 'Оперативник',
        hp: Number(enriched.hp ?? 100),
        maxHp: Number(enriched.maxHp ?? 100),
        owner: enriched.owner,
        archetype: enriched.archetype,
        stats: enriched.stats,
        skills: enriched.skills,
        avatarUrl: enriched.avatarUrl || '',
        diceModifiers: enriched.diceModifiers,
        wounds: enriched.wounds,
        hpGrid: enriched.hpGrid,
        healthStage: enriched.healthStage,
        inspiration: enriched.inspiration,
        lastRoll: enriched.lastRoll,
        updatedAt: enriched.updatedAt
      }
    };

    const allCharactersArray = Object.values(st?.characters || {})
      .map(c => buildCharacterBridgeObject(c))
      .filter(Boolean);

    try {
      localStorage.setItem('entropia_active_character', JSON.stringify(payload.character));
      localStorage.setItem('entropia_all_characters', JSON.stringify(allCharactersArray));
      localStorage.setItem('entropia_user_role', payload.role);
      sessionStorage.setItem('entropia_user_role', payload.role);
    } catch (_) {}

    if (arkSyncChannel) {
      try { arkSyncChannel.postMessage(payload); } catch (_) {}
    }

    const aetherWin = AetherLazyLoader.getLoadedWindow();
    if (aetherWin) {
      try { aetherWin.postMessage(payload, '*'); } catch (_) {}
    }

    const mapIframe = document.getElementById('entropiaMapIframe');
    if (mapIframe && mapIframe.contentWindow) {
      try { mapIframe.contentWindow.postMessage(payload, '*'); } catch (_) {}
    }

    EntropiaRustBridge.notifyVisualizerState(rawChar);
  }

  function broadcastCharacterToMap(charOverride) {
    broadcastCharacterToAether(charOverride || getCurrentSheetCharacter(), isCurrentUserGM());
  }

  /********************************************************************
   * 6. ЗАХИЩЕНИЙ МІСТ ENTROPIA BRIDGE (РОЗШИРЕННЯ БЕЗ ПЕРЕЗАПИСУ)
   ********************************************************************/
  function installEntropiaBridgeMethods() {
    const existing = (window.EntropiaBridge && typeof window.EntropiaBridge === 'object')
      ? window.EntropiaBridge
      : {};

    window.EntropiaBridge = Object.assign(existing, {
      isGM: () => isCurrentUserGM(),
      getRole: () => isCurrentUserGM() ? 'gm' : 'player',
      getRoomCode: () => getState()?.roomCode || 'entropia-main',
      getActiveCharacter: () => getCurrentSheetCharacter(),
      getAllCharacters: () => Object.values(getState()?.characters || {}),
      getAudioStore: () => {
        const st = getState();
        return {
          playlists: st?.audioPlaylists || [],
          tracks: st?.audioTracks || [],
          audioState: st?.audioState || {},
          localBlobs: window.ENTROPIA_LOCAL_AUDIO_BLOBS
        };
      },
      syncAudioStore: (newPlaylists, newTracks, newAudioState) => {
        const st = getState();
        if (!st) return;
        if (Array.isArray(newPlaylists)) st.audioPlaylists = newPlaylists;
        if (Array.isArray(newTracks)) st.audioTracks = newTracks;
        if (newAudioState && typeof newAudioState === 'object') {
          st.audioState = { ...st.audioState, ...newAudioState, updatedAt: Date.now() };
        }
        if (window.NetworkCore && typeof window.NetworkCore.syncAudio === 'function') {
          window.NetworkCore.syncAudio();
        }
        safeRender();
      },
      publishMqttCustom: (subTopic, payloadObj, retain = false) => {
        if (window.NetworkCore && typeof window.NetworkCore.publishCustom === 'function') {
          window.NetworkCore.publishCustom(subTopic, payloadObj, retain);
        }
      }
    });
  }

  /********************************************************************
   * 7. ВХІДНІ ПОВІДОМЛЕННЯ (POSTMESSAGE + BROADCAST_CHANNEL БЕЗ ЛУНИ)
   ********************************************************************/
  function handleIncomingBridgeEvent(data, sourceWindow) {
    if (!data || typeof data !== 'object') return;
    if (data.senderId && data.senderId === CLIENT_ID) return;

    const st = getState();

    // Синхронізація скінів між Листом і Етером
    if (data.type === 'AETHER_SKIN_FORCE_SYNC' || data.type === 'AETHER_SKIN_UPDATE') {
      if (isCurrentUserGM()) {
        SkinsSyncController.broadcastFromGM(data, true);
      } else {
        SkinsSyncController.applyRemote(data);
      }
      return;
    }

    // Запит початкового стану від щойно відкритого Етеру або Карти
    if (data.type === 'REQUEST_CHARACTER_SYNC' || data.type === 'ARK_MAP_READY') {
      broadcastCharacterToAether(getCurrentSheetCharacter(), isCurrentUserGM());

      const allCharsPayload = {
        type: 'ALL_CHARACTERS_SYNC',
        senderId: CLIENT_ID,
        roomCode: st?.roomCode || 'entropia-main',
        role: isCurrentUserGM() ? 'gm' : 'player',
        characters: Object.values(st?.characters || {})
          .map(c => buildCharacterBridgeObject(c))
          .filter(Boolean)
      };

      if (sourceWindow && sourceWindow !== window) {
        try { sourceWindow.postMessage(allCharsPayload, '*'); } catch (_) {}
        if (st?.visualSkinState) {
          try { sourceWindow.postMessage(st.visualSkinState, '*'); } catch (_) {}
        }
      } else if (arkSyncChannel) {
        try { arkSyncChannel.postMessage(allCharsPayload); } catch (_) {}
      }
    }
  }

  window.addEventListener('message', (event) => {
    // Відсікаємо власні postMessage, щоб виключити зациклення
    if (event.source === window) return;
    handleIncomingBridgeEvent(event.data, event.source);
  });

  if (arkSyncChannel) {
    arkSyncChannel.onmessage = (event) => {
      handleIncomingBridgeEvent(event.data, null);
    };
  }

  // Експорт модулів та глобальних аліасів
  window.EntropiaRustBridge = EntropiaRustBridge;
  window.AetherLazyLoader = AetherLazyLoader;
  window.SkinsSyncController = SkinsSyncController;
  window.IrminsulGateway = IrminsulGateway;
  window.RaphaelAI = RaphaelAI;
  window.installEntropiaBridgeMethods = installEntropiaBridgeMethods;

  window.isCurrentUserGM = isCurrentUserGM;
  window.getCurrentSheetCharacter = getCurrentSheetCharacter;
  window.buildCharacterBridgeObject = buildCharacterBridgeObject;
  window.broadcastCharacterToAether = broadcastCharacterToAether;
  window.broadcastCharacterToMap = broadcastCharacterToMap;
  window.broadcastSkinStateToAll = SkinsSyncController.broadcastFromGM;
  window.applyIncomingSkinSync = SkinsSyncController.applyRemote;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => SkinsSyncController.ensureParkingInBody());
  } else {
    SkinsSyncController.ensureParkingInBody();
  }
})();