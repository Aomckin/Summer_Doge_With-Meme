import { ApiError, listCaptions, publisherApi } from "./api";
import { clearPublisherRecovery, newPostId, postContent, postItemInput, PublisherAutosave } from "./publisher-autosave";
import { publisherMessage, PublisherPicker, type PickerImageMarkers } from "./publisher-picker";
import { showToast } from "./toast";
import type {
  MemeResponse, PostDraft, PostItem, PostSummary, PublishAction, PublishAttempt,
  PublisherInfo, PublisherLogin, PublishRequest, VaultSummary,
} from "./types";
import { escapeHtml } from "./ui";
import "./styles/publisher.css";

const ACTIONS: Record<PublishAction, string> = {
  export: "导出发布包 ZIP", prepare: "本地准备", dry_run: "试运行",
  remote_draft: "创建远端草稿", publish: "发布到平台",
};
const STATUSES: Record<PublishAttempt["status"], string> = {
  queued: "排队中", running: "执行中", prepared: "已在本地准备",
  remote_draft: "已创建远端草稿", published: "平台已确认发布", failed: "失败", unknown: "结果未知",
};
const CAPABILITIES: Record<string, string> = {
  image_text: "图文", multiple_images: "多图", gif: "GIF", external_url: "返回链接",
  preview: "平台预览", ...ACTIONS,
};
const LIMIT = 500;
const TITLE_LIMIT = 255;
const TEXT_LIMIT = 50000;
const CAPTION_LIMIT = 12000;

type WorkspaceTab = "compose" | "preview" | "delivery";

interface PendingConfirm {
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void> | void;
}

export function formatPublisherBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Number((bytes / 1024).toFixed(1))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${Number((bytes / (1024 * 1024)).toFixed(1))} MB`;
  return `${Number((bytes / (1024 * 1024 * 1024)).toFixed(2))} GB`;
}

export class PublisherWorkspace {
  private readonly dialog = document.createElement("dialog");
  private readonly picker: PublisherPicker;
  private readonly captionDialog = document.createElement("dialog");
  private captionRequest: AbortController | null = null;
  private loginRequest: AbortController | null = null;
  private loginPoll: ReturnType<typeof setTimeout> | undefined;
  private readonly lifecycle = new AbortController();
  private read: AbortController | null = null;
  private poll: ReturnType<typeof setTimeout> | undefined;
  private autosave: PublisherAutosave | null = null;
  private posts: PostSummary[] = [];
  private plugins: PublisherInfo[] = [];
  private attempts: PublishAttempt[] = [];
  private pending: PublishRequest | null = null;
  private pendingConfirm: PendingConfirm | null = null;
  private activeTab: WorkspaceTab = "compose";
  private busy = false;
  private loadingHistory = false;
  private moreHistory = false;
  private dragId: string | null = null;

  constructor(vaults: () => VaultSummary[], currentVault: () => number | undefined) {
    this.picker = new PublisherPicker(vaults, currentVault);
    this.dialog.className = "settings-dialog publisher-workspace";
    this.dialog.setAttribute("aria-label", "帖文工作台");
    this.dialog.innerHTML = `<div class="publisher-shell settings-shell publisher-workspace-shell">
      <header class="publisher-bar publisher-heading settings-header">
        <div class="publisher-title-group">
          <h2 data-workspace-title>帖文工作台</h2>
          <p class="publisher-subtitle" data-workspace-subtitle>编排图片与逐图文案、预览结构，并通过统一 Bridge 导出或交付插件。</p>
        </div>
        <button type="button" class="icon-button" aria-label="关闭" data-publisher-action="close">×</button>
      </header>
      <p class="form-error" data-publisher-error role="alert" hidden></p>
      <div class="publisher-confirm" data-confirm-bar role="alertdialog" aria-modal="false" hidden>
        <p data-confirm-message></p>
        <div class="publisher-bar">
          <button type="button" class="button button-ghost" data-publisher-action="confirm-cancel">取消</button>
          <button type="button" class="button button-primary" data-publisher-action="confirm-accept">确认</button>
        </div>
      </div>
      <div class="publisher-layout" data-workspace-editor>
        <aside class="publisher-sidebar" aria-label="帖文列表">
          <div class="publisher-sidebar-head">
            <button type="button" class="button button-primary" data-publisher-action="new">新建帖文</button>
            <span class="publisher-sidebar-count" data-post-count>0 篇</span>
          </div>
          <div class="publisher-posts" data-posts></div>
        </aside>
        <div class="publisher-workspace-body">
          <div class="library-empty-state publisher-empty-workspace" data-no-post>
            <strong>还没有打开任何帖文</strong>
            <span>从左侧选择已有草稿，或直接新建一篇帖文开始编排图文。</span>
            <button type="button" class="button button-primary" data-publisher-action="new">新建帖文</button>
          </div>
          <section data-publisher-editor aria-label="帖文编辑器" hidden>
            <div class="publisher-editor-header">
              <div class="publisher-status-group">
                <span class="publisher-count-pill" data-item-count>0 张图片</span>
                <span class="publisher-save-pill" data-save-status role="status">已保存</span>
                <span class="publisher-limit-pill" data-workspace-limit hidden></span>
              </div>
              <div class="publisher-bar">
                <button type="button" class="button button-ghost" data-publisher-action="save">立即保存</button>
                <button type="button" class="button button-ghost" data-publisher-action="move-to-top">移到顶端</button>
                <button type="button" class="button button-ghost" data-publisher-action="copy">复制帖文</button>
                <button type="button" class="button button-danger" data-publisher-action="delete">删除</button>
              </div>
            </div>
            <div class="publisher-recovery-banner" data-recovery hidden>
              <span>服务器已有较新版本，当前展示的是本页未提交的恢复内容。</span>
              <div class="publisher-bar">
                <button type="button" class="button button-secondary" data-publisher-action="reload">读取服务器版本</button>
                <button type="button" class="button button-secondary" data-publisher-action="recover-copy">另存为新帖文</button>
              </div>
            </div>
            <div class="publisher-tabs-bar">
              <div class="publisher-tabs" role="tablist" aria-label="工作台视图" data-workspace-tabs>
                <button type="button" role="tab" class="publisher-tab is-active" data-publisher-action="tab" data-tab="compose" aria-selected="true">
                  <span>编排内容</span><small data-tab-compose-count>0</small>
                </button>
                <button type="button" role="tab" class="publisher-tab" data-publisher-action="tab" data-tab="preview" aria-selected="false">
                  <span>图文预览</span>
                </button>
                <button type="button" role="tab" class="publisher-tab" data-publisher-action="tab" data-tab="delivery" aria-selected="false">
                  <span>发布与历史</span><small data-tab-delivery-count hidden></small>
                </button>
              </div>
            </div>
            <div class="publisher-tab-panel" data-tab-panel="compose" role="tabpanel">
              <div class="publisher-meta-card">
                <label>
                  <span class="publisher-label-row"><span>标题</span><small data-char-count="title">0 / ${TITLE_LIMIT}</small></span>
                  <input name="title" maxlength="${TITLE_LIMIT}" placeholder="输入帖文标题（可选）">
                </label>
                <label>
                  <span class="publisher-label-row"><span>正文开头</span><small data-char-count="intro_text">0 / ${TEXT_LIMIT}</small></span>
                  <textarea name="intro_text" rows="3" maxlength="${TEXT_LIMIT}" placeholder="放在开头的引子或说明文本（可选）"></textarea>
                </label>
              </div>
              <div class="publisher-items-head">
                <div>
                  <h3>图文条目</h3>
                  <p class="publisher-limit-note" data-compose-limit-note hidden></p>
                </div>
                <button type="button" class="button button-secondary" data-publisher-action="pick">从图库选图</button>
              </div>
              <ol class="publisher-items" data-post-items></ol>
              <div class="publisher-meta-card">
                <label>
                  <span class="publisher-label-row"><span>正文结尾</span><small data-char-count="outro_text">0 / ${TEXT_LIMIT}</small></span>
                  <textarea name="outro_text" rows="3" maxlength="${TEXT_LIMIT}" placeholder="放在末尾的总结、互动引导或署名（可选）"></textarea>
                </label>
              </div>
            </div>
            <div class="publisher-tab-panel" data-tab-panel="preview" role="tabpanel" hidden>
              <div class="publisher-preview-toolbar">
                <span>平台无关的通用顺序预览（保留空文案与换行）</span>
                <button type="button" class="button button-ghost" data-publisher-action="tab" data-tab="delivery">前往发布与历史 →</button>
              </div>
              <section class="publisher-preview" aria-label="通用图文预览" data-post-preview></section>
            </div>
            <div class="publisher-tab-panel" data-tab-panel="delivery" role="tabpanel" hidden>
              <section class="publisher-delivery" aria-label="发布与历史">
                <div class="publisher-delivery-head">
                  <div>
                    <h3>交付与发布</h3>
                    <p class="publisher-subtitle">选择导出标准发布包 ZIP，或交付给已注册的本地 Publisher 插件。</p>
                  </div>
                </div>
                <div class="publisher-delivery-controls">
                  <label><span>目标</span><select name="target"></select></label>
                  <label data-action-field><span>操作</span><select name="action"></select></label>
                  <button type="button" class="button button-primary" data-publisher-action="run">执行</button>
                </div>
                <div class="publisher-target-info" data-target-info></div>
                <p class="publisher-note" data-publish-note role="status"></p>
                <div class="publisher-history-head">
                  <h4>执行记录</h4>
                  <button type="button" class="button button-ghost" data-publisher-action="refresh-history">刷新记录</button>
                </div>
                <ol class="publisher-history" data-publisher-history></ol>
                <button type="button" class="button button-ghost" data-publisher-action="more-history" hidden>加载更多记录</button>
              </section>
            </div>
          </section>
        </div>
      </div>
      <section class="publisher-management" data-workspace-plugins hidden></section>
    </div>`;
    this.captionDialog.className = "settings-dialog publisher-picker publisher-caption-picker";
    this.captionDialog.setAttribute("aria-labelledby", "publisher-caption-title");
    this.captionDialog.innerHTML = `<div class="publisher-shell settings-shell publisher-caption-shell">
      <header class="publisher-bar publisher-heading settings-header">
        <div class="publisher-title-group">
          <h2 id="publisher-caption-title">选用已保存文案</h2>
          <p class="publisher-subtitle" data-saved-caption-source hidden></p>
        </div>
        <button type="button" class="icon-button" data-saved-caption-close aria-label="关闭文案选择">×</button>
      </header>
      <div class="publisher-saved-captions" data-saved-caption-results aria-live="polite"></div>
    </div>`;
    document.body.append(this.dialog, this.captionDialog);
    this.captionDialog.querySelector("[data-saved-caption-close]")!.addEventListener("click", () => this.closeCaptionPicker());
    this.captionDialog.addEventListener("close", () => {
      if (!this.captionDialog.open) this.captionRequest?.abort();
    });
    this.bind();
  }

  private node<T extends HTMLElement>(selector: string): T {
    return this.dialog.querySelector<T>(selector)!;
  }

  private button(action: string): HTMLButtonElement {
    return this.node(`button[data-publisher-action="${action}"]`);
  }

  private bind(): void {
    this.dialog.addEventListener("cancel", event => {
      event.preventDefault();
      void this.close();
    });
    this.dialog.addEventListener("click", event => {
      const button = (event.target as Element).closest<HTMLButtonElement>("button[data-publisher-action]");
      if (button && !this.busy) void this.handleAction(button);
    });
    this.dialog.addEventListener("input", event => {
      const input = event.target as HTMLInputElement | HTMLTextAreaElement;
      const current = this.autosave;
      if (!current) return;
      if (input.name === "title" || input.name === "intro_text" || input.name === "outro_text") {
        current.draft[input.name] = input.value;
        this.updateFieldCharCount(input.name, input.value.length);
      } else if (input.name === "caption") {
        const row = input.closest<HTMLElement>("[data-post-item]");
        const item = current.draft.items.find(candidate => candidate.id === row?.dataset.postItem);
        if (!item) return;
        item.caption = input.value;
        const counter = row?.querySelector<HTMLElement>("[data-item-char-count]");
        if (counter) counter.textContent = `${input.value.length} / ${CAPTION_LIMIT}`;
      } else return;
      current.changed();
      this.updatePreviewText(input);
    });
    this.dialog.addEventListener("change", event => {
      if ((event.target as HTMLSelectElement).name === "target") this.renderActions();
    });
    this.dialog.addEventListener("dragstart", event => {
      const target = event.target as Element;
      const row = target.closest<HTMLElement>("[data-post-item]");
      if (this.busy || !row || !target.closest("[data-drag-handle]")) return;
      this.dragId = row.dataset.postItem ?? null;
      row.classList.add("is-dragging");
      if (this.dragId && event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", this.dragId);
      }
    });
    this.dialog.addEventListener("dragover", event => {
      if (!this.dragId) return;
      const row = (event.target as Element).closest<HTMLElement>("[data-post-item]");
      if (!row) return;
      event.preventDefault();
      this.clearDragHighlights();
      if (row.dataset.postItem !== this.dragId) row.classList.add("is-drag-over");
    });
    this.dialog.addEventListener("drop", event => {
      if (this.busy || !this.dragId) return;
      event.preventDefault();
      const id = (event.target as Element).closest<HTMLElement>("[data-post-item]")?.dataset.postItem;
      const index = this.autosave?.draft.items.findIndex(item => item.id === id) ?? -1;
      const movingId = this.dragId;
      this.dragId = null;
      this.clearDragHighlights();
      this.move(movingId, index);
    });
    this.dialog.addEventListener("dragend", () => {
      this.dragId = null;
      this.clearDragHighlights();
    });
  }

  private clearDragHighlights(): void {
    for (const row of this.dialog.querySelectorAll<HTMLElement>("[data-post-item]")) {
      row.classList.remove("is-dragging", "is-drag-over");
    }
  }

  async open(management = false): Promise<void> {
    if (this.dialog.open || this.busy) return;
    this.clearConfirm();
    this.dialog.showModal();
    this.node("[data-workspace-title]").textContent = management ? "Publisher 管理" : "帖文工作台";
    this.node("[data-workspace-subtitle]").textContent = management
      ? "查看已注册插件的能力、体积限制、执行记录与平台扫码会话。"
      : "编排图片与逐图文案、预览结构，并通过统一 Bridge 导出或交付插件。";
    this.node("[data-workspace-plugins]").hidden = !management;
    this.node("[data-workspace-editor]").hidden = management;
    this.setError("");
    if (management) {
      this.node("[data-workspace-plugins]").innerHTML = '<p class="publisher-loading-note">正在读取已注册的 Publisher…</p>';
      await this.operation(async () => {
        this.plugins = await publisherApi.plugins(this.lifecycle.signal);
        this.renderManagement();
      });
    } else {
      const posts = this.node("[data-posts]");
      posts.innerHTML = '<p class="publisher-loading-note">正在加载帖文…</p>';
      await this.operation(async () => {
        this.posts = await publisherApi.list(this.lifecycle.signal);
        this.renderPosts();
        if (this.posts.length) await this.openDraft(this.posts[0].id);
      });
    }
  }

  async addFromGallery(source?: readonly MemeResponse[]): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const drafts = await publisherApi.list(this.lifecycle.signal);
      if (this.lifecycle.signal.aborted) return;
      const cache = new Map<number, PickerImageMarkers>();
      let allUsedIds: ReadonlySet<number> | undefined;
      const loadMarkers = async (postId: number | null, signal: AbortSignal): Promise<PickerImageMarkers> => {
        if (postId === null) {
          if (!allUsedIds && drafts.length > 0) await loadMarkers(drafts[0].id, signal);
          return { existingImageIds: undefined, otherImageIds: allUsedIds };
        }
        const cached = cache.get(postId);
        if (cached) return cached;
        const [draft, others] = await Promise.all([
          publisherApi.get(postId, signal).catch(() => null),
          publisherApi.otherImageIds(postId, signal).catch(() => []),
        ]);
        const existingImageIds = draft ? new Set(draft.items.map(item => item.meme_image_id)) : undefined;
        const otherImageIds = new Set(others);
        if (!allUsedIds && (existingImageIds || otherImageIds.size > 0)) {
          allUsedIds = new Set([...(existingImageIds ?? []), ...otherImageIds]);
        }
        const result: PickerImageMarkers = { existingImageIds, otherImageIds };
        if (draft) cache.set(postId, result);
        return result;
      };
      const initialMarkers = drafts.length
        ? await loadMarkers(drafts[0].id, this.lifecycle.signal)
        : {};
      if (this.lifecycle.signal.aborted) return;
      this.picker.open({
        ...(source ? { source } : {}),
        drafts,
        ...initialMarkers,
        resolveMarkers: (destination, signal) => loadMarkers(
          "postId" in destination ? destination.postId : null,
          signal,
        ),
        submit: async (items, destination) => {
          const inputs = items.map(postItemInput);
          const saved = "newTitle" in destination
            ? await publisherApi.create({ title: destination.newTitle, intro_text: "", outro_text: "", items: inputs })
            : await publisherApi.append(destination.postId, inputs);
          if (!this.lifecycle.signal.aborted) {
            const label = saved.title || "未命名帖文";
            showToast(
              "newTitle" in destination
                ? `已新建「${label}」并加入 ${items.length} 张图片`
                : `已将 ${items.length} 张图片加入「${label}」`,
              "success",
            );
          }
        },
      });
    } catch (error) {
      if (!this.lifecycle.signal.aborted) showToast(publisherMessage(error), "error");
    } finally {
      this.busy = false;
    }
  }

  private async operation(action: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.setError("");
    this.dialog.setAttribute("aria-busy", "true");
    this.syncButtons();
    try {
      await action();
    } catch (error) {
      if (!this.lifecycle.signal.aborted) this.setError(publisherMessage(error));
    } finally {
      this.busy = false;
      this.dialog.removeAttribute("aria-busy");
      this.syncButtons();
    }
  }

  private askConfirm(confirm: PendingConfirm): void {
    this.pendingConfirm = confirm;
    const bar = this.node("[data-confirm-bar]");
    this.node("[data-confirm-message]").textContent = confirm.message;
    const accept = this.button("confirm-accept");
    accept.textContent = confirm.confirmLabel;
    accept.className = `button ${confirm.danger ? "button-danger" : "button-primary"}`;
    bar.hidden = false;
    accept.focus();
  }

  private clearConfirm(): void {
    this.pendingConfirm = null;
    this.node("[data-confirm-bar]").hidden = true;
  }

  private setTab(tab: WorkspaceTab): void {
    this.activeTab = tab;
    for (const button of this.dialog.querySelectorAll<HTMLButtonElement>("[data-workspace-tabs] [data-tab]")) {
      const active = button.dataset.tab === tab;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", String(active));
    }
    for (const panel of this.dialog.querySelectorAll<HTMLElement>("[data-tab-panel]")) {
      panel.hidden = panel.dataset.tabPanel !== tab;
    }
    if (tab === "preview") this.renderPreview();
  }

  private async handleAction(button: HTMLButtonElement): Promise<void> {
    const action = button.dataset.publisherAction;
    if (action === "confirm-cancel") {
      this.clearConfirm();
      return;
    }
    if (action === "confirm-accept") {
      const confirm = this.pendingConfirm;
      this.clearConfirm();
      if (confirm) await confirm.onConfirm();
      return;
    }
    if (action === "close") return this.close();
    if (action === "xiaoheihe-login") return this.startXiaoheiheLogin(button);
    if (action === "save") { await this.autosave?.flush(); return; }
    if (action === "open") {
      this.clearConfirm();
      await this.operation(async () => {
        if (await this.finishEditing()) await this.openDraft(Number(button.dataset.id));
      });
      return;
    }
    if (action === "new") {
      this.clearConfirm();
      await this.operation(async () => {
        if (await this.finishEditing()) this.loadDraft(await publisherApi.create({ title: "", intro_text: "", outro_text: "", items: [] }));
      });
      return;
    }
    const current = this.autosave;
    if (!current) return;
    const draft = current.draft;
    const row = button.closest<HTMLElement>("[data-post-item]");
    const itemId = row?.dataset.postItem;
    if (action === "tab") {
      const tab = button.dataset.tab as WorkspaceTab | undefined;
      if (tab === "compose" || tab === "preview" || tab === "delivery") this.setTab(tab);
    } else if (action === "pick" || action === "replace") {
      await this.operation(() => this.pick(itemId));
    } else if (action === "choose-caption" && row) {
      const item = draft.items.find(candidate => candidate.id === itemId);
      if (item) await this.pickCaption(item, row.querySelector<HTMLTextAreaElement>("textarea")!);
    } else if (action === "remove-item" && itemId) {
      draft.items = draft.items.filter(item => item.id !== itemId);
      this.itemsChanged();
    } else if ((action === "up" || action === "down") && itemId) {
      this.move(itemId, draft.items.findIndex(item => item.id === itemId) + (action === "up" ? -1 : 1));
      const movedRow = [...this.dialog.querySelectorAll<HTMLElement>("[data-post-item]")].find(element => element.dataset.postItem === itemId);
      (movedRow?.querySelector<HTMLButtonElement>(`button[data-publisher-action="${action}"]:not(:disabled)`) ?? movedRow?.querySelector("textarea"))?.focus();
    } else if (action === "reload") {
      this.askConfirm({
        message: "读取服务器版本并放弃当前恢复记录？",
        confirmLabel: "读取服务器版本",
        danger: true,
        onConfirm: async () => {
          await this.operation(async () => {
            const latest = await publisherApi.get(draft.id, this.lifecycle.signal);
            current.discardRecovery();
            this.loadDraft(latest);
          });
        },
      });
    } else if (action === "recover-copy") {
      this.clearConfirm();
      await this.operation(async () => {
        const copy = await publisherApi.create(postContent(draft));
        current.discardRecovery();
        this.loadDraft(copy);
      });
    } else if (action === "move-to-top") {
      await this.operation(async () => {
        if (!await this.finishEditing()) return;
        const post = await publisherApi.moveToTop(draft.id, this.lifecycle.signal);
        if (!this.lifecycle.signal.aborted) this.rememberPost(post, true);
      });
    } else if (action === "copy") {
      await this.operation(async () => {
        if (await this.finishEditing()) this.loadDraft(await publisherApi.copy(draft.id));
      });
    } else if (action === "delete") {
      this.askConfirm({
        message: `确定删除「${draft.title || "未命名帖文"}」？图库图片和发布记录会保留。`,
        confirmLabel: "确认删除",
        danger: true,
        onConfirm: async () => {
          await this.operation(async () => {
            if (!await this.finishEditing()) return;
            await publisherApi.remove(draft.id, draft.revision);
            this.posts = this.posts.filter(post => post.id !== draft.id);
            this.clearEditor();
            this.renderPosts();
          });
        },
      });
    } else if (action === "run" || action === "retry") {
      const retry = action === "retry" ? this.attempts.find(attempt => attempt.id === button.dataset.id) : undefined;
      await this.operation(async () => this.run(retry));
    } else if (action === "refresh-history" || action === "more-history") {
      await this.refreshHistory(action === "more-history");
    }
  }

  private async openDraft(id: number): Promise<void> {
    this.loadDraft(await publisherApi.get(id, this.lifecycle.signal));
  }

  private loadDraft(draft: PostDraft): void {
    if (this.lifecycle.signal.aborted) return;
    this.clearEditor();
    const request = new AbortController();
    this.read = request;
    this.node("[data-no-post]").hidden = true;
    this.node("[data-publisher-editor]").hidden = false;
    this.node("[data-publisher-history]").textContent = "正在加载记录…";
    this.node("[data-publish-note]").textContent = "";
    this.setSaveStatus("已保存");
    this.node("[data-recovery]").hidden = true;
    this.setTab("compose");
    this.autosave = new PublisherAutosave(draft, publisherApi.update, status => {
      this.setSaveStatus(status.text, Boolean(status.error));
      this.node("[data-recovery]").hidden = !status.conflict;
      this.syncButtons();
    }, (saved, current) => {
      this.rememberPost(saved);
      if (current && this.autosave) {
        const items = this.autosave.draft.items;
        const changedMedia = saved.items.some((item, index) =>
          item.image_url !== items[index].image_url || item.thumbnail_url !== items[index].thumbnail_url
          || item.meme_title !== items[index].meme_title);
        this.autosave.draft.items = saved.items;
        if (changedMedia) {
          this.updateItemMedia();
          this.renderPreview();
        }
      }
    });
    this.autosave.restore();
    const shown = this.autosave.draft;
    for (const field of ["title", "intro_text", "outro_text"] as const) {
      this.node<HTMLInputElement | HTMLTextAreaElement>(`[name="${field}"]`).value = shown[field];
      this.updateFieldCharCount(field, shown[field].length);
    }
    this.rememberPost(draft);
    this.renderItems();
    this.plugins = [];
    this.renderTargets();
    void publisherApi.plugins(request.signal).then(plugins => {
      if (request.signal.aborted) return;
      this.plugins = plugins;
      this.renderTargets();
      this.renderLimits();
    }).catch(error => {
      if (!request.signal.aborted) this.setError(publisherMessage(error));
    });
    void this.refreshHistory();
  }

  private setSaveStatus(text: string, error = false): void {
    const status = this.node("[data-save-status]");
    status.textContent = text;
    status.classList.toggle("form-error", error);
  }

  private updateFieldCharCount(field: "title" | "intro_text" | "outro_text", length: number): void {
    const max = field === "title" ? TITLE_LIMIT : TEXT_LIMIT;
    this.node(`[data-char-count="${field}"]`).textContent = `${length} / ${max}`;
  }

  private rememberPost(post: PostSummary, moveToTop = false): void {
    const index = this.posts.findIndex(candidate => candidate.id === post.id);
    if (moveToTop || index === -1) {
      if (index !== -1) this.posts.splice(index, 1);
      this.posts.unshift(post);
    } else {
      this.posts[index] = post;
    }
    this.renderPosts();
  }

  private renderPosts(): void {
    this.node("[data-post-count]").textContent = `${this.posts.length} 篇`;
    this.node("[data-posts]").innerHTML = this.posts.map(post => `<button type="button" data-publisher-action="open"
      data-id="${post.id}" ${post.id === this.autosave?.draft.id ? 'aria-current="true"' : ""}>
      <strong>${escapeHtml(post.title || "未命名帖文")}</strong>
      <span class="publisher-post-meta"><span>v${post.revision}</span><span>${escapeHtml(new Date(post.updated_at).toLocaleString())}</span></span>
    </button>`).join("") || '<p class="publisher-empty">暂无帖文</p>';
  }

  private image(item: PostItem, original = false): string {
    const src = original ? item.image_url : item.thumbnail_url ?? item.image_url;
    return src
      ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(item.meme_title || "帖文图片")}" loading="lazy">`
      : '<div class="publisher-missing" role="status">图片缺失，请替换或移除</div>';
  }

  private renderLimits(): void {
    const draft = this.autosave?.draft;
    const headerPill = this.node("[data-workspace-limit]");
    const composeNote = this.node("[data-compose-limit-note]");
    if (!draft) {
      headerPill.hidden = true;
      composeNote.hidden = true;
      return;
    }
    const constrained = this.plugins.filter(plugin => plugin.available && plugin.limits.max_images !== null);
    if (!constrained.length) {
      headerPill.hidden = true;
      composeNote.hidden = true;
      return;
    }
    const exceeded = constrained.filter(plugin => draft.items.length > plugin.limits.max_images!);
    if (exceeded.length) {
      const target = exceeded[0];
      headerPill.hidden = false;
      headerPill.textContent = `超出 ${target.name} 上限 (${draft.items.length}/${target.limits.max_images})`;
      headerPill.classList.add("is-warning");
      composeNote.hidden = false;
      composeNote.textContent = exceeded
        .map(plugin => `${plugin.name} 最多支持 ${plugin.limits.max_images} 张图（当前超出 ${draft.items.length - plugin.limits.max_images!} 张）`)
        .join("；");
      composeNote.classList.add("is-warning");
    } else {
      const tightest = constrained.reduce((min, plugin) =>
        plugin.limits.max_images! < min.limits.max_images! ? plugin : min, constrained[0]);
      headerPill.hidden = false;
      headerPill.textContent = `${tightest.name} 上限 ${draft.items.length}/${tightest.limits.max_images}`;
      headerPill.classList.remove("is-warning");
      composeNote.hidden = false;
      composeNote.textContent = constrained
        .map(plugin => `${plugin.name}：最多 ${plugin.limits.max_images} 图`)
        .join(" · ");
      composeNote.classList.remove("is-warning");
    }
  }

  private renderItems(): void {
    const draft = this.autosave!.draft;
    this.node("[data-item-count]").textContent = `${draft.items.length} 张图片`;
    this.node("[data-tab-compose-count]").textContent = String(draft.items.length);
    this.node("[data-post-items]").innerHTML = draft.items.map((item, index) => `<li class="publisher-item-card" data-post-item="${item.id}">
      <div class="publisher-thumb" data-item-media>${this.image(item)}</div>
      <div class="publisher-item-fields">
        <div class="publisher-item-head">
          <span class="publisher-item-index">#${String(index + 1).padStart(2, "0")}</span>
          <strong class="publisher-item-source">${escapeHtml(item.meme_title || "未命名素材")}</strong>
          <span draggable="true" class="publisher-drag" data-drag-handle title="拖动整项排序" aria-hidden="true">⠿ 拖动</span>
          <small class="publisher-item-chars" data-item-char-count>${item.caption.length} / ${CAPTION_LIMIT}</small>
        </div>
        <label class="publisher-caption-field">
          <span class="visually-hidden">第 ${index + 1} 张图的文案</span>
          <textarea name="caption" rows="3" maxlength="${CAPTION_LIMIT}" placeholder="为第 ${index + 1} 张图编写独立文案（可选，保留换行）"></textarea>
        </label>
        <div class="publisher-item-actions">
          <button type="button" class="button button-secondary" data-publisher-action="choose-caption"
            aria-label="为第 ${index + 1} 张图选用已保存文案">选用已保存文案</button>
          <div class="publisher-bar">
            <button type="button" class="button button-ghost" data-publisher-action="up" ${index === 0 ? "disabled" : ""}>上移</button>
            <button type="button" class="button button-ghost" data-publisher-action="down" ${index === draft.items.length - 1 ? "disabled" : ""}>下移</button>
            <button type="button" class="button button-ghost" data-publisher-action="replace">替换</button>
            <button type="button" class="button button-ghost publisher-item-remove" data-publisher-action="remove-item">移除</button>
          </div>
        </div>
      </div>
    </li>`).join("") || '<li class="publisher-empty">暂无图片条目，点击上方「从图库选图」开始添加。</li>';
    this.dialog.querySelectorAll<HTMLTextAreaElement>('textarea[name="caption"]').forEach((field, index) => {
      field.value = draft.items[index].caption;
    });
    this.renderLimits();
    this.renderTargetInfo();
    this.syncButtons();
  }

  private updateItemMedia(): void {
    const media = this.dialog.querySelectorAll("[data-item-media]");
    this.autosave!.draft.items.forEach((item, index) => { media[index].innerHTML = this.image(item); });
  }

  private itemsChanged(): void {
    this.autosave!.changed();
    this.renderItems();
    this.renderPreview();
  }

  private move(id: string, to: number): void {
    const items = this.autosave!.draft.items;
    const from = items.findIndex(item => item.id === id);
    if (from < 0 || from === to || to < 0 || to >= items.length) return;
    const [item] = items.splice(from, 1);
    items.splice(to, 0, item);
    this.itemsChanged();
  }

  private async pick(replaceId?: string): Promise<void> {
    const current = this.autosave!;
    let otherImageIds: ReadonlySet<number> | undefined;
    if (!replaceId) {
      try {
        otherImageIds = new Set(await publisherApi.otherImageIds(current.draft.id, this.lifecycle.signal));
      } catch (error) {
        if (!this.lifecycle.signal.aborted) showToast(`无法读取其他帖文的图片标记。${publisherMessage(error)}`, "warning");
      }
      if (this.lifecycle.signal.aborted || this.autosave !== current || !this.dialog.open) return;
    }
    this.picker.open({
      single: Boolean(replaceId),
      existingImageIds: replaceId ? undefined : new Set(current.draft.items.map(item => item.meme_image_id)),
      otherImageIds,
      submit: items => {
        const draft = this.autosave!.draft;
        const previous = draft.items.find(item => item.id === replaceId);
        if (previous) {
          draft.items[draft.items.indexOf(previous)] = { ...items[0], caption: previous.caption };
        } else {
          if (draft.items.length + items.length > LIMIT) throw new ApiError(422, `一篇帖文最多保存 ${LIMIT} 个图片条目`);
          draft.items.push(...items);
        }
        this.itemsChanged();
      },
    });
  }

  private async pickCaption(item: PostItem, field: HTMLTextAreaElement): Promise<void> {
    if (this.captionDialog.open) return;
    this.captionRequest?.abort();
    const request = new AbortController();
    this.captionRequest = request;
    const source = this.captionDialog.querySelector<HTMLElement>("[data-saved-caption-source]")!;
    const results = this.captionDialog.querySelector<HTMLElement>("[data-saved-caption-results]")!;
    source.textContent = item.meme_title ? `素材：${item.meme_title}` : "";
    source.hidden = !source.textContent;
    results.textContent = "正在读取文案…";
    this.captionDialog.showModal();
    if (item.meme_title === null && !item.image_url) {
      results.textContent = "原素材已不可用，请先替换图片。";
      return;
    }

    try {
      const captions = await listCaptions(item.meme_id, request.signal);
      if (request.signal.aborted || !this.captionDialog.open) return;
      if (!captions.length) {
        results.textContent = "这张图还没有已保存文案。";
        return;
      }

      const label = field.value ? "替换为这条" : "选用这条";
      results.innerHTML = captions.map(caption => {
        const metadata = [caption.scene, caption.tone].filter(Boolean).join(" · ");
        return `<article class="caption-card">
          <p>${escapeHtml(caption.content)}</p>
          <footer>
            ${metadata ? `<small>${escapeHtml(metadata)}</small>` : ""}
            <button type="button" class="button button-secondary">${label}</button>
          </footer>
        </article>`;
      }).join("");
      results.querySelectorAll<HTMLButtonElement>("button").forEach((button, index) => {
        button.addEventListener("click", () => {
          if (request.signal.aborted || !this.captionDialog.open || !field.isConnected) return;
          field.value = captions[index].content;
          field.dispatchEvent(new Event("input", { bubbles: true }));
          this.closeCaptionPicker();
          field.focus();
        });
      });
    } catch (error) {
      if (!request.signal.aborted && this.captionDialog.open) {
        results.textContent = publisherMessage(error);
      }
    }
  }

  private closeCaptionPicker(): void {
    this.captionRequest?.abort();
    this.captionRequest = null;
    if (this.captionDialog.open) this.captionDialog.close();
  }

  private updatePreviewText(input: HTMLInputElement | HTMLTextAreaElement): void {
    if (this.activeTab !== "preview") return;
    const preview = this.node("[data-post-preview]");
    const id = input.closest<HTMLElement>("[data-post-item]")?.dataset.postItem;
    const target = input.name === "caption"
      ? preview.querySelector<HTMLElement>(`[data-preview-caption="${id}"]`)
      : preview.querySelector<HTMLElement>(`[data-preview-field="${input.name}"]`);
    if (target) {
      target.textContent = input.value;
      target.hidden = !input.value;
    }
  }

  private renderPreview(): void {
    const preview = this.node("[data-post-preview]");
    const draft = this.autosave?.draft;
    if (this.activeTab !== "preview" || !draft) return;
    const hasAnyContent = Boolean(draft.title || draft.intro_text || draft.items.length || draft.outro_text);
    if (!hasAnyContent) {
      preview.innerHTML = '<p class="publisher-empty">当前帖文还没有内容，先在「编排内容」中添加标题、图片或文案。</p>';
      return;
    }
    preview.innerHTML = `<h3>通用图文预览</h3>
      <h4 data-preview-field="title" ${draft.title ? "" : "hidden"}>${escapeHtml(draft.title)}</h4>
      <p data-preview-field="intro_text" ${draft.intro_text ? "" : "hidden"}>${escapeHtml(draft.intro_text)}</p>
      ${draft.items.map((item, index) => `<figure>
        <div class="publisher-preview-index">图 ${String(index + 1).padStart(2, "0")}</div>
        ${this.image(item, true)}
        <figcaption data-preview-caption="${item.id}" ${item.caption ? "" : "hidden"}>${escapeHtml(item.caption)}</figcaption>
      </figure>`).join("")}
      <p data-preview-field="outro_text" ${draft.outro_text ? "" : "hidden"}>${escapeHtml(draft.outro_text)}</p>`;
  }

  private renderTargets(): void {
    const select = this.node<HTMLSelectElement>('[name="target"]');
    select.replaceChildren(new Option("标准发布包 ZIP", ""), ...this.plugins
      .filter(plugin => plugin.available && plugin.supported_content_types.includes("image_text")
        && (Object.keys(ACTIONS) as PublishAction[]).some(action => action !== "export" && plugin.capabilities.includes(action)))
      .map(plugin => new Option(plugin.name, plugin.plugin_id)));
    this.renderActions();
  }

  private renderActions(): void {
    const target = this.node<HTMLSelectElement>('[name="target"]').value;
    const plugin = this.plugins.find(candidate => candidate.plugin_id === target);
    const actions = (Object.entries(ACTIONS) as [PublishAction, string][]).filter(([key]) =>
      plugin ? key !== "export" && plugin.capabilities.includes(key) : key === "export");
    this.node<HTMLSelectElement>('[name="action"]').replaceChildren(...actions.map(([key, label]) => new Option(label, key)));
    this.node("[data-action-field]").hidden = !target;
    this.renderTargetInfo();
  }

  private formatLimitsSummary(plugin: PublisherInfo): string[] {
    const parts: string[] = [];
    if (plugin.limits.max_images) parts.push(`最多 ${plugin.limits.max_images} 张图`);
    if (plugin.limits.max_image_bytes) parts.push(`单图 ≤ ${formatPublisherBytes(plugin.limits.max_image_bytes)}`);
    if (plugin.limits.max_package_bytes) parts.push(`图片合计 ≤ ${formatPublisherBytes(plugin.limits.max_package_bytes)}`);
    return parts;
  }

  private renderTargetInfo(): void {
    const box = this.node("[data-target-info]");
    const target = this.node<HTMLSelectElement>('[name="target"]').value;
    const plugin = this.plugins.find(candidate => candidate.plugin_id === target);
    const count = this.autosave?.draft.items.length ?? 0;
    if (!plugin) {
      box.innerHTML = `<p>生成包含标准 JSON Manifest 与全部原始图片的 ZIP 压缩包，可在本地离线交付给任意外部发布脚本。</p>`;
      return;
    }
    const limits = this.formatLimitsSummary(plugin);
    const exceeded = plugin.limits.max_images !== null && count > plugin.limits.max_images;
    const capabilities = plugin.capabilities.map(capability => `<span class="publisher-chip">${escapeHtml(CAPABILITIES[capability] ?? capability)}</span>`).join("");
    box.innerHTML = `<div class="publisher-target-meta">
        <span>${escapeHtml(plugin.name)} v${escapeHtml(plugin.version)}</span>
        ${limits.length ? `<span>${escapeHtml(limits.join(" · "))}</span>` : "<span>无平台固定数量限制</span>"}
      </div>
      <div class="publisher-chip-row">${capabilities}</div>
      ${exceeded ? `<p class="publisher-target-warning" role="status">当前帖文有 ${count} 张图片，已超过 ${escapeHtml(plugin.name)} 的 ${plugin.limits.max_images} 张限制。</p>` : ""}`;
  }

  private async run(retry?: PublishAttempt): Promise<void> {
    const current = this.autosave!;
    if (!await current.flush()) return;
    const draft = current.draft;
    if (retry && retry.revision !== draft.revision) {
      this.setError("该任务属于旧版本，请按当前版本发起新任务。");
      return;
    }
    const action = retry?.action ?? this.node<HTMLSelectElement>('[name="action"]').value as PublishAction;
    if (!retry && (action === "publish" || action === "remote_draft")) {
      this.askConfirm({
        message: `确认执行「${ACTIONS[action]}」？提交后将向目标平台写入数据。`,
        confirmLabel: `确认${ACTIONS[action]}`,
        danger: action === "publish",
        onConfirm: async () => {
          await this.operation(async () => this.executeRun(retry));
        },
      });
      return;
    }
    await this.executeRun(retry);
  }

  private async executeRun(retry?: PublishAttempt): Promise<void> {
    const current = this.autosave!;
    if (!await current.flush()) return;
    const draft = current.draft;
    if (retry && retry.revision !== draft.revision) {
      this.setError("该任务属于旧版本，请按当前版本发起新任务。");
      return;
    }
    const action = retry?.action ?? this.node<HTMLSelectElement>('[name="action"]').value as PublishAction;
    const pluginId = retry?.plugin_id ?? (this.node<HTMLSelectElement>('[name="target"]').value || null);
    const body = { revision: draft.revision, action, plugin_id: action === "export" ? null : pluginId, retry_of: retry?.id ?? null };
    if (!this.pending || Object.entries(body).some(([key, value]) => this.pending![key as keyof PublishRequest] !== value)) {
      this.pending = { ...body, request_id: newPostId() };
    }
    try {
      const attempt = await publisherApi.run(draft.id, this.pending);
      this.pending = null;
      this.attempts = [attempt, ...this.attempts.filter(previous => previous.id !== attempt.id)];
      this.renderHistory();
      await this.refreshHistory();
    } catch (error) {
      if (error instanceof ApiError && error.status < 500 && error.status !== 429) this.pending = null;
      throw error;
    }
  }

  private async refreshHistory(more = false): Promise<void> {
    const request = this.read;
    const post = this.autosave?.draft;
    if (!post || !request || this.loadingHistory) return;
    clearTimeout(this.poll);
    this.loadingHistory = true;
    try {
      const loaded = await publisherApi.attempts(post.id, more ? this.attempts.length : 0, request.signal);
      if (request.signal.aborted) return;
      const ordered = more ? [...this.attempts, ...loaded] : [...loaded, ...this.attempts];
      this.attempts = [...new Map(ordered.map(attempt => [attempt.id, attempt])).values()]
        .map(attempt => loaded.find(latest => latest.id === attempt.id) ?? attempt);
      if (more || this.attempts.length <= 30) this.moreHistory = loaded.length === 30;
      this.node("[data-publish-note]").textContent = "";
      this.renderHistory();
    } catch (error) {
      if (!request.signal.aborted) {
        this.node("[data-publish-note]").textContent = "无法刷新发布状态，请点击「刷新记录」重试。";
        if (!this.attempts.length) this.node("[data-publisher-history]").textContent = "";
      }
    } finally {
      if (!request.signal.aborted) {
        this.loadingHistory = false;
        if (this.hasActiveAttempt()) this.poll = setTimeout(() => void this.refreshHistory(), 1200);
      }
    }
  }

  private hasActiveAttempt(): boolean {
    return this.attempts.some(attempt => attempt.status === "queued" || attempt.status === "running");
  }

  private renderHistory(): void {
    const canRecheck = (attempt: PublishAttempt) => attempt.status === "unknown"
      && (attempt.error_code === "plugin_exit" || attempt.error_code === "xiaoheihe_submit_unknown")
      && attempt.plugin_id === "xiaoheihe" && attempt.action === "remote_draft"
      && attempt.external_post_id === null && attempt.external_url === null;

    const badge = this.node("[data-tab-delivery-count]");
    badge.textContent = String(this.attempts.length);
    badge.hidden = this.attempts.length === 0;

    this.node("[data-publisher-history]").innerHTML = this.attempts.map(attempt => {
      const name = this.plugins.find(plugin => plugin.plugin_id === attempt.plugin_id)?.name ?? attempt.plugin_id;
      const recheck = canRecheck(attempt);
      const remoteConflict = (attempt.action === "remote_draft" || attempt.action === "publish") && this.attempts.some(other =>
        other.id !== attempt.id && other.plugin_id === attempt.plugin_id
        && (other.action === "remote_draft" || other.action === "publish")
        && !(recheck && other.revision === attempt.revision && canRecheck(other))
        && (other.status === "unknown" || other.status === "published"
          || (other.status === "remote_draft" && attempt.action === "remote_draft")));
      const retryable = !remoteConflict && (attempt.status === "failed" || recheck)
        && attempt.revision === this.autosave?.draft.revision;
      return `<li class="publisher-history-card">
        <div class="publisher-bar publisher-history-top">
          <strong>${escapeHtml(ACTIONS[attempt.action])}${name ? ` · ${escapeHtml(name)}` : ""}</strong>
          <span class="publisher-attempt-status" data-status="${attempt.status}">${STATUSES[attempt.status]}</span>
        </div>
        <small>版本 v${attempt.revision} · ${escapeHtml(new Date(attempt.created_at).toLocaleString())}</small>
        ${attempt.error_message ? `<p class="publisher-history-error">${escapeHtml(attempt.error_message)}${attempt.error_code ? `（${escapeHtml(attempt.error_code)}）` : ""}</p>` : ""}
        <div class="publisher-bar">
          ${attempt.download_url ? `<a class="button button-secondary publisher-link-btn" href="${escapeHtml(attempt.download_url)}">下载 ZIP</a>` : ""}
          ${attempt.external_url ? `<a class="button button-secondary publisher-link-btn" href="${escapeHtml(attempt.external_url)}" target="_blank" rel="noopener noreferrer">打开平台页面</a>` : ""}
          ${attempt.external_post_id ? `<small>平台编号 ${escapeHtml(attempt.external_post_id)}</small>` : ""}
          ${retryable ? `<button type="button" class="button button-ghost" data-publisher-action="retry" data-id="${attempt.id}">${recheck ? "核对后重试" : "重试"}</button>` : ""}
        </div>
      </li>`;
    }).join("") || "<li class='publisher-empty'>暂无发布记录</li>";
    this.button("more-history").hidden = !this.moreHistory;
    this.syncButtons();
  }

  private renderManagement(): void {
    this.node("[data-workspace-plugins]").innerHTML = this.plugins.map(plugin => {
      const recent = plugin.recent_attempt;
      const limits = this.formatLimitsSummary(plugin);
      const stateTone = plugin.available ? "ready" : (plugin.enabled ? "warn" : "off");
      const stateText = `${plugin.enabled ? "已启用" : "已禁用"} · ${plugin.available ? "可用" : "不可用"}`;
      return `<article class="publisher-plugin-card">
        <div class="publisher-plugin-head">
          <div>
            <h3>${escapeHtml(plugin.name)}</h3>
            <small>v${escapeHtml(plugin.version)} · 协议 v${plugin.protocol_version} · ${escapeHtml(plugin.plugin_id)}</small>
          </div>
          <span class="publisher-state-pill" data-state="${stateTone}">${stateText}</span>
        </div>
        <div class="publisher-chip-row">
          ${plugin.capabilities.map(capability => `<span class="publisher-chip">${escapeHtml(CAPABILITIES[capability] ?? capability)}</span>`).join("")}
        </div>
        ${limits.length ? `<p class="publisher-plugin-limits">${escapeHtml(limits.join(" · "))}</p>` : ""}
        ${plugin.qr_session_saved != null ? `<div class="publisher-login-box">
          <div class="publisher-bar publisher-login-head">
            <span class="publisher-state-pill" data-state="${plugin.qr_session_saved ? "ready" : "warn"}" data-xiaoheihe-session>
              ${plugin.qr_session_saved ? "已有登录会话" : "尚未登录小黑盒"}
            </span>
            <button type="button" class="button button-secondary" data-publisher-action="xiaoheihe-login">
              ${plugin.qr_session_saved ? "重新扫码登录" : "扫码登录"}
            </button>
          </div>
          <div class="publisher-login" data-xiaoheihe-login hidden>
            <p role="status" data-xiaoheihe-status></p>
            <img alt="小黑盒扫码登录二维码" width="232" height="232" data-xiaoheihe-qr hidden>
          </div>
        </div>` : ""}
        <div class="publisher-plugin-recent">
          ${recent
            ? `<span>最近执行</span><span class="publisher-attempt-status" data-status="${recent.status}">${STATUSES[recent.status]}</span><small>${escapeHtml(new Date(recent.created_at).toLocaleString())}</small>`
            : '<span class="publisher-empty">暂无执行记录</span>'}
        </div>
      </article>`;
    }).join("") || '<div class="library-empty-state"><strong>暂无已注册的 Publisher</strong><span>未配置平台插件时，仍可正常编辑帖文并导出标准发布包 ZIP。</span></div>';
  }

  private async startXiaoheiheLogin(button: HTMLButtonElement): Promise<void> {
    this.loginRequest?.abort();
    clearTimeout(this.loginPoll);
    const request = new AbortController();
    this.loginRequest = request;
    const panel = this.node("[data-xiaoheihe-login]");
    const status = this.node("[data-xiaoheihe-status]");
    const qr = this.node<HTMLImageElement>("[data-xiaoheihe-qr]");
    panel.hidden = false;
    qr.hidden = true;
    qr.removeAttribute("src");
    button.disabled = true;
    status.textContent = "正在获取小黑盒登录二维码…";

    const show = (login: PublisherLogin) => {
      if (request.signal.aborted) return;
      if (login.status === "waiting") {
        if (login.qr_png) {
          const source = `data:image/png;base64,${login.qr_png}`;
          if (qr.getAttribute("src") !== source) qr.src = source;
          qr.hidden = false;
          status.textContent = "请用小黑盒 App 扫码并确认。";
        }
        this.loginPoll = setTimeout(() => {
          void publisherApi.xiaoheiheLogin(login.id, request.signal).then(show).catch(failed);
        }, 1000);
        return;
      }
      qr.hidden = true;
      qr.removeAttribute("src");
      status.textContent = login.message ?? "扫码未完成，请重试。";
      button.disabled = false;
      if (login.status === "succeeded") {
        const sessionBadge = this.node("[data-xiaoheihe-session]");
        sessionBadge.textContent = "已登录小黑盒";
        sessionBadge.setAttribute("data-state", "ready");
        button.textContent = "重新扫码登录";
      }
    };

    const failed = (error: unknown) => {
      if (request.signal.aborted) return;
      status.textContent = publisherMessage(error);
      qr.hidden = true;
      qr.removeAttribute("src");
      button.disabled = false;
    };

    await publisherApi.beginXiaoheiheLogin(request.signal).then(show).catch(failed);
  }

  private syncButtons(): void {
    const current = this.autosave;
    const active = this.hasActiveAttempt();
    this.button("run").disabled = this.busy || active || !current?.draft.items.length || Boolean(current.conflict);
    this.button("save").disabled = this.busy || !current?.dirty || Boolean(current.conflict);
    this.button("move-to-top").disabled = this.busy || !current || this.posts[0]?.id === current.draft.id;
    for (const field of this.dialog.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("[data-publisher-editor] input, [data-publisher-editor] textarea")) {
      field.readOnly = this.busy;
    }
    for (const button of this.dialog.querySelectorAll<HTMLButtonElement>('[data-publisher-action="retry"]')) {
      button.disabled = this.busy || active || Boolean(current?.conflict);
    }
  }

  private setError(message: string): void {
    const error = this.node("[data-publisher-error]");
    error.textContent = message;
    error.hidden = !message;
  }

  private async finishEditing(): Promise<boolean> {
    if (!this.autosave) return true;
    return this.autosave.flush();
  }

  private async close(): Promise<void> {
    if (this.busy) return;
    if (!this.pendingConfirm) {
      await this.operation(async () => {
        if (await this.finishEditing()) {
          this.clearEditor();
          this.dialog.close();
          return;
        }
        this.askConfirm({
          message: this.autosave?.cached
            ? "修改尚未保存。关闭后可在此标签页重新打开帖文恢复修改。仍要关闭？"
            : "修改尚未保存，关闭可能丢失修改。仍要关闭？",
          confirmLabel: "仍要关闭",
          danger: true,
          onConfirm: () => {
            this.clearEditor();
            this.dialog.close();
          },
        });
      });
      return;
    }
    this.clearConfirm();
  }

  private clearEditor(): void {
    this.clearConfirm();
    this.closeCaptionPicker();
    this.loginRequest?.abort();
    clearTimeout(this.loginPoll);
    this.read?.abort();
    this.autosave?.destroy();
    this.autosave = null;
    clearTimeout(this.poll);
    this.loadingHistory = false;
    this.moreHistory = false;
    this.attempts = [];
    this.pending = null;
    this.node("[data-tab-delivery-count]").hidden = true;
    this.node("[data-publisher-editor]").hidden = true;
    this.node("[data-no-post]").hidden = false;
  }

  destroy(): void {
    this.lifecycle.abort();
    this.clearEditor();
    this.picker.destroy();
    this.captionDialog.remove();
    this.dialog.close();
    this.dialog.remove();
    clearPublisherRecovery();
  }
}
