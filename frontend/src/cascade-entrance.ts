/**
 * v2.1 Staggered cascade entrance controller for normal library list cards.
 * Provides an organic arrival rhythm across all visual rows:
 * 1. Initial viewport wave: measures layout-stabilized cards across visible rows,
 *    sorting strictly by visual position (top then left) with a capped rolling delay.
 * 2. Continuous scroll reveal: uses IntersectionObserver to observe off-screen cards.
 * 3. No-replay guard: revealed cards are tracked via WeakSet and never replayed.
 * 4. Race-safe MutationObserver: yields to scheduled initial wave when pendingRaf !== 0.
 * 5. Interaction-first: focusin / pointerenter immediately clears entrance state.
 */

export interface CascadeEntranceOptions {
  signal?: AbortSignal;
  createObserver?: (
    callback: IntersectionObserverCallback,
    options: IntersectionObserverInit,
  ) => IntersectionObserver;
  rootMargin?: string;
}

export class CascadeEntranceController {
  private readonly abortController = new AbortController();
  private pendingRaf = 0;
  private fallbackTimeout = 0;
  private fallbackDeadline = 0;
  private generation = 0;
  private readonly activeCards = new Set<HTMLElement>();
  private readonly revealedCards = new WeakSet<HTMLElement>();
  private observer: IntersectionObserver | null = null;
  private observerGeneration = 0;
  private mutationObserver: MutationObserver | null = null;
  private externalSignal: AbortSignal | null = null;

  private readonly onExternalAbort = (): void => {
    this.destroy();
  };

  private readonly onAnimationEvent = (event: AnimationEvent): void => {
    const card = event.target;
    if (
      card instanceof HTMLElement &&
      event.animationName === "card-cascade-in" &&
      this.activeCards.has(card)
    ) {
      this.cleanupCard(card);
      this.clearFallbackIfIdle();
    }
  };

  private readonly onCardFocusIn = (event: FocusEvent): void => {
    const card = (event.target as HTMLElement | null)?.closest<HTMLElement>(".meme-card");
    if (card && this.activeCards.has(card)) {
      this.cleanupCard(card);
      this.clearFallbackIfIdle();
    }
  };

  private readonly onCardPointerEnter = (event: Event): void => {
    const card = (event.target as HTMLElement | null)?.closest<HTMLElement>(".meme-card");
    if (card && this.activeCards.has(card)) {
      this.cleanupCard(card);
      this.clearFallbackIfIdle();
    }
  };

  constructor(
    private readonly grid: HTMLElement,
    private readonly options?: CascadeEntranceOptions,
  ) {
    if (options?.signal) {
      if (options.signal.aborted) {
        this.destroy();
        return;
      }
      this.externalSignal = options.signal;
      this.externalSignal.addEventListener("abort", this.onExternalAbort);
    }

    const signal = this.abortController.signal;

    this.grid.addEventListener("animationend", this.onAnimationEvent, { signal });
    this.grid.addEventListener("animationcancel", this.onAnimationEvent, { signal });
    this.grid.addEventListener("focusin", this.onCardFocusIn, { signal });
    this.grid.addEventListener("pointerenter", this.onCardPointerEnter, { signal, capture: true });

    document.addEventListener(
      "visibilitychange",
      () => {
        if (typeof document !== "undefined") {
          if (document.hidden) {
            this.cancel();
          } else {
            this.trigger();
          }
        }
      },
      { signal },
    );

    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      try {
        const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
        const onMediaChange = (e: MediaQueryListEvent | MediaQueryList): void => {
          if (e.matches) {
            this.cancel();
          } else {
            this.trigger();
          }
        };
        if (typeof mql.addEventListener === "function") {
          mql.addEventListener("change", onMediaChange, { signal });
        } else if (typeof mql.addListener === "function") {
          mql.addListener(onMediaChange);
          signal.addEventListener("abort", () => mql.removeListener(onMediaChange), { once: true });
        }
      } catch {
        // Graceful handling for non-standard environments
      }
    }

    if (typeof MutationObserver !== "undefined") {
      try {
        this.mutationObserver = new MutationObserver((mutations) => {
          this.handleGridMutations(mutations);
        });
        this.mutationObserver.observe(this.grid, { childList: true, subtree: true });
      } catch {
        this.mutationObserver = null;
      }
    }
  }

  private clearFallbackIfIdle(): void {
    if (this.activeCards.size === 0 && this.fallbackTimeout) {
      clearTimeout(this.fallbackTimeout);
      this.fallbackTimeout = 0;
      this.fallbackDeadline = 0;
    }
  }

  private isReducedMotion(): boolean {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    try {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      return false;
    }
  }

  private isPausedOrDisabled(): boolean {
    return (
      this.abortController.signal.aborted ||
      (typeof document !== "undefined" && document.hidden) ||
      this.isReducedMotion() ||
      this.grid.dataset.cardMotion === "off" ||
      document.documentElement.dataset.cardMotion === "off" ||
      document.documentElement.dataset.vaultMode === "immersive"
    );
  }

  private handleGridMutations(mutations: MutationRecord[]): void {
    if (this.isPausedOrDisabled()) return;
    if (this.pendingRaf !== 0) return;

    const appendedCards: HTMLElement[] = [];
    for (const mutation of mutations) {
      for (const node of Array.from(mutation.addedNodes)) {
        if (node instanceof HTMLElement) {
          if (node.classList.contains("meme-card") && node.dataset.memeId) {
            if (!this.revealedCards.has(node) && !this.activeCards.has(node)) {
              appendedCards.push(node);
            }
          } else {
            const nested = node.querySelectorAll<HTMLElement>(".meme-card[data-meme-id]");
            for (const card of Array.from(nested)) {
              if (!this.revealedCards.has(card) && !this.activeCards.has(card)) {
                appendedCards.push(card);
              }
            }
          }
        }
      }
    }

    if (appendedCards.length) {
      this.observeAppendedCards(appendedCards);
    }
  }

  private ensureObserver(): IntersectionObserver | null {
    if (this.observer) return this.observer;
    const create = this.options?.createObserver ?? ((cb, opts) => new IntersectionObserver(cb, opts));
    if (!this.options?.createObserver && typeof IntersectionObserver === "undefined") {
      return null;
    }
    try {
      this.observerGeneration = this.generation;
      const currentGen = this.observerGeneration;
      this.observer = create(
        (entries) => {
          if (this.generation !== currentGen) return;
          this.handleIntersectionEntries(entries, currentGen);
        },
        {
          root: null,
          rootMargin: this.options?.rootMargin ?? "80px 0px 80px 0px",
          threshold: 0,
        },
      );
      return this.observer;
    } catch {
      return null;
    }
  }

  private handleIntersectionEntries(
    entries: IntersectionObserverEntry[],
    callbackGen: number,
  ): void {
    if (this.generation !== callbackGen || this.isPausedOrDisabled()) {
      return;
    }

    const arrivingCards: { card: HTMLElement; top: number; left: number }[] = [];
    for (const entry of entries) {
      const card = entry.target as HTMLElement;
      if (!card.isConnected || !this.grid.contains(card)) {
        try {
          this.observer?.unobserve(card);
        } catch {
          // ignore
        }
        continue;
      }

      if (entry.isIntersecting && !this.revealedCards.has(card) && !this.activeCards.has(card)) {
        try {
          this.observer?.unobserve(card);
        } catch {
          // ignore
        }
        this.revealedCards.add(card);
        const rect = card.getBoundingClientRect();
        arrivingCards.push({ card, top: rect.top, left: rect.left });
      }
    }

    if (!arrivingCards.length) return;

    arrivingCards.sort((a, b) => (a.top !== b.top ? a.top - b.top : a.left - b.left));

    const maxBatchDelay = 240;
    const step = arrivingCards.length > 1
      ? Math.min(35, Math.floor(maxBatchDelay / (arrivingCards.length - 1)))
      : 0;

    for (let index = 0; index < arrivingCards.length; index++) {
      const { card } = arrivingCards[index];
      card.style.setProperty("--card-stagger-delay", `${index * step}ms`);
      card.setAttribute("data-stagger-in", "active");
      this.activeCards.add(card);
    }

    this.scheduleFallbackTimeout(maxBatchDelay + 280 + 100);
  }

  trigger(): void {
    this.cancel();

    if (this.isPausedOrDisabled()) return;

    this.generation++;
    const currentGeneration = this.generation;

    this.pendingRaf = requestAnimationFrame(() => {
      this.pendingRaf = 0;
      if (this.generation !== currentGeneration) return;
      this.measureAndAnimateInitialView(currentGeneration);
    });
  }

  private measureAndAnimateInitialView(executionGeneration: number): void {
    if (this.generation !== executionGeneration || this.isPausedOrDisabled()) return;

    const cardElements = Array.from(
      this.grid.querySelectorAll<HTMLElement>(".meme-card[data-meme-id]"),
    );
    if (!cardElements.length) return;

    const viewportHeight = window.innerHeight || 800;
    const viewportWidth = window.innerWidth || 1200;

    const initialVisible: { card: HTMLElement; top: number; left: number }[] = [];

    for (const card of cardElements) {
      if (!card.isConnected || !this.grid.contains(card)) continue;
      if (this.revealedCards.has(card)) continue;

      const rect = card.getBoundingClientRect();
      const isVisibleInView =
        rect.width > 0 &&
        rect.height > 0 &&
        rect.bottom > 0 &&
        rect.top < viewportHeight &&
        rect.right > 0 &&
        rect.left < viewportWidth;

      if (isVisibleInView) {
        initialVisible.push({ card, top: rect.top, left: rect.left });
      }
    }

    if (initialVisible.length) {
      initialVisible.sort((a, b) => (a.top !== b.top ? a.top - b.top : a.left - b.left));

      const maxTotalDelay = 300;
      const step = initialVisible.length > 1
        ? Math.min(25, Math.floor(maxTotalDelay / (initialVisible.length - 1)))
        : 0;

      for (let index = 0; index < initialVisible.length; index++) {
        const { card } = initialVisible[index];
        card.style.setProperty("--card-stagger-delay", `${index * step}ms`);
        card.setAttribute("data-stagger-in", "active");
        this.activeCards.add(card);
        this.revealedCards.add(card);
      }

      this.scheduleFallbackTimeout(maxTotalDelay + 280 + 100);
    }

    const observer = this.ensureObserver();
    if (observer) {
      for (const card of cardElements) {
        if (card.isConnected && this.grid.contains(card) && !this.revealedCards.has(card)) {
          try {
            observer.observe(card);
          } catch {
            this.revealedCards.add(card);
          }
        }
      }
    }
  }

  private scheduleFallbackTimeout(duration = 680): void {
    const newDeadline = Date.now() + duration;
    if (this.fallbackTimeout && newDeadline <= this.fallbackDeadline) {
      return;
    }
    if (this.fallbackTimeout) {
      clearTimeout(this.fallbackTimeout);
    }
    this.fallbackDeadline = newDeadline;
    this.fallbackTimeout = window.setTimeout(() => {
      this.fallbackTimeout = 0;
      this.fallbackDeadline = 0;
      this.cleanupActiveCards();
    }, duration);
  }

  private cleanupActiveCards(): void {
    this.fallbackDeadline = 0;
    for (const card of this.activeCards) {
      card.removeAttribute("data-stagger-in");
      card.style.removeProperty("--card-stagger-delay");
    }
    this.activeCards.clear();
  }

  private cleanupCard(card: HTMLElement): void {
    this.activeCards.delete(card);
    card.removeAttribute("data-stagger-in");
    card.style.removeProperty("--card-stagger-delay");
  }

  observeAppendedCards(cards: HTMLElement[]): void {
    if (this.isPausedOrDisabled()) return;

    const observer = this.ensureObserver();
    if (!observer) return;

    const viewportHeight = window.innerHeight || 800;
    const viewportWidth = window.innerWidth || 1200;

    const visibleAppended: { card: HTMLElement; top: number; left: number }[] = [];

    for (const card of cards) {
      if (!card.isConnected || !this.grid.contains(card)) continue;
      if (this.revealedCards.has(card) || this.activeCards.has(card)) continue;

      const rect = card.getBoundingClientRect();
      const isVisibleInView =
        rect.width > 0 &&
        rect.height > 0 &&
        rect.bottom > 0 &&
        rect.top < viewportHeight &&
        rect.right > 0 &&
        rect.left < viewportWidth;

      if (isVisibleInView) {
        visibleAppended.push({ card, top: rect.top, left: rect.left });
      } else {
        try {
          observer.observe(card);
        } catch {
          this.revealedCards.add(card);
        }
      }
    }

    if (visibleAppended.length) {
      visibleAppended.sort((a, b) => (a.top !== b.top ? a.top - b.top : a.left - b.left));
      const maxBatchDelay = 200;
      const step = visibleAppended.length > 1
        ? Math.min(25, Math.floor(maxBatchDelay / (visibleAppended.length - 1)))
        : 0;

      for (let i = 0; i < visibleAppended.length; i++) {
        const { card } = visibleAppended[i];
        card.setAttribute("data-stagger-in", "active");
        card.style.setProperty("--card-stagger-delay", `${i * step}ms`);
        this.activeCards.add(card);
        this.revealedCards.add(card);
      }
      this.scheduleFallbackTimeout(maxBatchDelay + 280 + 100);
    }
  }

  cancel(): void {
    this.generation++;
    if (this.pendingRaf) {
      cancelAnimationFrame(this.pendingRaf);
      this.pendingRaf = 0;
    }
    if (this.fallbackTimeout) {
      clearTimeout(this.fallbackTimeout);
      this.fallbackTimeout = 0;
      this.fallbackDeadline = 0;
    }
    if (this.observer) {
      try {
        this.observer.disconnect();
      } catch {
        // ignore
      }
      this.observer = null;
    }
    this.cleanupActiveCards();
  }

  destroy(): void {
    this.cancel();
    if (this.mutationObserver) {
      try {
        this.mutationObserver.disconnect();
      } catch {
        // ignore
      }
      this.mutationObserver = null;
    }
    if (this.externalSignal) {
      this.externalSignal.removeEventListener("abort", this.onExternalAbort);
      this.externalSignal = null;
    }
    this.abortController.abort();
  }
}
