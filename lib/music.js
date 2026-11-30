/**
 * Música y radio Vimana
 */
const path = require('path');
const fs = require('fs');
const { tryJamendo } = require('./jamendo');

let cache = null;
const VIMANA_HOME = 'https://vimana.rf.gd/';
const VIMANA_MUSIC_PAGE = 'https://vimana.rf.gd/VimanaMusic2.html';
const VIMANA_PODCAST = 'https://vimana.rf.gd/podcastvimana.html';
const VIMANA_SADHANA = 'https://vimana.rf.gd/1234/mayo2026/index.html';

function loadMusica() {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'musica.json'), 'utf8'));
  } catch {
    cache = { radios: [], tracks: [] };
  }
  return cache;
}

function norm(t) {
  return String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function textoCatalogo(tracks, albumFilter) {
  const by = {};
  (tracks || []).forEach((t) => {
    const al = t.album || 'Otros';
    if (albumFilter && norm(al) !== norm(albumFilter)) return;
    if (!by[al]) by[al] = [];
    by[al].push(t.title || 'Pista');
  });
  let s = '';
  Object.keys(by).forEach((al) => {
    s += `**${al}**\n`;
    by[al].slice(0, 12).forEach((title, i) => {
      s += `${i + 1}. ${title}\n`;
    });
    if (by[al].length > 12) s += `… +${by[al].length - 12} más\n`;
    s += '\n';
  });
  return s.trim();
}

function radioResponse(radios) {
  return {
    reply:
      '📻 **Radios online (Vimana)**\n\n' +
      'Toca una estación → se reproduce **en esta página**.\n\n' +
      '_Si buscas otra emisora, escribe su nombre (ej. “radio jazz relax”) y se buscará en internet._',
    links: [],
    media: (radios || []).map((r) => ({ t: r.name, u: r.url, kind: 'radio' })),
    options: ['vimana music', 'álbum ananda', 'ayuda'],
    image: '/imagenes/R1.png',
    imageSize: 'state',
    imageAlt: 'Radio en vivo',
  };
}

async function tryMusic(pregunta) {
  const n = norm(pregunta);
  const data = loadMusica();
  const radios = data.radios || [];
  const tracks = data.tracks || [];

  // Radio Vimana directa
  if (
    /^radio vimana\b/.test(n) ||
    n === 'radios vimana' ||
    n === 'nuestras radios' ||
    /\b(radio online|radios online|radio sai)\b/.test(n) ||
    n === 'radio vimana'
  ) {
    return radioResponse(radios);
  }

  // Otras radios → búsqueda internet (sin listar géneros ni URLs de stream en claro)
  if (
    /otras radios|busquedas de otras radios|búsquedas de otras radios|otras emisoras/.test(n) ||
    /^radio genero:|^radio género:|^radio en idioma/.test(n)
  ) {
    const topic = n.replace(/^radio genero:\s*|^radio género:\s*|^radio en idioma\s*/i, '').trim();
    return {
      reply:
        '📡 **Otras radios**\n\n' +
        'Escribe en la barra el **estilo o el nombre** de la emisora (ej. *radio jazz*, *radio clásica online*).\n\n' +
        'No mostramos enlaces técnicos de streaming; te orientamos con resultados de búsqueda seguros.',
      links: [],
      options: ['Radio Vimana', 'ayuda'],
      image: '/imagenes/Pensando.jpg',
      imageSize: 'state',
      imageAlt: 'Pensando',
      _forceWeb: true,
      _topic: topic && topic.length > 2 ? `radio online ${topic} streaming` : 'radio online estaciones streaming',
      _noStreamUrls: true,
    };
  }

  const wantsRadioAsk =
    /\b(buscame radios|búscame radios|buscar radios|quiero radio|escuchar radio)\b/.test(n) ||
    (/\b(radio|radios)\b/.test(n) &&
      !/\b(album|álbum|cancion|pista|disco|genero|género)\b/.test(n));

  if (wantsRadioAsk) {
    return {
      reply:
        '📻 **Radios**\n\n' +
        '¿Qué prefieres?\n\n' +
        '• **Radio Vimana** — estaciones listas en esta página\n' +
        '• **Otras radios** — busca por nombre o estilo en internet\n\n' +
        '**Escoge un botón de abajo.**',
      links: [],
      options: ['Radio Vimana', 'búsquedas de otras radios'],
      image: '/imagenes/Pensando.jpg',
      imageSize: 'state',
      imageAlt: 'Pensando',
      _askChoice: true,
    };
  }

  if (
    /otras bandas llamadas vimana/.test(n) ||
    (/\b(banda|band|grupo|rock|prog)\b/.test(n) &&
      /\bvimana\b/.test(n) &&
      !/\b(proyecto|catalogo|ananda|divinaversum)\b/.test(n))
  ) {
    return {
      reply: '🎸 Busco **otras bandas** llamadas Vimana (fuera del proyecto)…',
      links: [],
      options: ['vimana music', 'ayuda'],
      _forceWeb: true,
      _topic: 'Vimana banda rock progresivo música',
    };
  }

  const ambiguousMusic =
    /^(vimana music|vimana musica|musica vimana|music vimana|musica de vimana|música de vimana)$/.test(n) ||
    n === 'vimana';

  if (ambiguousMusic) {
    return {
      reply:
        '🎧 **Música y el nombre “Vimana”**\n\n' +
        '• **Música Vimana (proyecto)** — Ananda, Divinaversum, podcast\n' +
        '• **Otras bandas “Vimana”** — búsqueda en internet\n\n' +
        '**Escoge un botón.**',
      links: [],
      options: ['Música Vimana del proyecto', 'Otras bandas llamadas Vimana'],
      image: '/imagenes/Pensando.jpg',
      imageSize: 'state',
      imageAlt: 'Pensando',
      _askChoice: true,
    };
  }

  const wantsOwn =
    /\b(musica vimana del proyecto|música vimana del proyecto|vimana music|catalogo vimana|ananda|divinaversum|podcast vimana|podcast|sadhana|soham|so ham)\b/.test(
      n
    ) ||
    (/\bvimana\b/.test(n) &&
      /\b(musica|music|album|albumes|disco|cancion|catalogo|bhajan)\b/.test(n) &&
      !/\b(banda|band|rock|otras)\b/.test(n));

  if (wantsOwn) {
    let albumFilter = null;
    let title = 'Música y álbumes Vimana';
    let links = [
      { t: 'Sitio Vimana', u: VIMANA_HOME },
      { t: 'Catálogo Vimana Music', u: VIMANA_MUSIC_PAGE },
    ];
    let opts = ['radio online', 'álbum ananda', 'álbum divinaversum', 'podcast vimana', 'ayuda'];
    if (/\bsadhana\b/.test(n)) {
      title = 'Sadhana — Vimana';
      links = [
        { t: 'Sadhana (Vimana)', u: VIMANA_SADHANA },
        { t: 'Catálogo Vimana Music', u: VIMANA_MUSIC_PAGE },
      ];
    } else if (/\bpodcast\b/.test(n)) {
      albumFilter = 'Podcast';
      title = 'Podcast Vimana';
      links = [
        { t: 'Podcast Vimana', u: VIMANA_PODCAST },
        { t: 'Catálogo completo', u: VIMANA_MUSIC_PAGE },
      ];
    } else if (/\bananda\b/.test(n)) {
      albumFilter = 'Ananda';
      title = 'Álbum Ananda — Vimana';
    } else if (/\bdivinaversum\b/.test(n)) {
      albumFilter = 'Divinaversum';
      title = 'Álbum Divinaversum — Vimana';
    }
    const lista = textoCatalogo(tracks, albumFilter);
    const reply =
      `🎧 **${title}**\n\nPrioridad del **proyecto Vimana**.\n\n` +
      (lista ? lista + '\n\n' : '') +
      'Álbumes y podcasts en el catálogo oficial.';
    return {
      reply,
      links,
      media: [],
      options: opts,
      image: '/imagenes/apsaravimana2.png',
      imageSize: 'card',
      imageAlt: 'Vimana music',
    };
  }

  let jam = null;
  try {
    jam = await tryJamendo(pregunta);
  } catch (_) {}
  if (jam && Array.isArray(jam.tracks) && jam.tracks.length > 0) return jam;
  if (jam && jam.reply && jam.tracks && jam.tracks.length === 0) {
    // fallback catálogo propio
    const propias = (tracks || []).filter((t) => t && t.url && t.album !== 'Podcast');
    for (let i = propias.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [propias[i], propias[j]] = [propias[j], propias[i]];
    }
    const pick = propias.slice(0, 6).map((t) => ({
      name: t.title || 'Pista',
      artist: 'Vimana · ' + (t.album || 'catálogo'),
      audio: t.url,
    }));
    if (pick.length) {
      return {
        reply:
          '🎵 Mientras se cargan pistas externas, aquí tienes **música del catálogo Vimana**:\n\n' +
          pick.map((t, i) => i + 1 + '. **' + t.name + '** — ' + t.artist).join('\n'),
        links: [{ t: 'Catálogo Vimana Music', u: VIMANA_MUSIC_PAGE }],
        options: ['piano instrumental', 'vimana music', 'radio online', 'ayuda'],
        tracks: pick,
      };
    }
  }
  if (jam && jam.reply) return jam;
  return null;
}

module.exports = { tryMusic, loadMusica };
