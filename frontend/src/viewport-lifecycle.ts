import { probeAuthAfterMediaError } from "./api";
import type { MemeCardSize } from "./types";

export type CardViewportZone = "viewport" | "buffer" | "far";

export interface CardViewportLifecycleOptions {
  /** Root margin for the active viewport zone (cards here render full target media & physics). */
  viewportRootMargin?: string;
  /** Root margin for the preload buffer zone outside the active viewport. */
  bufferRootMargin?: string;
  /** Entry settle delay before preloading buffer media during fast scrolling. */
  bufferEnterDelayMs?: number;
  /** Hysteresis delay before downgrading/unmounting media after leaving viewport/buffer. */
  unmountDelayMs?: number;
  createObserver?: (
    callback: IntersectionObserverCallback,
    options: IntersectionObserverInit,
  ) => IntersectionObserver;
  preloadImage?: (url: string, signal: AbortSignal) => Promise<void>;
  onViewportChange?: (card: HTMLElement, inViewport: boolean) => void;
}

interface CardLifecycleRecord {
  rawViewport: boolean;
  rawBuffer: boolean;
  zone: CardViewportZone;
  timer: ReturnType<typeof setTimeout> | null;
  token: number;
  preloadAbort: AbortController | null;
  preloadedSource: string | null;
  activeViewportReported: boolean;
}

export const DEFAULT_VIEWPORT_ROOT_MARGIN = "24px 0px";
export const DEFAULT_BUFFER_ROOT_MARGIN = "480px 0px";
export const DEFAULT_BUFFER_ENTER_DELAY_MS = 80;
export const DEFAULT_UNMOUNT_DELAY_MS = 350;

const controllers = new WeakMap<HTMLElement, CardViewportLifecycle>();
const deferredOptions = new WeakMap<HTMLElement, CardViewportLifecycleOptions>();

export function preloadImageUrl(url: string, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const probe = new Image();
    probe.decoding = "async";
    const cleanup = (): void => {
      probe.onload = null;
      probe.onerror = null;
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = (): void => {
      cleanup();
      probe.src = "";
      reject(new DOMException("Aborted", "AbortError"));
    };
    probe.onload = () => {
      cleanup();
      resolve();
    };
    probe.onerror = () => {
      cleanup();
      reject(new Error(`Unable to load media: ${url}`));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    probe.src = url;
  });
}

function resolveCardSize(grid: HTMLElement): MemeCardSize {
  const size = grid.dataset.cardSize;
  return size === "extra-large" || size === "large" || size === "small" ? size : "medium";
}

function isImmersiveMode(): boolean {
  return typeof document !== "undefined" && document.documentElement.dataset.vaultMode === "immersive";
}

function isCardPinned(card: HTMLElement): boolean {
  return card.closest(".is-card-dragging, .is-immersive-focused") !== null;
}

function readMediaHost(card: HTMLElement): HTMLElement | null {
  return card.querySelector<HTMLElement>("[data-media-host]") ?? card.querySelector<HTMLElement>(".card-image");
}

function buildCardImageElement(host: HTMLElement, src: string): HTMLImageElement {
  const existing = host.querySelector<HTMLImageElement>("[data-card-image]");
  if (existing) {
    if (existing.getAttribute("src") !== src) {
      existing.hidden = false;
      host.classList.remove("is-broken");
      existing.src = src;
    }
    return existing;
  }

  const image = document.createElement("img");
  image.dataset.cardImage = "";
  const thumbnailSrc = host.dataset.thumbnailSrc ?? "";
  const originalSrc = host.dataset.originalSrc ?? "";
  image.dataset.thumbnailSrc = thumbnailSrc;
  image.dataset.originalSrc = originalSrc;
  image.alt = host.dataset.mediaAlt ?? "";
  const width = host.dataset.mediaWidth;
  const height = host.dataset.mediaHeight;
  if (width) image.setAttribute("width", width);
  if (height) image.setAttribute("height", height);
  image.decoding = "async";
  image.loading = "eager";
  image.src = src;
  image.addEventListener("error", () => {
    if (!image.getAttribute("src")) return;
    image.hidden = true;
    host.classList.add("is-broken");
    if (image.currentSrc.includes("/media/") || image.src.includes("/media/")) {
      probeAuthAfterMediaError();
    }
  });
  host.classList.remove("is-broken");
  host.prepend(image);
  return image;
}

function unmountCardImage(host: HTMLElement): void {
  const image = host.querySelector<HTMLImageElement>("[data-card-image]");
  if (!image) return;
  image.removeAttribute("src");
  image.src = "";
  image.remove();
  host.classList.remove("is-broken");
}

/**
 * Coordinates 3-zone viewport awareness (viewport / buffer / far) and media
 * mount/preload/unmount lifecycle across library cards with hysteresis and race guards.
 */
export class CardViewportLifecycle {
  private readonly records = new WeakMap<HTMLElement, CardLifecycleRecord>();
  private readonly trackedCards = new Set<HTMLElement>();
  private viewportObserver: IntersectionObserver | null = null;
  private bufferObserver: IntersectionObserver | null = null;
  private readonly abortController = new AbortController();
  private readonly viewportRootMargin: string;
  private readonly bufferRootMargin: string;
  private readonly bufferEnterDelayMs: number;
  private readonly unmountDelayMs: number;
  private readonly preloadImage: (url: string, signal: AbortSignal) => Promise<void>;
  private readonly onViewportChange?: (card: HTMLElement, inViewport: boolean) => void;
  private readonly hasObserverSupport: boolean;

  constructor(
    private readonly grid: HTMLElement,
    options: CardViewportLifecycleOptions = {},
  ) {
    this.viewportRootMargin = options.viewportRootMargin ?? DEFAULT_VIEWPORT_ROOT_MARGIN;
    this.bufferRootMargin = options.bufferRootMargin ?? DEFAULT_BUFFER_ROOT_MARGIN;
    this.bufferEnterDelayMs = Math.max(0, options.bufferEnterDelayMs ?? DEFAULT_BUFFER_ENTER_DELAY_MS);
    this.unmountDelayMs = Math.max(0, options.unmountDelayMs ?? DEFAULT_UNMOUNT_DELAY_MS);
    this.preloadImage = options.preloadImage ?? preloadImageUrl;
    this.onViewportChange = options.onViewportChange;

    const createObserver = options.createObserver
      ?? (typeof IntersectionObserver === "function"
        ? (callback: IntersectionObserverCallback, init: IntersectionObserverInit) => (
            new IntersectionObserver(callback, init)
          )
        : null);
    this.hasObserverSupport = createObserver !== null;

    if (createObserver) {
      this.viewportObserver = createObserver(this.handleViewportEntries, {
        rootMargin: this.viewportRootMargin,
      });
      this.bufferObserver = createObserver(this.handleBufferEntries, {
        rootMargin: this.bufferRootMargin,
      });
    }

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.handleVisibilityChange, {
        signal: this.abortController.signal,
      });
    }
  }

  refresh(): void {
    const currentCards = new Set(
      this.grid.querySelectorAll<HTMLElement>(".meme-card[data-meme-id]"),
    );

    for (const staleCard of [...this.trackedCards]) {
      if (!currentCards.has(staleCard)) {
        this.untrackCard(staleCard);
      }
    }

    for (const card of currentCards) {
      if (!this.trackedCards.has(card)) {
        this.trackedCards.add(card);
        const initialZone: CardViewportZone = this.hasObserverSupport ? "far" : "viewport";
        this.records.set(card, {
          rawViewport: !this.hasObserverSupport,
          rawBuffer: !this.hasObserverSupport,
          zone: initialZone,
          timer: null,
          token: 0,
          preloadAbort: null,
          preloadedSource: null,
          activeViewportReported: false,
        });
        card.dataset.viewportZone = initialZone;
        if (this.hasObserverSupport) {
          this.viewportObserver?.observe(card);
          this.bufferObserver?.observe(card);
        }
      }
      const record = this.records.get(card);
      if (!record) continue;
      if (!this.hasObserverSupport) {
        this.applyZone(card, record, "viewport", true);
      } else if (record.zone === "viewport" || record.zone === "buffer") {
        this.applyZone(card, record, record.zone, true);
      }
    }
  }

  getZone(card: HTMLElement): CardViewportZone {
    return this.records.get(card)?.zone ?? "far";
  }

  destroy(): void {
    this.abortController.abort();
    this.viewportObserver?.disconnect();
    this.bufferObserver?.disconnect();
    this.viewportObserver = null;
    this.bufferObserver = null;
    for (const card of [...this.trackedCards]) {
      this.untrackCard(card);
    }
  }

  private untrackCard(card: HTMLElement): void {
    this.viewportObserver?.unobserve(card);
    this.bufferObserver?.unobserve(card);
    const record = this.records.get(card);
    if (record) {
      this.clearTimer(record);
      this.abortPreload(record);
      if (record.activeViewportReported) {
        record.activeViewportReported = false;
        this.onViewportChange?.(card, false);
      }
      this.records.delete(card);
    }
    this.trackedCards.delete(card);
  }

  private readonly handleViewportEntries = (entries: IntersectionObserverEntry[]): void => {
    for (const entry of entries) {
      const card = entry.target;
      if (!(card instanceof HTMLElement)) continue;
      const record = this.records.get(card);
      if (!record) continue;
      record.rawViewport = entry.isIntersecting;
      this.reconcileCard(card, record);
    }
  };

  private readonly handleBufferEntries = (entries: IntersectionObserverEntry[]): void => {
    for (const entry of entries) {
      const card = entry.target;
      if (!(card instanceof HTMLElement)) continue;
      const record = this.records.get(card);
      if (!record) continue;
      record.rawBuffer = entry.isIntersecting;
      this.reconcileCard(card, record);
    }
  };

  private readonly handleVisibilityChange = (): void => {
    if (typeof document === "undefined") return;
    if (document.hidden) {
      for (const card of this.trackedCards) {
        const record = this.records.get(card);
        if (!record) continue;
        if (record.zone === "far") {
          this.clearTimer(record);
        }
        if (record.zone === "buffer") {
          this.abortPreload(record);
        }
      }
      return;
    }

    for (const card of this.trackedCards) {
      const record = this.records.get(card);
      if (!record) continue;
      if (record.zone === "buffer") {
        this.startBufferPreload(card, record);
      } else {
        this.reconcileCard(card, record);
      }
    }
  };

  private desiredZone(card: HTMLElement, record: CardLifecycleRecord): CardViewportZone {
    if (record.rawViewport || isCardPinned(card)) return "viewport";
    if (record.rawBuffer) return "buffer";
    return "far";
  }

  private reconcileCard(card: HTMLElement, record: CardLifecycleRecord): void {
    const desired = this.desiredZone(card, record);

    if (desired === "viewport") {
      this.clearTimer(record);
      this.applyZone(card, record, "viewport");
      return;
    }

    // Immediately pause physics/will-change whenever a card leaves the active viewport.
    if (record.activeViewportReported) {
      record.activeViewportReported = false;
      this.onViewportChange?.(card, false);
    }

    if (desired === record.zone) {
      this.clearTimer(record);
      return;
    }

    this.clearTimer(record);

    if (desired === "buffer" && record.zone === "far") {
      if (this.bufferEnterDelayMs === 0) {
        this.applyZone(card, record, "buffer");
        return;
      }
      record.timer = setTimeout(() => {
        record.timer = null;
        if (!card.isConnected || this.desiredZone(card, record) !== "buffer") return;
        this.applyZone(card, record, "buffer");
      }, this.bufferEnterDelayMs);
      return;
    }

    // Downgrade (viewport -> buffer, viewport -> far, buffer -> far) with unmount hysteresis.
    if (this.unmountDelayMs === 0) {
      this.applyZone(card, record, desired);
      return;
    }
    record.timer = setTimeout(() => {
      record.timer = null;
      if (!card.isConnected) return;
      const latestDesired = this.desiredZone(card, record);
      if (latestDesired === "viewport") {
        this.applyZone(card, record, "viewport");
        return;
      }
      this.applyZone(card, record, latestDesired);
    }, this.unmountDelayMs);
  }

  private applyZone(
    card: HTMLElement,
    record: CardLifecycleRecord,
    zone: CardViewportZone,
    forceMediaSync = false,
  ): void {
    const zoneChanged = record.zone !== zone;
    record.zone = zone;
    card.dataset.viewportZone = zone;

    const host = readMediaHost(card);
    if (!host) return;

    if (zone === "viewport") {
      this.abortPreload(record);
      const src = this.targetViewportSource(host);
      if (src) {
        buildCardImageElement(host, src);
      }
      if (!record.activeViewportReported) {
        record.activeViewportReported = true;
        this.onViewportChange?.(card, true);
      }
      return;
    }

    if (record.activeViewportReported) {
      record.activeViewportReported = false;
      this.onViewportChange?.(card, false);
    }

    if (zone === "buffer") {
      const isGif = host.dataset.mediaGif === "true";
      const targetOriginal = this.wantsOriginalInLibrary() || isImmersiveMode();
      const thumbnailSrc = host.dataset.thumbnailSrc || host.dataset.originalSrc || "";
      const existing = host.querySelector<HTMLImageElement>("[data-card-image]");

      // Never leave a live looping GIF mounted in buffer: switch to static cover and warm cache.
      if (isGif && targetOriginal) {
        if (thumbnailSrc) {
          buildCardImageElement(host, thumbnailSrc);
        }
        if (zoneChanged || forceMediaSync) {
          this.startBufferPreload(card, record);
        }
        return;
      }

      if (existing) {
        const bufferSrc = this.wantsOriginalInLibrary()
          ? (host.dataset.originalSrc || thumbnailSrc)
          : thumbnailSrc;
        if (bufferSrc && existing.getAttribute("src") !== bufferSrc) {
          buildCardImageElement(host, bufferSrc);
        }
      }
      if (zoneChanged || forceMediaSync) {
        this.startBufferPreload(card, record);
      }
      return;
    }

    // zone === "far"
    this.abortPreload(record);
    record.preloadedSource = null;
    unmountCardImage(host);
  }

  private targetViewportSource(host: HTMLElement): string {
    const thumbnail = host.dataset.thumbnailSrc ?? "";
    const original = host.dataset.originalSrc ?? "";
    if (isImmersiveMode()) {
      const existing = host.querySelector<HTMLImageElement>("[data-card-image]");
      if (existing?.dataset.immersiveMediaState === "original-ready" && original) {
        return original;
      }
      return thumbnail || original;
    }
    return this.wantsOriginalInLibrary() ? (original || thumbnail) : (thumbnail || original);
  }

  private targetBufferPreloadSource(host: HTMLElement): string {
    const thumbnail = host.dataset.thumbnailSrc ?? "";
    const original = host.dataset.originalSrc ?? "";
    if (isImmersiveMode() || this.wantsOriginalInLibrary()) {
      return original || thumbnail;
    }
    return thumbnail || original;
  }

  private wantsOriginalInLibrary(): boolean {
    return resolveCardSize(this.grid) === "extra-large";
  }

  private startBufferPreload(card: HTMLElement, record: CardLifecycleRecord): void {
    if (typeof document !== "undefined" && document.hidden) return;
    const host = readMediaHost(card);
    if (!host) return;
    const targetSrc = this.targetBufferPreloadSource(host);
    if (!targetSrc) return;

    const isGif = host.dataset.mediaGif === "true";
    const targetOriginal = this.wantsOriginalInLibrary() || isImmersiveMode();
    if (record.preloadedSource === targetSrc) {
      if (!(isGif && targetOriginal)) {
        buildCardImageElement(host, targetSrc);
      }
      return;
    }

    this.abortPreload(record);
    const token = ++record.token;
    const abort = new AbortController();
    record.preloadAbort = abort;

    void this.preloadImage(targetSrc, abort.signal).then(() => {
      if (record.token !== token || abort.signal.aborted || !card.isConnected) return;
      if (record.zone !== "buffer") return;
      record.preloadAbort = null;
      record.preloadedSource = targetSrc;
      if (!(isGif && targetOriginal)) {
        buildCardImageElement(host, targetSrc);
      }
    }).catch(() => {
      if (record.token === token) {
        record.preloadAbort = null;
      }
    });
  }

  private clearTimer(record: CardLifecycleRecord): void {
    if (record.timer !== null) {
      clearTimeout(record.timer);
      record.timer = null;
    }
  }

  private abortPreload(record: CardLifecycleRecord): void {
    record.token += 1;
    if (record.preloadAbort) {
      record.preloadAbort.abort();
      record.preloadAbort = null;
    }
  }
}

export function configureCardViewportLifecycle(
  grid: HTMLElement,
  options: CardViewportLifecycleOptions,
): CardViewportLifecycle {
  controllers.get(grid)?.destroy();
  deferredOptions.set(grid, options);
  const controller = new CardViewportLifecycle(grid, options);
  controllers.set(grid, controller);
  controller.refresh();
  return controller;
}

export function syncCardViewportLifecycle(grid: HTMLElement): CardViewportLifecycle {
  let controller = controllers.get(grid);
  if (!controller) {
    controller = new CardViewportLifecycle(grid, deferredOptions.get(grid));
    controllers.set(grid, controller);
  }
  controller.refresh();
  return controller;
}

export function destroyCardViewportLifecycle(grid: HTMLElement): void {
  controllers.get(grid)?.destroy();
  controllers.delete(grid);
}
