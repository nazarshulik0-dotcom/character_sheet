/**
 * ============================================================================
 * UNIVERSAL IRMINSUL VOICE CORE v4.2 (./voice/raphael_voice_core.js)
 *  1) Стягує 10-вимірний вектор ДНК голосу з репозиторію NRI_IRMINSUL.
 *  2) Паралельно завантажує аудіо через Lingva / client=gtx з префетчем та
 *     підтримкою скасування (speakToken).
 *  3) Жвавіший темп (tempo_boost: 1.22) + легкий роботизований акцент.
 * ============================================================================
 */

export class RaphaelVoiceCore {
  constructor(options = {}) {
    this.wasmEngine = null;
    this.audioCtx = null;
    this.activeSource = null;
    this.activeAnalyser = null;
    this.activeRafId = null;

    this.speakToken = 0;
    this.isSpeaking = false;

    this.irminsulRepo = options.irminsulRepo || 'nazarshulik0-dotcom/NRI_IRMINSUL';
    this.irminsulBranch = options.irminsulBranch || 'main';

    this.currentProfile = {
      id: 'raphael_archangel_1',
      title: 'Рафаїль // Вежа Архангела I (Apex Matrix)',
      carrier_voice: 'uk-UA-OstapNeural',
      pitch_ratio: 1.02,
      tempo_boost: 1.22,
      robotic_mix: 0.16,
      dna_vector: [126.0, 1.8, 1.2, -0.6, 1.8, 1.4, 0.9, 0.12, 0.22, 1.12],
      samples: {}
    };

    this.sampleBank = new Map();
    this.onStatusChange = options.onStatusChange || (() => {});
    this.onLog = options.onLog || (() => {});

    window.addEventListener('storage', (e) => {
      if (e.key === 'entropia_irminsul_active_voice' && e.newValue) {
        try {
          const prof = JSON.parse(e.newValue);
          this.applyVoiceProfile(prof);
          this.onLog('ІРМІНСУЛЬ [LIVE SYNC]', `🧬 Профіль «${prof.title}» підхоплено.`, 'ai');
        } catch (_) {}
      }
    });
  }

  attachRustWasm(wasmEngineInstance) {
    this.wasmEngine = wasmEngineInstance;
    if (this.wasmEngine && typeof this.wasmEngine.load_voice_dna === 'function') {
      try { this.wasmEngine.load_voice_dna(new Float32Array(this.currentProfile.dna_vector)); } catch (_) {}
    }
    this.onStatusChange(`🦀 DNA: ${this.currentProfile.id}`);
  }

  async ensureAudioContext() {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx.state === 'suspended') {
      try { await this.audioCtx.resume(); } catch (_) {}
    }
    return this.audioCtx;
  }

  stop(invalidateToken = true) {
    if (invalidateToken) this.speakToken += 1;
    this.isSpeaking = false;
    if (this.activeRafId) { cancelAnimationFrame(this.activeRafId); this.activeRafId = null; }
    if (this.activeSource) {
      try { this.activeSource.onended = null; this.activeSource.stop(); this.activeSource.disconnect(); } catch (_) {}
      this.activeSource = null;
    }
    if (this.wasmEngine) {
      try { this.wasmEngine.set_voice_energy(0.0); this.wasmEngine.set_activity_mode(0); } catch (_) {}
    }
    this.onStatusChange(`🧬 ${this.currentProfile.id}`);
  }

  async pullProfileFromIrminsul(profileId = 'raphael_archangel_1') {
    const bust = `?t=${Date.now()}`;
    const candidateUrls = [
      `https://raw.githubusercontent.com/${this.irminsulRepo}/${this.irminsulBranch}/voices/irminsul_voice_bank.json${bust}`,
      `https://raw.githubusercontent.com/${this.irminsulRepo}/${this.irminsulBranch}/irminsul_voice_bank.json${bust}`,
      `https://nazarshulik0-dotcom.github.io/NRI_IRMINSUL/voices/irminsul_voice_bank.json${bust}`,
      `./irminsul/voices/irminsul_voice_bank.json${bust}`,
      `./voices/irminsul_voice_bank.json${bust}`
    ];

    for (const url of candidateUrls) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) continue;
        const bank = await res.json();
        const prof = bank?.profiles?.[profileId] || Object.values(bank?.profiles || {})[0];
        if (prof && Array.isArray(prof.dna_vector)) {
          this.applyVoiceProfile(prof);
          return prof;
        }
      } catch (_) {}
    }
    this.restoreSavedVoicePrint();
    return this.currentProfile;
  }

  applyVoiceProfile(profileObj) {
    if (!profileObj) return;
    this.currentProfile = {
      ...this.currentProfile,
      ...profileObj,
      pitch_ratio: Math.max(0.96, Number(profileObj.pitch_ratio ?? this.currentProfile.pitch_ratio ?? 1.02)),
      tempo_boost: Math.max(1.12, Number(profileObj.tempo_boost ?? this.currentProfile.tempo_boost ?? 1.22))
    };
    if (this.wasmEngine && typeof this.wasmEngine.load_voice_dna === 'function') {
      try { this.wasmEngine.load_voice_dna(new Float32Array(this.currentProfile.dna_vector)); } catch (_) {}
    }
    try { localStorage.setItem('entropia_irminsul_active_voice', JSON.stringify(this.currentProfile)); } catch (_) {}
    const f0 = this.currentProfile.dna_vector?.[0] || 126;
    this.onStatusChange(`🧬 ${this.currentProfile.id} (${f0}Hz)`);
  }

  restoreSavedVoicePrint() {
    try {
      const saved = localStorage.getItem('entropia_irminsul_active_voice') || localStorage.getItem('entropia_raphael_voice_dna');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.dna_vector)) this.applyVoiceProfile(parsed);
      }
    } catch (_) {}
  }

  _splitTextIntoChunks(text, maxLen = 115) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const sentences = clean.match(/[^.!?…]+[.!?…]*|[^.!?…]+$/g) || [clean];
    const chunks = [];
    let current = '';
    for (const rawS of sentences) {
      const s = rawS.trim();
      if (!s) continue;
      if ((current + ' ' + s).trim().length > maxLen) {
        if (current.trim()) chunks.push(current.trim());
        current = s;
      } else current = (current + ' ' + s).trim();
    }
    if (current.trim()) chunks.push(current.trim());
    return chunks;
  }

  async _fetchChunkAudioBuffer(chunkText, signal) {
    const ctx = await this.ensureAudioContext();
    const q = encodeURIComponent(chunkText);

    const lingvaMirrors = [
      `https://translate.plausibility.cloud/api/v1/audio/uk/${q}`,
      `https://lingva.lunar.icu/api/v1/audio/uk/${q}`,
      `https://lingva.garudalinux.org/api/v1/audio/uk/${q}`
    ];

    const fetchLingva = async (url) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      const onAbort = () => ctrl.abort();
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        const res = await fetch(url, { mode: 'cors', credentials: 'omit', signal: ctrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!Array.isArray(data?.audio) || data.audio.length < 200) throw new Error('Empty');
        return await ctx.decodeAudioData(new Uint8Array(data.audio).buffer.slice(0));
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      }
    };

    try { return await Promise.any(lingvaMirrors.map(fetchLingva)); } catch (_) {}
    if (signal?.aborted) return null;

    const gtxUrl = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=uk&q=${q}`;
    try {
      return await Promise.any([
        async () => {
          const res = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(gtxUrl)}`, { signal });
          if (!res.ok) throw new Error('Proxy');
          return await ctx.decodeAudioData(await res.arrayBuffer());
        },
        async () => {
          const res = await fetch(`https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(gtxUrl)}`, { signal });
          if (!res.ok) throw new Error('Proxy');
          return await ctx.decodeAudioData(await res.arrayBuffer());
        }
      ].map((fn) => fn()));
    } catch (_) { return null; }
  }

  _stitchAudioBuffers(buffers) {
    const valid = (buffers || []).filter(Boolean);
    if (valid.length === 0) return null;
    if (valid.length === 1) return valid[0];
    const sr = valid[0].sampleRate;
    const totalLength = valid.reduce((acc, b) => acc + b.length, 0);
    const out = this.audioCtx.createBuffer(1, totalLength, sr);
    const outData = out.getChannelData(0);
    let offset = 0;
    for (const b of valid) { outData.set(b.getChannelData(0), offset); offset += b.length; }
    return out;
  }

  _applySubtleRoboticAccent(buffer, mix = 0.16) {
    if (!buffer || mix <= 0.01) return;
    const data = buffer.getChannelData(0);
    const sr = buffer.sampleRate;
    const modFreq = 46;
    for (let i = 0; i < data.length; i++) {
      const carrier = 1.0 - mix * 0.3 + mix * 0.3 * Math.sin(2 * Math.PI * modFreq * (i / sr));
      data[i] = Math.max(-1, Math.min(1, data[i] * carrier));
    }
  }

  async speak(text, slotKey = null) {
    const cleanText = String(text || '').replace(/\[.*?\]/g, '').trim();
    if (!cleanText) return false;

    const myToken = ++this.speakToken;
    const abortCtrl = new AbortController();

    this.stop(false);
    this.isSpeaking = true;
    await this.playCueChime();
    if (myToken !== this.speakToken) return false;

    if (slotKey && this.sampleBank.has(slotKey)) {
      return this.playBufferThroughRustCloneDSP(this.sampleBank.get(slotKey), null, myToken);
    }

    const chunks = this._splitTextIntoChunks(cleanText, 115);
    this.onStatusChange('⏳ SYNTH + RUST DNA...');

    const buffers = [];
    let nextPromise = chunks[0] ? this._fetchChunkAudioBuffer(chunks[0], abortCtrl.signal) : null;
    for (let i = 0; i < chunks.length; i++) {
      if (myToken !== this.speakToken) { abortCtrl.abort(); return false; }
      const currentBuf = await nextPromise;
      if (i + 1 < chunks.length) nextPromise = this._fetchChunkAudioBuffer(chunks[i + 1], abortCtrl.signal);
      if (currentBuf) buffers.push(currentBuf);
    }

    if (myToken !== this.speakToken) return false;
    const stitched = this._stitchAudioBuffers(buffers);
    if (!stitched) {
      this.isSpeaking = false;
      this.onStatusChange(`🧬 ${this.currentProfile.id}`);
      return false;
    }

    return this.playBufferThroughRustCloneDSP(stitched, null, myToken);
  }

  async playBufferThroughRustCloneDSP(sourceBuffer, maxDurationSec = null, expectedToken = null) {
    const token = expectedToken ?? this.speakToken;
    const ctx = await this.ensureAudioContext();
    if (token !== this.speakToken) return false;

    const maxSamples = maxDurationSec ? Math.min(sourceBuffer.length, Math.floor(maxDurationSec * sourceBuffer.sampleRate)) : sourceBuffer.length;
    const workingBuffer = ctx.createBuffer(1, maxSamples, sourceBuffer.sampleRate);
    workingBuffer.copyToChannel(sourceBuffer.getChannelData(0).subarray(0, maxSamples), 0);

    const primary = workingBuffer.getChannelData(0);
    const sr = workingBuffer.sampleRate;
    const dna = this.currentProfile.dna_vector || [126, 1.8, 1.2, -0.6, 1.8, 1.4, 0.9, 0.12, 0.22, 1.12];

    if (this.wasmEngine && typeof this.wasmEngine.process_voice_dsp === 'function') {
      const chunk = 2048;
      for (let i = 0; i < primary.length; i += chunk) {
        if (token !== this.speakToken) return false;
        try { this.wasmEngine.process_voice_dsp(primary.subarray(i, Math.min(i + chunk, primary.length)), sr); } catch (_) {}
      }
    }

    this._applySubtleRoboticAccent(workingBuffer, this.currentProfile.robotic_mix ?? 0.16);

    const srcNode = ctx.createBufferSource();
    srcNode.buffer = workingBuffer;

    const pitch = this.currentProfile.pitch_ratio || 1.02;
    const tempo = this.currentProfile.tempo_boost || 1.22;
    srcNode.playbackRate.value = Math.max(0.95, Math.min(1.42, pitch * tempo));

    const freqs = [135, 290, 680, 1550, 3000, 4900];
    let lastNode = srcNode;
    for (let i = 0; i < freqs.length; i++) {
      const eq = ctx.createBiquadFilter();
      eq.type = i === 0 ? 'lowshelf' : i === freqs.length - 1 ? 'highshelf' : 'peaking';
      eq.frequency.value = freqs[i];
      eq.Q.value = 1.2;
      eq.gain.value = (dna[i + 1] ?? 0) * 0.55;
      lastNode.connect(eq);
      lastNode = eq;
    }

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    const pcmData = new Float32Array(analyser.fftSize);
    lastNode.connect(analyser);
    analyser.connect(ctx.destination);

    this.activeSource = srcNode;
    this.activeAnalyser = analyser;
    this.isSpeaking = true;
    this.onStatusChange(`🔊 SPEAKING [${this.currentProfile.id}]`);
    if (this.wasmEngine) { try { this.wasmEngine.set_activity_mode(4); } catch (_) {} }

    const tickVisualizer = () => {
      if (token !== this.speakToken || this.activeSource !== srcNode) return;
      analyser.getFloatTimeDomainData(pcmData);
      let sum = 0;
      for (let i = 0; i < pcmData.length; i++) sum += pcmData[i] * pcmData[i];
      if (this.wasmEngine) {
        try { this.wasmEngine.set_voice_energy(Math.min(1.35, Math.sqrt(sum / pcmData.length) * 5.5)); } catch (_) {}
      }
      this.activeRafId = requestAnimationFrame(tickVisualizer);
    };

    return new Promise((resolve) => {
      srcNode.onended = () => {
        if (this.activeRafId) cancelAnimationFrame(this.activeRafId);
        if (this.activeSource === srcNode) this.activeSource = null;
        if (token === this.speakToken) {
          this.isSpeaking = false;
          if (this.wasmEngine) {
            try { this.wasmEngine.set_voice_energy(0.0); this.wasmEngine.set_activity_mode(0); } catch (_) {}
          }
          this.onStatusChange(`🧬 ${this.currentProfile.id}`);
        }
        resolve(true);
      };
      srcNode.start(0);
      this.activeRafId = requestAnimationFrame(tickVisualizer);
    });
  }

  async playCueChime() {
    try {
      const ctx = await this.ensureAudioContext();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(690, now + 0.09);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.05, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.15);
    } catch (_) {}
  }
}
