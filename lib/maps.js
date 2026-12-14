/**
 * Mapas Leaflet/OSM + Waze
 * Geocoding: Open-Meteo (1º) → Nominatim → Photon
 * Solo entra por tryMaps / isMapQuery — no altera otras búsquedas.
 */
const fs = require('fs');
const path = require('path');

let cache = null;
function loadLugares() {
  if (cache) return cache;
  try {
    const p = path.join(__dirname, '..', 'data', 'lugares.json');
    cache = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (_) {
    cache = [];
  }
  return cache;
}

function norm(t) {
  return String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¿?¡!.,;:()[\]{}«»"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isMapQuery(n) {
  const x = norm(n);
  // Nunca mapas si piden clima / meteorología
  if (/\b(clima|temperatura|weather|pronostico|pronostico|lluvia|humedad)\b/.test(x)) {
    return false;
  }
  if (
    /\b(waze|mapa|mapas|ubicacion|coordenadas|donde queda|donde esta|donde se encuentra|muestrame el mapa|muestrame mapa|ver mapa|ver el mapa|ver en el mapa|openstreetmap|leaflet|geolocaliz)\b/.test(
      x
    )
  ) {
    return true;
  }
  if (/\b(como llegar|ruta a|navegar a|ubicame|ubica)\b/.test(x)) return true;
  return false;
}

function findLocalPlace(n) {
  const x = norm(n);
  const lugares = loadLugares();
  let best = null;
  let bestLen = 0;
  for (const L of lugares) {
    for (const nom of L.nombres || []) {
      const nn = norm(nom);
      if (nn && x.includes(nn) && nn.length >= bestLen) {
        best = L;
        bestLen = nn.length;
      }
    }
  }
  return best;
}

function extractSearchQuery(raw) {
  let x = String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¿?¡!]/g, ' ')
    .trim();

  const phrases = [
    'quiero un mapa de la ciudad de',
    'quiero el mapa de la ciudad de',
    'quiero mapa de la ciudad de',
    'quiero ver mapas de la ciudad de',
    'quiero ver el mapa de la ciudad de',
    'quiero ver mapa de la ciudad de',
    'quiero ver mapas de',
    'quiero ver el mapa de',
    'quiero ver mapa de',
    'quiero ver mapas',
    'quiero ver el mapa',
    'quiero ver mapa',
    'mapa de la ciudad de',
    'mapas de la ciudad de',
    'quiero un mapa de',
    'quiero el mapa de',
    'quiero mapa de',
    'quiero mapas de',
    'quisiera un mapa de',
    'necesito un mapa de',
    'busco el mapa de',
    'dame el mapa de',
    'muestrame el mapa de',
    'muestrame mapa de',
    'ver el mapa de',
    'ver mapas de',
    'ver mapa de',
    'ver mapas',
    'ver mapa',
    'ver el mapa',
    'mapa de',
    'mapas de',
    'ubicacion de',
    'coordenadas de',
    'donde queda',
    'donde esta',
    'donde se encuentra',
    'como llegar a',
    'ruta a',
    'navegar a',
    'como llegar',
    'por favor',
    'please',
  ];
  for (const ph of phrases) {
    const re = new RegExp('\\b' + ph.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi');
    x = x.replace(re, ' ');
  }

  x = x
    .replace(/\b(centroamerica|centro america|america central|latinoamerica|latino america)\b/gi, ' ')
    .replace(/\b(waze|openstreetmap|leaflet|interactivo)\b/gi, ' ')
    .replace(/\b(quiero|quisiera|necesito|busco|dame|muestrame|mostrar|ver|ves|veras)\b/gi, ' ')
    .replace(/\b(un|una|el|los|las)\s+(mapa|mapas)\b/gi, ' ')
    .replace(/\b(mapa|mapas)\b/gi, ' ')
    .replace(/^\s*la ciudad de\s+/i, '')
    .replace(/^\s*ciudad de\s+/i, '')
    .replace(/^\s*ciudad\s+/i, '')
    .replace(/[,;:]+/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .trim();

  return x;
}

function wazeLinks(lat, lon) {
  return [
    {
      t: 'Abrir en Waze (app / navegación)',
      u: `https://waze.com/ul?ll=${lat}%2C${lon}&navigate=yes`,
      kind: 'waze',
    },
    {
      t: 'Waze Live Map (web)',
      u: `https://www.waze.com/es/live-map/directions?to=ll.${lat}%2C${lon}`,
      kind: 'waze',
    },
  ];
}

function detectCountryCode(q) {
  const n = norm(q);
  if (/\bsalvador\b/.test(n)) return 'SV';
  if (/\bmexico\b/.test(n)) return 'MX';
  if (/\bindia\b/.test(n)) return 'IN';
  if (/\bargentina\b/.test(n)) return 'AR';
  if (/\bespana\b|\bspain\b/.test(n)) return 'ES';
  if (/\bguatemala\b/.test(n)) return 'GT';
  if (/\bhonduras\b/.test(n)) return 'HN';
  if (/\bnicaragua\b/.test(n)) return 'NI';
  if (/\bcosta rica\b/.test(n)) return 'CR';
  if (/\bpanama\b/.test(n)) return 'PA';
  if (/\bcolombia\b/.test(n)) return 'CO';
  if (/\bperu\b/.test(n)) return 'PE';
  if (/\bchile\b/.test(n)) return 'CL';
  if (/\bfrancia\b|\bfrance\b/.test(n)) return 'FR';
  if (/\bestados unidos\b|\busa\b|\bunited states\b/.test(n)) return 'US';
  return '';
}

/** Nombre limpio para APIs: sin país al final si se pasa country aparte */
function placeNameOnly(q) {
  let x = String(q || '').trim();
  x = x
    .replace(/,?\s*el\s+salvador\s*$/i, '')
    .replace(/,?\s*mexico\s*$/i, '')
    .replace(/,?\s*méxico\s*$/i, '')
    .replace(/,?\s*india\s*$/i, '')
    .replace(/,?\s*argentina\s*$/i, '')
    .replace(/,?\s*españa\s*$/i, '')
    .replace(/,?\s*espana\s*$/i, '')
    .replace(/,?\s*francia\s*$/i, '')
    .replace(/,?\s*guatemala\s*$/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .trim();
  return x || String(q || '').trim();
}

function queryVariants(q) {
  const base = String(q || '').trim().replace(/\s+/g, ' ');
  if (!base) return [];
  const variants = [base];
  const n = norm(base);
  const only = placeNameOnly(base);
  if (only && only !== base) variants.push(only);

  if (/\blibertad\b/.test(n)) {
    variants.unshift('La Libertad');
    if (/\bsalvador\b/.test(n)) variants.unshift('La Libertad, El Salvador');
  }
  if (/\bsan miguel\b/.test(n)) variants.unshift('San Miguel');
  if (/\bsanta ana\b/.test(n)) variants.unshift('Santa Ana');
  if (/\bsan salvador\b/.test(n)) variants.unshift('San Salvador');
  if (/\bputtaparthi\b|\bputaparthi\b/.test(n)) variants.unshift('Puttaparthi');
  if (/\bantigua\b/.test(n) && /\bguatemala\b/.test(n)) {
    variants.unshift('Antigua Guatemala');
    variants.unshift('Antigua Guatemala, Guatemala');
  }
  if (/\bantigua\b/.test(n) && !/\bguatemala\b/.test(n)) {
    variants.push('Antigua Guatemala');
  }

  return [...new Set(variants.filter((v) => v && v.length >= 2))];
}

async function openMeteoGeocode(q, countryCode) {
  const name = placeNameOnly(q) || q;
  let url =
    'https://geocoding-api.open-meteo.com/v1/search?count=8&language=es&format=json&name=' +
    encodeURIComponent(name);
  if (countryCode) url += '&countryCode=' + encodeURIComponent(countryCode);

  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'ApsaraVimana-Chat/1.0' },
    });
    clearTimeout(to);
    if (!res.ok) return null;
    const data = await res.json();
    const results = data && data.results;
    if (!Array.isArray(results) || !results.length) {
      // reintento sin countryCode
      if (countryCode) return openMeteoGeocode(q, '');
      return null;
    }

    let hit = results[0];
    if (countryCode) {
      const pref = results.find((r) => String(r.country_code || '').toUpperCase() === countryCode);
      if (pref) hit = pref;
    } else if (/\bsalvador\b/i.test(q)) {
      const sv = results.find((r) => String(r.country_code || '').toUpperCase() === 'SV');
      if (sv) hit = sv;
    }

    if (hit.latitude == null || hit.longitude == null) return null;
    const titulo = [hit.name, hit.admin1, hit.country].filter(Boolean).join(', ');
    return {
      lat: Number(hit.latitude),
      lon: Number(hit.longitude),
      titulo: titulo || name,
      zoom: hit.feature_code === 'PPLC' ? 11 : 13,
    };
  } catch (_) {
    clearTimeout(to);
    return null;
  }
}

async function nominatimOnce(q, countrycodes) {
  let url =
    'https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=5&q=' +
    encodeURIComponent(q);
  if (countrycodes) url += '&countrycodes=' + encodeURIComponent(String(countrycodes).toLowerCase());
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        Accept: 'application/json',
        'Accept-Language': 'es,en',
        'User-Agent': 'ApsaraVimana-Chat/1.0 (https://github.com/Apsara-Vimana/Vimana_Busqueda_Chat)',
      },
    });
    clearTimeout(to);
    if (!res.ok) return null;
    const text = await res.text();
    if (!text || text[0] === '<') return null;
    let data;
    try {
      data = JSON.parse(text);
    } catch (_) {
      return null;
    }
    if (!Array.isArray(data) || !data[0]) return null;
    const hit = data[0];
    return {
      lat: parseFloat(hit.lat),
      lon: parseFloat(hit.lon),
      titulo: hit.display_name ? String(hit.display_name).slice(0, 160) : q,
      zoom: 12,
    };
  } catch (_) {
    clearTimeout(to);
    return null;
  }
}

async function photonGeocode(q) {
  const url = 'https://photon.komoot.io/api/?limit=5&lang=es&q=' + encodeURIComponent(q);
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'ApsaraVimana-Chat/1.0' },
    });
    clearTimeout(to);
    if (!res.ok) return null;
    const data = await res.json();
    const feats = (data && data.features) || [];
    if (!feats.length) return null;
    let f = feats[0];
    if (/\bsalvador\b/i.test(q)) {
      const sv = feats.find((x) => /salvador/i.test(String((x.properties || {}).country || '')));
      if (sv) f = sv;
    }
    const c = f.geometry && f.geometry.coordinates;
    if (!c || c.length < 2) return null;
    const p = f.properties || {};
    const titulo = [p.name, p.city, p.state, p.country].filter(Boolean).join(', ') || q;
    return { lat: c[1], lon: c[0], titulo: String(titulo).slice(0, 160), zoom: 12 };
  } catch (_) {
    clearTimeout(to);
    return null;
  }
}

async function geocodeNominatim(rawQuery) {
  const q0 = extractSearchQuery(rawQuery);
  if (!q0 || q0.length < 2) return null;
  const variants = queryVariants(q0);
  const cc = detectCountryCode(q0);

  // 1) Open-Meteo (estable, sin API key)
  for (const v of variants) {
    const hit = await openMeteoGeocode(v, cc);
    if (hit && Number.isFinite(hit.lat) && Number.isFinite(hit.lon)) return hit;
  }

  // 2) Nominatim
  for (const v of variants) {
    const hit = await nominatimOnce(v, cc ? cc.toLowerCase() : '');
    if (hit && Number.isFinite(hit.lat) && Number.isFinite(hit.lon)) return hit;
    if (cc) {
      const hit2 = await nominatimOnce(v, '');
      if (hit2 && Number.isFinite(hit2.lat) && Number.isFinite(hit2.lon)) return hit2;
    }
  }

  // 3) Photon
  for (const v of variants.slice(0, 4)) {
    const hit = await photonGeocode(v);
    if (hit && Number.isFinite(hit.lat) && Number.isFinite(hit.lon)) return hit;
  }
  return null;
}

async function tryMaps(pregunta) {
  const n = norm(pregunta);
  // Solo intención de mapa/Waze. Un nombre de ciudad solo (ej. con "clima en …") NO abre mapas.
  if (!isMapQuery(n)) return null;
  const wantsMap = isMapQuery(n);
  const local = findLocalPlace(n);
  let place = null;

  if (local && wantsMap) {
    const q0 = extractSearchQuery(pregunta);
    const localNames = (local.nombres || []).map(norm);
    const qn = norm(q0);
    const strong = localNames.some((nn) => qn === nn || qn.includes(nn) || nn.includes(qn));
    if (strong) place = local;
  } else if (local && !wantsMap) {
    place = local;
  }

  if (!place) {
    const q = extractSearchQuery(pregunta);
    if (!q || q.length < 2) {
      return {
        reply:
          'Indica el lugar: por ejemplo *mapa de La Libertad, El Salvador*, *mapa de Madrid* o *mapa de Tokyo*.',
        links: [],
        options: ['mapa de La Libertad El Salvador', 'mapa de Madrid', 'mapa de Puttaparthi', 'ayuda'],
      };
    }
    place = await geocodeNominatim(pregunta);
  }

  if (!place || !Number.isFinite(place.lat) || !Number.isFinite(place.lon)) {
    return {
      reply:
        'No pude ubicar ese lugar ahora. Prueba ciudad y país:\n' +
        '• mapa de La Libertad, El Salvador\n' +
        '• mapa de Santa Ana, El Salvador\n' +
        '• mapa de Buenos Aires, Argentina\n' +
        '• mapa de París, Francia',
      links: [],
      options: [
        'mapa de La Libertad El Salvador',
        'mapa de Santa Ana El Salvador',
        'mapa de San Salvador',
        'ayuda',
      ],
    };
  }

  const zoom = place.zoom || 13;
  const title = place.titulo || extractSearchQuery(pregunta) || 'Ubicación';
  const note = place.nota || '';
  const markers = [{ lat: place.lat, lon: place.lon, label: title, note }];
  const links = wazeLinks(place.lat, place.lon);

  return {
    reply:
      '📍 **' +
      title +
      '**\n\n' +
      (note ? note + '\n\n' : '') +
      'Lat: ' +
      place.lat.toFixed(5) +
      ' · Lon: ' +
      place.lon.toFixed(5) +
      '\n\nToca un botón de **Waze** para abrir la ubicación o la ruta en la app / web.',
    links,
    options: ['mapa de Santa Ana El Salvador', 'mapa de Madrid', 'mapa de Tokyo', 'ayuda'],
  };
}

module.exports = { tryMaps, isMapQuery, loadLugares, geocodeNominatim, extractSearchQuery };
