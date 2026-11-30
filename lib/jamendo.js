/**
 * Jamendo API — música instrumental Creative Commons
 * Variable Render: JAMENDO_CLIENT_ID
 */
const DEFAULT_LIMIT = 8;
const BLOCK_NAME = /music soothe|meditation music.*stimi|stimibeats/i;
const BLOCK_ARTIST = /stimibeats/i;
let rotation = Math.floor(Math.random() * 50);

function hasJamendo() {
  return !!(process.env.JAMENDO_CLIENT_ID || '').trim();
}
function clientId() {
  return (process.env.JAMENDO_CLIENT_ID || '').trim();
}
function nextOffset() {
  rotation = (rotation + 11 + Math.floor(Math.random() * 7)) % 90;
  return rotation;
}

function filterTracks(results) {
  const seen = new Set();
  const out = [];
  for (const t of results || []) {
    const name = String(t.name || '');
    const artist = String(t.artist_name || t.artist || '');
    const key = (name + '|' + artist).toLowerCase();
    if (BLOCK_NAME.test(name) || BLOCK_ARTIST.test(artist)) continue;
    const audio = t.audio || t.audiodownload || t.audio_download;
    if (!audio || !/^https?:\/\//i.test(String(audio))) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name: t.name,
      artist: t.artist_name || t.artist || 'Artista',
      audio: String(audio),
      image: t.image || t.album_image,
      duration: t.duration,
    });
  }
  return out;
}

async function callJamendo(params) {
  const id = clientId();
  if (!id) return [];
  const url = new URL('https://api.jamendo.com/v3.0/tracks/');
  url.searchParams.set('client_id', id);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', String(params.limit || 15));
  url.searchParams.set('offset', String(params.offset || 0));
  url.searchParams.set('include', 'musicinfo');
  url.searchParams.set('audioformat', 'mp32');
  if (params.order) url.searchParams.set('order', params.order);
  if (params.vocal !== false) url.searchParams.set('vocalinstrumental', 'instrumental');
  if (params.search) url.searchParams.set('search', params.search);
  if (params.fuzzytags) url.searchParams.set('fuzzytags', params.fuzzytags);
  if (params.tags) url.searchParams.set('tags', params.tags);
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), params.timeoutMs || 16000);
  try {
    const res = await fetch(url.toString(), {
      signal: ctrl.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'ApsaraVimana/9' },
    });
    clearTimeout(to);
    if (!res.ok) {
      console.warn('[jamendo]', res.status);
      return [];
    }
    const data = await res.json();
    if (data && data.headers && data.headers.error_message) {
      console.warn('[jamendo]', data.headers.error_message);
    }
    return Array.isArray(data.results) ? data.results : [];
  } catch (e) {
    clearTimeout(to);
    console.warn('[jamendo]', e.message || e);
    return [];
  }
}

async function searchInstrumental(tags, opts = {}) {
  const id = clientId();
  if (!id) return { ok: false, error: 'no_client_id', results: [] };

  const want = Math.min(opts.limit || DEFAULT_LIMIT, 10);
  const q = String(tags || 'instrumental').replace(/\s+/g, ' ').trim() || 'instrumental';
  const offset = typeof opts.offset === 'number' ? opts.offset : nextOffset();
  const fetchLimit = Math.min(want + 10, 20);

  // Cadena: random → fuzzytags → search → popularity
  let raw = [];
  const tries = [
    { fuzzytags: q, order: 'random', offset: 0, limit: fetchLimit },
    { search: q, order: 'random', offset: 0, limit: fetchLimit },
    { tags: q.split(/\s+/)[0], order: 'random', offset: offset % 40, limit: fetchLimit },
    { fuzzytags: q.split(/\s+/)[0], order: 'popularity_week', offset: offset % 30, limit: fetchLimit },
    { search: 'instrumental ' + q, order: 'popularity_total', offset: 0, limit: fetchLimit },
    { search: q === 'classical' ? 'classical orchestra piano' : 'instrumental', order: 'random', offset: offset % 50, limit: fetchLimit },
    { search: 'piano', order: 'random', offset: (offset + 3) % 40, limit: fetchLimit },
  ];

  for (const p of tries) {
    const batch = await callJamendo(p);
    raw = raw.concat(batch);
    if (filterTracks(raw).length >= want) break;
  }

  let results = filterTracks(raw);
  for (let i = results.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [results[i], results[j]] = [results[j], results[i]];
  }
  results = results.slice(0, want);
  return { ok: results.length > 0, results, query: q, offset };
}

function formatTracksReply(tag, results) {
  if (!results.length) {
    return {
      reply:
        '🎵 Ahora no pude cargar pistas de **' +
        tag +
        '**. Prueba de nuevo en unos segundos, o escribe *vimana music* / *radio online*.',
      links: [],
      options: ['piano instrumental', 'ambient', 'vimana music', 'radio online', 'ayuda'],
      tracks: [],
    };
  }
  let reply =
    '🎵 **Música instrumental (vimana búsqueda · Creative Commons)**\n' +
    '_Etiqueta: ' + tag + '_\n\n';
  results.forEach((t, i) => {
    reply +=
      i + 1 + '. **' + t.name + '** — ' + t.artist +
      (t.duration ? ' · ' + Math.round(t.duration / 60) + ' min' : '') + '\n';
  });
  reply += '\nReproduce con los controles de arriba. Pide *más ' + tag + '* u otro género.';
  return {
    reply,
    links: [],
    options: ['más ' + tag, 'piano instrumental', 'ambient', 'vimana music', 'ayuda'],
    tracks: results,
  };
}

function isListenIntent(x) {
  return /\b(escuchar|quiero escuchar|ponme|reproduce|reproducir|play|oir|oír|suena|dale play|reproductor|mas |más )\b/.test(x);
}

function isNonListenMusicTalk(x) {
  return (
    /\b(tengo un|tengo una|mi piano|mi guitarra)\b/.test(x) ||
    /\b(arruinado|roto|reparar|como lo reparo|cómo lo reparo)\b/.test(x) ||
    /\b(que es un|qué es un|historia del|como funciona el|cómo funciona el)\b/.test(x)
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
  if (/\b(youtube|spotify|busqueda externa|búsqueda externa)\b/.test(x)) return false;
  if (/\b(new\s*age|nueva\s*era|newage)\b/.test(x)) return true;
  if (/\bjamendo\b/.test(x)) return true;
  if (/\bmp3\b/.test(x) && /\b(musica|música|cancion|pista|audio|escuchar)\b/.test(x)) return true;
  if (/\b(reproducir (aqui|aquí)|en (el )?chat|en (tu|esta) pantalla)\b/.test(x)) return true;
  if (
    /\b(quiero musica|quiero música|pon musica|pon música|musica de|música de|escuchar musica|escuchar música)\b/.test(x)
  )
    return true;
  const genres =
    /\b(piano|instrumental|ambient|jazz|chill|lofi|lo-fi|guitar|guitarra|flute|flauta|violin|cinematic|electronic|meditation|meditacion|meditación|relax|relaj|sitar|bansuri|harp|new age|clasica|clásica|classical|yoga music|cuencos)\b/;
  if (isListenIntent(x) && (genres.test(x) || /\b(musica|música|cancion|canción|pista)\b/.test(x))) return true;
  if (/^(piano instrumental|musica instrumental|música instrumental|ambient|jazz instrumental|new age|nueva era|musica clasica|música clásica|musica clásica)$/.test(x.trim()))
    return true;
  if (/\b(musica clasica|música clásica|musica clásica|classical music)\b/.test(x) && !/\byoutube\b/.test(x))
    return true;
  if (/\b(musica instrumental|música instrumental|musica relajante|música relajante)\b/.test(x)) return true;
  if (/^(quiero escucharla|escucharla|ponla|reproducirla)$/.test(x.trim())) return true;
  if (/\b(mas|más)\s+(piano|ambient|jazz|relax|instrumental|guitar|new age|flute)\b/.test(x)) return true;
  return false;
}

function extractTags(n) {
  const x = String(n || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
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
    [/baroque|bach|mozart|chopin/, 'classical'],
    [/meditat|relaj|relax|yoga/, 'meditation'],
    [/strings|cuerdas|cuencos/, 'strings'],
  ];
  for (const [re, tag] of map) {
    if (re.test(x)) return tag;
  }
  if (/\binstrumental\b/.test(x)) return 'instrumental';
  return 'instrumental';
}

async function tryJamendo(pregunta) {
  if (!isJamendoQuery(pregunta)) return null;
  if (!hasJamendo()) {
    return {
      reply:
        '🎵 Falta `JAMENDO_CLIENT_ID` en Render. Mientras tanto: *vimana music* o *radio online*.',
      links: [],
      options: ['vimana music', 'radio online', 'ayuda'],
      tracks: [],
    };
  }
  const tags = extractTags(pregunta);
  const data = await searchInstrumental(tags, { limit: 6 });
  if (!data.ok || !data.results.length) {
    return {
      reply:
        '🎵 No pude cargar pistas de **' +
        tags +
        '** ahora. Reintenta en unos segundos o usa *vimana music*.',
      links: [],
      options: ['piano instrumental', 'ambient', 'vimana music', 'radio online', 'ayuda'],
      tracks: [],
    };
  }
  return formatTracksReply(tags, data.results);
}

module.exports = {
  hasJamendo,
  searchInstrumental,
  tryJamendo,
  isJamendoQuery,
  isListenIntent,
  isNonListenMusicTalk,
  extractTags,
  wantsExternalMusicLinks: function (n) {
    const x = String(n || '').toLowerCase();
    return /\b(youtube|spotify|lista de youtube|links de youtube|videos? musicales?)\b/.test(x);
  },
};
