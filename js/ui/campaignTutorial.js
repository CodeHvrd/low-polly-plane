/**
 * PAPERCRASH — ui/campaignTutorial.js
 * ============================================================
 * Tutorial visual no intrusivo para la primera vez que el jugador
 * entra al Modo Campaña.
 *
 * Muestra un cursor animado con dos pasos claros:
 *   1. Lanzamiento (en pantalla AIM): arrastrar hacia atrás y soltar.
 *   2. Planeo y dirección (en vuelo): deslizar / mover cursor / WASD
 *      según el dispositivo y modo de control activo.
 *
 * El contenedor usa `pointer-events: none` para no bloquear jamás
 * los gestos reales de juego; sólo el botón "Omitir" es interactivo.
 * ============================================================
 */
import { t } from '../core/i18n.js';

export class CampaignTutorial {
  /**
   * @param {{ onComplete?: () => void }} [opts]
   */
  constructor(opts = {}) {
    this.onComplete = opts.onComplete ?? (() => {});
    /** @type {'idle'|'aim'|'glide'|'done'} */
    this.step = 'idle';
    this.active = false;
    this.controlTime = 0;
    this.flightTime = 0;
    this.root = null;
    this.isTouch = false;
    this.cursorFollow = false;
    this._ensureDom();
  }

  get isActive() {
    return this.active && (this.step === 'aim' || this.step === 'glide');
  }

  _ensureDom() {
    if (typeof document === 'undefined') return;
    const existing = document.getElementById('campaign-tutorial');
    if (existing) {
      this.root = existing;
      return;
    }

    const root = document.createElement('div');
    root.id = 'campaign-tutorial';
    root.className = 'campaign-tutorial hidden';
    root.setAttribute('aria-live', 'polite');

    root.innerHTML = `
      <div class="tut-stage" aria-hidden="true">
        <div class="tut-aim-demo">
          <div class="tut-drag-track">
            <span class="tut-drag-dot"></span>
            <span class="tut-drag-line"></span>
            <span class="tut-drag-arrow">↙</span>
          </div>
          <div class="tut-pointer tut-pointer-aim">
            <span class="tut-ripple"></span>
            <svg viewBox="0 0 32 32" width="38" height="38" aria-hidden="true">
              <path d="M9 4.5v17.2l4.2-4.1 3.1 6.7 2.8-1.3-3.1-6.7 5.7-.2L9 4.5z"
                    fill="#ffffff" stroke="#0a0e1a" stroke-width="2" stroke-linejoin="round"/>
            </svg>
          </div>
        </div>

        <div class="tut-glide-demo tut-glide-drag">
          <div class="tut-glide-ring">
            <span class="tut-dir-mark tut-dir-up">▲</span>
            <span class="tut-dir-mark tut-dir-down">▼</span>
            <span class="tut-dir-mark tut-dir-left">◀</span>
            <span class="tut-dir-mark tut-dir-right">▶</span>
          </div>
          <div class="tut-pointer tut-pointer-glide">
            <span class="tut-ripple"></span>
            <svg viewBox="0 0 32 32" width="36" height="36" aria-hidden="true">
              <path d="M9 4.5v17.2l4.2-4.1 3.1 6.7 2.8-1.3-3.1-6.7 5.7-.2L9 4.5z"
                    fill="#ffffff" stroke="#0a0e1a" stroke-width="2" stroke-linejoin="round"/>
            </svg>
          </div>
        </div>

        <div class="tut-glide-demo tut-glide-keys">
          <div class="tut-keys-cluster">
            <div class="tut-keys-row"><kbd class="tut-key tut-key-w">W</kbd></div>
            <div class="tut-keys-row">
              <kbd class="tut-key tut-key-a">A</kbd>
              <kbd class="tut-key tut-key-s">S</kbd>
              <kbd class="tut-key tut-key-d">D</kbd>
            </div>
          </div>
          <div class="tut-pointer tut-pointer-keys">
            <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
              <path d="M9 4.5v17.2l4.2-4.1 3.1 6.7 2.8-1.3-3.1-6.7 5.7-.2L9 4.5z"
                    fill="#ffffff" stroke="#0a0e1a" stroke-width="2" stroke-linejoin="round"/>
            </svg>
          </div>
        </div>
      </div>

      <div class="tut-card">
        <span class="tut-badge" id="tut-step-badge">1 / 2</span>
        <div class="tut-copy">
          <strong class="tut-title" id="tut-title"></strong>
          <span class="tut-sub" id="tut-sub"></span>
        </div>
        <button type="button" class="tut-skip-btn" id="btn-tut-skip" data-ui-interactive></button>
      </div>
    `;

    const skipBtn = root.querySelector('#btn-tut-skip');
    skipBtn?.addEventListener('pointerdown', (e) => e.stopPropagation());
    skipBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.complete();
    });

    document.body.appendChild(root);
    this.root = root;
  }

  /**
   * Inicia el tutorial en el paso 1 (lanzamiento con resortera).
   * @param {{ isTouch?: boolean, cursorFollow?: boolean }} [opts]
   */
  start(opts = {}) {
    this._ensureDom();
    if (!this.root) return;
    this.isTouch = Boolean(opts.isTouch);
    this.cursorFollow = Boolean(opts.cursorFollow);
    this.active = true;
    this.step = 'aim';
    this.controlTime = 0;
    this.flightTime = 0;
    this.root.classList.remove('hidden', 'tut-dimmed', 'step-glide', 'mode-keys', 'mode-drag');
    this.root.classList.add('step-aim');
    this._syncCopy();
  }

  /** Atenúa el cursor mientras el jugador arrastra la resortera para no estorbar. */
  onAimDragStart() {
    if (!this.active || this.step !== 'aim' || !this.root) return;
    this.root.classList.add('tut-dimmed');
  }

  /** Si canceló el arrastre sin lanzar, vuelve a mostrar la guía de paso 1. */
  onAimDragCancel() {
    if (!this.active || this.step !== 'aim' || !this.root) return;
    this.root.classList.remove('tut-dimmed');
  }

  /** Al despegar el avión pasa al paso 2 (planeo y dirección en vuelo). */
  onLaunch(opts = {}) {
    if (!this.active || !this.root) return;
    if (typeof opts.isTouch === 'boolean') this.isTouch = opts.isTouch;
    if (typeof opts.cursorFollow === 'boolean') this.cursorFollow = opts.cursorFollow;

    this.step = 'glide';
    this.controlTime = 0;
    this.flightTime = 0;

    const useKeysDemo = !this.isTouch && !this.cursorFollow;
    this.root.classList.remove('hidden', 'tut-dimmed', 'step-aim', 'mode-keys', 'mode-drag');
    this.root.classList.add('step-glide', useKeysDemo ? 'mode-keys' : 'mode-drag');
    this._syncCopy();
  }

  /**
   * Avanza el paso 2 durante el vuelo: al detectar que el jugador ya
   * dirigió/planeó (o tras unos segundos), completa el tutorial automáticamente.
   *
   * @param {number} dt
   * @param {number} steer
   * @param {number} nose
   */
  onFlightTick(dt, steer = 0, nose = 0) {
    if (!this.active || this.step !== 'glide') return;
    this.flightTime += dt;
    if (Math.abs(steer) > 0.18 || Math.abs(nose) > 0.18) {
      this.controlTime += dt;
    }
    if (this.controlTime >= 0.45 || this.flightTime >= 6.5) {
      this.complete();
    }
  }

  /** Al finalizar el primer vuelo, si ya había lanzado, cierra y marca completado. */
  onFlightEnd() {
    if (!this.active) return;
    if (this.step === 'glide') {
      this.complete();
    } else {
      this.hide();
    }
  }

  /** Marca el tutorial como completado y lo oculta definitivamente. */
  complete() {
    if (!this.active && this.step === 'done') return;
    this.active = false;
    this.step = 'done';
    this.root?.classList.add('hidden');
    this.onComplete();
  }

  /** Oculta temporalmente sin marcarlo como completado (ej. volver al menú antes de lanzar). */
  hide() {
    this.active = false;
    this.step = 'idle';
    this.root?.classList.add('hidden');
  }

  _syncCopy() {
    if (!this.root) return;
    const badge = this.root.querySelector('#tut-step-badge');
    const title = this.root.querySelector('#tut-title');
    const sub = this.root.querySelector('#tut-sub');
    const skip = this.root.querySelector('#btn-tut-skip');
    if (skip) skip.textContent = t('tutSkip');

    if (this.step === 'aim') {
      if (badge) badge.textContent = '1 / 2';
      if (title) title.textContent = t('tutStep1Title');
      if (sub) sub.textContent = t('tutStep1Sub');
      return;
    }

    if (this.step === 'glide') {
      if (badge) badge.textContent = '2 / 2';
      if (title) {
        if (this.isTouch) {
          title.textContent = this.cursorFollow ? t('tutStep2TouchFollow') : t('tutStep2TouchDpad');
        } else {
          title.textContent = this.cursorFollow ? t('tutStep2MouseFollow') : t('tutStep2Keys');
        }
      }
      if (sub) sub.textContent = t('tutStep2Sub');
    }
  }
}
