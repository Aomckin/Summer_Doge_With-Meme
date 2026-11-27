export interface CardDragCallbacks {
  isDisabled?: () => boolean;
  isTabletop?: () => boolean;
  isDrunk?: () => boolean;
  onDragMove?: (centerX: number, centerY: number, vx: number, vy: number, card: HTMLElement) => void;
  onDragRelease?: (centerX: number, centerY: number, card: HTMLElement) => void;
  onTabletopDrop?: (memeId: number, x: number, y: number, rotate: number) => number;
  onTabletopFocus?: (memeId: number) => number;
}

const DRAG_THRESHOLD_PX = 6;
const RETURN_ANIMATION_MS = 420;
const DRUNK_RETURN_ANIMATION_MS = 640;

function parseCssNumber(value: string): number {
  const num = Number.parseFloat(value);
  return Number.isFinite(num) ? num : 0;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/**
 * Adds pointer drag interaction to homepage library cards on .meme-card-physics.
 * - Below 6px movement: behaves as a normal click (detail selection untouched).
 * - In default waterfall mode: stretches smoothly on drag and springs back on release.
 * - In tabletop mode ("桌上摊牌"): keeps dragged (x, y, rotate) and brings card to front.
 */
export class CardDragController {
  private readonly abortController = new AbortController();
  private returnTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
  private suppressNextClick = false;
  private activeSession: {
    memeId: number;
    item: HTMLElement | null;
    physics: HTMLElement;
    card: HTMLElement;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    originX: number;
    originY: number;
    originRotate: number;
    currentX: number;
    currentY: number;
    currentRotate: number;
    dragging: boolean;
  } | null = null;

  constructor(
    private readonly grid: HTMLElement,
    private readonly callbacks: CardDragCallbacks = {},
  ) {
    const signal = this.abortController.signal;
    this.grid.addEventListener("pointerdown", this.handlePointerDown, { signal });
    this.grid.addEventListener("dragstart", this.handleNativeDragStart, { signal });
    this.grid.addEventListener("click", this.handleClickCapture, { capture: true, signal });
    window.addEventListener("pointermove", this.handlePointerMove, { signal });
    window.addEventListener("pointerup", this.handlePointerEnd, { signal });
    window.addEventListener("pointercancel", this.handlePointerEnd, { signal });
  }

  destroy(): void {
    this.abortController.abort();
    this.activeSession = null;
    for (const item of this.grid.querySelectorAll<HTMLElement>(".meme-card-physics")) {
      const timer = this.returnTimers.get(item);
      if (timer !== undefined) clearTimeout(timer);
      item.classList.remove(
        "is-card-dragging",
        "is-card-drunk-dragging",
        "is-drag-returning",
        "is-card-drunk-returning",
      );
      item.style.removeProperty("--card-drag-x");
      item.style.removeProperty("--card-drag-y");
      item.style.removeProperty("--card-drag-rotate");
    }
  }

  private readonly handleNativeDragStart = (event: DragEvent): void => {
    const target = event.target;
    if (target instanceof Element && target.closest(".meme-card")) {
      event.preventDefault();
    }
  };

  private readonly handleClickCapture = (event: MouseEvent): void => {
    if (!this.suppressNextClick) return;
    this.suppressNextClick = false;
    event.preventDefault();
    event.stopPropagation();
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || this.callbacks.isDisabled?.()) return;
    if (document.documentElement.dataset.vaultMode === "immersive") return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest(".meme-card-quick-actions, a, input, select, textarea")) return;

    const card = target.closest<HTMLElement>(".meme-card[data-meme-id]");
    const physics = card?.closest<HTMLElement>(".meme-card-physics");
    const item = physics?.closest<HTMLElement>(".immersive-layout-item") ?? null;
    if (!card || !physics) return;

    const memeId = Number(card.dataset.memeId);
    if (!Number.isFinite(memeId)) return;

    const pendingTimer = this.returnTimers.get(physics);
    if (pendingTimer !== undefined) {
      clearTimeout(pendingTimer);
      this.returnTimers.delete(physics);
    }
    physics.classList.remove("is-drag-returning", "is-card-drunk-returning");

    const originX = parseCssNumber(physics.style.getPropertyValue("--card-drag-x"));
    const originY = parseCssNumber(physics.style.getPropertyValue("--card-drag-y"));
    const originRotate = parseCssNumber(physics.style.getPropertyValue("--card-drag-rotate"));

    this.activeSession = {
      memeId,
      item,
      physics,
      card,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      originX,
      originY,
      originRotate,
      currentX: originX,
      currentY: originY,
      currentRotate: originRotate,
      dragging: false,
    };
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    const session = this.activeSession;
    if (!session) return;

    const dx = event.clientX - session.startX;
    const dy = event.clientY - session.startY;
    const drunk = this.callbacks.isDrunk?.() === true;
    if (!session.dragging) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      session.dragging = true;
      session.physics.classList.add("is-card-dragging");
      if (drunk) session.physics.classList.add("is-card-drunk-dragging");
      session.item?.classList.add("is-item-dragging");
      if (this.callbacks.isTabletop?.() && this.callbacks.onTabletopFocus && session.item) {
        session.item.style.zIndex = String(this.callbacks.onTabletopFocus(session.memeId));
      }
    }

    const vx = event.clientX - session.lastX;
    const vy = event.clientY - session.lastY;
    session.lastX = event.clientX;
    session.lastY = event.clientY;
    session.currentX = session.originX + dx;
    session.currentY = session.originY + dy;
    if (drunk) {
      const sway = Math.sin((dx + dy) * 0.045) * 4.5;
      session.currentRotate = clamp(session.originRotate + vx * 0.55 + sway, -15, 15);
    } else {
      session.currentRotate = clamp(session.originRotate + vx * 0.35, -8, 8);
    }

    session.physics.style.setProperty("--card-drag-x", `${session.currentX.toFixed(1)}px`);
    session.physics.style.setProperty("--card-drag-y", `${session.currentY.toFixed(1)}px`);
    session.physics.style.setProperty("--card-drag-rotate", `${session.currentRotate.toFixed(2)}deg`);

    if (drunk && this.callbacks.onDragMove) {
      const bounds = session.card.getBoundingClientRect();
      this.callbacks.onDragMove(
        bounds.left + bounds.width / 2,
        bounds.top + bounds.height / 2,
        vx,
        vy,
        session.card,
      );
    }
  };

  private readonly handlePointerEnd = (): void => {
    const session = this.activeSession;
    if (!session) return;
    this.activeSession = null;

    if (!session.dragging) return;

    this.suppressNextClick = true;
    setTimeout(() => {
      this.suppressNextClick = false;
    }, 0);

    const drunk = this.callbacks.isDrunk?.() === true;
    session.physics.classList.remove("is-card-dragging", "is-card-drunk-dragging");
    session.item?.classList.remove("is-item-dragging");

    if (drunk && this.callbacks.onDragRelease) {
      const bounds = session.card.getBoundingClientRect();
      this.callbacks.onDragRelease(
        bounds.left + bounds.width / 2,
        bounds.top + bounds.height / 2,
        session.card,
      );
    }

    if (this.callbacks.isTabletop?.()) {
      const maxSettled = drunk ? 11 : 6;
      const settledRotate = clamp(session.currentRotate * (drunk ? 0.65 : 0.45), -maxSettled, maxSettled);
      session.physics.style.setProperty("--card-drag-rotate", `${settledRotate.toFixed(2)}deg`);
      if (this.callbacks.onTabletopDrop) {
        const z = this.callbacks.onTabletopDrop(
          session.memeId,
          session.currentX,
          session.currentY,
          settledRotate,
        );
        if (session.item) session.item.style.zIndex = String(z);
      }
      return;
    }

    session.physics.classList.add("is-drag-returning");
    if (drunk) session.physics.classList.add("is-card-drunk-returning");
    session.physics.style.setProperty("--card-drag-x", "0px");
    session.physics.style.setProperty("--card-drag-y", "0px");
    session.physics.style.setProperty("--card-drag-rotate", "0deg");
    const timer = setTimeout(() => {
      this.returnTimers.delete(session.physics);
      session.physics.classList.remove("is-drag-returning", "is-card-drunk-returning");
      session.physics.style.removeProperty("--card-drag-x");
      session.physics.style.removeProperty("--card-drag-y");
      session.physics.style.removeProperty("--card-drag-rotate");
    }, drunk ? DRUNK_RETURN_ANIMATION_MS : RETURN_ANIMATION_MS);
    this.returnTimers.set(session.physics, timer);
  };
}
