/**
 * ЕНТРОПІЯ — Синхронізація карти v2 (map_sync.js)
 * Підтримує: localStorage, BroadcastChannel('entropia_ark_sync_channel'),
 * parent.postMessage (коли відкрито у вкладці Листа Персонажа) та MQTT.
 */

const STORAGE_KEY = 'entropia_map_v2_state';
const CHANNEL_NAME = 'entropia_ark_sync_channel';
const MQTT_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

export class MapSync {
  constructor(roomCode, onEvent) {
    this.roomCode = (roomCode || 'entropia-main').toLowerCase().replace(/[^a-z0-9_-]/g, '_') || 'entropia_main';
    this.onEvent = onEvent;
    this.senderId = 'mapv2_' + Math.random().toString(36).slice(2, 10);
    this.channel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') this.channel = new BroadcastChannel(CHANNEL_NAME);
    } catch (_) {}
    this.mqttClient = null;
    this.online = false;
    this.topic = `vitruvium_v10/${this.roomCode}/map_v2`;
    this.rollTopic = `vitruvium_v10/${this.roomCode}/roll`;

    this.bindLocalBuses();
    this.connectMqtt();
    this.sendHandshake();
  }

  bindLocalBuses() {
    if (this.channel) {
      this.channel.onmessage = (ev) => this.handleIncoming(ev.data, 'broadcast');
    }
    window.addEventListener('message', (ev) => this.handleIncoming(ev.data, 'postMessage'));
  }

  connectMqtt() {
    if (typeof window.mqtt === 'undefined') return;
    let brokerIdx = 0;
    const tryConnect = () => {
      try {
        if (this.mqttClient) {
          try { this.mqttClient.end(true); } catch (_) {}
        }
        const url = MQTT_BROKERS[brokerIdx % MQTT_BROKERS.length];
        const client = window.mqtt.connect(url, {
          clientId: `entropia_map_${this.senderId}_${Math.floor(Math.random() * 999)}`,
          reconnectPeriod: 5000,
          connectTimeout: 6000,
        });
        this.mqttClient = client;

        client.on('connect', () => {
          this.online = true;
          client.subscribe(this.topic, { qos: 0 });
          this.onEvent({ type: 'SYNC_STATUS', online: true });
        });
        client.on('message', (topic, message) => {
          if (topic !== this.topic) return;
          try {
            const parsed = JSON.parse(message.toString());
            this.handleIncoming(parsed, 'mqtt');
          } catch (_) {}
        });
        client.on('offline', () => {
          this.online = false;
          this.onEvent({ type: 'SYNC_STATUS', online: false });
        });
        client.on('error', () => {
          brokerIdx += 1;
          if (brokerIdx < MQTT_BROKERS.length) {
            setTimeout(tryConnect, 1200);
          }
        });
      } catch (_) {}
    };
    tryConnect();
  }

  handleIncoming(data, source) {
    if (!data || typeof data !== 'object') return;
    if (data.senderId && data.senderId === this.senderId) return;
    if (data.roomCode && data.roomCode.toLowerCase().replace(/[^a-z0-9_-]/g, '_') !== this.roomCode && source === 'mqtt') return;
    this.onEvent(data, source);
  }

  sendHandshake() {
    const pkt = { type: 'ARK_MAP_READY', senderId: this.senderId, roomCode: this.roomCode };
    if (this.channel) {
      try { this.channel.postMessage(pkt); } catch (_) {}
    }
    if (window.parent && window.parent !== window) {
      try { window.parent.postMessage(pkt, '*'); } catch (_) {}
    }
  }

  publish(payload, { persistMqtt = false, includeRollTopic = false } = {}) {
    const pkt = { ...payload, senderId: this.senderId, roomCode: this.roomCode, ts: Date.now() };
    if (this.channel) {
      try { this.channel.postMessage(pkt); } catch (_) {}
    }
    if (window.parent && window.parent !== window) {
      try { window.parent.postMessage(pkt, '*'); } catch (_) {}
    }
    if (this.mqttClient && this.online) {
      try {
        this.mqttClient.publish(includeRollTopic ? this.rollTopic : this.topic, JSON.stringify(pkt), {
          qos: 0,
          retain: persistMqtt,
        });
      } catch (_) {}
    }
  }

  loadSavedState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  saveState(snapshot) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch (_) {}
  }

  loadCachedCharacters() {
    const out = [];
    try {
      const allRaw = localStorage.getItem('entropia_all_characters');
      if (allRaw) {
        const arr = JSON.parse(allRaw);
        if (Array.isArray(arr)) out.push(...arr);
      }
      if (!out.length) {
        const oneRaw = localStorage.getItem('entropia_active_character');
        if (oneRaw) {
          const one = JSON.parse(oneRaw);
          if (one && one.name) out.push(one);
        }
      }
    } catch (_) {}
    return out;
  }

  exportJson(snapshot) {
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `entropia_map_v2_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
