/**
 * Escrituras + FAQ Gita (español) + gita_db (EN→ES por verso)
 */
const path = require('path');
const fs = require('fs');

const DATA = path.join(__dirname, '..', 'data');

function norm(t) {
  return String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Traduce EN→ES; varias rutas + OpenRouter si hay clave */
async function translateEnEs(text) {
  const s = String(text || '').trim();
  if (!s) return s;
  if (!translateEnEs._cache) translateEnEs._cache = new Map();
  const cacheKey = norm(s).slice(0, 280);
  if (translateEnEs._cache.has(cacheKey)) return translateEnEs._cache.get(cacheKey);

  // ya parece español
  if (
    /[áéíóúñ¿¡]/i.test(s) &&
    /\b(el|la|de|que|los|las|una|por|con|dijo|señor|mis|hijos|cuando|campo)\b/i.test(s) &&
    !/\b(tell me|what did|when they|the lord said|o king)\b/i.test(s)
  ) {
    translateEnEs._cache.set(cacheKey, s);
    return s;
  }

  const looksEn = (o) =>
    /\b(the|and|said|when|lord|your|with|from|this|that|were|was|tell me|o king|look)\b/i.test(o) &&
    !/[áéíóúñ¿¡]/i.test(o);

  const tryOut = (out) => {
    if (!out || typeof out !== 'string') return null;
    let o = out.trim();
    if (o.length < 3) return null;
    // quitar prefijos típicos de APIs
    o = o.replace(/^(traducci[oó]n|translation|español|spanish)\s*:\s*/i, '').trim();
    if (norm(o) === norm(s)) return null;
    if (looksEn(o) && !/[áéíóúñ¿¡]/i.test(o)) return null;
    return o;
  };

  const save = (o) => {
    translateEnEs._cache.set(cacheKey, o);
    return o;
  };

  const fetchJson = async (url, opts, ms) => {
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), ms || 9000);
    try {
      const r = await fetch(url, { ...opts, signal: ctrl.signal });
      clearTimeout(to);
      if (!r.ok) return null;
      return await r.json();
    } catch (_) {
      clearTimeout(to);
      return null;
    }
  };

  // 1) Google gtx
  try {
    const url =
      'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=es&dt=t&q=' +
      encodeURIComponent(s.slice(0, 900));
    const data = await fetchJson(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; VimanaChat/1.0)' } }, 8000);
    if (Array.isArray(data) && Array.isArray(data[0])) {
      const joined = data[0].map((x) => (x && x[0]) || '').join('');
      const ok = tryOut(joined);
      if (ok) return save(ok);
    }
  } catch (_) {}

  // 2) MyMemory
  try {
    const url =
      'https://api.mymemory.translated.net/get?q=' +
      encodeURIComponent(s.slice(0, 450)) +
      '&langpair=en|es';
    const data = await fetchJson(url, {}, 8000);
    const ok = tryOut(data && data.responseData && data.responseData.translatedText);
    if (ok) return save(ok);
  } catch (_) {}

  // 3) Lingva mirrors
  for (const host of ['lingva.ml', 'lingva.garudalinux.org', 'translate.plausibility.cloud']) {
    try {
      const url = 'https://' + host + '/api/v1/en/es/' + encodeURIComponent(s.slice(0, 500));
      const data = await fetchJson(url, {}, 8000);
      const ok = tryOut(data && (data.translation || data.translatedText));
      if (ok) return save(ok);
    } catch (_) {}
  }

  // 4) LibreTranslate públicos
  for (const base of ['https://libretranslate.com', 'https://translate.argosopentech.com']) {
    try {
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 8000);
      const r = await fetch(base + '/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: s.slice(0, 900), source: 'en', target: 'es', format: 'text' }),
        signal: ctrl.signal,
      });
      clearTimeout(to);
      if (r.ok) {
        const data = await r.json();
        const ok = tryOut(data && (data.translatedText || data.translation));
        if (ok) return save(ok);
      }
    } catch (_) {}
  }

  // 5) OpenRouter (misma clave que el chat) — respaldo fiable
  const orKey = process.env.OPENROUTER_API_KEY || process.env.OPENROUTER_KEY || '';
  if (orKey) {
    try {
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 20000);
      const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + orKey,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://vimana-chat.onrender.com',
          'X-Title': 'Apsara Vimana Gita',
        },
        body: JSON.stringify({
          model: process.env.OPENROUTER_MODEL || 'nvidia/nemotron-3-nano-30b-a3b:free',
          temperature: 0.1,
          max_tokens: 400,
          messages: [
            {
              role: 'system',
              content:
                'Traduce del inglés al español latinoamericano, natural y fiel. Solo la traducción, sin comillas ni notas.',
            },
            { role: 'user', content: s.slice(0, 900) },
          ],
        }),
        signal: ctrl.signal,
      });
      clearTimeout(to);
      if (r.ok) {
        const data = await r.json();
        const content =
          data &&
          data.choices &&
          data.choices[0] &&
          data.choices[0].message &&
          data.choices[0].message.content;
        const ok = tryOut(content);
        if (ok) return save(ok);
      }
    } catch (_) {}
  }

  return s;
}

/** Traducir sánscrito/inglés → español (Google gtx) */
async function translateToEs(text, sourceLang) {
  const s = String(text || '').trim();
  if (!s) return s;
  if (/[áéíóúñ¿¡]/i.test(s) && /\b(el|la|de|que|los|las)\b/i.test(s)) return s;
  const sl = sourceLang || 'auto';
  try {
    const url =
      'https://translate.googleapis.com/translate_a/single?client=gtx&sl=' +
      encodeURIComponent(sl) +
      '&tl=es&dt=t&q=' +
      encodeURIComponent(s.slice(0, 900));
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 12000);
    const r = await fetch(url, { signal: ctrl.signal });
    clearTimeout(to);
    if (r.ok) {
      const data = await r.json();
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const joined = data[0].map((x) => (x && x[0]) || '').join('');
        if (joined && joined.trim().length > 3) return joined.trim();
      }
    }
  } catch (_) {}
  return translateEnEs(s);
}

async function formatRamVerse(v) {
  let head = `📜 **Ramayana** · ${v.kanda || 'kanda'} · sarga ${v.sarg}.${v.shloka}`;
  let body = `\n\n${v.text}`;
  const es = await translateToEs(v.text, 'sa');
  if (es && norm(es) !== norm(v.text)) {
    body += `\n\n**Español:** ${es}`;
  }
  return head + body;
}



function readJsonSafe(fp) {
  try {
    return JSON.parse(fs.readFileSync(fp, 'utf8'));
  } catch {
    return null;
  }
}

function listFiles(dir, re) {
  try {
    return fs.readdirSync(dir).filter((f) => re.test(f)).map((f) => path.join(dir, f));
  } catch {
    return [];
  }
}

let faqCache = null;

let introOrigenesCache = null;
function loadGitaIntroOrigenes() {
  if (introOrigenesCache) return introOrigenesCache;
  const fp = path.join(DATA, 'gita_intro_origenes.json');
  introOrigenesCache = readJsonSafe(fp) || null;
  return introOrigenesCache;
}

function matchGitaIntroModule(n) {
  const data = loadGitaIntroOrigenes();
  if (!data || !data.keywords) return null;
  let best = null;
  let bestLen = 0;
  for (const [mod, kws] of Object.entries(data.keywords)) {
    for (const kw of kws) {
      const k = norm(kw);
      if (!k) continue;
      if (n.includes(k) && k.length >= bestLen) {
        best = mod;
        bestLen = k.length;
      }
    }
  }
  return best;
}

function formatGitaIntroModule(modKey) {
  const data = loadGitaIntroOrigenes();
  if (!data || !data.modulos) return null;
  const m = data.modulos[modKey];
  if (!m) return null;
  let reply = '📜 **' + (data.titulo || 'Bhagavad-gītā') + '**\n\n';
  reply += '**' + m.titulo + '**\n\n';
  if (m.texto) reply += m.texto;
  if (Array.isArray(m.puntos)) {
    m.puntos.forEach((pt, i) => {
      reply += '\n\n' + (i + 1) + '. **' + pt.nombre + '**\n' + pt.texto;
    });
  }
  reply += '\n\n_Base local Vimana — Gītā y tradición épica (paramparā)._';
  const opts = (data.opciones_menu || []).filter((o) => norm(o) !== norm(m.titulo)).slice(0, 5);
  opts.push('gita capítulo 1', 'ayuda');
  return {
    reply,
    links: [],
    options: opts,
    _gitaExplain: true,
    _aiEnrich: true,
    _forceAi: false,
    _gitaIntroMod: modKey,
    _aiContext: (data.postura_ia || '') + ' Módulo: ' + modKey + '. Continúa la conversación desde este módulo si el usuario profundiza.',
  };
}

function formatGitaIntroFull() {
  const data = loadGitaIntroOrigenes();
  if (!data || !data.modulos) return null;
  const order = ['introduccion', 'kurukshetra', 'cuatro_claves', 'habitos', 'gunas', 'linaje_cosmico', 'llamado'];
  let reply = '📜 **' + (data.titulo || 'Bhagavad-gītā') + '**\n\n';
  for (const key of order) {
    const m = data.modulos[key];
    if (!m) continue;
    reply += '**' + m.titulo + '**\n\n';
    if (m.texto) reply += m.texto + '\n\n';
    if (Array.isArray(m.puntos)) {
      m.puntos.forEach((pt, i) => {
        reply += (i + 1) + '. **' + pt.nombre + '** — ' + pt.texto + '\n';
      });
      reply += '\n';
    }
  }
  reply += '_Puedes pedir un módulo concreto: linaje cósmico, guṇas, cuatro claves, Kurukshetra…_';
  return {
    reply,
    links: [],
    options: data.opciones_menu || ['linaje cósmico del gita', 'guṇas y hábitos', 'gita capítulo 4', 'ayuda'],
    _gitaExplain: true,
    _aiEnrich: true,
    _gitaIntroMod: 'full',
    _aiContext: (data.postura_ia || '') + ' Introducción completa. Si profundiza, elige un módulo sin inventar ni juzgar experiencias.',
  };
}


function loadFaq() {
  if (faqCache) return faqCache;
  faqCache = readJsonSafe(path.join(DATA, 'gita_faq.json')) || [];
  return faqCache;
}

let gitaVerses = null;
function loadGitaVerses() {
  if (gitaVerses) return gitaVerses;
  const db = readJsonSafe(path.join(DATA, 'gita_db.json'));
  const map = new Map();
  if (Array.isArray(db)) {
    db.forEach((v) => {
      map.set(`${v.chapter}:${v.verse}`, {
        chapter: v.chapter,
        verse: v.verse,
        shloka: v.shloka,
        translation: v.translation,
        theme: v.theme,
        source: 'Bhagavad Gita',
      });
    });
  }
  listFiles(path.join(DATA, 'gita'), /^bhagavad_gita_chapter_\d+\.json$/i).forEach((fp) => {
    const data = readJsonSafe(fp);
    if (!data) return;
    const arr = data.BhagavadGita || data.verses || [];
    if (!Array.isArray(arr)) return;
    arr.forEach((item) => {
      const key = `${item.chapter}:${item.verse}`;
      const sans = String(item.text || item.shloka || '').replace(/^मूल\s*श्लोकः\s*/u, '');
      if (map.has(key)) {
        const cur = map.get(key);
        if (sans && (!cur.shloka || cur.shloka.length < sans.length)) cur.shloka = sans;
        if (item.translation && !cur.translation) cur.translation = item.translation;
      } else if (item.chapter != null) {
        map.set(key, {
          chapter: item.chapter,
          verse: item.verse,
          shloka: sans,
          translation: item.translation || '',
          theme: '',
          source: 'Bhagavad Gita',
        });
      }
    });
  });
  gitaVerses = Array.from(map.values());
  return gitaVerses;
}

function getVerse(ch, ve) {
  return loadGitaVerses().find((v) => v.chapter === ch && v.verse === ve) || null;
}

/** Sinónimos tema → palabras a buscar */
const THEME_ALIASES = {
  devocion: ['devocion', 'devoción', 'bhakti', 'devoto', 'ofrenda', 'refugio', 'entrega', 'amor a dios', 'bhakti yoga'],
  karma: ['karma', 'accion', 'acción', 'frutos', 'ecuanimidad', 'trabajo', 'karma yoga'],
  dharma: ['dharma', 'deber', 'svadharma', 'rectitud', 'avatar'],
  alma: ['alma', 'atman', 'reencarnacion', 'reencarnación', 'inmortal', 'cuerpo', 'muerte'],
  deseo: ['deseo', 'kama', 'ira', 'apego', 'pasion', 'pasión'],
  renuncia: ['renuncia', 'sannyasa', 'tyaga'],
};

function expandKeys(n) {
  const keys = new Set(n.split(' ').filter((t) => t.length > 2));
  for (const [theme, aliases] of Object.entries(THEME_ALIASES)) {
    if (aliases.some((a) => n.includes(norm(a))) || keys.has(theme)) {
      aliases.forEach((a) => keys.add(norm(a)));
      keys.add(theme);
    }
  }
  // quitar ruido
  ['que', 'dice', 'sobre', 'gita', 'bhagavad', 'el', 'la', 'los', 'las', 'del', 'de', 'una', 'como'].forEach(
    (w) => keys.delete(w)
  );
  return Array.from(keys);
}

function scoreFaq(item, keys, n) {
  let s = 0;
  const qn = norm(item.question);
  const an = norm(item.answer);
  const kw = (item.keywords || []).map(norm);
  keys.forEach((k) => {
    if (k.length < 3) return;
    if (qn.includes(k)) s += 12;
    if (an.includes(k)) s += 6;
    if (kw.includes(k)) s += 14;
  });
  if (n.includes('devoc') && kw.includes('devocion')) s += 20;
  if (n.includes('bhakti') && kw.includes('bhakti')) s += 20;
  if (n.includes('karma') && kw.includes('karma')) s += 20;
  if (n.includes('reencarn') && (qn.includes('reencarn') || qn.includes('alma'))) s += 20;
  return s;
}


function looksLikeEnglish(s) {
  const t = String(s || '');
  if (!t) return true;
  if (/traduc/i.test(t) && /\bingl[eé]s\b/i.test(t)) return true;
  if (/^translate to spanish/i.test(t)) return true;
  const hits = (t.match(/\b(the|and|said|when|lord|your|with|from|this|that|were|was|are|have|has|into|upon|unto|shall|thou|thee|oh|o|why|then|engage)\b/gi) || []).length;
  const accents = /[áéíóúñü¿¡]/i.test(t);
  if (accents && hits < 3) return false;
  if (hits >= 3) return true;
  return false;
}

/** API estática gratuita (GitHub / vedicscriptures) — rutas actuales 2026 */
async function fetchVedicSlok(ch, ve) {
  // Actual (recomendado por el mantenedor): /bhagavad-gita/<ch>/<verse>/
  // Legacy /slok/ aún responde pero no debe usarse.
  const url = `https://vedicscriptures.github.io/bhagavad-gita/${ch}/${ve}/`;
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'ApsaraVimana/1.0' },
      redirect: 'follow',
    });
    clearTimeout(to);
    if (!r.ok) return null;
    return await r.json();
  } catch (_) {
    clearTimeout(to);
    return null;
  }
}

/** Traduce N textos EN→ES en UNA sola llamada (OpenRouter) — de 3 en 3 */
async function translateBatchEnEs(texts) {
  const list = (texts || []).map((x) => String(x || '').trim());
  if (!list.length) return [];
  const orKey = process.env.OPENROUTER_API_KEY || process.env.OPENROUTER_KEY || '';
  if (!orKey) return list.map(() => null);

  const numbered = list.map((tx, i) => `${i + 1}. ${tx}`).join('\n\n');
  const model =
    (process.env.OPENROUTER_MODEL || 'nvidia/nemotron-3.5-lightning:free').trim();

  try {
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 45000);
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + orKey,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://vimana-chat.onrender.com',
        'X-Title': 'Apsara Vimana Gita ES',
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        max_tokens: 1200,
        messages: [
          {
            role: 'system',
            content:
              'Eres traductor profesional EN→ES (español latinoamericano). ' +
              'Recibes versos del Bhagavad Gita en inglés. ' +
              'Responde ÚNICAMENTE un JSON array de strings en español, mismo orden y misma cantidad. ' +
              'Sin markdown, sin comentarios, sin la palabra English.',
          },
          {
            role: 'user',
            content:
              'Traduce al español cada verso numerado. Respuesta = solo JSON array.\n\n' + numbered,
          },
        ],
      }),
      signal: ctrl.signal,
    });
    clearTimeout(to);
    if (!r.ok) return list.map(() => null);
    const data = await r.json();
    let content =
      data &&
      data.choices &&
      data.choices[0] &&
      data.choices[0].message &&
      data.choices[0].message.content;
    if (!content) return list.map(() => null);
    content = String(content)
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    // extraer array JSON
    const a = content.indexOf('[');
    const b = content.lastIndexOf(']');
    if (a >= 0 && b > a) content = content.slice(a, b + 1);
    let arr;
    try {
      arr = JSON.parse(content);
    } catch (_) {
      // líneas numeradas 1. texto
      arr = content
        .split(/\n+/)
        .map((ln) => ln.replace(/^\d+[\.)]\s*/, '').trim())
        .filter(Boolean);
    }
    if (!Array.isArray(arr)) return list.map(() => null);
    return list.map((_, i) => {
      const o = arr[i] != null ? String(arr[i]).trim() : null;
      if (!o || looksLikeEnglish(o)) return null;
      return o;
    });
  } catch (_) {
    return list.map(() => null);
  }
}

async function formatVerse(v) {
  const pages = await formatVersesPage([v]);
  return pages[0] || `📜 **Bhagavad Gita** · ${v.chapter}.${v.verse}`;
}

/**
 * Formatea 1–3 versos: sánscrito local + traducción ES (lote).
 * Usa vedicscriptures (API pública GitHub) + OpenRouter en bloque de 3.
 */
async function formatVersesPage(verseList) {
  const list = verseList || [];
  if (!list.length) return [];

  // 1) enriquecer EN desde vedicscriptures (paralelo)
  const enriched = await Promise.all(
    list.map(async (v) => {
      const localEn = String(v.translation || '').trim();
      let en = localEn;
      let shloka = v.shloka
        ? String(v.shloka).replace(/^मूल\s*श्लोकः\s*/u, '').trim()
        : '';
      try {
        const remote = await fetchVedicSlok(v.chapter, v.verse);
        if (remote) {
          if (remote.slok) shloka = String(remote.slok).replace(/\s+/g, ' ').trim();
          const siva = remote.siva && remote.siva.et;
          const puro = remote.purohit && remote.purohit.et;
          if (siva) en = String(siva).replace(/^\d+\.\d+\s*/, '').trim();
          else if (puro) en = String(puro).replace(/^\d+\.\d+\s*/, '').trim();
        }
      } catch (_) {}
      return { v, en, shloka };
    })
  );

  // 2) Traducción ES: primero APIs libres por verso (estables), luego lote OpenRouter
  let esList = [];
  for (let i = 0; i < enriched.length; i++) {
    const en = enriched[i].en;
    let es = null;
    if (en) {
      es = await translateEnEs(en);
      if (!es || looksLikeEnglish(es) || norm(es) === norm(en)) {
        es = null;
      }
    }
    esList[i] = es;
  }
  // 3) Completar los que falten en un solo batch (si hay clave OpenRouter)
  const need = [];
  const needIdx = [];
  esList.forEach((es, i) => {
    if (!es && enriched[i].en) {
      need.push(enriched[i].en);
      needIdx.push(i);
    }
  });
  if (need.length) {
    const batch = await translateBatchEnEs(need);
    needIdx.forEach((idx, j) => {
      const b = batch[j];
      if (b && !looksLikeEnglish(b)) esList[idx] = b;
    });
  }

  return enriched.map((x, i) => {
    let head = `📜 **Bhagavad Gita** · ${x.v.chapter}.${x.v.verse}`;
    let body = '';
    if (x.shloka) body += `\n\n${x.shloka}`;
    const es = esList[i];
    if (es && !looksLikeEnglish(es)) {
      body += `\n\n**Español:** ${es}`;
    } else if (x.en) {
      // Nunca presentar inglés como si fuera español
      body += `\n\n**English (referencia):** ${x.en}`;
      body += `\n\n_Traducción al español no disponible en este momento; pide de nuevo el capítulo o "traduce al español"._`;
    }
    return head + body;
  });
}

function extractGenericChunks(data, source, meta) {
  const chunks = [];
  function walk(node, ctx) {
    if (node == null) return;
    if (typeof node === 'string') {
      if (node.trim().length > 25)
        chunks.push({ text: node, source, translation: '', ...ctx, ...meta });
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((x) => walk(x, ctx));
      return;
    }
    if (typeof node === 'object') {
      const local = { ...ctx };
      if (node.chapter != null) local.chapter = node.chapter;
      if (node.verse != null) local.verse = node.verse;
      const sans = node.shloka || node.sanskrit || node.text;
      const trans = node.translation || node.english || node.en;
      if (sans || trans) {
        chunks.push({
          source,
          shloka: sans,
          translation: trans || '',
          chapter: local.chapter,
          verse: local.verse,
          ...meta,
        });
      }
      Object.keys(node).forEach((k) => {
        if (['shloka', 'text', 'translation', 'english'].includes(k)) return;
        walk(node[k], local);
      });
    }
  }
  walk(data, {});
  return chunks;
}

function loadCorpus(folderRel, fileRe, sourceName) {
  const dir = path.join(DATA, folderRel);
  const chunks = [];
  listFiles(dir, fileRe).forEach((fp) => {
    const data = readJsonSafe(fp);
    if (data) chunks.push(...extractGenericChunks(data, sourceName, { file: path.basename(fp) }));
  });
  return chunks;
}

function isOtherSacredBook(n) {
  return (
    /bhakti[-\s]?rasamrta|bhakti[-\s]?rasamrita|rasamrta[-\s]?sindhu|rasamrita[-\s]?sindhu|nectar of devotion|nectar de la devocion|nectar de la devoción/.test(n) ||
    /chaitanya[-\s]?charitamrita|caitanya[-\s]?caritamrta|sri caitanya|sri chaitanya/.test(n) ||
    /\bsrimad[-\s]?bhagavatam\b|\bbhagavata purana\b|\bbhagavatam\b/.test(n) ||
    /upadesamrta|upadesamrita/.test(n) ||
    /yoga[-\s]?sutras|patanjali|ashtavakra|astavakra/.test(n) ||
    /viveka[-\s]?chudamani|yoga[-\s]?vasistha|ribhu[-\s]?gita/.test(n)
  );
}


/** ¿Pide explicación / resumen / conversar (NO lectura de versos)? */
function isGitaExplain(n) {
  // Resumen / profundizar / comentar el texto ya leído (NO más versos)
  if (
    /\b(explica|explicame|explícame|explicar|explicacion|explicación)\b/.test(n) ||
    /\b(resumen|resume|resumir|resumas|resuma|resúmeme|resumeme)\b/.test(n) ||
    /\b(de que trata|de qué trata|que trata|qué trata|sobre que va|sobre qué va)\b/.test(n) ||
    /\b(en que consiste|en qué consiste|que consiste|qué consiste|consiste (el|en|la))\b/.test(n) ||
    /\b(sintesis|síntesis|panorama|overview|resumido)\b/.test(n) ||
    /\b(profundiz|profundiza|profundizar|profundicemos)\b/.test(n) ||
    /\b(ese mismo texto|ese texto|el texto|este pasaje|ese pasaje|esos versos|estos versos)\b/.test(n) ||
    /\b(lo anterior|lo que me (mostraste|diste|leiste|leíste)|sobre eso|sobre esto|de eso|de esto)\b/.test(n) ||
    /\b(comenta|comentar|interpreta|interpretar|reflexiona|reflexionar|aclara|aclarar)\b/.test(n) ||
    /\b(que significa|qué significa|como se entiende|cómo se entiende|en otras palabras)\b/.test(n) ||
    /\b(sin (mas |más )?versos|no (me )?(des|muestres|saques) (mas |más )?versos|no quiero (mas |más )?versos)\b/.test(n) ||
    /\b(quiero (saber|entender|que me hables|que hables) (mas|más) (sobre|de))\b/.test(n)
  ) {
    return true;
  }
  return (
    /\b(introduccion|introducción|linaje cosmico|linaje cósmico|origen cosmico|origen cósmico|parampara|ikshvaku|ikṣvāku|vivasvan|gunas|guṇas|cuatro claves|kurukshetra|que es el gita|qué es el gita|que es la bhagavad|qué es la bhagavad|que es el bhagavad|qué es el bhagavad|en \d+ lineas|en \d+ líneas|como si|como para|principiante|intermedio|experto|contexto historico|contexto histórico|dilema|proposito central|propósito central|relevancia|compara los|tabla comparativa|aplicacion practica|aplicación práctica|desarrolla|analiza|análisis|analisis)\b/.test(
      n
    ) ||
    /\b(como|cómo)\s+(debo|puedo|deberia|debería)?\s*(estudiar|leer|acercarme|abordar|iniciar|empezar|aproximarme)\b/.test(n) ||
    (/\b(estudiar|estudio de|manera de estudiar|metodo de estudio|método de estudio|como estudiar|cómo estudiar|consejos para|orientacion|orientación|guia para|guía para)\b/.test(n) &&
      /\b(gita|guita|bhagavad|bagavad)\b/.test(n)) ||
    (/\b(quiero saber sobre|quiero entender|como debo|cómo debo|me orientas|me orienta)\b/.test(n) &&
      /\b(gita|guita|bhagavad|bagavad)\b/.test(n))
  );
}


/** ¿Pide lectura de versos / capítulo? (la explicación/resumen gana siempre) */
function isGitaRead(n) {
  // Si pide resumen/explica/consiste → NO es lectura de versos
  if (isGitaExplain(n)) return false;
  return (
    /\b(verso|versos|shloka|sloka|siguiente|desde \d+|textos del gita|leer textos)\b/.test(n) ||
    /\b(quiero leer|vamos a leer|leer el|leeme|léeme|lectura del|lectura de)\b/.test(n) &&
      /\b(gita|guita|bhagavad|bagavad|capitulo|capítulo)\b/.test(n) ||
    /\b(gita|guita|bhagavad|bagavad)\s+cap(?:itulo)?\s*\d+/.test(n) ||
    /\bcap(?:itulo)?\s*\d+\s*(del\s+)?(gita|guita)\b/.test(n) &&
      !/\b(resum|explica|consiste|trata)\b/.test(n) ||
    /^(gita|guita)\s+capitulo\s+\d+$/.test(n) ||
    /^(gita|guita)\s+capítulo\s+\d+$/.test(n) ||
    /\bdesde el principio\b/.test(n) && /\b(gita|bhagavad|leer)\b/.test(n)
  );
}


/** Resúmenes breves por capítulo (base local; la IA puede ampliar) */
const GITA_CHAPTER_SUMMARY = {
  1: 'El **capítulo 1** (Arjuna Viṣāda Yoga) presenta el escenario en Kurukshetra. Dhṛtarāṣṭra pregunta qué ocurre en el campo; Sañjaya describe los ejércitos. Arjuna pide a Krishna que sitúe el carro entre ambos bandos, reconoce a familiares y maestros en el bando contrario, y cae en una crisis moral: no quiere pelear. Termina abatido, dejando el arco, sin que aún comience la enseñanza propiamente dicha. Es el **diagnóstico** del conflicto interior antes del remedio de los capítulos siguientes.',
  2: 'El **capítulo 2** (Sāṅkhya Yoga) inicia la enseñanza: Krishna habla de la naturaleza eterna del alma (Ātman), de la ecuanimidad y del **Karma Yoga** — actuar según el dharma sin aferrarse al fruto. Es el cimiento filosófico del Gītā.',
  3: 'El **capítulo 3** (Karma Yoga) profundiza la acción desinteresada: por qué hay que actuar, cómo ofrecer la acción, y el papel del ejemplo. La inacción total no es el camino.',
  4: 'El **capítulo 4** (Jñāna Karma Sannyāsa Yoga) expone la **paramparā** (Vivasvān–Manu–Ikṣvāku), el sentido del avatar y la acción unida al conocimiento.',
  5: 'El **capítulo 5** compara renuncia y acción: el verdadero sannyāsa es interior; se puede actuar en el mundo con libertad.',
  6: 'El **capítulo 6** (Dhyāna Yoga) trata la meditación, el control de la mente y la igualdad de visión hacia todos los seres.',
  12: 'El **capítulo 12** (Bhakti Yoga) describe la devoción: cualidades del bhakta y caminos de entrega.',
  14: 'El **capítulo 14** analiza los **tres guṇas** (sattva, rajas, tamas) y cómo trascenderlos.',
  15: 'El **capítulo 15** presenta la metáfora del árbol aśvattha y la Persona Suprema.',
  18: 'El **capítulo 18** integra renuncia, guṇas, svadharma y la entrega final (18.66).',
};

function gitaLevel(n) {
  if (/\b(principiante|basico|básico|simple|novato|como si fuera|ni[nñ]o)\b/.test(n)) return 'principiante';
  if (/\b(experto|avanzado|profundo|filosofico|filosófico|academico|académico)\b/.test(n)) return 'experto';
  if (/\b(intermedio|medio)\b/.test(n)) return 'intermedio';
  if (/\b(10 lineas|10 líneas|pocas lineas|breve|corto)\b/.test(n)) return 'breve';
  return 'general';
}

const GITA_OVERVIEW = {
  breve:
    '📜 **Bhagavad Gita — en pocas líneas**\n\n' +
    'Es un diálogo sagrado dentro del *Mahābhārata*, en el campo de Kurukshetra. ' +
    '**Arjuna**, el guerrero, duda ante la guerra frente a sus propios parientes. ' +
    '**Krishna**, su auriga y guía, le expone caminos de acción, conocimiento y devoción.\n\n' +
    'Temas centrales: **dharma** (deber), **karma yoga** (actuar sin aferrarse al fruto), ' +
    'la naturaleza del **alma (Ātman)**, el control de la mente y la entrega amorosa (**bhakti**).\n\n' +
    'No es solo un relato de guerra: es una guía para decidir y vivir con claridad interior.\n\n' +
    '_¿Quieres el mismo tema en nivel principiante, intermedio o con un yoga concreto (karma / bhakti / jñāna)?_',
  principiante:
    '📜 **Bhagavad Gita — para principiantes**\n\n' +
    'Imagina una gran historia de la India antigua: dos familias se enfrentan. ' +
    'Arjuna debe pelear, pero se entristece: del otro lado están maestros y parientes.\n\n' +
    'Su amigo **Krishna** le explica, con calma:\n' +
    '• El cuerpo nace y muere; lo más profundo de ti (el alma) no se destruye.\n' +
    '• Haz tu deber bien, sin obsesionarte solo con “ganar o perder”.\n' +
    '• Puedes acercarte a lo divino por **acción noble**, por **sabiduría** o por **amor**.\n\n' +
    'Por eso se lee hoy: ayuda a decidir en la vida real cuando hay duda y miedo.\n\n' +
    '_Puedes pedir: resumen estructurado, karma yoga, o “gita capítulo 2” si quieres leer versos._',
  intermedio:
    '📜 **Bhagavad Gita — visión intermedia**\n\n' +
    '**Contexto:** episodio del Mahābhārata en Kurukshetra; el diálogo se presenta como enseñanza de Krishna a Arjuna.\n\n' +
    '**Dilema:** conflicto entre afecto familiar y dharma del guerrero; la parálisis moral de Arjuna abre la exposición filosófica.\n\n' +
    '**Respuestas de Krishna (yogas):**\n' +
    '• **Karma-yoga** — acción correcta sin apego al resultado.\n' +
    '• **Jñāna-yoga** — discernimiento entre lo transitorio y lo permanente (Ātman).\n' +
    '• **Bhakti-yoga** — devoción y entrega a lo Divino.\n\n' +
    'También trata el control de la mente (dhyāna), los guṇas y el deber propio (*svadharma*).\n\n' +
    '_¿Profundizamos un yoga, el cap. 2 (alma), o aplicación al estrés actual?_',
  experto:
    '📜 **Bhagavad Gita — marco de estudio**\n\n' +
    'Texto de ~700 ślokas en 18 capítulos, inserto en el Bhīṣma-parvan del Mahābhārata. ' +
    'Integra corrientes de **sāṅkhya**, acción ritual/ética y devoción teísta hacia Krishna.\n\n' +
    'Ejes: naturaleza de *buddhi* y *ātman*; *niṣkāma-karma*; *lokasaṅgraha*; *bhakti* como vía inclusiva; ' +
    'síntesis en la visión del Todo (caps. 7–11) y renuncia lúcida (cap. 18).\n\n' +
    'Para estudio fino conviene capítulo + tema (ej. “karma yoga con dos versos clave”) o lectura paginada (`gita capítulo 2`).\n\n' +
    '_Indica el ángulo: sāṅkhya del cap. 2, bhakti del 9–12, o comparación de los tres yogas._',
  general:
    '📜 **Bhagavad Gita — de qué trata**\n\n' +
    'Es el diálogo entre **Krishna** y **Arjuna** en el campo de Kurukshetra (dentro del *Mahābhārata*). ' +
    'Arjuna no quiere combatir; Krishna responde con una enseñanza sobre el deber, el alma, la acción sin apego y el amor a lo divino.\n\n' +
    'Se organizan varias vías (**yogas**): acción (karma), conocimiento (jñāna) y devoción (bhakti), ' +
    'pensadas para distintos temperamentos, no como dogmas cerrados.\n\n' +
    'Hoy se lee como guía ética y espiritual ante decisiones difíciles.\n\n' +
    '**¿Cómo quieres seguir?**\n' +
    '• Nivel **principiante** / **intermedio** / **experto**\n' +
    '• Tema: **karma yoga**, **alma (Ātman)**, **bhakti**, o **aplicación hoy**\n' +
    '• **Lectura de versos:** escribe `gita capítulo 2` (u otro del 1–18)',
};

function gitaExplainOptions(level) {
  return [
    'Gita para principiantes',
    'Resumen estructurado del Gita',
    'Karma yoga en el Gita',
    'Gita capítulo 2',
  ];
}

function detectIntent(n) {
  if (isOtherSacredBook(n)) return null;

  if (
    /\b(gita|guita|bhagavad|bagavad)\b/.test(n) ||
    /\b(arjuna|kurukshetra)\b/.test(n) ||
    (/\bkrishna\b/.test(n) && /\b(gita|arjuna|bhagavad|capitulo|capítulo)\b/.test(n)) ||
    /\b(linaje\s*cosm|origen(es)?\s*cosm|parampara|paramparā|ikshvaku|ikṣvāku|vivasvan|vivasvān)\b/.test(n) ||
    (/\b(manu|gunas|guṇas|sattva|rajas|tamas)\b/.test(n) && /\b(gita|bhagavad|modalidad|capitulo|capítulo|yoga)\b/.test(n)) ||
    /\bcuatro\s+claves\b/.test(n) && /\b(gita|despertar|interior)\b/.test(n)
  ) {
    return 'gita';
  }
  if (
    /\b(karma yoga|bhakti yoga|moksha|svadharma|sannyasa|tyaga)\b/.test(n) ||
    (/\b(karma|bhakti|devocion|devoción|dharma|atman|reencarnacion|reencarnación)\b/.test(n) &&
      /\b(gita|bhagavad|que dice|qué dice|verso|capitulo|capítulo)\b/.test(n))
  ) {
    return 'gita';
  }
  if (/\b(ramayana|ramayan|valmiki|ramcharitmanas|libro ramayana|versos del ramayana|buscar.*ramayana|temas.*ramayana|balakanda|ayodhyakanda|aranyakanda|kishkindha|sundarakanda|yuddhakanda|uttarakanda|sarga|rama\b|sita|hanuman|ayodhya|lanka)\b/.test(n)) return 'ramayana';
  if (/\b(rigveda|rig veda|mandala|nasadiya|indra|agni)\b/.test(n)) return 'rigveda';
  if (/\b(atharva|atharvaveda)\b/.test(n)) return 'atharvaveda';
  if (/\b(yajur|yajurveda|yajna)\b/.test(n)) return 'yajurveda';
  if (/\b(samaveda)\b/.test(n)) return 'samaveda';
  // Ayurveda NO es "los Vedas" (evita "ayur veda" → rigveda / capítulo)
  if (/\bayur\s*veda|\bayurveda|\bayurvedic|\bayurvedica|\bayurv[eé]dica\b/.test(n)) return null;
  if (/\b(veda|vedas)\b/.test(n) && !/ayur/.test(n)) return 'rigveda';
  return null;
}

function lastAssistantText(history) {
  if (!Array.isArray(history) || !history.length) return '';
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    const role = String(m.role || m.who || '').toLowerCase();
    if (role === 'assistant' || role === 'bot' || role === 'apsara') {
      return String(m.content || m.reply || m.text || '');
    }
  }
  return '';
}

function lastWasGitaVerses(history) {
  const t = lastAssistantText(history);
  return /Bhagavad Gita|धृतराष्ट्र|श्री\s*भगवान|Capítulo\s*\d+\s*:\s*versos|_Fuente local · cada verso|versos en total/i.test(
    t
  );
}

function extractGitaContextFromHistory(history) {
  const t = lastAssistantText(history);
  if (!t) return '';
  // recortar para el prompt de la IA
  return t.length > 2500 ? t.slice(0, 2500) + '…' : t;
}

async function tryDharmic(pregunta, history) {
  let n = norm(pregunta);
  // chips "siguiente · sarga N desde M"
  const chip = n.match(/siguiente.*?sarga\s*(\d+)\s*desde\s*(\d+)/);
  if (chip) {
    n = `ramayana balakanda sarga ${chip[1]} desde ${chip[2]}`;
  }

  if (!n || n.length < 3) return null;

  const hist = Array.isArray(history) ? history : [];
  const wasReadingGita = lastWasGitaVerses(hist);
  const continueReading =
    /\b(siguiente|desde\s+\d+|mas versos|más versos|sigue leyendo|continuar lectura|leer mas|leer más)\b/.test(n) ||
    /^(gita|guita)\s+capitulo\s+\d+/.test(n);

  // Usuario leyó versos y ahora pide profundizar / comentar → IA (no repetir base de versos)
  if (wasReadingGita && isGitaExplain(n) && !continueReading) {
    const ctx = extractGitaContextFromHistory(hist);
    return {
      reply:
        '📜 **Bhagavad Gita** — profundicemos en lo que acabas de leer.\n\n' +
        'A continuación te oriento sobre el sentido de ese pasaje (sin repetir la lista de versos).',
      links: [],
      options: ['→ siguiente · seguir leyendo', 'gita karma', 'resumen del capítulo', 'ayuda'],
      _forceAi: true,
      _aiEnrich: true,
      _gitaExplain: true,
      _gitaLevel: 'general',
      _gitaTopics: ['profundizar-texto-leido', 'solo-resumen-sin-versos'],
      _aiContext:
        'El usuario YA leyó estos versos del Gita y pide PROFUNDIZAR o entender el mismo texto. ' +
        'NO vuelvas a listar versos en sánscrito. Explica el sentido, el contexto y la aplicación interior. ' +
        'Mantén la continuidad de la plática.\n\nTexto que vio:\n' +
        ctx,
    };
  }

  // Frases de profundizar aunque no digan "gita" si el hilo era Gita
  if (wasReadingGita && !continueReading && /\b(profundiz|ese texto|ese mismo|lo anterior|sobre eso|comenta|interpreta|que significa|qué significa|mas sobre|más sobre)\b/.test(n)) {
    const ctx = extractGitaContextFromHistory(hist);
    return {
      reply:
        '📜 **Continuemos con el pasaje del Gita** que viste.\n\nTe comparto una mirada más profunda.',
      links: [],
      options: ['→ siguiente · seguir leyendo', 'gita karma', 'ayuda'],
      _forceAi: true,
      _aiEnrich: true,
      _gitaExplain: true,
      _gitaTopics: ['profundizar-texto-leido', 'solo-resumen-sin-versos'],
      _aiContext:
        'Profundizar el pasaje ya mostrado. Sin listar versos. Continuidad del chat.\n\n' + ctx,
    };
  }

  let intent = detectIntent(n);
  // Si el hilo es Gita y la frase es corta de seguimiento, mantener intent gita
  if (!intent && wasReadingGita && (isGitaExplain(n) || continueReading)) intent = 'gita';
  if (!intent) return null;

  const keys = expandKeys(n);
  const chm = n.match(/\b(?:capitulo|capítulo|chapter|cap)\s*(\d{1,2})\b/) || n.match(/\bcap(?:itulo)?\s*(\d{1,2})\b/) || n.match(/\b(\d{1,2})\s*(?:del|de la|de el)?\s*gita\b/);
  let chapterWanted = chm ? parseInt(chm[1], 10) : null;
  if (!chapterWanted) {
    const words = {
      uno: 1, una: 1, first: 1, primero: 1, primera: 1,
      dos: 2, second: 2, segundo: 2,
      tres: 3, third: 3, tercero: 3,
      cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
      once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, dieciséis: 16,
      diecisiete: 17, dieciocho: 18,
    };
    const wm = n.match(/\b(?:capitulo|capítulo|cap)\s+(uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieciseis|dieciséis|diecisiete|dieciocho|primero|primera|segundo|tercero)\b/);
    if (wm && words[wm[1]]) chapterWanted = words[wm[1]];
  }
  // Solo forzar cap. 1 si pidió LECTURA desde el principio (no si pidió resumen)
  if (!chapterWanted && intent === 'gita' && isGitaRead(n) && !isGitaExplain(n)) chapterWanted = 1;

  // ——— GITA ———
  if (intent === 'gita') {
    // Introducción / linaje cósmico / guṇas (base local estructurada)
    const introMod = matchGitaIntroModule(n);
    if (introMod && !isGitaRead(n)) {
      const formatted = formatGitaIntroModule(introMod);
      if (formatted) return formatted;
    }
    if (
      !isGitaRead(n) &&
      (/\b(introduccion|introducción)\b/.test(n) && /\b(gita|bhagavad)\b/.test(n) ||
        /\borigen(es)?\s+cosm/.test(n) ||
        /\blinaje\s+cosm/.test(n) ||
        /mapa\s+(para\s+)?el\s+despertar/.test(n))
    ) {
      const full = formatGitaIntroFull();
      if (full) return full;
    }

    // EXPLICACIÓN / RESUMEN / CONVERSAR (no versos)
    if (isGitaExplain(n)) {
      const level = gitaLevel(n);
      let reply = GITA_OVERVIEW[level] || GITA_OVERVIEW.general;
      // Resumen de un capítulo concreto (no volcar versos)
      if (chapterWanted && GITA_CHAPTER_SUMMARY[chapterWanted]) {
        reply =
          '📜 **Bhagavad Gita — Capítulo ' +
          chapterWanted +
          '**\n\n' +
          GITA_CHAPTER_SUMMARY[chapterWanted] +
          '\n\n_Si quieres los versos de este capítulo, escribe: `gita capítulo ' +
          chapterWanted +
          '`. Para seguir el hilo, pide otro capítulo o un tema (karma, dharma, devoción)._';
      } else if (chapterWanted) {
        reply =
          '📜 **Bhagavad Gita — Capítulo ' +
          chapterWanted +
          '**\n\n' +
          'Este capítulo forma parte del diálogo entre Krishna y Arjuna. ' +
          'Puedo resumirte su sentido, relacionarlo con dharma/karma/bhakti, o leer los versos (`gita capítulo ' +
          chapterWanted +
          '`).';
      }
      // Temas específicos → marcar para IA
      const topicHints = [];
      if (/karma\s*yoga|accion desinteresada|acción desinteresada|sin apego/.test(n)) topicHints.push('karma-yoga');
      if (/bhakti|devocion|devoción/.test(n)) topicHints.push('bhakti-yoga');
      if (/jnana|jñāna|jnana yoga|conocimiento/.test(n)) topicHints.push('jnana-yoga');
      if (/atman|ātman|alma|reencarnacion|reencarnación/.test(n)) topicHints.push('atman-cap2');
      if (/dharma|deber|proposito|propósito/.test(n)) topicHints.push('dharma');
      if (/estres|estrés|mente|emociones|decision/.test(n)) topicHints.push('aplicacion-moderna');
      if (/compara|tres caminos|tabla/.test(n)) topicHints.push('comparar-yogas');
      if (/contexto|mahabharata|mahābhārata|historico|histórico/.test(n)) topicHints.push('contexto');
      if (/resumen estructurado|4 secciones|proposito central|propósito central/.test(n))
        topicHints.push('resumen-4-secciones');
      if (chapterWanted) topicHints.push('resumen-capitulo-' + chapterWanted);
      if (/\b(resum|consiste|trata)\b/.test(n) && chapterWanted) topicHints.push('solo-resumen-sin-versos');

      const opts = chapterWanted
        ? [
            'gita capítulo ' + chapterWanted,
            'gita capítulo ' + Math.min(18, chapterWanted + 1),
            'karma yoga',
            'ayuda',
          ]
        : gitaExplainOptions(level);
      return {
        reply,
        links: [],
        options: opts,
        _forceAi: true,
        _aiEnrich: true,
        _gitaExplain: true,
        _gitaLevel: level,
        _gitaTopics: topicHints,
        _gitaChapter: chapterWanted || null,
      };
    }

    // Solo "gita" / "bhagavad gita" sin capítulo → menú (no volcar versos 1.1)
    if (
      !chapterWanted &&
      !isGitaRead(n) &&
      /^(el )?bhagavad\s*gita$|^bhagavad$|^\s*gita\s*$|que es (el )?gita|qué es (el )?gita/.test(n)
    ) {
      return {
        reply: GITA_OVERVIEW.general,
        links: [],
        options: gitaExplainOptions('general'),
        _forceAi: true,
        _aiEnrich: true,
        _gitaExplain: true,
        _gitaLevel: 'general',
      };
    }

    // FAQ temático (español) — solo si no pidieron explicación general ni solo lectura ambigua
    const faq = loadFaq();
    const faqRanked = faq
      .map((item) => ({ item, s: scoreFaq(item, keys, n) }))
      .filter((x) => x.s >= 10)
      .sort((a, b) => b.s - a.s);

    if (faqRanked.length && !chapterWanted && !isGitaExplain(n)) {
      const best = faqRanked[0].item;
      let reply = `📜 **Bhagavad Gita** (guía temática)\n\n`;
      reply += `**Pregunta:** ${best.question}\n\n`;
      reply += `**Respuesta:** ${best.answer}\n\n`;
      reply += `_${best.reference}_`;

      // añadir 1–2 versos literales con traducción
      const verseParts = [];
      for (const ref of (best.verses || []).slice(0, 2)) {
        const v = getVerse(ref.chapter, ref.verse);
        if (v) verseParts.push(await formatVerse(v));
      }
      if (verseParts.length) {
        reply += `\n\n---\n` + verseParts.join('\n\n---\n');
      }
      reply += `\n\n_Fuente: guía FAQ Gita + gita_db · sánscrito sin alterar._`;
      return {
        reply,
        links: [],
        options: ['gita karma', 'gita devoción', 'gita dharma', 'ayuda'],
      };
    }

    // búsqueda por versos / lectura de capítulo (páginas de 3)
    const verses = loadGitaVerses();
    if (!verses.length) {
      return {
        reply:
          '📜 Puedes preguntar por un **capítulo** (`gita capítulo 2`) o un tema (`karma`, `devoción`).',
        links: [],
        options: ['ayuda'],
      };
    }

    // "desde 4" / "verso 10" / "siguiente" con capítulo
    const desdeM = n.match(/\bdesde\s+(\d{1,2})\b/) || n.match(/\bverso\s+(\d{1,2})\b/);
    let startVerse = desdeM ? parseInt(desdeM[1], 10) : 1;
    if (/\bsiguiente\b/.test(n) && !desdeM) {
      // si solo dice siguiente + capítulo, no sabemos offset → empezar en 1
      startVerse = 1;
    }

    const thematicKeys = keys.filter(
      (k) =>
        !/^\d+$/.test(k) &&
        !['capitulo', 'capitulo', 'chapter', 'cap', 'gita', 'verso', 'desde', 'siguiente', 'mas', 'más'].includes(k)
    );

    // Lectura secuencial del capítulo (sin tema fuerte, o con "desde" / "siguiente")
    const readChapter =
      chapterWanted &&
      !isGitaExplain(n) &&
      (thematicKeys.length === 0 ||
        /\bdesde\b/.test(n) ||
        /\bsiguiente\b/.test(n) ||
        /\bleer\b/.test(n) ||
        /\bcompleto\b/.test(n) ||
        /\btodo el capitulo\b/.test(n));

    if (readChapter && chapterWanted) {
      const PAGE = 3;
      const chapterVerses = verses
        .filter((v) => v.chapter === chapterWanted)
        .sort((a, b) => a.verse - b.verse);
      const slice = chapterVerses.filter((v) => v.verse >= startVerse).slice(0, PAGE);
      if (!slice.length) {
        return {
          reply:
            `📜 **Bhagavad Gita — capítulo ${chapterWanted}**\n\n` +
            `No hay más versos desde el ${startVerse}. El capítulo termina antes o ya lo leíste completo.`,
          links: [],
          options: [
            `gita capítulo ${chapterWanted}`,
            chapterWanted < 18 ? `gita capítulo ${chapterWanted + 1}` : 'gita karma',
            'ayuda',
          ],
        };
      }
      const parts = await formatVersesPage(slice);
      const last = slice[slice.length - 1].verse;
      const nextStart = last + 1;
      const remaining = chapterVerses.filter((v) => v.verse >= nextStart).length;
      const total = chapterVerses.length;
      let footer =
        `\n\n_Capítulo ${chapterWanted}: versos ${slice[0].verse}–${last} · ${total} versos en total._`;
      const opts = [];
      if (remaining > 0) {
        footer += `\nQuedan **${remaining}** versos. Pulsa **→ siguiente** abajo para ver 3 más.`;
        opts.push(`gita capítulo ${chapterWanted} desde ${nextStart}`);
        opts.push(`→ siguiente · gita capítulo ${chapterWanted} desde ${nextStart}`);
      } else {
        footer += `\n**Fin del capítulo ${chapterWanted}.**`;
        if (chapterWanted < 18) opts.push(`gita capítulo ${chapterWanted + 1}`);
      }
      opts.push('gita karma', 'gita devoción', 'ayuda');
      return {
        reply: parts.join('\n\n---\n') + footer,
        links: [],
        options: opts,
      };
    }

    let ranked = verses
      .map((v) => {
        let s = 0;
        const blob = norm([v.translation, v.theme, String(v.chapter)].join(' '));
        if (chapterWanted && v.chapter === chapterWanted) s += 15;
        thematicKeys.forEach((k) => {
          if (k.length < 3) return;
          if (blob.includes(k)) s += 8;
          if (norm(v.translation || '').includes(k)) s += 6;
        });
        return { v, s };
      })
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s);

    if (!ranked.length && chapterWanted) {
      // fallback: primera página del capítulo
      const PAGE = 3;
      const chapterVerses = verses
        .filter((v) => v.chapter === chapterWanted)
        .sort((a, b) => a.verse - b.verse);
      const slice = chapterVerses.slice(0, PAGE);
      const parts = await formatVersesPage(slice);
      const nextStart = slice.length ? slice[slice.length - 1].verse + 1 : 1;
      const remaining = chapterVerses.filter((v) => v.verse >= nextStart).length;
      const opts = [];
      if (remaining > 0) opts.push(`gita capítulo ${chapterWanted} desde ${nextStart}`);
      opts.push('gita karma', 'ayuda');
      return {
        reply:
          parts.join('\n\n---\n') +
          `\n\n_Capítulo ${chapterWanted} · más versos con el botón siguiente._`,
        links: [],
        options: opts,
      };
    }

    // Sin coincidencia de versos: NO volcar cap. 1 por defecto — orientación / IA
    if (!ranked.length) {
      return {
        reply: GITA_OVERVIEW.general,
        links: [],
        options: gitaExplainOptions('general'),
        _forceAi: true,
        _aiEnrich: true,
        _gitaExplain: true,
        _gitaLevel: 'general',
        _gitaTopics: ['como-estudiar'],
      };
    }

    const parts = await formatVersesPage(ranked.slice(0, 3).map((x) => x.v));
    return {
      reply: parts.join('\n\n---\n') + `\n\n_Fuente local · cada verso traducido al español._`,
      links: [],
      options: ['gita karma', 'gita devoción', 'gita capítulo 2', 'ayuda'],
    };
  }

  
  // ——— Ramayana (Valmiki) paginado 3 en 3 ———
  if (intent === 'ramayana') {
    const wantsVerses =
      /\b(verso|versos|shloka|sarga|balakanda|ayodhya|aranya|kishkindha|sundara|yuddh|uttara|leer versos|siguiente)\b/.test(n) ||
      /\bdesde\s+\d+/.test(n) ||
      /versos del ramayana/.test(n) ||
      /\b(quiero leer|leer|mostrar|ver)\b.*\b(verso|versos|capitulo|capítulo|capitulos|capítulos)\b.*\bramayan/.test(n) ||
      /\b(capitulo|capítulo|capitulos|capítulos)\b.*\bramayan/.test(n) ||
      /\bramayan.*\b(capitulo|capítulo|capitulos|capítulos|verso|versos)\b/.test(n);
    const wantsBook =
      /\b(libro entero|libro completo|pdf|descargar libro|libro del ramayana|buscar libro)\b/.test(n);
    // pregunta clara de Apsara si no eligieron
    if (!wantsVerses && !wantsBook && /\b(ramayana|ramayan)\b/.test(n)) {
      return {
        reply:
          '📜 **Ramayana**\n\n¿Qué prefieres?\n\n' +
          '• **Versos** — lectura local (Valmiki), de 3 en 3, con significado en español\n' +
          '• **Libro** — búsqueda en internet (ediciones, PDF, reseñas)\n\n' +
          '**Escoge o presiona uno de los botones de abajo.**',
        links: [],
        options: ['Versos del ramayana', 'libro del ramayana'],
        _askChoice: true,
        image: '/imagenes/Pensando.jpg',
        imageSize: 'state',
        imageAlt: 'Pensando',
      };
    }
    if (wantsBook && !wantsVerses) {
      return {
        reply:
          '📚 Pediste el **libro** del Ramayana. Busco ediciones y referencias en la web…',
        links: [],
        options: ['versos del ramayana balakanda', 'ayuda'],
        _forceWeb: true,
        _topic: 'libro Ramayana Valmiki PDF español',
      };
    }

    const all = loadRamayana();
    if (!all.length) {
      return {
        reply:
          '📜 El **Ramayana de Valmiki** se lee desde `data/ValmikiRamayana/` (archivos 1_balakanda.json … 7_uttarakanda.json).',
        links: [{ t: 'Sobre el Ramayana', u: 'https://es.wikipedia.org/wiki/Ramayana' }],
        options: ['ramayana balakanda', 'gita capítulo 1', 'ayuda'],
      };
    }

    // kanda
    let kanda = 'balakanda';
    for (const k of Object.keys(KANDA_FILES)) {
      if (n.includes(k.replace('kanda', '')) || n.includes(k)) {
        kanda = k === 'yudhhakanda' ? 'yudhhakanda' : k;
        if (k === 'yuddhakanda') kanda = 'yudhhakanda';
        break;
      }
    }
    // normalizar nombres en datos
    const inKanda = all.filter((v) => {
      const kk = (v.kanda || '').replace(/yuddh/, 'yudhh');
      return kk.includes(kanda.replace('kanda', '')) || kk === kanda || v.file.includes(kanda.split('_').pop() || kanda);
    });
    const pool = inKanda.length ? inKanda : all.filter((v) => (v.file || '').includes('balakanda')) || all;

    let sargWanted = null;
    const sm = n.match(/\bsarga?\s*(\d{1,3})\b/) || n.match(/\bcap[ií]tulo\s*(\d{1,3})\b/);
    if (sm) sargWanted = parseInt(sm[1], 10);

    let startSh = 1;
    const dm = n.match(/\bdesde\s+(\d{1,4})\b/) || n.match(/\bverso\s+(\d{1,4})\b/);
    if (dm) startSh = parseInt(dm[1], 10);
    if (/\bsiguiente\b/.test(n) && !dm) {
      // sin estado servidor: reinicia sarga
      startSh = 1;
    }

    let verses = pool.slice().sort((a, b) => a.sarg - b.sarg || a.shloka - b.shloka);
    if (sargWanted) verses = verses.filter((v) => v.sarg === sargWanted);
    if (!verses.length) verses = pool.slice().sort((a, b) => a.sarg - b.sarg || a.shloka - b.shloka);

    // paginar por índice lineal
    const idx = verses.findIndex((v) => v.shloka >= startSh && (!sargWanted || v.sarg === sargWanted));
    const startIdx = idx >= 0 ? idx : 0;
    const page = verses.slice(startIdx, startIdx + 3);
    if (!page.length) {
      return {
        reply: '📜 No hay más versos en ese tramo. Prueba `ramayana balakanda sarga 1` o `desde 1`.',
        links: [],
        options: ['ramayana balakanda sarga 1', 'ayuda'],
      };
    }

    const parts = [];
    for (const v of page) parts.push(await formatRamVerse(v));
    const last = page[page.length - 1];
    const nextStart = last.shloka + 1;
    const more = verses.filter((v) => v.sarg > last.sarg || (v.sarg === last.sarg && v.shloka > last.shloka)).length;

    let footer = `\n\n_Lectura local · ${page[0].kanda || kanda} · sarga ${page[0].sarg}_`;

    const opts = [];
    if (more > 0) {
      opts.push(`siguiente · sarga ${last.sarg} desde ${nextStart}`);
      opts.push(`ramayana ${kanda} sarga ${last.sarg} desde ${nextStart}`);
    }
    opts.push(`ramayana ${kanda} sarga ${last.sarg + 1}`);
    opts.push('libro del ramayana');
    opts.push('ayuda');
    return {
      reply: parts.join('\n\n---\n') + footer,
      links: [],
      options: opts,
      _versesOnly: true,
      _topic: 'ramayana ' + kanda,
    };
  }

  // ——— Otros textos ———

  let corpus = [];
  if (intent === 'ramayana') corpus = loadCorpus('ValmikiRamayana', /\.json$/i, 'Valmiki Ramayana');
  else if (intent === 'rigveda') corpus = loadCorpus('Rigveda', /rigveda/i, 'Rigveda');
  else if (intent === 'atharvaveda') corpus = loadCorpus('AtharvaVeda', /atharvaveda/i, 'Atharvaveda');
  else if (intent === 'yajurveda') corpus = loadCorpus('Yajurveda', /\.json$/i, 'Yajurveda');
  else if (intent === 'samaveda') corpus = loadCorpus('Samaveda', /samaveda.*\.json$/i, 'Samaveda');

  if (!corpus.length) {
    return {
      reply: '📜 Puedo orientarte con el **Gita** (gita capítulo 1) o el **glosario** (ej. dharma).',
      links: [],
      options: ['gita karma', 'ayuda'],
    };
  }

  const ranked = corpus
    .map((c) => {
      let s = 0;
      const blob = norm([c.text, c.translation, c.shloka].join(' '));
      keys.forEach((k) => {
        if (k.length > 2 && blob.includes(k)) s += 5;
      });
      return { c, s };
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 3);

  if (!ranked.length) {
    return {
      reply: '📜 Prueba con otras palabras o un número de capítulo.',
      links: [],
      options: ['ayuda', 'gita karma'],
    };
  }

  const parts = [];
  for (const x of ranked) {
    let block = `📜 **${x.c.source}**`;
    if (x.c.file) block += ` · ${x.c.file}`;
    if (x.c.shloka) block += `\n\n${x.c.shloka}`;
    if (x.c.translation) {
      const es = await translateEnEs(x.c.translation);
      block += `\n\n**Español:** ${es}`;
    } else if (x.c.text && /^[a-zA-Z]/.test(x.c.text)) {
      block += `\n\n**Español:** ${await translateEnEs(x.c.text.slice(0, 500))}`;
    } else if (x.c.text) {
      block += `\n\n${x.c.text.slice(0, 500)}`;
    }
    parts.push(block);
  }

  return {
    reply: parts.join('\n\n---\n') + `\n\n_Fuente local · traducción EN→ES cuando aplica._`,
    links: [],
    options: ['gita karma', 'ayuda'],
  };
}

module.exports = { tryDharmic, detectIntent, loadGitaVerses, isOtherSacredBook, isGitaExplain, isGitaRead };
