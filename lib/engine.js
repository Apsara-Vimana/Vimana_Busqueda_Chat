/**
 * Apsara Vimana engine v9
 * Orden: 1) Datos locales  2) IA (OpenRouter)  3) SearXNG  4) Wikipedia  5) Yahoo
 * La IA no llama herramientas ni web; responde como agente espiritual.
 */
const { tryTools } = require('./tools');
const { tryAromaterapia } = require('./aromaterapia');
const { tryMusic } = require('./music');
const { tryMaps } = require('./maps');
const { tryPanchanga } = require('./panchanga');
const { tryJamendo, isJamendoQuery, isNonListenMusicTalk, wantsExternalMusicLinks, hasJamendo, searchInstrumental } = require('./jamendo');
const { tryAyurveda } = require('./ayurveda');
const { tryDharmic, isOtherSacredBook } = require('./dharmic');
const { tryMaestros, masterAiContext } = require('./maestros');
const { procesarBiblioteca } = require('./biblioteca');
const { tryRecipes } = require('./recipes');
const { tryLocalKnowledge } = require('./glosario');
const { pickImage } = require('./images');
const { hasOpenRouter, generateApsaraReply, generateMasterReply, getModel, splitForBubbles} = require('./llm');

// Orden: mejor calidad pública primero (priv.au). La instancia propia (SEARXNG_URL) va delante si está definida.
const SEARX_FALLBACK = [
  'https://priv.au',
  'https://searx.be',
  'https://searx.tiekoetter.com',
  'https://search.bus-hit.me',
  'https://apsara-searxng.onrender.com',
];

// Motores usados en el metabuscador (debe coincidir con settings.yml). Google excluido.
const SEARX_ENGINES = 'duckduckgo,bing,brave,mojeek,wikipedia,yahoo';

const TIMEOUT_OWN_MS = 9000;  // propio SearXNG (no bloquear el chat)
const TIMEOUT_FAST_MS = 4000;  // DDG / wiki

/** Usuario exige búsqueda web / vínculos reales (no solo IA) */
/** Preguntas de explicación / consejos → IA primero, no buscador */
function wantsAiExplain(raw) {
  const n = String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return (
    /\b(explica|explicame|explicame|explicar|explicacion|beneficios?|propiedades|para que sirve|para que sirven|que es|que son|como funciona|como se usa|hablame de|hablame sobre|cuentame|orientame|recomend|consejo|por que|por que)\b/.test(
      n
    ) ||
    /\b(plantas? tradicionales?|hierbas?|oregano|oregano|manzanilla|romero|aloe|jengibre)\b/.test(n)
  );
}

function wantsWebSearch(raw) {

  const q = String(raw || '');
  const n = q
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return (
    /\b(busca por internet|buscar por internet|busca en internet|buscar en internet|busca en la web|buscar en la web)\b/.test(n) ||
    /\b(buscar en searxng|busca en searxng|desde searxng|con searxng|vinculos desde searxng|vinculos desde searxng)\b/.test(n) ||
    /\b(dame los vinculos|dame los vinculos|quiero los vinculos|quiero los vinculos|enlaces de internet|links de internet|resultados de busqueda|resultados de busqueda)\b/.test(n) ||
    /\b(dame los links|dame los enlaces|quiero los links|quiero links|recomienda(me)? links|recomendame links|links de github|repositorios de github|repos de github)\b/.test(n) ||
    /\b(busqueda web|busqueda web|busca online|buscar online)\b/.test(n) ||
    (/\b(github)\b/.test(n) && /\b(herramientas?|utilidades|repositorio|repos?|links?|enlaces?)\b/.test(n)) ||
    (/^busca\b/.test(n) && /\b(internet|web|online|searx)\b/.test(n))
  );
}

function stripWebSearchPrefix(raw) {
  return String(raw || '')
    .replace(/^\s*(por favor[,:]?\s*)?/i, '')
    .replace(/\b(busca|buscar)\s+(por|en)\s+(internet|la web|searxng)\s*/gi, '')
    .replace(/\b(dame|quiero)\s+(los\s+)?(vinculos|vínculos|enlaces|links)\s+(desde\s+searxng|de\s+internet|web)?\s*/gi, '')
    .replace(/\b(vinculos|vínculos)\s+desde\s+searxng\s*/gi, '')
    .replace(/\b(resultados de (la )?búsqueda|resultados de busqueda)\s*/gi, '')
    .trim() || String(raw || '').trim();
}



function getOwnSearx(opts) {
  if (opts && opts.searxUrl) {
    return String(opts.searxUrl).trim().replace(/\/$/, '');
  }
  return (
    process.env.SEARXNG_URL ||
    process.env.SEARXNG_URL_A ||
    process.env.SEARXNG_URL_B ||
    'https://apsara-searxng.onrender.com'
  )
    .trim()
    .replace(/\/$/, '');
}

function getSearxInstances(opts) {
  const own = getOwnSearx(opts);
  if (own) return [own, ...SEARX_FALLBACK.filter((u) => u !== own)];
  return [...SEARX_FALLBACK];
}

function isSpamResult(r) {
  const t = ((r && r.t) || '') + ' ' + ((r && r.snippet) || '') + ' ' + ((r && r.u) || '');
  const n = t.toLowerCase();
  if (typeof isJunkWebHit === 'function' && isJunkWebHit(r.t, r.u, r.snippet)) return true;
  if (/[\u4e00-\u9fff]/.test(t)) return true;
  if (/baidu\.|zhihu\.|weibo\.|\\.cn\/|microsoft\.com\/(answers|community)|techcommunity\.microsoft/.test(n)) return true;
  if (/domino.?s|pizza|promo|cupon|cupón|casino|viagra|onlyfans|betting|apuestas/.test(n)) return true;
  if (/nodebb|el ahorcado|\[juego\]|juegos-de-fútbol|juegos de futbol|prema racing|racing team|foro\.|phpbb|vbulletin/.test(n)) return true;
  if (/noguera\s+pallaresa|vogue\.com|lolita\s*moda|callejero\.net|combinar.*ropa|colores que combinan/.test(n)) return true;
  if (/\/topic\/\d+|\/thread\/\d+/.test(n) && /juego|game|letra r\b/.test(n)) return true;
  return false;
}

/** Si el modelo devolvió un "tool call" JSON, extrae la query de búsqueda */
function extractToolSearchQuery(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  // {"query":"...","recency_days":30} o bloques similares
  if (!/[\{\[]/.test(s)) return null;
  try {
    const m = s.match(/\{[^{}]*"query"\s*:\s*"([^"]+)"[^{}]*\}/);
    if (m && m[1]) return m[1].trim();
    if (/^\s*\{/.test(s) && /"query"\s*:/.test(s)) {
      const j = JSON.parse(s);
      if (j && typeof j.query === 'string' && j.query.trim()) return j.query.trim();
    }
  } catch (_) {}
  return null;
}

function looksLikeToolJson(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  if (extractToolSearchQuery(s)) return true;
  if (/^\s*\{[\s\S]*"query"\s*:/.test(s) && s.length < 500) return true;
  if (/^\s*\{[\s\S]*"(name|tool|function|arguments)"\s*:/.test(s) && s.length < 800) return true;
  return false;
}

function cleanAiText(text) {
  let t = String(text || '').trim();
  t = t.replace(/^(✨\s*)?\*?\*?Urvashi Apsara Vimana\*?\*?\s*/i, '');
  t = t.replace(/^(✨\s*)?\*?\*?Urvashi Apsara Vimana\*?\*?\s*/i, '');
  // Nunca mostrar tool-calls al usuario
  if (looksLikeToolJson(t)) return '';
  t = t.replace(/\{[^{}]*"query"\s*:\s*"[^"]+"[^{}]*\}/g, '');
  t = t.replace(/\n{3,}/g, '\n\n');
  return stripUglyMarkdown(stripSources(t)).trim();
}

/** Quita bloques de fuentes / bibliografía salvo petición explícita */
function isJunkWebHit(title, url, snippet) {
  const t = String(title || '') + ' ' + String(url || '') + ' ' + String(snippet || '');
  const low = t.toLowerCase();
  // México cuando el usuario buscaba El Salvador
  if (/meteored\.mx|cancun|monterrey|guadalajara/i.test(low) && !/el salvador|san salvador/i.test(low)) {
    /* se filtra mejor con contexto; ver filter abajo */
  }

  // chino / baidu / sites basura frecuentes
  if (/[\u4e00-\u9fff]/.test(t)) return true;
  if (/baidu\.com|zhihu\.com|weibo\.com|qq\.com|163\.com|bilibili\.com/.test(low)) return true;
  if (/microsoft\.com\/.*community|answers\.microsoft|techcommunity\.microsoft/.test(low)) return true;
  if (/noguera\s+pallaresa|vogue\.com.*combin|lolita\s*moda|callejero\.net/.test(low)) return true;
  if (/partners?\s+settled|入驻|歌词/.test(t)) return true;
  return false;
}

function filterWebHits(hits) {
  return (hits || []).filter((h) => !isJunkWebHit(h.title || h.t, h.url || h.u, h.content || h.snippet || h.s));
}

function stripUglyMarkdown(text) {
  let t = String(text || '');
  // quitar tablas markdown completas
  t = t.replace(/(^|\n)\|[^\n]*\|[\t ]*\n(?:\|?\s*:?-{3,}:?\s*)+\|?[^\n]*\n(?:\|[^\n]*\n?)*/g, '\n');
  t = t.replace(/^\|[-:\s|]+\|$/gm, '');
  t = t.replace(/^\|.*\|$/gm, (line) => {
    const cells = line.split('|').map((c) => c.trim()).filter(Boolean);
    if (!cells.length) return '';
    return '• ' + cells.join(' — ');
  });
  t = t.replace(/^#{1,6}\s+/gm, '');
  t = t.replace(/^---+$/gm, '');
  t = t.replace(/\/{3,}/g, '');
  t = t.replace(/·{3,}/g, '');
  t = t.replace(/\n{3,}/g, '\n\n');
  return t.trim();
}

function stripSources(text) {
  let t = String(text || '');
  t = t.replace(/\n*---+\s*\n+###?\s*🔗?\s*Fuentes[\s\S]*$/i, '');
  t = t.replace(/\n*###?\s*🔗?\s*Fuentes( para profundizar)?[\s\S]*$/i, '');
  t = t.replace(/\n*###?\s*Referencias[\s\S]*$/i, '');
  t = t.replace(/\n*\*\*Fuentes\*\*[\s\S]*$/i, '');
  t = t.replace(/\n*He rastreado la red[^\n]*\n?/gi, '\n');
  return t.trim();
}

function expandLetterChoice(pregunta, history) {
  const q = String(pregunta || '').trim();
  const n = q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const m = n.match(/^(?:opcion|opción|elige|elijo)?\s*([a-d])\s*\)?$/i);
  if (!m) return null;
  const letter = m[1].toUpperCase();
  const hist = Array.isArray(history) ? history : [];
  let last = '';
  for (let i = hist.length - 1; i >= 0; i--) {
    const h = hist[i];
    if (h && (h.role === 'assistant' || h.role === 'bot') && h.content) {
      last = String(h.content);
      if (last.length > 40) break;
    }
  }
  if (!last) return null;
  const re = new RegExp(
    '(?:^|\\n)\\s*(?:\\*\\*)?' + letter + '(?:\\*\\*)?\\s*[–\\-:).]\\s*[–\\-]?\\s*(.+)',
    'i'
  );
  const mm = last.match(re);
  const label = mm ? mm[1].split('\n')[0].replace(/\*\*/g, '').trim().slice(0, 180) : 'la opción ' + letter;
  return (
    'Seguimos el mismo tema de la conversación. El usuario eligió la opción ' +
    letter +
    ': «' +
    label +
    '». Desarrolla SOLO esa opción. No cambies de tema ni inventes otro menú.'
  );
}


/** Respuesta IA: si es muy larga, segunda burbuja (secondary_reply). */
function aiRespuesta(body, options, extra, links) {
  let raw = cleanAiText(String(body || '').replace(/^\*\*Urvashi Apsara Vimana\*\*\s*/i, ''));
  raw = stripSources(raw);
  const header = '✨ Urvashi Apsara Vimana\n\n';
  let split = { reply: raw, secondary: null };
  try {
    const isUrlList = (raw.match(/https?:\/\//g) || []).length >= 8;
    if (typeof splitForBubbles === 'function') split = splitForBubbles(raw, isUrlList ? 20000 : 3200);
  } catch (_) {}
  let reply = header + (split.reply || raw);
  const ex = { ...(extra || {}) };
  // Segunda burbuja solo si aporta contenido (no bloque de fuentes)
  if (split.secondary) {
    const sec = stripSources(split.secondary);
    if (sec && sec.length > 80 && !/^#{0,3}\s*fuentes/i.test(sec) && !/fuentes para profundizar/i.test(sec)) {
      ex.secondary_reply = sec;
    } else if (sec && sec.length > 80) {
      // reincorporar al final de la primera si no es solo fuentes
      reply = header + stripSources((split.reply || raw) + '\n\n' + sec);
    }
  }
  return respuesta(reply, links || [], options || ['ayuda', 'limpiar'], ex);
}

function respuesta(reply, links, options, extra) {
  const base = {
    reply: reply || '',
    links: Array.isArray(links) ? links : [],
    options: Array.isArray(options) ? options : [],
    ...(extra || {}),
  };
  if (!base.image) {
    try {
      const qctx = base._q || respuesta._lastQ || '';
      const img = typeof pickImage === 'function' ? pickImage(qctx, '') : null;
      if (img && img.src) {
        base.image = img.src;
        base.imageSize = img.size || 'card';
        base.imageAlt = img.alt || '';
      }
    } catch (_) { /* sin imagen */ }
  }
  delete base._q;
  return base;
}

function norm(t) {
  return String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¿?¡!.,;:()[\]{}«»"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchText(url, timeoutMs) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: {
        Accept: 'application/json, text/plain, */*',
        'User-Agent': 'ApsaraVimana/8.2 (Render; +https://github.com/Apsara-Vimana)',
      },
    });
    const text = await r.text();
    return { ok: r.ok, status: r.status, text, contentType: r.headers.get('content-type') || '' };
  } catch (e) {
    return { ok: false, status: 0, text: '', error: e.message || 'abort' };
  } finally {
    clearTimeout(t);
  }
}

function parseSearxJson(text) {
  if (!text || !text.trim()) return null;
  try {
    const data = JSON.parse(text);
    if (!data || !Array.isArray(data.results)) return null;
    const seenKey = new Set();
    const results = data.results
      .filter((r) => r && r.url && (r.title || r.content))
      // sin resultados que provengan SOLO de Google (por si una instancia pública lo trae)
      .filter((r) => {
        const eng = Array.isArray(r.engines) ? r.engines : r.engine ? [r.engine] : [];
        return !(eng.length && eng.every((e) => /^google/i.test(String(e))));
      })
      // quitar duplicados por host+ruta (sin http/https, www, parámetros ni "/" final)
      .filter((r) => {
        const key = String(r.url)
          .toLowerCase()
          .replace(/^https?:\/\/(www\.)?/, '')
          .replace(/[?#].*$/, '')
          .replace(/\/+$/, '');
        if (seenKey.has(key)) return false;
        seenKey.add(key);
        return true;
      })
      // mejor puntuados y con más motores coincidentes primero
      .sort((a, b) => {
        const sa = (Number(a.score) || 0) + (Array.isArray(a.engines) ? a.engines.length : 0);
        const sb = (Number(b.score) || 0) + (Array.isArray(b.engines) ? b.engines.length : 0);
        return sb - sa;
      })
      .slice(0, 12)
      .map((r) => ({
        t: String(r.title || r.url).replace(/\s+/g, ' ').slice(0, 140),
        u: r.url || r.img_src || r.thumbnail || '',
        img: r.img_src || r.thumbnail || null,
        snippet: String(r.content || r.pretty_url || '')
          .replace(/\s+/g, ' ')
          .slice(0, 300),
      }))
      .filter((r) => r.u);
    return results.length ? results : null;
  } catch {
    return null;
  }
}

/**
 * Busca en una instancia. own=true → más tiempo de espera.
 */
async function searchOneSearx(base, query, own, category) {
  const q = encodeURIComponent(query);
  const cat = category === 'images' ? 'images' : 'general';
  // Solo motores sin Google (en tu propia instancia, settings.yml)
  const enginesParam = own && cat === 'general' ? '&engines=' + SEARX_ENGINES : '';
  const url = `${base}/search?q=${q}&format=json&categories=${cat}&safesearch=0&language=es-ES${enginesParam}`;
  // Instancias públicas: un poco más de tiempo a priv.au (suele responder mejor)
  const isPriv = /priv\.au/i.test(base);
  const timeout = own ? TIMEOUT_OWN_MS : isPriv ? Math.max(TIMEOUT_FAST_MS, 6500) : TIMEOUT_FAST_MS;
  let res = await fetchText(url, timeout);
  // Render free: la primera petición a una instancia dormida suele fallar → un reintento
  if (own && (!res.ok || !res.text) && (res.status === 0 || res.status >= 500)) {
    await new Promise((r) => setTimeout(r, 1500));
    res = await fetchText(url, timeout);
  }
  if (!res.ok) {
    return { results: null, status: res.status, error: res.error || 'http ' + res.status };
  }
  const results = parseSearxJson(res.text);
  if (!results) {
    return {
      results: null,
      status: res.status,
      error: res.text.trim().startsWith('<') ? 'HTML en vez de JSON' : 'JSON vacío o inválido',
    };
  }
  return { results, status: 200, error: null };
}

function wantsImageSearch(raw) {
  const n = String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return /\b(imagenes|fotos|foto de|pictures|images of|busca imagen|buscar imagen|mostrar imagen|imagen de)\b/.test(
    n
  );
}


function formatSearxReply(query, top, engine, category) {
  const isImg = category === 'images';
  const header = isImg
    ? `🖼️ **VIMANA (Imágenes:)** ${query}`
    : `🔍 **VIMANA (Búsqueda:)** ${query}`;
  const lines = top.map((r, i) => {
    let s = `${i + 1}. **${r.t}**`;
    const sn = (r.snippet || '').trim();
    if (sn && !isImg) {
      const max = 280;
      s += '\n   ' + (sn.length > max ? sn.slice(0, max).replace(/\s+\S*$/, '') + '…' : sn);
    }
    if (isImg && r.img) s += `\n   Vista: ${r.img}`;
    return s;
  });
  const foot = engine ? `\n\n_Fuente metabuscador: ${String(engine).replace(/^https?:\/\//, '')}_` : '';
  return {
    reply: `${header}\n\n${lines.join('\n\n')}${foot}`,
    links: top.map((r) => ({ t: r.t, u: r.u || r.img })),
  };
}

async function searchSearx(query, opts) {
  const own = getOwnSearx(opts);
  const tried = [];
  const bases = [];
  // Orden de calidad: priv.au primero (mejores resultados), luego el resto / instancia propia
  const prefer = 'https://priv.au';
  bases.push(prefer);
  if (own && bases.indexOf(own) < 0) bases.push(own);
  for (const b of SEARX_FALLBACK) {
    if (b && bases.indexOf(b) < 0) bases.push(b);
  }
  const category = (opts && opts.category) || (wantsImageSearch(query) ? 'images' : 'general');

  let best = null;
  for (let i = 0; i < bases.length; i++) {
    const base = bases[i];
    const isOwn = own && base === own;
    const r = await searchOneSearx(base, query, !!isOwn, category);
    tried.push({ base: base, status: r.status, error: r.error });
    if (r.results && r.results.length) {
      // Suficientes resultados → devolver ya (priv.au suele traer buenos)
      if (r.results.length >= 3 || /priv\.au/i.test(base)) {
        return { results: r.results, engine: base, tried: tried, category };
      }
      // Pocos resultados: guardar y probar la siguiente instancia
      if (!best || r.results.length > best.results.length) {
        best = { results: r.results, engine: base, tried: tried, category };
      }
      continue;
    }
  }
  if (best) return best;

  // DuckDuckGo: snippets de texto en pantalla (sin API key)
  try {
    const ddgUrl =
      'https://api.duckduckgo.com/?q=' +
      encodeURIComponent(query) +
      '&format=json&no_html=1&skip_disambig=1';
    const res = await fetchText(ddgUrl, TIMEOUT_FAST_MS + 3000);
    if (res.ok) {
      const data = JSON.parse(res.text);
      const out = [];
      if (data.AbstractText) {
        out.push({
          t: data.Heading || query,
          u: data.AbstractURL || ('https://duckduckgo.com/?q=' + encodeURIComponent(query)),
          snippet: String(data.AbstractText).replace(/\s+/g, ' ').slice(0, 360),
        });
      }
      const rel = Array.isArray(data.RelatedTopics) ? data.RelatedTopics : [];
      for (let i = 0; i < rel.length && out.length < 7; i++) {
        const item = rel[i];
        if (item && item.Text && item.FirstURL) {
          out.push({
            t: String(item.Text).split(' - ')[0].slice(0, 140),
            u: item.FirstURL,
            snippet: String(item.Text).replace(/\s+/g, ' ').slice(0, 300),
          });
        } else if (item && item.Topics) {
          for (let j = 0; j < item.Topics.length && out.length < 7; j++) {
            const t = item.Topics[j];
            if (t && t.Text && t.FirstURL) {
              out.push({
                t: String(t.Text).split(' - ')[0].slice(0, 140),
                u: t.FirstURL,
                snippet: String(t.Text).replace(/\s+/g, ' ').slice(0, 300),
              });
            }
          }
        }
      }
      if (out.length) {
        tried.push({ base: 'duckduckgo', status: 200, error: null });
        return { results: out, engine: 'duckduckgo', tried: tried };
      }
    }
  } catch (e) {
    tried.push({ base: 'duckduckgo', status: 0, error: 'fallo' });
  }

  return { results: [], engine: null, tried: tried };
}

async function searchWiki(query) {
  const api =
    'https://es.wikipedia.org/w/api.php?action=query&list=search&srsearch=' +
    encodeURIComponent(query) +
    '&utf8=1&format=json&origin=*&srlimit=3';
  const res = await fetchText(api, TIMEOUT_FAST_MS);
  if (!res.ok) return null;
  let search;
  try {
    search = JSON.parse(res.text);
  } catch {
    return null;
  }
  const hits = search && search.query && search.query.search;
  if (!hits || !hits.length) return null;
  const title = hits[0].title;
  const extractUrl =
    'https://es.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&titles=' +
    encodeURIComponent(title) +
    '&format=json&origin=*';
  const detailRes = await fetchText(extractUrl, TIMEOUT_FAST_MS);
  if (!detailRes.ok) return null;
  let detail;
  try {
    detail = JSON.parse(detailRes.text);
  } catch {
    return null;
  }
  const pages = detail && detail.query && detail.query.pages;
  if (!pages) return null;
  const page = Object.values(pages)[0];
  if (!page || !page.extract) return null;
  return {
    title: page.title || title,
    extract: String(page.extract).slice(0, 850),
    url: 'https://es.wikipedia.org/wiki/' + encodeURIComponent(page.title || title),
  };
}

function wikiRelevant(query, wiki) {
  if (!wiki || !wiki.title) return false;
  const qn = norm(query);
  const tn = norm(wiki.title + ' ' + (wiki.extract || ''));
  const keys = qn.split(' ').filter(function (w) { return w.length > 3; });
  if (!keys.length) return true;
  let hits = 0;
  keys.forEach(function (k) { if (tn.includes(k)) hits++; });
  return hits >= Math.min(2, keys.length);
}

function yahooUrl(query) {
  return 'https://search.yahoo.com/search?p=' + encodeURIComponent(query);
}

function tryMath(q) {
  const n = norm(q);
  const m =
    n.match(/(?:cuanto es|calcula|calc)\s*([0-9+\-*/().%\s]+)/i) ||
    n.match(/^([0-9+\-*/().%]+)$/);
  if (!m) return null;
  const expr = m[1].replace(/\s+/g, '');
  if (!/^[\d+\-*/().%]+$/.test(expr) || expr.length < 3) return null;
  try {
    const v = new Function('return (' + expr + ')')();
    if (typeof v !== 'number' || !isFinite(v)) return null;
    return String(Math.round(v * 1e10) / 1e10);
  } catch {
    return null;
  }
}

async function attachWebSecondary(base, query, opts) {
  try {
    const searx = await searchSearx(query, opts || {});
    if (searx && searx.results && searx.results.length) {
      const top = searx.results.filter((r) => !isSpamResult(r)).slice(0, 3);
      if (top.length) {
        const lines = top.map((r, i) => {
          let s = `${i + 1}. **${r.t}**`;
          const sn = (r.snippet || '').trim();
          if (sn) s += `\n   ${sn.length > 220 ? sn.slice(0, 220).replace(/\s+\S*$/, '') + '…' : sn}`;
          return s;
        });
        base.secondary_reply = `🔍 **VIMANA (Búsqueda:)**\n\n` + lines.join('\n\n');
        base.secondary_links = top.map((r) => ({ t: r.t, u: r.u }));
        return base;
      }
    }
    const wiki = await searchWiki(query);
    if (wiki) {
      base.secondary_reply =
        `📘 **Wikipedia** — ${wiki.title}\n\n${(wiki.extract || '').slice(0, 450)}`;
      base.secondary_links = [{ t: 'Leer en Wikipedia', u: wiki.url }];
    }
  } catch (_) {}
  return base;
}

async function procesar(pregunta, opts = {}) {
  const chatHistory = Array.isArray(opts.history) ? opts.history : [];
  let q = String(pregunta || '').trim(); // let: más abajo se reasigna (flujo dharmic → web)
  if (!q) return respuesta('Escribe un mensaje o una búsqueda.');
  try {
    const expanded = expandLetterChoice(q, chatHistory);
    if (expanded) q = expanded;
  } catch (_) {}

  const n = norm(q);
  const own = getOwnSearx();

  // Solo comando oculto ESTADO55V (no mostrar en menús al usuario)
  if (n === 'estado55v') {
    let probeMsg = 'no probado';
    if (own) {
      const probe = await searchOneSearx(own, 'test', true);
      probeMsg = probe.results
        ? `OK (${probe.results.length} resultados de prueba)`
        : `falló: ${probe.error || probe.status}`;
    }
    let jamMsg = 'JAMENDO_CLIENT_ID no definida en este servicio';
    if (hasJamendo()) {
      try {
        const jt = await searchInstrumental('piano', { limit: 3 });
        jamMsg = jt.ok && jt.results.length
          ? 'OK (' + jt.results.length + ' pistas de prueba)'
          : 'clave presente pero SIN pistas · ' + (jt.error || 'la API respondió vacío sin error');
      } catch (e) {
        jamMsg = 'falló: ' + ((e && e.message) || e);
      }
    }
    return respuesta(
      `**Estado del motor**\n\n` +
        `• SEARXNG_URL: ${own || '⚠️ NO DEFINIDA en el servicio del chat'}\n` +
        `• DATABASE_URL (Neon): ${process.env.DATABASE_URL ? 'conectada' : 'no definida'}\n` +
        `• OpenRouter (Nemotron): ${hasOpenRouter() ? 'clave presente · ' + getModel() : 'sin clave'}\n` +
        `• Prueba a el metabuscador: ${probeMsg}\n` +
        `• Jamendo: ${jamMsg}\n\n` +
        (own
          ? `Si la URL está bien pero falla, el free tier puede estar dormido: espera 1 min y reintenta.`
          : `Pon en Render (servicio del CHAT) la variable:\nSEARXNG_URL=https://apsara-searxng.onrender.com`),
      own ? [{ t: 'Abrir el metabuscador', u: own }] : [],
      ['ayuda', 'casa', 'dharma']
    );
  }

  // Descargas = solo el navegador (YOCO). No IA.
  if (
    /\b(descargar|descarga|exportar|copia|copiar)\b/.test(n) &&
    /\b(word|docx|excel|csv|txt|powerpoint|ppt|archivo)\b/.test(n)
  ) {
    return respuesta(
      'La descarga se hace en tu navegador. Escribe de nuevo en el chat: **descargar word** (o excel) cuando el texto ya esté en pantalla. Si no aparece el archivo, revisa el bloqueador de ventanas emergentes.',
      [],
      ['ayuda']
    );
  }

  if (['limpiar', 'borrar chat', 'reiniciar', 'vaciar'].some((k) => n === k)) {
    return respuesta('Chat limpio. Namaste 🌺', [], ['ayuda'], { action: 'LIMPIAR' });
  }

  // Si pide ESCUCHAR música (p. ej. "música de meditación", "piano instrumental") → Jamendo.
  // Se calcula ANTES del glosario/meditación para que no la intercepten.
  const pideMusicaJamendo =
    typeof isJamendoQuery === 'function' &&
    isJamendoQuery(n) &&
    /\b(musica|música|pista|pistas|escuchar|reproduc|ponme|mp3|instrumental|piano|ambient|jazz|new age|nueva era|guitar|flute)\b/.test(n);

  // Social / identidad LOCAL primero (gracias, saludo) — sin IA ni red
  try {
    const locEarly = pideMusicaJamendo ? null : tryLocalKnowledge(q);
    if (locEarly && locEarly.reply) {
      const short =
        /\b(gracias|hola|namaste|namasté|quien eres|quién eres|adios|adiós)\b/i.test(q) ||
        q.trim().length < 90;
      // Respuestas sociales e identidad siempre prioritarias
      if (
        short ||
        locEarly.imageAlt === 'gratitud' ||
        /\b(quien eres|quién eres|vimana|apsara)\b/i.test(q)
      ) {
        return respuesta(locEarly.reply, locEarly.links || [], locEarly.options || ['ayuda'], {
          image: locEarly.image,
          imageSize: locEarly.imageSize,
          imageAlt: locEarly.imageAlt,
        });
      }
    }
  } catch (_) {}

  // Solo comando exacto "ayuda" / "comandos" / "menu" (NO "ayudame a buscar…")
  if (n === 'ayuda' || n === 'comandos' || n === 'menu' || n === 'menú' || n === 'help') {
    const helpTxt =
      'Ayuda — Apsara Vimana\n\n' +
      '• Escribe un tema y te respondemos con lo que haya disponible\n' +
      '• vimana music / radio online — música del proyecto\n' +
      '• Música instrumental: piano instrumental, ambient, new age, jazz instrumental, quiero escuchar música instrumental\n' +
      '• clima en … — tiempo actual\n' +
      '• pañcāṅga hoy / tithi / nakshatra — calendario lunar (VIMANA)\n' +
      '• mapa de … / waze — ubicación con enlace a Waze\n' +
      '• libros de sai baba / biblioteca — PDFs y lecturas\n' +
      '• receta vegetariana — productos/recetas\n' +
      '• descargar word | txt | excel — último mensaje · todo el chat · desde «frase»\n' +
      '• gita capítulo 1 (hasta 18) — versos; o pregunta por karma, dharma, devoción\n' +
      '• Plantas: tulsi, ashwagandha, etc.\n' +
      '• limpiar — vaciar el chat (solo esa palabra)\n' +
      '• cuanto es 12*5 — calculadora\n\n' +
      'Si el chat no responde bien, espera un momento e inténtalo de nuevo. Namaste';
    return respuesta(
      helpTxt,
      [{ t: 'Sitio Vimana', u: 'https://vimana.rf.gd/' }],
      ['gita capítulo 1', 'vimana music', 'piano instrumental', 'limpiar']
    );
  }

  // Saludos cálidos (nunca mencionar SearXNG al usuario)
  if (
    /^(hola|hello|hey|buenas|buen dia|buen día|buenos dias|buenos días|buenas tardes|buenas noches|namaste|namasté|namaskar|pranaam|pranam|om sai ram|sai ram|hare krishna|jai sri ram|jey sri ram|jay shri ram)\b/.test(
      n
    ) &&
    n.length < 60 &&
    !/\b(busca|buscar|clima|gita|libro|que es|qué es|quien es|quién es|como te llamas|cómo te llamas|tu nombre|quien eres|quién eres)\b/.test(n)
  ) {
    const saludo =
      'Namasté, querido aspirante espiritual 🌺\n\n' +
      'Qué alegría coincidir en este espacio. Espero que tu día vaya con calma y buena energía.\n\n' +
      'Estoy aquí para acompañarte: conversar, reflexionar, maestros, Ayurveda, yoga o lo que surja del corazón.\n\n' +
      '¿Cómo vibra tu energía hoy y en qué te puedo ayudar?';
    return respuesta(saludo, [], ['quién eres', 'ayuda', 'vimana music']);
  }


  // Meditación guiada / práctica (no clima; fallback local si la red/IA falla)
  if (
    !pideMusicaJamendo &&
    (/\b(meditaci[oó]n|meditar|meditacion)\b/.test(n) ||
      (/\b(guiada|apertura del coraz[oó]n|apertura de coraz[oó]n)\b/.test(n) &&
        /\b(minuto|tiempo|guiada|coraz|medit)\b/.test(n)))
  ) {
    const yaElige =
      /\b(guiada|guiado)\b/.test(n) ||
      /\bapertura\b/.test(n) ||
      /\bsin\s+l[ií]mite\b/.test(n) ||
      /\b\d+\s*min/.test(n);
    const localGuida =
      'Namasté, querido aspirante espiritual 🙏\n\n' +
      'Aquí tienes una **meditación guiada de apertura del corazón**, sin reloj: síguela a tu ritmo.\n\n' +
      '### Preparación\n' +
      'Siéntate con la espalda erguida y cómoda. Manos en el regazo o sobre el corazón. Cierra los ojos.\n\n' +
      '### 1. Respiración\n' +
      'Observa la respiración natural 5–10 ciclos. Si la mente divaga, vuelve suavemente al aire.\n\n' +
      '### 2. Espacio del corazón\n' +
      'Lleva la atención al pecho. Imagina una luz suave que pulsa con cada latido: al inhalar se expande, al exhalar se profundiza.\n\n' +
      '### 3. Bhavana (cualidades)\n' +
      'Repite en silencio, al ritmo de la respiración:\n' +
      '• Inhalo **compasión**… exhalo juicio\n' +
      '• Inhalo **gratitud**… exhalo carencia\n' +
      '• Inhalo **amor**… exhalo miedo\n' +
      '• Inhalo **paz**… exhalo urgencia\n\n' +
      '### 4. Expansión sin límite de tiempo\n' +
      'Deja que esa luz envuelva el cuerpo, la habitación y, si lo sientes, más allá. No hay meta: solo presencia. Quédate tanto como el cuerpo pida.\n\n' +
      '### 5. Cierre\n' +
      'Vuelve a la nariz. Tres respiraciones conscientes. Mueve dedos y abre los ojos despacio. Una mano al pecho: agradece este espacio.\n\n' +
      '_Si la red falló un momento, esta práctica local sigue disponible. Puedes pedir *vimana music* o *piano instrumental* de fondo._';

    if (hasOpenRouter() && yaElige) {
      try {
        const ai = await generateApsaraReply({
          history: chatHistory,
          pregunta: q,
          localContext:
            'MEDITACIÓN: el usuario YA eligió (guiada / apertura del corazón / sin límite de tiempo u otra duración). ' +
            'Entrega YA la práctica completa en español, pasos claros, tono Apsara. ' +
            'NO preguntes de nuevo. NUNCA hables de clima. Si el historial menciona el mismo tema, continúa esa secuencia.',
          webSnippets: '',
        });
        if (ai && String(ai).trim().length > 80) {
          return aiRespuesta(cleanAiText(ai), ['meditación guiada', 'vimana music', 'ayuda']);
        }
      } catch (_) {}
      // IA caída o lenta → práctica local inmediata
      return respuesta(localGuida, [], ['vimana music', 'piano instrumental', 'ayuda']);
    }

    if (hasOpenRouter() && !yaElige) {
      try {
        const ai = await generateApsaraReply({
          history: chatHistory,
          pregunta: q,
          localContext:
            'El usuario pide meditación. Pregunta con calma estilo y duración, o si el historial ya tiene preferencias, da la práctica. Nunca clima.',
          webSnippets: '',
        });
        if (ai && String(ai).trim().length > 60) {
          return aiRespuesta(cleanAiText(ai), ['meditación guiada', 'apertura del corazón', 'ayuda']);
        }
      } catch (_) {}
    }

    if (yaElige) {
      return respuesta(localGuida, [], ['vimana music', 'piano instrumental', 'ayuda']);
    }
    return respuesta(
      'Namasté, querido aspirante espiritual 🌺\n\n' +
        'Con gusto te acompaño en una **meditación**.\n\n' +
        'Dime cómo la prefieres:\n' +
        '• **Guiada** (paso a paso)\n' +
        '• **Apertura del corazón**\n' +
        '• **Solo música de fondo** (*piano instrumental* o *vimana music*)\n\n' +
        'Duración: **5**, **10**, **15** minutos o **sin límite de tiempo**.',
      [],
      ['meditación guiada', 'apertura del corazón', 'piano instrumental', 'ayuda']
    );
  }



  // Búsqueda de imágenes → SearXNG (categories=images), no listar instancias


  // Pañcāṅga / clima astrológico — ANTES que clima meteorológico
  try {
    const panEarly = await tryPanchanga(q);
    if (panEarly && panEarly._forceAi && hasOpenRouter()) {
      try {
        const ai = await generateApsaraReply({
          history: chatHistory,
          pregunta: q,
          localContext: panEarly.localContext || panEarly.reply,
          webSnippets: '',
        });
        if (ai && String(ai).trim().length > 40) {
          return aiRespuesta(
            (panEarly.reply ? panEarly.reply + '\n\n' : '') + cleanAiText(ai),
            panEarly.options || ['pañcāṅga hoy', 'clima en San Salvador', 'ayuda']
          );
        }
      } catch (_) {}
    }
    if (panEarly && panEarly.reply) {
      return respuesta(
        panEarly.reply,
        panEarly.links || [],
        panEarly.options || ['pañcāṅga hoy', 'clima en San Salvador', 'ayuda']
      );
    }
  } catch (e) {
    console.error('panchanga-early', e && e.message);
  }

  // Clima / herramientas rápidas — antes de web e IA (estable)
  try {
    const toolEarly = await tryTools(q);
    if (toolEarly && toolEarly.reply) {
      return respuesta(
        toolEarly.reply,
        toolEarly.links || [],
        toolEarly.options || ['ayuda', 'limpiar']
      );
    }
  } catch (e) {
    console.error('tools-early', e && e.message);
  }

  if (wantsImageSearch(q) && !wantsWebSearch(q)) {
    try {
      const sx = (await searchSearx(q, { ...opts, category: 'images' })) || { results: [] };
      const top = (sx.results || []).filter((r) => !isSpamResult(r)).slice(0, 8);
      if (top.length) {
        const fmt = formatSearxReply(q, top, sx.engine, 'images');
        return respuesta(fmt.reply, fmt.links, ['ayuda', 'limpiar']);
      }
      return respuesta(
        `🖼️ **VIMANA (Imágenes:)** ${q}\n\nNo hubo resultados de imágenes en este momento. Prueba de nuevo o escribe *buscar por internet ${q}*.`,
        [],
        ['buscar por internet ' + q, 'ayuda']
      );
    } catch (_) {}
  }

  // Búsqueda web explícita — resultados en pantalla o IA (rápido)
  if (wantsWebSearch(q)) {
    const webQ = stripWebSearchPrefix(q) || q;
    // Despertar en paralelo (no esperar mucho)
    const ownWake = getOwnSearx(opts);
    const wakeP = ownWake
      ? fetchText(ownWake + '/', 2500).catch(() => null)
      : Promise.resolve(null);

    let searx = { results: [], tried: [] };
    try {
      await Promise.race([
        wakeP,
        new Promise((r) => setTimeout(r, 2000)),
      ]);
      searx = (await searchSearx(webQ, opts)) || searx;
    } catch (_) {}

    if (searx.results && searx.results.length) {
      const top = searx.results.filter((r) => !isSpamResult(r)).slice(0, 6);
      if (top.length) {
        const lines = top.map((r, i) => {
          let s = `${i + 1}. **${r.t}**`;
          const sn = (r.snippet || '').trim();
          if (sn) {
            const max = 280;
            const body = sn.length > max ? sn.slice(0, max).replace(/\s+\S*$/, '') + '…' : sn;
            s += `\n   ${body}`;
          }
          return s;
        });
        return respuesta(
          `🔍 **VIMANA (Búsqueda:)** ${webQ}\n\n${lines.join('\n\n')}`,
          top.map((r) => ({ t: r.t, u: r.u })),
          ['ayuda', 'limpiar']
        );
      }
    }

    // IA de regreso: información útil en pantalla (no timeout vacío)
    if (hasOpenRouter()) {
      try {
        const ai = await generateApsaraReply({
          history: chatHistory,
          pregunta: webQ,
          localContext:
            'El usuario pidió búsqueda por internet. Entrega YA información educativa clara y estructurada en español sobre el tema. ' +
            'Si es hierbas/productos: nombres, usos orientativos, precauciones. No digas que no puedes navegar. No inventes URLs falsas. ' +
            'No menciones meditación ni clima. No digas que la red falló.',
          webSnippets: '',
        });
        if (ai && String(ai).trim().length > 60) {
          return respuesta(
            `🔍 **VIMANA (Búsqueda:)** ${webQ}\n\n` + cleanAiText(ai),
            [],
            ['ayuda', 'limpiar']
          );
        }
      } catch (_) {}
    }

    // Wiki solo si es relevante
    try {
      const wiki = await searchWiki(webQ);
      if (wiki && wikiRelevant(webQ, wiki)) {
        return respuesta(
          `🔍 **VIMANA (Búsqueda:)** ${webQ}\n\n**${wiki.title}**\n${wiki.extract}`,
          [{ t: wiki.title, u: wiki.url }],
          ['ayuda', 'limpiar']
        );
      }
    } catch (_) {}

    // Sin errores técnicos al usuario: IA o mensaje suave
    if (hasOpenRouter()) {
      try {
        const ai2 = await generateApsaraReply({
          history: chatHistory,
          pregunta: webQ,
          localContext:
            'Responde en español con información útil y clara sobre la consulta. ' +
            'No menciones fallos de red, APIs ni metabuscadores. Sé Apsara Vimana.',
          webSnippets: '',
        });
        if (ai2 && String(ai2).trim().length > 40) {
          return respuesta(cleanAiText(ai2), [], ['ayuda', 'limpiar']);
        }
      } catch (_) {}
    }
    return respuesta(
      `Namaste. 🙏 Sobre **${webQ}** no hay resultados web en este momento. ` +
        'Puedes reformular la pregunta o escribir un nombre más concreto (por ejemplo un maestro o un tema).',
      [],
      ['ayuda', 'limpiar']
    );
  }

  const math = tryMath(q);
  if (math != null) return respuesta(`🔢 Resultado: **${math}**`, [], ['ayuda']);

  // Clima / divisa / país — ANTES que mapas (no confundir "clima en San Salvador" con Waze)
  try {
    const tool = await tryTools(q);
    if (tool && tool.reply) {
      return respuesta(tool.reply, tool.links || [], tool.options || ['ayuda', 'limpiar']);
    }
  } catch (e) { /* seguir */ }

  // Mapas: geocoding + Waze (sin Leaflet)
  try {
    const mp = await tryMaps(q);
    if (mp && mp.reply) {
      return respuesta(mp.reply, mp.links || [], mp.options || ['ayuda'], {
        map: mp.map || null,
      });
    }
  } catch (e) {
    console.error('maps', e && e.message);
  }

  // Pañcāṅga / tithi / nakṣatra (cálculo Vimana)
  try {
    const pan = await tryPanchanga(q);
    if (pan && pan._forceAi && hasOpenRouter()) {
      try {
        const ai = await generateApsaraReply({
          history: chatHistory,
          pregunta: q,
          localContext: pan.localContext || pan.reply,
          webSnippets: '',
        });
        if (ai && String(ai).trim().length > 40) {
          return aiRespuesta(
            (pan.reply ? pan.reply + '\n\n' : '') + cleanAiText(ai),
            pan.options || ['pañcāṅga hoy', 'ayuda']
          );
        }
      } catch (_) {}
    }
    if (pan && pan.reply) {
      return respuesta(pan.reply, pan.links || [], pan.options || ['ayuda']);
    }
  } catch (e) {
    console.error('panchanga', e && e.message);
  }

  // Recetas vegetarianas (Open Food Facts / Edamam opcional)
  try {
    const rec = await tryRecipes(q);
    if (rec && rec.reply) {
      return respuesta(rec.reply, rec.links || [], rec.options || ['ayuda']);
    }
  } catch (e) {
    console.error('recipes', e && e.message);
  }

  // Música Vimana + Jamendo (await; antes de IA)
  try {
    // Escuchar instrumental → Jamendo primero (nunca MP3 InfinityFree)
    if (typeof isJamendoQuery === 'function' && isJamendoQuery(n) &&
        !(typeof wantsExternalMusicLinks === 'function' && wantsExternalMusicLinks(n))) {
      try {
        const jam0 = await tryJamendo(q);
        if (jam0 && jam0.tracks && jam0.tracks.length) {
          return respuesta(jam0.reply, jam0.links || [], jam0.options || ['ayuda'], {
            tracks: jam0.tracks,
          });
        }
        if (jam0 && jam0.reply) {
          return respuesta(
            jam0.reply,
            jam0.links || [],
            jam0.options || ['piano instrumental', 'ambient', 'más música', 'ayuda'],
            { tracks: jam0.tracks || [] }
          );
        }
      } catch (e) {
        console.error('jamendo-first', e && e.message);
      }
    }

    const mus = await tryMusic(q);
    if (mus && mus._forceWeb) {
      let out = respuesta(mus.reply, mus.links || [], mus.options || ['ayuda'], {
        image: mus.image || '/imagenes/Pensando.jpg',
        imageSize: mus.imageSize || 'state',
        imageAlt: mus.imageAlt || 'Pensando',
      });
      out = await attachWebSecondary(out, mus._topic || q);
      if (out.secondary_reply) return out;
    } else if (mus && mus.reply) {
      return respuesta(mus.reply, mus.links || [], mus.options || ['ayuda'], {
        media: mus.media || [],
        tracks: mus.tracks || [],
        image: mus.image,
        imageSize: mus.imageSize,
        imageAlt: mus.imageAlt,
      });
    }
  } catch (e) {
    console.error('music', e && e.message);
  }


  const query = q.replace(/^\/?buscar\s+/i, '').trim() || q;

  

  // Música / radio Vimana (prioridad propia)
  

  // Biblioteca local (libros Sai + maestros) ANTES de ficha biográfica
  try {
    if (
      typeof procesarBiblioteca === 'function' &&
      (/\b(libro|libros|biblioteca|vahini|bhajanavali|descargar pdf|recomend|lectura)\b/.test(n) ||
        (/\b(sai baba|sathya sai)\b/.test(n) && /\b(libro|libros|leer|pdf|link|enlace|descarga|recomend)\b/.test(n)))
    ) {
      const bib = procesarBiblioteca(q);
      if (bib && bib.reply) {
        const extra = {};
        if (/sai|sathya/i.test(n) || /sai|sathya/i.test(bib.reply || '')) {
          extra.image = '/imagenes/SathyaSaiBaba.jpg';
          extra.imageSize = 'card';
          extra.imageAlt = 'Biblioteca Sai';
        }
        return respuesta(bib.reply, bib.links || [], bib.options || ['📚 Menú biblioteca', 'ayuda'], extra);
      }
    }
  } catch (e) {
    console.error('biblioteca', e && e.message);
  }

  // 0) Maestros ANTES del glosario (evita "Ravi Shankar" = sitar del glosario musical)
  try {
    const ma = tryMaestros(q);
    if (ma && ma._askChoice) {
      return respuesta(ma.reply, ma.links || [], ma.options || [], {
        image: ma.image || '/imagenes/Pensando.jpg',
        imageSize: ma.imageSize || 'state',
        imageAlt: ma.imageAlt || 'Pensando',
      });
    }
    if (ma && ma._aiMaster && ma.master && hasOpenRouter()) {
      try {
        const ctx = masterAiContext(ma.master, q);
        const ai = await generateMasterReply(q, ctx);
        if (ai && String(ai).trim().length > 40) {
          const body = String(ai).replace(/^\*\*Urvashi Apsara Vimana\*\*\s*/i, '').trim();
          const extra = {};
          if (ma.master.image) {
            extra.image = ma.master.image;
            extra.imageSize = 'card';
            extra.imageAlt = ma.master.title;
          }
          return aiRespuesta(body, [], extra);
        }
      } catch (_) {}
      return respuesta(ma.reply || ma.master.summary, [], [], {
        image: ma.image || (ma.master && ma.master.image),
        imageSize: 'card',
        imageAlt: ma.master && ma.master.title,
      });
    }
    if (ma && ma.reply) {
      return respuesta(ma.reply, ma.links || [], ma.options || [], {
        image: ma.image,
        imageSize: ma.imageSize || 'card',
        imageAlt: ma.imageAlt,
      });
    }
  } catch (e) { /* seguir */ }


  // Contactos/web del maestro sin nombre claro → no buscar basura (cafeterías, etc.)
  try {
    const nContact = n;
    if (
      /contacto|contactos|sitio web|sitios web|pagina oficial|página oficial|web oficial|pagina web|página web/.test(
        nContact
      ) &&
      /maestro|maestra|gur[uú]/.test(nContact)
    ) {
      // si maestros no matcheó arriba, pedir nombre
      const { findMaster: fm } = require('./maestros');
      if (!fm(q)) {
        return respuesta(
          '🌐 **Sitios oficiales**\n\n' +
            'Para darte los **contactos o páginas oficiales correctas**, dime el nombre del maestro, por ejemplo:\n\n' +
            '• *sitio web de Sri Sri Ravi Shankar*\n' +
            '• *contactos de Sadhguru*\n' +
            '• *página oficial de Sathya Sai Baba*\n\n' +
            'Así evitamos resultados confusos y te orientamos a fuentes de la tradición.',
          [],
          [
            'sitio web Sri Sri Ravi Shankar',
            'contactos Sadhguru',
            'página oficial Sathya Sai Baba',
            'ayuda',
          ]
        );
      }
    }
  } catch (_) {}

  // 0b) Identidad Vimana + glosario sánscrito local
  try {
    const loc = tryLocalKnowledge(q);
    if (loc && loc.reply) {
      return respuesta(loc.reply, loc.links || [], loc.options || ['ayuda'], {
        image: loc.image,
        imageSize: loc.imageSize,
        imageAlt: loc.imageAlt,
      });
    }
  } catch (e) { /* seguir */ }


    // 1c) Libros sagrados ≠ Gita (ej. Bhakti-rasamrta-sindhu) → IA, no FAQ Gita
  try {
    if (typeof isOtherSacredBook === 'function' && isOtherSacredBook(n) && hasOpenRouter()) {
      const ai = await generateApsaraReply({
            history: chatHistory,
        pregunta: q,
        localContext:
          'El usuario pregunta por un libro sagrado DISTINTO del Bhagavad Gita. ' +
          'Habla de ESE libro (autor, contenido, importancia en el bhakti). ' +
          'Ejemplo: Bhakti-rasāmṛta-sindhu (Néctar de la devoción) de Rūpa Gosvāmī. ' +
          'NO respondas con versos ni FAQ del Gita.',
      });
      if (ai && String(ai).trim().length > 40) {
        const body = cleanAiText(ai);
        return aiRespuesta(body, ['ayuda']);
      }
    }
  } catch (e) { /* seguir */ }

  // 2) Ayurveda / plantas
  try {
  // Continuidad: "con qué combinar" / "más sobre esto" con historial (planta / tema)
  try {
    const hist = Array.isArray(chatHistory) ? chatHistory : [];
    const lastBot = [...hist].reverse().find((m) => m && m.role === 'assistant' && m.content);
    const lastUser = [...hist].reverse().find((m) => m && m.role === 'user' && m.content);
    const prev = String((lastBot && lastBot.content) || '') + ' ' + String((lastUser && lastUser.content) || '');
    const prevN = prev.toLowerCase();
    const followQ =
      /\b(con\s*que|con\s*qué|combin|combinar|junto a|junto con|mezcl|acompan|acompañ)\b/.test(n) ||
      /\b(y eso|mas de eso|más de eso|sobre (eso|esto|ella|el)|y la planta|esa planta)\b/.test(n);
    if (followQ && hasOpenRouter()) {
      let topic = '';
      if (/tulsi|albahaca|holy basil/i.test(prev)) topic = 'Tulsi (Ocimum sanctum)';
      else if (/curcuma|cúrcuma|turmeric|haridra/i.test(prev)) topic = 'Cúrcuma / Haridra (Curcuma longa)';
      else if (/🌿|haridra|planta|áyurveda|ayurveda/i.test(prev)) {
        const m = prev.match(/🌿\s*\*?\*?([A-Za-zÁÉÍÓÚáéíóúñÑ\s]{3,40})/);
        if (m) topic = m[1].trim();
      }
      if (topic) {
        const ai = await generateApsaraReply({
          history: chatHistory,
          pregunta: q,
          localContext:
            'El usuario sigue hablando de la planta o hierba: ' +
            topic +
            '. Responde SOLO sobre combinaciones, usos conjuntos o sinergia educativa con otras hierbas de tradición áyurveda/herbolaria. ' +
            'No inventes calles, moda ni colores de ropa. No cambies de tema. Tono de aspirante espiritual. Uso educativo, no consejo médico.',
          webSnippets: '',
        });
        if (ai && String(ai).trim().length > 60) {
          return respuesta(cleanAiText(ai), [], ['Plantas Ayurveda', topic.split(' ')[0], 'ayuda'], {
            agent: true,
          });
        }
      }
    }
  } catch (e) {
    console.error('follow-plant', e && e.message);
  }

const ay = await tryAyurveda(q);
    if (ay && ay._forceWeb) {
      let out = respuesta(ay.reply, ay.links || [], ay.options || ['ayuda'], {
        image: ay.image,
        imageSize: ay.imageSize || 'state',
        imageAlt: ay.imageAlt,
      });
      out = await attachWebSecondary(out, ay._topic || q);
      if (out.secondary_reply) return out;
    } else if (ay && ay.reply) {
      // Plantas / Ayurveda: IA con contexto (no dejar solo el aviso de catálogo)
      if ((ay._aiEnrich || ay._forceAi) && hasOpenRouter()) {
        try {
          let plantHint = ay._plantMissing || '';
          if (!plantHint && /explicame esta planta|explicame esta planta|con ia/.test(n)) {
            const hist = Array.isArray(chatHistory) ? chatHistory : [];
            const prevU = [...hist].reverse().find((m) => m && m.role === 'user' && m.content);
            const prevT = String((prevU && prevU.content) || '');
            const pm = prevT.match(
              /(?:beneficios?|propiedades|sobre)\s+(?:del?|de la|de los)?\s*([a-záéíóúñ\s]{3,40})/i
            ) || prevT.match(/\b(oregano|orégano|manzanilla|romero|jengibre|aloe|tulsi|neem|ashwagandha)\b/i);
            if (pm) plantHint = (pm[1] || pm[0] || '').trim();
          }
          if (!plantHint) {
            const qm = q.match(
              /\b(oregano|orégano|manzanilla|romero|jengibre|aloe|tulsi|neem|ashwagandha|[a-záéíóúñ]{4,20})\b/i
            );
            if (qm && !/^(habla|explica|beneficios|plantas|tradicional)/i.test(qm[1])) plantHint = qm[1];
          }
          const ctx =
            (plantHint
              ? 'TEMA: beneficios / usos tradicionales de la planta o hierba «' +
                plantHint +
                '». Responde YA con orientación educativa (tradición, cocina, herbolaria). ' +
                'Incluye 4–6 puntos claros, 1 precaución breve y cierra con una pregunta. ' +
                'NO digas que no está en catálogo. NO digas que buscas en internet. NO consejo médico.\n\n'
              : ay._forceAi
                ? 'PROFUNDIZAR en Ayurveda o hierbas. Sé concreta e interactiva (A/B/C al final). NO busques en internet.\n\n'
                : '') +
            (ay._deepTopic ? 'Ángulo: ' + ay._deepTopic + '\n\n' : '') +
            (ay.reply || '');
          const ai = await generateApsaraReply({
            history: chatHistory,
            pregunta: plantHint
              ? 'Explícame de forma clara y educativa los beneficios tradicionales de: ' + plantHint
              : q,
            localContext: ctx,
            webSnippets: '',
            timeoutMs: 45000,
            maxTokens: 2000,
          });
          if (ai && String(ai).trim().length > 40) {
            return aiRespuesta(cleanAiText(ai), ay.options || ['Plantas Ayurveda', 'ayuda'], {
              image: ay.image,
              imageSize: ay.imageSize,
              imageAlt: ay.imageAlt,
            }, ay.links || []);
          }
        } catch (e) {
          console.error('ayurveda-ai', e && e.message);
        }
      }
      // Solo ficha local completa (no el aviso corto de "no encontrada")
      if (!ay._plantMissing && !ay._forceAi) {
        return respuesta(ay.reply, ay.links || [], ay.options || ['ayuda'], {
          image: ay.image,
          imageSize: ay.imageSize,
          imageAlt: ay.imageAlt,
        });
      }
      // Aviso de planta faltante sin IA → no cortar: dejar seguir al bloque IA general
    }
  } catch (e) { /* seguir */ }




  // Aromaterapia + Flores de Bach (local)
  try {
    const ar = tryAromaterapia(q);
    if (ar && ar.reply) {
      return respuesta(ar.reply, ar.links || [], ar.options || ['ayuda']);
    }
  } catch (e) { /* seguir */ }



  // 2b) Escrituras (Gita, Vedas, Ramayana) — antes que plantas
  try {
    const dh = await tryDharmic(q, chatHistory);
    if (dh && dh._forceWeb) {
      const webQ = dh._topic || q;
      let out = respuesta(dh.reply || '📚 Buscando el libro en internet…', dh.links || [], dh.options || ['ayuda'], {
        image: '/imagenes/Pensando.jpg',
        imageSize: 'state',
        imageAlt: 'Pensando',
      });
      out = await attachWebSecondary(out, webQ);
      if (out.secondary_reply) return out;
      // si falla secondary, continuar pipeline web normal con la misma query
      q = webQ;
    } else if (dh && dh._askChoice) {
      return respuesta(dh.reply, dh.links || [], dh.options || ['ayuda'], {
        image: dh.image,
        imageSize: dh.imageSize || 'state',
        imageAlt: dh.imageAlt || 'Pensando',
      });
    } else if (dh && dh._versesOnly && dh.reply) {
      // Solo versos: UNA burbuja, sin web
      return respuesta(dh.reply, dh.links || [], dh.options || ['ayuda']);
    } else if (dh && dh.reply) {
      // Explicación Gita / ampliar → IA (no listar versos ni SearXNG)
      if ((dh._forceAi || dh._gitaExplain || dh._aiEnrich) && hasOpenRouter()) {
        try {
          const level = dh._gitaLevel || 'general';
          const topics = (dh._gitaTopics || []).join(', ');
          const ai = await generateApsaraReply({
            history: chatHistory,
            pregunta: q,
            localContext:
              'Tema: Bhagavad Gita. Modo: EXPLICACIÓN / ORIENTACIÓN (no vuelques versos sánscritos ni listas de ślokas).\n' +
              'Si preguntan cómo estudiar, cómo leer o cómo acercarse al Gita: da un método práctico (actitud, orden de capítulos sugerido, lectura lenta, un verso al día, con maestro o solo, etc.), NO el texto del capítulo 1.\n' +
              'Nivel: ' +
              level +
              '. ' +
              (topics ? 'Ángulos pedidos: ' + topics + '. ' : '') +
              (String(topics).includes('solo-resumen') || String(topics).includes('resumen-capitulo') || String(topics).includes('profundizar-texto')
                ? 'IMPORTANTE: el usuario ya vio los versos. Explica y profundiza el SENTIDO; NO repitas listas de versos sánscritos ni 1.1, 1.2… Mantén el hilo de la conversación. '
                : '') +
              'Si piden pocas líneas, sé breve. Si piden principiante, lenguaje muy claro. ' +
              'Al final, 2–3 caminos del mismo tema (método de estudio, karma yoga, cap. 2) sin salir del Gita.\n\n' +
              (dh._aiContext ? 'Postura: ' + dh._aiContext + '\n\n' : '') +
              'Base local:\n' +
              (dh.reply || ''),
            webSnippets: '',
          });
          if (ai && String(ai).trim().length > 50) {
            const body = String(ai).replace(/^\*\*Urvashi Apsara Vimana\*\*\s*/i, '').trim();
            return aiRespuesta(
              body,
              dh.options || ['Gita para principiantes', 'Karma yoga en el Gita', 'Gita capítulo 2', 'ayuda'],
              { image: dh.image, imageSize: dh.imageSize, imageAlt: dh.imageAlt },
              dh.links || []
            );
          }
        } catch (_) {}
      }
      return respuesta(dh.reply, dh.links || [], dh.options || ['ayuda'], {
        image: dh.image,
        imageSize: dh.imageSize,
        imageAlt: dh.imageAlt,
      });
    }
  } catch (e) { /* seguir */ }



  // Letras sueltas A–D o frases de menú Ayurveda → tryAyurveda (no SearXNG)
  try {
    const menuHit =
      /^(?:opci[oó]n\s*)?[abcd]\s*[).]?$/.test(n) ||
      /plantas de la base ayurveda|base ayurveda|los tres doshas|rutina diaria dinacharya|alimentaci[oó]n seg[uú]n ayurveda/.test(
        n
      );
    if (menuHit) {
      const ay = await tryAyurveda(q);
      if (ay && ay.reply) {
        if ((ay._aiEnrich || ay._forceAi) && hasOpenRouter()) {
          try {
            const ai = await generateApsaraReply({
            history: chatHistory,
              pregunta: q,
              localContext:
                'El usuario eligió una opción del menú Ayurveda (A/B/C/D). Desarrolla ese ángulo sin repetir intros largas. Ofrece de nuevo A/B/C/D al final si cabe.\n\n' +
                (ay.reply || ''),
              webSnippets: '',
            });
            if (ai && String(ai).trim().length > 50) {
              const body = String(ai).replace(/^\*\*Urvashi Apsara Vimana\*\*\s*/i, '').trim();
              return aiRespuesta(
                body,
                ay.options || ['Plantas Ayurveda', 'ayuda'],
                { image: ay.image, imageSize: ay.imageSize, imageAlt: ay.imageAlt },
                ay.links || []
              );
            }
          } catch (_) {}
        }
        return respuesta(ay.reply, ay.links || [], ay.options || ['ayuda'], {
          image: ay.image,
          imageSize: ay.imageSize,
          imageAlt: ay.imageAlt,
        });
      }
    }
  } catch (_) {}

  // Forzar Jamendo (reproductores reales) antes de IA — cualquier género instrumental / nueva era
  try {
    // YouTube / videos musicales → IA (nunca Jamendo)
  try {
    if (typeof wantsExternalMusicLinks === 'function' && wantsExternalMusicLinks(n) && hasOpenRouter()) {
      const ai = await generateApsaraReply({
        history: chatHistory,
        pregunta: q,
        localContext:
          'El usuario pide recomendaciones de YouTube o videos musicales con enlaces. ' +
          'Obligatorio: lista numerada (si pide 15–20, da al menos 12–20 ítems). ' +
          'Cada ítem: título en una línea y URL en la siguiente (sin markdown [text](url), sin repetir la misma URL). ' +
          'Temas: zen, meditación, relajación, bowls, piano suave, nature sounds, 432Hz, etc. ' +
          'Aviso breve sobre embed. NO ofrezcas primero el reproductor interno ni Jamendo. ' +
          'Tono de Apsara: cálida y útil.',
        webSnippets: '',
      });
      if (ai && String(ai).trim().length > 80) {
        // Una sola burbuja (sin partir la lista 1–20 ni chips en medio)
        return respuesta(cleanAiText(ai), [], ['ayuda', 'limpiar'], { agent: true });
      }
    }
  } catch (e) {
    console.error('yt-music-ai', e && e.message);
  }

    // Nunca Jamendo si pide YouTube / links externos
    if (typeof wantsExternalMusicLinks === 'function' && wantsExternalMusicLinks(n)) {
      /* dejar pasar a IA */
    } else if (typeof isJamendoQuery === 'function' && isJamendoQuery(n)) {
      const jam = await tryJamendo(q);
      if (jam && jam.reply) {
        return respuesta(jam.reply, jam.links || [], jam.options || ['ayuda'], {
          tracks: jam.tracks || [],
        });
      }
    } else if (
      /\b(escuchar|quiero escuchar|ponme|reproduce|reproducir|oir|oír|play)\b/.test(n) &&
      /\b(musica|música|piano|instrumental|ambient|jazz|new age|nueva era|newage|relaj|meditacion|meditación|guitar|flute|jamendo)\b/.test(
        n
      ) &&
      !(typeof wantsExternalMusicLinks === 'function' && wantsExternalMusicLinks(n))
    ) {
      const jam = await tryJamendo(q);
      if (jam && jam.reply) {
        return respuesta(jam.reply, jam.links || [], jam.options || ['ayuda'], {
          tracks: jam.tracks || [],
        });
      }
    }
  } catch (e) {
    console.error('jamendo force', e && e.message);
  }

  // Ampliar tema en plática (“háblame más…”) → IA (no música)
  try {
    const expand =
      /\b(hablame mas|háblame más|hablame más|cuentame mas|cuéntame más|mas sobre el tema|más sobre el tema|profundiza|amplia el tema|amplía el tema|quiero saber mas sobre|quiero saber más sobre)\b/.test(
        n
      ) &&
      !/\b(piano|instrumental|jamendo|escuchar musica|escuchar música)\b/.test(n);
    if (expand && hasOpenRouter()) {
      const ai = await generateApsaraReply({
        history: chatHistory,
        pregunta: q,
        localContext:
          'El usuario quiere que amplíes el tema. Profundiza sin repetir lo mismo de antes. ' +
          'Si el pedido es vago, aclara con 2–3 opciones concretas (A/B/C) para que elija. ' +
          'Tono cálido e interactivo (2–6 párrafos). No digas que buscas en internet.',
        webSnippets: '',
      });
      if (ai && String(ai).trim().length > 60) {
        const body = cleanAiText(ai);
        return aiRespuesta(body, ['ayuda', 'limpiar']);
      }
    }
  } catch (_) {}

  // Comando explícito: solo SearXNG / web (sin IA)
  const forceSearx = wantsWebSearch(q);
  const preferAi = wantsAiExplain(q) || wantsAiExplain(n);
  const searxQuery = forceSearx
    ? q
        .replace(/^buscar en searxng\s*/i, '')
        .replace(/^busca en searxng\s*/i, '')
        .replace(/^buscar en internet\s*/i, '')
        .replace(/^busca en la web\s*/i, '')
        .trim() || q
    : query;

  // IA primero (explicaciones, beneficios, plantas, etc.). Buscador solo si se pide o la IA falla en temas no-explicativos.
  if (
    !forceSearx &&
    hasOpenRouter() &&
    !(typeof isJamendoQuery === 'function' && isJamendoQuery(n)) &&
    !(/\b(piano instrumental|escuchar piano|musica instrumental)\b/.test(n))
  ) {
    try {
      const aiCtx = preferAi
        ? 'El usuario pide explicación u orientación (beneficios, propiedades, qué es…). ' +
          'Responde tú con claridad, tono Apsara Vimana, uso educativo. ' +
          'Si es hierba/planta: usos tradicionales, precauciones breves, NO consejo médico. ' +
          'NO digas que buscas en internet. NO devuelvas JSON ni tool calls. ' +
          'Al final ofrece 2–3 caminos (A/B/C) o una pregunta breve.'
        : '';
      const ai = await generateApsaraReply({
        history: chatHistory,
        pregunta: q,
        localContext: aiCtx,
        webSnippets: undefined,
        timeoutMs: preferAi ? 40000 : 28000,
        maxTokens: preferAi ? 2000 : 1800,
      });
      if (ai) {
        const toolQ = extractToolSearchQuery(ai);
        // En modo explicación: IGNORAR tool-JSON y no volcar buscador
        if ((toolQ || looksLikeToolJson(ai)) && !preferAi) {
          const sq = toolQ || stripWebSearchPrefix(q) || q;
          try {
            const sx = (await searchSearx(sq, opts)) || { results: [] };
            const top = (sx.results || []).filter((r) => !isSpamResult(r)).slice(0, 6);
            if (top.length) {
              const lines = top.map((r, i) => {
                let s = `${i + 1}. **${r.t}**`;
                const sn = (r.snippet || '').trim();
                if (sn) {
                  const max = 280;
                  s += '\n   ' + (sn.length > max ? sn.slice(0, max).replace(/\s+\S*$/, '') + '…' : sn);
                }
                return s;
              });
              return respuesta(
                `🔍 **VIMANA (Búsqueda:)** ${sq}\n\n${lines.join('\n\n')}`,
                top.map((r) => ({ t: r.t, u: r.u })),
                ['ayuda', 'limpiar']
              );
            }
          } catch (_) {}
        } else {
          const body = cleanAiText(ai);
          if (body && body.length > 15) {
            return aiRespuesta(body, preferAi ? ['ayuda', 'Plantas Ayurveda', 'limpiar'] : ['ayuda', 'limpiar']);
          }
        }
      }
    } catch (e) {
      console.error('ai-first', e && e.message);
    }
    // Explicación sin IA usable → mensaje guiado, NO lista de buscador
    if (preferAi) {
      return respuesta(
        'Namaste. 🙏 La orientación se demoró un momento.\n\n' +
          'Prueba **reintentar** o reformula en una frase corta, por ejemplo:\n' +
          '• *beneficios del orégano (educativo)*\n' +
          '• *qué es el Ayurveda*\n\n' +
          'Si quieres enlaces de internet, escribe: *buscar por internet …*',
        [],
        ['reintentar', 'ayuda', 'limpiar']
      );
    }
  }

  // SearXNG: solo pedido explícito de web, o temas que no son explicación
  let searx = { results: null, tried: [] };
  try {
    searx = (await searchSearx(searxQuery, opts)) || searx;
  } catch (e) {
    searx = { results: null, tried: [{ base: 'searx', error: 'fallo temporal' }] };
  }
  if (searx && searx.results && searx.results.length) {
    const top = searx.results.filter((r) => !isSpamResult(r)).slice(0, 5);
    if (top.length) {
      const lines = top.map((r, i) => {
        let s = `${i + 1}. **${r.t}**`;
        const sn = (r.snippet || '').trim();
        if (sn) {
          const max = 320;
          const body =
            sn.length > max ? sn.slice(0, max).replace(/\s+\S*$/, '') + '…' : sn;
          s += `\n   ${body}`;
        }
        return s;
      });
      return respuesta(
        `🔍 **VIMANA (Búsqueda:)** ${searxQuery}\n\n${lines.join('\n\n')}`,
        top.map((r) => ({ t: r.t, u: r.u })),
        ['ayuda', 'limpiar']
      );
    }
  }

  // detalle del fallo
  const failHint = (searx.tried || [])
    .map((t) => `• ${t.base}: ${t.error || t.status}`)
    .join('\n');

  // 2) Wikipedia
  const wiki = await searchWiki(query);
  if (wiki) {
    return respuesta(
      `🔍 **VIMANA (Búsqueda:)** Wikipedia — ${wiki.title}\n\n${wiki.extract}\n\n` +
        `_Si necesitas más detalle, prueba de nuevo en un momento._`,
      [
        { t: 'Leer artículo completo', u: wiki.url },
        { t: 'Buscar en Yahoo', u: yahooUrl(query) },
        ...(own ? [{ t: 'Sitio Vimana', u: 'https://vimana.rf.gd/' }] : [])],
      ['ayuda', 'limpiar']
    );
  }

  // 3) Yahoo
  return respuesta(
    `🔍 **VIMANA (Búsqueda:)**\n\nNo hubo resultados automáticos para «${q}».\n\n${failHint}\n\nPuedes continuar en Yahoo:`,
    [{ t: 'Buscar en Yahoo', u: yahooUrl(query) }],
    ['ayuda', 'limpiar']
  );
}

async function procesarSafe(pregunta, opts) {
  try {
    return await procesar(pregunta, opts || {});
  } catch (e) {
    console.error('procesar', e);
    return {
      reply: 'Namaste. 🙏 Hubo un momento de silencio. Inténtalo de nuevo en un instante.',
      links: [],
      options: ['ayuda', 'limpiar'],
    };
  }
}

module.exports = { procesar: procesarSafe, procesarRaw: procesar, getSearxInstances, getOwnSearx };

