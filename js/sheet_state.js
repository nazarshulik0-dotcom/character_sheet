/**
 * ВІТРУВІЙ • ЕНТРОПІЯ v3.4
 * Модуль 4: Стан персонажа, сховище та обробники дій (sheet_state.js)
 * Функції:
 *  - Конфігурація системи, глобальний window.state, нормалізація персонажів та треків
 *  - Захищене збереження localStorage (з автоочищенням логів при QuotaExceededError)
 *  - Точкові оновлення ХП, травм, статів і навичок без повного перерендеру сторінки
 *  - Вхід/вихід, перемикання вкладок, сюжетні замки та аудіо-менеджер
 */

(function () {
  'use strict';

  const STORAGE_KEY = 'vitruvium_entropia_v10_sync';
  const IRMINSUL_STORAGE_KEY = 'entropia_irminsul_chronicle';
  const MAP_BASE_URL = 'https://nazarshulik0-dotcom.github.io/entropia_map/';
  const IRMINSUL_SITE_URL = 'https://nazarshulik0-dotcom.github.io/NRI_IRMINSUL/';
  const GM_SECRET_PASSWORD = 'ентропія';
  const DEFAULT_ROOM_CODE = 'entropia-main';
  const DEFAULT_PLAYLISTS = ['Загальний', 'Вавилонія • Ембієнт', 'Дослідження', 'Бій', 'Напруга / Бос'];

  const STATS = [
    { id: 'health',    name: "Здоров'я",    icon: '❤️' },
    { id: 'attention', name: 'Уважність',   icon: '👁️' },
    { id: 'combat',    name: 'Битва',       icon: '💪' },
    { id: 'agility',   name: 'Спритність',  icon: '🦶' },
    { id: 'thinking',  name: 'Мислення',    icon: '🧠' },
    { id: 'social',    name: 'Спілкування', icon: '🎭' }
  ];

  const HP_ROWS = ['Здоровий', 'Травмований', 'Поранений', 'Скалічений', 'При смерті'];

  const BUILTIN_AMBIENTS = [
    { id: 'synth_sector0', title: 'Сектор 0: Комплекс «СІЕЛЬ» (Кібер-дрон)', freq1: 110, freq2: 165, lfo: 0.18, type: 'sine' },
    { id: 'synth_sector1', title: 'Сектор 1: Карантинні Сади (Біолюмінесценція)', freq1: 146.8, freq2: 220, lfo: 0.25, type: 'triangle' },
    { id: 'synth_sector2', title: 'Сектор 2: Іржаві Пустки (Індустріальний гул)', freq1: 73.4, freq2: 110, lfo: 0.12, type: 'sawtooth' },
    { id: 'synth_sector5', title: 'Сектор 5: Примарний Мегаполіс (Ехо мережі)', freq1: 130.8, freq2: 196, lfo: 0.32, type: 'sine' },
    { id: 'synth_sector8', title: 'Сектор 8: Токсичні Джунглі (Пульс Скверни)', freq1: 65.4, freq2: 92.5, lfo: 0.45, type: 'triangle' }
  ];

  window.STORAGE_KEY = STORAGE_KEY;
  window.MAP_BASE_URL = MAP_BASE_URL;
  window.IRMINSUL_SITE_URL = IRMINSUL_SITE_URL;
  window.DEFAULT_PLAYLISTS = DEFAULT_PLAYLISTS;
  window.STATS = STATS;
  window.HP_ROWS = HP_ROWS;
  window.BUILTIN_AMBIENTS = BUILTIN_AMBIENTS;
  window.ENTROPIA_LOCAL_AUDIO_BLOBS = window.ENTROPIA_LOCAL_AUDIO_BLOBS || {};

  let textSyncTimeout = null;
  let webAudioCtx = null;
  let webAudioNodes = [];
  let ytPlayer = null;
  let ytPlayerReady = false;
  let pendingYtVideoId = null;

  /********************************************************************
   * 1. ГЛОБАЛЬНИЙ СТАН ДОДАТКУ
   ********************************************************************/
  window.state = {
    roomCode: DEFAULT_ROOM_CODE,
    firebaseDbUrl: '',
    characters: {},
    deletedChars: {},
    campaignRollLogs: [],
    audioPlaylists: [...DEFAULT_PLAYLISTS],
    audioTracks: [],
    audioState: {
      activeTrackId: null,
      activeTitle: '',
      activeUrl: '',
      activeYtId: '',
      mode: 'none',
      isPlaying: false,
      volume: 0.6,
      broadcastVolume: 0.75,
      crossfadeSec: 2.5,
      updatedAt: 1
    },
    visualSkinState: null,
    narrativeLocks: {
      hideMap: false,
      hideIrminsul: true,
      updatedAt: 1
    },
    irminsulLog: [],
    cloud: {
      status: 'online',
      httpReady: false,
      mqttReady: false,
      brokerIndex: 0,
      lastSyncTime: '',
      cloudModalOpen: false
    },
    session: {
      loggedIn: false,
      role: 'player',
      loginName: '',
      activeCharId: null,
      gmCategory: 'players',
      activeTab: 'all'
    },
    loginForm: {
      role: 'player',
      loginInput: '',
      charNameInput: '',
      gmPasswordInput: '',
      roomInput: DEFAULT_ROOM_CODE,
      errorMsg: ''
    },
    diceRoller: {
      selectedStat: 'health',
      extraDiceMod: 0,
      isRolling: false,
      justRolled: false,
      rollingCount: 0,
      lastRoll: null
    },
    ui: {
      skillFormOpen: false,
      newSkillEffectType: 'active',
      privacyPreviewOpen: false,
      simulateOtherView: true,
      rollLogScope: 'personal',
      mapForceRole: null,
      mapCacheBust: Date.now(),
      mapTall: false,
      irminsulTall: false,
      selectedPlaylistFilter: 'ALL',
      bioDecorEnabled: true,
      gmLockPanelOpen: false
    }
  };

  /********************************************************************
   * 2. БАЗОВІ ХЕЛПЕРИ ТА НОРМАЛІЗАЦІЯ ПЕРСОНАЖА
   ********************************************************************/
  function esc(val) {
    if (val === null || val === undefined) return '';
    return String(val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function extractYoutubeId(url) {
    if (!url) return null;
    const clean = String(url).trim();
    const regExp = /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?|shorts|live)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i;
    const match = clean.match(regExp);
    return match && match[1] ? match[1] : null;
  }

  function calculateCharacterHpNumbers(char) {
    if (!char) return { hp: 100, maxHp: 100 };
    const maxCols = Math.min(6, Math.max(1, Number(char.stats?.health || 1)));
    const maxHp = maxCols * HP_ROWS.length;
    let damagedCount = 0;

    if (Array.isArray(char.hpGrid)) {
      HP_ROWS.forEach((_, rIdx) => {
        const row = char.hpGrid[rIdx];
        if (Array.isArray(row)) {
          for (let c = 0; c < maxCols; c++) {
            if (row[c]) damagedCount++;
          }
        }
      });
    }
    return { hp: Math.max(0, maxHp - damagedCount), maxHp };
  }

  function createBlankCharacter(id, ownerLogin, name, isNpc = false) {
    const stats = {};
    const wounds = {};
    STATS.forEach(s => {
      stats[s.id] = 1;
      wounds[s.id] = [false, false, false, false, false, false];
    });
    const hpGrid = HP_ROWS.map(() => [false, false, false, false, false, false]);

    return {
      id: String(id),
      owner: String(ownerLogin || 'гравець'),
      name: String(name || ownerLogin || 'Персонаж'),
      isNpc: !!isNpc,
      archetype: '',
      avatarUrl: '',
      hp: 5,
      maxHp: 5,
      stats,
      wounds,
      hpGrid,
      skills: [],
      equipment: '',
      backpack: '',
      notes: '',
      inspiration: { count: 0, pendingRequest: false, lastStatus: '' },
      privacy: { hideStats: false, hideHealth: false, hideSkills: false },
      rollLog: [],
      updatedAt: Date.now()
    };
  }

  function normalizeCharacter(raw) {
    const fallbackId = raw?.id || ('char_' + Date.now());
    const base = createBlankCharacter(fallbackId, raw?.owner || 'гравець', raw?.name || 'Безіменний', !!raw?.isNpc);
    if (!raw || typeof raw !== 'object') return base;

    base.name = String(raw.name || base.name);
    base.owner = String(raw.owner || base.owner);
    base.isNpc = !!raw.isNpc;
    base.archetype = String(raw.archetype || '');
    base.avatarUrl = String(raw.avatarUrl || '');
    base.equipment = String(raw.equipment || '');
    base.backpack = String(raw.backpack || '');
    base.notes = String(raw.notes || '');
    base.updatedAt = Number(raw.updatedAt) || 1;

    STATS.forEach(s => {
      const val = Number(raw.stats?.[s.id]);
      base.stats[s.id] = Number.isFinite(val) ? Math.min(6, Math.max(1, Math.round(val))) : 1;
      const wArr = raw.wounds?.[s.id];
      if (Array.isArray(wArr)) {
        base.wounds[s.id] = [0, 1, 2, 3, 4, 5].map(i => !!wArr[i]);
      }
    });

    if (Array.isArray(raw.hpGrid)) {
      base.hpGrid = HP_ROWS.map((_, rIdx) => {
        const row = raw.hpGrid[rIdx];
        return [0, 1, 2, 3, 4, 5].map(cIdx => Array.isArray(row) ? !!row[cIdx] : false);
      });
    }

    const { hp, maxHp } = calculateCharacterHpNumbers(base);
    base.hp = hp;
    base.maxHp = maxHp;

    if (Array.isArray(raw.skills)) {
      base.skills = raw.skills.map((sk, idx) => {
        const effectType = ['passive', 'active', 'none'].includes(sk?.effectType) ? sk.effectType : 'active';
        return {
          id: String(sk?.id || ('sk_' + idx + '_' + Date.now())),
          name: String(sk?.name || 'Навичка'),
          effectType,
          statId: String(sk?.statId || 'any'),
          diceMod: effectType === 'none' ? 0 : (Number.isFinite(Number(sk?.diceMod)) ? Number(sk.diceMod) : 0),
          flatBonus: effectType === 'none' ? 0 : (Number.isFinite(Number(sk?.flatBonus)) ? Number(sk.flatBonus) : 0),
          condition: String(sk?.condition || ''),
          description: String(sk?.description || ''),
          active: effectType === 'passive' ? true : (effectType === 'none' ? false : !!sk?.active),
          hidden: !!sk?.hidden
        };
      });
    }

    if (raw.inspiration && typeof raw.inspiration === 'object') {
      base.inspiration = {
        count: Math.max(0, Number(raw.inspiration.count) || 0),
        pendingRequest: !!raw.inspiration.pendingRequest,
        lastStatus: String(raw.inspiration.lastStatus || '')
      };
    }

    if (raw.privacy && typeof raw.privacy === 'object') {
      base.privacy = {
        hideStats: !!raw.privacy.hideStats,
        hideHealth: !!raw.privacy.hideHealth,
        hideSkills: !!raw.privacy.hideSkills
      };
    }

    if (Array.isArray(raw.rollLog)) {
      base.rollLog = raw.rollLog.filter(Boolean).slice(0, 20);
    }
    return base;
  }

  function normalizeTrack(tr) {
    if (!tr || typeof tr !== 'object') return null;
    const ytId = tr.ytId || (tr.isYoutube ? (extractYoutubeId(tr.url) || tr.url) : extractYoutubeId(tr.url));
    const isYoutube = !!(tr.isYoutube || ytId);
    return {
      id: String(tr.id || ('track_' + Date.now())),
      title: String(tr.title || 'Без назви'),
      url: String(tr.url || ''),
      ytId: ytId ? String(ytId) : '',
      isYoutube,
      isLocalBlob: !!tr.isLocalBlob,
      playlist: String(tr.playlist || 'Загальний')
    };
  }

  function getActiveCharacter() {
    const id = window.state.session.activeCharId;
    if (!id || !window.state.characters[id]) return null;
    window.state.characters[id] = normalizeCharacter(window.state.characters[id]);
    return window.state.characters[id];
  }

  function touchCharacter(char) {
    if (char) char.updatedAt = Date.now();
  }

  function getCurrentHealthStageName(char) {
    let stage = 'Здоровий';
    const maxCols = Number(char?.stats?.health || 1);
    HP_ROWS.forEach((rowName, rIdx) => {
      if ((char?.hpGrid?.[rIdx] || []).slice(0, maxCols).some(Boolean)) stage = rowName;
    });
    return stage;
  }

  function getPersonalRollLogs(char) {
    if (!char) return [];
    const directLogs = Array.isArray(char.rollLog) ? char.rollLog : [];
    const fromCampaign = (window.state.campaignRollLogs || []).filter(item =>
      item && (
        item.charId === char.id ||
        (item.charOwner && item.charOwner === char.owner) ||
        (item.charName && item.charName === char.name)
      )
    );
    const seenIds = new Set();
    const merged = [];
    [...directLogs, ...fromCampaign].forEach(item => {
      if (!item) return;
      const key = item.id || `${item.time}_${item.statName}_${item.totalScore}`;
      if (!seenIds.has(key)) {
        seenIds.add(key);
        merged.push(item);
      }
    });
    return merged.slice(0, 40);
  }

  function isTabHiddenForPlayer(tabId) {
    if (window.state.session.role === 'gm') return false;
    if (tabId === 'map') return !!window.state.narrativeLocks.hideMap;
    if (tabId === 'irminsul') return !!window.state.narrativeLocks.hideIrminsul;
    return false;
  }

  /********************************************************************
   * 3. ЛОКАЛЬНЕ СХОВИЩЕ (ІЗ ЗАХИСТОМ ВІД ПЕРЕПОВНЕННЯ НА ТЕЛЕФОНАХ)
   ********************************************************************/
  function loadDatabase() {
    try {
      const rawIrm = localStorage.getItem(IRMINSUL_STORAGE_KEY);
      if (rawIrm) {
        const parsedIrm = JSON.parse(rawIrm);
        if (Array.isArray(parsedIrm)) window.state.irminsulLog = parsedIrm.slice(0, 120);
      }
    } catch (_) {}

    try {
      const keysToTry = [STORAGE_KEY, 'vitruvium_entropia_v9_cloud', 'vitruvium_entropia_v8_final', 'vitruvium_app_v6_stable'];
      for (const k of keysToTry) {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw);
          if (!parsed || typeof parsed !== 'object') continue;

          if (parsed.roomCode && k === STORAGE_KEY) {
            window.state.roomCode = String(parsed.roomCode).trim().toLowerCase() || DEFAULT_ROOM_CODE;
            window.state.loginForm.roomInput = window.state.roomCode;
          }
          if (parsed.firebaseDbUrl && k === STORAGE_KEY) {
            window.state.firebaseDbUrl = String(parsed.firebaseDbUrl).trim();
          }
          if (typeof parsed.bioDecorEnabled === 'boolean' && k === STORAGE_KEY) {
            window.state.ui.bioDecorEnabled = parsed.bioDecorEnabled;
          }
          if (parsed.visualSkinState && typeof parsed.visualSkinState === 'object' && k === STORAGE_KEY) {
            window.state.visualSkinState = parsed.visualSkinState;
          }
          if (parsed.narrativeLocks && typeof parsed.narrativeLocks === 'object' && k === STORAGE_KEY) {
            if (typeof parsed.narrativeLocks.hideMap === 'boolean') window.state.narrativeLocks.hideMap = parsed.narrativeLocks.hideMap;
            if (typeof parsed.narrativeLocks.hideIrminsul === 'boolean') window.state.narrativeLocks.hideIrminsul = parsed.narrativeLocks.hideIrminsul;
            window.state.narrativeLocks.updatedAt = Number(parsed.narrativeLocks.updatedAt) || 1;
          }
          if (parsed.deletedChars && typeof parsed.deletedChars === 'object') {
            Object.assign(window.state.deletedChars, parsed.deletedChars);
          }
          if (parsed.characters && typeof parsed.characters === 'object') {
            Object.keys(parsed.characters).forEach(id => {
              const c = parsed.characters[id];
              if (c && !window.state.deletedChars[id] && !window.state.characters[id]) {
                window.state.characters[id] = normalizeCharacter(c);
              }
            });
          }
          if (Array.isArray(parsed.campaignRollLogs) && window.state.campaignRollLogs.length === 0) {
            window.state.campaignRollLogs = parsed.campaignRollLogs.filter(Boolean).slice(0, 60);
          }
          if (Array.isArray(parsed.audioPlaylists) && parsed.audioPlaylists.length > 0) {
            window.state.audioPlaylists = Array.from(new Set([...DEFAULT_PLAYLISTS, ...parsed.audioPlaylists.map(String)]));
          }
          if (Array.isArray(parsed.audioTracks) && window.state.audioTracks.length === 0) {
            window.state.audioTracks = parsed.audioTracks.map(normalizeTrack).filter(Boolean);
          }
        } catch (_) {}
      }
    } catch (err) {
      console.warn('[sheet_state] Помилка читання localStorage:', err);
    }
  }

  function saveLocalBackup() {
    const buildPayload = (logLimit) => JSON.stringify({
      roomCode: window.state.roomCode,
      firebaseDbUrl: window.state.firebaseDbUrl,
      bioDecorEnabled: window.state.ui.bioDecorEnabled,
      visualSkinState: window.state.visualSkinState,
      narrativeLocks: window.state.narrativeLocks,
      characters: window.state.characters,
      deletedChars: window.state.deletedChars,
      campaignRollLogs: (window.state.campaignRollLogs || []).slice(0, logLimit),
      audioPlaylists: window.state.audioPlaylists,
      audioTracks: (window.state.audioTracks || []).filter(t => !t.isLocalBlob),
      audioState: window.state.audioState
    });

    try {
      localStorage.setItem(STORAGE_KEY, buildPayload(60));
    } catch (_) {
      // Якщо на телефоні переповнився localStorage — підрізаємо логи і пробуємо ще раз
      try {
        localStorage.setItem(STORAGE_KEY, buildPayload(10));
      } catch (err2) {
        console.warn('[sheet_state] Не вдалося зберегти localStorage:', err2);
      }
    }
  }

  function safeRender() {
    if (typeof window.safeRenderApp === 'function') window.safeRenderApp();
  }

  function syncChar(charId) {
    if (window.NetworkCore && typeof window.NetworkCore.syncCharacter === 'function') {
      window.NetworkCore.syncCharacter(charId);
    } else {
      saveLocalBackup();
    }
  }

  /********************************************************************
   * 4. ВХІД, ВИХІД, НАВІГАЦІЯ ТА СЮЖЕТНІ ЗАМКИ
   ********************************************************************/
  window.toggleBioDecor = function () {
    window.state.ui.bioDecorEnabled = !window.state.ui.bioDecorEnabled;
    if (typeof window.renderBioluminescentOverlay === 'function') {
      window.renderBioluminescentOverlay();
    }
    saveLocalBackup();
    safeRender();
  };

  window.gmToggleNarrativeLock = function (lockKey) {
    if (window.state.session.role !== 'gm') return;
    window.state.diceRoller.justRolled = false;
    window.state.narrativeLocks[lockKey] = !window.state.narrativeLocks[lockKey];
    window.state.narrativeLocks.updatedAt = Date.now();

    try {
      window.IrminsulGateway?.recordEvent('NARRATIVE_VISIBILITY_CHANGE', {
        target: lockKey,
        hiddenFromPlayers: window.state.narrativeLocks[lockKey]
      });
    } catch (_) {}

    if (window.NetworkCore?.syncLocks) window.NetworkCore.syncLocks();
    safeRender();
  };

  window.selectLoginRole = function (role) {
    window.state.loginForm.role = role;
    window.state.loginForm.errorMsg = '';
    safeRender();
  };

  window.handleLoginSubmit = async function (event) {
    if (event) event.preventDefault();
    window.state.diceRoller.justRolled = false;
    const { role } = window.state.loginForm;

    const roomEl = document.getElementById('loginRoomInput');
    const newRoom = (roomEl ? roomEl.value : window.state.loginForm.roomInput).trim().toLowerCase() || DEFAULT_ROOM_CODE;
    const roomChanged = newRoom !== window.state.roomCode;
    window.state.roomCode = newRoom;
    window.state.loginForm.roomInput = newRoom;

    if (roomChanged) {
      saveLocalBackup();
      window.NetworkCore?.startAll();
    }

    if (role === 'gm') {
      const passEl = document.getElementById('gmPasswordInput');
      const pass = (passEl ? passEl.value : window.state.loginForm.gmPasswordInput).trim().toLowerCase();
      if (pass !== GM_SECRET_PASSWORD) {
        window.state.loginForm.errorMsg = 'Невірний пароль Майстра!';
        safeRender();
        return;
      }

      window.state.session.loggedIn = true;
      window.state.session.role = 'gm';
      window.state.session.loginName = 'Майстер (ЕНТРОПІЯ)';
      window.state.session.gmCategory = 'players';
      window.state.session.activeTab = 'all';
      window.state.loginForm.errorMsg = '';

      window.SkinsSyncController?.syncGmRole(true);

      if (window.NetworkCore?.fetchNtfyHistory) {
        await window.NetworkCore.fetchNtfyHistory();
      }
      const playerChars = Object.values(window.state.characters).filter(c => !c.isNpc);
      window.state.session.activeCharId = playerChars.length > 0 ? playerChars[0].id : null;

      try { window.IrminsulGateway?.recordEvent('SESSION_LOGIN', { role: 'gm' }); } catch (_) {}
      window.NetworkCore?.forceSyncNow();
      window.broadcastCharacterToAether?.(window.getCurrentSheetCharacter(), true);
      safeRender();
      return;
    }

    const loginEl = document.getElementById('playerLoginInput');
    const charNameEl = document.getElementById('playerCharNameInput');
    const rawLogin = (loginEl ? loginEl.value : window.state.loginForm.loginInput).trim();
    const rawCharName = (charNameEl ? charNameEl.value : window.state.loginForm.charNameInput).trim();

    if (!rawLogin) {
      window.state.loginForm.errorMsg = 'Введіть ваш логін або позивний!';
      safeRender();
      return;
    }

    if (window.NetworkCore?.fetchNtfyHistory) {
      await window.NetworkCore.fetchNtfyHistory();
    }

    const cleanKey = rawLogin.toLowerCase().replace(/\s+/g, '_');
    const charId = `entropia_player_${cleanKey}`;
    if (window.state.deletedChars[charId]) delete window.state.deletedChars[charId];

    let existingId = window.state.characters[charId] ? charId : null;
    if (!existingId) {
      const found = Object.values(window.state.characters).find(
        c => !c.isNpc && String(c.owner).toLowerCase() === rawLogin.toLowerCase()
      );
      if (found) existingId = found.id;
    }
    const finalCharId = existingId || charId;

    if (!window.state.characters[finalCharId]) {
      window.state.characters[finalCharId] = createBlankCharacter(finalCharId, rawLogin, rawCharName || rawLogin, false);
    } else if (rawCharName) {
      window.state.characters[finalCharId].name = rawCharName;
      touchCharacter(window.state.characters[finalCharId]);
    }

    window.state.session.loggedIn = true;
    window.state.session.role = 'player';
    window.state.session.loginName = rawLogin;
    window.state.session.activeCharId = finalCharId;
    window.state.session.activeTab = 'all';
    window.state.loginForm.errorMsg = '';

    window.SkinsSyncController?.syncGmRole(true);

    try { window.IrminsulGateway?.recordEvent('SESSION_LOGIN', { role: 'player', login: rawLogin }); } catch (_) {}
    syncChar(finalCharId);
    window.broadcastCharacterToAether?.(window.state.characters[finalCharId], false);
    window.syncAudioFromState?.(true);
    safeRender();
  };

  window.handleLogout = function () {
    window.state.diceRoller.justRolled = false;
    window.state.session.loggedIn = false;
    window.state.session.role = 'player';
    window.state.session.activeCharId = null;
    window.state.loginForm.gmPasswordInput = '';
    window.state.loginForm.errorMsg = '';
    window.state.ui.skillFormOpen = false;
    window.state.ui.privacyPreviewOpen = false;
    try {
      localStorage.setItem('entropia_user_role', 'player');
      sessionStorage.setItem('entropia_user_role', 'player');
    } catch (_) {}
    window.SkinsSyncController?.syncGmRole(true);
    safeRender();
  };

  window.switchMainTab = function (tabId) {
    window.state.diceRoller.justRolled = false;
    if (isTabHiddenForPlayer(tabId)) {
      window.state.session.activeTab = 'all';
      safeRender();
      return;
    }
    window.state.session.activeTab = tabId;
    safeRender();

    if (tabId === 'audio' && window.BabylonPlaylistManager?.mount) {
      setTimeout(() => window.BabylonPlaylistManager.mount('babylon-playlist-manager-root'), 50);
    }
    if (tabId === 'map' || tabId === 'aether' || tabId === 'irminsul') {
      setTimeout(() => window.broadcastCharacterToAether?.(window.getCurrentSheetCharacter(), window.isCurrentUserGM?.()), 350);
    }
  };

  window.switchGmCategory = function (cat) {
    window.state.diceRoller.justRolled = false;
    window.state.session.gmCategory = cat;
    const list = Object.values(window.state.characters).filter(c => cat === 'npcs' ? c.isNpc : !c.isNpc);
    window.state.session.activeCharId = list.length > 0 ? list[0].id : null;
    window.broadcastCharacterToAether?.(window.getCurrentSheetCharacter(), true);
    safeRender();
  };

  window.selectCharacterById = function (charId) {
    if (!window.state.characters[charId]) return;
    window.state.diceRoller.justRolled = false;
    window.state.session.activeCharId = charId;
    window.broadcastCharacterToAether?.(window.state.characters[charId], window.isCurrentUserGM?.());
    safeRender();
  };

  window.resetAllLocalData = function () {
    if (!confirm('Очистити локальний кеш цього браузера та перезавантажити дані з хмари?')) return;
    try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
    window.state.characters = {};
    window.state.deletedChars = {};
    window.state.campaignRollLogs = [];
    window.state.session.loggedIn = false;
    window.state.session.activeCharId = null;
    window.SkinsSyncController?.syncGmRole(true);
    window.NetworkCore?.startAll();
    safeRender();
  };

  /********************************************************************
   * 5. ДІЇ З ЛИСТОМ ПЕРСОНАЖА (ТОЧКОВІ ПАТЧІ DOM — БЕЗ ФРИЗІВ)
   ********************************************************************/
  window.changeStat = function (statId, delta) {
    const char = getActiveCharacter();
    if (!char) return;
    window.state.diceRoller.justRolled = false;
    const next = Math.min(6, Math.max(1, Number(char.stats[statId] || 1) + delta));
    char.stats[statId] = next;
    if (statId === 'health') {
      char.hpGrid = char.hpGrid.map(row => row.map((val, cIdx) => (cIdx < next ? val : false)));
    }
    touchCharacter(char);
    try { window.IrminsulGateway?.recordEvent('STAT_CHANGE', { statId, value: next }); } catch (_) {}
    syncChar(char.id);

    if (typeof window.patchWoundsAndStatsDOM === 'function' && window.patchWoundsAndStatsDOM()) return;
    safeRender();
  };

  window.toggleWoundCell = function (statId, cellIndex) {
    const char = getActiveCharacter();
    if (!char) return;
    window.state.diceRoller.justRolled = false;
    char.wounds[statId][cellIndex] = !char.wounds[statId][cellIndex];
    touchCharacter(char);
    try {
      const wCnt = window.EntropiaDiceEngine ? window.EntropiaDiceEngine.getWoundCount(char, statId) : 0;
      const pen = window.EntropiaDiceEngine ? window.EntropiaDiceEngine.getWoundPenalty(char, statId) : 0;
      window.IrminsulGateway?.recordEvent('WOUND_CHANGE', { statId, woundsCount: wCnt, penalty: pen });
    } catch (_) {}
    syncChar(char.id);

    if (typeof window.patchWoundsAndStatsDOM === 'function' && window.patchWoundsAndStatsDOM()) return;
    safeRender();
  };

  window.toggleHpCircle = function (rowIndex, colIndex) {
    const char = getActiveCharacter();
    if (!char) return;
    window.state.diceRoller.justRolled = false;
    if (colIndex >= Number(char.stats.health || 1)) return;
    char.hpGrid[rowIndex][colIndex] = !char.hpGrid[rowIndex][colIndex];
    touchCharacter(char);
    const { hp, maxHp } = calculateCharacterHpNumbers(char);
    try { window.IrminsulGateway?.recordEvent('HP_CHANGE', { hp, maxHp, stage: getCurrentHealthStageName(char) }); } catch (_) {}
    syncChar(char.id);

    if (typeof window.patchWoundsAndStatsDOM === 'function' && window.patchWoundsAndStatsDOM()) return;
    safeRender();
  };

  window.stepHpDamage = function (addDamage = true) {
    const char = getActiveCharacter();
    if (!char) return;
    window.state.diceRoller.justRolled = false;
    const maxCols = Number(char.stats.health || 1);

    let updated = false;
    if (addDamage) {
      outerAdd:
      for (let r = 0; r < HP_ROWS.length; r++) {
        for (let c = 0; c < maxCols; c++) {
          if (!char.hpGrid[r][c]) {
            char.hpGrid[r][c] = true;
            updated = true;
            break outerAdd;
          }
        }
      }
    } else {
      outerHeal:
      for (let r = HP_ROWS.length - 1; r >= 0; r--) {
        for (let c = maxCols - 1; c >= 0; c--) {
          if (char.hpGrid[r][c]) {
            char.hpGrid[r][c] = false;
            updated = true;
            break outerHeal;
          }
        }
      }
    }

    if (!updated) return;
    touchCharacter(char);
    const { hp, maxHp } = calculateCharacterHpNumbers(char);
    try {
      window.IrminsulGateway?.recordEvent(addDamage ? 'HP_DAMAGE' : 'HP_HEAL', {
        hp, maxHp, stage: getCurrentHealthStageName(char)
      });
    } catch (_) {}
    syncChar(char.id);

    if (typeof window.patchWoundsAndStatsDOM === 'function' && window.patchWoundsAndStatsDOM()) return;
    safeRender();
  };

  window.updateTextField = function (field, value) {
    const char = getActiveCharacter();
    if (!char) return;
    window.state.diceRoller.justRolled = false;
    char[field] = value;
    touchCharacter(char);
    saveLocalBackup();
    window.broadcastCharacterToAether?.(char, window.isCurrentUserGM?.());

    if (textSyncTimeout) clearTimeout(textSyncTimeout);
    const targetId = char.id;
    textSyncTimeout = setTimeout(() => syncChar(targetId), 550);
  };

  window.togglePrivacyField = function (field) {
    const char = getActiveCharacter();
    if (!char) return;
    window.state.diceRoller.justRolled = false;
    char.privacy[field] = !char.privacy[field];
    touchCharacter(char);
    syncChar(char.id);
    safeRender();
  };

  window.togglePrivacyPreview = function () {
    window.state.diceRoller.justRolled = false;
    window.state.ui.privacyPreviewOpen = !window.state.ui.privacyPreviewOpen;
    safeRender();
  };

  window.gmModifyInspiration = function (charId, delta) {
    if (window.state.session.role !== 'gm') return;
    const char = window.state.characters[charId];
    if (!char) return;
    window.state.diceRoller.justRolled = false;
    char.inspiration.count = Math.max(0, (char.inspiration.count || 0) + delta);
    touchCharacter(char);
    try { window.IrminsulGateway?.recordEvent('INSPIRATION_GM_MOD', { target: char.name, count: char.inspiration.count }); } catch (_) {}
    syncChar(char.id);
    safeRender();
  };

  window.playerRequestInspiration = function () {
    const char = getActiveCharacter();
    if (!char) return;
    if ((char.inspiration.count || 0) <= 0) {
      alert('У вас немає доступних жетонів Натхнення (🌀). Їх видає Майстер.');
      return;
    }
    window.state.diceRoller.justRolled = false;
    char.inspiration.pendingRequest = true;
    char.inspiration.lastStatus = 'pending';
    touchCharacter(char);
    try { window.IrminsulGateway?.recordEvent('INSPIRATION_REQUEST', { character: char.name }); } catch (_) {}
    syncChar(char.id);
    safeRender();
  };

  window.gmResolveInspiration = function (charId, approve) {
    if (window.state.session.role !== 'gm') return;
    const char = window.state.characters[charId];
    if (!char) return;
    window.state.diceRoller.justRolled = false;
    char.inspiration.pendingRequest = false;
    if (approve && char.inspiration.count > 0) {
      char.inspiration.count -= 1;
      char.inspiration.lastStatus = 'approved';
    } else {
      char.inspiration.lastStatus = 'rejected';
    }
    touchCharacter(char);
    try { window.IrminsulGateway?.recordEvent('INSPIRATION_RESOLVED', { target: char.name, approved: approve }); } catch (_) {}
    syncChar(char.id);
    safeRender();
  };

  window.gmCreateCharacter = function (isNpc = false) {
    const label = isNpc ? 'Введіть імʼя нового приватного НПС Майстра:' : 'Введіть імʼя нового персонажа гравця:';
    const name = prompt(label);
    if (!name || !name.trim()) return;
    window.state.diceRoller.justRolled = false;
    const cleanName = name.trim();
    const id = isNpc ? `entropia_npc_${Date.now()}` : `entropia_player_${cleanName.toLowerCase().replace(/\s+/g, '_')}`;
    if (window.state.deletedChars[id]) delete window.state.deletedChars[id];
    window.state.characters[id] = createBlankCharacter(id, isNpc ? 'GM_NPC' : cleanName, cleanName, isNpc);
    window.state.session.gmCategory = isNpc ? 'npcs' : 'players';
    window.state.session.activeCharId = id;
    syncChar(id);
    safeRender();
  };

  window.gmDeleteCharacter = function (charId) {
    if (window.state.session.role !== 'gm') return;
    const target = window.state.characters[charId];
    if (!target) return;
    if (!confirm(`Ви дійсно хочете видалити лист персонажа «${target.name}» з усіх пристроїв?`)) return;
    window.state.diceRoller.justRolled = false;
    window.state.deletedChars[charId] = Date.now() + 2000;
    delete window.state.characters[charId];
    const remaining = Object.values(window.state.characters).filter(c =>
      window.state.session.gmCategory === 'npcs' ? c.isNpc : !c.isNpc
    );
    window.state.session.activeCharId = remaining.length > 0 ? remaining[0].id : null;
    window.NetworkCore?.syncDeleteCharacter(charId);
    window.broadcastCharacterToAether?.(window.getCurrentSheetCharacter(), true);
    safeRender();
  };

  /********************************************************************
   * 6. НАВИЧКИ, ЖУРНАЛ ТА КАРТА
   ********************************************************************/
  window.toggleSkillForm = function () {
    window.state.diceRoller.justRolled = false;
    window.state.ui.skillFormOpen = !window.state.ui.skillFormOpen;
    if (typeof window.patchSkillsDOM === 'function' && window.patchSkillsDOM()) return;
    safeRender();
  };

  window.setNewSkillEffectType = function (type) {
    window.state.diceRoller.justRolled = false;
    window.state.ui.newSkillEffectType = type;
    if (typeof window.patchSkillsDOM === 'function' && window.patchSkillsDOM()) return;
    safeRender();
  };

  window.addSkillFromForm = function (event) {
    if (event) event.preventDefault();
    const char = getActiveCharacter();
    if (!char) return;
    window.state.diceRoller.justRolled = false;

    const name = document.getElementById('skName')?.value?.trim();
    if (!name) { alert('Введіть назву навички!'); return; }

    const effectType = window.state.ui.newSkillEffectType || 'active';
    const statId = document.getElementById('skStat')?.value || 'any';
    const rawDiceMod = parseInt(document.getElementById('skDiceMod')?.value || '0', 10);
    const rawFlatBonus = parseInt(document.getElementById('skFlatBonus')?.value || '0', 10);
    const diceMod = effectType === 'none' ? 0 : (Number.isFinite(rawDiceMod) ? rawDiceMod : 0);
    const flatBonus = effectType === 'none' ? 0 : (Number.isFinite(rawFlatBonus) ? rawFlatBonus : 0);

    char.skills.push({
      id: 'sk_' + Date.now(),
      name,
      effectType,
      statId: effectType === 'none' ? 'any' : statId,
      diceMod,
      flatBonus,
      condition: document.getElementById('skCondition')?.value?.trim() || '',
      description: document.getElementById('skDesc')?.value?.trim() || '',
      active: effectType === 'passive' ? true : (effectType === 'active'),
      hidden: !!document.getElementById('skHidden')?.checked
    });

    window.state.ui.skillFormOpen = false;
    touchCharacter(char);
    try { window.IrminsulGateway?.recordEvent('SKILL_CREATED', { skillName: name, effectType, diceMod }); } catch (_) {}
    syncChar(char.id);

    if (typeof window.patchSkillsDOM === 'function' && window.patchSkillsDOM()) {
      window.EntropiaDiceEngine?.refreshPoolOnly();
      return;
    }
    safeRender();
  };

  window.toggleSkillActive = function (skillId) {
    const char = getActiveCharacter();
    if (!char) return;
    window.state.diceRoller.justRolled = false;
    const sk = char.skills.find(s => s.id === skillId);
    if (sk && sk.effectType === 'active') {
      sk.active = !sk.active;
      touchCharacter(char);
      syncChar(char.id);
      const patchedSkills = (typeof window.patchSkillsDOM === 'function') && window.patchSkillsDOM();
      const patchedDice = window.EntropiaDiceEngine?.refreshPoolOnly();
      if (!patchedSkills && !patchedDice) safeRender();
    }
  };

  window.toggleSkillHidden = function (skillId) {
    const char = getActiveCharacter();
    if (!char) return;
    window.state.diceRoller.justRolled = false;
    const sk = char.skills.find(s => s.id === skillId);
    if (sk) {
      sk.hidden = !sk.hidden;
      touchCharacter(char);
      syncChar(char.id);
      if (typeof window.patchSkillsDOM === 'function' && window.patchSkillsDOM()) return;
      safeRender();
    }
  };

  window.deleteSkill = function (skillId) {
    const char = getActiveCharacter();
    if (!char) return;
    window.state.diceRoller.justRolled = false;
    char.skills = char.skills.filter(s => s.id !== skillId);
    touchCharacter(char);
    syncChar(char.id);
    if (typeof window.patchSkillsDOM === 'function' && window.patchSkillsDOM()) {
      window.EntropiaDiceEngine?.refreshPoolOnly();
      return;
    }
    safeRender();
  };

  window.setRollLogScope = function (scope) {
    window.state.diceRoller.justRolled = false;
    window.state.ui.rollLogScope = scope;
    const logMount = document.getElementById('roll-log-mount');
    const char = getActiveCharacter();
    if (logMount && char && typeof window.renderRollLogBox === 'function') {
      logMount.innerHTML = window.renderRollLogBox(char);
      return;
    }
    safeRender();
  };

  window.clearRollLogs = function () {
    window.state.diceRoller.justRolled = false;
    const char = getActiveCharacter();
    if (window.state.ui.rollLogScope === 'personal' && char) {
      char.rollLog = [];
      window.state.campaignRollLogs = (window.state.campaignRollLogs || []).filter(item => item.charId !== char.id);
      touchCharacter(char);
      syncChar(char.id);
    } else if (window.state.session.role === 'gm') {
      window.state.campaignRollLogs = [];
      Object.values(window.state.characters).forEach(c => {
        c.rollLog = [];
        touchCharacter(c);
        syncChar(c.id);
      });
    }
    saveLocalBackup();
    const logMount = document.getElementById('roll-log-mount');
    if (logMount && char && typeof window.renderRollLogBox === 'function') {
      logMount.innerHTML = window.renderRollLogBox(char);
      return;
    }
    safeRender();
  };

  window.refreshEntropiaMap = function () {
    window.state.diceRoller.justRolled = false;
    window.state.ui.mapCacheBust = Date.now();
    safeRender();
    setTimeout(() => window.broadcastCharacterToAether?.(window.getCurrentSheetCharacter(), window.isCurrentUserGM?.()), 700);
  };

  window.setMapForceRole = function (roleMode) {
    window.state.diceRoller.justRolled = false;
    window.state.ui.mapForceRole = roleMode;
    window.state.ui.mapCacheBust = Date.now();
    safeRender();
    setTimeout(() => window.broadcastCharacterToAether?.(window.getCurrentSheetCharacter(), window.isCurrentUserGM?.()), 700);
  };

  /********************************************************************
   * 7. БАЗОВИЙ АУДІО-ДВИЖОК (ПЛЕЙЛИСТИ, YOUTUBE, СИНТЕЗ)
   ********************************************************************/
  function stopWebAudioAmbient() {
    webAudioNodes.forEach(n => {
      try { n.stop && n.stop(); } catch (_) {}
      try { n.disconnect && n.disconnect(); } catch (_) {}
    });
    webAudioNodes = [];
  }

  function stopHtml5Audio() {
    const a1 = document.getElementById('globalAudioElement');
    const a2 = document.getElementById('secondaryAudioElement');
    if (a1) { try { a1.pause(); } catch (_) {} }
    if (a2) { try { a2.pause(); } catch (_) {} }
  }

  function stopYoutubeAudio() {
    pendingYtVideoId = null;
    if (ytPlayer && ytPlayerReady && typeof ytPlayer.stopVideo === 'function') {
      try { ytPlayer.stopVideo(); } catch (_) {}
    }
  }

  function startYoutubePlayback(videoId) {
    if (!videoId) return;
    pendingYtVideoId = videoId;
    const volPercent = Math.round(Math.min(1, Math.max(0, Number(window.state.audioState.volume ?? 0.6))) * 100);
    if (typeof window.YT === 'undefined' || typeof window.YT.Player === 'undefined') return;

    if (ytPlayer && ytPlayerReady && typeof ytPlayer.loadVideoById === 'function') {
      try {
        ytPlayer.loadVideoById({ videoId, startSeconds: 0 });
        ytPlayer.setVolume(volPercent);
        ytPlayer.playVideo();
      } catch (_) {}
      return;
    }

    if (!ytPlayer) {
      try {
        ytPlayer = new window.YT.Player('ytPlayerElement', {
          height: '10',
          width: '10',
          videoId,
          playerVars: { autoplay: 1, controls: 0, disablekb: 1, fs: 0, loop: 1, playlist: videoId, playsinline: 1, rel: 0 },
          events: {
            onReady: function (ev) {
              ytPlayerReady = true;
              window.ytPlayer = ytPlayer;
              ev.target.setVolume(volPercent);
              if (window.state.audioState.isPlaying && window.state.audioState.mode === 'youtube' && pendingYtVideoId) {
                ev.target.loadVideoById(pendingYtVideoId);
                ev.target.playVideo();
              }
            },
            onStateChange: function (ev) {
              if (ev.data === window.YT.PlayerState.ENDED && window.state.audioState.isPlaying && window.state.audioState.mode === 'youtube') {
                ev.target.seekTo(0);
                ev.target.playVideo();
              }
            }
          }
        });
        window.ytPlayer = ytPlayer;
      } catch (_) {}
    }
  }

  window.onYouTubeIframeAPIReady = function () {
    if (pendingYtVideoId) startYoutubePlayback(pendingYtVideoId);
  };

  function startWebAudioAmbient(preset) {
    stopWebAudioAmbient();
    stopHtml5Audio();
    stopYoutubeAudio();
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!webAudioCtx) webAudioCtx = new AC();
      if (webAudioCtx.state === 'suspended') webAudioCtx.resume();
      const masterGain = webAudioCtx.createGain();
      masterGain.gain.value = Math.max(0.05, Number(window.state.audioState.volume || 0.6) * 0.25);
      masterGain.connect(webAudioCtx.destination);
      const osc1 = webAudioCtx.createOscillator();
      const osc2 = webAudioCtx.createOscillator();
      const lfo = webAudioCtx.createOscillator();
      const lfoGain = webAudioCtx.createGain();
      const filter = webAudioCtx.createBiquadFilter();
      osc1.type = preset.type || 'sine';
      osc2.type = 'sine';
      osc1.frequency.value = preset.freq1;
      osc2.frequency.value = preset.freq2;
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      lfo.frequency.value = preset.lfo || 0.2;
      lfoGain.gain.value = 180;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(masterGain);
      osc1.start(); osc2.start(); lfo.start();
      webAudioNodes = [osc1, osc2, lfo, lfoGain, filter, masterGain];
    } catch (_) {}
  }

  window.createNewPlaylistFromInput = function () {
    const input = document.getElementById('newPlaylistNameInput');
    const name = input ? input.value.trim() : '';
    if (!name) return;
    if (!window.state.audioPlaylists.includes(name)) window.state.audioPlaylists.push(name);
    window.state.ui.selectedPlaylistFilter = name;
    if (input) input.value = '';
    window.NetworkCore?.syncAudio();
    safeRender();
  };

  window.deletePlaylist = function (playlistName) {
    if (playlistName === 'Загальний') return;
    if (!confirm(`Видалити плейлист «${playlistName}»?`)) return;
    window.state.audioTracks.forEach(t => { if (t.playlist === playlistName) t.playlist = 'Загальний'; });
    window.state.audioPlaylists = window.state.audioPlaylists.filter(p => p !== playlistName);
    if (window.state.ui.selectedPlaylistFilter === playlistName) window.state.ui.selectedPlaylistFilter = 'ALL';
    window.NetworkCore?.syncAudio();
    safeRender();
  };

  window.setPlaylistFilter = function (filterName) {
    window.state.ui.selectedPlaylistFilter = filterName;
    safeRender();
  };

  window.moveTrackToPlaylist = function (trackId, newPlaylist) {
    const tr = window.state.audioTracks.find(t => t.id === trackId);
    if (!tr) return;
    tr.playlist = newPlaylist || 'Загальний';
    window.NetworkCore?.syncAudio();
    safeRender();
  };

  window.playBuiltinAmbient = function (presetId) {
    const preset = BUILTIN_AMBIENTS.find(p => p.id === presetId);
    if (!preset) return;
    window.state.audioState.activeTrackId = preset.id;
    window.state.audioState.activeTitle = preset.title;
    window.state.audioState.activeUrl = '';
    window.state.audioState.activeYtId = '';
    window.state.audioState.mode = 'synth';
    window.state.audioState.isPlaying = true;
    window.state.audioState.updatedAt = Date.now();
    startWebAudioAmbient(preset);
    window.NetworkCore?.syncAudio();
    safeRender();
  };

  window.handleLocalAudioUpload = function (event) {
    const files = event.target?.files;
    if (!files || files.length === 0) return;
    const targetPl = document.getElementById('localUploadPlaylistSelect')?.value ||
      (window.state.ui.selectedPlaylistFilter !== 'ALL' ? window.state.ui.selectedPlaylistFilter : 'Загальний');
    Array.from(files).forEach(file => {
      const id = 'local_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      const blobUrl = URL.createObjectURL(file);
      window.ENTROPIA_LOCAL_AUDIO_BLOBS[id] = blobUrl;
      window.state.audioTracks.unshift({
        id,
        title: file.name.replace(/\.[^/.]+$/, ''),
        url: blobUrl,
        ytId: '',
        isYoutube: false,
        isLocalBlob: true,
        playlist: targetPl
      });
    });
    saveLocalBackup();
    safeRender();
  };

  window.addUrlOrYoutubeTrack = function (event) {
    if (event) event.preventDefault();
    const title = document.getElementById('audioTitleInput')?.value?.trim();
    const rawUrl = document.getElementById('audioUrlInput')?.value?.trim();
    const playlist = document.getElementById('audioPlaylistSelect')?.value || 'Загальний';
    if (!title || !rawUrl) return;
    const ytId = extractYoutubeId(rawUrl);
    const isYoutube = !!ytId;
    if (!window.state.audioPlaylists.includes(playlist)) window.state.audioPlaylists.push(playlist);
    window.state.audioTracks.unshift({
      id: (isYoutube ? 'yt_' : 'track_') + Date.now(),
      title,
      url: rawUrl,
      ytId: ytId || '',
      isYoutube,
      isLocalBlob: false,
      playlist
    });
    window.NetworkCore?.syncAudio();
    safeRender();
  };

  window.playUploadedTrack = function (trackId) {
    if (window.BabylonPlaylistManager?.playTrackById) {
      window.BabylonPlaylistManager.playTrackById(trackId);
      return;
    }
    const tr = window.state.audioTracks.find(t => t.id === trackId);
    if (!tr) return;
    stopWebAudioAmbient(); stopHtml5Audio(); stopYoutubeAudio();
    const ytId = tr.ytId || extractYoutubeId(tr.url);
    if (tr.isYoutube || ytId) {
      window.state.audioState.activeTrackId = tr.id;
      window.state.audioState.activeTitle = tr.title;
      window.state.audioState.activeUrl = tr.url;
      window.state.audioState.activeYtId = ytId;
      window.state.audioState.mode = 'youtube';
      window.state.audioState.isPlaying = true;
      window.state.audioState.updatedAt = Date.now();
      startYoutubePlayback(ytId);
    } else {
      const audioEl = document.getElementById('globalAudioElement');
      const playUrl = window.ENTROPIA_LOCAL_AUDIO_BLOBS[tr.id] || tr.url;
      window.state.audioState.activeTrackId = tr.id;
      window.state.audioState.activeTitle = tr.title;
      window.state.audioState.activeUrl = tr.isLocalBlob ? '' : tr.url;
      window.state.audioState.activeYtId = '';
      window.state.audioState.mode = tr.isLocalBlob ? 'file' : 'url';
      window.state.audioState.isPlaying = true;
      window.state.audioState.updatedAt = Date.now();
      if (audioEl && playUrl) {
        audioEl.src = playUrl;
        audioEl.loop = true;
        audioEl.volume = Number(window.state.audioState.volume || 0.6);
        audioEl.play().catch(() => {});
      }
    }
    window.NetworkCore?.syncAudio();
    safeRender();
  };

  window.stopAllAudio = function () {
    if (window.BabylonPlaylistManager?.stopAll) window.BabylonPlaylistManager.stopAll();
    stopWebAudioAmbient(); stopHtml5Audio(); stopYoutubeAudio();
    window.state.audioState.isPlaying = false;
    window.state.audioState.updatedAt = Date.now();
    window.NetworkCore?.syncAudio();
    safeRender();
  };

  window.changeAudioVolume = function (val) {
    const v = Math.min(1, Math.max(0, Number(val)));
    window.state.audioState.volume = v;
    if (window.BabylonPlaylistManager?.setMasterVolume) window.BabylonPlaylistManager.setMasterVolume(v);
    const audioEl = document.getElementById('globalAudioElement');
    if (audioEl) audioEl.volume = v;
    if (ytPlayer && ytPlayerReady && typeof ytPlayer.setVolume === 'function') {
      try { ytPlayer.setVolume(Math.round(v * 100)); } catch (_) {}
    }
    if (window.state.audioState.isPlaying && window.state.audioState.mode === 'synth') {
      const preset = BUILTIN_AMBIENTS.find(p => p.id === window.state.audioState.activeTrackId);
      if (preset) startWebAudioAmbient(preset);
    }
  };

  window.deleteAudioTrack = function (trackId) {
    window.state.audioTracks = window.state.audioTracks.filter(t => t.id !== trackId);
    if (window.state.audioState.activeTrackId === trackId) {
      window.stopAllAudio();
    } else {
      window.NetworkCore?.syncAudio();
      safeRender();
    }
  };

  window.syncAudioFromState = function (forcePlayGesture = false) {
    if (window.BabylonPlaylistManager?.syncRemoteState) {
      window.BabylonPlaylistManager.syncRemoteState(window.state.audioState, forcePlayGesture);
      return;
    }
    if (!window.state.audioState.isPlaying) {
      stopWebAudioAmbient(); stopHtml5Audio(); stopYoutubeAudio();
      return;
    }
    if (window.state.audioState.mode === 'synth') {
      stopHtml5Audio(); stopYoutubeAudio();
      const preset = BUILTIN_AMBIENTS.find(p => p.id === window.state.audioState.activeTrackId);
      if (preset) startWebAudioAmbient(preset);
    } else if (window.state.audioState.mode === 'youtube' && window.state.audioState.activeYtId) {
      stopWebAudioAmbient(); stopHtml5Audio();
      startYoutubePlayback(window.state.audioState.activeYtId);
    } else if (window.state.audioState.mode === 'url' && window.state.audioState.activeUrl) {
      stopWebAudioAmbient(); stopYoutubeAudio();
      const audioEl = document.getElementById('globalAudioElement');
      if (audioEl) {
        if (audioEl.src !== window.state.audioState.activeUrl) audioEl.src = window.state.audioState.activeUrl;
        audioEl.loop = true;
        audioEl.volume = Number(window.state.audioState.volume || 0.6);
        if (audioEl.paused || forcePlayGesture) audioEl.play().catch(() => {});
      }
    }
  };

  // Експорт базових функцій у глобальний простір для решти модулів
  window.esc = esc;
  window.extractYoutubeId = extractYoutubeId;
  window.calculateCharacterHpNumbers = calculateCharacterHpNumbers;
  window.createBlankCharacter = createBlankCharacter;
  window.normalizeCharacter = normalizeCharacter;
  window.normalizeTrack = normalizeTrack;
  window.loadDatabase = loadDatabase;
  window.saveLocalBackup = saveLocalBackup;
  window.getActiveCharacter = getActiveCharacter;
  window.touchCharacter = touchCharacter;
  window.getCurrentHealthStageName = getCurrentHealthStageName;
  window.getPersonalRollLogs = getPersonalRollLogs;
  window.isTabHiddenForPlayer = isTabHiddenForPlayer;
  window.startYoutubePlayback = startYoutubePlayback;
})();
