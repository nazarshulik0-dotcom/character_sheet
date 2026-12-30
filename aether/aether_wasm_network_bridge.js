/**
 * Адаптер стабілізатора мережі «Етер» на Rust WASM.
 * Працює в парі з aether_network_optimizer.js, НЕ перезаписуючи його.
 */
(function (window) {
  'use strict';

  class AetherWasmNetworkBridge {
    constructor() {
      this.engine = null;
      this.wasmStabilizer = null;
      this.wasmReady = false;
      this.reconnectAttempts = 0;
      this.timerId = null;
      this.fallbackRtt = [];
      this.fallbackDrops = 0;
      this._initStarted = false;
    }

    async initWasm() {
      if (this._initStarted) return this.wasmReady;
      this._initStarted = true;

      const base = new URL('.', window.location.href).href;
      const candidates = [
        new URL('aether_net_wasm/pkg/aether_net_wasm.js', base).href,
        '../aether_net_wasm/pkg/aether_net_wasm.js',
        './aether_net_wasm/pkg/aether_net_wasm.js'
      ];

      for (const url of candidates) {
        try {
          const mod = await import(url);
          if (typeof mod.default === 'function') {
            await mod.default();
          }
          if (mod.AetherNetStabilizer) {
            this.wasmStabilizer = new mod.AetherNetStabilizer(32, 3000);
            this.wasmReady = true;
            this.engine?.log?.(`🦀 Rust WASM стабілізатор мережі активний (${url}).`);
            return true;
          }
        } catch (_) {}
      }

      this.wasmReady = false;
      this.engine?.log?.('ℹ️ Rust WASM стабілізатор не знайдено — активний JS-фолбек.');
      return false;
    }

    attach(rtcEngine) {
      this.engine = rtcEngine;
      this.initWasm();

      if (this.timerId) clearInterval(this.timerId);
      this.timerId = setInterval(() => this.tick(), 1500);
    }

    tick() {
      if (!this.engine) return;

      let anyP2P = false;
      let maxBuf = 0;

      this.engine.peers?.forEach((peer) => {
        if (peer.p2pAudioVerified || peer.p2pVideoVerified) anyP2P = true;
        if (typeof peer.rttMs === 'number' && peer.rttMs > 0) {
          this.pushRtt(peer.rttMs);
        }
        if (peer.connState === 'failed' || peer.connState === 'disconnected') {
          this.recordDrop(1);
        }
      });

      try {
        const ws = this.engine.mqttVideoClient?.stream?.socket;
        if (ws && typeof ws.bufferedAmount === 'number') {
          maxBuf = Math.max(maxBuf, ws.bufferedAmount);
        }
      } catch (_) {}

      const eco = document.body.classList.contains('eco-mode');
      const now = performance.now();

      if (this.wasmReady && this.wasmStabilizer) {
        const mode = this.wasmStabilizer.evaluate_relay_mode(now, anyP2P, maxBuf);
        const bufLimit = this.wasmStabilizer.recommended_video_buffer_bytes(eco);
        this.engine.tuning.maxVideoSocketBufferBytes = bufLimit;
        this.engine.tuning.forceRelayOnly = mode === 2;
      } else {
        this.engine.tuning.maxVideoSocketBufferBytes = eco ? 32768 : 65536;
      }

      const mqttOk = !!(this.engine.mqttClient && this.engine.mqttClient.connected);
      if (!mqttOk) {
        this.reconnectAttempts += 1;
      } else {
        this.reconnectAttempts = 0;
      }
    }

    pushRtt(rttMs) {
      if (this.wasmReady && this.wasmStabilizer) {
        this.wasmStabilizer.push_rtt(rttMs);
      } else {
        this.fallbackRtt.push(rttMs);
        if (this.fallbackRtt.length > 32) this.fallbackRtt.shift();
      }
    }

    recordDrop(count = 1) {
      if (this.wasmReady && this.wasmStabilizer) {
        this.wasmStabilizer.record_drop(count);
      } else {
        this.fallbackDrops += count;
      }
    }

    getNextBackoffMs() {
      if (this.wasmReady && this.wasmStabilizer) {
        return this.wasmStabilizer.reconnect_backoff_ms(this.reconnectAttempts);
      }
      return Math.min(20000, 1200 * Math.pow(2, Math.min(6, this.reconnectAttempts)));
    }
  }

  const bridge = new AetherWasmNetworkBridge();
  window.AetherWasmNetworkBridge = bridge;

  // Зберігаємо рідний NetworkOptimizer (пульт у годиннику + мікшер) і додаємо WASM-міст у ланцюжок
  const prevNetworkOptimizer = window.AetherOptimizers?.network || null;

  const chainedNetworkOptimizer = {
    prev: prevNetworkOptimizer,
    wasmBridge: bridge,
    attach(rtcEngine) {
      if (prevNetworkOptimizer && typeof prevNetworkOptimizer.attach === 'function') {
        try {
          prevNetworkOptimizer.attach(rtcEngine);
        } catch (e) {
          console.warn('[NetworkOptimizer] Помилка attach:', e);
        }
      }
      bridge.attach(rtcEngine);
    },
    tick() {
      if (prevNetworkOptimizer && typeof prevNetworkOptimizer.tick === 'function') {
        try { prevNetworkOptimizer.tick(); } catch (_) {}
      }
      bridge.tick();
    },
    getNextBackoffMs() {
      return bridge.getNextBackoffMs();
    }
  };

  window.AetherOptimizers?.register?.('network', chainedNetworkOptimizer);
})(window);
