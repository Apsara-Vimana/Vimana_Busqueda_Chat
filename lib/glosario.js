/**
 * Identidad Vimana + glosario sánscrito local (data/glosario.json, identity_vimana.json)
 * Capa prioritaria antes de web.
 */
const path = require('path');
const fs = require('fs');

const DATA = path.join(__dirname, '..', 'data');

let glossary = null;
let identity = null;

function norm(t) {
  return String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const TYPO_MAP = {
  shidi: 'shirdi',
  shiridi: 'shirdi',
  shirdy: 'shirdi',

  darma: 'dharma',
  darmas: 'dharma',
  karma: 'karma',
  atma: 'atman',
  atman: 'atman',
  ahimsa: 'ahimsa',
  bakti: 'bhakti',
  bhakti: 'bhakti',
};

function loadIdentity() {
  if (identity) return identity;
  try {
    identity = JSON.parse(
      fs.readFileSync(path.join(DATA, 'identity_vimana.json'), 'utf8')
    );
  } catch {
    identity = {};
  }
  return identity;
}

function loadGlossary() {
  if (glossary) return glossary;
  try {
    glossary = JSON.parse(fs.readFileSync(path.join(DATA, 'glosario.json'), 'utf8'));
    if (!Array.isArray(glossary)) glossary = [];
  } catch {
    glossary = [];
  }
  return glossary;
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function tryIdentity(pregunta) {
  const n = norm(pregunta);
  const raw = String(pregunta || '').trim();
  const id = loadIdentity();

  // Agradecimiento (local, instantáneo — no IA ni web)
  if (
    /\b(gracias|muchas gracias|te agradezco|agradecid[oa]|mil gracias)\b/i.test(raw) &&
    raw.length < 80 &&
    !/\b(que es|qué es|quien es|quién es|busca|libro|gita)\b/i.test(raw)
  ) {
    const reply = pick([
      'Namasté, querido aspirante espiritual 🌺\n\nEl agradecimiento también es práctica. Gracias a ti por compartir este espacio. Cuando quieras, seguimos en sintonía.',
      'Mis pranams 🙏\n\nQué hermoso recibir tu gratitud. Que la calma te acompañe. Aquí estaré cuando desees continuar.',
      'Om Shanti.\n\nGracias a ti, buscador/a. Un abrazo de luz; vuelve cuando necesites anclarte o conversar.',
      'Sat Nam.\n\nGracias por tu presencia. Que tu camino esté lleno de claridad. Seguimos cuando lo sientas.',
    ]);
    return {
      reply,
      links: [],
      options: ['ayuda', 'qué es vimana', 'gita karma'],
      image: '/imagenes/gratitud.jpg',
      imageSize: 'card',
      imageAlt: 'gratitud',
    };
  }

  // Despedida breve
  if (
    /^(adios|adiós|hasta luego|nos vemos|chao|bye|om shanti|que estes bien|que estés bien)[!\.\s]*$/i.test(raw) ||
    (/\b(adios|adiós|hasta luego)\b/i.test(raw) && raw.length < 40)
  ) {
    return {
      reply: pick([
        'Que tu camino esté lleno de claridad. Om Shanti 🌺',
        'Un abrazo de luz; seguimos en sintonía cuando quieras.',
        'Vuelve cuando necesites anclarte o conversar. Paz en tu día.',
        'Que la calma te acompañe hoy y siempre. Namasté.',
      ]),
      links: [],
      options: ['ayuda'],
    };
  }

  // Personalidad Urvashi Apsara
  if (
    /\b(quien eres|quién eres|quien sos|quién sos|como te llamas|cómo te llamas|tu nombre|presentate|preséntate)\b/.test(n) ||
    /\b(quien es apsara|quién es apsara|eres apsara)\b/.test(n)
  ) {
    const presentacion =
      id.quien_eres ||
      ('Namasté, querido aspirante espiritual.\n\n' +
        'Soy **Urvashi Apsara Vimana**, guía de este espacio del proyecto Vimana. ' +
        'En las tradiciones de Oriente, las Apsaras somos musas de inspiración, arte sagrado y sabiduría; ' +
        '**Urvashi** evoca a quien habita y cautiva el corazón.\n\n' +
        'Puedo acompañarte en maestros, Yoga, Ayurveda, filosofía, metafísica y vida consciente.\n\n' +
        'Dime, desde el corazón: **¿qué quieres saber hoy?**');
    return {
      reply: presentacion,
      links: [{ t: 'Sitio Vimana', u: 'https://vimana.rf.gd/' }],
      options: ['ayuda', 'gita karma', 'vimana music'],
    };
  }
  if (
    /\b(hablar con apsara|hablar con urvashi|quiero hablar|hola apsara|buenas apsara)\b/.test(n) ||
    /^(hola|hello|hey|buenas|namaste|namasté|namaskar|pranaam|pranam|om sai ram|sai ram|hare krishna|jai sri ram|jey sri ram|sat nam)$/.test(
      n
    )
  ) {
    const saludo = pick([
      'Namasté, querido aspirante espiritual 🌺\n\nQué alegría coincidir en este espacio. ¿Cómo vibra tu energía hoy y en qué te puedo acompañar?',
      'Mis pranams.\n\nBienvenido/a a este rincón de calma. Cuéntame, ¿qué trae tu corazón a esta conversación?',
      '¡Hola, buscador/a! Qué gusto saludarte.\n\nEstoy aquí para conversar, reflexionar o esclarecer lo que necesites. ¿En qué andamos trabajando hoy?',
      'Sat Nam.\n\nPaz y luz en tu camino. Toma una respiración profunda… ¿Qué ronda por tu mente?',
    ]);
    return {
      reply: saludo,
      links: [],
      options: ['quién eres', 'ayuda', 'vimana music'],
    };
  }

  // significado de la palabra vimana (término)
  if (
    /\b(que significa|qué significa|significado de|definicion de|definición de)\b/.test(n) &&
    /\bvimana\b/.test(n)
  ) {
    return {
      reply: `📖 **Vimana (término)**\n\n${id.vimana_termino || ''}`,
      links: [{ t: 'Sitio Vimana', u: 'https://vimana.rf.gd/' }],
      options: ['qué es vimana', 'proyecto vimana', 'vimana music', 'ayuda'],
    };
  }

  if (
    /\b(que es proyecto vimana|qué es proyecto vimana|proyecto vimana)\b/.test(n) ||
    (/\bproyecto\b/.test(n) && /\bvimana\b/.test(n))
  ) {
    return {
      reply: id.proyecto_vimana || '',
      links: [
        { t: 'Sitio Vimana', u: 'https://vimana.rf.gd/' },
        {
          t: 'Canal WhatsApp Vimana',
          u: 'https://whatsapp.com/channel/0029Vb7JnG2LtOj4YBb16905',
        },
      ],
      options: ['qué es vimana', 'vimana music', 'gita capítulo 1', 'ayuda'],
    };
  }

  if (
    /\b(que es vimana music|qué es vimana music|vimana music es)\b/.test(n) ||
    (/\bvimana music\b/.test(n) && /\b(que es|qué es|significado)\b/.test(n))
  ) {
    return {
      reply: id.vimana_music || '',
      links: [
        { t: 'Portal Vimana Music', u: 'https://vimana.rf.gd/' },
        { t: 'Catálogo música', u: 'https://vimana.rf.gd/VimanaMusic2.html' },
      ],
      options: ['radio online', 'vimana music', 'álbum ananda', 'ayuda'],
    };
  }

  // qué es vimana (proyecto/espacio) — no confundir con "vimana music" álbumes
  if (
    /^(que es vimana|qué es vimana|que es el vimana|qué es el vimana)$/.test(n) ||
    /\b(que es vimana|qué es vimana)\b/.test(n)
  ) {
    // si también dice music, ya capturado arriba
    if (/\bmusic\b/.test(n)) return null;
    return {
      reply: id.que_es_vimana || '',
      links: [
        { t: 'Sitio Vimana', u: 'https://vimana.rf.gd/' },
        {
          t: 'Canal WhatsApp',
          u: 'https://whatsapp.com/channel/0029Vb7JnG2LtOj4YBb16905',
        },
      ],
      options: ['proyecto vimana', 'vimana music', 'gita karma', 'ayuda'],
    };
  }

  return null;
}




/**
 * YOCO (You Only Catch Once): una sola ficha ganadora, la más específica.
 * Nunca preferir un término corto contenido en un nombre más largo.
 */
function expandTypos(s) {
  return s
    .split(/\s+/)
    .map((w) => TYPO_MAP[w] || w)
    .join(' ')
    .trim();
}

function scoreEntry(e, focus, n, tokens) {
  const term = norm(e.term);
  const aliases = norm(e.alias || '')
    .split(/[;,]/)
    .map((x) => x.trim())
    .filter(Boolean);

  const labels = [term, ...aliases];

  if (focus) {
    const f = expandTypos(focus);

    for (const lab of labels) {
      if (!lab) continue;
      if (f === lab) return 1000 + lab.length; // exacto
    }
    for (const lab of labels) {
      if (lab.length >= 5 && f.includes(lab)) return 500 + lab.length; // bloque completo
    }
    // todas las palabras del término están en el foco (orden libre)
    for (const lab of labels) {
      if (!lab.includes(' ')) continue;
      const parts = lab.split(/\s+/);
      if (parts.every((p) => f.split(/\s+/).includes(p) || f.includes(p))) {
        return 400 + lab.length;
      }
    }
    // foco "shirdi sai baba" vs term "sai baba" → NO (más corto / menos específico)
    for (const lab of labels) {
      if (!lab.includes(' ') && f !== lab) {
        // palabra suelta solo si el foco es exactamente esa palabra
        continue;
      }
    }
    return 0;
  }

  // sin "quien es": consulta directa del término
  let s = 0;
  const nn = expandTypos(n);
  for (const lab of labels) {
    if (nn === lab) s = Math.max(s, 1000 + lab.length);
    else if (tokens.length === 1 && tokens[0] === lab) s = Math.max(s, 900 + lab.length);
  }
  return s;
}

const FORCE_PERSONS = {
  prema: 'Prema',
  'prema sai': 'Prema Sai Baba',
  'prema sai baba': 'Prema Sai Baba',
  'quien es prema': 'Prema',
  'quién es prema': 'Prema',
};

function tryGlossary(pregunta) {
  const n = norm(pregunta);
  if (!n || n.length < 2) return null;
  // No interceptar maestros → módulo maestros (evita Krishna/Rama deidad vs personas)
  if (
    /ravi\s*shankar|ravishankar|sri\s*sri|ramakrishna|rama\s*krishna|paramahansa|paramahamsa|paramahanza|yogananda|sadhguru|sadh\s*guru|prabhupada|ramana\s*maharshi|maharshi|osho|sathya\s*sai|shirdi\s*sai|prema\s*sai|vivekananda|saint\s*germain/.test(
      n
    )
  ) {
    return null;
  }
  // "krishna" solo como deidad si NO viene con rama/paramahansa (maestro)
  if (/rama\s*krishna|ramakrishna/.test(n)) return null;

  // nombres espirituales prioritarios (no web spam)
  const forceKey = Object.keys(FORCE_PERSONS).find((k) => n === k || n.endsWith(' ' + k) || n.includes(k) && k.length >= 5);
  if (forceKey || /^quie[n]?\s+es\s+prema\b/.test(n) || n === 'prema' || /^que\s+es\s+prema\b/.test(n) || /^qué\s+es\s+prema\b/.test(n)) {
    const list0 = loadGlossary();
    const wantSai = /prema\s*sai/.test(n);
    const hit = list0.find((e) => {
      const t = norm(e.term);
      if (wantSai) return t.includes('prema sai') || t === 'prema sai baba';
      return t === 'prema';
    }) || list0.find((e) => norm(e.term) === 'prema' || norm(e.term).startsWith('prema'));
    if (hit) {
      let reply = `📖 **${hit.term}**`;
      if (hit.alias) reply += ` · _${hit.alias}_`;
      if (hit.category) reply += `\n_Categoría: ${hit.category}_`;
      reply += `\n\n${hit.definition}\n\n_Glosario Apsara Vimana._`;
      return { reply, links: [], options: [hit.term, 'ayuda'].slice(0, 4) };
    }
  }
  if (/\b(radio|album|álbum|capitulo|capítulo|clima|weather|gita)\b/.test(n)) return null;
  // no interceptar pedidos de escuchar música / jamendo
  if (/\b(escuchar|reproduce|reproducir|ponme|play|jamendo|instrumental|piano instrumental)\b/.test(n) &&
      /\b(musica|música|piano|ambient|jazz|cancion|canción)\b/.test(n)) return null;

  const list = loadGlossary();
  if (!list.length) return null;

  let focus = null;
  const fm = n.match(
    /^(?:quie[n]? es|quién es|quien fue|quién fue|que es|qué es|que significa|qué significa|definicion de|definición de)\s+(.+)$/
  );
  if (fm) {
    focus = expandTypos(
      norm(fm[1]).replace(/^(el|la|los|las|un|una)\s+/, '').trim()
    );
    // compuestos
    const j = focus.replace(/\s+/g, '');
    if (j === 'tulsidas' || focus === 'tulsi das') focus = 'tulsidas';
    if (focus === 'shirdi baba' || focus === 'shidi baba') focus = 'shirdi sai baba';
    if (focus === 'shiridi sai baba') focus = 'shirdi sai baba';
  }

  const tokens = n.split(/\s+/).filter((t) => t.length > 2);
  const ranked = list
    .map((e) => ({ e, s: scoreEntry(e, focus, n, tokens) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s);

  if (!ranked.length) return null;

  // YOCO: solo el primero
  const best = ranked[0].e;
  let reply = `📖 **${best.term}**`;
  if (best.alias) reply += ` · _${best.alias}_`;
  if (best.category) reply += `\n_Categoría: ${best.category}_`;
  reply += `\n\n${best.definition}`;
  reply += `\n\n_Glosario Apsara Vimana._`;

  return {
    reply,
    links: [],
    options: [best.term, 'ayuda'].slice(0, 4),
  };
}

function tryLocalKnowledge(pregunta) {
  const id = tryIdentity(pregunta);
  if (id) return id;
  return tryGlossary(pregunta);
}

module.exports = { tryLocalKnowledge, tryIdentity, tryGlossary, loadGlossary };
