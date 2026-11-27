import type { MemeResponse, VaultSummary } from "./types";
import { escapeHtml } from "./ui";
import { profileForVault } from "./vault-profile";

export interface RandomDrawCallbacks {
  onReroll: () => void;
  onOpenViewer: (meme: MemeResponse) => void;
  onCopy?: (meme: MemeResponse, button: HTMLButtonElement) => void;
}

export interface RandomDrawOptions {
  reducedMotion?: boolean;
  reelDelaysMs?: readonly number[];
  random?: () => number;
}

const DEFAULT_REEL_DELAYS = [55, 75, 100, 130, 170] as const;

function prefersReducedMotion(): boolean {
  const docReduced = document.documentElement.dataset.cardMotion === "off";
  const mediaReduced = typeof matchMedia === "function"
    && matchMedia("(prefers-reduced-motion: reduce)").matches;
  return docReduced || mediaReduced;
}

function assetLabel(meme: MemeResponse, vault: VaultSummary | null): string {
  const vocab = profileForVault(vault).vocabulary;
  const no = meme.vault_asset_no ?? meme.id;
  return `${vocab.assetSingular.toUpperCase()} #${no}`;
}

export class RandomDrawController {
  private overlay: HTMLElement | null = null;
  private reelTimer: ReturnType<typeof setTimeout> | null = null;
  private activeMeme: MemeResponse | null = null;
  private activeVault: VaultSummary | null = null;
  private abortController: AbortController | null = null;

  constructor(
    private readonly callbacks: RandomDrawCallbacks,
    private readonly options: RandomDrawOptions = {},
  ) {}

  isOpen(): boolean {
    return this.overlay !== null;
  }

  present(
    meme: MemeResponse,
    pool: readonly MemeResponse[],
    vault: VaultSummary | null = null,
  ): void {
    this.clearTimers();
    this.activeMeme = meme;
    this.activeVault = vault;
    const host = this.ensureOverlay();
    const reduced = this.options.reducedMotion ?? prefersReducedMotion();
    const delays = this.options.reelDelaysMs ?? DEFAULT_REEL_DELAYS;
    const reelFrames = this.pickReelFrames(meme, pool, delays.length);

    if (reduced || reelFrames.length === 0) {
      this.renderRevealed(host, meme, vault);
      return;
    }

    this.renderRolling(host, reelFrames[0], meme, vault);
    let step = 0;
    const advance = () => {
      if (!this.overlay || this.activeMeme !== meme) return;
      step += 1;
      if (step < reelFrames.length) {
        const img = this.overlay.querySelector<HTMLImageElement>("[data-draw-reel-image]");
        if (img) img.src = reelFrames[step];
        this.reelTimer = setTimeout(advance, delays[step] ?? delays[delays.length - 1]);
      } else {
        this.reelTimer = null;
        this.renderRevealed(this.overlay, meme, this.activeVault);
      }
    };
    this.reelTimer = setTimeout(advance, delays[0]);
  }

  close(): void {
    this.clearTimers();
    this.abortController?.abort();
    this.abortController = null;
    this.overlay?.remove();
    this.overlay = null;
    this.activeMeme = null;
  }

  destroy(): void {
    this.close();
  }

  private clearTimers(): void {
    if (this.reelTimer !== null) {
      clearTimeout(this.reelTimer);
      this.reelTimer = null;
    }
  }

  private pickReelFrames(
    target: MemeResponse,
    pool: readonly MemeResponse[],
    limit: number,
  ): string[] {
    const candidates: string[] = [];
    const seen = new Set<string>();
    const targetSrc = target.thumbnail_url ?? target.image_url;
    for (const item of pool) {
      if (item.id === target.id) continue;
      const src = item.thumbnail_url ?? item.image_url;
      if (!src || src === targetSrc || seen.has(src)) continue;
      seen.add(src);
      candidates.push(src);
    }
    const rand = this.options.random ?? Math.random;
    for (let i = candidates.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.max(0, Math.min(0.999999999, rand())) * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    return candidates.slice(0, limit);
  }

  private ensureOverlay(): HTMLElement {
    if (this.overlay && this.overlay.isConnected) return this.overlay;
    this.abortController?.abort();
    const controller = new AbortController();
    this.abortController = controller;

    const overlay = document.createElement("div");
    overlay.className = "random-draw-backdrop";
    overlay.setAttribute("data-random-draw", "");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "random-draw-title");

    overlay.addEventListener("click", (event) => {
      const target = event.target;
      if (target === overlay) {
        this.close();
        return;
      }
      if (!(target instanceof Element)) return;
      if (target.closest("[data-draw-close]")) {
        this.close();
      } else if (target.closest("[data-draw-reroll]")) {
        this.callbacks.onReroll();
      } else if (target.closest("[data-draw-viewer]") && this.activeMeme) {
        const meme = this.activeMeme;
        this.close();
        this.callbacks.onOpenViewer(meme);
      } else {
        const copyButton = target.closest<HTMLButtonElement>("[data-draw-copy]");
        if (copyButton && this.activeMeme) {
          this.callbacks.onCopy?.(this.activeMeme, copyButton);
        }
      }
    }, { signal: controller.signal });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && this.overlay) {
        event.preventDefault();
        this.close();
      }
    }, { signal: controller.signal });

    document.body.append(overlay);
    this.overlay = overlay;
    return overlay;
  }

  private renderRolling(
    host: HTMLElement,
    firstSrc: string,
    target: MemeResponse,
    vault: VaultSummary | null,
  ): void {
    const label = assetLabel(target, vault);
    host.dataset.drawStage = "rolling";
    host.innerHTML = `
      <div class="random-draw-card is-rolling">
        <div class="random-draw-stage-bar">
          <span class="random-draw-badge">${escapeHtml(label)}</span>
          <span class="random-draw-status">正在抽取手气…</span>
        </div>
        <div class="random-draw-media">
          <img data-draw-reel-image src="${escapeHtml(firstSrc)}" alt="">
        </div>
        <div class="random-draw-meta">
          <h2 id="random-draw-title">正在揭晓…</h2>
        </div>
      </div>
    `;
  }

  private renderRevealed(
    host: HTMLElement,
    meme: MemeResponse,
    vault: VaultSummary | null,
  ): void {
    const isGif = meme.mime_type === "image/gif";
    const tags = meme.tags.slice(0, 4);
    const label = assetLabel(meme, vault);
    host.dataset.drawStage = "revealed";
    host.innerHTML = `
      <div class="random-draw-card is-revealed">
        <div class="random-draw-stage-bar">
          <span class="random-draw-badge">${escapeHtml(label)}</span>
          <div class="random-draw-chips">
            ${isGif ? '<span class="random-draw-pill">GIF</span>' : ""}
            ${meme.image_count > 1 ? `<span class="random-draw-pill">${meme.image_count} 张</span>` : ""}
          </div>
          <button type="button" class="icon-button random-draw-close-icon" data-draw-close aria-label="收起抽卡结果">×</button>
        </div>
        <div class="random-draw-media">
          <img src="${escapeHtml(meme.image_url)}" alt="${escapeHtml(meme.title)}">
        </div>
        <div class="random-draw-meta">
          <h2 id="random-draw-title">${escapeHtml(meme.title || "未命名")}</h2>
          ${tags.length ? `<div class="random-draw-tags">${tags.map(tag => `<span class="tag">${escapeHtml(tag.name)}</span>`).join("")}</div>` : ""}
        </div>
        <div class="random-draw-actions">
          <button type="button" class="button button-primary" data-draw-reroll>再来一发</button>
          <button type="button" class="button button-secondary" data-draw-viewer>查看大图</button>
          ${this.callbacks.onCopy ? `<button type="button" class="button button-secondary" data-draw-copy ${isGif ? 'disabled title="不支持直接复制 GIF，请使用详情下载"' : ""}>复制图片</button>` : ""}
          <button type="button" class="button button-ghost" data-draw-close>收起</button>
        </div>
      </div>
    `;
    host.querySelector<HTMLButtonElement>("[data-draw-reroll]")?.focus({ preventScroll: true });
  }
}
