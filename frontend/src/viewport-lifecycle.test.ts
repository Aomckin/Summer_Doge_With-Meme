import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CardViewportLifecycle,
  type CardViewportLifecycleOptions,
} from "./viewport-lifecycle";

class MockIntersectionObserver implements IntersectionObserver {
  readonly root: Element | Document | null = null;
  readonly rootMargin: string;
  readonly scrollMargin: string = "0px";
  readonly thresholds: ReadonlyArray<number> = [0];
  readonly observed = new Set<Element>();

  constructor(
    private readonly callback: IntersectionObserverCallback,
    options: IntersectionObserverInit = {},
  ) {
    this.rootMargin = options.rootMargin ?? "0px";
  }

  observe = (target: Element): void => {
    this.observed.add(target);
  };

  unobserve = (target: Element): void => {
    this.observed.delete(target);
  };

  disconnect = (): void => {
    this.observed.clear();
  };

  takeRecords = (): IntersectionObserverEntry[] => [];

  emit(target: Element, isIntersecting: boolean): void {
    this.callback(
      [{ target, isIntersecting } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
}

function buildGridCard(id: number, isGif = false): HTMLElement {
  const item = document.createElement("div");
  item.className = "immersive-layout-item";
  item.innerHTML = `
    <div class="meme-card-physics">
      <article class="meme-card is-selected" data-meme-id="${id}" data-card-width="800" data-card-height="1200">
        <button class="meme-card-main" type="button">
          <span
            class="card-image"
            style="aspect-ratio: 800 / 1200"
            data-media-host
            data-thumbnail-src="/media/thumbnails/${id}.png"
            data-original-src="/media/images/${id}.${isGif ? "gif" : "png"}"
            data-media-alt="Meme ${id}"
            data-media-width="800"
            data-media-height="1200"
            data-media-gif="${isGif ? "true" : "false"}"
          >
            <span class="image-fallback" aria-hidden="true">图片不可用</span>
          </span>
        </button>
      </article>
    </div>
  `;
  return item;
}

function createHarness(options: Partial<CardViewportLifecycleOptions> = {}) {
  const observers: MockIntersectionObserver[] = [];
  const grid = document.createElement("div");
  grid.className = "meme-grid";
  grid.dataset.cardSize = "extra-large";
  document.body.append(grid);

  const lifecycle = new CardViewportLifecycle(grid, {
    viewportRootMargin: "24px 0px",
    bufferRootMargin: "640px 0px",
    bufferEnterDelayMs: 80,
    unmountDelayMs: 350,
    createObserver: (cb, init) => {
      const obs = new MockIntersectionObserver(cb, init);
      observers.push(obs);
      return obs;
    },
    ...options,
  });

  return {
    grid,
    lifecycle,
    viewportObserver: () => observers[0]!,
    bufferObserver: () => observers[1]!,
  };
}

describe("CardViewportLifecycle", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    document.documentElement.removeAttribute("data-vault-mode");
    document.body.replaceChildren();
  });

  it("passes configurable rootMargins and mounts/unmounts media across viewport, buffer, and far zones", async () => {
    vi.useFakeTimers();
    const onViewportChange = vi.fn();
    const preloadImage = vi.fn(() => Promise.resolve());
    const { grid, lifecycle, viewportObserver, bufferObserver } = createHarness({
      onViewportChange,
      preloadImage,
    });

    const item = buildGridCard(1, false);
    const card = item.querySelector<HTMLElement>(".meme-card")!;
    grid.append(item);
    lifecycle.refresh();

    expect(viewportObserver().rootMargin).toBe("24px 0px");
    expect(bufferObserver().rootMargin).toBe("640px 0px");
    expect(card.dataset.viewportZone).toBe("far");
    expect(card.querySelector("[data-card-image]")).toBeNull();

    // Enter viewport: immediately mount original in extra-large mode & enable physics
    bufferObserver().emit(card, true);
    viewportObserver().emit(card, true);
    expect(card.dataset.viewportZone).toBe("viewport");
    expect(card.querySelector<HTMLImageElement>("[data-card-image]")?.getAttribute("src")).toBe("/media/images/1.png");
    expect(onViewportChange).toHaveBeenLastCalledWith(card, true);

    // Leave viewport -> buffer: physics stops immediately, media downgrades after hysteresis
    viewportObserver().emit(card, false);
    expect(onViewportChange).toHaveBeenLastCalledWith(card, false);
    expect(card.querySelector("[data-card-image]")).not.toBeNull();

    // Leave buffer -> far: unmounts <img> after unmountDelayMs while preserving aspect-ratio & selection
    bufferObserver().emit(card, false);
    vi.advanceTimersByTime(200);
    expect(card.querySelector("[data-card-image]")).not.toBeNull();
    vi.advanceTimersByTime(160);
    expect(card.dataset.viewportZone).toBe("far");
    expect(card.querySelector("[data-card-image]")).toBeNull();
    expect(card.classList.contains("is-selected")).toBe(true);
    expect(card.querySelector<HTMLElement>(".card-image")?.style.aspectRatio).toBe("800 / 1200");

    lifecycle.destroy();
  });

  it("keeps GIFs static in buffer while preloading original and plays live GIF only inside viewport", async () => {
    vi.useFakeTimers();
    const preloadImage = vi.fn(() => Promise.resolve());
    const { grid, lifecycle, viewportObserver, bufferObserver } = createHarness({ preloadImage });

    const item = buildGridCard(2, true);
    const card = item.querySelector<HTMLElement>(".meme-card")!;
    grid.append(item);
    lifecycle.refresh();

    // Enter buffer: waits bufferEnterDelayMs then mounts static thumbnail + warms original cache
    bufferObserver().emit(card, true);
    expect(preloadImage).not.toHaveBeenCalled();
    vi.advanceTimersByTime(85);
    await Promise.resolve();

    expect(card.dataset.viewportZone).toBe("buffer");
    expect(preloadImage).toHaveBeenCalledWith("/media/images/2.gif", expect.any(AbortSignal));
    expect(card.querySelector<HTMLImageElement>("[data-card-image]")?.getAttribute("src")).toBe(
      "/media/thumbnails/2.png",
    );

    // Enter viewport: switches to live GIF original
    viewportObserver().emit(card, true);
    expect(card.dataset.viewportZone).toBe("viewport");
    expect(card.querySelector<HTMLImageElement>("[data-card-image]")?.getAttribute("src")).toBe(
      "/media/images/2.gif",
    );

    lifecycle.destroy();
  });

  it("cancels speculative buffer preloads on fast scroll and aborts stale async responses", async () => {
    vi.useFakeTimers();
    let resolvePreload!: () => void;
    let capturedSignal!: AbortSignal;
    const preloadImage = vi.fn((_url: string, signal: AbortSignal) => {
      capturedSignal = signal;
      return new Promise<void>(resolve => {
        resolvePreload = resolve;
      });
    });
    const { grid, lifecycle, bufferObserver } = createHarness({ preloadImage });

    const fastItem = buildGridCard(3, false);
    const fastCard = fastItem.querySelector<HTMLElement>(".meme-card")!;
    grid.append(fastItem);
    lifecycle.refresh();

    // Flash through buffer quicker than bufferEnterDelayMs
    bufferObserver().emit(fastCard, true);
    vi.advanceTimersByTime(40);
    bufferObserver().emit(fastCard, false);
    vi.advanceTimersByTime(100);
    expect(preloadImage).not.toHaveBeenCalled();

    // Enter buffer long enough to trigger preload, then leave to far before preload resolves
    bufferObserver().emit(fastCard, true);
    vi.advanceTimersByTime(85);
    expect(preloadImage).toHaveBeenCalledTimes(1);
    bufferObserver().emit(fastCard, false);
    vi.advanceTimersByTime(360);

    expect(capturedSignal.aborted).toBe(true);
    resolvePreload();
    await Promise.resolve();
    expect(fastCard.dataset.viewportZone).toBe("far");
    expect(fastCard.querySelector("[data-card-image]")).toBeNull();

    lifecycle.destroy();
  });

  it("pins dragged cards in viewport and aborts buffer preloads when page becomes hidden", async () => {
    vi.useFakeTimers();
    let capturedSignal!: AbortSignal;
    const preloadImage = vi.fn((_url: string, signal: AbortSignal) => {
      capturedSignal = signal;
      return new Promise<void>(() => undefined);
    });
    const { grid, lifecycle, viewportObserver, bufferObserver } = createHarness({ preloadImage });

    const draggedItem = buildGridCard(4, false);
    const physics = draggedItem.querySelector<HTMLElement>(".meme-card-physics")!;
    const draggedCard = draggedItem.querySelector<HTMLElement>(".meme-card")!;
    const bufferItem = buildGridCard(5, false);
    const bufferCard = bufferItem.querySelector<HTMLElement>(".meme-card")!;
    grid.append(draggedItem, bufferItem);
    lifecycle.refresh();

    viewportObserver().emit(draggedCard, true);
    physics.classList.add("is-card-dragging");
    viewportObserver().emit(draggedCard, false);
    bufferObserver().emit(draggedCard, false);
    vi.advanceTimersByTime(500);
    expect(draggedCard.dataset.viewportZone).toBe("viewport");
    expect(draggedCard.querySelector("[data-card-image]")).not.toBeNull();

    // Buffer preload starts, then page goes to background
    bufferObserver().emit(bufferCard, true);
    vi.advanceTimersByTime(85);
    expect(preloadImage).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(capturedSignal.aborted).toBe(true);

    // Resumes buffer preload when tab returns to foreground
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(preloadImage).toHaveBeenCalledTimes(2);

    lifecycle.destroy();
  });
});
