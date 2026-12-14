/**
 * PAPERCRASH / FLY OR CRASH — platform/playgamaBridge.js
 * ============================================================
 * Adaptador aislado para Playgama Bridge SDK v2.
 *
 * Fuera de Playgama (Vercel, localhost, APK) todas las funciones son
 * no-ops seguros y `isPlaygamaMode()` devuelve `false`.
 *
 * Dentro de Playgama:
 *   · Inicializa `window.bridge.initialize()` antes de arrancar el juego.
 *   · Envía `game_ready`, `gameplay_started` y `gameplay_stopped`.
 *   · Sincroniza idioma (`es` / `en` / `br`), pausa y audio con la plataforma.
 *   · Expone wrappers de anuncios (`showInterstitial`, `showRewarded`, banner)
 *     otorgando premio estrictamente en estado `'rewarded'`.
 *   · Rutea el guardado principal a través de `bridge.storage`.
 * ============================================================
 */

const INIT_TIMEOUT_MS = 4500;
const AD_TIMEOUT_MS = 60000;

let initialized = false;
let gameReadySent = false;
let gameplayActive = false;

const audioListeners = new Set();
const pauseListeners = new Set();
const interstitialListeners = new Set();
const rewardedListeners = new Set();

/** ¿Estamos corriendo en el build de Playgama o dentro de un portal con Bridge? */
export function isPlaygamaMode() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.__PLAYGAMA_BUILD__ === true || window.bridge);
}

/** Devuelve el objeto global `window.bridge` si está cargado. */
export function getBridge() {
  if (typeof window === 'undefined') return null;
  return window.bridge ?? null;
}

/** Mapea códigos ISO de plataforma (`es`, `en`, `pt`, `pt-BR`, ...) a `es | en | br`. */
export function mapPlatformLang(rawLang) {
  const code = String(rawLang || '').trim().toLowerCase();
  if (code.startsWith('pt') || code === 'br') return 'br';
  if (code.startsWith('en')) return 'en';
  if (code.startsWith('es')) return 'es';
  return 'en';
}

/** Suscribe cambios de audio enviados por la plataforma (ej. anuncios o botón mute del portal). */
export function onPlaygamaAudioChange(fn) {
  audioListeners.add(fn);
  return () => audioListeners.delete(fn);
}

/** Suscribe cambios de pausa enviados por la plataforma (ej. anuncio o cambio de pestaña). */
export function onPlaygamaPauseChange(fn) {
  pauseListeners.add(fn);
  return () => pauseListeners.delete(fn);
}

/**
 * Inicializa Playgama Bridge antes de cargar el juego.
 * Nunca rechaza: si hay timeout o no hay SDK, permite continuar en modo seguro.
 *
 * @returns {Promise<{ active: boolean, language: string|null, isAudioEnabled: boolean, isPaused: boolean }>}
 */
export async function initPlaygamaBridge() {
  const bridge = getBridge();
  if (!bridge) {
    return { active: false, language: null, isAudioEnabled: true, isPaused: false };
  }

  if (!initialized) {
    try {
      await Promise.race([
        bridge.initialize(),
        new Promise((resolve) => setTimeout(resolve, INIT_TIMEOUT_MS)),
      ]);
    } catch (err) {
      console.warn('[playgama] error al inicializar bridge:', err?.message || err);
    }
    initialized = true;
    wireBridgeEvents(bridge);
  }

  const rawLang = bridge.platform?.language;
  const language = rawLang ? mapPlatformLang(rawLang) : null;
  const isAudioEnabled = bridge.platform?.isAudioEnabled !== false;
  const isPaused = bridge.platform?.isPaused === true;

  return { active: true, language, isAudioEnabled, isPaused };
}

/** Reporta progreso de carga (0..100) a Playgama Bridge. */
export function reportBridgeLoadingProgress(percent) {
  const bridge = getBridge();
  if (!bridge?.setGameLoadingProgress) return;
  try {
    bridge.setGameLoadingProgress(Math.max(0, Math.min(100, Math.round(percent))));
  } catch { /* noop */ }
}

function wireBridgeEvents(bridge) {
  if (bridge.platform?.on) {
    try {
      bridge.platform.on(bridge.EVENT_NAME?.PAUSE_STATE_CHANGED || 'pause_state_changed', (isPaused) => {
        for (const fn of pauseListeners) {
          try { fn(Boolean(isPaused)); } catch { /* noop */ }
        }
      });
    } catch { /* noop */ }

    try {
      bridge.platform.on(bridge.EVENT_NAME?.AUDIO_STATE_CHANGED || 'audio_state_changed', (isEnabled) => {
        for (const fn of audioListeners) {
          try { fn(Boolean(isEnabled)); } catch { /* noop */ }
        }
      });
    } catch { /* noop */ }

    try {
      bridge.platform.on(bridge.EVENT_NAME?.VISIBILITY_STATE_CHANGED || 'visibility_state_changed', (state) => {
        if (state === 'hidden') {
          for (const fn of pauseListeners) {
            try { fn(true); } catch { /* noop */ }
          }
        }
      });
    } catch { /* noop */ }
  }

  const adv = bridge.advertisement;
  if (adv?.on) {
    const interEv = bridge.EVENT_NAME?.INTERSTITIAL_STATE_CHANGED || 'interstitial_state_changed';
    const rewEv = bridge.EVENT_NAME?.REWARDED_STATE_CHANGED || 'rewarded_state_changed';

    try {
      adv.on(interEv, (state) => {
        for (const fn of interstitialListeners) {
          try { fn(state); } catch { /* noop */ }
        }
      });
    } catch { /* noop */ }

    try {
      adv.on(rewEv, (state) => {
        for (const fn of rewardedListeners) {
          try { fn(state); } catch { /* noop */ }
        }
      });
    } catch { /* noop */ }
  }
}

/** Notifica a la plataforma que la primera pantalla interactiva ya está lista. */
export function signalGameReady() {
  if (gameReadySent) return;
  const bridge = getBridge();
  if (!bridge?.platform?.sendMessage) return;
  gameReadySent = true;
  try {
    bridge.platform.sendMessage('game_ready');
  } catch (err) {
    console.warn('[playgama] sendMessage(game_ready) falló:', err?.message || err);
  }
}

/** Notifica inicio de gameplay activo (vuelo). */
export function signalGameplayStarted() {
  if (gameplayActive) return;
  const bridge = getBridge();
  if (!bridge?.platform?.sendMessage) return;
  gameplayActive = true;
  try {
    bridge.platform.sendMessage('gameplay_started');
  } catch { /* noop */ }
}

/** Notifica pausa o fin de gameplay activo (pausa, resultado, menú). */
export function signalGameplayStopped() {
  if (!gameplayActive) return;
  const bridge = getBridge();
  if (!bridge?.platform?.sendMessage) return;
  gameplayActive = false;
  try {
    bridge.platform.sendMessage('gameplay_stopped');
  } catch { /* noop */ }
}

/** Lee una clave guardada desde `bridge.storage` (en una sola llamada al arrancar). */
export async function loadBridgeSave(key) {
  const bridge = getBridge();
  if (!bridge?.storage?.get) return null;
  try {
    const res = await bridge.storage.get([key]);
    const raw = Array.isArray(res) ? res[0] : res?.[key];
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
}

/** Persiste una clave en `bridge.storage` de forma segura y no bloqueante. */
export async function saveBridgeData(key, value) {
  const bridge = getBridge();
  if (!bridge?.storage?.set) return false;
  try {
    const payload = typeof value === 'string' ? value : JSON.stringify(value);
    await bridge.storage.set(key, payload);
    return true;
  } catch {
    return false;
  }
}

/** Muestra un intersticial mediante Playgama Bridge y espera a su cierre o fallo. */
export function showBridgeInterstitial(placement) {
  const bridge = getBridge();
  const adv = bridge?.advertisement;
  if (!adv?.showInterstitial) {
    return Promise.resolve({ ok: false, error: 'unsupported' });
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      interstitialListeners.delete(onState);
      resolve(res);
    };

    const onState = (state) => {
      if (state === 'closed') finish({ ok: true });
      else if (state === 'failed') finish({ ok: false, error: 'ad_failed' });
    };

    const timer = setTimeout(() => finish({ ok: false, error: 'timeout' }), AD_TIMEOUT_MS);
    interstitialListeners.add(onState);

    try {
      adv.showInterstitial(placement);
    } catch (err) {
      finish({ ok: false, error: err?.message || 'ad_error' });
    }
  });
}

/**
 * Muestra un anuncio Rewarded mediante Playgama Bridge.
 * Otorga `rewarded: true` ÚNICAMENTE cuando el SDK emite el estado `'rewarded'`.
 */
export function showBridgeRewarded(placement) {
  const bridge = getBridge();
  const adv = bridge?.advertisement;
  if (!adv?.showRewarded) {
    return Promise.resolve({ ok: false, rewarded: false, error: 'unsupported' });
  }

  return new Promise((resolve) => {
    let settled = false;
    let earned = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rewardedListeners.delete(onState);
      resolve(res);
    };

    const onState = (state) => {
      if (state === 'rewarded') {
        earned = true;
      } else if (state === 'closed') {
        finish({ ok: earned, rewarded: earned });
      } else if (state === 'failed') {
        finish({ ok: false, rewarded: false, error: 'ad_failed' });
      }
    };

    const timer = setTimeout(() => finish({ ok: earned, rewarded: earned, error: earned ? undefined : 'timeout' }), AD_TIMEOUT_MS);
    rewardedListeners.add(onState);

    try {
      adv.showRewarded(placement);
    } catch (err) {
      finish({ ok: false, rewarded: false, error: err?.message || 'ad_error' });
    }
  });
}

/** Muestra banner si la plataforma lo soporta. */
export function showBridgeBanner(position = 'bottom', placement) {
  const adv = getBridge()?.advertisement;
  if (!adv?.isBannerSupported || !adv?.showBanner) return;
  try {
    adv.showBanner(position, placement);
  } catch { /* noop */ }
}

/** Oculta banner si la plataforma lo soporta. */
export function hideBridgeBanner() {
  const adv = getBridge()?.advertisement;
  if (!adv?.hideBanner) return;
  try {
    adv.hideBanner();
  } catch { /* noop */ }
}
