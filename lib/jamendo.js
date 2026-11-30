/**
 * Jamendo API — música instrumental en el chat (reproductores)
 * Variable Render (OBLIGATORIA en CADA servicio de chat):
 *   JAMENDO_CLIENT_ID=xxxxx
 *
 * Basado en la versión que devolvía pistas + lista; corregido:
 * - audio siempre (stream mp3l si la API no manda el campo)
 * - "más música" recuerda el género
 * - sin order=random inválido
 */
const DEFAULT_LIMIT = 8;
const BLOCK_NAME = /music soothe|meditation music.*stimi|stimibeats/i;
const BLOCK_ARTIST = /stimibeats/i;

let rotation = Math.floor(Math.random() * 40);
let lastGenreTag = 'piano';

function hasJamendo() {
  return !!(process.env.JAMENDO_CLIENT_ID || '').trim();
}

function clientId() {
  return (process.env.JAMENDO_CLIENT_ID || '').trim();
}

function nextOffset() {
  rotation = (rotation + 7 + Math.floor(Math.random() * 5)) % 80;
  return rotation;
}

function trackAudioUrl(t) {
  if (!t) return '';
  if (t.audio && /^https?:\/\//i.test(String(t.audio))) return String(t.audio);
  if (t.audiodownload && /^https?:\/\//i.test(String(t.audiodownload))) return String(t.audiodownload);
  if (t.id) return 'https://mp3l.jamendo.com/?trackid=' + t.id + '&format=mp32';
  return '';
}

function filterTracks(results) {
  const seen = new Set();
  const out = [];
  for (const t of results || []) {
    const name = String(t.name || '');
    const artist = String(t.artist_name || t.artist || '');
    const key = (name + '|' + artist).toLowerCase();
    if (BLOCK_NAME.test(name) || BLOCK_ARTIST.test(artist)) continue;
    const audio = trackAudioUrl(t);
    if (!audio) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name: t.name || 'Pista',
      artist: artist || 'Artista',
      audio: audio,
      image: t.image || t.album_image || '',
      duration: t.duration || 0,
      shareurl: t.shareurl || '',
      id: t.id,
    });
  }
  return out;
}

async function callApi(params) {
  const id = clientId();
  if (!id) return { results: [], error: 'no_client_id' };

  const url = new URL('https://api.jamendo.com/v3.0/tracks/');
  url.searchParams.set('client_id', id);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', String(params.limit || 15));
  url.searchParams.set('offset', String(params.offset || 0));
  url.searchParams.set('include', 'musicinfo+licenses');
  url.searchParams.set('order', params.order || 'popularity_week');
  url.searchParams.set('audioformat', 'mp32');
  if (params.vocal !== false) {
    url.searchParams.set('vocalinstrumental', 'instrumental');
  }
  if (params.search) url.searchParams.set('search', params.search);
  if (params.fuzzytags) url.searchParams.set('fuzzytags', params.fuzzytags);
  if (params.tags) url.searchParams.set('tags', params.tags);

  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 16000);
  try {
    const res = await fetch(url.toString(), {
      signal: ctrl.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'ApsaraVimana/9' },
    });
    clearTimeout(to);
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        results: [],
        error: (data && data.headers && data.headers.error_message) || ('http ' + res.status),
      };
    }
    if (data && data.headers && String(data.headers.status) === 'failed') {
      return {
        results: [],
        error: data.headers.error_message || 'api_failed',
      };
    }
    return {
      results: Array.isArray(data && data.results) ? data.results : [],
      error: null,
    };
  } catch (e) {
    clearTimeout(to);
    return { results: [], error: e.message || 'timeout' };
  }
}

async function searchInstrumental(tags, opts = {}) {
  const id = clientId();
  if (!id) return { ok: false, error: 'no_client_id', results: [] };

  const want = Math.min(opts.limit || DEFAULT_LIMIT, 10);
  const q = String(tags || 'piano').replace(/\s+/g, ' ').trim() || 'piano';
  const offset = typeof opts.offset === 'number' ? opts.offset : nextOffset();
  const fetchLimit = Math.min(want + 10, 20);

  // Búsquedas amigables por género
  const searchAlias = {
    classical: 'classical piano',
    newage: 'new age',
    meditation: 'meditation',
    chillout: 'chillout',
    lofi: 'lofi',
    love: 'romantic piano',
    cinematic: 'cinematic',
    instrumental: 'instrumental',
    piano: 'piano',
    ambient: 'ambient',
    jazz: 'jazz',
  };
  const searchQ = searchAlias[q] || q;

  const tries = [
    { fuzzytags: q, order: 'popularity_week', offset: 0, limit: fetchLimit },
    { search: searchQ, order: 'popularity_week', offset: 0, limit: fetchLimit },
    { tags: q, order: 'popularity_month', offset: offset % 40, limit: fetchLimit },
    { search: searchQ, order: 'downloads_week', offset: offset % 30, limit: fetchLimit },
    { fuzzytags: 'piano', order: 'popularity_week', offset: 0, limit: fetchLimit },
    { search: 'instrumental', order: 'popularity_total', offset: offset % 50, limit: fetchLimit },
  ];

  let raw = [];
  let lastErr = null;
  for (const p of tries) {
    const { results, error } = await callApi(p);
    if (error) lastErr = error;
    if (results && results.length) raw = raw.concat(results);
    if (filterTracks(raw).length >= want) break;
  }

  let results = filterTracks(raw);
  for (let i = results.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [results[i], results[j]] = [results[j], results[i]];
  }
  results = results.slice(0, want);

  if (!results.length) {
    return { ok: false, error: lastErr || 'empty', results: [], query: q };
  }
  lastGenreTag = q;
  return { ok: true, results, query: q, offset };
}

function formatTracksReply(tag, results) {
  if (!results.length) {
    return {
      reply:
        '🎵 No encontré pistas para **' +
        tag +
        '**. Prueba: *piano*, *ambient*, *jazz*, *new age*.',
      links: [],
      options: ['piano instrumental', 'ambient', 'jazz instrumental', 'más música', 'ayuda'],
      tracks: [],
    };
  }
  // Texto DESPUÉS de los reproductores (index pone tracks arriba)
  let reply =
    '🎵 **Música instrumental (vimana búsqueda · Creative Commons)**\n' +
    '_Etiqueta: ' +
    tag +
    '_\n\n';
  results.forEach((t, i) => {
    reply +=
      i +
      1 +
      '. **' +
      t.name +
      '** — ' +
      t.artist +
      (t.duration ? ' · ' + Math.round(Number(t.duration) / 60) + ' min' : '') +
      '\n';
  });
  reply +=
    '\nReproduce con los controles de arriba. Escribe **más música** para otras pistas de este estilo.';
  return {
    reply,
    links: [],
    options: ['más música', 'piano instrumental', 'ambient', 'jazz instrumental', 'ayuda'],
    tracks: results,
  };
}

function isListenIntent(x) {
  return /\b(escuchar|quiero escuchar|ponme|reproduce|reproducir|play|oir|oír|suena|dale play|reproductor|mas musica|más música|mas |más )\b/.test(
    x
  );
}

function isNonListenMusicTalk(x) {
  return (
    /\b(tengo un|tengo una|mi piano|mi guitarra)\b/.test(x) ||
    /\b(arruinado|roto|reparar|como lo reparo|cómo lo reparo)\b/.test(x) ||
    /\b(que es un|qué es un|historia del|como funciona el|cómo funciona el)\b/.test(x)
  );
}

function isMasMusica(x) {
  const n = String(x || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return (
    /^(mas musica|más música|mas|más|otras|otra|siguientes|mas pistas|más pistas)$/.test(n.trim()) ||
    /\b(mas musica|más música|otras pistas|mas pistas|más pistas|mas del mismo|más del mismo)\b/.test(n)
  );
}

function isJamendoQuery(n) {
  const x = String(n || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (
    /vimana music|album ananda|divinaversum|radio online|radio sai|podcast vimana|musica vimana|música vimana/.test(
      x
    )
  ) {
    return false;
  }
  if (isNonListenMusicTalk(x)) return false;
  if (/\b(youtube|spotify)\b/.test(x)) return false;

  if (isMasMusica(x)) return true;

  // "qué música puedo escuchar aquí"
  if (/\b(que musica|qué música|que puedo escuchar|qué puedo escuchar|musica puedo|música puedo)\b/.test(x))
    return true;

  if (/\b(new\s*age|nueva\s*era|newage|new\s*ege)\b/.test(x)) return true;
  if (/\bjamendo\b/.test(x)) return true;
  if (/\bmp3\b/.test(x) && /\b(musica|música|cancion|pista|audio|escuchar)\b/.test(x)) return true;
  if (/\b(reproducir (aqui|aquí)|en (el )?chat|en (tu|esta) pantalla)\b/.test(x)) return true;

  if (
    /\b(quiero musica|quiero música|pon musica|pon música|musica de|música de|escuchar musica|escuchar música)\b/.test(
      x
    )
  ) {
    return true;
  }

  const genres =
    /\b(piano|instrumental|ambient|jazz|chill|lofi|lo-fi|guitar|guitarra|flute|flauta|violin|cinematic|electronic|meditation|meditacion|meditación|relax|relaj|sitar|bansuri|harp|new age|clasica|clásica|classical|yoga music|cuencos)\b/;

  if (isListenIntent(x) && (genres.test(x) || /\b(musica|música|cancion|canción|pista)\b/.test(x))) {
    return true;
  }
  if (
    /^(piano instrumental|musica instrumental|música instrumental|ambient|jazz instrumental|new age|nueva era|musica clasica|música clásica)$/.test(
      x.trim()
    )
  ) {
    return true;
  }
  if (/\b(musica instrumental|música instrumental|musica relajante|música relajante)\b/.test(x)) return true;
  if (/^(quiero escucharla|escucharla|ponla|reproducirla)$/.test(x.trim())) return true;
  if (/\b(mas|más)\s+(piano|ambient|jazz|relax|instrumental|guitar|new age|nueva era|flute|meditation)\b/.test(x))
    return true;
  return false;
}

function extractTags(n) {
  const x = String(n || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (isMasMusica(x)) return lastGenreTag || 'piano';

  // pregunta abierta → piano por defecto (reproductores seguros)
  if (/\b(que musica|qué música|que puedo escuchar|qué puedo escuchar)\b/.test(x)) {
    return lastGenreTag || 'piano';
  }

  const map = [
    [/piano/, 'piano'],
    [/sitar/, 'sitar'],
    [/bansuri|flute|flauta/, 'flute'],
    [/guitar|guitarra/, 'guitar'],
    [/violin|violín/, 'violin'],
    [/harp|arpa/, 'harp'],
    [/romant|románt|love|bolero/, 'love'],
    [/new\s*age|nueva\s*era|new\s*ege|newage|reiki|sanacion|sanación/, 'newage'],
    [/ambient|ambiental/, 'ambient'],
    [/chill|chillout/, 'chillout'],
    [/lofi|lo-fi/, 'lofi'],
    [/jazz/, 'jazz'],
    [/cinematic|epic|orquest/, 'cinematic'],
    [/electronic|electronica/, 'electronic'],
    [/clasica|clásica|classical|baroque|bach|mozart/, 'classical'],
    [/meditat|relaj|relax|yoga/, 'meditation'],
    [/strings|cuerdas|cuencos/, 'strings'],
  ];
  for (const [re, tag] of map) {
    if (re.test(x)) return tag;
  }
  if (/\binstrumental\b/.test(x)) return 'instrumental';
  if (/^(quiero escucharla|escucharla|ponla)$/.test(x.trim())) return lastGenreTag || 'newage';
  return lastGenreTag || 'piano';
}

async function tryJamendo(pregunta) {
  if (!isJamendoQuery(pregunta)) return null;

  if (!hasJamendo()) {
    return {
      reply:
        '🎵 Falta **JAMENDO_CLIENT_ID** en este servicio de Render (Environment).\n\n' +
        'Sin esa clave no hay reproductores. Configúrala (Client ID del portal Jamendo) y vuelve a desplegar.',
      links: [],
      options: ['radio online', 'ayuda'],
      tracks: [],
    };
  }

  const tags = extractTags(pregunta);
  const data = await searchInstrumental(tags, { limit: 6 });

  if (data.ok && data.results.length) {
    lastGenreTag = tags;
    return formatTracksReply(tags, data.results);
  }

  const err = String(data.error || '');
  if (/invalid client|not authorized|credential|no_client/i.test(err)) {
    return {
      reply:
        '🎵 Jamendo no autorizó el **client_id** de este servidor.\n\n' +
        'En Render → Environment → `JAMENDO_CLIENT_ID` pon solo el Client ID (no el Secret) y redeploy.',
      links: [],
      options: ['ayuda'],
      tracks: [],
    };
  }

  return {
    reply:
      '🎵 No llegaron pistas de **' +
      tags +
      '** ahora. Espera unos segundos y escribe **más música** o *piano instrumental*.',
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
