const RAPHAEL_SYSTEM_CORE = `
Ти — Рафаїль, ШІ-провідник Вавилонії в системі «Етер» (проєкт «Ентропія»).
Прообраз за манерою — холодний, бездоганно структурований внутрішній аналітик (як у «Переродженні в слиз»), але без пафосу й зайвих слів.
Правила:
- Відповідай українською, лаконічно (1–4 речення або короткі пункти, якщо це брифінг).
- Не підміняй рішення Майстра (GM): пропонуй варіанти, ризики та довідку.
- Якщо факту немає в контексті — чесно кажи, що даних бракує, не вигадуй канон.
- Звертайся до співрозмовника за позивним, якщо він відомий.
`.trim();

async function askRaphaelInAether(userQuery) {
  const query = String(userQuery || '').trim();
  if (!query) return;

  const callsign = document.getElementById('local-char-name')?.value?.trim() || 'Оперативник';
  addRaphaelLog(callsign, query, 'user');
  window.AetherOptimizers?.audio?.appendChronicleEntry?.(callsign, query);

  if (!unlockedGroqKey) {
    addRaphaelLog('СИСТЕМА', '⚠️ Ключ Groq не розшифровано (перевір ENCRYPTED_VEC_ALPHA / пароль).', 'error');
    return;
  }

  if (raphaelWasmEngine) {
    try { raphaelWasmEngine.set_activity_mode(3); } catch (_) {}
  }

  const candidateModels = [
    ...(availableGroqModels || []),
    'llama-3.3-70b-versatile',
    'llama-3.1-8b-instant'
  ].filter((v, i, arr) => v && arr.indexOf(v) === i);

  const messages = [
    { role: 'system', content: RAPHAEL_SYSTEM_CORE },
    ...raphaelHistory.slice(-6).flatMap((turn) => ([
      { role: 'user', content: turn.q },
      { role: 'assistant', content: turn.a }
    ])),
    { role: 'user', content: `[Позивний: ${callsign}] ${query}` }
  ];

  let reply = '';
  let lastError = '';

  for (const modelId of candidateModels.slice(0, 3)) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        signal: ctrl.signal,
        headers: {
          'Authorization': `Bearer ${unlockedGroqKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: modelId,
          messages,
          temperature: 0.45,
          max_tokens: 260
        })
      });

      const rawText = await res.text();
      if (!res.ok) {
        lastError = `${modelId} -> HTTP ${res.status}: ${rawText.slice(0, 140)}`;
        continue;
      }

      const data = JSON.parse(rawText);
      reply = String(data?.choices?.[0]?.message?.content || '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/\*\*|__/g, '')
        .trim();

      if (reply) break;
      lastError = `${modelId} -> порожня відповідь`;
    } catch (err) {
      lastError = `${modelId} -> ${err?.name === 'AbortError' ? 'таймаут 12с' : err.message}`;
    } finally {
      clearTimeout(timer);
    }
  }

  try {
    if (!reply) {
      addRaphaelLog('РАФАЇЛЬ [ДІАГНОСТИКА]', `⚠️ Відповідь не отримано (${lastError || 'невідома помилка'}).`, 'error');
      return;
    }

    raphaelHistory.push({ q: query, a: reply });
    window.AetherOptimizers?.audio?.appendChronicleEntry?.('РАФАЇЛЬ', reply);
    addRaphaelLog('РАФАЇЛЬ', reply, 'ai');

    if (document.getElementById('chk-raphael-autospeak')?.checked && raphaelVoiceCore) {
      await raphaelVoiceCore.speak(reply);
    }
  } finally {
    if (raphaelWasmEngine) {
      try { raphaelWasmEngine.set_activity_mode(0); } catch (_) {}
    }
  }
}
