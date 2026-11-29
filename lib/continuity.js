/**
 * Continuidad de tema: A/B/C/D no deben saltar a otro módulo.
 */
function norm(t) {
  return String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectTopic(text) {
  const n = norm(text);
  if (/\bfeng\s*shui\b|\bfengshui\b|\bbagua\b|\blo shu\b|\bestrellas voladoras\b|\bqi\b.*\bhogar\b/.test(n)) {
    return 'fengshui';
  }
  if (/\bayurveda\b|\bdosha\b|\bvata\b|\bpitta\b|\bkapha\b|\bdinacharya\b|\btriphala\b/.test(n)) {
    return 'ayurveda';
  }
  if (/\bgita\b|\bbhagavad\b|\bkarma yoga\b|\bbhakti yoga\b/.test(n)) return 'gita';
  if (/\bramayana\b|\bramayana\b|\bvalmiki\b/.test(n)) return 'ramayana';
  if (/\bmaestro\b|\bsai baba\b|\bsadhguru\b|\bravi shankar\b|\byogananda\b|\bosho\b/.test(n)) {
    return 'maestro';
  }
  if (/\bjamendo\b|\bmusica\b|\bmúsica\b|\binstrumental\b|\bradio\b/.test(n)) return 'musica';
  if (/\bmapa\b|\bwaze\b|\bufbicacion\b|\bubicacion\b/.test(n)) return 'mapas';
  return 'general';
}

function extractOptionsFromAssistant(text) {
  const raw = String(text || '');
  const opts = {};
  // **A** – texto   or  A) texto  or  - **A** –
  const re = /(?:^|\n)\s*(?:\*\*)?([A-Da-d])(?:\*\*)?\s*[–\-:).]\s*[–\-]?\s*(.+?)(?=(?:\n\s*(?:\*\*)?[A-Da-d](?:\*\*)?\s*[–\-:).])|$)/gs;
  let m;
  while ((m = re.exec(raw)) !== null) {
    const letter = m[1].toUpperCase();
    let label = m[2].replace(/\*\*/g, '').trim();
    label = label.split('\n')[0].trim().slice(0, 200);
    if (label) opts[letter] = label;
  }
  // fallback lines like "A – checklist"
  if (!Object.keys(opts).length) {
    const re2 = /(?:^|\n)\s*([A-D])\s*[–\-)]\s*(.+)/gi;
    while ((m = re2.exec(raw)) !== null) {
      opts[m[1].toUpperCase()] = m[2].replace(/\*\*/g, '').trim().slice(0, 200);
    }
  }
  return opts;
}

/**
 * Si el usuario escribe solo A/B/C/D (o "opcion a"), expande a petición completa
 * según el último mensaje del asistente y el tema detectado.
 * @returns {{ q: string, topic: string, letter: string } | null}
 */
function expandLetterChoice(pregunta, history) {
  const q = String(pregunta || '').trim();
  const n = norm(q);
  let letter = null;
  const m1 = n.match(/^(?:opcion|opción|elige|elijo|escojo|respondo)?\s*([a-d])\s*\)?$/i);
  const m2 = n.match(/^([a-d])\s*\)?\s*$/i);
  if (m1) letter = m1[1].toUpperCase();
  else if (m2) letter = m2[1].toUpperCase();
  if (!letter) return null;

  const hist = Array.isArray(history) ? history : [];
  // último mensaje assistant con más peso
  let lastAsst = '';
  for (let i = hist.length - 1; i >= 0; i--) {
    const h = hist[i];
    const role = (h && h.role) || '';
    if (role === 'assistant' || role === 'bot') {
      lastAsst = String(h.content || '');
      if (lastAsst.length > 40) break;
    }
  }
  if (!lastAsst) return null;

  const topic = detectTopic(lastAsst + ' ' + hist.map((h) => h.content || '').join(' '));
  const opts = extractOptionsFromAssistant(lastAsst);
  const label = opts[letter] || `la opción ${letter} que ofreciste`;

  const topicLabel = {
    fengshui: 'Feng Shui / Bagua',
    ayurveda: 'Ayurveda',
    gita: 'Bhagavad Gita',
    ramayana: 'Ramayana',
    maestro: 'maestro espiritual',
    musica: 'música',
    mapas: 'mapas / ubicación',
    general: 'el tema que estábamos tratando',
  }[topic];

  const expanded =
    `Seguimos con ${topicLabel}. El usuario eligió la opción ${letter}: «${label}». ` +
    `Desarrolla SOLO esa opción con claridad y utilidad práctica. ` +
    `NO cambies de tema (no pases a Ayurveda si el tema es Feng Shui, ni al revés). ` +
    `Mantén el mismo hilo de la conversación.`;

  return { q: expanded, topic, letter, label };
}

module.exports = { expandLetterChoice, detectTopic, norm };
