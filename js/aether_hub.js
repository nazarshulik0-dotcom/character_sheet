/**
 * ВІТРУВІЙ • ЕНТРОПІЯ v3.4.1
 * Модуль 3: Комунікаційний хаб та інтеграції (aether_hub.js)
 * Виправлення v3.4.1:
 *  - Компактний пакет скіна (без дублювання state/skin) — вільно проходить у ntfy.sh
 *  - Авто-очікування ініціалізації window.AetherSkins + буфер pendingRemoteSkin
 *  - Імунітет до різниці годинників ПК/телефона для живих оновлень скіна
 *  - Коректна обробка кнопки 📡 GM Sync (forcePush + без блокування локального postMessage)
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
        if (typeof mod.init_bio_canvas === 'function') {
          mod.init_bio_canvas('rust-bio-visualizer-canvas');
        }
      } catch (_) {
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
   * 2. ЛІНИВИЙ ЗАВАНТАЖУВАЧ «ЕТЕРУ»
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
            const liveSkin = SkinsSyncController.getLiveSkinPacket();
            if (liveSkin && iframe.contentWindow) {
              try {
                iframe.contentWindow.postMessage({
                  type: 'AETHER_SKIN_FORCE_SYNC',
                  senderId: CLIENT_ID,
                  state: liveSkin.state,
                  skin: liveSkin.state,
                  updatedAt: liveSkin.updatedAt
                }, '*');
              } catch (_) {}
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
   * 3. КОНТРОЛЕР AETHER_SKINS.JS v3.4.1 (МІЖПРИСТРОЄВИЙ СИНХРОН)
   ********************************************************************/
  const SkinsSyncController = (function () {
    let lastAppliedGmMode = null;
    let lastSyncedStamp = 0;
    let lastSyncedHash = '';
    let isApplyingRemote = false;
    let cloudDebounceTimer = null;
    let hooksBound = false;
    let pendingRemoteSkin = null;
    let bindAttempts = 0;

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

    function extractSkinState(payload) {
      if (!payload || typeof payload !== 'object') return null;
      if (payload.state && typeof payload.state === 'object') return payload.state;
      if (payload.skin && typeof payload.skin === 'object') return payload.skin;
      if (payload.visualSkinState && typeof payload.visualSkinState === 'object') {
        return extractSkinState(payload.visualSkinState);
      }
      // Якщо передали напряму сам об'єкт налаштувань скіна
      if (!payload.type) return payload;
      return null;
    }

    // Отримує актуальний скін (зі state або напряму з движка aether_skins.js)
    function getLiveSkinPacket() {
      const st = getState();
      if (window.AetherSkins) {
        let engineState = null;
        try {
          if (typeof window.AetherSkins.getState === 'function') engineState = window.AetherSkins.getState();
          else if (typeof window.AetherSkins.exportState === 'function') engineState = window.AetherSkins.exportState();
        } catch (_) {}
        if (engineState && typeof engineState === 'object') {
          return {
            state: engineState,
            updatedAt: Math.max(Number(st?.visualSkinState?.updatedAt) || 0, lastSyncedStamp || Date.now())
          };
        }
      }
      if (st?.visualSkinState) {
        const sData = extractSkinState(st.visualSkinState);
        if (sData) {
          return {
            state: sData,
            updatedAt: Number(st.visualSkinState.updatedAt) || Date.now()
          };
        }
      }
      return null;
    }

    function applyToLocalEngine(skinData, stamp) {
      if (!skinData) return false;
      if (!window.AetherSkins) {
        pendingRemoteSkin = { state: skinData, updatedAt: stamp };
        return false;
      }

      isApplyingRemote = true;
      try {
        if (typeof window.AetherSkins.applyRemoteState === 'function') {
          window.AetherSkins.applyRemoteState(skinData, stamp);
        } else if (typeof window.AetherSkins.applyRemoteSkin === 'function') {
          window.AetherSkins.applyRemoteSkin(skinData);
        } else if (typeof window.AetherSkins.importState === 'function') {
          window.AetherSkins.importState(skinData);
        }
        return true;
      } catch (err) {
        console.warn('[SkinsSyncController] Помилка застосування скіна:', err);
        return false;
      } finally {
        setTimeout(() => { isApplyingRemote = false; }, 160);
      }
    }

    function detachSlotBeforeRender() {
      ensureParkingInBody();
      if (parkingEl && persistentSlotEl.parentNode !== parkingEl) {
        parkingEl.appendChild(persistentSlotEl);
      }
    }

    function reattachSlotAfterRender() {
      ensureParkingInBody();
      const anchor = document.getElementById('aether-skin-anchor');
      if (anchor && anchor.parentNode) {
        anchor.replaceWith(persistentSlotEl);
      }
    }

    function syncGmRole(force = false) {
      const st = getState();
      const isGM = !!(st?.session?.loggedIn && st.session.role === 'gm');
      if (!force && isGM === lastAppliedGmMode) return;
      lastAppliedGmMode = isGM;

      document.body.classList.toggle('gm-mode', isGM);
      if (window.AetherSkins && typeof window.AetherSkins.setGMMode === 'function') {
        try { window.AetherSkins.setGMMode(isGM); } catch (_) {}
      }

      // Якщо щойно зайшов гравець — просимо кімнату надіслати актуальний скін
      if (st?.session?.loggedIn && !isGM && window.NetworkCore?.requestSkinFromRoom) {
        setTimeout(() => window.NetworkCore.requestSkinFromRoom(), 400);
      }
    }

    // Відправка скіна від Майстра (локально + iframe + хмара)
    function broadcastFromGM(skinPayload, pushToCloud = true, forcePush = false) {
      if (isApplyingRemote || !skinPayload || typeof skinPayload !== 'object') return;
      const st = getState();
      if (!st) return;

      const skinData = extractSkinState(skinPayload);
      if (!skinData) return;

      const hash = quickHash(skinData);
      const stamp = forcePush ? Date.now() : (Number(skinPayload.updatedAt) || Date.now());

      if (!forcePush && hash === lastSyncedHash && stamp <= lastSyncedStamp) return;
      lastSyncedHash = hash;
      lastSyncedStamp = stamp;

      // Зберігаємо КОМПАКТНИЙ об'єкт без дублювання ключів
      st.visualSkinState = { state: skinData, updatedAt: stamp };

      // У iframe aether.html та BroadcastChannel передаємо обидва аліаси (локально ліміту 4KB немає)
      const localBusPacket = {
        type: 'AETHER_SKIN_FORCE_SYNC',
        senderId: CLIENT_ID,
        state: skinData,
        skin: skinData,
        updatedAt: stamp
      };

      const aetherWin = AetherLazyLoader.getLoadedWindow();
      if (aetherWin) {
        try { aetherWin.postMessage(localBusPacket, '*'); } catch (_) {}
      }

      if (arkSyncChannel) {
        try { arkSyncChannel.postMessage(localBusPacket); } catch (_) {}
      }

      if (pushToCloud && isCurrentUserGM()) {
        if (cloudDebounceTimer) clearTimeout(cloudDebounceTimer);
        if (forcePush) {
          if (window.NetworkCore?.syncSkin) window.NetworkCore.syncSkin(true);
          else safeSaveLocal();
        } else {
          cloudDebounceTimer = setTimeout(() => {
            if (window.NetworkCore?.syncSkin) window.NetworkCore.syncSkin(true);
            else safeSaveLocal();
          }, 300);
        }
      } else {
        safeSaveLocal();
      }
    }

    // Прийом віддаленого скіна з хмари або сусідньої вкладки
    function applyRemote(syncPacket, isHistory = false) {
      if (!syncPacket || typeof syncPacket !== 'object') return false;
      if (syncPacket.senderId && syncPacket.senderId === CLIENT_ID) return false;

      const st = getState();
      const skinData = extractSkinState(syncPacket);
      if (!st || !skinData) return false;

      const incTime = Number(syncPacket.updatedAt) || Date.now();
      const hash = quickHash(skinData);

      // Для історії ntfy дотримуємось хронології; для живого пакета ігноруємо різницю годинників
      if (isHistory) {
        if (incTime <= lastSyncedStamp) return false;
      } else {
        if (hash === lastSyncedHash && incTime <= lastSyncedStamp) return false;
      }

      lastSyncedStamp = Math.max(incTime, isHistory ? incTime : Date.now());
      lastSyncedHash = hash;
      st.visualSkinState = { state: skinData, updatedAt: incTime };
      safeSaveLocal();

      applyToLocalEngine(skinData, incTime);

      const aetherWin = AetherLazyLoader.getLoadedWindow();
      if (aetherWin) {
        try {
          aetherWin.postMessage({
            type: 'AETHER_SKIN_FORCE_SYNC',
            senderId: CLIENT_ID,
            state: skinData,
            skin: skinData,
            updatedAt: incTime
          }, '*');
        } catch (_) {}
      }
      return true;
    }

    // Прив'язка до aether_skins.js із авто-очікуванням готовності скрипту
    function bindAfterLoad() {
      ensureParkingInBody();
      if (hooksBound) return;

      if (!window.AetherSkins) {
        if (bindAttempts < 24) {
          bindAttempts++;
          setTimeout(bindAfterLoad, 250);
        }
        return;
      }

      hooksBound = true;
      syncGmRole(true);

      if (typeof window.AetherSkins.onSkinChange === 'function') {
        window.AetherSkins.onSkinChange((skinState, updatedAt) => {
          if (isApplyingRemote) return;
          // Використовуємо надійну перевірку ролі (наш лист АБО движок)
          const isGM = isCurrentUserGM() ||
            (typeof window.AetherSkins.isCurrentUserGM === 'function' && window.AetherSkins.isCurrentUserGM());
          if (!isGM) return;

          broadcastFromGM({ state: skinState, updatedAt: Number(updatedAt) || Date.now() }, true, false);
        });
      }

      // Якщо віддалений скін прилетів поки aether_skins.js ще вантажився — застосовуємо його зараз
      if (pendingRemoteSkin) {
        const p = pendingRemoteSkin;
        pendingRemoteSkin = null;
        applyToLocalEngine(p.state, p.updatedAt);
        return;
      }

      // Інакше застосовуємо збережений скін кімнати з localStorage
      const st = getState();
      if (st?.visualSkinState) {
        const sData = extractSkinState(st.visualSkinState);
        if (sData) {
          const stamp = Number(st.visualSkinState.updatedAt) || Date.now();
          lastSyncedStamp = stamp;
          lastSyncedHash = quickHash(sData);
          applyToLocalEngine(sData, stamp);
        }
      }
    }

    return {
      ensureParkingInBody,
      detachSlotBeforeRender,
      reattachSlotAfterRender,
      syncGmRole,
      getLiveSkinPacket,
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
      if (window.NetworkCore?.publishIrminsulEvent) {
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
   * 6. ЗАХИЩЕНИЙ МІСТ ENTROPIA BRIDGE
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
        window.NetworkCore?.syncAudio();
        safeRender();
      },
      publishMqttCustom: (subTopic, payloadObj, retain = false) => {
        window.NetworkCore?.publishCustom(subTopic, payloadObj, retain);
      }
    });
  }

  /********************************************************************
   * 7. ВХІДНІ ПОВІДОМЛЕННЯ (ЛОВИМО КНОПКУ 📡 GM SYNC БЕЗ ЛУНИ)
   ********************************************************************/
  function handleIncomingBridgeEvent(data, sourceWindow) {
    if (!data || typeof data !== 'object') return;
    // Єдиний надійний захист від луни — перевірка нашого CLIENT_ID
    if (data.senderId && data.senderId === CLIENT_ID) return;

    const st = getState();

    // Кнопка 📡 GM Sync або подія оновлення скіна від aether_skins.js / aether.html
    if (data.type === 'AETHER_SKIN_FORCE_SYNC' || data.type === 'AETHER_SKIN_UPDATE') {
      if (isCurrentUserGM()) {
        // forcePush = true гарантує відправку навіть якщо пресет той самий
        SkinsSyncController.broadcastFromGM(data, true, true);
      } else {
        SkinsSyncController.applyRemote(data, false);
      }
      return;
    }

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

      const liveSkin = SkinsSyncController.getLiveSkinPacket();

      if (sourceWindow && sourceWindow !== window) {
        try { sourceWindow.postMessage(allCharsPayload, '*'); } catch (_) {}
        if (liveSkin) {
          try {
            sourceWindow.postMessage({
              type: 'AETHER_SKIN_FORCE_SYNC',
              senderId: CLIENT_ID,
              state: liveSkin.state,
              skin: liveSkin.state,
              updatedAt: liveSkin.updatedAt
            }, '*');
          } catch (_) {}
        }
      } else if (arkSyncChannel) {
        try { arkSyncChannel.postMessage(allCharsPayload); } catch (_) {}
      }
    }
  }

  window.addEventListener('message', (event) => {
    // Дозволяємо локальні AETHER_SKIN_* повідомлення від самої студії (без нашого senderId)
    handleIncomingBridgeEvent(event.data, event.source);
  });

  if (arkSyncChannel) {
    arkSyncChannel.onmessage = (event) => {
      handleIncomingBridgeEvent(event.data, null);
    };
  }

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
