/**
 * Feng Shui — consejos educativos + diagrama Bagua local (SVG).
 * No depende del repo React fengshui.ai; imagen servida desde public/.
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

/** Diagrama local + (opcional) referencias públicas de Wikimedia */
const BAGUA_IMAGE = '/imagenes/fengshui-bagua.svg';
const BAGUA_EXT = {
  t: 'Bagua (referencia Wikimedia)',
  u: 'https://commons.wikimedia.org/wiki/File:Bagua-name-earlier-B&W-simple.svg',
};

function isFengShuiTopic(n) {
  return (
    /\bfeng\s*shui\b|\bfengshui\b|\bbagua\b|\bbāguà\b|\bgua\b/.test(n) ||
    (/\bhogar\b|\bcasa\b|\bdormitorio\b|\bentrada\b|\bplanta baja\b/.test(n) &&
      /\benergia\b|\benergía\b|\barmonia\b|\barmonía\b|\bespacio\b/.test(n))
  );
}

function wantsImage(n) {
  return (
    /\b(imagen|foto|dibujo|esquema|diagrama|mapa visual|muestrame|muéstrame|mostrar|ver imagen|ejemplo visual|grafico|gráfico)\b/.test(
      n
    ) || /\bejemplo\b/.test(n) && /\b(bagua|feng)\b/.test(n)
  );
}

function tryFengShui(pregunta) {
  const n = norm(pregunta);
  if (!n) return null;

  // Continuación: "muestrame una imagen" tras hablar de bagua
  const imgOnly =
    wantsImage(n) &&
    (isFengShuiTopic(n) ||
      /^(muestrame|muéstrame|mostrar|ver)?\s*(una\s+)?(imagen|foto|esquema|diagrama|ejemplo)(\s+de\s+ejemplo)?\s*$/.test(
        n
      ) ||
      /imagen de ejemplo|ejemplo de bagua|esquema bagua|diagrama bagua/.test(n));

  if (imgOnly || (wantsImage(n) && isFengShuiTopic(n))) {
    return {
      reply:
        '🏡 **Bagua — ejemplo visual**\n\n' +
        'Diagrama educativo (puerta alineada abajo, zona **Kǎn / Carrera**).\n' +
        'Los colores orientan el elemento de cada área; úsalo sobre tu planta a mano alzada.\n\n' +
        '_Esquema local Vimana. También puedes abrir una referencia pública abajo._',
      image: BAGUA_IMAGE,
      imageSize: 'hero',
      imageAlt: 'Diagrama Bagua Feng Shui',
      links: [BAGUA_EXT],
      options: ['bagua', 'feng shui dormitorio', 'feng shui entrada', 'ayuda'],
    };
  }

  if (!isFengShuiTopic(n) && !/\bbagua\b/.test(n)) return null;

  const data = load();
  if (!data) return null;

  for (const c of data.consejos_rapidos || []) {
    if (n.includes(norm(c.tema))) {
      return {
        reply:
          `🏡 **Feng Shui** · ${c.tema}\n\n${c.texto}\n\n` +
          `_Orientación educativa. Pide *imagen bagua* para ver el mapa._`,
        options: ['imagen bagua', 'bagua', 'feng shui dormitorio', 'ayuda'],
      };
    }
  }

  if (/\bbagua\b|\bmapa\b|\bnueve areas\b|\bnueve áreas\b|\b8 areas\b|\bocho areas\b/.test(n)) {
    let reply = `🏡 **Bagua (resumen educativo)**\n\n`;
    (data.bagua || []).forEach((b) => {
      reply += `• **${b.area}** (${b.direccion}, ${b.elemento})\n  ${b.consejo}\n\n`;
    });
    reply += `Pide **imagen bagua** para ver el esquema en pantalla.\n\n_${data.aviso || ''}_`;
    return {
      reply,
      image: BAGUA_IMAGE,
      imageSize: 'hero',
      imageAlt: 'Diagrama Bagua',
      links: [BAGUA_EXT],
      options: ['imagen bagua', 'feng shui entrada', 'feng shui dormitorio', 'ayuda'],
    };
  }

  let reply =
    `🏡 **Feng Shui**\n\n` +
    `Tradición de armonizar el espacio para que el *qi* circule con claridad.\n\n` +
    `**Principios prácticos**\n` +
    `• Entrada libre y luminosa\n` +
    `• Orden antes que decoración\n` +
    `• Equilibrio de los cinco elementos\n` +
    `• Dormitorio como refugio\n\n` +
    `Pide *bagua*, *imagen bagua*, *entrada* o *dormitorio*.\n\n` +
    `_${data.aviso || ''}_`;
  return {
    reply,
    options: ['bagua', 'imagen bagua', 'feng shui dormitorio', 'ayuda'],
  };
}

module.exports = { tryFengShui };
