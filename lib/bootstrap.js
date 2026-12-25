/**
 * Arranque obligatorio: carga agentConfig + comprueba entorno.
 * Se ejecuta una vez al iniciar Node (server.js).
 * No escribe en disco efímero de Render: solo memoria + logs.
 */
'use strict';

const config = require('./agentConfig');

let state = {
  ready: false,
  version: config.VERSION,
  env: {},
  errors: [],
  warnings: [],
  startedAt: null,
};

function checkEnv() {
  const env = {
    OPENROUTER_API_KEY: Boolean((process.env.OPENROUTER_API_KEY || '').trim()),
    OPENROUTER_MODEL: (process.env.OPENROUTER_MODEL || '').trim() || '(default from agentConfig)',
    SEARXNG_URL: (process.env.SEARXNG_URL || '').trim() || null,
    DATABASE_URL: Boolean((process.env.DATABASE_URL || '').trim()),
    JAMENDO_CLIENT_ID: Boolean((process.env.JAMENDO_CLIENT_ID || '').trim()),
    USER_KEYS: Boolean((process.env.USER_KEYS || '').trim()),
    INSTANCE_POOL: (process.env.INSTANCE_POOL || process.env.INSTANCE_POOL_A || 'A').trim(),
    PORT: process.env.PORT || '10000',
  };
  const errors = [];
  const warnings = [];

  if (!env.OPENROUTER_API_KEY) {
    warnings.push('OPENROUTER_API_KEY ausente → IA desactivada (resto del motor sigue)');
  }
  if (!env.SEARXNG_URL) {
    warnings.push('SEARXNG_URL ausente → metabuscador limitado');
  }
  if (!env.DATABASE_URL) {
    warnings.push('DATABASE_URL ausente → Neon no guarda historial (opcional)');
  }

  return { env, errors, warnings };
}

function boot() {
  const { env, errors, warnings } = checkEnv();
  state = {
    ready: errors.length === 0,
    version: config.VERSION,
    config: config.snapshot(),
    env,
    errors,
    warnings,
    startedAt: new Date().toISOString(),
  };

  console.log('────────────────────────────────────────');
  console.log('Apsara bootstrap', state.version);
  console.log('LLM models:', (config.LLM.models || []).join(' → '));
  console.log('OPENROUTER:', env.OPENROUTER_API_KEY ? 'key set' : 'no key');
  console.log('SEARXNG_URL:', env.SEARXNG_URL || '(missing)');
  console.log('INSTANCE_POOL:', env.INSTANCE_POOL);
  if (warnings.length) warnings.forEach((w) => console.warn('[bootstrap]', w));
  if (errors.length) errors.forEach((e) => console.error('[bootstrap]', e));
  console.log('Config cargada en memoria (persistente vía GitHub).');
  console.log('────────────────────────────────────────');

  return state;
}

function getStatus() {
  return {
    ok: state.ready || state.errors.length === 0,
    service: 'apsara-vimana',
    ...state,
  };
}

module.exports = { boot, getStatus, config };
