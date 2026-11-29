/**
 * Feng Shui — local breve + diagrama SVG.
 * Preguntas profundas (filosofía, "háblame más") → null (las responde la IA).
 * Imágenes por internet → DuckDuckGo / Bing / Pinterest (sin Google).
 */
const fs = require('fs');
const path = require('path');

function norm(t) {
  return String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function load() {
  try {
    return JSON.parse(
      fs.readFileSync(path.join(__dirname, '..', 'data', 'fengshui.json'), 'utf8')
    );
  } catch {
    return null;
  }
}

const BAGUA_IMAGE = '/imagenes/fengshui-bagua.svg';
const BAGUA_EXT = {
  t: 'Bagua (referencia Wikimedia)',
  u: 'https://commons.wikimedia.org/wiki/File:Bagua-name-earlier-B&W-simple.svg',
};

function isFengShuiTopic(n) {
  return (
    /\bfeng\s*shui\b|\bfengshui\b|\bbagua\b|\bbagua\b/.test(n) ||
    (/\bhogar\b|\bcasa\b|\bdormitorio\b|\bentrada\b/.test(n) &&
      /\benergia\b|\benergía\b|\barmonia\b|\barmonía\b|\bespacio\b|\bqi\b/.test(n))
  );
}

function wantsDeep(n) {
  return (
    /\b(filosofia|filosofía|historia|origen|principios|fundamento|hablame|háblame|cuentame|cuéntame|explica|explícame|profund|amplia|amplía|mas sobre|más sobre|quiero saber mas|quiero saber más|como funciona|cómo funciona|por que|por qué|ensename|enséñame)\b/.test(
      n
    ) || (/\b(mas|más)\b/.test(n) && /\b(feng|bagua|tema)\b/.test(n))
  );
}

function wantsLocalDiagram(n) {
  return (
    /\bimagen bagua\b|\besquema bagua\b|\bdiagrama bagua\b|\bmapa bagua\b/.test(n) ||
    (/^(muestrame|muéstrame|mostrar)\s+(una\s+)?(imagen|foto|esquema|diagrama)(\s+de\s+ejemplo)?\s*$/.test(n))
  );
}

/** Búsqueda de fotos en la web (sin Google: solo páginas de resultados, no aporta galería útil en el chat) */
function wantsWebImages(n) {
  return (
    /\b(busca(r|me)?|buscame|encuentra|traeme|tráeme)\b/.test(n) &&
      /\b(imagen|imagenes|imágenes|foto|fotos)\b/.test(n)
  ) || /\b(imagenes|imágenes|fotos)\b.+\b(internet|web)\b/.test(n) ||
    /\b(internet|web)\b.+\b(imagen|imagenes|imágenes|foto)\b/.test(n) ||
    /\bbuscame imagenes\b|\bbusca imagenes\b|\bbusca una imagen\b/.test(n);
}

function webImagePack(topic) {
  const q = encodeURIComponent(topic || 'feng shui bagua home');
  const q2 = encodeURIComponent((topic || 'feng shui') + ' decoracion');
  return {
    reply:
      '🔍 **VIMANA — imágenes (sin Google)**\n\n' +
      'Enlaces que abren **galerías de fotos** (no solo un buscador genérico):\n\n' +
      '1. **DuckDuckGo Imágenes** (privacidad)\n' +
      `https://duckduckgo.com/?q=${q2}&iax=images&ia=images\n\n` +
      '2. **Bing Imágenes**\n' +
      `https://www.bing.com/images/search?q=${q}\n\n` +
      '3. **Pinterest** (inspiración)\n' +
      `https://www.pinterest.es/search/pins/?q=${q2}\n\n` +
      '4. **Wikimedia Commons** (uso educativo)\n' +
      `https://commons.wikimedia.org/w/index.php?search=${q}&title=Special:MediaSearch&type=image\n\n` +
      '_No usamos Google Imágenes aquí: suele abrir solo la caja de búsqueda y no aporta la foto en el chat._\n\n' +
      'Para el **mapa Bagua local** escribe: *imagen bagua*.',
    links: [
      { t: 'DuckDuckGo Imágenes', u: `https://duckduckgo.com/?q=${q2}&iax=images&ia=images` },
      { t: 'Bing Imágenes', u: `https://www.bing.com/images/search?q=${q}` },
      { t: 'Pinterest', u: `https://www.pinterest.es/search/pins/?q=${q2}` },
      { t: 'Wikimedia Commons', u: `https://commons.wikimedia.org/w/index.php?search=${q}&title=Special:MediaSearch&type=image` },
    ],
    options: ['imagen bagua', 'bagua', 'feng shui dormitorio', 'ayuda'],
  };
}

function contextForAi(data) {
  if (!data) return '';
  let s = 'Contexto Feng Shui (local):\n';
  (data.bagua || []).forEach((b) => {
    s += `- ${b.area} (${b.direccion}, ${b.elemento}): ${b.consejo}\n`;
  });
  (data.consejos_rapidos || []).forEach((c) => {
    s += `- ${c.tema}: ${c.texto}\n`;
  });
  s += data.aviso || '';
  return s;
}

/**
 * null = dejar que la IA amplíe (filosofía, "háblame más", etc.)
 */
function tryFengShui(pregunta) {
  const n = norm(pregunta);
  if (!n) return null;

  // Fotos por internet → sin Google
  if (wantsWebImages(n) && (isFengShuiTopic(n) || /\bfeng|bagua|casa|salon|sala|dormitorio\b/.test(n) || wantsWebImages(n))) {
    if (isFengShuiTopic(n) || /\bfeng|bagua\b/.test(n) || wantsWebImages(n)) {
      const topic = /\bdormitorio|bedroom\b/.test(n)
        ? 'feng shui bedroom layout'
        : /\bentrada|hall\b/.test(n)
          ? 'feng shui entrance hall'
          : /\bsala|salon|salón|living\b/.test(n)
            ? 'feng shui living room'
            : 'feng shui bagua home decor';
      // solo si parece feng o explícito imagen+feng/internet
      if (isFengShuiTopic(n) || /\bfeng|bagua\b/.test(n) || (wantsWebImages(n) && /\bfeng|bagua|decoracion hogar\b/.test(n))) {
        return webImagePack(topic);
      }
    }
  }

  if (wantsWebImages(n) && isFengShuiTopic(n)) {
    return webImagePack('feng shui bagua');
  }

  // Diagrama local (no repetir si pide "más imágenes por internet")
  if (wantsLocalDiagram(n) || (/\bimagen bagua\b/.test(n))) {
    return {
      reply:
        '🏡 **Bagua — ejemplo visual (local)**\n\n' +
        'Diagrama educativo (puerta abajo · zona **Kǎn / Carrera**).\n' +
        'Si quieres **más fotos reales** de casas y salas, escribe: *busca imágenes feng shui por internet*.',
      image: BAGUA_IMAGE,
      imageSize: 'hero',
      imageAlt: 'Diagrama Bagua Feng Shui',
      links: [BAGUA_EXT],
      options: ['busca imágenes feng shui por internet', 'bagua', 'feng shui dormitorio', 'ayuda'],
    };
  }

  if (!isFengShuiTopic(n) && !/\bbagua\b/.test(n)) return null;

  // Profundizar → IA
  if (wantsDeep(n)) {
    return {
      deferAi: true,
      localContext: contextForAi(load()),
      options: ['imagen bagua', 'bagua', 'feng shui dormitorio', 'busca imágenes feng shui por internet', 'ayuda'],
    };
  }

  const data = load();
  if (!data) return null;

  // Consejo corto solo si nombra un tema concreto (dormitorio, entrada…)
  for (const c of data.consejos_rapidos || []) {
    if (n.includes(norm(c.tema)) && n.length < 80) {
      return {
        reply:
          `🏡 **Feng Shui** · ${c.tema}\n\n${c.texto}\n\n` +
          `Si quieres **profundizar en la filosofía** o más detalle, escribe: *háblame de la filosofía del feng shui* o *más sobre ${c.tema}*.`,
        options: ['háblame de la filosofía del feng shui', 'imagen bagua', 'bagua', 'ayuda'],
      };
    }
  }

  if (/\bbagua\b/.test(n) && !wantsDeep(n) && n.length < 40) {
    let reply = `🏡 **Bagua (resumen)**\n\n`;
    (data.bagua || []).forEach((b) => {
      reply += `• **${b.area}** (${b.direccion}, ${b.elemento})\n  ${b.consejo}\n\n`;
    });
    reply += `Pide *imagen bagua* o *háblame de la filosofía del feng shui* para ampliar.\n\n_${data.aviso || ''}_`;
    return {
      reply,
      image: BAGUA_IMAGE,
      imageSize: 'hero',
      imageAlt: 'Diagrama Bagua',
      links: [BAGUA_EXT],
      options: ['háblame de la filosofía del feng shui', 'imagen bagua', 'ayuda'],
    };
  }

  // Consulta general "feng shui" / "háblame de feng shui" → IA con contexto
  return {
    deferAi: true,
    localContext: contextForAi(data),
    options: ['imagen bagua', 'bagua', 'feng shui dormitorio', 'busca imágenes feng shui por internet', 'ayuda'],
  };
}

module.exports = { tryFengShui, isFengShuiTopic: (q) => isFengShuiTopic(norm(q)) };
