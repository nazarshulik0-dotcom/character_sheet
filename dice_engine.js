/**
 * ВІТРУВІЙ • ЕНТРОПІЯ v3.4
 * Модуль 1: Автономний рушій 3D-кубиків та розрахунку пулів (dice_engine.js)
 * Функції:
 *  - Розрахунок пулу кубиків від характеристик, травм, навичок та ситуативних модів
 *  - Справжні 6-гранні CSS 3D-куби (1x [+2], 2x [+1], 3x [0]) тільки на GPU-властивостях
 *  - Точковий рендер у #dice-roller-mount (без перезапису всього DOM і без багу при кліку на ХП)
 *  - Захист try/catch/finally + аварійний таймер розблокування кнопки
 *  - Прямий хук на window.EntropiaRustBridge (Rust/WASM) + крипто-фолбек crypto.getRandomValues
 *  - Легкий синтезований звук кидка (WebAudio) та вібровідгук на Android
 */

(function () {
  'use strict';

  const DEFAULT_STATS = [
    { id: 'health',    name: "Здоров'я",    icon: '❤️' },
    { id: 'attention', name: 'Уважність',   icon: '👁️' },
    { id: 'combat',    name: 'Битва',       icon: '💪' },
    { id: 'agility',   name: 'Спритність',  icon: '🦶' },
    { id: 'thinking',  name: 'Мислення',    icon: '🧠' },
    { id: 'social',    name: 'Спілкування', icon: '🎭' }
  ];

  // Відповідність 6 граней куба результатам системи «Вітрувій»
  // front (+2), right/left (+1), top/bottom/back (0)
  const DIE_FACES = [
    { face: 'front',  points: 2, mode: 'full',  rx: 0,   ry: 0   },
    { face: 'right',  points: 1, mode: 'half',  rx: 0,   ry: -90 },
    { face: 'left',   points: 1, mode: 'half',  rx: 0,   ry: 90  },
    { face: 'top',    points: 0, mode: 'empty', rx: -90, ry: 0   },
    { face: 'bottom', points: 0, mode: 'empty', rx: 90,  ry: 0   },
    { face: 'back',   points: 0, mode: 'empty', rx: 0,   ry: 180 }
  ];

  const SOUND_PREF_KEY = 'entropia_dice_sfx_enabled';

  let rollFailSafeTimer = null;
  let settleTimer = null;
  let audioCtx = null;
  let soundEnabled = true;

  try {
    const savedSfx = localStorage.getItem(SOUND_PREF_KEY);
    if (savedSfx !== null) soundEnabled = savedSfx === '1';
  } catch (_) {}

  /********************************************************************
   * 1. АВТОІН'ЄКЦІЯ ОПТИМІЗОВАНИХ 3D-СТИЛІВ (GPU-ONLY)
   ********************************************************************/
  function injectStyles() {
    if (document.getElementById('entropia-dice-3d-styles')) return;
    const style = document.createElement('style');
    style.id = 'entropia-dice-3d-styles';
    style.textContent = `
      .dice-3d-stage {
        display: flex;
        flex-wrap: wrap;
        gap: 14px;
        justify-content: center;
        align-items: center;
        padding: 10px 4px;
        perspective: 720px;
      }

      .die-3d-slot {
        position: relative;
        width: 56px;
        height: 68px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: flex-start;
        perspective: 520px;
      }

      .die-3d-cube {
        --sz: 48px;
        --hz: 24px;
        position: relative;
        width: var(--sz);
        height: var(--sz);
        transform-style: preserve-3d;
        will-change: transform;
      }

      /* Активне обертання під час кидка */
      .die-3d-cube.is-spinning {
        animation: die3dSpin var(--spin-dur, 0.55s) linear infinite;
      }

      /* Плавне приземлення саме на випалу грань */
      .die-3d-cube.is-landing {
        animation: die3dLand 0.58s cubic-bezier(0.2, 0.9, 0.25, 1.06) both;
        animation-delay: var(--delay, 0ms);
      }

      /* Зафіксований стан (НЕ перезапускає анімацію при оновленні ХП або статів) */
      .die-3d-cube.is-settled {
        transform: rotateX(var(--tx, 0deg)) rotateY(var(--ty, 0deg));
      }

      .die-3d-face {
        position: absolute;
        inset: 0;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        backface-visibility: hidden;
        -webkit-backface-visibility: hidden;
        user-select: none;
        border: 1.5px solid rgba(51, 65, 85, 0.9);
        background: linear-gradient(145deg, rgba(15, 23, 42, 0.96), rgba(5, 9, 15, 0.98));
        box-shadow: inset 0 0 12px rgba(15, 23, 42, 0.85);
      }

      /* Геометрія 6 граней куба */
      .die-3d-face.face-front  { transform: rotateY(0deg)    translateZ(var(--hz)); }
      .die-3d-face.face-right  { transform: rotateY(90deg)   translateZ(var(--hz)); }
      .die-3d-face.face-left   { transform: rotateY(-90deg)  translateZ(var(--hz)); }
      .die-3d-face.face-top    { transform: rotateX(90deg)   translateZ(var(--hz)); }
      .die-3d-face.face-bottom { transform: rotateX(-90deg)  translateZ(var(--hz)); }
      .die-3d-face.face-back   { transform: rotateY(180deg)  translateZ(var(--hz)); }

      /* Колірне кодування граней за результатом */
      .die-3d-face.val-2 {
        border-color: rgba(34, 211, 238, 0.9);
        background: radial-gradient(circle at 30% 25%, rgba(34, 211, 238, 0.28), rgba(6, 78, 59, 0.45) 60%, rgba(5, 9, 15, 0.98));
        box-shadow: inset 0 0 14px rgba(34, 211, 238, 0.45);
      }
      .die-3d-face.val-1 {
        border-color: rgba(148, 163, 184, 0.65);
        background: radial-gradient(circle at 30% 25%, rgba(56, 189, 248, 0.14), rgba(15, 23, 42, 0.95));
      }
      .die-3d-face.val-0 {
        border-color: rgba(51, 65, 85, 0.65);
        color: #475569;
        font-weight: 900;
        font-size: 13px;
      }

      /* Половинка символу 💠 без важких фільтрів */
      .die-half-sym {
        position: relative;
        width: 26px;
        height: 26px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .die-half-sym .sym-ghost {
        font-size: 20px;
        opacity: 0.18;
      }
      .die-half-sym .sym-lit {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 20px;
        clip-path: inset(0 50% 0 0);
      }

      /* Світлове кільце-спалах при випадінні повного символу (+2) */
      .die-crit-ring {
        position: absolute;
        top: 0;
        left: 4px;
        width: 48px;
        height: 48px;
        border-radius: 14px;
        border: 2px solid #22d3ee;
        pointer-events: none;
        opacity: 0;
        animation: dieCritBurst 0.65s ease-out forwards;
        animation-delay: calc(var(--delay, 0ms) + 220ms);
      }

      /* Легкий ентропійний глітч на 0 при приземленні */
      .die-3d-slot.is-glitch-land .die-3d-cube.is-landing {
        animation: die3dLand 0.52s cubic-bezier(0.2, 0.9, 0.25, 1.06) both,
                   dieEntropyJitter 0.22s steps(2, end) calc(var(--delay, 0ms) + 420ms);
      }

      .die-badge-pts {
        margin-top: 6px;
        font-size: 10px;
        font-weight: 900;
        line-height: 1;
        padding: 2px 6px;
        border-radius: 6px;
      }

      @keyframes die3dSpin {
        0%   { transform: rotateX(0deg) rotateY(0deg) rotateZ(0deg) scale3d(0.92, 0.92, 0.92); }
        50%  { transform: rotateX(180deg) rotateY(220deg) rotateZ(90deg) scale3d(1.06, 1.06, 1.06); }
        100% { transform: rotateX(360deg) rotateY(440deg) rotateZ(180deg) scale3d(0.92, 0.92, 0.92); }
      }

      @keyframes die3dLand {
        0% {
          transform: translate3d(0, -28px, 40px)
                     rotateX(calc(var(--tx, 0deg) - var(--spin-x, 360deg)))
                     rotateY(calc(var(--ty, 0deg) - var(--spin-y, 360deg)))
                     scale3d(0.7, 0.7, 0.7);
          opacity: 0.35;
        }
        65% {
          transform: translate3d(0, 4px, 0)
                     rotateX(calc(var(--tx, 0deg) + 10deg))
                     rotateY(calc(var(--ty, 0deg) - 8deg))
                     scale3d(1.06, 1.06, 1.06);
          opacity: 1;
        }
        100% {
          transform: translate3d(0, 0, 0)
                     rotateX(var(--tx, 0deg))
                     rotateY(var(--ty, 0deg))
                     scale3d(1, 1, 1);
          opacity: 1;
        }
      }

      @keyframes dieCritBurst {
        0%   { transform: scale3d(0.85, 0.85, 1); opacity: 0.95; }
        100% { transform: scale3d(1.45, 1.45, 1); opacity: 0; }
      }

      @keyframes dieEntropyJitter {
        0%, 100% { opacity: 1; }
        50%      { opacity: 0.55; }
      }

      @media (prefers-reduced-motion: reduce) {
        .die-3d-cube.is-spinning,
        .die-3d-cube.is-landing,
        .die-crit-ring {
          animation: none !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  /********************************************************************
   * 2. ДОПОМІЖНІ ФУНКЦІЇ, СИНТЕЗ ЗВУКУ ТА ВІБРАЦІЯ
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

  function getStatsList() {
    return (typeof window.STATS !== 'undefined' && Array.isArray(window.STATS))
      ? window.STATS
      : DEFAULT_STATS;
  }

  function getState() {
    if (!window.state) return null;
    if (!window.state.diceRoller) {
      window.state.diceRoller = {
        selectedStat: 'health',
        extraDiceMod: 0,
        isRolling: false,
        justRolled: false,
        rollingCount: 0,
        lastRoll: null
      };
    }
    return window.state;
  }

  function getActiveChar() {
    if (typeof window.getActiveCharacter === 'function') return window.getActiveCharacter();
    const st = getState();
    const id = st?.session?.activeCharId;
    return (id && st?.characters?.[id]) ? st.characters[id] : null;
  }

  // Криптографічно чесний рандом (0..max-1) як фолбек для Rust/WASM
  function secureRandomInt(max) {
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      return buf[0] % max;
    }
    return Math.floor(Math.random() * max);
  }

  function playRollSound(phase, critCount = 0) {
    if (!soundEnabled) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const now = audioCtx.currentTime;

      if (phase === 'throw') {
        // Короткі сухі кліки обертання кубів
        for (let i = 0; i < 3; i++) {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(220 + i * 75, now + i * 0.07);
          osc.frequency.exponentialRampToValueAtTime(90, now + i * 0.07 + 0.04);
          gain.gain.setValueAtTime(0.06, now + i * 0.07);
          gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.045);
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(now + i * 0.07);
          osc.stop(now + i * 0.07 + 0.05);
        }
      } else if (phase === 'land') {
        // Кристалічний резонанс, якщо випали повні символи (+2)
        const baseFreq = critCount > 0 ? 523.25 : 196.0;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = critCount > 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(baseFreq, now);
        if (critCount > 0) {
          osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.5, now + 0.14);
        }
        gain.gain.setValueAtTime(critCount > 0 ? 0.09 : 0.05, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.26);
      }
    } catch (_) {}
  }

  function triggerHaptic(pattern) {
    try {
      if (navigator && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch (_) {}
  }

  /********************************************************************
   * 3. МАТЕМАТИКА ПУЛУ (СТАТИ, ТРАВМИ, НАВИЧКИ, МОДИФІКАТОРИ)
   ********************************************************************/
  function getWoundCount(char, statId) {
    return (char?.wounds?.[statId] || []).filter(Boolean).length;
  }

  function getWoundPenalty(char, statId) {
    return Math.floor(getWoundCount(char, statId) / 2);
  }

  function isSkillApplied(sk) {
    if (!sk || sk.effectType === 'none') return false;
    if (sk.effectType === 'passive') return true;
    return !!sk.active;
  }

  function getActiveSkillModifiers(char, statId) {
    const list = (char?.skills || []).filter(sk =>
      isSkillApplied(sk) && (sk.statId === statId || sk.statId === 'any')
    );
    return {
      diceMod: list.reduce((sum, sk) => sum + (Number(sk.diceMod) || 0), 0),
      flatBonus: list.reduce((sum, sk) => sum + (Number(sk.flatBonus) || 0), 0),
      activeSkills: list
    };
  }

  function getDicePool(char, statId, includeExtra = false) {
    if (!char) return 0;
    const base = Number(char.stats?.[statId] || 1);
    const woundCount = getWoundCount(char, statId);
    const { diceMod } = getActiveSkillModifiers(char, statId);
    const st = getState();
    const extra = includeExtra ? (Number(st?.diceRoller?.extraDiceMod) || 0) : 0;

    if (window.EntropiaRustBridge && typeof window.EntropiaRustBridge.computePool === 'function') {
      return window.EntropiaRustBridge.computePool(base, woundCount, diceMod, extra);
    }
    return Math.max(0, base - Math.floor(woundCount / 2) + diceMod + extra);
  }

  // Підбір 3D-грані під числовий результат (працює і з Rust, і з JS)
  function mapRollItemTo3DFace(rawPick) {
    const pts = Number(rawPick?.points) || 0;
    let candidates;
    if (pts >= 2) {
      candidates = DIE_FACES.filter(f => f.points === 2);
    } else if (pts === 1) {
      candidates = DIE_FACES.filter(f => f.points === 1);
    } else {
      candidates = DIE_FACES.filter(f => f.points === 0);
    }
    const chosen = candidates[secureRandomInt(candidates.length)] || DIE_FACES[5];
    return {
      points: chosen.points,
      mode: chosen.mode,
      face: chosen.face,
      rx: chosen.rx,
      ry: chosen.ry,
      spinX: (1 + secureRandomInt(2)) * 360,
      spinY: (1 + secureRandomInt(2)) * 360
    };
  }

  function generateDiceBatch(diceCount) {
    if (diceCount <= 0) return [];
    if (
      window.EntropiaRustBridge &&
      window.EntropiaRustBridge.isReady &&
      typeof window.EntropiaRustBridge.rollDiceBatch === 'function'
    ) {
      try {
        const rustRaw = window.EntropiaRustBridge.rollDiceBatch(diceCount);
        if (Array.isArray(rustRaw) && rustRaw.length === diceCount) {
          return rustRaw.map(mapRollItemTo3DFace);
        }
      } catch (_) {}
    }

    const out = [];
    for (let i = 0; i < diceCount; i++) {
      const f = DIE_FACES[secureRandomInt(DIE_FACES.length)];
      out.push({
        points: f.points,
        mode: f.mode,
        face: f.face,
        rx: f.rx,
        ry: f.ry,
        spinX: (1 + secureRandomInt(2)) * 360,
        spinY: (1 + secureRandomInt(2)) * 360
      });
    }
    return out;
  }

  /********************************************************************
   * 4. РЕНДЕР 3D-КУБІВ ТА ПАНЕЛІ СТОЛУ КИДКІВ
   ********************************************************************/
  function renderCubeFacesHTML() {
    return `
      <div class="die-3d-face face-front val-2"><span class="text-xl leading-none">💠</span></div>
      <div class="die-3d-face face-right val-1"><div class="die-half-sym"><span class="sym-ghost">💠</span><span class="sym-lit">💠</span></div></div>
      <div class="die-3d-face face-left val-1"><div class="die-half-sym"><span class="sym-ghost">💠</span><span class="sym-lit">💠</span></div></div>
      <div class="die-3d-face face-top val-0">0</div>
      <div class="die-3d-face face-bottom val-0">0</div>
      <div class="die-3d-face face-back val-0">0</div>
    `;
  }

  function renderSpinningCubeHTML(idx) {
    const dur = (0.48 + (idx % 3) * 0.09).toFixed(2) + 's';
    return `
      <div class="die-3d-slot">
        <div class="die-3d-cube is-spinning" style="--spin-dur:${dur};">
          ${renderCubeFacesHTML()}
        </div>
        <span class="die-badge-pts bg-slate-900 text-cyan-400 border border-cyan-500/30">...</span>
      </div>
    `;
  }

  function renderResultCubeHTML(r, idx, animateLanding) {
    // Сумісність зі старими записами журналу, де ще не було rx/ry
    const fallbackFace = r.points === 2
      ? DIE_FACES[0]
      : (r.points === 1 ? DIE_FACES[1] : DIE_FACES[5]);

    const rx = (typeof r.rx === 'number') ? r.rx : fallbackFace.rx;
    const ry = (typeof r.ry === 'number') ? r.ry : fallbackFace.ry;
    const spinX = r.spinX || 360;
    const spinY = r.spinY || 360;
    const delayMs = idx * 55;

    const cubeStateClass = animateLanding ? 'is-landing' : 'is-settled';
    const glitchClass = (animateLanding && r.points === 0) ? 'is-glitch-land' : '';

    const badgeStyle = r.points === 2
      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
      : r.points === 1
      ? 'bg-slate-800 text-slate-200 border border-slate-600/60'
      : 'bg-slate-900/90 text-slate-500 border border-slate-800';

    return `
      <div class="die-3d-slot ${glitchClass}" style="--delay:${delayMs}ms;">
        ${(animateLanding && r.points === 2) ? `<div class="die-crit-ring" style="--delay:${delayMs}ms;"></div>` : ''}
        <div
          class="die-3d-cube ${cubeStateClass}"
          style="--tx:${rx}deg; --ty:${ry}deg; --spin-x:${spinX}deg; --spin-y:${spinY}deg; --delay:${delayMs}ms;"
          title="${r.points === 2 ? 'Повний символ (+2)' : r.points === 1 ? 'Половинка (+1)' : 'Порожньо (0)'}"
        >
          ${renderCubeFacesHTML()}
        </div>
        <span class="die-badge-pts ${badgeStyle}">+${r.points}</span>
      </div>
    `;
  }

  function renderTrayHTML(char) {
    if (!char) return '';
    injectStyles();

    const st = getState();
    const statsList = getStatsList();
    const selId = st.diceRoller.selectedStat || 'health';
    const selStat = statsList.find(s => s.id === selId) || statsList[0];

    const baseVal = Number(char.stats?.[selId] || 1);
    const penalty = getWoundPenalty(char, selId);
    const { diceMod, flatBonus } = getActiveSkillModifiers(char, selId);
    const extraMod = Number(st.diceRoller.extraDiceMod || 0);
    const pool = getDicePool(char, selId, true);

    const isRolling = !!st.diceRoller.isRolling;
    const justRolled = !!st.diceRoller.justRolled;
    const lastRoll = st.diceRoller.lastRoll;

    const relevantSkills = (char.skills || []).filter(sk =>
      sk.effectType !== 'none' && (sk.statId === selId || sk.statId === 'any')
    );

    const wasmBadge = (window.EntropiaRustBridge && window.EntropiaRustBridge.isReady)
      ? '<span class="px-1.5 py-0.5 rounded bg-orange-500/15 border border-orange-400/40 text-orange-300 text-[9px] font-black">🦀 WASM</span>'
      : '';

    const cornerVine = (typeof window.getCardCornerVineSVG === 'function') ? window.getCardCornerVineSVG() : '';

    return `
      <div class="bio-card glass-card sheet-panel char-card bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl overflow-hidden">
        ${cornerVine}
        <div class="flex items-center justify-between gap-2 border-b border-slate-800 pb-3 relative z-10">
          <div>
            <div class="flex items-center gap-2">
              <h2 class="text-sm font-black uppercase tracking-wider text-white">🎲 3D-Стіл Кидків «Вітрувія»</h2>
              ${wasmBadge}
            </div>
            <p class="text-xs text-slate-400">Незалежний рендер — кліки по ХП більше не перекидають куби</p>
          </div>
          <div class="flex items-center gap-2">
            <button
              type="button"
              onclick="window.EntropiaDiceEngine.toggleSound()"
              class="w-9 h-9 rounded-xl bg-slate-950 border border-slate-800 hover:border-cyan-400/50 text-sm flex items-center justify-center transition-colors"
              title="${soundEnabled ? 'Вимкнути звук кидка' : 'Увімкнути звук кидка'}"
            >
              ${soundEnabled ? '🔊' : '🔇'}
            </button>
            <div class="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-right">
              <div class="text-[10px] uppercase font-bold text-slate-400">Пул</div>
              <div class="text-xl font-black text-cyan-400 leading-none mt-0.5">${pool} 🎲</div>
            </div>
          </div>
        </div>

        <!-- Вибір характеристики -->
        <div class="relative z-10 grid grid-cols-3 sm:grid-cols-6 gap-1.5">
          ${statsList.map(statItem => {
            const active = statItem.id === selId;
            const stPool = getDicePool(char, statItem.id, false);
            return `
              <button
                type="button"
                onclick="window.EntropiaDiceEngine.selectStat('${statItem.id}')"
                class="p-2 rounded-xl border text-center transition-all flex flex-col items-center gap-0.5 ${
                  active ? 'bg-cyan-500/20 border-cyan-400 text-white shadow' : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                }"
              >
                <span class="text-lg">${statItem.icon}</span>
                <span class="text-[10px] font-bold truncate w-full">${statItem.name}</span>
                <span class="text-[10px] font-black text-slate-300">${stPool}🎲</span>
              </button>
            `;
          }).join('')}
        </div>

        <!-- Розбивка формули пулу -->
        <div class="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5 relative z-10">
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>База <b>${selStat.icon} ${selStat.name}</b>: <b>${baseVal}</b></span>
            <span class="${penalty > 0 ? 'text-red-400 font-bold' : 'text-slate-500'}">Травми: −${penalty}🎲</span>
            <span class="${diceMod !== 0 ? 'text-emerald-400 font-bold' : 'text-slate-500'}">Навички: ${diceMod >= 0 ? '+' + diceMod : diceMod}🎲</span>
            ${flatBonus !== 0 ? `<span class="text-amber-300 font-bold">Бонус балів: +${flatBonus}</span>` : ''}
          </div>
          <div class="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs">
            <span class="text-slate-400 font-semibold">Ситуативний модифікатор кубів:</span>
            <div class="flex items-center gap-1.5">
              <button type="button" onclick="window.EntropiaDiceEngine.changeExtraMod(-1)" class="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold">−</button>
              <span class="w-10 text-center font-black ${extraMod > 0 ? 'text-emerald-400' : extraMod < 0 ? 'text-red-400' : 'text-slate-300'}">${extraMod >= 0 ? '+' + extraMod : extraMod}🎲</span>
              <button type="button" onclick="window.EntropiaDiceEngine.changeExtraMod(1)" class="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold">+</button>
            </div>
          </div>
        </div>

        <!-- Релевантні навички -->
        ${relevantSkills.length > 0 ? `
          <div class="flex flex-wrap gap-1.5 relative z-10">
            ${relevantSkills.map(sk => {
              const isPassive = sk.effectType === 'passive';
              const applied = isSkillApplied(sk);
              return `
                <button
                  type="button"
                  onclick="${isPassive ? '' : `toggleSkillActive('${esc(sk.id)}')`}"
                  class="px-2.5 py-1 rounded-lg text-xs font-bold border ${
                    applied ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200' : 'bg-slate-950 border-slate-800 text-slate-500'
                  }"
                >
                  ${isPassive ? '⚡ Пасивна:' : (applied ? '✓ Активна:' : '○ Умовна:')} ${esc(sk.name)} (${sk.diceMod >= 0 ? '+' + sk.diceMod : sk.diceMod}🎲)
                </button>
              `;
            }).join('')}
          </div>` : ''}

        <!-- Кнопка кидка -->
        <button
          type="button"
          onclick="window.EntropiaDiceEngine.roll('${selId}')"
          ${isRolling ? 'disabled' : ''}
          class="w-full py-3.5 rounded-xl font-black uppercase tracking-wider text-sm transition-all relative z-10 active:scale-[0.98] disabled:opacity-65 bg-gradient-to-r from-cyan-500 via-emerald-400 to-lime-400 hover:brightness-110 text-slate-950 shadow-[0_0_22px_rgba(16,185,129,0.35)]"
        >
          ${isRolling ? '🎲 3D-куби в польоті...' : `🎲 Кинути ${pool} куб. на «${selStat.name}»`}
        </button>

        <!-- 3D-лоток результатів -->
        <div class="p-4 rounded-2xl bg-slate-950/95 border border-slate-800 min-h-[152px] flex flex-col justify-between space-y-3 relative z-10">
          ${
            isRolling
              ? `
                <div class="dice-3d-stage">
                  ${Array.from({ length: Math.max(1, st.diceRoller.rollingCount || 1) })
                    .map((_, i) => renderSpinningCubeHTML(i))
                    .join('')}
                </div>
              `
              : lastRoll
              ? `
                <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                  <div>
                    <span class="text-xs font-bold text-white">${lastRoll.statIcon} ${esc(lastRoll.statName)}</span>
                    <span class="text-[11px] text-slate-500 ml-1.5">(${esc(lastRoll.time)})</span>
                  </div>
                  <div class="flex items-center gap-2">
                    <span class="text-[11px] text-slate-400">💠×${lastRoll.countTwo || 0} • ½×${lastRoll.countOne || 0}</span>
                    <span class="px-3 py-1 rounded-xl font-black text-lg bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                      ${lastRoll.totalScore}
                    </span>
                  </div>
                </div>
                <div class="dice-3d-stage">
                  ${
                    (lastRoll.results && lastRoll.results.length > 0)
                      ? lastRoll.results.map((r, idx) => renderResultCubeHTML(r, idx, justRolled)).join('')
                      : `<div class="text-xs text-red-400 font-bold py-4">Пул кубиків дорівнює 0! ${lastRoll.flatBonus ? `(Бонус балів: +${lastRoll.flatBonus})` : ''}</div>`
                  }
                </div>
              `
              : `
                <div class="flex flex-col items-center justify-center py-6 text-center text-slate-500">
                  <div class="text-2xl mb-1">💠</div>
                  <div class="text-xs font-semibold">3D-стіл кидків готовий</div>
                </div>
              `
          }
        </div>
      </div>
    `;
  }

  /********************************************************************
   * 5. ТОЧКОВИЙ ПАТЧ DOM ТА ЗАХИЩЕНИЙ ПРОЦЕС КИДКА
   ********************************************************************/
  function patchDOM() {
    const char = getActiveChar();
    const mount = document.getElementById('dice-roller-mount');
    if (mount && char) {
      mount.innerHTML = renderTrayHTML(char);
      return true;
    }
    return false;
  }

  function refreshPoolOnly() {
    const st = getState();
    if (st) st.diceRoller.justRolled = false;
    return patchDOM();
  }

  function patchRollLogIfMounted() {
    const char = getActiveChar();
    const logMount = document.getElementById('roll-log-mount');
    if (logMount && char && typeof window.renderRollLogBox === 'function') {
      logMount.innerHTML = window.renderRollLogBox(char);
    }
  }

  function selectStat(statId) {
    const st = getState();
    if (!st) return;
    st.diceRoller.justRolled = false;
    st.diceRoller.selectedStat = statId;
    if (!patchDOM() && typeof window.safeRenderApp === 'function') {
      window.safeRenderApp();
    }
  }

  function changeExtraMod(delta) {
    const st = getState();
    if (!st) return;
    st.diceRoller.justRolled = false;
    const cur = Number(st.diceRoller.extraDiceMod || 0);
    st.diceRoller.extraDiceMod = Math.min(5, Math.max(-5, cur + delta));
    if (!patchDOM() && typeof window.safeRenderApp === 'function') {
      window.safeRenderApp();
    }
  }

  function toggleSound() {
    soundEnabled = !soundEnabled;
    try { localStorage.setItem(SOUND_PREF_KEY, soundEnabled ? '1' : '0'); } catch (_) {}
    const st = getState();
    if (st) st.diceRoller.justRolled = false;
    patchDOM();
  }

  function roll(statIdOverride) {
    const st = getState();
    const char = getActiveChar();
    if (!st || !char || st.diceRoller.isRolling) return;

    const statsList = getStatsList();
    const statId = statIdOverride || st.diceRoller.selectedStat || 'health';
    st.diceRoller.selectedStat = statId;

    const statObj = statsList.find(s => s.id === statId) || statsList[0];
    const diceCount = getDicePool(char, statId, true);
    const { diceMod, flatBonus, activeSkills } = getActiveSkillModifiers(char, statId);
    const extraMod = Number(st.diceRoller.extraDiceMod || 0);
    const penalty = getWoundPenalty(char, statId);

    st.diceRoller.isRolling = true;
    st.diceRoller.justRolled = false;
    st.diceRoller.rollingCount = diceCount;

    playRollSound('throw');
    triggerHaptic(15);

    if (!patchDOM() && typeof window.safeRenderApp === 'function') {
      window.safeRenderApp();
    }

    // Аварійний запобіжник від вічного зависання на мобільних
    if (rollFailSafeTimer) clearTimeout(rollFailSafeTimer);
    rollFailSafeTimer = setTimeout(() => {
      if (st.diceRoller.isRolling) {
        st.diceRoller.isRolling = false;
        patchDOM();
      }
    }, 2000);

    setTimeout(() => {
      let rollRecord = null;
      try {
        const results = generateDiceBatch(diceCount);
        let diceSum = 0, countTwo = 0, countOne = 0, countZero = 0;

        results.forEach(pick => {
          diceSum += pick.points;
          if (pick.points === 2) countTwo++;
          else if (pick.points === 1) countOne++;
          else countZero++;
        });

        rollRecord = {
          id: 'roll_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          charId: char.id,
          charName: char.name,
          charOwner: char.owner,
          time: new Date().toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          statId,
          statName: statObj.name,
          statIcon: statObj.icon,
          baseStat: char.stats[statId],
          penalty,
          diceMod,
          extraMod,
          flatBonus,
          diceCount,
          results,
          diceSum,
          countTwo,
          countOne,
          countZero,
          totalScore: diceSum + flatBonus,
          skillNames: activeSkills.map(s => s.name)
        };

        st.diceRoller.lastRoll = rollRecord;
        st.diceRoller.justRolled = true;

        if (!Array.isArray(char.rollLog)) char.rollLog = [];
        char.rollLog = [rollRecord, ...char.rollLog].slice(0, 20);
        st.campaignRollLogs = [rollRecord, ...(st.campaignRollLogs || [])].slice(0, 60);
        char.updatedAt = Date.now();

        playRollSound('land', countTwo);
        triggerHaptic(countTwo > 0 ? [20, 30, 25] : 18);
      } catch (err) {
        console.error('[EntropiaDiceEngine] Помилка кидка:', err);
      } finally {
        if (rollFailSafeTimer) clearTimeout(rollFailSafeTimer);
        st.diceRoller.isRolling = false;

        if (!patchDOM() && typeof window.safeRenderApp === 'function') {
          window.safeRenderApp();
        }
        patchRollLogIfMounted();

        if (settleTimer) clearTimeout(settleTimer);
        const settleDelay = Math.min(1200, 650 + diceCount * 55);
        settleTimer = setTimeout(() => {
          st.diceRoller.justRolled = false;
        }, settleDelay);
      }

      // Ізольована мережева синхронізація після оновлення екрана
      if (rollRecord) {
        try { window.IrminsulGateway?.recordEvent('DICE_ROLL', rollRecord); } catch (_) {}

        if (window.NetworkCore && typeof window.NetworkCore.syncRoll === 'function') {
          try { window.NetworkCore.syncRoll(rollRecord); } catch (_) {}
          try { window.NetworkCore.syncCharacter(char.id); } catch (_) {}
        } else {
          // Фолбек для сумісності зі старим index.html до фінальної збірки
          if (typeof window.syncSingleCharacterToCloud === 'function') {
            try { window.syncSingleCharacterToCloud(char.id); } catch (_) {}
          }
          if (typeof window.syncMetaToCloud === 'function') {
            try { window.syncMetaToCloud(); } catch (_) {}
          }
        }
      }
    }, 380);
  }

  // Публічне API модуля
  window.EntropiaDiceEngine = {
    init: injectStyles,
    getWoundCount,
    getWoundPenalty,
    isSkillApplied,
    getActiveSkillModifiers,
    getDicePool,
    renderTrayHTML,
    patchDOM,
    refreshPoolOnly,
    selectStat,
    changeExtraMod,
    toggleSound,
    roll
  };

  // Глобальні аліаси для зворотньої сумісності з кнопками в index.html
  window.selectDiceStat = selectStat;
  window.changeExtraDiceMod = changeExtraMod;
  window.rollVitruviumDice = roll;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectStyles);
  } else {
    injectStyles();
  }
})();