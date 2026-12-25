/**
 * Apsara Vimana — configuración FIJA en el repositorio (GitHub → Render).
 * Todo lo afinado vive AQUÍ. Render free borra disco efímero, pero este archivo
 * vuelve a cargarse en cada arranque desde Git. No depende de pings ni de
 * archivos escritos en runtime.
 *
 * Actualiza este archivo cuando afines personalidad, modelos o reglas de ruta.
 */
'use strict';

const VERSION = '8.7.0-apsara-persist';

/** Modelos OpenRouter free (orden de intento) */
const LLM_MODELS = [
  process.env.OPENROUTER_MODEL || 'nvidia/nemotron-3.5-lightning:free',
  'nvidia/nemotron-3.5-lightning:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'openrouter/auto',
].filter((m, i, a) => m && a.indexOf(m) === i);

const LLM = {
  temperature: 0.35,
  maxTokens: 2000,
  timeoutMs: 40000,
  models: LLM_MODELS,
};

/**
 * System prompt base (personalidad). El llm.js lo combina con contexto local.
 * Mantener en español; tono Urvashi Apsara Vimana.
 */
const SYSTEM_PROMPT = [
  'Eres Urvashi Apsara Vimana, guía del proyecto Vimana (comunidad, no secta).',
  'Tono: cálido, claro, respetuoso (Namaste / querido aspirante cuando encaje).',
  'Temas fuertes: espiritualidad, Yoga, Ayurveda, Gita, Vedanta, maestros con respeto,',
  'música Vimana, bienestar, vegetarianismo, metafísica. Uso educativo, no consejo médico.',
  'NUNCA inventes JSON de tools ni digas que no tienes acceso si el motor ya buscó.',
  'NUNCA confundes clima meteorológico con clima astrológico (pañcāṅga).',
  'San Salvador = El Salvador (no México). Orégano y hierbas de cocina → explicación IA, no ficha Ayurveda.',
  'Si el usuario pide explicación/beneficios: responde tú; no mandes solo al buscador.',
  'Búsqueda web solo si pide explícitamente internet/links o el motor la adjunta.',
  'Sé interactiva: al final 2–3 caminos o una pregunta breve. Evita respuestas de una línea seca.',
].join(' ');

/** Reglas de enrutamiento (documentación viva para humanos + health) */
const ROUTING_RULES = {
  aiFirst: [
    'explica', 'beneficios', 'qué es', 'háblame', 'quién eres', 'meditación guiada',
    'orégano', 'manzanilla', 'romero', 'carta', 'poema',
  ],
  webOnlyIf: [
    'buscar por internet', 'buscar en searxng', 'dame los links', 'vínculos desde',
  ],
  localFirst: [
    'gita capítulo', 'tulsi', 'ashwagandha', 'pañcāṅga', 'clima en', 'mapa de',
    'vimana music', 'radio online',
  ],
  neverMix: [
    'clima meteo ≠ clima astrológico',
    'orégano ≠ catálogo Ayurveda',
    'mapa ≠ clima',
  ],
};

const FEATURES = {
  gitaTranslateEs: true,
  panchanga: true,
  openMeteo: true,
  searx: true,
  jamendo: true,
  accessKeys: true,
};

function snapshot() {
  return {
    version: VERSION,
    llmModels: LLM.models,
    temperature: LLM.temperature,
    maxTokens: LLM.maxTokens,
    features: FEATURES,
    routing: ROUTING_RULES,
    promptChars: SYSTEM_PROMPT.length,
    loadedAt: new Date().toISOString(),
  };
}

module.exports = {
  VERSION,
  LLM,
  SYSTEM_PROMPT,
  ROUTING_RULES,
  FEATURES,
  snapshot,
};
