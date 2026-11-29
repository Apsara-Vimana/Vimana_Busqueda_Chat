/**
 * Feng Shui — consejos educativos locales (sin API de pago).
 * Inspirado en estructuras de respuesta tipo fortalezas/debilidades/consejo,
 * sin depender del repo React fengshui.ai en Render.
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

function tryFengShui(pregunta) {
  const n = norm(pregunta);
  if (!n) return null;
  if (!/\bfeng\s*shui\b|\bfengshui\b|\bbagua\b|\bchi\b|\bqi\b|\bespacio sagrado del hogar\b/.test(n) &&
      !(/\bhogar\b|\bcasa\b|\bdormitorio\b|\bentrada\b/.test(n) && /\benergia\b|\benergía\b|\barmonia\b|\barmonía\b/.test(n))) {
    return null;
  }
  const data = load();
  if (!data) return null;

  // consejo rápido por tema
  for (const c of data.consejos_rapidos || []) {
    if (n.includes(norm(c.tema))) {
      return {
        reply:
          `🏡 **Feng Shui** · ${c.tema}\n\n${c.texto}\n\n` +
          `_Orientación educativa. Puedes pedir *bagua* o *feng shui dormitorio*._`,
        options: ['feng shui entrada', 'feng shui dormitorio', 'bagua', 'ayuda'],
      };
    }
  }

  if (/\bbagua\b|\bmapa\b|\bnueve areas\b|\bnueve áreas\b/.test(n)) {
    let reply = `🏡 **Bagua (resumen educativo)**\n\n`;
    (data.bagua || []).forEach((b) => {
      reply += `• **${b.area}** (${b.direccion}, ${b.elemento})\n  ${b.consejo}\n\n`;
    });
    reply += `_${data.aviso || ''}_`;
    return { reply, options: ['feng shui entrada', 'feng shui dormitorio', 'ayuda'] };
  }

  // general
  let reply =
    `🏡 **Feng Shui**\n\n` +
    `Tradición de armonizar el espacio para que el *qi* (energía vital) circule con claridad.\n\n` +
    `**Principios prácticos**\n` +
    `• Entrada libre y luminosa\n` +
    `• Orden antes que decoración\n` +
    `• Equilibrio de los cinco elementos (madera, fuego, tierra, metal, agua)\n` +
    `• Dormitorio como refugio: calma, sin pantallas de frente a la cama\n\n` +
    `Pide un área concreta: *entrada*, *dormitorio*, *cocina*, *bagua*.\n\n` +
    `_${data.aviso || ''}_`;
  return {
    reply,
    options: ['bagua', 'feng shui entrada', 'feng shui dormitorio', 'ayuda'],
  };
}

module.exports = { tryFengShui };
