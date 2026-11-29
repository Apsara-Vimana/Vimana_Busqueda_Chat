/**
 * Jamendo API — música instrumental Creative Commons
 * Requiere JAMENDO_CLIENT_ID en entorno (Render).
 * Variedad: order=random, offset rotativo, géneros dinámicos, filtro de pistas rotas.
 */
const DEFAULT_LIMIT = 8;

/** Pistas/artistas que no cargan bien o se repiten demasiado */
const BLOCK_NAME = /music soothe|meditation music.*stimi|stimibeats/i;
const BLOCK_ARTIST = /stimibeats/i;

/** Rotación simple entre peticiones (offset) */
let rotation = Math.floor(Math.random() * 40);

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

function filterTracks(results) {
  const seen = new Set();
  const out = [];
  for (const t of results || []) {
    const name = String(t.name || '');
    const artist = String(t.artist_name || t.artist || '');
    const key = (name + '|' + artist).toLowerCase();
    if (BLOCK_NAME.test(name) || BLOCK_ARTIST.test(artist)) continue;
    // Jamendo: "audio" = stream; "audiodownload" solo si audiodownload_allowed
    let audio = t.audio || t.audiodownload;
    if (!audio) continue;
    audio = String(audio).replace(/^http:\/\//i, 'https://');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name: t.name,
      artist: t.artist_name || t.artist,
      audio: audio,
      image: t.image || t.album_image,
      duration: t.duration,
      shareurl: t.shareurl,
    });
  }
  return out;
}

/**
 * @param {string} tags - género o término de búsqueda
 * @param {object} opts
 */
async function searchInstrumental(tags, opts = {}) {
  const id = clientId();
  if (!id) return { ok: false, error: 'no_client_id', results: [] };

  const want = Math.min(opts.limit || DEFAULT_LIMIT, 12);
  const q = String(tags || 'instrumental').replace(/\s+/g, ' ').trim();
  const offset = typeof opts.offset === 'number' ? opts.offset : nextOffset();
  // Pedimos más de lo que mostramos para poder filtrar
  const fetchLimit = Math.min(want + 8, 20);

  async function call(params) {
    const url = new URL('https://api.jamendo.com/v3.0/tracks/');
    url.searchParams.set('client_id', id);
    url.searchParams.set('format', 'json');
    url.searchParams.set('limit', String(params.limit || fetchLimit));
    url.searchParams.set('offset', String(params.offset || 0));
    url.searchParams.set('include', 'musicinfo');
    url.searchParams.set('audioformat', 'mp32');
    url.searchParams.set('imagesize', '200');
    url.searchParams.set('order', params.order || 'popularity_week');
    if (params.vocal !== false) {
      url.searchParams.set('vocalinstrumental', 'instrumental');
    }
    if (params.search) url.searchParams.set('search', params.search);
    if (params.fuzzytags) url.searchParams.set('fuzzytags', params.fuzzytags);
    if (params.tags) url.searchParams.set('tags', params.tags);
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), opts.timeoutMs || 14000);
    try {
      const res = await fetch(url.toString(), { signal: ctrl.signal });
      clearTimeout(to);
      if (!res.ok) {
        console.warn('[jamendo] HTTP', res.status);
        return [];
      }
      const data = await res.json();
      // Jamendo responde 200 con headers.status="failed" si el client_id/params fallan
      if (data && data.headers && data.headers.status && data.headers.status !== 'success') {
        console.warn('[jamendo] API:', data.headers.code, data.headers.error_message);
        return [];
      }
      return Array.isArray(data.results) ? data.results : [];
    } catch (e) {
      clearTimeout(to);
      console.warn('[jamendo] fetch:', (e && e.message) || e);
      return [];
    }
  }

  const firstWord = q.split(/\s+/)[0];

  // 1) tags exactos del género (instrumental)
  let raw = await call({ tags: firstWord, order: 'popularity_week', offset: offset % 50 });

  // 2) búsqueda por texto + fuzzytags
  if (filterTracks(raw).length < 3) {
    raw = raw.concat(
      await call({ search: q, fuzzytags: firstWord, order: 'popularity_week', offset: 0 })
    );
  }

  // 3) otra página del catálogo por popularidad total
  if (filterTracks(raw).length < 3) {
    raw = raw.concat(
      await call({ search: q, order: 'popularity_total', offset })
    );
  }

  // 4) sin filtro vocal/instrumental (algunos tracks no traen la etiqueta)
  if (filterTracks(raw).length < 3) {
    raw = raw.concat(
      await call({ tags: firstWord, order: 'popularity_month', offset: offset % 40, vocal: false })
    );
  }

  // 5) último recurso: instrumental genérico
  if (filterTracks(raw).length < 2) {
    raw = raw.concat(
      await call({ tags: 'instrumental', order: 'popularity_week', offset: offset % 50 })
    );
  }

  let results = filterTracks(raw);

  // Barajar resultados locales por si la API no randomizó bien
  for (let i = results.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = results[i];
    results[i] = results[j];
    results[j] = tmp;
  }

  results = results.slice(0, want);

  return { ok: true, results, query: q, offset };
}

function formatTracksReply(tag, results) {
  if (!results.length) {
    return {
      reply:
        '🎵 No encontré pistas instrumentales para **' +
        tag +
        '**.\n\nPrueba: *piano*, *ambient*, *jazz*, *guitar*, *flute*, *cinematic*, *lofi*.',
      links: [],
      options: ['piano instrumental', 'ambient', 'jazz instrumental', 'vimana music', 'ayuda'],
      tracks: [],
    };
  }
  let reply =
    '🎵 **Música instrumental (vimana busqueda · Creative Commons)**\n' +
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
      (t.duration ? ' · ' + Math.round(t.duration / 60) + ' min' : '') +
      '\n';
  });
  reply +=
    '\nReproduce con los controles de arriba. Licencias abiertas (Creative Commons). ' +
    'Pide otro género o *más ' +
    tag +
    '* para otras pistas.';
  return {
    reply,
    links: [],
    options: [
      'más ' + tag,
      'piano instrumental',
      'ambient',
      'jazz instrumental',
      'vimana music',
      'ayuda',
    ],
    tracks: results,
  };
}

function isListenIntent(x) {
  // (quitado "mas": "háblame más sobre…" no es pedir música)
  return /\b(escuchar|quiero escuchar|ponme|ponme a|reproduce|reproducir|play|oir|oír|quiero oir|quiero oír|suena|dale play|reproductor)\b/.test(
    x
  );
}

function isNonListenMusicTalk(x) {
  return (
    /\b(tengo un|tengo una|tengo el|tengo la|mi piano|mi guitarra)\b/.test(x) ||
    /\b(arruinado|roto|descompuesto|daniado|dañado|reparar|arreglo|como lo reparo|cómo lo reparo|arreglar)\b/.test(
      x
    ) ||
    /\b(que es un|qué es un|que son los|qué son los|saber mas de|saber más de|historia del|como funciona el|cómo funciona el)\b/.test(
      x
    ) ||
    /\b(recomienda libros|teoria|teoría del piano)\b/.test(x)
  );
}

/** YouTube / Spotify / listas externas → NO Jamendo (la IA o web) */
function wantsExternalMusicLinks(x) {
  const s = String(x || '');
  return (
    /\b(youtube|youtu\.be|spotify|vimeo|soundcloud|bandcamp|apple music|deezer)\b/.test(s) ||
    /\b(link|links|enlace|enlaces|url|urls)\b/.test(s) &&
      /\b(musica|música|cancion|canción|video|videos|playlist|lista)\b/.test(s) ||
    /\b(recomienda|recomendame|recomiéndame|recomendaciones).{0,40}(youtube|spotify|video|videos|link|links|enlace)\b/.test(
      s
    ) ||
    /\b(15|20|10|12)\s*(link|links|enlace|enlaces|video|videos)\b/.test(s) ||
    /\bembed|incrust|reproducir dentro|bloquear acceso|blokean|bloquean acceso|videos? libres\b/.test(s)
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
  // Prioridad: si pide YouTube u otros enlaces externos, salir de Jamendo
  if (wantsExternalMusicLinks(x)) return false;

  // Nueva era / new age (y typos frecuentes)
  if (/\b(new\s*age|nueva\s*era|new\s*ege|newage|nuevaera)\b/.test(x)) return true;

  // Romántica / love / mp3 / reproducir en pantalla → Jamendo (CC)
  if (/\b(romant|románt|love song|cancion de amor|canción de amor|bolero|bossa)\b/.test(x)) return true;
  if (/\bmp3\b/.test(x) && /\b(musica|música|cancion|canción|pista|audio|escuchar|quiero|pon|reproduce)\b/.test(x)) return true;
  if (/\b(reproducir (aqui|aquí|aca|acá)|en (tu|esta|la) pantalla|en el chat|player|reproductor (aqui|aquí))\b/.test(x)) return true;
  if (/\bjamendo\b/.test(x)) return true;
  // "quiero musica X" genérico (sin decir youtube/spotify/busqueda externa)
  if (
    /\b(quiero musica|quiero música|pon musica|pon música|musica de|música de)\b/.test(x) &&
    !/\b(youtube|spotify|busqueda externa|búsqueda externa|buscar en internet)\b/.test(x)
  ) {
    return true;
  }

  const genres =
    /\b(piano|instrumental|ambient|jazz|chill|lofi|lo-fi|guitar|guitarra|flute|flauta|violin|violín|cinematic|orquest|electronic|electronica|meditation|meditacion|meditación|relax|relaj|sitar|bansuri|harp|arpa|strings|cuerdas|new age|clasica|clásica|classical|reiki|sanacion|sanación|yoga music|musica yoga|cuencos|mantra instrumental|romant|románt|love|bolero|bossa|soul|acoustic|acustic|acústic)\b/;

  // "quiero escuchar música" / "pon música instrumental" sin género concreto
  if (
    /\b(escuchar|quiero escuchar|ponme|reproduce|reproducir|play|oir|oír|suena)\b/.test(x) &&
    /\b(musica|música|melodia|melodía|cancion|canción|pista|pistas|sonido)\b/.test(x)
  ) {
    return true;
  }
  if (isListenIntent(x) && genres.test(x)) return true;
  if (
    /^(piano instrumental|musica instrumental|música instrumental|ambient|chillout|lofi|piano ambient|jazz instrumental|guitar instrumental|new age|nueva era|musica new age|música new age)$/.test(
      x.trim()
    )
  ) {
    return true;
  }
  if (/\bjamendo\b/.test(x)) return true;
  if (/\b(musica instrumental|música instrumental)\b/.test(x)) return true;
  if (/\b(mas|más)\s+(piano|ambient|jazz|relax|instrumental|guitar|new age|nueva era|flute|meditation)\b/.test(x))
    return true;
  if (
    /\b(musica relajante|música relajante|musica de fondo|música de fondo|musica de meditacion|música de meditación)\b/.test(
      x
    )
  ) {
    return true;
  }
  // "quiero escucharla" / "quiero oírla" tras una lista → instrumental genérico
  if (/^(quiero escucharla|quiero oirla|quiero oírla|escucharla|reproducirla|ponla)$/.test(x.trim())) {
    return true;
  }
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
  if (/^(quiero escucharla|escucharla|ponla)$/.test(x.trim())) return 'newage';
  return 'instrumental';
}

async function tryJamendo(pregunta) {
  if (!isJamendoQuery(pregunta)) return null;
  if (!hasJamendo()) {
    return {
      reply:
        '🎵 **Música instrumental** aún no está configurada (falta `JAMENDO_CLIENT_ID` en Render).\n\n' +
        'Mientras tanto puedes usar **vimana music** o **radio online**.',
      links: [],
      options: ['vimana music', 'radio online', 'ayuda'],
    };
  }
  const tags = extractTags(pregunta);
  const data = await searchInstrumental(tags, { limit: 6 });
  if (data.ok && !data.results.length) {
    console.warn('[jamendo] sin pistas para', tags, '(revisa JAMENDO_CLIENT_ID y logs previos)');
  }
  if (!data.ok) {
    return {
      reply:
        '🎵 No pude cargar pistas instrumentales ahora. Prueba de nuevo o usa **vimana music**.',
      links: [],
      options: ['vimana music', 'radio online', 'ayuda'],
    };
  }
  return formatTracksReply(tags, data.results);
}

module.exports = {
  hasJamendo,
  searchInstrumental,
  tryJamendo,
  isJamendoQuery,
  wantsExternalMusicLinks,
  isListenIntent,
  isNonListenMusicTalk,
  extractTags,
};
