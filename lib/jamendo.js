/**
 * Jamendo API — pistas instrumentales con audio en el chat
 * Render (cada servicio): JAMENDO_CLIENT_ID=...
 *
 * order válidos: popularity_total|week|month, downloads_*, listencount_*, buzzrate
 * (NO usar order=random — la API lo ignora o falla)
 */
const DEFAULT_LIMIT = 6;
const BLOCK_NAME = /music soothe|stimibeats/i;
const BLOCK_ARTIST = /stimibeats/i;

/** Último género pedido (para "más música") */
let lastGenreTag = 'piano';
let lastOffset = 0;

function hasJamendo() {
  return !!(process.env.JAMENDO_CLIENT_ID || '').trim();
}
function clientId() {
  return (process.env.JAMENDO_CLIENT_ID || '').trim();
}

function filterTracks(results) {
  const seen = new Set();
  const out = [];
  for (const t of results || []) {
    const name = String(t.name || '');
    const artist = String(t.artist_name || t.artist || '');
    const key = (name + '|' + artist).toLowerCase();
    if (BLOCK_NAME.test(name) || BLOCK_ARTIST.test(artist)) continue;
    // Jamendo v3: "audio" es stream; a veces solo audiodownload
    let audio = t.audio || t.audiodownload || '';
    if (!audio && t.id) {
      // construcción de stream mp3 (documentado por comunidad Jamendo)
      audio = 'https://mp3l.jamendo.com/?trackid=' + t.id + '&format=mp32';
    }
    if (!audio) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name: t.name || 'Pista',
      artist: artist || 'Artista',
      audio: String(audio),
      image: t.image || t.album_image || '',
      duration: t.duration || 0,
      id: t.id,
    });
  }
  return out;
}

/**
 * Una petición a /tracks/
 * @returns {{ results: array, error: string|null }}
 */
async function callJamendo(params) {
  const id = clientId();
  if (!id) return { results: [], error: 'no_client_id' };

  const url = new URL('https://api.jamendo.com/v3.0/tracks/');
  url.searchParams.set('client_id', id);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', String(params.limit || 12));
  url.searchParams.set('offset', String(params.offset || 0));
  // audioformat ayuda a que venga el campo audio
  url.searchParams.set('audioformat', 'mp32');
  url.searchParams.set('include', 'musicinfo');
  // órdenes que SÍ acepta la API
  url.searchParams.set('order', params.order || 'popularity_week');
  if (params.vocal !== false) {
    url.searchParams.set('vocalinstrumental', 'instrumental');
  }
  if (params.search) url.searchParams.set('search', params.search);
  if (params.fuzzytags) url.searchParams.set('fuzzytags', params.fuzzytags);
  if (params.tags) url.searchParams.set('tags', params.tags);

  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 18000);
  try {
    const res = await fetch(url.toString(), {
      signal: ctrl.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'ApsaraVimana/9.1 (Render; music chat)',
      },
    });
    clearTimeout(to);
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = (data && data.headers && data.headers.error_message) || ('http ' + res.status);
      return { results: [], error: msg };
    }
    if (data && data.headers && data.headers.status === 'failed') {
      return {
        results: [],
        error: data.headers.error_message || 'Jamendo API failed',
      };
    }
    const results = Array.isArray(data && data.results) ? data.results : [];
    return { results, error: null };
  } catch (e) {
    clearTimeout(to);
    return { results: [], error: e.message || 'timeout' };
  }
}

async function searchInstrumental(tags, opts = {}) {
  if (!clientId()) {
    return { ok: false, error: 'no_client_id', results: [] };
  }

  const want = Math.min(opts.limit || DEFAULT_LIMIT, 8);
  let q = String(tags || 'piano').replace(/\s+/g, ' ').trim() || 'piano';
  // map tags → mejores búsquedas Jamendo
  const searchMap = {
    classical: 'classical piano',
    newage: 'new age ambient',
    meditation: 'meditation ambient',
    chillout: 'chillout lounge',
    lofi: 'lofi hip hop instrumental',
    love: 'romantic piano',
    cinematic: 'cinematic soundtrack',
    instrumental: 'instrumental',
  };
  const searchQ = searchMap[q] || q;
  const tagQ = q === 'classical' ? 'classical' : q === 'newage' ? 'newage' : q;

  lastOffset = (lastOffset + want + 3) % 60;
  const offset = typeof opts.offset === 'number' ? opts.offset : lastOffset;

  const attempts = [
    { fuzzytags: tagQ, order: 'popularity_week', offset: 0, limit: 15 },
    { search: searchQ, order: 'popularity_month', offset: 0, limit: 15 },
    { tags: tagQ, order: 'popularity_total', offset: offset, limit: 15 },
    { search: searchQ, order: 'downloads_week', offset: offset, limit: 15 },
    { fuzzytags: 'piano', order: 'popularity_week', offset: 0, limit: 15 },
    { search: 'instrumental', order: 'popularity_week', offset: offset, limit: 15, vocal: false },
  ];

  let raw = [];
  let lastErr = null;
  for (const p of attempts) {
    const { results, error } = await callJamendo(p);
    if (error) lastErr = error;
    if (results.length) raw = raw.concat(results);
    if (filterTracks(raw).length >= want) break;
  }

  let results = filterTracks(raw);
  // barajar un poco
  for (let i = results.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [results[i], results[j]] = [results[j], results[i]];
  }
  results = results.slice(0, want);

  if (!results.length) {
    return {
      ok: false,
      error: lastErr || 'empty',
      results: [],
      query: q,
    };
  }

  lastGenreTag = q;
  return { ok: true, results, query: q, offset };
}

function formatTracksReply(tag, results) {
  let reply =
    '🎵 **Música instrumental** · _' + tag + '_\n\n' +
    'Reproductores arriba. Toca ▶ en cada pista.\n\n';
  results.forEach((t, i) => {
    reply +=
      i + 1 + '. **' + t.name + '** — ' + t.artist +
      (t.duration ? ' · ' + Math.round(Number(t.duration) / 60) + ' min' : '') +
      '\n';
  });
  reply +=
    '\nEscribe **más música** para otras pistas de este estilo, o pide otro género (*piano*, *ambient*, *jazz*…).';
  return {
    reply,
    links: [],
    options: ['más música', 'piano instrumental', 'ambient', 'jazz instrumental', 'ayuda'],
    tracks: results,
  };
}

function isListenIntent(x) {
  return /\b(escuchar|quiero escuchar|ponme|reproduce|reproducir|play|oir|oír|suena|dale play|mas musica|más música|mas de|más de)\b/.test(
    x
  );
}

function isNonListenMusicTalk(x) {
  return (
    /\b(tengo un|tengo una|mi piano|mi guitarra)\b/.test(x) ||
    /\b(arruinado|roto|reparar|como lo reparo)\b/.test(x) ||
    /\b(que es un|qué es un|historia del)\b/.test(x)
  );
}

function isMasMusica(n) {
  const x = String(n || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return (
    /^(mas musica|más música|mas|más|otra|otras|siguientes|mas pistas|más pistas)$/.test(x.trim()) ||
    /\b(mas musica|más música|mas del mismo|más del mismo|otras pistas|mas pistas|más pistas)\b/.test(x)
  );
}

function isJamendoQuery(n) {
  const x = String(n || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (/vimana music|album ananda|divinaversum|radio online|radio sai|podcast vimana|musica vimana|música vimana/.test(x))
    return false;
  if (isNonListenMusicTalk(x)) return false;
  if (/\b(youtube|spotify)\b/.test(x) && !/\bjamendo\b/.test(x)) return false;
  if (isMasMusica(x)) return true;
  if (/\b(new\s*age|nueva\s*era|newage)\b/.test(x)) return true;
  if (/\bjamendo\b/.test(x)) return true;
  if (/\b(musica clasica|música clásica|musica clásica|classical)\b/.test(x)) return true;
  if (
    /\b(quiero musica|quiero música|pon musica|pon música|escuchar musica|escuchar música|musica de|música de)\b/.test(
      x
    )
  )
    return true;
  const genres =
    /\b(piano|instrumental|ambient|jazz|chill|lofi|lo-fi|guitar|guitarra|flute|flauta|violin|cinematic|electronic|meditation|meditacion|meditación|relax|relaj|sitar|bansuri|harp|new age|clasica|clásica|classical|yoga music|cuencos)\b/;
  if (isListenIntent(x) && (genres.test(x) || /\b(musica|música|cancion|pista)\b/.test(x))) return true;
  if (/^(piano instrumental|musica instrumental|música instrumental|ambient|jazz instrumental|new age|nueva era|musica clasica|música clásica)$/.test(x.trim()))
    return true;
  if (/\b(musica instrumental|música instrumental|musica relajante|música relajante)\b/.test(x)) return true;
  return false;
}

function extractTags(n) {
  const x = String(n || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (isMasMusica(x)) return lastGenreTag || 'piano';
  const map = [
    [/piano/, 'piano'],
    [/sitar/, 'sitar'],
    [/bansuri|flute|flauta/, 'flute'],
    [/guitar|guitarra/, 'guitar'],
    [/violin|violín/, 'violin'],
    [/harp|arpa/, 'harp'],
    [/romant|románt|love|bolero/, 'love'],
    [/new\s*age|nueva\s*era|newage|reiki/, 'newage'],
    [/ambient|ambiental/, 'ambient'],
    [/chill|chillout/, 'chillout'],
    [/lofi|lo-fi/, 'lofi'],
    [/jazz/, 'jazz'],
    [/cinematic|epic|orquest/, 'cinematic'],
    [/electronic|electronica/, 'electronic'],
    [/clasica|clásica|classical|clasico|clásico/, 'classical'],
    [/meditat|relaj|relax|yoga/, 'meditation'],
    [/strings|cuerdas|cuencos/, 'strings'],
  ];
  for (const [re, tag] of map) {
    if (re.test(x)) return tag;
  }
  if (/\binstrumental\b/.test(x)) return 'instrumental';
  return lastGenreTag || 'piano';
}

async function tryJamendo(pregunta) {
  if (!isJamendoQuery(pregunta)) return null;

  if (!hasJamendo()) {
    return {
      reply:
        '🎵 En este servidor falta la variable **JAMENDO_CLIENT_ID** (Render → Environment).\n\n' +
        'Sin ella no se pueden cargar reproductores. Pide al admin que la configure (mismo client_id del portal Jamendo en los 3 chats).',
      links: [],
      options: ['vimana music', 'radio online', 'ayuda'],
      tracks: [],
    };
  }

  const tags = extractTags(pregunta);
  const data = await searchInstrumental(tags, { limit: 6 });

  if (data.ok && data.results.length) {
    lastGenreTag = tags;
    return formatTracksReply(tags, data.results);
  }

  // Error explícito (clave inválida vs vacío)
  const err = data.error || '';
  if (/invalid client|not authorized|credential/i.test(err)) {
    return {
      reply:
        '🎵 Jamendo rechazó la clave (**client_id** inválido o no autorizado).\n\n' +
        'En Render → Environment revisa `JAMENDO_CLIENT_ID` (solo el Client ID del portal, no el secret).',
      links: [],
      options: ['ayuda'],
      tracks: [],
    };
  }

  return {
    reply:
      '🎵 No llegaron pistas de **' +
      tags +
      '** en este momento' +
      (err && err !== 'empty' ? ' _(' + String(err).slice(0, 80) + ')_' : '') +
      '.\n\nPrueba **más música** o otro género: *piano instrumental*, *ambient*, *jazz*.',
    links: [],
    options: ['más música', 'piano instrumental', 'ambient', 'jazz instrumental', 'ayuda'],
    tracks: [],
  };
}

module.exports = {
  hasJamendo,
  searchInstrumental,
  tryJamendo,
  isJamendoQuery,
  isListenIntent,
  isNonListenMusicTalk,
  isMasMusica,
  extractTags,
  wantsExternalMusicLinks: function (n) {
    const x = String(n || '').toLowerCase();
    return /\b(youtube|spotify|lista de youtube|videos? musicales?)\b/.test(x);
  },
};
