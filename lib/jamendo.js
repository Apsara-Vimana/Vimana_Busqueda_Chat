/**
 * Música instrumental en el chat
 * 1) Jamendo (JAMENDO_CLIENT_ID en Render)
 * 2) Si Jamendo no da pistas → Internet Archive (CC, sin clave)
 * Reproductores: array tracks[] → index.html
 */
const DEFAULT_LIMIT = 6;
const BLOCK_NAME = /music soothe|stimibeats/i;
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

function filterJamendo(results) {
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
      audio,
      image: t.image || '',
      duration: t.duration || 0,
    });
  }
  return out;
}

async function callJamendo(params) {
  const id = clientId();
  if (!id) return { results: [], error: 'no_client_id' };
  const url = new URL('https://api.jamendo.com/v3.0/tracks/');
  url.searchParams.set('client_id', id);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', String(params.limit || 15));
  url.searchParams.set('offset', String(params.offset || 0));
  url.searchParams.set('include', 'musicinfo');
  url.searchParams.set('order', params.order || 'popularity_week');
  url.searchParams.set('audioformat', 'mp32');
  if (params.vocal !== false) url.searchParams.set('vocalinstrumental', 'instrumental');
  if (params.search) url.searchParams.set('search', params.search);
  if (params.fuzzytags) url.searchParams.set('fuzzytags', params.fuzzytags);
  if (params.tags) url.searchParams.set('tags', params.tags);
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 14000);
  try {
    const res = await fetch(url.toString(), {
      signal: ctrl.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'ApsaraVimana/9.2' },
    });
    clearTimeout(to);
    const data = await res.json().catch(() => null);
    if (data && data.headers && String(data.headers.status) === 'failed') {
      return { results: [], error: data.headers.error_message || 'api_failed' };
    }
    return { results: Array.isArray(data && data.results) ? data.results : [], error: null };
  } catch (e) {
    clearTimeout(to);
    return { results: [], error: e.message || 'timeout' };
  }
}

async function searchJamendo(tags, opts = {}) {
  if (!clientId()) return { ok: false, error: 'no_client_id', results: [] };
  const want = Math.min(opts.limit || DEFAULT_LIMIT, 8);
  const q = String(tags || 'piano').trim() || 'piano';
  const offset = typeof opts.offset === 'number' ? opts.offset : nextOffset();
  const alias = {
    classical: 'classical piano',
    newage: 'new age ambient',
    meditation: 'meditation',
    instrumental: 'instrumental',
  };
  const searchQ = alias[q] || q;
  const tries = [
    { search: searchQ, order: 'popularity_week', offset: 0, limit: 15 },
    { fuzzytags: q, order: 'popularity_month', offset: 0, limit: 15 },
    { search: searchQ, order: 'popularity_total', offset: offset % 40, limit: 15 },
    { search: 'piano', order: 'popularity_week', offset: 0, limit: 15 },
  ];
  let raw = [];
  let lastErr = null;
  for (const p of tries) {
    const { results, error } = await callJamendo(p);
    if (error) lastErr = error;
    raw = raw.concat(results || []);
    if (filterJamendo(raw).length >= want) break;
  }
  let results = filterJamendo(raw).slice(0, want);
  return results.length
    ? { ok: true, results, query: q, source: 'jamendo' }
    : { ok: false, error: lastErr || 'empty', results: [], query: q };
}

/**
 * Internet Archive — audio CC sin API key
 * Documentación: advancedsearch.php output=json
 */
async function searchArchive(tags, opts = {}) {
  const want = Math.min(opts.limit || DEFAULT_LIMIT, 6);
  const q = String(tags || 'piano').trim();
  const subjectMap = {
    piano: 'piano instrumental',
    classical: 'classical music piano',
    newage: 'new age ambient meditation',
    ambient: 'ambient electronic',
    jazz: 'jazz instrumental',
    meditation: 'meditation music',
    chillout: 'chillout ambient',
    instrumental: 'instrumental music',
    flute: 'flute instrumental',
    guitar: 'guitar instrumental',
    love: 'romantic piano',
    cinematic: 'cinematic soundtrack',
  };
  const term = subjectMap[q] || q + ' instrumental';
  const query =
    '(' +
    term +
    ') AND mediatype:audio AND format:MP3 AND -collection:audio_bookspoetry';
  const url =
    'https://archive.org/advancedsearch.php?q=' +
    encodeURIComponent(query) +
    '&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=description&rows=' +
    (want + 8) +
    '&page=1&output=json&sort[]=downloads+desc';

  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 16000);
  let docs = [];
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'ApsaraVimana/9.2' },
    });
    clearTimeout(to);
    if (!res.ok) return { ok: false, results: [] };
    const data = await res.json();
    docs = (data && data.response && data.response.docs) || [];
  } catch (e) {
    clearTimeout(to);
    return { ok: false, results: [] };
  }

  const tracks = [];
  for (const d of docs) {
    if (!d.identifier || tracks.length >= want) break;
    // metadata files list
    let audioUrl = '';
    try {
      const metaUrl = 'https://archive.org/metadata/' + encodeURIComponent(d.identifier);
      const mr = await fetch(metaUrl, {
        headers: { Accept: 'application/json', 'User-Agent': 'ApsaraVimana/9.2' },
      });
      if (mr.ok) {
        const meta = await mr.json();
        const files = (meta && meta.files) || [];
        // prefer smaller mp3
        const mp3s = files
          .filter((f) => f && /\.mp3$/i.test(f.name || '') && Number(f.size || 0) < 25e6)
          .sort((a, b) => Number(a.size || 0) - Number(b.size || 0));
        if (mp3s[0]) {
          audioUrl =
            'https://archive.org/download/' +
            encodeURIComponent(d.identifier) +
            '/' +
            encodeURIComponent(mp3s[0].name);
        }
      }
    } catch (_) {}
    if (!audioUrl) continue;
    const title = Array.isArray(d.title) ? d.title[0] : d.title || d.identifier;
    const creator = Array.isArray(d.creator) ? d.creator[0] : d.creator || 'Archive.org';
    tracks.push({
      name: String(title).slice(0, 80),
      artist: String(creator).slice(0, 60),
      audio: audioUrl,
      image: '',
      duration: 0,
    });
  }
  return { ok: tracks.length > 0, results: tracks, source: 'archive' };
}

async function searchInstrumental(tags, opts = {}) {
  const q = String(tags || 'piano').trim() || 'piano';
  // 1) Jamendo
  const jam = await searchJamendo(q, opts);
  if (jam.ok && jam.results.length) {
    lastGenreTag = q;
    return jam;
  }
  // 2) Archive.org (siempre disponible, sin clave)
  const arch = await searchArchive(q, opts);
  if (arch.ok && arch.results.length) {
    lastGenreTag = q;
    return { ok: true, results: arch.results, query: q, source: 'archive', jamError: jam.error };
  }
  return {
    ok: false,
    error: jam.error || 'empty',
    results: [],
    query: q,
  };
}

function formatTracksReply(tag, results, source) {
  const srcLabel =
    source === 'archive'
      ? 'vimana búsqueda · Archive.org (libre)'
      : 'vimana búsqueda · Creative Commons';
  let reply =
    '🎵 **Música instrumental (' + srcLabel + ')**\n' +
    '_Etiqueta: ' +
    tag +
    '_\n\n';
  results.forEach((t, i) => {
    reply +=
      i + 1 + '. **' + t.name + '** — ' + t.artist +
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
  return /\b(escuchar|quiero escuchar|ponme|reproduce|reproducir|play|oir|oír|suena|mas musica|más música)\b/.test(
    x
  );
}
function isNonListenMusicTalk(x) {
  return (
    /\b(tengo un|mi piano|mi guitarra)\b/.test(x) ||
    /\b(arruinado|roto|reparar)\b/.test(x) ||
    /\b(que es un|qué es un|historia del)\b/.test(x)
  );
}
function isMasMusica(x) {
  const n = String(x || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return (
    /^(mas musica|más música|mas|más|otras|otra|siguientes)$/.test(n.trim()) ||
    /\b(mas musica|más música|otras pistas|mas pistas|más pistas)\b/.test(n)
  );
}

function isJamendoQuery(n) {
  const x = String(n || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (/vimana music|album ananda|divinaversum|radio online|radio sai|podcast vimana|musica vimana/.test(x))
    return false;
  if (isNonListenMusicTalk(x)) return false;
  if (/\b(youtube|spotify)\b/.test(x)) return false;
  if (isMasMusica(x)) return true;
  if (/\b(que musica|qué música|que puedo escuchar|qué puedo escuchar|musica puedo)\b/.test(x)) return true;
  if (/\b(new\s*age|nueva\s*era|newage|new\s*ege)\b/.test(x)) return true;
  if (/\bjamendo\b/.test(x)) return true;
  if (/\b(quiero musica|quiero música|escuchar musica|escuchar música|pon musica|musica de|música de)\b/.test(x))
    return true;
  const genres =
    /\b(piano|instrumental|ambient|jazz|chill|lofi|guitar|flute|violin|cinematic|meditation|meditacion|relax|clasica|clásica|classical|new age)\b/;
  if (isListenIntent(x) && (genres.test(x) || /\b(musica|música)\b/.test(x))) return true;
  if (/^(piano instrumental|musica instrumental|ambient|jazz instrumental|new age|nueva era|musica clasica)$/.test(x.trim()))
    return true;
  if (/\b(musica instrumental|música instrumental|musica relajante)\b/.test(x)) return true;
  return false;
}

function extractTags(n) {
  const x = String(n || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (isMasMusica(x)) return lastGenreTag || 'piano';
  if (/\b(que musica|qué música|que puedo escuchar)\b/.test(x)) return lastGenreTag || 'piano';
  const map = [
    [/piano/, 'piano'],
    [/flute|flauta|bansuri/, 'flute'],
    [/guitar|guitarra/, 'guitar'],
    [/new\s*age|nueva\s*era|newage|new\s*ege/, 'newage'],
    [/ambient/, 'ambient'],
    [/chill|chillout/, 'chillout'],
    [/lofi|lo-fi/, 'lofi'],
    [/jazz/, 'jazz'],
    [/cinematic/, 'cinematic'],
    [/clasica|clásica|classical/, 'classical'],
    [/meditat|relaj|relax/, 'meditation'],
  ];
  for (const [re, tag] of map) {
    if (re.test(x)) return tag;
  }
  if (/\binstrumental\b/.test(x)) return 'instrumental';
  return lastGenreTag || 'piano';
}

async function tryJamendo(pregunta) {
  if (!isJamendoQuery(pregunta)) return null;
  const tags = extractTags(pregunta);
  const data = await searchInstrumental(tags, { limit: 6 });
  if (data.ok && data.results.length) {
    lastGenreTag = tags;
    return formatTracksReply(tags, data.results, data.source);
  }
  return {
    reply:
      '🎵 Ahora no pude cargar pistas de **' +
      tags +
      '**. Espera un momento y prueba **más música** o *piano instrumental*.',
    links: [],
    options: ['más música', 'piano instrumental', 'ambient', 'ayuda'],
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
    return /\b(youtube|spotify|lista de youtube|videos? musicales?)\b/i.test(String(n || ''));
  },
};
