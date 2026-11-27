import { cardSizeMotionMultiplier } from "./card-motion-config";

interface DrunkCardState {
  phase: number;
  speed: number;
  amplitudeX: number;
  amplitudeY: number;
  rotationAmplitude: number;
  liftAmplitude: number;
  shy: boolean;
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  currentX: number;
  currentY: number;
  currentLift: number;
  currentTiltX: number;
  currentTiltY: number;
  currentRotation: number;
  impulseX: number;
  impulseY: number;
  impulseLift: number;
  impulseTiltX: number;
  impulseTiltY: number;
  impulseRotate: number;
  velX: number;
  velY: number;
  velRotate: number;
  writtenX: number;
  writtenY: number;
  writtenLift: number;
  writtenTiltX: number;
  writtenTiltY: number;
  writtenRotate: number;
}

interface DrunkIntersectionObserver {
  observe(target: Element): void;
  disconnect(): void;
}

export interface DrunkPhysicsEnvironment {
  finePointer?: boolean;
  reducedMotion?: boolean;
  requestFrame?: (callback: FrameRequestCallback) => number;
  cancelFrame?: (handle: number) => void;
  random?: () => number;
  now?: () => number;
  onShakeSober?: () => void;
  createObserver?: (
    callback: IntersectionObserverCallback,
  ) => DrunkIntersectionObserver;
}

const ATTRACTION_RADIUS = 620;
const ATTRACTION_DISTANCE = 26;
const ATTRACTION_LIFT = 22;
const ATTRACTION_TILT_X = 9;
const ATTRACTION_TILT_Y = 12;
const AMBIENT_LERP = 0.1;
const HOVER_AMBIENT_FACTOR = 0.16;
const SPRING_STIFFNESS = 0.22;
const SPRING_DAMPING = 0.8;
const SHAKE_REVERSAL_THRESHOLD = 5;
const SHAKE_WINDOW_MS = 900;
const SOBER_PAUSE_MS = 1100;
const SHAKE_COOLDOWN_MS = 6000;
const PX_WRITE_THRESHOLD = 0.025;
const DEG_WRITE_THRESHOLD = 0.012;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function mediaMatches(query: string): boolean {
  return typeof matchMedia === "function" && matchMedia(query).matches;
}

function defaultObserver(
  callback: IntersectionObserverCallback,
): DrunkIntersectionObserver | null {
  if (typeof IntersectionObserver !== "function") return null;
  return new IntersectionObserver(callback, { rootMargin: "24px" });
}

// Card Motion Feature Freeze: this is the final environmental effect layer.
export class DrunkPhysicsController {
  private readonly states = new Map<HTMLElement, DrunkCardState>();
  private readonly visibleCards = new Set<HTMLElement>();
  private observer: DrunkIntersectionObserver | null = null;
  private frame: number | null = null;
  private pointerX = 0;
  private pointerY = 0;
  private pointerActive = false;
  private centersDirty = true;
  private running = false;
  private drunkLevel = 1;
  private soberUntil = 0;
  private shakeCooldownUntil = 0;
  private lastShakeSign = 0;
  private shakeWindowStart = 0;
  private shakeReversals = 0;

  private readonly requestFrame: (callback: FrameRequestCallback) => number;
  private readonly cancelFrame: (handle: number) => void;
  private readonly random: () => number;
  private readonly now: () => number;

  constructor(
    private readonly container: HTMLElement,
    private readonly environment: DrunkPhysicsEnvironment = {},
  ) {
    this.requestFrame = environment.requestFrame
      ?? (typeof requestAnimationFrame === "function"
        ? requestAnimationFrame.bind(globalThis)
        : (() => 0));
    this.cancelFrame = environment.cancelFrame
      ?? (typeof cancelAnimationFrame === "function"
        ? cancelAnimationFrame.bind(globalThis)
        : (() => undefined));
    this.random = environment.random ?? Math.random;
    this.now = environment.now ?? (() => Date.now());
  }

  start(): boolean {
    if (this.running) return true;
    const finePointer = this.environment.finePointer
      ?? mediaMatches("(hover: hover) and (pointer: fine)");
    const reducedMotion = this.environment.reducedMotion
      ?? mediaMatches("(prefers-reduced-motion: reduce)");
    if (!finePointer || reducedMotion) return false;

    const createObserver = this.environment.createObserver
      ?? ((callback: IntersectionObserverCallback) => defaultObserver(callback));
    this.observer = createObserver(entries => {
      for (const entry of entries) {
        if (!(entry.target instanceof HTMLElement)) continue;
        if (entry.isIntersecting) {
          this.visibleCards.add(entry.target);
        } else {
          this.visibleCards.delete(entry.target);
          this.resetCard(entry.target);
        }
      }
      this.centersDirty = true;
      if (this.visibleCards.size === 0) {
        if (this.frame !== null) this.cancelFrame(this.frame);
        this.frame = null;
      } else {
        this.scheduleFrame();
      }
    });
    if (!this.observer) return false;

    this.running = true;
    this.container.addEventListener("pointermove", this.handlePointerMove);
    this.container.addEventListener("pointerleave", this.handlePointerLeave);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.handleVisibilityChange);
    }
    window.addEventListener("scroll", this.markCentersDirty, { passive: true, capture: true });
    window.addEventListener("resize", this.markCentersDirty, { passive: true });
    this.refresh();
    return true;
  }

  refresh(): void {
    if (!this.running || !this.observer) return;
    this.observer.disconnect();
    this.visibleCards.clear();
    const currentCards = new Set(
      this.container.querySelectorAll<HTMLElement>(".meme-card[data-card-tilt=\"ready\"]"),
    );
    for (const card of this.states.keys()) {
      if (!currentCards.has(card)) {
        this.resetCard(card);
        this.states.delete(card);
      }
    }
    for (const card of currentCards) {
      if (!this.states.has(card)) this.states.set(card, this.createState());
      this.observer.observe(card);
    }
    this.centersDirty = true;
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.drunkLevel = 1;
    this.soberUntil = 0;
    this.shakeReversals = 0;
    this.lastShakeSign = 0;
    if (this.frame !== null) this.cancelFrame(this.frame);
    this.frame = null;
    this.observer?.disconnect();
    this.observer = null;
    this.container.removeEventListener("pointermove", this.handlePointerMove);
    this.container.removeEventListener("pointerleave", this.handlePointerLeave);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    }
    window.removeEventListener("scroll", this.markCentersDirty, true);
    window.removeEventListener("resize", this.markCentersDirty);
    for (const card of this.states.keys()) this.resetCard(card);
    this.states.clear();
    this.visibleCards.clear();
  }

  /** Synchronizes external viewport visibility updates (e.g. unified lifecycle) with drunk physics. */
  setCardVisible(card: HTMLElement, visible: boolean): void {
    if (!this.running) return;
    if (visible) {
      if (!this.states.has(card)) this.states.set(card, this.createState());
      this.visibleCards.add(card);
      this.centersDirty = true;
      this.scheduleFrame();
      return;
    }
    this.visibleCards.delete(card);
    this.resetCard(card);
    if (this.visibleCards.size === 0 && this.frame !== null) {
      this.cancelFrame(this.frame);
      this.frame = null;
    }
  }

  /** Radiates a radial hiccup shockwave across nearby visible cards. */
  triggerRipple(originX: number, originY: number, intensity = 1): void {
    if (!this.running) return;
    if (this.centersDirty) this.updateCenters();
    for (const card of this.visibleCards) {
      const state = this.states.get(card);
      if (!state) continue;
      const dx = state.centerX - originX;
      const dy = state.centerY - originY;
      if (Math.abs(dx) >= ATTRACTION_RADIUS || Math.abs(dy) >= ATTRACTION_RADIUS) continue;
      const distance = Math.hypot(dx, dy);
      if (distance >= ATTRACTION_RADIUS) continue;
      const falloff = Math.pow(1 - distance / ATTRACTION_RADIUS, 1.15) * intensity;
      const nx = distance > 0 ? dx / distance : 0;
      const ny = distance > 0 ? dy / distance : 0;
      state.velX += nx * 16 * falloff;
      state.velY += ny * 12 * falloff;
      state.velRotate += (nx >= 0 ? 1 : -1) * 3.8 * falloff;
      state.impulseLift += 10 * falloff;
      state.impulseTiltX += -ny * 7 * falloff;
      state.impulseTiltY += nx * 8 * falloff;
    }
    this.scheduleFrame();
  }

  /** Applies directional air wake to nearby cards as a dragged card moves across the grid. */
  applyWake(
    originX: number,
    originY: number,
    vx: number,
    vy: number,
    excludeCard?: HTMLElement | null,
  ): void {
    if (!this.running) return;
    if (this.centersDirty) this.updateCenters();
    const speed = Math.hypot(vx, vy);
    if (speed < 1) return;
    const clampedVx = clamp(vx, -80, 80);
    const clampedVy = clamp(vy, -80, 80);
    for (const card of this.visibleCards) {
      if (card === excludeCard) continue;
      const state = this.states.get(card);
      if (!state) continue;
      const dx = state.centerX - originX;
      const dy = state.centerY - originY;
      if (Math.abs(dx) >= ATTRACTION_RADIUS || Math.abs(dy) >= ATTRACTION_RADIUS) continue;
      const distance = Math.hypot(dx, dy);
      if (distance >= ATTRACTION_RADIUS) continue;
      const strength = Math.pow(1 - distance / ATTRACTION_RADIUS, 1.35);
      const nx = distance > 0 ? dx / distance : 0;
      state.velX += (clampedVx * 0.28 + nx * 3.2) * strength;
      state.velY += clampedVy * 0.24 * strength;
      state.velRotate += clamp(clampedVx * 0.08, -4, 4) * strength;
      state.impulseTiltY += clamp(clampedVx * 0.14, -8, 8) * strength;
      state.impulseTiltX += clamp(-clampedVy * 0.12, -7, 7) * strength;
    }
    this.scheduleFrame();
  }

  private createState(): DrunkCardState {
    const phase = this.random() * Math.PI * 2;
    const shy = phase !== Math.PI && (Math.floor((phase / (Math.PI * 2)) * 100) % 5 === 0);
    return {
      phase,
      speed: 0.00035 + this.random() * 0.00045,
      amplitudeX: 2.5 + this.random() * 3.5,
      amplitudeY: 2 + this.random() * 3,
      rotationAmplitude: 0.4 + this.random() * 0.7,
      liftAmplitude: 2.5 + this.random() * 4,
      shy,
      centerX: 0,
      centerY: 0,
      width: 0,
      height: 0,
      currentX: 0,
      currentY: 0,
      currentLift: 0,
      currentTiltX: 0,
      currentTiltY: 0,
      currentRotation: 0,
      impulseX: 0,
      impulseY: 0,
      impulseLift: 0,
      impulseTiltX: 0,
      impulseTiltY: 0,
      impulseRotate: 0,
      velX: 0,
      velY: 0,
      velRotate: 0,
      writtenX: Number.NaN,
      writtenY: Number.NaN,
      writtenLift: Number.NaN,
      writtenTiltX: Number.NaN,
      writtenTiltY: Number.NaN,
      writtenRotate: Number.NaN,
    };
  }

  private readonly handlePointerMove = (event: PointerEvent): void => {
    const prevX = this.pointerX;
    const prevY = this.pointerY;
    const wasActive = this.pointerActive;
    this.pointerX = event.clientX;
    this.pointerY = event.clientY;
    this.pointerActive = true;
    if (!wasActive) return;
    const swipeDx = clamp(event.clientX - prevX, -90, 90);
    const swipeDy = clamp(event.clientY - prevY, -90, 90);
    const swipeDist = Math.hypot(swipeDx, swipeDy);
    this.drunkLevel = Math.min(1.42, this.drunkLevel + Math.min(0.02, swipeDist * 0.0004));

    if (swipeDist > 14 && this.now() >= this.soberUntil) {
      if (this.centersDirty) this.updateCenters();
      for (const card of this.visibleCards) {
        const state = this.states.get(card);
        if (!state) continue;
        const dx = event.clientX - state.centerX;
        const dy = event.clientY - state.centerY;
        if (Math.abs(dx) >= ATTRACTION_RADIUS || Math.abs(dy) >= ATTRACTION_RADIUS) continue;
        const distance = Math.hypot(dx, dy);
        if (distance >= ATTRACTION_RADIUS) continue;
        const strength = Math.pow(1 - distance / ATTRACTION_RADIUS, 1.3);
        state.velX += swipeDx * 0.16 * strength;
        state.velY += swipeDy * 0.14 * strength;
        state.velRotate += clamp(swipeDx * 0.045, -3.5, 3.5) * strength;
      }
    }

    if (Math.abs(swipeDx) > 26) {
      const sign = swipeDx > 0 ? 1 : -1;
      const now = this.now();
      if (now - this.shakeWindowStart > SHAKE_WINDOW_MS) {
        this.shakeWindowStart = now;
        this.shakeReversals = 1;
        this.lastShakeSign = sign;
      } else if (sign !== this.lastShakeSign) {
        this.lastShakeSign = sign;
        this.shakeReversals += 1;
        if (this.shakeReversals >= SHAKE_REVERSAL_THRESHOLD && now >= this.shakeCooldownUntil) {
          this.soberUntil = now + SOBER_PAUSE_MS;
          this.shakeCooldownUntil = now + SHAKE_COOLDOWN_MS;
          this.shakeReversals = 0;
          this.drunkLevel = 0.72;
          this.environment.onShakeSober?.();
        }
      }
    }
  };

  private readonly handleVisibilityChange = (): void => {
    if (!this.running || typeof document === "undefined") return;
    if (document.hidden) {
      this.pointerActive = false;
      if (this.frame !== null) {
        this.cancelFrame(this.frame);
        this.frame = null;
      }
      for (const card of this.visibleCards) this.resetCard(card);
      return;
    }
    this.centersDirty = true;
    this.scheduleFrame();
  };

  private readonly handlePointerLeave = (): void => {
    this.pointerActive = false;
  };

  private readonly markCentersDirty = (): void => {
    this.centersDirty = true;
  };

  private updateCenters(): void {
    for (const card of this.visibleCards) {
      const state = this.states.get(card);
      if (!state) continue;
      const bounds = card.getBoundingClientRect();
      state.centerX = bounds.left + bounds.width / 2;
      state.centerY = bounds.top + bounds.height / 2;
      state.width = bounds.width;
      state.height = bounds.height;
    }
    this.centersDirty = false;
  }

  private scheduleFrame(): void {
    if (typeof document !== "undefined" && document.hidden) return;
    if (this.running && this.visibleCards.size > 0 && this.frame === null) {
      this.frame = this.requestFrame(this.animate);
    }
  }

  private readonly animate = (time: number): void => {
    this.frame = null;
    if (!this.running || (typeof document !== "undefined" && document.hidden)) return;
    if (this.centersDirty) this.updateCenters();
    const sizeMotion = cardSizeMotionMultiplier(this.container.dataset.cardSize);
    const currentNow = this.now();
    const sober = currentNow < this.soberUntil;
    if (!this.pointerActive && !sober) {
      this.drunkLevel = Math.max(0.82, this.drunkLevel - 0.0012);
    }

    for (const card of this.visibleCards) {
      const state = this.states.get(card);
      if (!state) continue;

      const hoverFactor = card.classList.contains("is-card-lifted")
        ? HOVER_AMBIENT_FACTOR
        : 1;
      const level = this.drunkLevel;
      const floatX = Math.sin(time * state.speed + state.phase) * state.amplitudeX * level;
      const floatY = Math.cos(time * state.speed * 0.83 + state.phase * 1.31) * state.amplitudeY * level;
      const floatRotation = Math.sin(time * state.speed * 0.61 + state.phase * 0.73)
        * state.rotationAmplitude * level;
      const floatLift = -(Math.sin(time * state.speed * 0.71 + state.phase * 0.47) + 1)
        * 0.5 * state.liftAmplitude * level;
      let attractionX = 0;
      let attractionY = 0;
      let attractionLift = 0;
      let attractionTiltX = 0;
      let attractionTiltY = 0;

      if (this.pointerActive && !sober) {
        const dx = this.pointerX - state.centerX;
        const dy = this.pointerY - state.centerY;
        if (Math.abs(dx) < ATTRACTION_RADIUS && Math.abs(dy) < ATTRACTION_RADIUS) {
          const distance = Math.hypot(dx, dy);
          if (distance < ATTRACTION_RADIUS) {
            const strength = Math.pow(1 - distance / ATTRACTION_RADIUS, 1.2);
            const personalitySign = state.shy ? -0.55 : 1;
            if (distance > 0) {
              attractionX = dx / distance * strength * ATTRACTION_DISTANCE * personalitySign;
              attractionY = dy / distance * strength * ATTRACTION_DISTANCE * personalitySign;
            }
            const normalizedX = Math.max(-1, Math.min(1, dx / Math.max(1, state.width / 2)));
            const normalizedY = Math.max(-1, Math.min(1, dy / Math.max(1, state.height / 2)));
            attractionLift = (state.shy ? 0.35 : -1) * ATTRACTION_LIFT * strength;
            attractionTiltX = -normalizedY * ATTRACTION_TILT_X * strength * personalitySign;
            attractionTiltY = normalizedX * ATTRACTION_TILT_Y * strength * personalitySign;
          }
        }
      }

      // Second-order damped spring for wake & ripple impulses
      state.velX = state.velX * SPRING_DAMPING - state.impulseX * SPRING_STIFFNESS;
      state.velY = state.velY * SPRING_DAMPING - state.impulseY * SPRING_STIFFNESS;
      state.velRotate = state.velRotate * SPRING_DAMPING - state.impulseRotate * SPRING_STIFFNESS;
      state.impulseX = sober ? 0 : state.impulseX + state.velX;
      state.impulseY = sober ? 0 : state.impulseY + state.velY;
      state.impulseRotate = sober ? 0 : state.impulseRotate + state.velRotate;
      state.impulseLift = sober ? 0 : state.impulseLift * 0.88;
      state.impulseTiltX = sober ? 0 : state.impulseTiltX * 0.86;
      state.impulseTiltY = sober ? 0 : state.impulseTiltY * 0.86;

      const targetX = sober
        ? 0
        : (floatX + attractionX + state.impulseX) * sizeMotion.translation * hoverFactor;
      const targetY = sober
        ? 0
        : (floatY + attractionY + state.impulseY) * sizeMotion.translation * hoverFactor;
      const targetLift = sober
        ? 0
        : (floatLift + attractionLift + state.impulseLift) * sizeMotion.translation * hoverFactor;
      const targetTiltX = sober
        ? 0
        : (attractionTiltX + state.impulseTiltX) * sizeMotion.rotation * hoverFactor;
      const targetTiltY = sober
        ? 0
        : (attractionTiltY + state.impulseTiltY) * sizeMotion.rotation * hoverFactor;
      const targetRotation = sober
        ? 0
        : (floatRotation + state.impulseRotate) * sizeMotion.rotation * hoverFactor;
      const lerpFactor = sober ? 0.24 : AMBIENT_LERP;
      state.currentX += (targetX - state.currentX) * lerpFactor;
      state.currentY += (targetY - state.currentY) * lerpFactor;
      state.currentLift += (targetLift - state.currentLift) * lerpFactor;
      state.currentTiltX += (targetTiltX - state.currentTiltX) * lerpFactor;
      state.currentTiltY += (targetTiltY - state.currentTiltY) * lerpFactor;
      state.currentRotation += (targetRotation - state.currentRotation) * lerpFactor;

      if (!(Math.abs(state.currentX - state.writtenX) < PX_WRITE_THRESHOLD)) {
        state.writtenX = state.currentX;
        card.style.setProperty("--card-drunk-x", `${state.currentX.toFixed(3)}px`);
      }
      if (!(Math.abs(state.currentY - state.writtenY) < PX_WRITE_THRESHOLD)) {
        state.writtenY = state.currentY;
        card.style.setProperty("--card-drunk-y", `${state.currentY.toFixed(3)}px`);
      }
      if (!(Math.abs(state.currentLift - state.writtenLift) < PX_WRITE_THRESHOLD)) {
        state.writtenLift = state.currentLift;
        card.style.setProperty("--card-drunk-lift", `${state.currentLift.toFixed(3)}px`);
      }
      if (!(Math.abs(state.currentTiltX - state.writtenTiltX) < DEG_WRITE_THRESHOLD)) {
        state.writtenTiltX = state.currentTiltX;
        card.style.setProperty("--card-drunk-tilt-x", `${state.currentTiltX.toFixed(3)}deg`);
      }
      if (!(Math.abs(state.currentTiltY - state.writtenTiltY) < DEG_WRITE_THRESHOLD)) {
        state.writtenTiltY = state.currentTiltY;
        card.style.setProperty("--card-drunk-tilt-y", `${state.currentTiltY.toFixed(3)}deg`);
      }
      if (!(Math.abs(state.currentRotation - state.writtenRotate) < DEG_WRITE_THRESHOLD)) {
        state.writtenRotate = state.currentRotation;
        card.style.setProperty("--card-drunk-rotate", `${state.currentRotation.toFixed(3)}deg`);
      }
      if (card.dataset.drunkPhysics !== "ready") {
        card.dataset.drunkPhysics = "ready";
      }
    }

    this.scheduleFrame();
  };

  private resetCard(card: HTMLElement): void {
    const state = this.states.get(card);
    if (state) {
      state.currentX = 0;
      state.currentY = 0;
      state.currentLift = 0;
      state.currentTiltX = 0;
      state.currentTiltY = 0;
      state.currentRotation = 0;
      state.impulseX = 0;
      state.impulseY = 0;
      state.impulseLift = 0;
      state.impulseTiltX = 0;
      state.impulseTiltY = 0;
      state.impulseRotate = 0;
      state.velX = 0;
      state.velY = 0;
      state.velRotate = 0;
      state.writtenX = Number.NaN;
      state.writtenY = Number.NaN;
      state.writtenLift = Number.NaN;
      state.writtenTiltX = Number.NaN;
      state.writtenTiltY = Number.NaN;
      state.writtenRotate = Number.NaN;
    }
    card.style.removeProperty("--card-drunk-x");
    card.style.removeProperty("--card-drunk-y");
    card.style.removeProperty("--card-drunk-lift");
    card.style.removeProperty("--card-drunk-tilt-x");
    card.style.removeProperty("--card-drunk-tilt-y");
    card.style.removeProperty("--card-drunk-rotate");
    delete card.dataset.drunkPhysics;
  }
}
