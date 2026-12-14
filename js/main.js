/**
 * PAPERCRASH — main.js
 * ============================================================
 * Punto de entrada. Arranca el juego con validaciones previas y un
 * arranque a prueba de fallos.
 *
 * Este archivo NO tenía que ser un módulo ES para funcionar: se eligió
 * `type="module"` a propósito. Sus ventajas frente a los scripts globales
 * del código original:
 *   · `import` explícito → el grafo de dependencias lo resuelve el
 *     navegador y no hay variables globales compartidas por accidente.
 *   · los módulos son deferred → el DOM ya existe al evaluarse, así que
 *     no hace falta envolver todo en `DOMContentLoaded`.
 *   · ámbito propio por archivo → dos módulos no pueden pisarse un
 *     `const`/`function` con el mismo nombre (era un riesgo real con un
 *     único game.js de 1600 líneas).
 *   · errores de import reportados con el archivo exacto.
 *
 * Contrapartida asumida: los módulos ES requieren `http://` y no
 * funcionan abriendo el archivo con `file://` (el navegador bloquea los
 * imports por CORS). Ver README.md para cómo servir el proyecto.
 * ============================================================
 */
import { Game, reportBootError } from './game/Game.js';
import { BUILD } from './core/version.js';
import { setLang } from './core/i18n.js';
import { findMissingRequiredDom, showBootError } from './ui/dom.js';
import {
  initPlaygamaBridge,
  isPlaygamaMode,
  reportBridgeLoadingProgress,
  signalGameReady,
} from './platform/playgamaBridge.js';

/** Espera a que el CDN de Three.js esté disponible (o falla con aviso). */
function waitForThree(timeoutMs = 8000) {
  if (window.THREE) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      if (window.THREE) return resolve();
      if (Date.now() - started > timeoutMs) {
        return reject(new Error('THREE no se cargó (¿bloqueaste el CDN o estás sin conexión?)'));
      }
      setTimeout(tick, 50);
    };
    tick();
  });
}

function initPreloader() {
  const wrap = document.getElementById('boot-preloader');
  const lbl = document.getElementById('preloader-label');
  const pctEl = document.getElementById('preloader-pct');

  let lang = 'es';
  try {
    lang = localStorage.getItem('papercrash.lang.v1') || 'es';
  } catch { /* noop */ }
  const labels = { es: 'Cargando', en: 'Loading', br: 'Carregando' };
  if (lbl) lbl.textContent = labels[lang] || labels.es;

  let currentPct = 4;
  let targetPct = 18;
  let rafId = null;

  const paint = () => {
    currentPct += (targetPct - currentPct) * 0.16;
    if (targetPct - currentPct < 0.4) currentPct = targetPct;
    if (pctEl) pctEl.textContent = `${Math.round(currentPct)}%`;
    if (currentPct < 100 || targetPct < 100) {
      rafId = requestAnimationFrame(paint);
    } else {
      rafId = null;
    }
  };
  rafId = requestAnimationFrame(paint);

  let bridgeReady = false;

  return {
    setBridgeReady() {
      bridgeReady = true;
    },
    setTarget(v) {
      targetPct = Math.max(targetPct, Math.min(100, v));
      if (bridgeReady) reportBridgeLoadingProgress(targetPct);
    },
    async finish() {
      targetPct = 100;
      if (bridgeReady) reportBridgeLoadingProgress(100);
      await Promise.race([
        new Promise((resolve) => {
          const waitComplete = () => {
            if (currentPct >= 99.5) {
              if (pctEl) pctEl.textContent = '100%';
              resolve();
              return;
            }
            requestAnimationFrame(waitComplete);
          };
          waitComplete();
        }),
        new Promise((resolve) => setTimeout(resolve, 650)),
      ]);
      if (pctEl) pctEl.textContent = '100%';
      await new Promise((r) => setTimeout(r, 120));
      document.body.classList.remove('is-booting');
      if (wrap) {
        wrap.classList.add('is-done');
        setTimeout(() => wrap.classList.add('hidden'), 300);
      }
      if (rafId) cancelAnimationFrame(rafId);
    },
    dismissImmediate() {
      if (rafId) cancelAnimationFrame(rafId);
      document.body.classList.remove('is-booting');
      wrap?.classList.add('hidden');
    },
  };
}

function boot() {
  const preloader = initPreloader();

  /*
   * La versión del build, abajo a la izquierda.
   *
   * Sirve para confirmar que el teléfono corre la última versión y no una
   * cacheada por el service worker: si el número no cambió, no se recargó.
   */
  const etiqueta = document.getElementById('build-version');
  if (etiqueta) etiqueta.textContent = `v. ${BUILD}`;

  // 1) ¿Está el DOM que la UI necesita?
  const missing = findMissingRequiredDom();
  if (missing.length) {
    preloader.dismissImmediate();
    showBootError(
      `Faltan elementos en index.html: ${missing.join(', ')}`,
      'Revisá que los nodos con data-required sigan presentes.',
    );
    return;
  }

  preloader.setTarget(32);

  // 2) Inicializar Playgama Bridge (si aplica) y verificar librería 3D.
  Promise.all([initPlaygamaBridge(), waitForThree()])
    .then(async ([bridgeState]) => {
      if (bridgeState?.active) {
        preloader.setBridgeReady();
        if (bridgeState.language) setLang(bridgeState.language);
      }
      preloader.setTarget(62);
      // 3) Arrancar. Cualquier fallo se muestra en pantalla en vez de
      //    dejar una pantalla negra muda.
      const game = new Game();
      // Expuesto para depurar desde la consola; el juego no depende de esto.
      window.__papercrash = game;
      window.__escena = () => game.estadoEscena();

      preloader.setTarget(84);
      const readyPromise = game.start(bridgeState);
      await readyPromise;
      await preloader.finish();
      signalGameReady();
    })
    .catch((err) => {
      preloader.dismissImmediate();
      reportBootError(err);
    });
}

// Los módulos ES son deferred, así que el DOM ya está listo. Aun así se
// contempla el caso de que el script se cargue antes por algún bundler.
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}

/*
 * ── Service worker: hace instalable la app y la deja andar sin conexión ──
 *
 * Se registra AL FINAL, después de arrancar el juego. Al revés, la descarga del
 * caché competiría con la carga de los módulos y la primera pantalla tardaría
 * más: el service worker es una mejora, no un requisito para jugar.
 *
 * Si falla no se avisa al jugador: el juego funciona igual, sólo pierde la
 * instalación y el modo sin conexión. Un error acá no debe romper una partida.
 */
if ('serviceWorker' in navigator && !isPlaygamaMode()) {
  window.addEventListener('load', () => {
    /*
     * ── updateViaCache: none ──
     *
     * ── El bug que esto arregla ──
     * Sin esta opción el navegador sirve el PROPIO sw.js desde su caché HTTP
     * (GitHub Pages lo cachea unos 10 minutos). Aunque se despliegue una versión
     * nueva, el navegador NI CONSULTA si existe: sigue corriendo el service
     * worker viejo con su caché viejo.
     *
     * Se reportó actualizar la página 50 veces y seguir viendo la versión
     * anterior. Era exactamente esto.
     */
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch((err) => {
      console.warn('[papercrash] service worker no registrado:', err.message);
    });
  });
}

