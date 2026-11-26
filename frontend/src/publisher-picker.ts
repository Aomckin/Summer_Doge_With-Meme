import { ApiError, listMemePage, semanticSearch } from "./api";
import { clampPage, memePageSizeOptions, paginationMarkup } from "./pagination";
import { newPostId } from "./publisher-autosave";
import type { MemeImageResponse, MemePageSize, MemeResponse, PostItem, PostSummary, VaultSummary } from "./types";
import { escapeHtml } from "./ui";

export type GalleryDestination = { postId: number } | { newTitle: string };

export interface PickerImageMarkers {
  existingImageIds?: ReadonlySet<number>;
  otherImageIds?: ReadonlySet<number>;
}

type PickerOptions = {
  source?: never;
  drafts?: never;
  single?: boolean;
  existingImageIds?: ReadonlySet<number>;
  otherImageIds?: ReadonlySet<number>;
  resolveMarkers?: never;
  submit(items: PostItem[]): void | Promise<void>;
} | {
  source?: readonly MemeResponse[];
  drafts: PostSummary[];
  single?: never;
  existingImageIds?: ReadonlySet<number>;
  otherImageIds?: ReadonlySet<number>;
  resolveMarkers?: (destination: GalleryDestination, signal: AbortSignal) => Promise<PickerImageMarkers>;
  submit(items: PostItem[], destination: GalleryDestination): Promise<void>;
};

export function publisherMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : "请求失败，请重试";
}

export class PublisherPicker {
  private readonly dialog = document.createElement("dialog");
  private readonly selected = new Map<number, PostItem>();
  private readonly visible = new Map<number, PostItem>();
  private options: PickerOptions | null = null;
  private request: AbortController | null = null;
  private markerRequest: AbortController | null = null;
  private existingImageIds: ReadonlySet<number> | undefined;
  private otherImageIds: ReadonlySet<number> | undefined;
  private page = 1;
  private pageSize: MemePageSize = 24;
  private totalPages = 0;
  private query = "";
  private loading = false;
  private busy = false;

  constructor(private readonly vaults: () => VaultSummary[], private readonly currentVault: () => number | undefined) {
    this.dialog.className = "settings-dialog publisher-picker";
    this.dialog.setAttribute("aria-label", "选取帖文图片");
    this.dialog.innerHTML = `<div class="publisher-shell settings-shell publisher-picker-shell">
      <header class="publisher-bar publisher-heading settings-header">
        <div class="publisher-title-group">
          <h2 data-picker-title>选图</h2>
          <p class="publisher-subtitle" data-picker-subtitle>支持跨仓库、跨页多选，已在本帖或其他帖文使用过的图片会标记提醒。</p>
        </div>
        <button type="button" class="icon-button" data-picker-close aria-label="关闭选图">×</button>
      </header>
      <div class="publisher-picker-body">
        <form class="publisher-picker-search" data-picker-search>
          <label class="publisher-field-inline"><span>仓库</span><select name="vault"></select></label>
          <label class="publisher-field-inline"><span>搜索方式</span><select name="search-mode"><option value="keyword">关键词</option><option value="semantic">语义</option></select></label>
          <label class="publisher-field-grow"><span>查询</span><input type="search" name="q" maxlength="500" autocomplete="off"></label>
          <button type="submit" class="button button-secondary">搜索</button>
        </form>
        <div class="publisher-picker-toolbar">
          <div class="publisher-bar">
            <span class="publisher-count-pill" data-picker-count role="status">已选 0 张</span>
            <button type="button" class="button button-ghost" data-picker-select-page>全选本页</button>
            <button type="button" class="button button-ghost" data-picker-clear>清空已选</button>
          </div>
          <label class="publisher-field-inline" data-picker-page-size-field><span>每页素材</span><select name="picker-page-size">${memePageSizeOptions}</select></label>
        </div>
        <div class="publisher-picker-results" data-picker-results aria-label="搜索结果"></div>
        <footer class="publisher-picker-footer">
          <nav class="pagination" data-picker-pages aria-label="选图分页"></nav>
          <div class="publisher-picker-commit">
            <div class="publisher-picker-destination" data-picker-destination>
              <label class="publisher-field-inline"><span>添加到</span><select name="destination"></select></label>
              <label class="publisher-field-grow" data-picker-new-title-wrap hidden>
                <span>新帖文标题</span>
                <input type="text" name="new-post-title" maxlength="255" placeholder="新帖文标题（可留空）">
              </label>
            </div>
            <button type="button" class="button button-primary" data-picker-confirm>添加所选图片</button>
          </div>
          <p class="form-error" data-picker-error role="alert" hidden></p>
        </footer>
      </div>
    </div>`;
    document.body.append(this.dialog);
    this.dialog.addEventListener("close", () => {
      if (!this.dialog.open) {
        this.request?.abort();
        this.markerRequest?.abort();
      }
    });
    this.dialog.addEventListener("cancel", event => { if (this.busy) event.preventDefault(); });
    this.dialog.addEventListener("submit", event => {
      event.preventDefault();
      const query = this.node<HTMLInputElement>('input[name="q"]').value.trim();
      if (this.semanticMode && [...query].length < 2) {
        this.setError("请输入至少 2 个字符进行语义搜索");
        return;
      }
      this.query = query;
      void this.load(1);
    });
    this.dialog.addEventListener("keydown", event => {
      const field = event.target;
      if (event.key === "Enter" && field instanceof HTMLInputElement && field.matches("[data-page-input]")) {
        event.preventDefault();
        if (field.value.trim()) this.goToPage(Number(field.value));
      }
    });
    this.dialog.addEventListener("click", event => {
      const button = (event.target as Element).closest<HTMLButtonElement>("button");
      if (!button || this.busy) return;
      if (button.hasAttribute("data-picker-close")) this.dialog.close();
      if (button.hasAttribute("data-page")) this.goToPage(Number(button.dataset.page));
      if (button.hasAttribute("data-picker-select-page")) this.selectVisible();
      if (button.hasAttribute("data-picker-clear")) this.clearSelected();
      if (button.hasAttribute("data-picker-confirm")) void this.submit();
    });
    this.dialog.addEventListener("change", event => {
      const field = event.target as HTMLInputElement | HTMLSelectElement;
      if (field.name === "vault") {
        const wasSemantic = this.semanticMode;
        this.syncSearchControls();
        if (wasSemantic && !this.semanticMode) this.query = "";
        void this.load(1);
      } else if (field.name === "search-mode") {
        this.query = "";
        this.syncSearchControls();
        void this.load(1);
      } else if (field.name === "picker-page-size") {
        const size = Number(field.value);
        if (size === 24 || size === 48 || size === 96) {
          this.pageSize = size;
          void this.load(1);
        }
      } else if (field.name === "destination") {
        this.syncDestinationControls();
        void this.refreshMarkers();
      } else if (field.name === "post-image" && field instanceof HTMLInputElement) {
        const item = this.visible.get(Number(field.value));
        if (!item) return;
        if (this.options?.single) this.selected.clear();
        if (field.checked) this.selected.set(item.meme_image_id, item);
        else this.selected.delete(item.meme_image_id);
        this.renderCount();
      }
    });
  }

  private node<T extends HTMLElement>(selector: string): T {
    return this.dialog.querySelector<T>(selector)!;
  }

  private get semanticMode(): boolean {
    return this.node<HTMLSelectElement>('select[name="search-mode"]').value === "semantic";
  }

  private get vaultId(): number | undefined {
    return Number(this.node<HTMLSelectElement>('select[name="vault"]').value) || undefined;
  }

  private syncSearchControls(): void {
    const mode = this.node<HTMLSelectElement>('select[name="search-mode"]');
    const semantic = mode.options[1];
    const vault = this.vaults().find(item => item.id === this.vaultId);
    semantic.hidden = semantic.disabled = vault?.capabilities?.semanticSearch !== true;
    if (semantic.disabled) mode.value = "keyword";
    this.node<HTMLInputElement>('input[name="q"]').placeholder = this.semanticMode ? "描述想找的图片" : "搜索素材标题、描述或标签";
  }

  private syncDestinationControls(): void {
    const hasDrafts = Boolean(this.options?.drafts);
    const destination = this.node<HTMLSelectElement>('select[name="destination"]');
    const newWrap = this.node("[data-picker-new-title-wrap]");
    newWrap.hidden = !hasDrafts || destination.value !== "__new__";
  }

  private goToPage(value: number): void {
    if (this.loading || this.busy || !this.totalPages) return;
    const page = clampPage(value, this.totalPages);
    if (page !== this.page) void this.load(page);
  }

  private selectVisible(): void {
    if (this.loading || this.busy || this.options?.single || this.visible.size === 0) return;
    for (const [id, item] of this.visible.entries()) {
      this.selected.set(id, item);
    }
    for (const checkbox of this.dialog.querySelectorAll<HTMLInputElement>('input[name="post-image"]')) {
      checkbox.checked = true;
    }
    this.renderCount();
  }

  private clearSelected(): void {
    if (this.busy || this.selected.size === 0) return;
    this.selected.clear();
    for (const input of this.dialog.querySelectorAll<HTMLInputElement>('input[name="post-image"]')) {
      input.checked = false;
    }
    this.renderCount();
  }

  open(options: PickerOptions): void {
    if (this.dialog.open) return;
    this.markerRequest?.abort();
    this.options = options;
    this.existingImageIds = options.existingImageIds;
    this.otherImageIds = options.otherImageIds;
    this.selected.clear();
    this.query = "";
    this.page = 1;
    this.totalPages = 0;
    this.node("[data-picker-title]").textContent = options.single
      ? "替换图片"
      : (options.drafts ? "添加到帖文" : "选取帖文图片");
    this.node("[data-picker-subtitle]").textContent = options.single
      ? "选择 1 张新图片替换当前条目，原有逐图文案会保留。"
      : (options.source
        ? "挑选要加入帖文的图片（多图素材可精确选择子图），已用过的图片会标记提醒。"
        : (options.drafts
          ? "挑选要加入帖文的图片，支持跨仓库、跨页与搜索多选，已用过的图片会标记提醒。"
          : "支持跨仓库、跨页多选，已在本帖或其他帖文使用过的图片会标记提醒。"));
    const search = this.node<HTMLFormElement>("[data-picker-search]");
    search.hidden = Boolean(options.source);
    search.reset();
    const availableVaults = this.vaults();
    const vaultSelect = this.node<HTMLSelectElement>('select[name="vault"]');
    vaultSelect.replaceChildren(...availableVaults.map(vault => new Option(vault.name, String(vault.id))));
    const current = this.currentVault();
    if (current !== undefined && availableVaults.some(vault => vault.id === current)) vaultSelect.value = String(current);
    this.syncSearchControls();
    this.node<HTMLSelectElement>('select[name="picker-page-size"]').value = String(this.pageSize);
    this.node("[data-picker-page-size-field]").hidden = Boolean(options.source && options.source.length <= 24);
    this.node("[data-picker-select-page]").hidden = Boolean(options.single);
    this.node("[data-picker-clear]").hidden = Boolean(options.single);

    const destinationWrap = this.node("[data-picker-destination]");
    const destination = this.node<HTMLSelectElement>('select[name="destination"]');
    const newTitleInput = this.node<HTMLInputElement>('input[name="new-post-title"]');
    newTitleInput.value = "";
    if (options.drafts) {
      const draftOptions = options.drafts.map(post => new Option(post.title || "未命名帖文", String(post.id)));
      destination.replaceChildren(...draftOptions, new Option("+ 新建帖文并添加", "__new__"));
      destination.value = options.drafts.length ? String(options.drafts[0].id) : "__new__";
    } else {
      destination.replaceChildren();
    }
    destinationWrap.hidden = !options.drafts;
    this.syncDestinationControls();

    this.node<HTMLButtonElement>("[data-picker-confirm]").textContent = options.single ? "确认替换" : "添加所选图片";
    this.dialog.showModal();
    void this.load(1);
  }

  private async load(page: number): Promise<void> {
    const options = this.options!;
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    const results = this.node("[data-picker-results]");
    this.loading = true;
    this.renderPagination();
    this.renderCount();
    results.setAttribute("aria-busy", "true");
    results.textContent = "正在加载图片…";
    results.scrollTop = 0;
    this.visible.clear();
    this.setError("");
    try {
      let response: { items: readonly MemeResponse[]; page: number; total_pages: number };
      if (options.source) {
        const start = (page - 1) * this.pageSize;
        response = { items: options.source.slice(start, start + this.pageSize), page,
          total_pages: Math.ceil(options.source.length / this.pageSize) };
      } else if (this.semanticMode) {
        if (!this.query) {
          results.innerHTML = '<div class="publisher-picker-empty">输入自然语言描述后点击「搜索」，即可按语义挑选相关图片。</div>';
          this.page = 1;
          this.totalPages = 0;
          return;
        }
        const matching = await semanticSearch({ query: this.query, tags: [], template_id: null,
          page, page_size: this.pageSize, vaultId: this.vaultId, signal: request.signal });
        response = { ...matching, items: matching.items.map(item => item.meme) };
      } else {
        response = await listMemePage({ q: this.query, page, pageSize: this.pageSize,
          sort: "default", vaultId: this.vaultId, signal: request.signal });
      }
      if (request.signal.aborted || this.request !== request || !this.dialog.open) return;
      this.page = response.page;
      this.totalPages = response.total_pages;
      const groups = response.items.flatMap(meme => meme.images.map(image => this.option(
        meme,
        image,
        Boolean(options.single),
      )));
      results.innerHTML = groups.join("") || '<div class="publisher-picker-empty">没有找到可选图片</div>';
    } catch (error) {
      if (request.signal.aborted || this.request !== request || !this.dialog.open) return;
      this.totalPages = 0;
      results.textContent = "";
      this.setError(publisherMessage(error));
    } finally {
      if (this.request === request && !request.signal.aborted && this.dialog.open) {
        this.loading = false;
        results.removeAttribute("aria-busy");
        this.renderPagination();
        this.renderCount();
      }
    }
  }

  private renderPagination(): void {
    this.node("[data-picker-pages]").innerHTML = paginationMarkup(this.page, this.totalPages, this.loading);
  }

  private async refreshMarkers(): Promise<void> {
    const resolve = this.options?.resolveMarkers;
    if (!resolve || !this.dialog.open) return;
    this.markerRequest?.abort();
    const request = new AbortController();
    this.markerRequest = request;
    const destinationValue = this.node<HTMLSelectElement>('select[name="destination"]').value;
    const destination: GalleryDestination = destinationValue === "__new__"
      ? { newTitle: this.node<HTMLInputElement>('input[name="new-post-title"]').value.trim() }
      : { postId: Number(destinationValue) };
    try {
      const markers = await resolve(destination, request.signal);
      if (request.signal.aborted || this.markerRequest !== request || !this.dialog.open) return;
      this.existingImageIds = markers.existingImageIds;
      this.otherImageIds = markers.otherImageIds;
      this.updateChoiceBadges();
    } catch {
      // Badge hints are non-blocking; ignore cancelled or failed marker refreshes.
    }
  }

  private badgeText(imageId: number): string {
    const inCurrentPost = this.existingImageIds?.has(imageId) === true;
    const inOtherPosts = this.otherImageIds?.has(imageId) === true;
    return inCurrentPost
      ? (inOtherPosts ? "本帖及其他帖文已用" : "已在本帖")
      : (inOtherPosts ? "已在其他帖文" : "");
  }

  private updateChoiceBadges(): void {
    for (const choice of this.dialog.querySelectorAll<HTMLLabelElement>(".publisher-choice")) {
      const input = choice.querySelector<HTMLInputElement>('input[name="post-image"]');
      const media = choice.querySelector<HTMLElement>(".publisher-choice-media");
      if (!input || !media) continue;
      const badge = this.badgeText(Number(input.value));
      if (badge) choice.title = badge;
      else choice.removeAttribute("title");
      const current = media.querySelector<HTMLElement>(".publisher-choice-badge");
      if (badge) {
        if (current) {
          current.setAttribute("aria-label", badge);
        } else {
          const mark = document.createElement("span");
          mark.className = "publisher-choice-badge";
          mark.setAttribute("role", "img");
          mark.setAttribute("aria-label", badge);
          media.append(mark);
        }
      } else {
        current?.remove();
      }
    }
  }

  private option(meme: MemeResponse, image: MemeImageResponse, single: boolean): string {
    const item = this.selected.get(image.id) ?? {
      id: newPostId(), position: 0, meme_id: meme.id, meme_image_id: image.id, caption: "",
      meme_title: meme.title, image_url: image.image_url, thumbnail_url: image.thumbnail_url,
    };
    this.visible.set(image.id, item);
    const label = `${meme.title || "图片"}${meme.images.length > 1 ? ` · 图 ${image.position + 1}` : ""}`;
    const badge = this.badgeText(image.id);
    return `<label class="publisher-choice"${badge ? ` title="${badge}"` : ""}>
      <div class="publisher-choice-media">
        <img src="${escapeHtml(image.thumbnail_url ?? image.image_url)}" alt="" loading="lazy">
        ${badge ? `<span class="publisher-choice-badge" role="img" aria-label="${badge}"></span>` : ""}
      </div>
      <span class="publisher-choice-label">
        <input type="${single ? "radio" : "checkbox"}" name="post-image" value="${image.id}" ${this.selected.has(image.id) ? "checked" : ""}>
        <span>${escapeHtml(label)}</span>
      </span>
    </label>`;
  }

  private renderCount(): void {
    this.node("[data-picker-count]").textContent = `已选 ${this.selected.size} 张`;
    this.node<HTMLButtonElement>("[data-picker-confirm]").disabled = this.busy || this.loading || this.selected.size === 0;
    this.node<HTMLButtonElement>("[data-picker-select-page]").disabled = this.busy || this.loading || this.visible.size === 0;
    this.node<HTMLButtonElement>("[data-picker-clear]").disabled = this.busy || this.selected.size === 0;
  }

  private setError(message: string): void {
    const error = this.node("[data-picker-error]");
    error.hidden = !message;
    error.textContent = message;
  }

  private async submit(): Promise<void> {
    if (this.busy || this.loading || this.selected.size === 0) return;
    const options = this.options!;
    this.busy = true;
    this.setError("");
    const controls = this.dialog.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>("input, button, select");
    const enabled = [...controls].filter(control => !control.disabled);
    for (const control of enabled) control.disabled = true;
    try {
      const items = [...this.selected.values()];
      if (options.drafts) {
        const destinationValue = this.node<HTMLSelectElement>('select[name="destination"]').value;
        const destination: GalleryDestination = destinationValue === "__new__"
          ? { newTitle: this.node<HTMLInputElement>('input[name="new-post-title"]').value.trim() }
          : { postId: Number(destinationValue) };
        await options.submit(items, destination);
      } else {
        await options.submit(items);
      }
      this.dialog.close();
    } catch (error) {
      this.setError(publisherMessage(error));
    } finally {
      this.busy = false;
      for (const control of enabled) control.disabled = false;
      this.renderCount();
    }
  }

  destroy(): void {
    this.request?.abort();
    this.markerRequest?.abort();
    this.dialog.close();
    this.dialog.remove();
  }
}
