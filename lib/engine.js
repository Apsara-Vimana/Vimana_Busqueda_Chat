/**
 * Apsara Vimana engine v9
 * Orden: 1) Datos locales  2) IA (OpenRouter)  3) SearXNG  4) Wikipedia  5) Yahoo
 * La IA no llama herramientas ni web; responde como agente espiritual.
 */
const { tryTools } = require('./tools');
const { tryAromaterapia } = require('./aromaterapia');
const { tryFengShui } = require('./fengshui');
const { tryMusic } = require('./music');
const { tryMaps } = require('./maps');
const { tryPanchanga } = require('./panchanga');
const { tryJamendo, isJamendoQuery, isNonListenMusicTalk, wantsExternalMusicLinks } = require('./jamendo');
const { tryAyurveda } = require('./ayurveda');
const { tryDharmic, isOtherSacredBook } = require('./dharmic');
const { tryMaestros, masterAiContext } = require('./maestros');
const { procesarBiblioteca } = require('./biblioteca');
const { tryRecipes } = require('./recipes');
const { tryLocalKnowledge } = require('./glosario');
const { pickImage } = require('./images');
const { expandLetterChoice } = require('./continuity');
const { hasOpenRouter, generateApsaraReply, generateMasterReply, getModel, splitForBubbles} = require('./llm');

const SEARX_FALLBACK = [
  'https://apsara-searxng.onrender.com',
];

const TIMEOUT_OWN_MS = 9000;  // propio SearXNG (no bloquear el chat)
const TIMEOUT_FAST_MS = 4500;  // DDG / wiki

/** Usuario exige búsqueda web / vínculos reales (no solo IA) */
function wantsWebSearch(raw) {
  const q = String(raw || '');
  const n = q
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return (
    /\b(busca por internet|buscar por internet|busca en internet|buscar en internet|busca en la web|buscar en la web|busca en google|buscar en google)\b/.test(n) ||
    /\b(buscar en searxng|busca en searxng|desde searxng|con searxng|vinculos desde searxng|vínculos desde searxng)\b/.test(n) ||
    /\b(dame los vinculos|dame los vínculos|quiero los vinculos|quiero los vínculos|enlaces de internet|links de internet|resultados de busqueda|resultados de búsqueda)\b/.test(n) ||
    /\b(enlaces a sitios|sitios web de|paginas web de|páginas web de|links a sitios)\b/.test(n) ||
    /\b(busqueda web|búsqueda web|busca online|buscar online)\b/.test(n) ||
    /^busca\b/.test(n) && /\b(internet|web|online|searx|enlaces|sitios)\b/.test(n)
  );
}

function stripWebSearchPrefix(raw) {
  let s = String(raw || '')
    .replace(/^\s*(por favor[,:]?\s*)?/i, '')
    .replace(/\b(busca|buscar)\s+(por|en)\s+(internet|la web|google|searxng)\s*/gi, '')
    .replace(/\b(busca|buscar)\s+por\s+internet\s*/gi, '')
    .replace(/\b(dame|quiero)\s+(los\s+)?(vinculos|vínculos|enlaces|links)\s+(desde\s+searxng|de\s+internet|web)?\s*/gi, '')
    .replace(/\b(vinculos|vínculos|enlaces)\s+(a\s+)?(sitios\s+web\s+de\s+|paginas\s+web\s+de\s+|páginas\s+web\s+de\s+)?/gi, '')
    .replace(/\b(vinculos|vínculos)\s+desde\s+searxng\s*/gi, '')
    .replace(/\b(resultados de (la )?búsqueda|resultados de busqueda)\s*/gi, '')
    .replace(/^\s*sobre\s+/i, '')
    .replace(/^\s*acerca\s+de\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return s || String(raw || '').trim();
}

/** Consulta más natural para metabuscadores (español) */
function refineWebQuery(q) {
  let s = String(q || '').trim();
  const n = s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // frutas → beneficios nutrición tipos (más preciso que "sobre frutas")
  if (/^frutas?$/.test(n) || n === 'fruta') {
    return 'frutas beneficios nutrición tipos propiedades';
  }
  if (/feng\s*shui/.test(n) && n.length < 40) {
    return s + ' principios bagua guía';
  }
  return s;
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
  if (/domino.?s|pizza|promo|cupon|cupón|casino|viagra|onlyfans|betting|apuestas/.test(n)) return true;
  // foros de juegos / nodebb / ahorcado / racing irrelevante
  if (/nodebb|el ahorcado|\[juego\]|juegos-de-fútbol|juegos de futbol|prema racing|racing team|foro\.|phpbb|vbulletin/.test(n)) return true;
  if (/\/topic\/\d+|\/thread\/\d+/.test(n) && /juego|game|letra r\b/.test(n)) return true;
  return false;
}

function cleanAiText(text) {
  let t = String(text || '').trim();
  // Quitar encabezados duplicados del modelo
  t = t.replace(/^(✨\s*)?\*?\*?Urvashi Apsara Vimana\*?\*?\s*/i, '');
  t = t.replace(/^(✨\s*)?\*?\*?Urvashi Apsara Vimana\*?\*?\s*/i, '');
  t = t.replace(/\n{3,}/g, '\n\n');
  return t.trim();
}


/** Respuesta IA: si es muy larga, segunda burbuja (secondary_reply). */
function aiRespuesta(body, options, extra, links) {
  const raw = cleanAiText(String(body || '').replace(/^\*\*Urvashi Apsara Vimana\*\*\s*/i, ''));
  const header = '✨ Urvashi Apsara Vimana\n\n';
  let split = { reply: raw, secondary: null };
  try {
    // Listas numeradas con muchas URLs: no partir (evita chips a mitad de lista)
    const isUrlList = (raw.match(/https?:\/\//g) || []).length >= 8;
    if (typeof splitForBubbles === 'function') split = splitForBubbles(raw, isUrlList ? 20000 : 2400);
  } catch (_) {}
  const reply = header + (split.reply || raw);
  const ex = { ...(extra || {}) };
  if (split.secondary) {
    ex.secondary_reply = split.secondary;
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
    const results = data.results
      .filter((r) => r && r.url && (r.title || r.content))
      .slice(0, 8)
      .map((r) => ({
        t: String(r.title || r.url).slice(0, 140),
        u: r.url,
        snippet: String(r.content || r.pretty_url || '')
          .replace(/\s+/g, ' ')
          .slice(0, 200),
      }));
    return results.length ? results : null;
  } catch {
    return null;
  }
}

/**
 * Busca en una instancia. own=true → más tiempo de espera.
 */
async function searchOneSearx(base, query, own) {
  const q = encodeURIComponent(query);
  const url = `${base}/search?q=${q}&format=json&language=es-ES`;
  const timeout = own ? TIMEOUT_OWN_MS : TIMEOUT_FAST_MS;
  const res = await fetchText(url, timeout);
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

async function searchSearx(query, opts) {
  const own = getOwnSearx(opts);
  const tried = [];
  const bases = [];
  if (own) bases.push(own);
  for (const b of SEARX_FALLBACK) {
    if (b && bases.indexOf(b) < 0) bases.push(b);
  }

  for (let i = 0; i < bases.length; i++) {
    const base = bases[i];
    const r = await searchOneSearx(base, query, i === 0);
    tried.push({ base: base, status: r.status, error: r.error });
    if (r.results && r.results.length) {
      return { results: r.results, engine: base, tried: tried };
    }
  }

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
  let q = String(pregunta || '').trim();
  if (!q) return respuesta('Escribe un mensaje o una búsqueda.');
  // Continuidad A/B/C/D: no saltar de Feng Shui a Ayurveda ni entre temas
  try {
    const exp = expandLetterChoice(q, chatHistory);
    if (exp && exp.q) {
      q = exp.q;
    }
  } catch (_) {}
  respuesta._lastQ = q;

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
    return respuesta(
      `**Estado del motor**\n\n` +
        `• SEARXNG_URL: ${own || '⚠️ NO DEFINIDA en el servicio del chat'}\n` +
        `• DATABASE_URL (Neon): ${process.env.DATABASE_URL ? 'conectada' : 'no definida'}\n` +
        `• OpenRouter (Nemotron): ${hasOpenRouter() ? 'clave presente · ' + getModel() : 'sin clave'}\n` +
        `• Prueba a tu SearXNG: ${probeMsg}\n\n` +
        (own
          ? `Si la URL está bien pero falla, el free tier puede estar dormido: espera 1 min y reintenta.`
          : `Pon en Render (servicio del CHAT) la variable:\nSEARXNG_URL=https://apsara-searxng.onrender.com`),
      own ? [{ t: 'Abrir tu SearXNG', u: own }] : [],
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

  // Social / identidad LOCAL primero (gracias, saludo) — sin IA ni red
  try {
    const locEarly = tryLocalKnowledge(q);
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

  if (['ayuda', 'comandos', 'menu'].some((k) => n === k || n.startsWith(k))) {
    const helpTxt =
      'Ayuda — Apsara Vimana\n\n' +
      '• Escribe un tema y te respondemos con lo que haya disponible\n' +
      '• vimana music / radio online — música del proyecto\n' +
      '• Música instrumental: piano instrumental, ambient, new age, jazz instrumental, quiero escuchar música instrumental\n' +
      '• clima en … — tiempo actual\n' +
      '• pañcāṅga hoy / tithi / nakshatra — calendario lunar (VIMANA)\n' +
      '• mapa de … / waze — mapa OpenStreetMap + enlace Waze\n' +
      '• libros de sai baba / biblioteca — PDFs y lecturas\n' +
      '• receta vegetariana — productos/recetas\n' +
      '• descargar word | txt | excel | powerpoint — exportar último mensaje\n' +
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
    /\b(meditaci[oó]n|meditar|meditacion)\b/.test(n) ||
    (/\b(guiada|apertura del coraz[oó]n|apertura de coraz[oó]n)\b/.test(n) &&
      /\b(minuto|tiempo|guiada|coraz|medit)\b/.test(n))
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


  // Búsqueda web explícita — SearXNG (despierta en 1ª vez) + enlaces reales
  if (wantsWebSearch(q)) {
    const webQ = refineWebQuery(stripWebSearchPrefix(q) || q);
    const ownWake = getOwnSearx(opts);
    // 1ª petición: ping en background para despertar (no bloquea)
    if (ownWake) {
      fetchText(ownWake + '/', 4000).catch(() => null);
      fetchText(ownWake + '/search?q=ping&format=json', 5000).catch(() => null);
    }

    let searx = { results: [], tried: [] };
    try {
      searx = (await searchSearx(webQ, opts)) || searx;
    } catch (_) {}

    const safeLinks = (list) =>
      (list || [])
        .filter((r) => r && r.u && /^https?:\/\//i.test(String(r.u)))
        .map((r) => ({ t: String(r.t || r.u).slice(0, 120), u: String(r.u) }));

    if (searx.results && searx.results.length) {
      const ranked = searx.results.filter((r) => !isSpamResult(r)).sort((a, b) => {
        const score = (r) => {
          const u = String((r && r.u) || '').toLowerCase();
          const t = String((r && r.t) || '').toLowerCase();
          let s = 0;
          if (/wikipedia\.org/.test(u)) s += 5;
          if (/\/wiki\//.test(u)) s += 3;
          if (/\.edu|\.gob\.|\.gov|who\.int|medlineplus|mayoclinic|nih\.gov/.test(u)) s += 4;
          if (/faostat|gringlobal|npgs\.ars/.test(u)) s -= 2; // muy técnico para consultas simples
          if (/curso|masterclass|comprar|casino/.test(t + u)) s -= 4;
          return s;
        };
        return score(b) - score(a);
      });
      const top = ranked.slice(0, 8);
      const links = safeLinks(top);
      if (links.length) {
        const lines = top.map((r, i) => {
          let s = `${i + 1}. **${r.t}**`;
          const sn = (r.snippet || '').trim();
          if (sn) {
            const max = 220;
            const body = sn.length > max ? sn.slice(0, max).replace(/\s+\S*$/, '') + '…' : sn;
            s += `\n   ${body}`;
          }
          if (r.u) s += `\n   ${r.u}`;
          return s;
        });
        return respuesta(
          `🔍 **VIMANA (Búsqueda:)** ${webQ}\n\n${lines.join('\n\n')}\n\n_Toca los enlaces de abajo para abrir cada sitio._`,
          links,
          ['ayuda', 'limpiar']
        );
      }
    }

    // Sin SearXNG aún (suele ser cold start): enlaces de buscadores que SÍ abren + wiki
    const qEnc = encodeURIComponent(webQ);
    const fallbackLinks = [
      { t: 'DuckDuckGo — resultados', u: `https://duckduckgo.com/?q=${qEnc}` },
      { t: 'Bing — resultados', u: `https://www.bing.com/search?q=${qEnc}` },
      { t: 'DuckDuckGo Imágenes', u: `https://duckduckgo.com/?q=${qEnc}&iax=images&ia=images` },
      { t: 'Bing Imágenes', u: `https://www.bing.com/images/search?q=${qEnc}` },
    ];
    // Nunca Google

    let wikiBit = '';
    let wikiLink = null;
    try {
      const wiki = await searchWiki(webQ);
      if (wiki && wikiRelevant(webQ, wiki)) {
        wikiBit = `\n\n**${wiki.title}**\n${wiki.extract}\n${wiki.url}`;
        wikiLink = { t: wiki.title, u: wiki.url };
      }
    } catch (_) {}

    let aiBit = '';
    if (hasOpenRouter()) {
      try {
        const ai = await generateApsaraReply({
          history: chatHistory,
          pregunta: webQ,
          localContext:
            'Tema de búsqueda del usuario (responde de forma práctica y cercana). ' +
            'Si pregunta por frutas: tipos comunes, beneficios, ejemplos (manzana, mango, cítricos…), no listes solo bases FAO/USDA. ' +
            'Máximo 5 enlaces https reales y útiles para el público general (Wikipedia, guías de salud reconocidas). ' +
            'PROHIBIDO: cursos, academias, fengshui.ai, software de pago, Google, menús A/B/C. ' +
            'Cada enlace en su propia línea con https:// completo.',
        });
        if (ai && String(ai).trim().length > 40) {
          aiBit = '\n\n' + cleanAiText(ai);
          // quitar menciones basura
          aiBit = aiBit
            .replace(/fengshui\.ai/gi, '')
            .replace(/mini-curso[^\n]*/gi, '')
            .replace(/curso completo[^\n]*/gi, '')
            .replace(/Flying Stars 202[0-9][^\n]*/gi, '');
        }
      } catch (_) {}
    }

    const linksOut = wikiLink ? [wikiLink, ...fallbackLinks] : fallbackLinks;
    // Sin mensaje técnico de "despertar": el chat se ve como búsqueda Vimana normal
    const body =
      (aiBit && aiBit.trim()
        ? aiBit.trim()
        : wikiBit
          ? wikiBit.trim()
          : 'Resultados de referencia. Abre los enlaces de abajo para ver páginas actualizadas.') +
      (wikiBit && aiBit ? wikiBit : '');
    return respuesta(
      `🔍 **VIMANA (Búsqueda:)** ${webQ}\n\n${body}`,
      linksOut,
      ['ayuda', 'limpiar']
    );
  }

  const math = tryMath(q);
  if (math != null) return respuesta(`🔢 Resultado: **${math}**`, [], ['ayuda']);

  // Mapas Leaflet/OSM + Waze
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

  // 2) Ayurveda / plantas — solo si la consulta es claramente de hierbas
  try {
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
      // Definición o “más sobre Ayurveda”: priorizar IA, no SearXNG
      if ((ay._aiEnrich || ay._forceAi) && hasOpenRouter()) {
        try {
          const ai = await generateApsaraReply({
            history: chatHistory,
            pregunta: q,
            localContext:
              (ay._forceAi
                ? 'PROFUNDIZAR en Ayurveda. REGLA: no repitas la definición básica (“ciencia de la vida” / intro de 5000 años) si el usuario ya la vio. ' +
                  'Avanza en un ángulo nuevo: doshas, dinacharya, alimentación, hierbas o equilibrio. ' +
                  'Sé interactiva: al final ofrece 2–3 caminos posibles (A/B/C). NO digas que buscas en internet.\n\n'
                : '') +
              (ay._deepTopic ? 'Ángulo sugerido: ' + ay._deepTopic + '\n\n' : '') +
              (ay.reply || ''),
            webSnippets: '',
          });
          if (ai && String(ai).trim().length > 60) {
            const body = String(ai).replace(/^\*\*Urvashi Apsara Vimana\*\*\s*/i, '').trim();
            return aiRespuesta(body, ay.options || ['Plantas Ayurveda', 'tulsi', 'ayuda'], {
              image: ay.image, imageSize: ay.imageSize, imageAlt: ay.imageAlt
            }, ay.links || []);
          }
        } catch (_) {}
      }
      // Fallback local (definición) — nunca volcado de búsqueda para este tema
      return respuesta(ay.reply, ay.links || [], ay.options || ['ayuda'], {
        image: ay.image,
        imageSize: ay.imageSize,
        imageAlt: ay.imageAlt,
      });
    }
  } catch (e) { /* seguir */ }




  // Feng Shui (local corto / imágenes web sin Google / IA para profundizar)
  try {
    const fsui = tryFengShui(q);
    if (fsui && fsui.reply) {
      return respuesta(fsui.reply, fsui.links || [], fsui.options || ['ayuda'], {
        image: fsui.image,
        imageSize: fsui.imageSize || 'hero',
        imageAlt: fsui.imageAlt || 'Feng Shui',
      });
    }
    if (fsui && fsui.deferAi && hasOpenRouter()) {
      const ai = await generateApsaraReply({
        history: chatHistory,
        pregunta: q,
        localContext:
          (fsui.localContext || '') +
          '\n\nTema: Feng Shui. Amplía con claridad (origen, qi, yin-yang, bagua, cinco elementos, aplicación práctica). ' +
          'No repitas un resumen de 4 viñetas. No cambies a Ayurveda. No inventes que generas JPG. ' +
          'Si piden más imágenes reales, sugiere DuckDuckGo Imágenes, Bing o Pinterest — NUNCA Google Imágenes.',
      });
      if (ai && String(ai).trim().length > 80) {
        return respuesta(cleanAiText(ai), [], fsui.options || ['imagen bagua', 'bagua', 'ayuda']);
      }
    }
  } catch (e) { /* seguir */ }

  // Aromaterapia + Flores de Bach (local)
  try {
    const ar = tryAromaterapia(q);
    if (ar && ar.reply) {
      return respuesta(ar.reply, ar.links || [], ar.options || ['ayuda']);
    }
  } catch (e) { /* seguir */ }

  // Herramientas exactas (clima, divisa, país) — antes de la web
  try {
    const tool = await tryTools(q);
    if (tool && tool.reply) {
      return respuesta(tool.reply, tool.links || [], ['ayuda', 'limpiar']);
    }
  } catch (e) { /* seguir búsqueda */ }


  // 2b) Escrituras (Gita, Vedas, Ramayana) — antes que plantas
  try {
    const dh = await tryDharmic(q);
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
              'Si piden pocas líneas, sé breve. Si piden principiante, lenguaje muy claro. ' +
              'Al final, 2–3 caminos del mismo tema (método de estudio, karma yoga, cap. 2) sin salir del Gita.\n\n' +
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
  const searxQuery = forceSearx
    ? q
        .replace(/^buscar en searxng\s*/i, '')
        .replace(/^busca en searxng\s*/i, '')
        .replace(/^buscar en internet\s*/i, '')
        .replace(/^busca en la web\s*/i, '')
        .trim() || q
    : query;

  // IA (OpenRouter Nemotron) — no intercepte música instrumental
  if (
    !forceSearx &&
    hasOpenRouter() &&
    !(typeof isJamendoQuery === 'function' && isJamendoQuery(n)) &&
    !(/\b(piano instrumental|escuchar piano|musica instrumental|música instrumental)\b/.test(n))
  ) {
    try {
      const ai = await generateApsaraReply({
            history: chatHistory,
        pregunta: q,
        localContext: '',
        webSnippets: undefined,
      });
      if (ai) {
        const body = String(ai).replace(/^\*\*Urvashi Apsara Vimana\*\*\s*/i, '').trim();
        return aiRespuesta(body, ['ayuda', 'limpiar']);
      }
    } catch (e) {
      /* IA caída → SearXNG */
    }
  }

  // SearXNG visible: si la IA falló, o el usuario pidió "buscar en searxng …"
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

