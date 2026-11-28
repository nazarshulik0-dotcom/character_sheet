/**
 * ВІТРУВІЙ • ЕНТРОПІЯ v3.4.1
 * Модуль 1: Чіткий 2D-рушій кубиків із SVG-кристалами (dice_engine.js)
 * Функції:
 *  - Розрахунок пулу кубиків від характеристик, травм, навичок та ситуативних модів
 *  - Чіткі 2D-плитки з векторними SVG-символами (+2 повний кристал, +1 половина, 0 порожньо)
 *  - Плавна 2D-анімація кидка (тільки transform/opacity на GPU, без лагів на телефонах)
 *  - Точковий патч #dice-roller-mount (кліки по ХП не перезапускають анімацію)
 *  - Захист try/catch/finally + аварійний таймер + хук Rust/WASM + WebAudio SFX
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

  // Розподіл 6 граней системи «Вітрувій»: 1x (+2), 2x (+1), 3x (0)
  const DIE_FACES = [
    { points: 2, mode: 'full'  },
    { points: 1, mode: 'half'  },
    { points: 1, mode: 'half'  },
    { points: 0, mode: 'empty' },
    { points: 0, mode: 'empty' },
    { points: 0, mode: 'empty' }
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
   * 1. АВТОІН'ЄКЦІЯ ЧИСТИХ 2D-СТИЛІВ (RETINA-CRISP, GPU-ONLY)
   ********************************************************************/
  function injectStyles() {
    const old3d = document.getElementById('entropia-dice-3d-styles');
    if (old3d) old3d.remove();
    if (document.getElementById('entropia-dice-2d-styles')) return;

    const style = document.createElement('style');
    style.id = 'entropia-dice-2d-styles';
    style.textContent = `
      .dice-2d-tray {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        justify-content: center;
        align-items: center;
        padding: 6px 2px;
      }

      .die-2d-card {
        position: relative;
        width: 58px;
        height: 68px;
        border-radius: 14px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        user-select: none;
        will-change: transform, opacity;
        border: 1.5px solid rgba(51, 65, 85, 0.75);
        background: linear-gradient(160deg, rgba(15, 23, 42, 0.96), rgba(5, 9, 15, 0.98));
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.05);
      }

      /* Грань +2: Повний кристал Ентропії */
      .die-2d-card.tier-2 {
        border-color: rgba(34, 211, 238, 0.85);
        background: radial-gradient(circle at 50% 28%, rgba(34, 211, 238, 0.24), rgba(6, 78, 59, 0.36) 58%, rgba(5, 9, 15, 0.98));
        box-shadow: 0 0 18px rgba(34, 211, 238, 0.22), inset 0 1px 0 rgba(165, 243, 252, 0.35);
      }

      /* Грань +1: Половинка символу */
      .die-2d-card.tier-1 {
        border-color: rgba(125, 211, 252, 0.45);
        background: linear-gradient(160deg, rgba(30, 41, 59, 0.92), rgba(10, 17, 30, 0.98));
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3), inset 0 1px 0 rgba(186, 230, 253, 0.16);
      }

      /* Грань 0: Порожньо */
      .die-2d-card.tier-0 {
        border-color: rgba(51, 65, 85, 0.45);
        background: linear-gradient(160deg, rgba(15, 23, 42, 0.65), rgba(5, 9, 15, 0.92));
        opacity: 0.72;
      }

      /* Кутові мітки на плитках +2 */
      .die-2d-card.tier-2::before {
        content: '';
        position: absolute;
        inset: 3px;
        border-radius: 10px;
        border: 1px solid rgba(34, 211, 238, 0.2);
        pointer-events: none;
      }

      /* Активний кидок (плавне 2D погойдування) */
      .die-2d-card.is-rolling {
        border-color: rgba(34, 211, 238, 0.5);
        background: radial-gradient(circle at 50% 40%, rgba(34, 211, 238, 0.15), rgba(15, 23, 42, 0.95));
        animation: die2dHop 0.38s ease-in-out infinite;
        animation-delay: var(--delay, 0ms);
      }

      /* Приземлення з м'яким пружинним відскоком */
      .die-2d-card.is-landing {
        animation: die2dDrop 0.42s cubic-bezier(0.22, 1.15, 0.36, 1) both;
        animation-delay: var(--delay, 0ms);
      }

      .die-2d-card.is-settled {
        transform: none;
      }

      /* Кільцевий імпульс-спалах на +2 */
      .die-2d-ring {
        position: absolute;
        inset: -2px;
        border-radius: 16px;
        border: 2px solid #22d3ee;
        pointer-events: none;
        opacity: 0;
        animation: die2dBurst 0.55s ease-out forwards;
        animation-delay: calc(var(--delay, 0ms) + 140ms);
      }

      .die-2d-pts {
        font-size: 10px;
        font-weight: 900;
        line-height: 1;
        letter-spacing: 0.03em;
        padding: 2px 7px;
        border-radius: 999px;
      }

      @keyframes die2dHop {
        0%, 100% { transform: translate3d(0, 0, 0) rotate(-4deg) scale(0.94); }
        50%      { transform: translate3d(0, -8px, 0) rotate(4deg) scale(1.04); }
      }

      @keyframes die2dDrop {
        0% {
          transform: translate3d(0, -20px, 0) rotate(var(--tilt, -6deg)) scale(0.78);
          opacity: 0;
        }
        68% {
          transform: translate3d(0, 3px, 0) rotate(1.5deg) scale(1.05);
          opacity: 1;
        }
        100% {
          transform: translate3d(0, 0, 0) rotate(0deg) scale(1);
          opacity: 1;
        }
      }

      @keyframes die2dBurst {
        0%   { transform: scale(0.92); opacity: 0.9; }
        100% { transform: scale(1.28); opacity: 0; }
      }

      @media (prefers-reduced-motion: reduce) {
        .die-2d-card.is-rolling,
        .die-2d-card.is-landing,
        .die-2d-ring {
          animation: none !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  /********************************************************************
   * 2. ЧІТКІ ВЕКТОРНІ SVG-ІКОНКИ ДЛЯ ГРАНЕЙ КУБИКА
   ********************************************************************/
  function getFaceSvg(mode) {
    if (mode === 'full') {
      return `
        <svg viewBox="0 0 36 36" class="w-8 h-8" aria-hidden="true">
          <defs>
            <linearGradient id="entropiaCrystalFull" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#67e8f9" />
              <stop offset="55%" stop-color="#22d3ee" />
              <stop offset="100%" stop-color="#34d399" />
            </linearGradient>
          </defs>
          <polygon points="18,3 31,18 18,33 5,18" fill="url(#entropiaCrystalFull)" fill-opacity="0.24" stroke="url(#entropiaCrystalFull)" stroke-width="2" stroke-linejoin="round" />
          <polygon points="18,8 26,18 18,28 10,18" fill="url(#entropiaCrystalFull)" />
          <polygon points="18,8 26,18 18,18" fill="#ecfeff" fill-opacity="0.45" />
          <circle cx="18" cy="18" r="2.2" fill="#05090f" />
        </svg>
      `;
    }

    if (mode === 'half') {
      return `
        <svg viewBox="0 0 36 36" class="w-8 h-8" aria-hidden="true">
          <polygon points="18,3 31,18 18,33 5,18" fill="none" stroke="#475569" stroke-width="1.6" stroke-dasharray="3 2" stroke-linejoin="round" />
          <polygon points="18,3 18,33 5,18" fill="#38bdf8" fill-opacity="0.22" stroke="#7dd3fc" stroke-width="1.8" stroke-linejoin="round" />
          <polygon points="18,8 18,28 10,18" fill="#7dd3fc" />
          <line x1="18" y1="3" x2="18" y2="33" stroke="#bae6fd" stroke-width="1.2" />
        </svg>
      `;
    }

    if (mode === 'spin') {
      return `
        <svg viewBox="0 0 36 36" class="w-7 h-7 animate-spin" style="animation-duration:0.75s;" aria-hidden="true">
          <polygon points="18,4 30,18 18,32 6,18" fill="none" stroke="#22d3ee" stroke-width="2" stroke-dasharray="10 6" />
          <circle cx="18" cy="18" r="3" fill="#34d399" />
        </svg>
      `;
    }

    // Порожня грань (0)
    return `
      <svg viewBox="0 0 36 36" class="w-7 h-7" aria-hidden="true">
        <polygon points="18,6 29,18 18,30 7,18" fill="none" stroke="#334155" stroke-width="1.6" stroke-linejoin="round" />
        <line x1="13" y1="18" x2="23" y2="18" stroke="#475569" stroke-width="2" stroke-linecap="round" />
      </svg>
    `;
  }

  /********************************************************************
   * 3. ДОПОМІЖНІ ФУНКЦІЇ, СИНТЕЗ ЗВУКУ ТА ВІБРАЦІЯ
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
        for (let i = 0; i < 3; i++) {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(240 + i * 70, now + i * 0.065);
          osc.frequency.exponentialRampToValueAtTime(95, now + i * 0.065 + 0.04);
          gain.gain.setValueAtTime(0.055, now + i * 0.065);
          gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.065 + 0.045);
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(now + i * 0.065);
          osc.stop(now + i * 0.065 + 0.05);
        }
      } else if (phase === 'land') {
        const baseFreq = critCount > 0 ? 523.25 : 210.0;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = critCount > 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(baseFreq, now);
        if (critCount > 0) {
          osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.5, now + 0.13);
        }
        gain.gain.setValueAtTime(critCount > 0 ? 0.085 : 0.045, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.24);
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
   * 4. МАТЕМАТИКА ПУЛУ (СТАТИ, ТРАВМИ, НАВИЧКИ, МОДИФІКАТОРИ)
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
          return rustRaw.map(item => {
            const pts = Number(item?.points) || 0;
            return {
              points: pts >= 2 ? 2 : (pts === 1 ? 1 : 0),
              mode: pts >= 2 ? 'full' : (pts === 1 ? 'half' : 'empty')
            };
          });
        }
      } catch (_) {}
    }

    const out = [];
    for (let i = 0; i < diceCount; i++) {
      const f = DIE_FACES[secureRandomInt(DIE_FACES.length)];
      out.push({ points: f.points, mode: f.mode });
    }
    return out;
  }

  /********************************************************************
   * 5. РЕНДЕР ЧІТКИХ 2D-КУБІВ ТА ПАНЕЛІ СТОЛУ КИДКІВ
   ********************************************************************/
  function renderRollingTileHTML(idx) {
    const delayMs = (idx % 4) * 55;
    return `
      <div class="die-2d-card is-rolling" style="--delay:${delayMs}ms;">
        ${getFaceSvg('spin')}
        <span class="die-2d-pts bg-slate-900 text-cyan-400 border border-cyan-500/30">...</span>
      </div>
    `;
  }

  function renderResultTileHTML(r, idx, animateLanding) {
    const pts = Number(r?.points) || 0;
    const mode = r?.mode || (pts >= 2 ? 'full' : (pts === 1 ? 'half' : 'empty'));
    const tierClass = pts >= 2 ? 'tier-2' : (pts === 1 ? 'tier-1' : 'tier-0');
    const stateClass = animateLanding ? 'is-landing' : 'is-settled';
    const delayMs = idx * 50;
    const tiltDeg = (idx % 2 === 0 ? -7 : 7) + 'deg';

    const badgeClass = pts >= 2
      ? 'bg-cyan-400/20 text-cyan-200 border border-cyan-400/50'
      : pts === 1
      ? 'bg-sky-500/15 text-sky-200 border border-sky-400/35'
      : 'bg-slate-900 text-slate-500 border border-slate-800';

    const label = pts >= 2 ? 'Повний символ (+2)' : pts === 1 ? 'Половинка (+1)' : 'Порожньо (0)';

    return `
      <div
        class="die-2d-card ${tierClass} ${stateClass}"
        style="--delay:${delayMs}ms; --tilt:${tiltDeg};"
        title="${label}"
      >
        ${(animateLanding && pts >= 2) ? `<div class="die-2d-ring" style="--delay:${delayMs}ms;"></div>` : ''}
        ${getFaceSvg(mode)}
        <span class="die-2d-pts ${badgeClass}">+${pts}</span>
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
              <h2 class="text-sm font-black uppercase tracking-wider text-white">🎲 Стіл Кидків «Вітрувія»</h2>
              ${wasmBadge}
            </div>
            <p class="text-xs text-slate-400">Миттєвий 2D-лоток — кліки по ХП не скидають куби</p>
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
          ${isRolling ? '🎲 Кидаємо кубики...' : `🎲 Кинути ${pool} куб. на «${selStat.name}»`}
        </button>

        <!-- 2D-лоток результатів -->
        <div class="p-4 rounded-2xl bg-slate-950/95 border border-slate-800 min-h-[146px] flex flex-col justify-between space-y-3 relative z-10">
          ${
            isRolling
              ? `
                <div class="dice-2d-tray py-3">
                  ${Array.from({ length: Math.max(1, st.diceRoller.rollingCount || 1) })
                    .map((_, i) => renderRollingTileHTML(i))
                    .join('')}
                </div>
              `
              : lastRoll
              ? `
                <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                  <div>
                    <span class="text-xs font-bold text-white">${lastRoll.statIcon} ${esc(lastRoll.statName)}</span>
                    <span class="text-[11px] text-slate-500 ml-1.5">(${esc(lastRoll.time)})</span>
                  </div>
                  <div class="flex items-center gap-2">
                    <span class="text-[11px] font-semibold text-slate-400">
                      <span class="text-cyan-300">◆×${lastRoll.countTwo || 0}</span> ·
                      <span class="text-sky-300">◧×${lastRoll.countOne || 0}</span> ·
                      <span class="text-slate-500">◇×${lastRoll.countZero || 0}</span>
                    </span>
                    <span class="px-3 py-1 rounded-xl font-black text-lg bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                      ${lastRoll.totalScore}
                    </span>
                  </div>
                </div>
                <div class="dice-2d-tray">
                  ${
                    (lastRoll.results && lastRoll.results.length > 0)
                      ? lastRoll.results.map((r, idx) => renderResultTileHTML(r, idx, justRolled)).join('')
                      : `<div class="text-xs text-red-400 font-bold py-4">Пул кубиків дорівнює 0! ${lastRoll.flatBonus ? `(Бонус балів: +${lastRoll.flatBonus})` : ''}</div>`
                  }
                </div>
              `
              : `
                <div class="flex flex-col items-center justify-center py-6 text-center text-slate-500 gap-1.5">
                  ${getFaceSvg('full')}
                  <div class="text-xs font-semibold">Стіл кидків готовий</div>
                </div>
              `
          }
        </div>
      </div>
    `;
  }

  /********************************************************************
   * 6. ТОЧКОВИЙ ПАТЧ DOM ТА ЗАХИЩЕНИЙ ПРОЦЕС КИДКА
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
        const settleDelay = Math.min(1000, 520 + diceCount * 50);
        settleTimer = setTimeout(() => {
          st.diceRoller.justRolled = false;
        }, settleDelay);
      }

      if (rollRecord) {
        try { window.IrminsulGateway?.recordEvent('DICE_ROLL', rollRecord); } catch (_) {}

        if (window.NetworkCore && typeof window.NetworkCore.syncRoll === 'function') {
          try { window.NetworkCore.syncRoll(rollRecord); } catch (_) {}
          try { window.NetworkCore.syncCharacter(char.id); } catch (_) {}
        } else {
          if (typeof window.syncSingleCharacterToCloud === 'function') {
            try { window.syncSingleCharacterToCloud(char.id); } catch (_) {}
          }
          if (typeof window.syncMetaToCloud === 'function') {
            try { window.syncMetaToCloud(); } catch (_) {}
          }
        }
      }
    }, 340);
  }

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

  window.selectDiceStat = selectStat;
  window.changeExtraDiceMod = changeExtraMod;
  window.rollVitruviumDice = roll;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectStyles);
  } else {
    injectStyles();
  }
})();
