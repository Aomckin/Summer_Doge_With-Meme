import type { MemeCardSize } from "./types";

export interface TabletopPose {
  x: number;
  y: number;
  rotate: number;
  zIndex: number;
}

const CARD_WIDTH_BY_SIZE: Record<MemeCardSize, number> = {
  small: 148,
  medium: 202,
  large: 248,
  "extra-large": 330,
};

function seededUnit(seed: number, salt: string): number {
  let hash = 2166136261;
  const key = `${seed}:${salt}`;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  hash += 0x6d2b79f5;
  hash = Math.imul(hash ^ (hash >>> 15), hash | 1);
  hash ^= hash + Math.imul(hash ^ (hash >>> 7), hash | 61);
  return ((hash ^ (hash >>> 14)) >>> 0) / 4294967296;
}

function validCardSize(value: string | undefined): MemeCardSize {
  return value === "small" || value === "large" || value === "extra-large"
    ? value
    : "medium";
}

/**
 * Manages the homepage "桌上摊牌" (tabletop scatter) layout on #meme-grid.
 * Stores base layout positions on .immersive-layout-item while keeping pointer
 * drag offsets on .meme-card-physics so card tilt and drunk physics remain intact.
 */
export class TabletopLayoutController {
  private active = false;
  private generation = 0;
  private topZ = 20;
  private mutating = false;
  private scatterTimer: ReturnType<typeof setTimeout> | null = null;
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;
  private observer: MutationObserver | null = null;
  private readonly draggedPoses = new Map<number, TabletopPose>();
  private readonly abortController = new AbortController();

  constructor(
    private readonly grid: HTMLElement,
    private readonly toggleButton: HTMLButtonElement,
    private readonly scatterButton: HTMLButtonElement,
    private readonly getWidth?: () => number,
  ) {
    this.syncButtons();
    if (typeof MutationObserver === "function") {
      this.observer = new MutationObserver(() => {
        if (!this.mutating && this.active) this.refresh();
      });
      this.observer.observe(this.grid, { childList: true });
    }
    window.addEventListener("resize", this.handleResize, {
      passive: true,
      signal: this.abortController.signal,
    });
  }

  isActive(): boolean {
    return this.active;
  }

  toggle(): boolean {
    if (this.active) this.deactivate();
    else this.activate();
    return this.active;
  }

  activate(): void {
    if (this.active) return;
    this.active = true;
    this.grid.dataset.tabletop = "active";
    this.syncButtons();
    this.refresh();
  }

  deactivate(): void {
    if (!this.active && this.grid.dataset.tabletop !== "active") return;
    this.active = false;
    delete this.grid.dataset.tabletop;
    delete this.grid.dataset.tabletopScattering;
    if (this.scatterTimer !== null) {
      clearTimeout(this.scatterTimer);
      this.scatterTimer = null;
    }
    this.draggedPoses.clear();
    this.clearStyles();
    this.syncButtons();
  }

  scatter(): void {
    if (!this.active) this.activate();
    this.generation += 1;
    this.draggedPoses.clear();
    this.topZ = 20;
    this.grid.dataset.tabletopScattering = "true";
    if (this.scatterTimer !== null) clearTimeout(this.scatterTimer);
    this.scatterTimer = setTimeout(() => {
      this.scatterTimer = null;
      delete this.grid.dataset.tabletopScattering;
    }, 380);
    this.refresh();
  }

  setDraggedPose(memeId: number, x: number, y: number, rotate: number): number {
    this.topZ += 1;
    const pose: TabletopPose = { x, y, rotate, zIndex: this.topZ };
    this.draggedPoses.set(memeId, pose);
    return pose.zIndex;
  }

  bringToFront(memeId: number): number {
    this.topZ += 1;
    const existing = this.draggedPoses.get(memeId);
    if (existing) existing.zIndex = this.topZ;
    return this.topZ;
  }

  refresh(): void {
    if (!this.active) return;
    const items = this.items();
    this.withMutationGuard(() => {
      if (items.length === 0) {
        this.grid.style.setProperty("--tabletop-height", "0px");
        return;
      }
      const containerWidth = this.width();
      const size = validCardSize(this.grid.dataset.cardSize);
      const pad = 20;
      const baseWidth = Math.min(CARD_WIDTH_BY_SIZE[size], Math.max(120, containerWidth - pad * 2));
      const colStep = baseWidth * 0.94;
      const cols = Math.max(2, Math.floor((containerWidth - pad * 2 + 12) / colStep));
      const usableWidth = containerWidth - pad * 2;
      const cellWidth = usableWidth / cols;
      const columnTops = new Array<number>(cols).fill(18);
      let maxBottom = 0;

      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        const card = item.querySelector<HTMLElement>("[data-meme-id]");
        const physics = item.querySelector<HTMLElement>(".meme-card-physics");
        const memeId = Number(item.dataset.immersiveLayoutId ?? card?.dataset.memeId);
        const w = Math.max(1, Number(card?.dataset.cardWidth) || 300);
        const h = Math.max(1, Number(card?.dataset.cardHeight) || 300);
        const estHeight = Math.min(baseWidth * 1.9, Math.max(96, baseWidth * (h / w)));

        // Pick shortest column with mild randomness so tabletop feels organic.
        let targetCol = 0;
        for (let c = 1; c < cols; c += 1) {
          if (columnTops[c] < columnTops[targetCol]) targetCol = c;
        }
        const seedKey = memeId + this.generation * 997;
        const jitterX = (seededUnit(seedKey, "x") - 0.5) * Math.min(44, cellWidth * 0.36);
        const jitterY = (seededUnit(seedKey, "y") - 0.5) * 26;
        const baseRotate = (seededUnit(seedKey, "r") - 0.5) * 13;
        const baseX = Math.max(
          pad,
          Math.min(containerWidth - baseWidth - pad, pad + targetCol * cellWidth + (cellWidth - baseWidth) / 2 + jitterX),
        );
        const baseY = Math.max(12, columnTops[targetCol] + jitterY);
        const defaultZ = Math.round(seededUnit(seedKey, "z") * 12) + 1;

        item.classList.add("tabletop-card-item");
        item.style.setProperty("--tabletop-x", `${baseX.toFixed(1)}px`);
        item.style.setProperty("--tabletop-y", `${baseY.toFixed(1)}px`);
        item.style.setProperty("--tabletop-width", `${baseWidth.toFixed(1)}px`);
        item.style.setProperty("--tabletop-rotate", `${baseRotate.toFixed(2)}deg`);

        const dragged = Number.isFinite(memeId) ? this.draggedPoses.get(memeId) : undefined;
        item.style.zIndex = String(dragged?.zIndex ?? defaultZ);
        if (physics) {
          if (dragged) {
            physics.style.setProperty("--card-drag-x", `${dragged.x.toFixed(1)}px`);
            physics.style.setProperty("--card-drag-y", `${dragged.y.toFixed(1)}px`);
            physics.style.setProperty("--card-drag-rotate", `${dragged.rotate.toFixed(2)}deg`);
          } else {
            physics.style.removeProperty("--card-drag-x");
            physics.style.removeProperty("--card-drag-y");
            physics.style.removeProperty("--card-drag-rotate");
          }
        }

        columnTops[targetCol] = baseY + estHeight + 22;
        maxBottom = Math.max(maxBottom, baseY + estHeight + 36, dragged ? baseY + dragged.y + estHeight + 36 : 0);
      }

      this.grid.style.setProperty("--tabletop-height", `${Math.ceil(maxBottom)}px`);
    });
  }

  destroy(): void {
    this.abortController.abort();
    this.observer?.disconnect();
    this.observer = null;
    if (this.resizeTimer !== null) {
      clearTimeout(this.resizeTimer);
      this.resizeTimer = null;
    }
    this.deactivate();
  }

  private syncButtons(): void {
    this.toggleButton.classList.toggle("is-active", this.active);
    this.toggleButton.setAttribute("aria-pressed", String(this.active));
    this.scatterButton.hidden = !this.active;
  }

  private clearStyles(): void {
    this.withMutationGuard(() => {
      for (const item of this.items()) {
        item.classList.remove("tabletop-card-item");
        item.style.removeProperty("--tabletop-x");
        item.style.removeProperty("--tabletop-y");
        item.style.removeProperty("--tabletop-width");
        item.style.removeProperty("--tabletop-rotate");
        item.style.removeProperty("z-index");
        const physics = item.querySelector<HTMLElement>(".meme-card-physics");
        physics?.style.removeProperty("--card-drag-x");
        physics?.style.removeProperty("--card-drag-y");
        physics?.style.removeProperty("--card-drag-rotate");
      }
      this.grid.style.removeProperty("--tabletop-height");
    });
  }

  private items(): HTMLElement[] {
    return [...this.grid.children].filter(
      (element): element is HTMLElement =>
        element instanceof HTMLElement && element.classList.contains("immersive-layout-item"),
    );
  }

  private width(): number {
    const measured = this.getWidth?.() ?? this.grid.clientWidth;
    return Number.isFinite(measured) && measured > 0 ? measured : 960;
  }

  private withMutationGuard(operation: () => void): void {
    this.mutating = true;
    operation();
    queueMicrotask(() => {
      this.observer?.takeRecords();
      this.mutating = false;
    });
  }

  private readonly handleResize = (): void => {
    if (!this.active) return;
    if (this.resizeTimer !== null) clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => {
      this.resizeTimer = null;
      this.refresh();
    }, 90);
  };
}
