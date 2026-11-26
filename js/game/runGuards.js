/**
 * PAPERCRASH — game/runGuards.js
 * ============================================================
 * Guardas puras (sin DOM ni Three.js) para validar transiciones
 * críticas de entrada al finalizar un vuelo.
 *
 * Previene la condición de carrera en la que pulsar Espacio justo al
 * cruzar la meta o chocar (mientras `scheduleResult` aún no acreditó
 * monedas ni progreso de campaña) cancelaba `finishRun()`, descartaba
 * las monedas del vuelo y expulsaba al menú principal.
 * ============================================================
 */

/** Margen de gracia (ms) tras mostrar resultados para ignorar Espacio por inercia. */
export const RESULT_KEY_GRACE_MS = 650;

/** Margen de gracia ampliado (ms) cuando se supera un nivel de Campaña. */
export const RESULT_VICTORY_GRACE_MS = 1200;

/**
 * Decide si una pulsación de confirmación (Espacio / Enter) puede reiniciar
 * desde la pantalla de resultados.
 *
 * @param {{
 *   canReset: boolean,
 *   runFinalized: boolean,
 *   isResultScreen: boolean,
 *   resultVisible: boolean,
 *   isRepeat?: boolean,
 *   elapsedSinceResultMs: number,
 *   isStoryVictory?: boolean,
 * }} ctx
 * @returns {{ allow: boolean, reason: string }}
 */
export function canConfirmResultReset(ctx) {
  if (!ctx?.canReset) {
    return { allow: false, reason: 'not_crashed' };
  }
  if (!ctx.runFinalized || !ctx.isResultScreen || !ctx.resultVisible) {
    return { allow: false, reason: 'result_not_ready' };
  }
  if (ctx.isRepeat) {
    return { allow: false, reason: 'key_repeat' };
  }
  const graceMs = ctx.isStoryVictory ? RESULT_VICTORY_GRACE_MS : RESULT_KEY_GRACE_MS;
  const elapsed = Number.isFinite(ctx.elapsedSinceResultMs) ? ctx.elapsedSinceResultMs : 0;
  if (elapsed < graceMs) {
    return { allow: false, reason: 'grace_window' };
  }
  return { allow: true, reason: 'ok' };
}
