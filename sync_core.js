/**
 * ВІТРУВІЙ • ЕНТРОПІЯ v3.4
 * Модуль 2: Автономне мережеве ядро синхронізації (sync_core.js)
 * Функції:
 *  - MQTT (з ротацією 3 брокерів) + ntfy.sh (SSE + історія) + Firebase REST (опціонально)
 *  - Жорсткий захист від петель (senderId === CLIENT_ID + строге порівняння updatedAt >)
 *  - Роздільні мікро-пакети < 3.6 KB (char, roll, locks, skin, audio, babylon_audio, irminsul)
 *  - Таймаути 3 сек (AbortController) і захист від Rate Limit 429
 *  - Автоматичне перепідключення на смартфонах після розблокування екрана
 */

(function () {
  'use strict';

  const DEFAULT_ROOM_CODE = 'entropia-main';
  const STORAGE_KEY = 'vitruvium_entropia_v10_sync';
  const NTFY_MAX_BYTES = 3600;
  const DEFAULT_TIMEOUT_MS = 3000;

  const MQTT_BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt'
  ];

  // Єдиний ідентифікатор цієї вкладки для всіх модулів (sync_core + aether_hub)
  const CLIENT_ID = window.ENTROPIA_CLIENT_ID || ('dev_' + Math.random().toString(36).slice(2, 10));
  window.ENTROPIA_CLIENT_ID = CLIENT_ID;

  let mqttClient = null;
  let mqttConnectTimer = null;
  let mqttReconnectTimer = null;
  let ntfyEventSource = null;
  let firebasePollInterval = null;
  let lastPingReplyAt = 0;
  let lastResumeCheckAt = 0;
  let isStarted = false;

  /********************************************************************
   * 1. ДОПОМІЖНІ ФУНКЦІЇ ТА БЕЗПЕЧНИЙ FETCH ІЗ ТАЙМАУТОМ
   ********************************************************************/
  function getState() {
    return window.state || null;
  }

  function nowTimeLabel() {
    return new Date().toLocaleTimeString('uk-UA', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }

  async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  function getCleanRoomKey() {
    const st = getState();
    return (st?.roomCode || DEFAULT_ROOM_CODE)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_') || 'entropia_main';
  }

  function getCloudTopics() {
    const r = getCleanRoomKey();
    return {
      ntfyTopic:             `vitruvium_entropia_v10_${r}`,
      mqttCharPrefix:        `vitruvium_v10/${r}/chars/`,
      mqttCharWild:          `vitruvium_v10/${r}/chars/+`,
      mqttLocksTopic:        `vitruvium_v10/${r}/locks`,
      mqttSkinTopic:         `vitruvium_v10/${r}/skin`,
      mqttAudioTopic:        `vitruvium_v10/${r}/audio`,
      mqttBabylonAudioTopic: `vitruvium_v10/${r}/babylon_audio`,
      mqttRollTopic:         `vitruvium_v10/${r}/roll`,
      mqttPingTopic:         `vitruvium_v10/${r}/ping`,
      mqttIrminsulTopic:     `vitruvium_v10/${r}/irminsul`
    };
  }

  function safeUpdateBadge() {
    if (typeof window.updateCloudBadgeDOM === 'function') {
      try { window.updateCloudBadgeDOM(); } catch (_) {}
    }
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

  function normalizeCharSafe(raw) {
    if (typeof window.normalizeCharacter === 'function') return window.normalizeCharacter(raw);
    return raw;
  }

  function normalizeTrackSafe(raw) {
    if (typeof window.normalizeTrack === 'function') return window.normalizeTrack(raw);
    return raw;
  }

  function compactCharPacket(char) {
    if (!char) return null;
    let hp = char.hp;
    let maxHp = char.maxHp;
    if (typeof window.calculateCharacterHpNumbers === 'function') {
      const calc = window.calculateCharacterHpNumbers(char);
      hp = calc.hp;
      maxHp = calc.maxHp;
    }
    // Залишаємо лише 3 останні кидки всередині картки, щоб гарантовано влізти в ліміт ntfy.sh
    return {
      ...char,
      hp,
      maxHp,
      rollLog: Array.isArray(char.rollLog) ? char.rollLog.slice(0, 3) : []
    };
  }

  function byteLengthUtf8(str) {
    try {
      return new TextEncoder().encode(str).length;
    } catch (_) {
      return str.length * 2;
    }
  }

  /********************************************************************
   * 2. ПУБЛІКАЦІЯ МІКРО-ПАКЕТІВ (MQTT + РЕЗЕРВНИЙ NTFY.SH)
   ********************************************************************/
  function publishPacket(mqttTopic, packetObj, { retain = false, sendNtfy = true } = {}) {
    const st = getState();
    const payload = {
      ...packetObj,
      senderId: CLIENT_ID,
      sentAt: Date.now()
    };
    const jsonStr = JSON.stringify(payload);

    if (mqttClient && mqttClient.connected && mqttTopic) {
      try {
        mqttClient.publish(mqttTopic, jsonStr, { qos: retain ? 1 : 0, retain });
      } catch (_) {}
    }

    if (sendNtfy && byteLengthUtf8(jsonStr) < NTFY_MAX_BYTES) {
      const { ntfyTopic } = getCloudTopics();
      fetchWithTimeout(`https://ntfy.sh/${ntfyTopic}`, {
        method: 'POST',
        body: jsonStr
      }, DEFAULT_TIMEOUT_MS).then((res) => {
        if (res && res.ok && st?.cloud) {
          st.cloud.httpReady = true;
          st.cloud.lastSyncTime = nowTimeLabel();
          safeUpdateBadge();
        }
      }).catch(() => {});
    }
  }

  /********************************************************************
   * 3. ОБРОБКА ВХІДНИХ ПАКЕТІВ (АНТИ-ПЕТЛЯ + ТОЧКОВІ ПАТЧІ)
   ********************************************************************/
  function applyIncomingPacket(packet, triggerRender = true) {
    const st = getState();
    if (!st || !packet || typeof packet !== 'object') return false;

    // 1. Відсікаємо власні пакети, що повернулися луною
    if (packet.senderId && packet.senderId === CLIENT_ID) return false;

    let changed = false;
    let onlyRollChanged = false;

    // Видалення персонажа
    if (packet.type === 'delete_char' && packet.charId) {
      const delTime = Number(packet.deletedAt) || Date.now();
      st.deletedChars[packet.charId] = Math.max(delTime, Number(st.deletedChars[packet.charId]) || 0);
      if (st.characters[packet.charId]) {
        delete st.characters[packet.charId];
        if (st.session.activeCharId === packet.charId) {
          const rem = Object.values(st.characters).filter(c => !c.isNpc);
          st.session.activeCharId = rem.length > 0 ? rem[0].id : null;
        }
        changed = true;
      }
    }

    // Оновлення одного персонажа (суворе '>' виключає повторний рендер того самого стану)
    if (packet.type === 'char' && packet.char && packet.char.id) {
      const incoming = normalizeCharSafe(packet.char);
      const delTime = Number(st.deletedChars[incoming.id]) || 0;
      if (delTime < incoming.updatedAt) {
        const local = st.characters[incoming.id];
        if (!local || incoming.updatedAt > (Number(local.updatedAt) || 0)) {
          st.characters[incoming.id] = incoming;
          if (st.session.activeCharId === incoming.id && typeof window.broadcastCharacterToAether === 'function') {
            window.broadcastCharacterToAether(incoming, window.isCurrentUserGM?.());
          }
          changed = true;
        }
      }
    }

    // Мікро-пакет одного нового кидка кубиків
    if (packet.type === 'roll' && packet.roll && packet.roll.id) {
      const exists = (st.campaignRollLogs || []).some(r => r && r.id === packet.roll.id);
      if (!exists) {
        st.campaignRollLogs = [packet.roll, ...(st.campaignRollLogs || [])].slice(0, 60);
        if (!changed) onlyRollChanged = true;
        changed = true;
      }
    }

    // Мікро-пакет сюжетних замків
    if ((packet.type === 'locks' || packet.narrativeLocks) && packet.narrativeLocks) {
      const incT = Number(packet.narrativeLocks.updatedAt) || 0;
      const locT = Number(st.narrativeLocks?.updatedAt) || 0;
      if (incT > locT) {
        if (typeof packet.narrativeLocks.hideMap === 'boolean') {
          st.narrativeLocks.hideMap = packet.narrativeLocks.hideMap;
        }
        if (typeof packet.narrativeLocks.hideIrminsul === 'boolean') {
          st.narrativeLocks.hideIrminsul = packet.narrativeLocks.hideIrminsul;
        }
        st.narrativeLocks.updatedAt = incT;
        if (
          st.session.role !== 'gm' &&
          typeof window.isTabHiddenForPlayer === 'function' &&
          window.isTabHiddenForPlayer(st.session.activeTab)
        ) {
          st.session.activeTab = 'all';
        }
        changed = true;
        onlyRollChanged = false;
      }
    }

    // Мікро-пакет візуального скіна ATELIER STUDIO
    if ((packet.type === 'skin' || packet.visualSkinState) && packet.visualSkinState) {
      if (typeof window.applyIncomingSkinSync === 'function') {
        try { window.applyIncomingSkinSync(packet.visualSkinState); } catch (_) {}
      }
    }

    // Мікро-пакет аудіо-пульта (плейлисти + стан плеєра)
    if (packet.type === 'audio' || packet.audioState || Array.isArray(packet.audioTracks)) {
      if (Array.isArray(packet.audioPlaylists)) {
        const merged = new Set([...(st.audioPlaylists || []), ...packet.audioPlaylists.map(String)]);
        if (merged.size !== (st.audioPlaylists || []).length) {
          st.audioPlaylists = Array.from(merged);
          changed = true;
          onlyRollChanged = false;
        }
      }
      if (Array.isArray(packet.audioTracks)) {
        const localById = {};
        (st.audioTracks || []).forEach(t => { localById[t.id] = t; });
        packet.audioTracks.forEach(rawTr => {
          const tr = normalizeTrackSafe(rawTr);
          if (!tr || tr.isLocalBlob) return;
          if (!localById[tr.id] || localById[tr.id].playlist !== tr.playlist) {
            localById[tr.id] = tr;
            changed = true;
            onlyRollChanged = false;
          }
        });
        st.audioTracks = Object.values(localById);
      }
      if (packet.audioState && typeof packet.audioState === 'object') {
        const incTime = Number(packet.audioState.updatedAt) || 0;
        const locTime = Number(st.audioState?.updatedAt) || 0;
        if (incTime > locTime) {
          const myLocalVol = st.audioState.volume;
          st.audioState = { ...packet.audioState, volume: myLocalVol };
          if (typeof window.syncAudioFromState === 'function') {
            try { window.syncAudioFromState(false); } catch (_) {}
          }
          changed = true;
          onlyRollChanged = false;
        }
      }
    }

    // Повний об'єкт (ручний імпорт бекапу або читання з Firebase REST)
    if (packet.deletedChars && typeof packet.deletedChars === 'object') {
      Object.keys(packet.deletedChars).forEach(delId => {
        const dTime = Number(packet.deletedChars[delId]) || 0;
        if (dTime > (Number(st.deletedChars[delId]) || 0)) st.deletedChars[delId] = dTime;
        const loc = st.characters[delId];
        if (loc && (Number(loc.updatedAt) || 0) <= st.deletedChars[delId]) {
          delete st.characters[delId];
          changed = true;
          onlyRollChanged = false;
        }
      });
    }

    if (packet.characters && typeof packet.characters === 'object') {
      Object.keys(packet.characters).forEach(cid => {
        const rawC = packet.characters[cid];
        if (!rawC) return;
        const inc = normalizeCharSafe(rawC);
        const dTime = Number(st.deletedChars[cid]) || 0;
        if (dTime >= inc.updatedAt) return;
        const loc = st.characters[cid];
        if (!loc || inc.updatedAt > (Number(loc.updatedAt) || 0)) {
          st.characters[cid] = inc;
          changed = true;
          onlyRollChanged = false;
        }
      });
    }

    if (Array.isArray(packet.campaignRollLogs)) {
      const seen = new Set((st.campaignRollLogs || []).map(r => r?.id));
      let added = false;
      packet.campaignRollLogs.forEach(r => {
        if (r && r.id && !seen.has(r.id)) {
          seen.add(r.id);
          st.campaignRollLogs.push(r);
          added = true;
        }
      });
      if (added) {
        st.campaignRollLogs.sort((a, b) => String(b.id).localeCompare(String(a.id)));
        st.campaignRollLogs = st.campaignRollLogs.slice(0, 60);
        changed = true;
      }
    }

    // Автовибір першого персонажа для Майстра, якщо ще нічого не обрано
    if (st.session?.loggedIn && st.session.role === 'gm' && !st.session.activeCharId) {
      const list = Object.values(st.characters).filter(c =>
        st.session.gmCategory === 'npcs' ? c.isNpc : !c.isNpc
      );
      if (list.length > 0) {
        st.session.activeCharId = list[0].id;
        changed = true;
        onlyRollChanged = false;
      }
    }

    if (changed) {
      if (st.diceRoller) st.diceRoller.justRolled = false;
      if (st.cloud) st.cloud.lastSyncTime = nowTimeLabel();
      safeSaveLocal();
      safeUpdateBadge();

      if (triggerRender) {
        // Якщо прийшов тільки чужий кидок — патчемо лише журнал, не чіпаючи решту сторінки
        const logMount = document.getElementById('roll-log-mount');
        if (onlyRollChanged && logMount && typeof window.renderRollLogBox === 'function' && typeof window.getActiveCharacter === 'function') {
          const activeChar = window.getActiveCharacter();
          if (activeChar) {
            logMount.innerHTML = window.renderRollLogBox(activeChar);
            return true;
          }
        }
        safeRender();
      }
    }
    return changed;
  }

  /********************************************************************
   * 4. ТОЧКОВІ МЕТОДИ ВІДПРАВКИ ДАНИХ У ХМАРУ
   ********************************************************************/
  function syncCharacter(charId) {
    const st = getState();
    if (!st) return;
    safeSaveLocal();

    const char = st.characters[charId];
    if (!char) return;

    const compact = compactCharPacket(char);
    char.hp = compact.hp;
    char.maxHp = compact.maxHp;

    if (typeof window.broadcastCharacterToAether === 'function') {
      try { window.broadcastCharacterToAether(char, window.isCurrentUserGM?.()); } catch (_) {}
    }

    const { mqttCharPrefix } = getCloudTopics();
    publishPacket(mqttCharPrefix + charId, { type: 'char', char: compact }, { retain: true, sendNtfy: true });

    if (st.firebaseDbUrl) pushCharToFirebaseRest(charId, compact);
  }

  function syncDeleteCharacter(charId) {
    const st = getState();
    if (!st) return;
    safeSaveLocal();

    const { mqttCharPrefix } = getCloudTopics();
    publishPacket(mqttCharPrefix + charId, {
      type: 'delete_char',
      charId,
      deletedAt: st.deletedChars[charId] || Date.now()
    }, { retain: true, sendNtfy: true });

    if (st.firebaseDbUrl) deleteCharFromFirebaseRest(charId);
  }

  function syncRoll(rollRecord) {
    if (!rollRecord) return;
    safeSaveLocal();
    const { mqttRollTopic } = getCloudTopics();
    publishPacket(mqttRollTopic, { type: 'roll', roll: rollRecord }, { retain: false, sendNtfy: true });
  }

  function syncLocks() {
    const st = getState();
    if (!st) return;
    safeSaveLocal();
    const { mqttLocksTopic } = getCloudTopics();
    publishPacket(mqttLocksTopic, { type: 'locks', narrativeLocks: st.narrativeLocks }, { retain: true, sendNtfy: true });
  }

  function syncSkin() {
    const st = getState();
    if (!st || !st.visualSkinState) return;
    safeSaveLocal();
    const { mqttSkinTopic } = getCloudTopics();
    publishPacket(mqttSkinTopic, { type: 'skin', visualSkinState: st.visualSkinState }, { retain: true, sendNtfy: true });
    if (st.firebaseDbUrl) pushSkinStateToFirebaseRest(st.visualSkinState);
  }

  function syncAudio() {
    const st = getState();
    if (!st) return;
    safeSaveLocal();
    const { mqttAudioTopic } = getCloudTopics();
    publishPacket(mqttAudioTopic, {
      type: 'audio',
      audioPlaylists: st.audioPlaylists || [],
      audioTracks: (st.audioTracks || []).filter(t => !t.isLocalBlob).slice(0, 30),
      audioState: st.audioState
    }, { retain: true, sendNtfy: true });
  }

  function publishCustom(subTopic, payloadObj, retain = false) {
    const r = getCleanRoomKey();
    publishPacket(`vitruvium_v10/${r}/${subTopic}`, payloadObj, { retain, sendNtfy: false });
  }

  function publishIrminsulEvent(entry) {
    if (!mqttClient || !mqttClient.connected || !entry) return;
    const { mqttIrminsulTopic } = getCloudTopics();
    try {
      mqttClient.publish(mqttIrminsulTopic, JSON.stringify({ ...entry, senderId: CLIENT_ID }), { qos: 0, retain: false });
    } catch (_) {}
  }

  // Відповідь на ping із 6-секундним кулдауном (тільки через MQTT, без спаму в ntfy.sh)
  function handleIncomingPing() {
    const st = getState();
    if (!st) return;
    const now = Date.now();
    if (now - lastPingReplyAt < 6000) return;
    lastPingReplyAt = now;

    const jitter = 200 + Math.floor(Math.random() * 600);
    setTimeout(() => {
      if (!mqttClient || !mqttClient.connected) return;
      const t = getCloudTopics();
      Object.values(st.characters || {}).forEach(c => {
        publishPacket(t.mqttCharPrefix + c.id, { type: 'char', char: compactCharPacket(c) }, { retain: true, sendNtfy: false });
      });
      publishPacket(t.mqttLocksTopic, { type: 'locks', narrativeLocks: st.narrativeLocks }, { retain: true, sendNtfy: false });
      if (st.visualSkinState) {
        publishPacket(t.mqttSkinTopic, { type: 'skin', visualSkinState: st.visualSkinState }, { retain: true, sendNtfy: false });
      }
      if (st.audioState?.isPlaying) {
        publishPacket(t.mqttAudioTopic, {
          type: 'audio',
          audioPlaylists: st.audioPlaylists || [],
          audioTracks: (st.audioTracks || []).filter(tr => !tr.isLocalBlob).slice(0, 30),
          audioState: st.audioState
        }, { retain: true, sendNtfy: false });
      }
    }, jitter);
  }

  /********************************************************************
   * 5. NTFY.SH (ІСТОРІЯ ТА SSE-ПОТІК)
   ********************************************************************/
  async function fetchNtfyHistory() {
    const st = getState();
    const { ntfyTopic } = getCloudTopics();
    try {
      const res = await fetchWithTimeout(`https://ntfy.sh/${ntfyTopic}/json?poll=1&since=12h`, {}, DEFAULT_TIMEOUT_MS);
      if (!res || !res.ok) return;
      if (st?.cloud) st.cloud.httpReady = true;
      safeUpdateBadge();

      const text = await res.text();
      if (!text) return;

      let anyChanged = false;
      const lines = text.trim().split('\n');
      for (const line of lines) {
        if (!line) continue;
        try {
          const wrapper = JSON.parse(line);
          if (wrapper && wrapper.event === 'message' && wrapper.message) {
            const inner = JSON.parse(wrapper.message);
            if (applyIncomingPacket(inner, false)) anyChanged = true;
          }
        } catch (_) {}
      }
      if (anyChanged) safeRender();
    } catch (_) {
      // Таймаут або офлайн — тихо працюємо далі
    }
  }

  function initNtfyStream() {
    const st = getState();
    if (ntfyEventSource) {
      try { ntfyEventSource.close(); } catch (_) {}
      ntfyEventSource = null;
    }
    if (typeof EventSource === 'undefined') return;

    const { ntfyTopic } = getCloudTopics();
    try {
      ntfyEventSource = new EventSource(`https://ntfy.sh/${ntfyTopic}/sse`);
      ntfyEventSource.onopen = () => {
        if (st?.cloud) st.cloud.httpReady = true;
        safeUpdateBadge();
      };
      ntfyEventSource.onmessage = (event) => {
        try {
          const wrapper = JSON.parse(event.data);
          if (wrapper && wrapper.event === 'message' && wrapper.message) {
            const packet = JSON.parse(wrapper.message);
            if (!packet || packet.senderId === CLIENT_ID) return;
            if (packet.type === 'ping') {
              handleIncomingPing();
              return;
            }
            applyIncomingPacket(packet, true);
          }
        } catch (_) {}
      };
    } catch (_) {}
  }

  /********************************************************************
   * 6. MQTT ІЗ РОТАЦІЄЮ БРОКЕРІВ ТА АВТО-РЕКОНЕКТОМ
   ********************************************************************/
  function scheduleMqttReconnect() {
    const st = getState();
    if (mqttConnectTimer) clearTimeout(mqttConnectTimer);
    if (mqttReconnectTimer) clearTimeout(mqttReconnectTimer);

    if (st?.cloud) {
      st.cloud.mqttReady = false;
      st.cloud.brokerIndex = ((st.cloud.brokerIndex || 0) + 1) % MQTT_BROKERS.length;
    }
    safeUpdateBadge();

    mqttReconnectTimer = setTimeout(() => {
      if (document.visibilityState === 'hidden') return;
      if (!mqttClient || !mqttClient.connected) initMqtt();
    }, 3500);
  }

  function initMqtt() {
    const st = getState();
    if (typeof window.mqtt === 'undefined' || !st) return;

    if (mqttConnectTimer) clearTimeout(mqttConnectTimer);
    if (mqttReconnectTimer) clearTimeout(mqttReconnectTimer);
    if (mqttClient) {
      try {
        mqttClient.removeAllListeners();
        mqttClient.end(true);
      } catch (_) {}
      mqttClient = null;
    }

    const idx = (st.cloud?.brokerIndex || 0) % MQTT_BROKERS.length;
    const brokerUrl = MQTT_BROKERS[idx];

    try {
      mqttClient = window.mqtt.connect(brokerUrl, {
        clientId: 'vitruv34_' + CLIENT_ID + '_' + Math.floor(Math.random() * 9999),
        protocolVersion: 4,
        clean: true,
        connectTimeout: 4500,
        keepalive: 30,
        reconnectPeriod: 0
      });
    } catch (_) {
      scheduleMqttReconnect();
      return;
    }

    mqttConnectTimer = setTimeout(() => {
      if (!mqttClient || !mqttClient.connected) scheduleMqttReconnect();
    }, 5000);

    mqttClient.on('connect', () => {
      if (mqttConnectTimer) clearTimeout(mqttConnectTimer);
      if (st.cloud) st.cloud.mqttReady = true;
      safeUpdateBadge();

      const t = getCloudTopics();
      mqttClient.subscribe([
        t.mqttCharWild,
        t.mqttLocksTopic,
        t.mqttSkinTopic,
        t.mqttAudioTopic,
        t.mqttBabylonAudioTopic,
        t.mqttRollTopic,
        t.mqttPingTopic,
        t.mqttIrminsulTopic
      ], { qos: 0 }, (err) => {
        if (!err) {
          publishPacket(t.mqttPingTopic, { type: 'ping' }, { retain: false, sendNtfy: false });
        }
      });
    });

    mqttClient.on('message', (topic, buf) => {
      try {
        const packet = JSON.parse(buf.toString());
        if (!packet || packet.senderId === CLIENT_ID) return;

        // Хроніка Ірмінсуля
        if (topic.endsWith('/irminsul')) {
          if (packet.id && !(st.irminsulLog || []).some(e => e.id === packet.id)) {
            st.irminsulLog = [packet, ...(st.irminsulLog || [])].slice(0, 120);
          }
          return;
        }

        // Команди мікшера Вавилонії (гучність трансляції, SFX-педи, ембієнт)
        if (topic.endsWith('/babylon_audio')) {
          if (packet.type === 'BABYLON_AUDIO_SYNC' && window.BabylonPlaylistManager) {
            if (!window.isCurrentUserGM?.() && packet.audioState) {
              window.BabylonPlaylistManager.syncRemoteState(packet.audioState, false);
            }
          }
          return;
        }

        if (packet.type === 'ping') {
          handleIncomingPing();
          return;
        }

        applyIncomingPacket(packet, true);
      } catch (_) {}
    });

    mqttClient.on('error', () => scheduleMqttReconnect());
    mqttClient.on('close', () => scheduleMqttReconnect());
  }

  /********************************************************************
   * 7. FIREBASE REALTIME DATABASE REST (ОПЦІОНАЛЬНА СТРАХОВКА)
   ********************************************************************/
  async function pushCharToFirebaseRest(charId, charObj) {
    const st = getState();
    if (!st?.firebaseDbUrl) return;
    try {
      const cleanUrl = st.firebaseDbUrl.replace(/\/+$/, '');
      const r = getCleanRoomKey();
      await fetchWithTimeout(`${cleanUrl}/vitruvium_${r}/characters/${encodeURIComponent(charId)}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(charObj)
      }, DEFAULT_TIMEOUT_MS);
    } catch (_) {}
  }

  async function deleteCharFromFirebaseRest(charId) {
    const st = getState();
    if (!st?.firebaseDbUrl) return;
    try {
      const cleanUrl = st.firebaseDbUrl.replace(/\/+$/, '');
      const r = getCleanRoomKey();
      await fetchWithTimeout(`${cleanUrl}/vitruvium_${r}/characters/${encodeURIComponent(charId)}.json`, {
        method: 'DELETE'
      }, DEFAULT_TIMEOUT_MS);
    } catch (_) {}
  }

  async function pushSkinStateToFirebaseRest(skinPacket) {
    const st = getState();
    if (!st?.firebaseDbUrl || !skinPacket) return;
    try {
      const cleanUrl = st.firebaseDbUrl.replace(/\/+$/, '');
      const skinData = skinPacket.state || skinPacket.skin || skinPacket;
      const updatedAt = Number(skinPacket.updatedAt) || Date.now();
      await fetchWithTimeout(`${cleanUrl}/entropia_session/visual_skin_state.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: skinData, updatedAt })
      }, DEFAULT_TIMEOUT_MS);
    } catch (_) {}
  }

  async function pullSkinStateFromFirebaseRest() {
    const st = getState();
    if (!st?.firebaseDbUrl) return;
    try {
      const cleanUrl = st.firebaseDbUrl.replace(/\/+$/, '');
      const res = await fetchWithTimeout(`${cleanUrl}/entropia_session/visual_skin_state.json`, {}, DEFAULT_TIMEOUT_MS);
      if (!res || !res.ok) return;
      const data = await res.json();
      if (data?.state && typeof window.applyIncomingSkinSync === 'function') {
        window.applyIncomingSkinSync({
          type: 'AETHER_SKIN_FORCE_SYNC',
          state: data.state,
          skin: data.state,
          updatedAt: Number(data.updatedAt) || Date.now()
        });
      }
    } catch (_) {}
  }

  async function pullFromFirebaseRest() {
    const st = getState();
    if (!st?.firebaseDbUrl) return;
    try {
      const cleanUrl = st.firebaseDbUrl.replace(/\/+$/, '');
      const r = getCleanRoomKey();
      const res = await fetchWithTimeout(`${cleanUrl}/vitruvium_${r}.json`, {}, DEFAULT_TIMEOUT_MS);
      if (res && res.ok) {
        const data = await res.json();
        if (data) applyIncomingPacket(data, true);
      }
    } catch (_) {}
    await pullSkinStateFromFirebaseRest();
  }

  /********************************************************************
   * 8. СТАРТ, РУЧНА СИНХРОНІЗАЦІЯ ТА МОБІЛЬНЕ ВІДНОВЛЕННЯ З ФОНУ
   ********************************************************************/
  function startAll() {
    const st = getState();
    isStarted = true;
    fetchNtfyHistory();
    initNtfyStream();
    initMqtt();

    if (firebasePollInterval) clearInterval(firebasePollInterval);
    if (st?.firebaseDbUrl) {
      pullFromFirebaseRest();
      firebasePollInterval = setInterval(pullFromFirebaseRest, 4000);
    }
  }

  async function forceSyncNow() {
    const st = getState();
    if (!st) return;
    if (st.diceRoller) st.diceRoller.justRolled = false;

    await fetchNtfyHistory();

    // Відправляємо актуальні дані через MQTT (без заливання ntfy)
    const t = getCloudTopics();
    if (mqttClient && mqttClient.connected) {
      Object.keys(st.characters || {}).forEach(cid => {
        const compact = compactCharPacket(st.characters[cid]);
        publishPacket(t.mqttCharPrefix + cid, { type: 'char', char: compact }, { retain: true, sendNtfy: false });
      });
      publishPacket(t.mqttLocksTopic, { type: 'locks', narrativeLocks: st.narrativeLocks }, { retain: true, sendNtfy: false });
      if (st.visualSkinState) {
        publishPacket(t.mqttSkinTopic, { type: 'skin', visualSkinState: st.visualSkinState }, { retain: true, sendNtfy: false });
      }
      publishPacket(t.mqttPingTopic, { type: 'ping' }, { retain: false, sendNtfy: false });
    } else {
      initMqtt();
    }

    // Якщо ntfy SSE потік закрився — перезапускаємо
    if (!ntfyEventSource || ntfyEventSource.readyState === EventSource.CLOSED) {
      initNtfyStream();
    }

    if (st.firebaseDbUrl) pullFromFirebaseRest();
    safeRender();
  }

  function saveCloudSettings(event) {
    if (event) event.preventDefault();
    const st = getState();
    if (!st) return;
    if (st.diceRoller) st.diceRoller.justRolled = false;

    const roomEl = document.getElementById('cloudRoomInput');
    const fbEl = document.getElementById('cloudFirebaseInput');

    if (roomEl && roomEl.value.trim()) {
      st.roomCode = roomEl.value.trim().toLowerCase();
      if (st.loginForm) st.loginForm.roomInput = st.roomCode;
    }
    if (fbEl) st.firebaseDbUrl = fbEl.value.trim();
    if (st.cloud) st.cloud.cloudModalOpen = false;

    safeSaveLocal();
    startAll();
    safeRender();
  }

  function copyRoomBackupCode() {
    const st = getState();
    if (!st) return;
    const code = JSON.stringify({
      characters: st.characters,
      campaignRollLogs: st.campaignRollLogs,
      visualSkinState: st.visualSkinState,
      narrativeLocks: st.narrativeLocks,
      audioPlaylists: st.audioPlaylists,
      audioTracks: (st.audioTracks || []).filter(t => !t.isLocalBlob)
    });
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code)
        .then(() => alert('Код усіх персонажів та налаштувань скопійовано!'))
        .catch(() => prompt('Скопіюйте цей код синхронізації:', code));
    } else {
      prompt('Скопіюйте цей код синхронізації:', code);
    }
  }

  function importRoomBackupCode() {
    const raw = prompt('Вставте скопійований код синхронізації з іншого пристрою:');
    if (!raw || !raw.trim()) return;
    try {
      const parsed = JSON.parse(raw.trim());
      applyIncomingPacket(parsed, true);
      forceSyncNow();
      alert('Дані успішно імпортовано та синхронізовано!');
    } catch (_) {
      alert('Невірний формат коду синхронізації.');
    }
  }

  // Авто-відновлення зв'язку після сну телефона або повернення на вкладку
  document.addEventListener('visibilitychange', () => {
    if (!isStarted || document.visibilityState !== 'visible') return;
    const now = Date.now();
    if (now - lastResumeCheckAt < 4000) return;
    lastResumeCheckAt = now;

    if (!mqttClient || !mqttClient.connected) initMqtt();
    if (!ntfyEventSource || ntfyEventSource.readyState === EventSource.CLOSED) initNtfyStream();
    fetchNtfyHistory();
  });

  window.addEventListener('online', () => {
    if (!isStarted) return;
    initMqtt();
    initNtfyStream();
    fetchNtfyHistory();
  });

  // Синхронізація між сусідніми вкладками одного браузера
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) {
      if (typeof window.loadDatabase === 'function') window.loadDatabase();
      if (typeof window.syncAudioFromState === 'function') window.syncAudioFromState(false);
      safeRender();
    }
  });

  // Публічне API модуля
  window.NetworkCore = {
    getClientId: () => CLIENT_ID,
    getCleanRoomKey,
    getCloudTopics,
    startAll,
    fetchNtfyHistory,
    forceSyncNow,
    applyIncomingPacket,
    syncCharacter,
    syncDeleteCharacter,
    syncRoll,
    syncLocks,
    syncSkin,
    syncAudio,
    publishCustom,
    publishIrminsulEvent,
    pushSkinStateToFirebaseRest,
    pullSkinStateFromFirebaseRest,
    pullFromFirebaseRest,
    saveCloudSettings,
    copyRoomBackupCode,
    importRoomBackupCode
  };

  // Глобальні аліаси для зворотньої сумісності
  window.forceCloudSyncNow = forceSyncNow;
  window.saveCloudSettings = saveCloudSettings;
  window.copyRoomBackupCode = copyRoomBackupCode;
  window.importRoomBackupCode = importRoomBackupCode;
  window.syncSingleCharacterToCloud = syncCharacter;
  window.syncDeleteCharacterToCloud = syncDeleteCharacter;
  window.syncMetaToCloud = function () {
    syncLocks();
    syncAudio();
    if (getState()?.visualSkinState) syncSkin();
  };
  window.pushSkinStateToFirebaseRest = pushSkinStateToFirebaseRest;
  window.pullSkinStateFromFirebaseRest = pullSkinStateFromFirebaseRest;
})();