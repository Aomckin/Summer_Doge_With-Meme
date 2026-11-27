import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MemeVaultApp, type MemeApi } from "./app";
import { capabilitiesFor } from "./auth";
import type {
  AppState,
  MemeImageResponse,
  MemeResponse,
  TagResponse,
} from "./types";

const funnyTag: TagResponse = {
  id: 1,
  name: "funny",
  category: "custom",
  description: null,
  created_at: "2026-07-25T00:00:00Z",
  usage_count: 1,
};

const dogeTemplate = {
  id: 3,
  name: "Doge",
  description: "经典柴犬模板",
  created_at: "2026-07-28T00:00:00Z",
  updated_at: "2026-07-28T00:00:00Z",
  reference_image_url: null,
  reference_thumbnail_url: null,
  reference_mime_type: null,
  reference_width: null,
  reference_height: null,
};

const wojakTemplate = {
  ...dogeTemplate,
  id: 4,
  name: "Wojak",
  description: null,
};

function makeMeme(id: number, title = `Meme ${id}`): MemeResponse {
  return {
    id,
    title,
    description: `描述 ${id}`,
    source: "本地",
    original_filename: `${id}.png`,
    stored_filename: `stored-${id}.png`,
    image_url: `/media/images/stored-${id}.png`,
    thumbnail_url: `/media/thumbnails/stored-${id}.png`,
    mime_type: "image/png",
    file_size: 1024,
    width: 320,
    height: 240,
    file_hash: `hash-${id}`,
    created_at: "2026-07-25T00:00:00Z",
    updated_at: "2026-07-25T00:00:00Z",
    tags: [funnyTag],
    template: null,
    images: [],
    image_count: 1,
    vault_id: 1,
    vault_asset_no: id,
  };
}

function makeMemeImage(
  id: number,
  position: number,
  name = `image-${id}`,
): MemeImageResponse {
  return {
    id,
    original_filename: `${name}.png`,
    stored_filename: `stored-${name}.png`,
    image_url: `/media/images/stored-${name}.png`,
    thumbnail_url: `/media/thumbnails/stored-${name}.png`,
    mime_type: "image/png",
    file_size: 1024 + id,
    width: 320,
    height: 240,
    file_hash: `image-hash-${id}`,
    position,
    created_at: "2026-07-29T00:00:00Z",
  };
}

function makeCompositeMeme(id = 1): MemeResponse {
  const images = [
    makeMemeImage(11, 0, "first"),
    makeMemeImage(12, 1, "second"),
    makeMemeImage(13, 2, "third"),
  ];
  return {
    ...makeMeme(id, "复合 Meme"),
    original_filename: images[0].original_filename,
    stored_filename: images[0].stored_filename,
    image_url: images[0].image_url,
    thumbnail_url: images[0].thumbnail_url,
    file_size: images[0].file_size,
    width: images[0].width,
    height: images[0].height,
    file_hash: images[0].file_hash,
    images,
    image_count: images.length,
  };
}

function makeApi(overrides: Partial<MemeApi> = {}): MemeApi {
  const api: MemeApi = {
    getMeme: vi.fn().mockImplementation(async id => makeMeme(id)),
    listMemePage: vi.fn().mockResolvedValue({
      items: [], total: 0, page: 1, page_size: 24, total_pages: 0,
      sort: "default", shuffle_seed: null,
    }),
    listMemes: vi.fn().mockResolvedValue([]),
    listTags: vi.fn().mockResolvedValue([funnyTag]),
    renameTag: vi.fn().mockImplementation(async (_id, name) => ({ ...funnyTag, name })),
    mergeTag: vi.fn().mockResolvedValue(funnyTag),
    deleteTag: vi.fn().mockResolvedValue(undefined),
    cleanupEmptyTags: vi.fn().mockResolvedValue({ deleted_count: 0, deleted_tags: [] }),
    listTemplates: vi.fn().mockResolvedValue([]),
    createTemplate: vi.fn(),
    createTemplateWithReferenceImage: vi.fn(),
    updateTemplate: vi.fn(),
    deleteTemplate: vi.fn().mockResolvedValue(undefined),
    uploadTemplateReferenceImage: vi.fn(),
    deleteTemplateReferenceImage: vi.fn().mockResolvedValue(undefined),
    getRandomMeme: vi.fn().mockResolvedValue(makeMeme(99, "随机 Meme")),
    uploadMeme: vi.fn().mockResolvedValue(makeMeme(2, "新上传")),
    createImportJob: vi.fn(),
    getImportJob: vi.fn(),
    listImportJobItems: vi.fn().mockResolvedValue({ items: [], total: 0, offset: 0, limit: 25 }),
    cancelImportJob: vi.fn(),
    retryFailedImportJob: vi.fn(),
    deleteImportJob: vi.fn().mockResolvedValue(undefined),
    createExportJob: vi.fn(),
    getExportJob: vi.fn(),
    listExportJobItems: vi.fn().mockResolvedValue({ items: [], total: 0, offset: 0, limit: 25 }),
    cancelExportJob: vi.fn(),
    deleteExportJob: vi.fn().mockResolvedValue(undefined),
    updateMeme: vi.fn().mockResolvedValue(makeMeme(2, "已编辑")),
    deleteMeme: vi.fn().mockResolvedValue(undefined),
    listCaptions: vi.fn().mockResolvedValue([]),
    createCaption: vi.fn(),
    updateCaption: vi.fn(),
    deleteCaption: vi.fn().mockResolvedValue(undefined),
    generateCaptions: vi.fn(),
    rewriteCaption: vi.fn(),
    appendMemeImage: vi.fn().mockResolvedValue(makeMeme(1)),
    deleteMemeImage: vi.fn().mockResolvedValue(makeMeme(1)),
    reorderMemeImages: vi.fn().mockResolvedValue(makeMeme(1)),
    listMemeRelations: vi.fn().mockResolvedValue([]),
    addMemeRelations: vi.fn().mockResolvedValue([]),
    deleteMemeRelation: vi.fn().mockResolvedValue(undefined),
    analyzeMeme: vi.fn().mockResolvedValue({
      id: 1,
      meme_id: 1,
      model_name: "gpt-5.6-luna-test",
      suggested_title: "看到需求时的我",
      description: "AI 描述",
      suggestions: [
        { name: "funny", confidence: 0.95, existing: true },
        { name: "reaction", confidence: 0.87, existing: false },
      ],
      created_at: "2026-07-27T00:00:00Z",
      confirmed_at: null,
      suggested_template: null,
    }),
    confirmAIAnalysis: vi.fn().mockResolvedValue(makeMeme(1)),
    listVaults: vi.fn().mockResolvedValue([
      { id: 1, name: "Meme", slug: "meme", type: "meme", profile: "meme", capabilities: { semanticSearch: true, directRelations: true, aiAnalysis: true, randomAsset: true, templates: true, captions: true }, description: null, icon: null, meme_count: 0, max_file_size_mb: 100 },
    ]),
    createVault: vi.fn(),
    updateVault: vi.fn(),
    deleteVault: vi.fn().mockResolvedValue(undefined),
    listAIProviderPresets: vi.fn().mockResolvedValue([
      {
        id: "qwen",
        name: "Qwen",
        base_url: "https://dashscope.aliyuncs.com/compatible-mode/v1",
        protocol: "openai_chat_completions",
        description: "Qwen 视觉模型",
        models: [
          {
            model_id: "qwen3.6-flash",
            display_name: "Qwen3.6 Flash",
            supports_vision: true,
            supports_image_embedding: false,
          },
        ],
      },
      {
        id: "dashscope_embedding",
        name: "阿里云百炼图像向量",
        base_url: "https://dashscope.aliyuncs.com/api/v1",
        protocol: "dashscope_multimodal_embedding",
        description: "多模态图像向量 API",
        models: [
          {
            model_id: "multimodal-embedding-v1",
            display_name: "Multimodal Embedding V1",
            supports_vision: false,
            supports_image_embedding: true,
          },
        ],
      },
      {
        id: "deepseek",
        name: "DeepSeek",
        base_url: "https://api.deepseek.com",
        protocol: "openai_chat_completions",
        description: "DeepSeek 文本模型",
        models: [],
      },
    ]),
    listAIProviders: vi.fn().mockResolvedValue([]),
    createAIProvider: vi.fn(),
    updateAIProvider: vi.fn(),
    deleteAIProvider: vi.fn().mockResolvedValue(undefined),
    testAIProvider: vi.fn().mockResolvedValue({
      ok: true,
      message: "连接成功",
      model_count: 1,
    }),
    refreshAIModels: vi.fn().mockResolvedValue([]),
    listAIModels: vi.fn().mockResolvedValue([]),
    createAIModel: vi.fn(),
    updateAIModel: vi.fn(),
    deleteAIModel: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  if (overrides.listMemes && !overrides.listMemePage) {
    api.listMemePage = vi.fn(async (options) => {
      const items = await api.listMemes({
        offset: (options.page - 1) * options.pageSize,
        limit: options.pageSize,
        q: options.q,
        tags: options.tags,
        templateId: options.templateId,
        signal: options.signal,
      });
      const total = items.length === options.pageSize
        ? options.page * options.pageSize + 1
        : (options.page - 1) * options.pageSize + items.length;
      return {
        items,
        total,
        page: options.page,
        page_size: options.pageSize,
        total_pages: total ? Math.ceil(total / options.pageSize) : 0,
        sort: options.sort,
        shuffle_seed: options.sort === "shuffle" ? options.shuffleSeed ?? null : null,
      };
    });
  }
  return api;
}

function memePage(
  items: MemeResponse[],
  total = items.length,
  page = 1,
  pageSize: 24 | 48 | 96 = 24,
  sort: "default" | "shuffle" = "default",
  seed: number | null = null,
) {
  return {
    items,
    total,
    page,
    page_size: pageSize,
    total_pages: total ? Math.ceil(total / pageSize) : 0,
    sort,
    shuffle_seed: sort === "shuffle" ? seed : null,
  } as const;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function root(): HTMLElement {
  const element = document.querySelector<HTMLElement>("#app");
  if (!element) {
    throw new Error("Missing app root");
  }
  return element;
}

function button(label: string): HTMLButtonElement {
  const match = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (element) => element.textContent?.includes(label),
  );
  if (!match) {
    throw new Error(`Missing button: ${label}`);
  }
  return match;
}

function replaceEditTags(names: string[]): void {
  for (const remove of document.querySelectorAll<HTMLButtonElement>(
    "[data-edit-tag-editor] .tag-editor-chip button",
  )) {
    remove.click();
  }
  for (const name of names) {
    document
      .querySelector<HTMLButtonElement>("[data-edit-tag-editor] [aria-label='添加标签']")
      ?.click();
    const input = document.querySelector<HTMLInputElement>(
      "[data-edit-tag-editor] [aria-label='输入标签']",
    );
    if (!input) throw new Error("Missing edit tag input");
    input.value = name;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    document
      .querySelector<HTMLInputElement>("[data-edit-tag-editor] [aria-label='输入标签']")
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  }
}

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.clear();
  vi.stubGlobal("confirm", vi.fn(() => true));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("MemeVaultApp", () => {
  it("keeps primary actions visible and moves low-frequency tools into one menu", async () => {
    const app = new MemeVaultApp(root(), makeApi());
    await app.start();

    const header = document.querySelector<HTMLElement>(".topbar")!;
    const menu = document.querySelector<HTMLDetailsElement>("#management-menu")!;
    expect(header.querySelector("#meme-search")).not.toBeNull();
    expect(header.querySelector("#open-upload")).not.toBeNull();
    expect(header.querySelector("#open-immersive")).not.toBeNull();
    expect(menu.querySelector("#open-settings")).not.toBeNull();
    expect(menu.querySelector("#open-templates")).not.toBeNull();
    expect(menu.querySelector("#open-tags")).not.toBeNull();
    expect(menu.querySelector("#open-semantic-index")).not.toBeNull();
    expect(menu.querySelector("#open-enrichment")).not.toBeNull();
    expect(menu.querySelector("#open-vault-inspector")).not.toBeNull();
    // Vault Selector + 动图模式/随机/批量下载/外观/图片上传/沉浸浏览。
    expect(header.querySelectorAll(":scope > .toolbar > .header-actions > button")).toHaveLength(7);
    expect(header.querySelector(".header-actions > #vault-selector")).not.toBeNull();
  });

  it("renders natural-ratio cards with overlay metadata", async () => {
    const portrait = {
      ...makeMeme(1, "纵向 Meme"),
      width: 1260,
      height: 1861,
    };
    const app = new MemeVaultApp(
      root(),
      makeApi({ listMemes: vi.fn().mockResolvedValue([portrait]) }),
    );

    await app.start();

    const card = document.querySelector<HTMLElement>('[data-meme-id="1"]');
    const image = card?.querySelector<HTMLImageElement>(".card-image img");
    expect(image?.getAttribute("width")).toBe("1260");
    expect(image?.getAttribute("height")).toBe("1861");
    expect(card?.querySelector(".card-overlay strong")?.textContent).toBe(
      "纵向 Meme",
    );
    expect(card?.querySelector(".card-overlay .tag")?.textContent).toBe(
      "funny",
    );
  });

  it("keeps cards, images and focus intact when selecting and switching details", async () => {
    const api = makeApi({ listMemes: vi.fn().mockResolvedValue([makeMeme(1), makeMeme(2)]) });
    const app = new MemeVaultApp(root(), api);
    await app.start();
    const cards = [...document.querySelectorAll<HTMLElement>(".meme-card[data-meme-id]")];
    const images = cards.map(card => card.querySelector("img"));
    const listCalls = vi.mocked(api.listMemes).mock.calls.length;
    const pageCalls = vi.mocked(api.listMemePage).mock.calls.length;
    try {
      for (const card of [cards[0], cards[0], cards[1]]) {
        const open = card.querySelector<HTMLButtonElement>("[data-open-meme]")!;
        open.focus();
        open.click();
        await vi.waitFor(() => {
          expect(document.querySelector("[data-detail-title]")?.textContent).toBe(`Meme ${card.dataset.memeId}`);
          expect(document.querySelector(".relation-status")?.textContent).not.toContain("正在加载");
        });
        const currentCards = [...document.querySelectorAll(".meme-card[data-meme-id]")];
        cards.forEach((original, index) => {
          expect(currentCards[index]).toBe(original);
          expect(original.querySelector("img")).toBe(images[index]);
          expect(original.classList.contains("is-selected")).toBe(original === card);
        });
        expect(document.activeElement).toBe(open);
        expect(document.querySelectorAll(".card-selected-indicator")).toHaveLength(1);
        expect(card.querySelector(".card-selected-indicator")).not.toBeNull();
      }
      expect(api.listMemes).toHaveBeenCalledTimes(listCalls);
      expect(api.listMemePage).toHaveBeenCalledTimes(pageCalls);
    } finally {
      app.destroy();
    }
  });

  it("loads the library, replaces the page and filters by tag", async () => {
    const firstPage = Array.from({ length: 24 }, (_, index) =>
      makeMeme(index + 1),
    );
    const api = makeApi({
      listMemes: vi
        .fn()
        .mockResolvedValueOnce(firstPage)
        .mockResolvedValueOnce([makeMeme(25)])
        .mockResolvedValueOnce([makeMeme(1)]),
    });
    const app = new MemeVaultApp(root(), api);

    await app.start();
    expect(document.querySelectorAll("[data-meme-id]")).toHaveLength(24);

    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();
    expect(document.querySelector("[data-detail-title]")?.textContent).toBe(
      "Meme 1",
    );
    expect(document.querySelector('[data-meme-id="1"].is-selected .card-selected-indicator')).not.toBeNull();
    expect(document.querySelector(".detail-primary .detail-filename")?.textContent).toBe("1.png");
    expect(document.querySelector(".detail-metadata .metadata")).not.toBeNull();
    expect(document.querySelector(".detail-action-section [data-delete-meme]")).toBeNull();
    expect(document.querySelector(".detail-danger-zone [data-delete-meme]")).not.toBeNull();

    button("下一页").click();
    await vi.waitFor(() => {
      expect(document.querySelectorAll("[data-meme-id]")).toHaveLength(1);
      expect(document.querySelector('[data-meme-id="25"]')).not.toBeNull();
    });

    button("funny").click();
    await vi.waitFor(() => {
      expect(document.querySelectorAll("[data-meme-id]")).toHaveLength(1);
    });
    expect(api.listMemes).toHaveBeenLastCalledWith(
      expect.objectContaining({
        offset: 0,
        limit: 24,
        tags: ["funny"],
      }),
    );
  });

  it("labels GIF cards as media without creating a content tag", async () => {
    const gif = { ...makeMeme(2, "动图"), mime_type: "image/gif" };
    const app = new MemeVaultApp(
      root(),
      makeApi({ listMemes: vi.fn().mockResolvedValue([gif]) }),
    );

    await app.start();

    const card = document.querySelector<HTMLElement>('[data-meme-id="2"]')!;
    expect(card.querySelector(".media-type-badge")?.textContent).toBe("GIF");
    expect([...card.querySelectorAll(".tag")].map(tag => tag.textContent)).toEqual(["funny"]);
  });

  it("opens every exact Meme ID query without falling through to keyword search", async () => {
    const target = makeMeme(4496, "精确命中");
    const getMeme = vi.fn().mockResolvedValue(target);
    const listMemePage = vi.fn().mockResolvedValue(memePage([]));
    const app = new MemeVaultApp(root(), makeApi({ getMeme, listMemePage }));
    await app.start();
    vi.useFakeTimers();
    const input = document.querySelector<HTMLInputElement>("#meme-search")!;

    for (const query of ["4496", "#4496", "Meme 4496", "meme #4496"]) {
      input.value = query;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await vi.advanceTimersByTimeAsync(300);
      expect(document.querySelector("[data-detail-title]")?.textContent).toBe("精确命中");
    }
    expect(getMeme).toHaveBeenCalledTimes(4);
    expect(getMeme).toHaveBeenNthCalledWith(1, 4496);
    expect(listMemePage).toHaveBeenCalledTimes(1);

    input.value = "#4496";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(300);
    expect(getMeme).toHaveBeenCalledTimes(5);
  });

  it("requests page one, shows totals, and supports every page jump control", async () => {
    const listMemePage = vi.fn(async ({ page, pageSize, sort, shuffleSeed }) =>
      memePage([makeMeme(page)], 120, page, pageSize, sort, shuffleSeed ?? null),
    );
    const app = new MemeVaultApp(root(), makeApi({ listMemePage }));
    await app.start();

    expect(listMemePage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, pageSize: 24 }));
    expect(document.querySelector("[data-meme-total]")?.textContent).toContain("120");
    expect(document.querySelector("#library-heading [data-meme-total]")).not.toBeNull();
    expect(document.querySelector(".library-filter-toolbar .filter-chip-track")).not.toBeNull();
    expect(document.querySelector('[data-tag="funny"] small')?.textContent).toBe("1");
    expect(document.querySelector("#list-status")?.textContent).toContain("第 1 / 5 页");
    expect(document.body.textContent).not.toContain("加载更多");

    document.querySelector<HTMLButtonElement>('[data-page="3"]')?.click();
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 3 })));
    button("第一页").click();
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 })));

    button("下一页").click();
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })));
    button("最后一页").click();
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 5 })));
    button("上一页").click();
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 4 })));
    button("第一页").click();
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 })));

    const input = document.querySelector<HTMLInputElement>("[data-page-input]")!;
    input.value = "999";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 5 })));
  });

  it("persists density preferences while card size remains request-free", async () => {
    const listMemePage = vi.fn(async ({ page, pageSize, sort, shuffleSeed }) =>
      memePage([makeMeme(page)], 100, page, pageSize, sort, shuffleSeed ?? null),
    );
    const app = new MemeVaultApp(root(), makeApi({ listMemePage }));
    await app.start();
    button("下一页").click();
    await vi.waitFor(() => expect(listMemePage).toHaveBeenCalledTimes(2));

    const cardSize = document.querySelector<HTMLSelectElement>("[data-card-size]")!;
    const cardImage = document.querySelector<HTMLImageElement>("[data-card-image]")!;
    for (const size of ["extra-large", "large", "medium", "small"] as const) {
      cardSize.value = size;
      cardSize.dispatchEvent(new Event("change", { bubbles: true }));
      expect(document.querySelector("#meme-grid")?.getAttribute("data-card-size")).toBe(size);
      expect(cardImage.getAttribute("src")).toBe(
        size === "extra-large"
          ? "/media/images/stored-2.png"
          : "/media/thumbnails/stored-2.png",
      );
      expect(localStorage.getItem("meme-vault.card-size")).toBe(size);
    }
    expect(listMemePage).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem("meme-vault.card-size")).toBe("small");
    expect((app as unknown as { state: AppState }).state.page).toBe(2);

    const motionPreset = document.querySelector<HTMLSelectElement>("[data-card-motion-preset]")!;
    expect(motionPreset.value).toBe("normal");
    for (const preset of ["off", "subtle", "normal", "strong", "drunk"] as const) {
      motionPreset.value = preset;
      motionPreset.dispatchEvent(new Event("change", { bubbles: true }));
      expect(document.querySelector("#meme-grid")?.getAttribute("data-card-motion")).toBe(preset);
      expect(localStorage.getItem("meme-vault.card-motion-preset")).toBe(preset);
    }
    expect(listMemePage).toHaveBeenCalledTimes(2);

    const pageSize = document.querySelector<HTMLSelectElement>("[data-page-size]")!;
    pageSize.value = "48";
    pageSize.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, pageSize: 48 })));
    expect(localStorage.getItem("meme-vault.page-size")).toBe("48");
  });

  it("falls back from invalid stored density preferences", () => {
    localStorage.setItem("meme-vault.page-size", "12");
    localStorage.setItem("meme-vault.card-size", "huge");
    const app = new MemeVaultApp(root(), makeApi());
    const state = (app as unknown as { state: AppState }).state;
    expect(state.pageSize).toBe(24);
    expect(state.cardSize).toBe("medium");
  });

  it("restores extra-large cards with original image sources", async () => {
    localStorage.setItem("meme-vault.card-size", "extra-large");
    const app = new MemeVaultApp(root(), makeApi({
      listMemePage: vi.fn().mockResolvedValue(memePage([makeMeme(7)])),
    }));
    await app.start();
    expect(document.querySelector("#meme-grid")?.getAttribute("data-card-size")).toBe("extra-large");
    expect(document.querySelector<HTMLImageElement>("[data-card-image]")?.getAttribute("src"))
      .toBe("/media/images/stored-7.png");
  });

  it("restores the persisted card motion preset on startup", async () => {
    localStorage.setItem("meme-vault.card-motion-preset", "strong");
    const app = new MemeVaultApp(root(), makeApi({
      listMemePage: vi.fn().mockResolvedValue(memePage([makeMeme(8)])),
    }));

    await app.start();

    expect(document.querySelector<HTMLSelectElement>("[data-card-motion-preset]")?.value)
      .toBe("strong");
    expect(document.querySelector("#meme-grid")?.getAttribute("data-card-motion"))
      .toBe("strong");
  });

  it("paginates templates by six, jumps by Enter, creates on the last page, and backs up after deletion", async () => {
    let templates = Array.from({ length: 25 }, (_, index) => ({
      ...dogeTemplate,
      id: index + 1,
      name: `模板 ${index + 1}`,
    }));
    const api = makeApi({
      listTemplates: vi.fn(async () => [...templates]),
      createTemplate: vi.fn(async (payload) => {
        const created = { ...dogeTemplate, id: 26, name: payload.name, description: payload.description };
        templates.push(created);
        return created;
      }),
      deleteTemplate: vi.fn(async (id) => {
        templates = templates.filter((item) => item.id !== id);
      }),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();
    button("模板管理").click();
    expect(document.querySelectorAll(".template-row")).toHaveLength(6);

    document.querySelector<HTMLButtonElement>('[data-template-page="2"]')?.click();
    expect(document.querySelector("#template-pagination")?.textContent).toContain("第 2 / 5 页");
    const jump = document.querySelector<HTMLInputElement>("[data-template-page-input]")!;
    jump.value = "99";
    jump.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(document.querySelectorAll(".template-row")).toHaveLength(1);

    const form = document.querySelector<HTMLFormElement>("#template-form")!;
    (form.elements.namedItem("name") as HTMLInputElement).value = "新模板";
    form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(document.querySelector('[data-edit-template="26"]')).not.toBeNull());
    expect(document.querySelector("#template-pagination")?.textContent).toContain("第 5 / 5 页");

    document.querySelector<HTMLButtonElement>('[data-delete-template="25"]')?.click();
    await vi.waitFor(() => expect(document.querySelector('[data-delete-template="25"]')).toBeNull());
    document.querySelector<HTMLButtonElement>('[data-delete-template="26"]')?.click();
    await vi.waitFor(() => expect(document.querySelector("#template-pagination")?.textContent).toContain("第 4 / 4 页"));
  });

  it("filters the main library by one template and combines it with tags", async () => {
    const listMemePage = vi.fn().mockResolvedValue(memePage([]));
    const api = makeApi({
      listMemePage,
      listTemplates: vi.fn().mockResolvedValue([dogeTemplate, wojakTemplate]),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    document.querySelector<HTMLButtonElement>('[data-template-filter="3"]')?.click();
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(
      expect.objectContaining({ templateId: 3, tags: [] }),
    ));
    expect(document.querySelector('[data-template-filter="3"]')?.classList.contains("is-active")).toBe(true);

    button("funny").click();
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(
      expect.objectContaining({ templateId: 3, tags: ["funny"] }),
    ));

    document.querySelector<HTMLButtonElement>('[data-template-filter=""]')?.click();
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(
      expect.objectContaining({ templateId: null, tags: ["funny"] }),
    ));
  });

  it("keeps one shuffle seed across paging and filters, then reshuffles and clears it", async () => {
    const values = [100, 200];
    vi.stubGlobal("crypto", {
      getRandomValues(target: Uint32Array) {
        target[0] = values.shift() ?? 300;
        return target;
      },
    });
    const listMemePage = vi.fn(async ({ page, pageSize, sort, shuffleSeed }) =>
      memePage([makeMeme(page)], 60, page, pageSize, sort, shuffleSeed ?? null),
    );
    const app = new MemeVaultApp(root(), makeApi({ listMemePage }));
    await app.start();
    const sort = document.querySelector<HTMLSelectElement>("[data-list-sort]")!;
    sort.value = "shuffle";
    sort.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, sort: "shuffle", shuffleSeed: 100 })));
    button("下一页").click();
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, shuffleSeed: 100 })));
    button("funny").click();
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, tags: ["funny"], shuffleSeed: 100 })));
    const search = document.querySelector<HTMLInputElement>("#meme-search")!;
    search.value = "猫";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, q: "猫", shuffleSeed: 100 })), { timeout: 1000 });
    button("重新洗牌").click();
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, shuffleSeed: 200 })));
    sort.value = "default";
    sort.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(expect.objectContaining({ sort: "default", shuffleSeed: null })));
  });

  it("does not let an older page response overwrite a newer page", async () => {
    const first = deferred<ReturnType<typeof memePage>>();
    const listMemePage = vi
      .fn()
      .mockImplementationOnce(() => first.promise)
      .mockResolvedValueOnce(memePage([makeMeme(2)], 48, 2));
    const app = new MemeVaultApp(root(), makeApi({ listMemePage }));
    const starting = app.start();
    // start() 现在先解析当前 Vault，再进入列表加载；等待一个宏任务让加载态生效。
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(document.querySelector<HTMLSelectElement>("[data-list-sort]")?.disabled).toBe(true);
    expect(document.querySelector<HTMLButtonElement>("[data-page]")?.disabled).toBe(true);
    const state = (app as unknown as { state: AppState }).state;
    state.page = 2;
    const reload = (app as unknown as { reloadMemes(): Promise<void> }).reloadMemes();
    await reload;
    first.resolve(memePage([makeMeme(1)], 48, 1));
    await starting;
    expect(document.querySelector('[data-meme-id="2"]')).not.toBeNull();
    expect(state.page).toBe(2);
  });

  it("accepts the backend-corrected page after deleting the last item", async () => {
    const item = makeMeme(49);
    const listMemePage = vi
      .fn()
      .mockResolvedValueOnce(memePage([item], 49, 3))
      .mockResolvedValueOnce(memePage([makeMeme(25)], 48, 2));
    const api = makeApi({ listMemePage });
    const app = new MemeVaultApp(root(), api);
    const state = (app as unknown as { state: AppState }).state;
    state.page = 3;
    await app.start();
    document.querySelector<HTMLButtonElement>('[data-meme-id="49"]')?.click();
    button("删除").click();
    await vi.waitFor(() => expect(state.page).toBe(2));
    expect(document.querySelector('[data-meme-id="25"]')).not.toBeNull();
  });

  it("collapses excess tags and keeps selected tags visible", async () => {
    const tags = Array.from({ length: 10 }, (_, index) => ({
      ...funnyTag,
      id: index + 1,
      name: `标签${index + 1}`,
    }));
    const api = makeApi({ listTags: vi.fn().mockResolvedValue(tags) });
    const app = new MemeVaultApp(root(), api);

    await app.start();

    expect(document.querySelectorAll("[data-tag]:not([hidden])")).toHaveLength(8);
    expect(button("展开全部标签（+2）").getAttribute("aria-expanded")).toBe(
      "false",
    );

    button("展开全部标签（+2）").click();
    expect(document.querySelectorAll("[data-tag]:not([hidden])")).toHaveLength(10);
    expect(button("收起标签").getAttribute("aria-expanded")).toBe("true");

    document.querySelector<HTMLButtonElement>('[data-tag="标签10"]')?.click();
    button("收起标签").click();
    expect(document.querySelectorAll("[data-tag]:not([hidden])")).toHaveLength(9);
    expect(document.querySelector('[data-tag="标签10"]')).not.toBeNull();
  });

  it("filters tags locally, restores them when cleared, and preserves selection", async () => {
    const tags = ["猫", "黑白猫", "猫和老鼠", "猫头鹰", "DOG", "doge"].map((name, index) => ({
      ...funnyTag,
      id: index + 1,
      name,
    }));
    const listTags = vi.fn().mockResolvedValue(tags);
    const app = new MemeVaultApp(root(), makeApi({ listTags }));
    await app.start();

    const search = document.querySelector<HTMLInputElement>("[data-tag-filter-search]")!;
    search.value = "猫";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect([...document.querySelectorAll<HTMLButtonElement>("[data-tag]:not([hidden])")].map(button => button.dataset.tag))
      .toEqual(["猫", "黑白猫", "猫和老鼠", "猫头鹰"]);
    expect(listTags).toHaveBeenCalledTimes(1);

    document.querySelector<HTMLButtonElement>('[data-tag="黑白猫"]')?.click();
    expect(document.querySelector<HTMLInputElement>("[data-tag-filter-search]")?.value).toBe("猫");
    expect(document.querySelector<HTMLButtonElement>('[data-tag="黑白猫"]')?.ariaPressed).toBe("true");

    const rerenderedSearch = document.querySelector<HTMLInputElement>("[data-tag-filter-search]")!;
    rerenderedSearch.value = "none";
    rerenderedSearch.dispatchEvent(new Event("input", { bubbles: true }));
    expect(document.querySelector("[data-tag-search-empty]")?.hasAttribute("hidden")).toBe(false);

    rerenderedSearch.value = "";
    rerenderedSearch.dispatchEvent(new Event("input", { bubbles: true }));
    expect(document.querySelectorAll("[data-tag]:not([hidden])")).toHaveLength(tags.length);
    expect(document.querySelector<HTMLButtonElement>('[data-tag="黑白猫"]')?.ariaPressed).toBe("true");
  });

  it("keeps template browsing available to visitors without exposing mutations", async () => {
    const listMemePage = vi.fn().mockResolvedValue(memePage([]));
    const api = makeApi({
      listMemePage,
      listTemplates: vi.fn().mockResolvedValue([dogeTemplate, wojakTemplate]),
    });
    const app = new MemeVaultApp(root(), api, capabilitiesFor("visitor"));
    await app.start();

    const browseButton = document.querySelector<HTMLButtonElement>("#browse-templates")!;
    expect(browseButton).not.toBeNull();
    browseButton.click();
    expect(document.activeElement).toBe(document.querySelector("[data-template-filter-search]"));
    expect(document.querySelector('[data-template-filter="3"]')).not.toBeNull();
    document.querySelector<HTMLButtonElement>('[data-template-filter="3"]')?.click();
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(
      expect.objectContaining({ templateId: 3 }),
    ));
    expect(api.createTemplate).not.toHaveBeenCalled();
    expect(api.updateTemplate).not.toHaveBeenCalled();
    expect(api.deleteTemplate).not.toHaveBeenCalled();
  });

  it("keeps the collapsed template toggle outside the scrolling chip row", async () => {
    const templates = Array.from({ length: 10 }, (_, index) => ({
      ...dogeTemplate,
      id: index + 1,
      name: `模板 ${index + 1}`,
    }));
    const app = new MemeVaultApp(root(), makeApi({
      listTemplates: vi.fn().mockResolvedValue(templates),
    }));
    await app.start();

    const track = document.querySelector("#template-filters .filter-chip-track")!;
    const scroll = track.querySelector(".filter-chip-scroll")!;
    const toggle = track.querySelector<HTMLButtonElement>("[data-expand-templates]")!;
    expect(toggle.parentElement).toBe(track);
    expect(scroll.contains(toggle)).toBe(false);
    toggle.click();
    expect(document.querySelectorAll("[data-template-filter]")).toHaveLength(11);
  });

  it("toggles GIF mode for pages, infinite browsing, and random selection", async () => {
    const listMemePage = vi.fn().mockResolvedValue(memePage([]));
    const api = makeApi({ listMemePage });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    const gifMode = button("动图模式");
    gifMode.click();
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1, gifOnly: true }),
    ));
    expect(gifMode.ariaPressed).toBe("true");
    expect(gifMode.classList.contains("is-active")).toBe(true);

    button("随机一个").click();
    await vi.waitFor(() => expect(api.getRandomMeme).toHaveBeenCalledWith([], null, true, undefined, undefined));

    gifMode.click();
    await vi.waitFor(() => expect(listMemePage).toHaveBeenLastCalledWith(
      expect.objectContaining({ gifOnly: false }),
    ));
  });

  it("shows tag management and replaces selected filters after a merge", async () => {
    const cat = { ...funnyTag, id: 2, name: "cat", usage_count: 2 };
    const reaction = { ...funnyTag, id: 3, name: "reaction", usage_count: 4 };
    const listTags = vi.fn().mockResolvedValue([cat, reaction]);
    const api = makeApi({
      listTags,
      mergeTag: vi.fn().mockResolvedValue({ ...reaction, usage_count: 6 }),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    expect(button("标签管理")).not.toBeNull();
    button("cat").click();
    button("reaction").click();
    button("标签管理").click();
    await vi.waitFor(() =>
      expect(document.querySelectorAll("[data-managed-tag]")).toHaveLength(2),
    );
    const target = document.querySelector<HTMLSelectElement>(
      "[data-merge-target='2']",
    );
    if (!target) throw new Error("Missing merge target");
    target.value = "3";
    document.querySelector<HTMLButtonElement>("[data-merge-tag='2']")?.click();

    await vi.waitFor(() => {
      const state = (app as unknown as { state: AppState }).state;
      expect(state.selectedTags).toEqual(["reaction"]);
    });
    expect(api.mergeTag).toHaveBeenCalledWith(2, 3);
    await vi.waitFor(() => expect(api.listMemePage).toHaveBeenLastCalledWith(
      expect.objectContaining({ tags: ["reaction"] }),
    ));
  });

  it("synchronizes selected filters after tag rename and empty-tag deletion", async () => {
    const cat = { ...funnyTag, id: 2, name: "cat", usage_count: 2 };
    const empty = { ...funnyTag, id: 4, name: "orphan", usage_count: 0 };
    vi.stubGlobal("prompt", vi.fn(() => "kitty"));
    const listTags = vi.fn().mockResolvedValue([cat, empty]);
    const api = makeApi({
      listTags,
      renameTag: vi.fn().mockResolvedValue({ ...cat, name: "kitty" }),
      deleteTag: vi.fn().mockResolvedValue(undefined),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();
    button("cat").click();
    button("标签管理").click();
    await vi.waitFor(() => expect(document.querySelector("[data-rename-tag='2']")).not.toBeNull());
    document.querySelector<HTMLButtonElement>("[data-rename-tag='2']")?.click();
    await vi.waitFor(() => {
      const state = (app as unknown as { state: AppState }).state;
      expect(state.selectedTags).toEqual(["kitty"]);
    });
    await vi.waitFor(() => expect(api.listMemePage).toHaveBeenLastCalledWith(
      expect.objectContaining({ tags: ["kitty"] }),
    ));

    const state = (app as unknown as { state: AppState }).state;
    state.selectedTags = ["orphan"];
    await vi.waitFor(() => expect(document.querySelector("[data-delete-tag='4']")).not.toBeNull());
    document.querySelector<HTMLButtonElement>("[data-delete-tag='4']")?.click();
    await vi.waitFor(() => expect(state.selectedTags).toEqual([]));
    expect(api.deleteTag).toHaveBeenCalledWith(4);
  });

  it("does not expose comma-separated tag instructions", async () => {
    const app = new MemeVaultApp(root(), makeApi());
    await app.start();
    button("图片上传").click();
    expect(document.body.textContent).not.toContain("使用英文逗号分隔");
  });

  it("debounces search and randomizes only within selected tags", async () => {
    vi.useFakeTimers();
    const api = makeApi();
    const app = new MemeVaultApp(root(), api);
    await app.start();

    button("funny").click();
    await vi.runAllTimersAsync();

    const search = document.querySelector<HTMLInputElement>("#meme-search");
    if (!search) {
      throw new Error("Missing search input");
    }
    search.value = " reaction ";
    search.dispatchEvent(new Event("input", { bubbles: true }));

    await vi.advanceTimersByTimeAsync(299);
    expect(api.listMemePage).not.toHaveBeenLastCalledWith(
      expect.objectContaining({ q: "reaction" }),
    );
    await vi.advanceTimersByTimeAsync(1);
    expect(api.listMemePage).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: "reaction", tags: ["funny"] }),
    );

    button("随机一个").click();
    await vi.runAllTimersAsync();
    expect(api.getRandomMeme).toHaveBeenCalledWith(["funny"], null, false, undefined, undefined);
    expect(document.querySelector("[data-detail-title]")?.textContent).toBe(
      "随机 Meme",
    );
  });

  it("opens batch upload, refreshes page data, then edits and deletes", async () => {
    const created = makeMeme(2, "新上传");
    const edited = {
      ...created,
      title: "已编辑",
      description: null,
      source: null,
      tags: [{ ...funnyTag, name: "reaction" }],
    };
    const api = makeApi({
      listMemes: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([created])
        .mockResolvedValueOnce([edited])
        .mockResolvedValueOnce([]),
      uploadMeme: vi.fn().mockResolvedValue(created),
      updateMeme: vi.fn().mockResolvedValue(edited),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    button("图片上传").click();
    const dialog = document.querySelector<HTMLDialogElement>(
      "[data-batch-dialog]",
    );
    const fileInput =
      document.querySelector<HTMLInputElement>('[name="batch_files"]');
    if (!dialog || !fileInput) {
      throw new Error("Missing upload controls");
    }
    const file = new File(["image"], "新上传.png", { type: "image/png" });
    Object.defineProperty(fileInput, "files", { value: [file] });
    fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    button("开始上传").click();

    await vi.waitFor(() => {
      expect(dialog.open).toBe(false);
      expect(document.querySelector('[data-meme-id="2"]')).not.toBeNull();
    });
    expect(api.uploadMeme).toHaveBeenCalledWith(
      expect.objectContaining({ title: "新上传" }),
    );
    expect(api.listTags).toHaveBeenCalledTimes(2);
    expect(api.listTemplates).toHaveBeenCalledTimes(2);

    document.querySelector<HTMLButtonElement>('[data-meme-id="2"]')?.click();
    button("编辑").click();
    const editForm = document.querySelector<HTMLFormElement>("#edit-form");
    if (!editForm) {
      throw new Error("Missing edit form");
    }
    (editForm.elements.namedItem("title") as HTMLInputElement).value = "已编辑";
    (editForm.elements.namedItem("description") as HTMLTextAreaElement).value =
      "";
    (editForm.elements.namedItem("source") as HTMLInputElement).value = "";
    replaceEditTags(["reaction"]);
    editForm.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    );

    await vi.waitFor(() => {
      expect(document.querySelector("[data-detail-title]")?.textContent).toBe(
        "已编辑",
      );
    });
    expect(api.updateMeme).toHaveBeenCalledWith(2, {
      title: "已编辑",
      description: null,
      source: null,
      tags: ["reaction"],
      template_id: null,
    });
    expect(api.listTags).toHaveBeenCalledTimes(3);
    expect(api.listMemes).toHaveBeenCalledTimes(3);

    button("删除").click();
    await vi.waitFor(() => {
      expect(api.deleteMeme).toHaveBeenCalledWith(2);
      expect(document.querySelector("[data-detail-title]")).toBeNull();
    });
  });

  it("loads templates and uses them in upload, edit and detail views", async () => {
    const assigned = {
      ...makeMeme(1, "Doge Meme"),
      template: dogeTemplate,
    };
    const created = {
      ...makeMeme(2, "上传模板 Meme"),
      template: dogeTemplate,
    };
    const cleared = { ...assigned, template: null };
    const api = makeApi({
      listTemplates: vi.fn().mockResolvedValue([dogeTemplate]),
      listMemes: vi
        .fn()
        .mockResolvedValueOnce([assigned])
        .mockResolvedValueOnce([assigned, created])
        .mockResolvedValueOnce([cleared, created]),
      uploadMeme: vi.fn().mockResolvedValue(created),
      updateMeme: vi.fn().mockResolvedValue(cleared),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    expect(api.listTemplates).toHaveBeenCalledTimes(1);
    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();
    expect(document.querySelector(".metadata")?.textContent).toContain("Doge");

    button("图片上传").click();
    const fileInput =
      document.querySelector<HTMLInputElement>('[name="batch_files"]');
    const uploadTemplate =
      document.querySelector<HTMLSelectElement>(
        '[data-batch-dialog] [name="template_id"]',
      );
    if (!fileInput || !uploadTemplate) {
      throw new Error("Missing upload template controls");
    }
    expect(uploadTemplate.textContent).toContain("Doge");
    uploadTemplate.value = "3";
    Object.defineProperty(fileInput, "files", {
      value: [new File(["image"], "doge.png", { type: "image/png" })],
    });
    fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    button("开始上传").click();
    await vi.waitFor(() => {
      expect(api.uploadMeme).toHaveBeenCalledWith(
        expect.objectContaining({ template_id: 3 }),
      );
    });

    await vi.waitFor(() =>
      expect(document.querySelector('[data-meme-id="2"]')).not.toBeNull(),
    );
    document.querySelector<HTMLButtonElement>('[data-meme-id="2"]')?.click();
    button("编辑").click();
    const editForm = document.querySelector<HTMLFormElement>("#edit-form");
    const editTemplate = editForm?.elements.namedItem(
      "template_id",
    ) as HTMLSelectElement | null;
    if (!editForm || !editTemplate) {
      throw new Error("Missing edit template controls");
    }
    expect(editTemplate.value).toBe("3");
    editTemplate.value = "";
    editForm.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    );
    await vi.waitFor(() => {
      expect(api.updateMeme).toHaveBeenCalledWith(
        2,
        expect.objectContaining({ template_id: null }),
      );
    });
  });

  it("creates, edits and deletes templates in the management dialog", async () => {
    const renamed = { ...dogeTemplate, name: "Doge Classic" };
    const listTemplates = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([dogeTemplate])
      .mockResolvedValueOnce([renamed])
      .mockResolvedValueOnce([]);
    const api = makeApi({
      listTemplates,
      createTemplate: vi.fn().mockResolvedValue(dogeTemplate),
      updateTemplate: vi.fn().mockResolvedValue(renamed),
      deleteTemplate: vi.fn().mockResolvedValue(undefined),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    button("模板管理").click();
    const dialog =
      document.querySelector<HTMLDialogElement>("#template-dialog");
    const form = document.querySelector<HTMLFormElement>("#template-form");
    if (!dialog || !form) {
      throw new Error("Missing template manager");
    }
    expect(dialog.open).toBe(true);
    (form.elements.namedItem("name") as HTMLInputElement).value = "Doge";
    (form.elements.namedItem("description") as HTMLTextAreaElement).value =
      "经典柴犬模板";
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    );
    await vi.waitFor(() => {
      expect(api.createTemplate).toHaveBeenCalledWith({
        name: "Doge",
        description: "经典柴犬模板",
      });
      expect(document.querySelector(".template-row")?.textContent).toContain(
        "Doge",
      );
    });

    document
      .querySelector<HTMLButtonElement>('[data-edit-template="3"]')
      ?.click();
    (form.elements.namedItem("name") as HTMLInputElement).value =
      "Doge Classic";
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    );
    await vi.waitFor(() => {
      expect(api.updateTemplate).toHaveBeenCalledWith(3, {
        name: "Doge Classic",
        description: "经典柴犬模板",
      });
      expect(document.querySelector(".template-row")?.textContent).toContain(
        "Doge Classic",
      );
    });

    document
      .querySelector<HTMLButtonElement>('[data-delete-template="3"]')
      ?.click();
    await vi.waitFor(() => {
      expect(confirm).toHaveBeenCalled();
      expect(api.deleteTemplate).toHaveBeenCalledWith(3);
      expect(api.listMemePage).toHaveBeenCalledTimes(2);
      expect(listTemplates).toHaveBeenCalledTimes(4);
    });
  });

  it("shows a retry action when the list request fails", async () => {
    const listMemes = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce([makeMeme(1)]);
    const app = new MemeVaultApp(root(), makeApi({ listMemes }));

    await app.start();
    expect(document.querySelector("[data-list-error]")?.textContent).toContain(
      "网络请求失败",
    );

    button("重试").click();
    await vi.waitFor(() => {
      expect(document.querySelectorAll("[data-meme-id]")).toHaveLength(1);
    });
  });

  it("shows a random request error while the library is empty", async () => {
    const api = makeApi({
      getRandomMeme: vi.fn().mockRejectedValue(new Error("empty")),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    button("随机一个").click();

    await vi.waitFor(() => {
      expect(
        document.querySelector("[data-action-error]")?.textContent,
      ).toContain("网络请求失败");
    });
  });

  it("shows a retry action when a page request fails", async () => {
    const firstPage = Array.from({ length: 24 }, (_, index) =>
      makeMeme(index + 1),
    );
    const listMemes = vi
      .fn()
      .mockResolvedValueOnce(firstPage)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce([makeMeme(25)]);
    const app = new MemeVaultApp(root(), makeApi({ listMemes }));
    await app.start();

    button("下一页").click();
    await vi.waitFor(() => {
      expect(document.querySelector("[data-list-error]")).not.toBeNull();
    });
    expect(document.querySelectorAll("[data-meme-id]")).toHaveLength(0);

    button("重试").click();
    await vi.waitFor(() => {
      expect(document.querySelectorAll("[data-meme-id]")).toHaveLength(1);
    });
    expect(listMemes).toHaveBeenLastCalledWith(
      expect.objectContaining({ offset: 24, limit: 24 }),
    );
  });

  it("does not let a completed edit replace a newer selection", async () => {
    const first = makeMeme(1, "第一个");
    const second = makeMeme(2, "第二个");
    const updated = { ...first, title: "第一个已编辑" };
    const pendingUpdate = deferred<MemeResponse>();
    const api = makeApi({
      listMemes: vi
        .fn()
        .mockResolvedValueOnce([first, second])
        .mockResolvedValueOnce([updated, second]),
      updateMeme: vi.fn().mockReturnValue(pendingUpdate.promise),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();
    button("编辑").click();
    const editForm = document.querySelector<HTMLFormElement>("#edit-form");
    if (!editForm) {
      throw new Error("Missing edit form");
    }
    (editForm.elements.namedItem("title") as HTMLInputElement).value =
      "第一个已编辑";
    editForm.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    );
    document.querySelector<HTMLButtonElement>('[data-meme-id="2"]')?.click();

    pendingUpdate.resolve(updated);
    await vi.waitFor(() => {
      expect(api.listMemes).toHaveBeenCalledTimes(1);
      expect(api.listTags).toHaveBeenCalledTimes(2);
      expect(document.querySelector("[data-detail-title]")?.textContent).toBe(
        "第二个",
      );
    });
  });

  it("creates a template and its reference image in one request", async () => {
    const referencedTemplate = {
      ...dogeTemplate,
      reference_image_url: "/media/template-images/doge.png",
      reference_thumbnail_url: "/media/template-thumbnails/doge.png",
      reference_mime_type: "image/png",
      reference_width: 320,
      reference_height: 240,
    };
    const listTemplates = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([referencedTemplate]);
    const createTemplateWithReferenceImage = vi
      .fn()
      .mockResolvedValue(referencedTemplate);
    const api = makeApi({
      listTemplates,
      createTemplateWithReferenceImage,
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    button("模板管理").click();
    const form = document.querySelector<HTMLFormElement>("#template-form");
    const fileInput = form?.elements.namedItem(
      "reference_image",
    ) as HTMLInputElement | null;
    if (!form || !fileInput) {
      throw new Error("Missing template form controls");
    }
    const file = new File(["image"], "doge.png", { type: "image/png" });
    (form.elements.namedItem("name") as HTMLInputElement).value = "Doge";
    Object.defineProperty(fileInput, "files", { value: [file] });
    fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => {
      const preview = document.querySelector<HTMLImageElement>(
        "#template-reference-input-preview img",
      );
      expect(preview?.src).toMatch(/^data:image\/png;base64,/);
      expect(preview?.alt).toContain("doge.png");
    });
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    );

    await vi.waitFor(() => {
      expect(createTemplateWithReferenceImage).toHaveBeenCalledWith(
        { name: "Doge", description: null },
        file,
      );
      expect(api.createTemplate).not.toHaveBeenCalled();
    });
  });

  it("shows the reference image thumbnail in template management", async () => {
    const referencedTemplate = {
      ...dogeTemplate,
      reference_image_url: "/media/template-images/doge.png",
      reference_thumbnail_url: "/media/template-thumbnails/doge-thumb.png",
      reference_mime_type: "image/png",
      reference_width: 320,
      reference_height: 240,
    };
    const app = new MemeVaultApp(
      root(),
      makeApi({ listTemplates: vi.fn().mockResolvedValue([referencedTemplate]) }),
    );
    await app.start();

    button("模板管理").click();
    const preview = document.querySelector<HTMLImageElement>(
      '[data-template-reference-preview="3"]',
    );
    expect(preview?.getAttribute("src")).toBe(
      "/media/template-thumbnails/doge-thumb.png",
    );
    expect(preview?.getAttribute("alt")).toContain("Doge");

    document
      .querySelector<HTMLButtonElement>('[data-edit-template="3"]')
      ?.click();
    const formPreview = document.querySelector<HTMLImageElement>(
      "#template-reference-input-preview img",
    );
    expect(formPreview?.getAttribute("src")).toBe(
      "/media/template-thumbnails/doge-thumb.png",
    );
  });

  it("preserves the current page and card order after editing one Meme", async () => {
    const firstPage = Array.from({ length: 24 }, (_, index) =>
      makeMeme(index + 1),
    );
    const secondPage = Array.from({ length: 24 }, (_, index) =>
      makeMeme(index + 25),
    );
    const updated = {
      ...secondPage[5],
      title: "第二页已编辑",
    };
    const listMemes = vi
      .fn()
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValueOnce(secondPage);
    const api = makeApi({
      listMemes,
      updateMeme: vi.fn().mockResolvedValue(updated),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    button("下一页").click();
    await vi.waitFor(() => {
      expect(document.querySelectorAll("[data-meme-id]")).toHaveLength(24);
    });
    document
      .querySelector<HTMLElement>('[data-meme-id="30"]')
      ?.click();
    button("编辑").click();
    const orderBefore = [
      ...document.querySelectorAll<HTMLElement>("[data-meme-id]"),
    ].map((card) => Number(card.dataset.memeId));
    const untouchedCard =
      document.querySelector<HTMLElement>('[data-meme-id="29"]');
    const editedCard =
      document.querySelector<HTMLElement>('[data-meme-id="30"]');
    document.documentElement.scrollTop = 420;
    const editForm = document.querySelector<HTMLFormElement>("#edit-form");
    if (!editForm) {
      throw new Error("Missing edit form");
    }
    (editForm.elements.namedItem("title") as HTMLInputElement).value =
      "第二页已编辑";
    editForm.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    );

    await vi.waitFor(() => {
      expect(document.querySelector("[data-detail-title]")?.textContent).toBe(
        "第二页已编辑",
      );
    });
    const state = (app as unknown as { state: AppState }).state;
    const orderAfter = [
      ...document.querySelectorAll<HTMLElement>("[data-meme-id]"),
    ].map((card) => Number(card.dataset.memeId));
    expect(listMemes).toHaveBeenCalledTimes(2);
    expect(api.listTags).toHaveBeenCalledTimes(2);
    expect(state.memes).toHaveLength(24);
    expect(state.page).toBe(2);
    expect(state.memes[5]).toEqual(updated);
    expect(state.selectedMeme).toEqual(updated);
    expect(orderAfter).toEqual(orderBefore);
    expect(
      document.querySelector<HTMLElement>('[data-meme-id="29"]'),
    ).toBe(untouchedCard);
    expect(
      document.querySelector<HTMLElement>('[data-meme-id="30"]'),
    ).not.toBe(editedCard);
    expect(document.documentElement.scrollTop).toBe(420);
  });

  it("reloads the first page after deleting a Meme", async () => {
    const firstPage = Array.from({ length: 24 }, (_, index) =>
      makeMeme(index + 1),
    );
    const shiftedPage = Array.from({ length: 24 }, (_, index) =>
      makeMeme(index + 2),
    );
    const deleteApi = makeApi({
      listMemes: vi
        .fn()
        .mockResolvedValueOnce(firstPage)
        .mockResolvedValueOnce(shiftedPage),
    });
    const deleteApp = new MemeVaultApp(root(), deleteApi);
    await deleteApp.start();
    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();
    button("删除").click();

    await vi.waitFor(() => {
      expect(deleteApi.listMemes).toHaveBeenCalledTimes(2);
      expect(deleteApi.listMemes).toHaveBeenLastCalledWith(
        expect.objectContaining({ offset: 0, limit: 24 }),
      );
      expect(document.querySelectorAll("[data-meme-id]")).toHaveLength(24);
    });
  });

  it("does not let a completed delete clear a newer selection", async () => {
    const first = makeMeme(1, "第一个");
    const second = makeMeme(2, "第二个");
    const pendingDelete = deferred<void>();
    const api = makeApi({
      listMemes: vi
        .fn()
        .mockResolvedValueOnce([first, second])
        .mockResolvedValueOnce([second]),
      deleteMeme: vi.fn().mockReturnValue(pendingDelete.promise),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();
    button("删除").click();
    document.querySelector<HTMLButtonElement>('[data-meme-id="2"]')?.click();

    pendingDelete.resolve();
    await vi.waitFor(() => {
      expect(api.listMemes).toHaveBeenCalledTimes(2);
      expect(document.querySelector("[data-detail-title]")?.textContent).toBe(
        "第二个",
      );
    });
  });

  it("reports an edit failure globally after the selection changes", async () => {
    const first = makeMeme(1, "第一个");
    const second = makeMeme(2, "第二个");
    const pendingUpdate = deferred<MemeResponse>();
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([first, second]),
      updateMeme: vi.fn().mockReturnValue(pendingUpdate.promise),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();
    button("编辑").click();
    const editForm = document.querySelector<HTMLFormElement>("#edit-form");
    if (!editForm) {
      throw new Error("Missing edit form");
    }
    editForm.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    );
    document.querySelector<HTMLButtonElement>('[data-meme-id="2"]')?.click();

    pendingUpdate.reject(new Error("offline"));
    await vi.waitFor(() => {
      expect(
        document.querySelector("[data-operation-error]")?.textContent,
      ).toContain("网络请求失败");
    });
    expect(document.querySelector("[data-detail-title]")?.textContent).toBe(
      "第二个",
    );
  });

  it("reports a delete failure globally after the selection changes", async () => {
    const first = makeMeme(1, "第一个");
    const second = makeMeme(2, "第二个");
    const pendingDelete = deferred<void>();
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([first, second]),
      deleteMeme: vi.fn().mockReturnValue(pendingDelete.promise),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();
    button("删除").click();
    document.querySelector<HTMLButtonElement>('[data-meme-id="2"]')?.click();

    pendingDelete.reject(new Error("offline"));
    await vi.waitFor(() => {
      expect(
        document.querySelector("[data-operation-error]")?.textContent,
      ).toContain("网络请求失败");
    });
    expect(document.querySelector("[data-detail-title]")?.textContent).toBe(
      "第二个",
    );
  });

  it("previews AI suggestions and applies only after confirmation", async () => {
    const original = makeMeme(1, "待分析");
    const reactionTag = { ...funnyTag, id: 2, name: "reaction" };
    const updated = {
      ...original,
      description: "AI 生成的图片描述",
      tags: [funnyTag, reactionTag],
    };
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([original]),
      listTags: vi
        .fn()
        .mockResolvedValueOnce([funnyTag])
        .mockResolvedValueOnce([funnyTag, reactionTag]),
      confirmAIAnalysis: vi.fn().mockResolvedValue(updated),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();
    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();

    button("AI 分析").click();
    await vi.waitFor(() => {
      expect(document.querySelector(".ai-description")?.textContent).toBe(
        "AI 描述",
      );
    });
    expect(document.querySelector(".ai-panel .eyebrow")?.textContent).toContain(
      "gpt-5.6-luna-test",
    );
    expect(document.querySelector(".ai-panel")?.textContent).toContain(
      "看到需求时的我",
    );
    expect(
      [...document.querySelectorAll(".detail-tags .tag")].map(
        (element) => element.textContent,
      ),
    ).toEqual(["funny"]);
    expect(
      document.querySelector('[data-ai-tag="reaction"]')
        ?.closest(".ai-suggestion")
        ?.textContent,
    ).toContain("新建议");

    const funnyChoice =
      document.querySelector<HTMLInputElement>('[data-ai-tag="funny"]');
    const descriptionChoice =
      document.querySelector<HTMLInputElement>("[data-ai-description]");
    const titleChoice =
      document.querySelector<HTMLInputElement>("[data-ai-title]");
    if (!funnyChoice || !descriptionChoice || !titleChoice) {
      throw new Error("Missing AI confirmation controls");
    }
    expect(titleChoice.checked).toBe(false);
    funnyChoice.checked = false;
    funnyChoice.dispatchEvent(new Event("change", { bubbles: true }));
    descriptionChoice.checked = true;
    descriptionChoice.dispatchEvent(new Event("change", { bubbles: true }));
    button("确认采用").click();

    await vi.waitFor(() => {
      expect(api.confirmAIAnalysis).toHaveBeenCalledWith(1, 1, {
        tags: ["reaction"],
        apply_description: true,
        apply_title: false,
        template_id: null,
        apply_template: false,
      });
      expect(document.querySelector(".detail-description")?.textContent).toBe(
        "AI 生成的图片描述",
      );
    });
    expect(
      [...document.querySelectorAll(".detail-tags .tag")].map(
        (element) => element.textContent,
      ),
    ).toEqual(["funny", "reaction"]);
    expect(document.querySelector(".ai-description")).toBeNull();
    expect(button("reaction")).toBeTruthy();
  });

  it("applies the AI suggested title only after explicit selection", async () => {
    const original = makeMeme(1, "原始标题");
    const updated = { ...original, title: "看到需求时的我" };
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([original]),
      confirmAIAnalysis: vi.fn().mockResolvedValue(updated),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();
    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();
    button("AI 分析").click();
    await vi.waitFor(() => {
      expect(document.querySelector("[data-ai-title]")).not.toBeNull();
    });

    const titleChoice =
      document.querySelector<HTMLInputElement>("[data-ai-title]");
    if (!titleChoice) {
      throw new Error("Missing AI title choice");
    }
    titleChoice.checked = true;
    titleChoice.dispatchEvent(new Event("change", { bubbles: true }));
    button("确认采用").click();

    await vi.waitFor(() => {
      expect(api.confirmAIAnalysis).toHaveBeenCalledWith(
        1,
        1,
        expect.objectContaining({ apply_title: true }),
      );
      expect(document.querySelector("[data-detail-title]")?.textContent).toBe(
        "看到需求时的我",
      );
    });
  });

  it("hides the title choice for legacy AI analyses", async () => {
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([makeMeme(1)]),
      analyzeMeme: vi.fn().mockResolvedValue({
        id: 1,
        meme_id: 1,
        model_name: "legacy",
        suggested_title: null,
        description: "AI 描述",
        suggestions: [
          { name: "funny", confidence: 0.95, existing: true },
          { name: "reaction", confidence: 0.87, existing: false },
        ],
        created_at: "2026-07-27T00:00:00Z",
        confirmed_at: null,
        suggested_template: null,
      }),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();
    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();
    button("AI 分析").click();

    await vi.waitFor(() => {
      expect(document.querySelector(".ai-description")?.textContent).toBe(
        "AI 描述",
      );
    });
    expect(document.querySelector("[data-ai-title]")).toBeNull();
  });

  it("defaults to the AI template suggestion and allows choosing another template", async () => {
    const original = makeMeme(1, "模板建议");
    const updated = { ...original, template: wojakTemplate };
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([original]),
      listTemplates: vi
        .fn()
        .mockResolvedValue([dogeTemplate, wojakTemplate]),
      analyzeMeme: vi.fn().mockResolvedValue({
        id: 9,
        meme_id: 1,
        model_name: "fake",
        suggested_title: "看到需求时的我",
        description: "AI 描述",
        suggestions: [
          { name: "funny", confidence: 0.9, existing: true },
          { name: "reaction", confidence: 0.8, existing: false },
        ],
        created_at: "2026-07-28T00:00:00Z",
        confirmed_at: null,
        suggested_template: dogeTemplate,
      }),
      confirmAIAnalysis: vi.fn().mockResolvedValue(updated),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();
    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();

    button("AI 分析").click();
    await vi.waitFor(() => {
      expect(document.querySelector(".ai-template-choice")?.textContent).toContain(
        "建议模板：Doge",
      );
    });
    const select = document.querySelector<HTMLSelectElement>(
      "[data-ai-template]",
    );
    const apply = document.querySelector<HTMLInputElement>(
      "[data-ai-apply-template]",
    );
    if (!select || !apply) {
      throw new Error("Missing AI template controls");
    }
    expect(apply.checked).toBe(true);
    expect(select.value).toBe("3");
    select.value = "4";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    button("确认采用").click();

    await vi.waitFor(() => {
      expect(api.confirmAIAnalysis).toHaveBeenCalledWith(
        1,
        9,
        expect.objectContaining({
          template_id: 4,
          apply_template: true,
        }),
      );
      expect(document.querySelector(".metadata")?.textContent).toContain(
        "Wojak",
      );
    });
  });

  it("keeps AI results and selections when confirmation fails", async () => {
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([makeMeme(1)]),
      confirmAIAnalysis: vi.fn().mockRejectedValue(new Error("offline")),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();
    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();
    button("AI 分析").click();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-ai-tag="reaction"]')).not.toBeNull();
    });
    const titleChoice =
      document.querySelector<HTMLInputElement>("[data-ai-title]");
    if (!titleChoice) {
      throw new Error("Missing AI title choice");
    }
    titleChoice.checked = true;
    titleChoice.dispatchEvent(new Event("change", { bubbles: true }));

    button("确认采用").click();
    await vi.waitFor(() => {
      expect(document.querySelector(".ai-error")?.textContent).toContain(
        "网络请求失败",
      );
    });
    expect(
      document.querySelector<HTMLInputElement>('[data-ai-tag="reaction"]')
        ?.checked,
    ).toBe(true);
    expect(document.querySelector(".ai-description")?.textContent).toBe(
      "AI 描述",
    );
    expect(
      document.querySelector<HTMLInputElement>("[data-ai-title]")?.checked,
    ).toBe(true);
  });

  it("opens API settings and fills common provider presets", async () => {
    const provider = {
      id: 1,
      name: "DeepSeek",
      protocol: "openai_chat_completions" as const,
      base_url: "https://api.deepseek.com",
      has_api_key: true,
      api_key_hint: "••••1234",
      timeout_seconds: 30,
      max_retries: 1,
      retry_delay_seconds: 1,
      enabled: true,
      created_at: "2026-07-27T00:00:00Z",
      updated_at: "2026-07-27T00:00:00Z",
    };
    const api = makeApi({
      listAIProviders: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([provider]),
      createAIProvider: vi.fn().mockResolvedValue(provider),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    button("API 设置").click();
    await vi.waitFor(() => {
      expect(
        document.querySelector<HTMLDialogElement>("#api-settings-dialog")
          ?.open,
      ).toBe(true);
      expect(button("添加厂商")).toBeTruthy();
    });
    button("添加厂商").click();
    const form = document.querySelector<HTMLFormElement>("#provider-form");
    if (!form) {
      throw new Error("Missing provider form");
    }
    const preset = form.elements.namedItem("preset_id") as HTMLSelectElement;
    preset.value = "deepseek";
    preset.dispatchEvent(new Event("change", { bubbles: true }));
    expect(
      (form.elements.namedItem("base_url") as HTMLInputElement).value,
    ).toBe("https://api.deepseek.com");
    expect(
      (form.elements.namedItem("protocol") as HTMLSelectElement).value,
    ).toBe("openai_chat_completions");
    (form.elements.namedItem("api_key") as HTMLInputElement).value =
      "secret-key";
    form.dispatchEvent(
      new SubmitEvent("submit", { bubbles: true, cancelable: true }),
    );

    await vi.waitFor(() => {
      expect(api.createAIProvider).toHaveBeenCalledWith(
        expect.objectContaining({
          preset_id: "deepseek",
          name: "DeepSeek",
          base_url: "https://api.deepseek.com",
          api_key: "secret-key",
        }),
      );
      expect(document.querySelector(".provider-row")?.textContent).toContain(
        "DeepSeek",
      );
    });
  });

  it("activates only a vision-capable model from the model list", async () => {
    const provider = {
      id: 1,
      name: "Qwen",
      protocol: "openai_chat_completions" as const,
      base_url: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      has_api_key: true,
      api_key_hint: "••••1234",
      timeout_seconds: 30,
      max_retries: 1,
      retry_delay_seconds: 1,
      enabled: true,
      created_at: "2026-07-27T00:00:00Z",
      updated_at: "2026-07-27T00:00:00Z",
    };
    const inactive = {
      id: 8,
      provider_id: 1,
      model_id: "qwen3.6-flash",
      display_name: "Qwen3.6 Flash",
      supports_vision: true,
      supports_image_embedding: false,
      enabled: true,
      is_active: false,
      is_embedding_active: false,
      created_at: "2026-07-27T00:00:00Z",
      updated_at: "2026-07-27T00:00:00Z",
    };
    const api = makeApi({
      listAIProviders: vi.fn().mockResolvedValue([provider]),
      listAIModels: vi
        .fn()
        .mockResolvedValueOnce([inactive])
        .mockResolvedValueOnce([{ ...inactive, is_active: true }]),
      updateAIModel: vi.fn().mockResolvedValue({
        ...inactive,
        is_active: true,
      }),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();
    button("API 设置").click();
    await vi.waitFor(() => {
      expect(
        document.querySelector("[data-settings-tab='models']"),
      ).not.toBeNull();
      expect(api.listAIModels).toHaveBeenCalledTimes(1);
    });
    button("模型列表").click();
    await vi.waitFor(() => {
      expect(document.querySelector("[data-model-record-id='8']")).not.toBeNull();
    });
    button("用于图片分析").click();

    await vi.waitFor(() => {
      expect(api.updateAIModel).toHaveBeenCalledWith(8, {
        is_active: true,
      });
      expect(button("当前分析模型")).toBeTruthy();
    });
  });

  it("activates an image embedding model independently from image analysis", async () => {
    const provider = {
      id: 2,
      name: "阿里云百炼图像向量",
      protocol: "dashscope_multimodal_embedding" as const,
      base_url: "https://dashscope.aliyuncs.com/api/v1",
      has_api_key: true,
      api_key_hint: "••••1234",
      timeout_seconds: 30,
      max_retries: 1,
      retry_delay_seconds: 1,
      enabled: true,
      created_at: "2026-07-27T00:00:00Z",
      updated_at: "2026-07-27T00:00:00Z",
    };
    const embeddingModel = {
      id: 9,
      provider_id: 2,
      model_id: "multimodal-embedding-v1",
      display_name: "Multimodal Embedding V1",
      supports_vision: false,
      supports_image_embedding: true,
      enabled: true,
      is_active: false,
      is_embedding_active: false,
      created_at: "2026-07-27T00:00:00Z",
      updated_at: "2026-07-27T00:00:00Z",
    };
    const api = makeApi({
      listAIProviders: vi.fn().mockResolvedValue([provider]),
      listAIModels: vi
        .fn()
        .mockResolvedValueOnce([embeddingModel])
        .mockResolvedValueOnce([
          { ...embeddingModel, is_embedding_active: true },
        ]),
      updateAIModel: vi.fn().mockResolvedValue({
        ...embeddingModel,
        is_embedding_active: true,
      }),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    button("API 设置").click();
    await vi.waitFor(() => {
      expect(document.querySelector("[data-settings-tab='models']")).not.toBeNull();
    });
    button("模型列表").click();
    await vi.waitFor(() => {
      expect(document.querySelector("[data-model-record-id='9']")).not.toBeNull();
    });
    button("用于图像与语义向量").click();

    await vi.waitFor(() => {
      expect(api.updateAIModel).toHaveBeenCalledWith(9, {
        is_embedding_active: true,
      });
      expect(button("当前图像与语义向量模型")).toBeTruthy();
    });
  });

  it("opens the selected original image in a reusable viewer", async () => {
    const portrait = {
      ...makeMeme(1, "纵向 Meme"),
      width: 1260,
      height: 1861,
    };
    const app = new MemeVaultApp(
      root(),
      makeApi({ listMemes: vi.fn().mockResolvedValue([portrait]) }),
    );
    await app.start();

    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();
    document.querySelector<HTMLButtonElement>("[data-open-viewer]")?.click();

    const dialog =
      document.querySelector<HTMLDialogElement>("#image-viewer-dialog");
    const image = dialog?.querySelector<HTMLImageElement>("[data-viewer-image]");
    const link = dialog?.querySelector<HTMLAnchorElement>("[data-viewer-link]");
    expect(dialog?.open).toBe(true);
    expect(image?.getAttribute("src")).toBe(portrait.image_url);
    expect(image?.getAttribute("width")).toBe("1260");
    expect(image?.getAttribute("height")).toBe("1861");
    expect(image?.style.getPropertyValue("--viewer-natural-width")).toBe("1260px");
    expect(Number(image?.style.getPropertyValue("--viewer-aspect"))).toBeCloseTo(1260 / 1861, 4);
    expect(dialog?.querySelector("[data-viewer-title]")?.textContent).toBe(
      "纵向 Meme",
    );
    expect(link?.getAttribute("href")).toBe(portrait.image_url);
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");

    dialog?.querySelector<HTMLButtonElement>("[data-close-viewer]")?.click();
    expect(image?.style.getPropertyValue("--viewer-aspect")).toBe("");
    expect(image?.style.getPropertyValue("--viewer-natural-width")).toBe("");
  });

  it("closes only for the viewer backdrop or explicit close button", async () => {
    const meme = makeMeme(1, "查看边界");
    const app = new MemeVaultApp(
      root(),
      makeApi({ listMemes: vi.fn().mockResolvedValue([meme]) }),
    );
    await app.start();
    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();
    const trigger =
      document.querySelector<HTMLButtonElement>("[data-open-viewer]");
    trigger?.click();

    const dialog =
      document.querySelector<HTMLDialogElement>("#image-viewer-dialog");
    const content = dialog?.querySelector<HTMLElement>(".image-viewer-content");
    const title = dialog?.querySelector<HTMLElement>("[data-viewer-title]");
    content?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    title?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(dialog?.open).toBe(true);

    dialog
      ?.querySelector<HTMLButtonElement>("[data-close-viewer]")
      ?.click();
    expect(dialog?.open).toBe(false);

    trigger?.click();
    expect(dialog?.open).toBe(true);
    dialog?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(dialog?.open).toBe(false);
  });

  it("recovers when a valid image opens after a failed viewer image", async () => {
    const broken = makeMeme(1, "损坏图片");
    const valid = makeMeme(2, "正常图片");
    const app = new MemeVaultApp(
      root(),
      makeApi({ listMemes: vi.fn().mockResolvedValue([broken, valid]) }),
    );
    await app.start();

    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();
    document.querySelector<HTMLButtonElement>("[data-open-viewer]")?.click();
    const dialog =
      document.querySelector<HTMLDialogElement>("#image-viewer-dialog");
    const image = dialog?.querySelector<HTMLImageElement>("[data-viewer-image]");
    const frame = dialog?.querySelector<HTMLElement>("[data-viewer-frame]");
    const error = dialog?.querySelector<HTMLElement>("[data-viewer-error]");
    image?.dispatchEvent(new Event("error"));
    expect(image?.hidden).toBe(true);
    expect(frame?.classList.contains("is-broken")).toBe(true);
    expect(error?.hidden).toBe(false);

    dialog?.close();
    document.querySelector<HTMLButtonElement>('[data-meme-id="2"]')?.click();
    document.querySelector<HTMLButtonElement>("[data-open-viewer]")?.click();
    expect(image?.hidden).toBe(false);
    expect(frame?.classList.contains("is-broken")).toBe(false);
    expect(error?.hidden).toBe(true);
    expect(image?.getAttribute("src")).toBe(valid.image_url);
  });

  it("does not call showModal again while the viewer is open", async () => {
    const showModal = vi.spyOn(
      HTMLDialogElement.prototype,
      "showModal",
    );
    const app = new MemeVaultApp(
      root(),
      makeApi({ listMemes: vi.fn().mockResolvedValue([makeMeme(1)]) }),
    );
    await app.start();
    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();

    const trigger =
      document.querySelector<HTMLButtonElement>("[data-open-viewer]");
    trigger?.click();
    trigger?.click();

    expect(showModal).toHaveBeenCalledTimes(1);
  });

  it("renders only the cover in cards and the ordered group in detail", async () => {
    const meme = makeCompositeMeme();
    const app = new MemeVaultApp(
      root(),
      makeApi({ listMemes: vi.fn().mockResolvedValue([meme]) }),
    );

    await app.start();

    const card = document.querySelector<HTMLElement>('[data-meme-id="1"]');
    expect(card?.querySelectorAll(".card-image img")).toHaveLength(1);
    expect(card?.querySelector(".card-image img")?.getAttribute("src")).toBe(
      meme.thumbnail_url,
    );
    expect(card?.querySelector(".image-count-badge")?.textContent).toContain(
      "3 张",
    );
    const manifest = card?.querySelector<HTMLTemplateElement>("[data-focus-media-manifest]");
    expect([...manifest!.content.querySelectorAll<HTMLElement>("[data-focus-media]")]
      .map(image => image.dataset.originalSrc)).toEqual(
        meme.images.map(image => image.image_url),
      );

    card?.click();
    const detailImages = [
      ...document.querySelectorAll<HTMLImageElement>(".detail-image img"),
    ];
    expect(detailImages.map((image) => image.getAttribute("src"))).toEqual(
      meme.images.map((image) => image.image_url),
    );
    expect(document.querySelector("[data-cover-label]")?.textContent).toContain(
      "封面",
    );
  });

  it("navigates the complete image group and clears the viewer on close", async () => {
    const meme = makeCompositeMeme();
    const app = new MemeVaultApp(
      root(),
      makeApi({ listMemes: vi.fn().mockResolvedValue([meme]) }),
    );
    await app.start();
    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();

    document
      .querySelector<HTMLButtonElement>('[data-image-index="1"]')
      ?.click();
    const dialog =
      document.querySelector<HTMLDialogElement>("#image-viewer-dialog");
    const viewer = dialog?.querySelector<HTMLImageElement>("[data-viewer-image]");
    const previous =
      dialog?.querySelector<HTMLButtonElement>("[data-viewer-previous]");
    const next = dialog?.querySelector<HTMLButtonElement>("[data-viewer-next]");
    expect(viewer?.getAttribute("src")).toBe(meme.images[1].image_url);
    expect(previous?.disabled).toBe(false);
    expect(next?.disabled).toBe(false);

    next?.click();
    expect(viewer?.getAttribute("src")).toBe(meme.images[2].image_url);
    expect(next?.disabled).toBe(true);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" }));
    expect(viewer?.getAttribute("src")).toBe(meme.images[1].image_url);

    dialog
      ?.querySelector<HTMLButtonElement>("[data-close-viewer]")
      ?.click();
    expect(dialog?.open).toBe(false);
    expect(viewer?.hasAttribute("src")).toBe(false);
  });

  it("renders an actionable empty Vault state", async () => {
    const app = new MemeVaultApp(root(), makeApi());
    await app.start();

    expect(document.querySelector(".library-empty-state")?.textContent)
      .toContain("Vault 还是空的");
    document.querySelector<HTMLButtonElement>("[data-empty-upload]")?.click();
    expect(document.querySelector<HTMLDialogElement>(".batch-upload-dialog")?.open)
      .toBe(true);
  });

  it("clears active filters from the no-results state", async () => {
    const listMemes = vi.fn()
      .mockResolvedValueOnce([makeMeme(1)])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([makeMeme(1)]);
    const app = new MemeVaultApp(root(), makeApi({ listMemes }));
    await app.start();

    button("funny").click();
    await vi.waitFor(() => {
      expect(document.querySelector("[data-clear-library-filters]")).not.toBeNull();
    });
    document.querySelector<HTMLButtonElement>("[data-clear-library-filters]")?.click();
    await vi.waitFor(() => {
      expect(document.querySelectorAll("[data-meme-id]")).toHaveLength(1);
    });
    expect(document.querySelector<HTMLButtonElement>('[data-tag="funny"]')?.ariaPressed)
      .toBe("false");
  });

  it("connects the current Viewer image to Meme Forge", async () => {
    const meme = makeCompositeMeme(31);
    const app = new MemeVaultApp(root(), makeApi({ listMemes: vi.fn().mockResolvedValue([meme]) }));
    await app.start();
    document.querySelector<HTMLElement>('[data-meme-id="31"]')?.click();
    document.querySelector<HTMLButtonElement>('[data-image-index="1"]')?.click();
    const viewer = document.querySelector<HTMLDialogElement>("#image-viewer-dialog")!;
    expect(viewer.open).toBe(true);
    viewer.querySelector<HTMLButtonElement>("[data-viewer-forge]")!.click();
    expect(viewer.open).toBe(false);
    expect(document.querySelector<HTMLDialogElement>("[data-meme-maker-dialog]")?.open).toBe(true);
  });

  it("copies the image currently selected in the viewer", async () => {
    const meme = makeCompositeMeme();
    const write = vi.fn().mockResolvedValue(undefined);
    class TestClipboardItem { constructor(readonly data: Record<string, Blob>) {} }
    vi.stubGlobal("ClipboardItem", TestClipboardItem);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { write } });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob(["png"], { type: "image/png" })),
    });
    vi.stubGlobal("fetch", fetchMock);
    const app = new MemeVaultApp(root(), makeApi({ listMemes: vi.fn().mockResolvedValue([meme]) }));
    await app.start();
    document.querySelector<HTMLElement>('[data-meme-id="1"]')?.click();
    document.querySelector<HTMLButtonElement>('[data-image-index="1"]')?.click();
    document.querySelector<HTMLButtonElement>("[data-viewer-next]")?.click();
    document.querySelector<HTMLButtonElement>("[data-viewer-copy]")?.click();
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    expect(fetchMock).toHaveBeenCalledWith(meme.images[2].image_url);
  });

  it("appends, deletes and reorders images with busy and error feedback", async () => {
    const meme = makeCompositeMeme();
    const appended = {
      ...meme,
      images: [...meme.images, makeMemeImage(14, 3, "fourth")],
      image_count: 4,
    };
    const appendResult = deferred<MemeResponse>();
    const reorderResult = deferred<MemeResponse>();
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([meme]),
      appendMemeImage: vi.fn(() => appendResult.promise),
      reorderMemeImages: vi.fn(() => reorderResult.promise),
      deleteMemeImage: vi.fn().mockRejectedValue(new Error("删除失败")),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();
    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();

    const file = new File(["fourth"], "fourth.png", { type: "image/png" });
    const input =
      document.querySelector<HTMLInputElement>("[data-append-image]");
    Object.defineProperty(input, "files", {
      configurable: true,
      value: [file],
    });
    input?.dispatchEvent(new Event("change", { bubbles: true }));
    expect(api.appendMemeImage).toHaveBeenCalledWith(meme.id, file);
    await vi.waitFor(() => {
      expect(
        document.querySelector<HTMLInputElement>("[data-append-image]")
          ?.disabled,
      ).toBe(true);
    });
    appendResult.resolve(appended);
    await vi.waitFor(() => {
      expect(document.querySelectorAll("[data-image-id]")).toHaveLength(4);
    });

    const firstCard =
      document.querySelector<HTMLElement>('[data-image-id="11"]');
    const thirdCard =
      document.querySelector<HTMLElement>('[data-image-id="13"]');
    firstCard?.dispatchEvent(new Event("dragstart", { bubbles: true }));
    thirdCard?.dispatchEvent(new Event("dragover", { bubbles: true }));
    thirdCard?.dispatchEvent(new Event("drop", { bubbles: true }));
    expect(api.reorderMemeImages).toHaveBeenCalledWith(meme.id, [12, 13, 11, 14]);
    reorderResult.resolve({
      ...appended,
      images: [
        appended.images[1],
        appended.images[2],
        appended.images[0],
        appended.images[3],
      ].map((image, position) => ({ ...image, position })),
    });
    await vi.waitFor(() => {
      expect(
        document.querySelector<HTMLInputElement>("[data-append-image]")
          ?.disabled,
      ).toBe(false);
    });

    document
      .querySelector<HTMLButtonElement>('[data-delete-image="12"]')
      ?.click();
    await vi.waitFor(() => {
      expect(document.querySelector("[data-image-error]")?.textContent).toContain(
        "网络请求失败",
      );
    });
  });

  it("searches and batch-adds relations, then removes one relation", async () => {
    const selected = makeMeme(1, "当前");
    const related = makeMeme(2, "已关联");
    const third = { ...makeMeme(3, "候选甲"), description: "目标 alpha" };
    const fourth = { ...makeMeme(4, "候选乙"), description: "目标 beta" };
    const addResult = deferred<MemeResponse[]>();
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([selected, related, third, fourth]),
      listMemeRelations: vi.fn().mockResolvedValue([related]),
      addMemeRelations: vi.fn(() => addResult.promise),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();
    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();
    await vi.waitFor(() => {
      expect(document.querySelector("[data-related-meme=\"2\"]")).not.toBeNull();
    });

    document
      .querySelector<HTMLButtonElement>("[data-open-relations]")
      ?.click();
    const dialog =
      document.querySelector<HTMLDialogElement>("[data-relation-dialog]");
    expect(dialog?.open).toBe(true);
    const search =
      dialog?.querySelector<HTMLInputElement>("[data-relation-search]");
    if (search) {
      search.value = "目标";
      search.dispatchEvent(new Event("input", { bubbles: true }));
    }
    expect(dialog?.querySelector('[data-relation-choice="1"]')).toBeNull();
    expect(dialog?.querySelector('[data-relation-choice="2"]')).toBeNull();
    expect(dialog?.querySelector('[data-relation-choice="3"]')).not.toBeNull();
    expect(dialog?.querySelector('[data-relation-choice="4"]')).not.toBeNull();

    for (const id of [3, 4]) {
      const choice = dialog?.querySelector<HTMLInputElement>(
        `[data-relation-choice="${id}"]`,
      );
      choice?.click();
    }
    dialog
      ?.querySelector<HTMLButtonElement>("[data-save-relations]")
      ?.click();
    expect(api.addMemeRelations).toHaveBeenCalledWith(1, [3, 4]);
    expect(
      dialog?.querySelector<HTMLButtonElement>("[data-save-relations]")?.disabled,
    ).toBe(true);

    addResult.resolve([related, third, fourth]);
    await vi.waitFor(() => {
      expect(dialog?.open).toBe(false);
      expect(document.querySelector("[data-related-meme=\"4\"]")).not.toBeNull();
    });

    document
      .querySelector<HTMLButtonElement>('[data-remove-relation="2"]')
      ?.click();
    await vi.waitFor(() => {
      expect(api.deleteMemeRelation).toHaveBeenCalledWith(1, 2);
      expect(document.querySelector("[data-related-meme=\"2\"]")).toBeNull();
    });
  });

  it("keeps a newer relation removal busy when an older request settles", async () => {
    const first = makeMeme(1, "甲");
    const second = makeMeme(2, "乙");
    const third = makeMeme(3, "丙");
    const firstRemoval = deferred<void>();
    const secondRemoval = deferred<void>();
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([first, second, third]),
      listMemeRelations: vi.fn((id: number) =>
        Promise.resolve(id === 1 ? [second] : id === 2 ? [third] : []),
      ),
      deleteMemeRelation: vi
        .fn()
        .mockImplementationOnce(() => firstRemoval.promise)
        .mockImplementationOnce(() => secondRemoval.promise),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();
    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-remove-relation="2"]')).not.toBeNull();
    });
    document
      .querySelector<HTMLButtonElement>('[data-remove-relation="2"]')
      ?.click();

    document.querySelector<HTMLButtonElement>('[data-meme-id="2"]')?.click();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-remove-relation="3"]')).not.toBeNull();
    });
    document
      .querySelector<HTMLButtonElement>('[data-remove-relation="3"]')
      ?.click();
    await vi.waitFor(() => {
      expect(
        document.querySelector<HTMLButtonElement>(
          '[data-remove-relation="3"]',
        )?.textContent,
      ).toContain("正在移除");
    });

    firstRemoval.resolve();
    await vi.waitFor(() => {
      expect(api.deleteMemeRelation).toHaveBeenCalledTimes(2);
    });
    expect(
      document.querySelector<HTMLButtonElement>('[data-remove-relation="3"]')
        ?.textContent,
    ).toContain("正在移除");
    expect(
      document.querySelector<HTMLButtonElement>('[data-remove-relation="3"]')
        ?.disabled,
    ).toBe(true);

    secondRemoval.resolve();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-related-meme="3"]')).toBeNull();
    });
  });

  it("shows relation loading failures without stale peers", async () => {
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([makeMeme(1), makeMeme(2)]),
      listMemeRelations: vi.fn().mockRejectedValue(new Error("关联加载失败")),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();

    await vi.waitFor(() => {
      expect(
        document.querySelector("[data-relation-error]")?.textContent,
      ).toContain("网络请求失败");
    });
    expect(document.querySelector("[data-related-meme]")).toBeNull();
  });

  it("renders direct download links for details and the current viewer image", async () => {
    const composite = makeCompositeMeme();
    const app = new MemeVaultApp(root(), makeApi({ listMemes: vi.fn().mockResolvedValue([composite]) }));
    await app.start();
    expect(button("批量下载")).toBeTruthy();
    document.querySelector<HTMLButtonElement>(`[data-meme-id="${composite.id}"]`)?.click();
    const group = document.querySelector<HTMLAnchorElement>("[data-download-meme]");
    expect(group?.textContent).toContain("下载图片组");
    expect(group?.getAttribute("href")).toBe(`/api/memes/${composite.id}/download`);
    document.querySelector<HTMLButtonElement>('[data-image-index="0"][data-open-viewer]')?.click();
    let download = document.querySelector<HTMLAnchorElement>("[data-viewer-download]");
    expect(download?.getAttribute("href")).toBe(`/api/memes/${composite.id}/images/${composite.images[0].id}/download`);
    document.querySelector<HTMLButtonElement>("[data-viewer-next]")?.click();
    download = document.querySelector<HTMLAnchorElement>("[data-viewer-download]");
    expect(download?.getAttribute("href")).toBe(`/api/memes/${composite.id}/images/${composite.images[1].id}/download`);
    expect(document.querySelector<HTMLAnchorElement>("[data-viewer-link]")?.target).toBe("_blank");
  });

  it("keeps browsing and selection state across immersive mode", async () => {
    localStorage.setItem("meme-vault.page-size", "96");
    localStorage.setItem("meme-vault.card-size", "large");
    localStorage.setItem("meme-vault.card-motion-preset", "drunk");
    const meme = makeMeme(1, "Miku");
    const app = new MemeVaultApp(
      root(),
      makeApi({ listMemes: vi.fn().mockResolvedValue([meme]) }),
    );
    await app.start();
    document.querySelector<HTMLButtonElement>('[data-meme-id="1"]')?.click();
    const state = (app as unknown as { state: AppState }).state;
    state.query = "Miku";
    state.selectedTags = ["funny"];
    state.listSort = "shuffle";
    const before = {
      query: state.query,
      selectedTags: [...state.selectedTags],
      listSort: state.listSort,
      pageSize: state.pageSize,
      cardSize: state.cardSize,
      selectedMeme: state.selectedMeme,
    };

    document.querySelector<HTMLButtonElement>("#open-immersive")?.click();
    expect(document.documentElement.dataset.vaultMode).toBe("immersive");
    expect(document.querySelector<HTMLElement>("#meme-grid")?.dataset.cardSize).toBe("large");
    expect(document.querySelector<HTMLElement>("#meme-grid")?.dataset.cardMotion).toBe("drunk");
    document.querySelector<HTMLButtonElement>("[data-exit-immersive]")?.click();

    expect(document.documentElement.dataset.vaultMode).toBe("normal");
    expect({
      query: state.query,
      selectedTags: state.selectedTags,
      listSort: state.listSort,
      pageSize: state.pageSize,
      cardSize: state.cardSize,
      selectedMeme: state.selectedMeme,
    }).toEqual(before);
  });

  it("appends immersive pages without replacing old cards or polluting the normal page", async () => {
    localStorage.setItem("meme-vault.card-size", "extra-large");
    const listMemePage = vi.fn(async ({ page }) => page === 1
      ? memePage([makeMeme(1), makeMeme(2)], 48, 1)
      : memePage([makeMeme(3), makeMeme(4)], 48, 2));
    const app = new MemeVaultApp(root(), makeApi({ listMemePage }));
    await app.start();
    const state = (app as unknown as { state: AppState }).state;
    document.querySelector<HTMLButtonElement>("#open-immersive")?.click();
    await Promise.resolve();

    const firstItem = document.querySelector<HTMLElement>('[data-immersive-layout-id="1"]')!;
    const firstPosition = firstItem.dataset.galleryCell;
    const feed = (app as unknown as {
      immersiveFeed: { loadNext(): Promise<void> };
    }).immersiveFeed;
    await feed.loadNext();
    await Promise.resolve();

    expect(document.querySelector('[data-immersive-layout-id="1"]')).toBe(firstItem);
    expect(firstItem.dataset.galleryCell).toBe(firstPosition);
    expect(document.querySelectorAll("[data-immersive-layout-id]")).toHaveLength(4);
    expect(document.querySelector<HTMLImageElement>('[data-meme-id="4"] [data-card-image]')?.src)
      .toContain("/media/thumbnails/stored-4.png");
    expect(state.memes.map(meme => meme.id)).toEqual([1, 2]);
    expect(document.querySelector("[data-infinite-feed-status]")?.textContent)
      .toContain("Vault 最深处");
    expect(document.querySelector("[data-immersive-previous]")).toBeNull();
    expect(document.querySelector("[data-immersive-next]")).toBeNull();

    document.querySelector<HTMLButtonElement>('[data-meme-id="4"] [data-open-meme]')?.click();
    await Promise.resolve();
    expect(document.documentElement.dataset.immersiveFocus).toBe("open");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();

    document.querySelector<HTMLButtonElement>("[data-exit-immersive]")?.click();
    await Promise.resolve();
    expect([...document.querySelectorAll<HTMLElement>("[data-meme-id]")].map(card => Number(card.dataset.memeId)))
      .toEqual([1, 2]);
  });

  it("uses immersive Random only to navigate the currently loaded cards", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const getRandomMeme = vi.fn().mockResolvedValue(makeMeme(99));
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([makeMeme(1), makeMeme(2)]),
      getRandomMeme,
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();
    const state = (app as unknown as { state: AppState }).state;
    document.querySelector<HTMLButtonElement>("#open-immersive")?.click();
    const cards = [...document.querySelectorAll<HTMLElement>("[data-meme-id]")];
    const scrolls = cards.map(card => {
      const scroll = vi.fn();
      card.scrollIntoView = scroll;
      return scroll;
    });
    document.querySelector<HTMLButtonElement>("[data-immersive-random]")?.click();

    expect(getRandomMeme).not.toHaveBeenCalled();
    expect(state.selectedMeme).toBeNull();
    expect(scrolls.filter(scroll => scroll.mock.calls.length)).toHaveLength(1);
    expect(document.querySelectorAll(".is-immersive-random-target")).toHaveLength(1);
  });

  it("destroys child controllers and global listeners cleanly on destroy()", async () => {
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([makeMeme(1)]),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    // Verify sub-controllers exist and are active
    expect(document.querySelector("#meme-grid")).not.toBeNull();

    // Call destroy
    app.destroy();

    // Trigger popstate and keydown to ensure no uncaught exceptions or duplicate actions
    window.dispatchEvent(new PopStateEvent("popstate"));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" }));

    // Re-verify that calling destroy again is idempotent and safe
    expect(() => app.destroy()).not.toThrow();
  });

  it("guards dirty detail edits against card switching and pagination until confirmed", async () => {
    const meme1 = makeMeme(1, "原标题 1");
    const meme2 = makeMeme(2, "原标题 2");
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([meme1, meme2]),
      listMemePage: vi.fn().mockResolvedValue({
        items: [meme1, meme2],
        total: 2,
        page: 1,
        page_size: 24,
        total_pages: 2,
        sort: "default",
        shuffle_seed: null,
      }),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    // Select meme 1
    document.querySelector<HTMLElement>('[data-meme-id="1"]')!.click();
    await vi.waitFor(() => expect(document.querySelector("[data-edit-meme]")).not.toBeNull());

    // Begin edit
    document.querySelector<HTMLButtonElement>("[data-edit-meme]")!.click();
    const titleInput = document.querySelector<HTMLInputElement>('form[data-edit-form] input[name="title"]')!;
    expect(titleInput).not.toBeNull();
    titleInput.value = "未保存的标题修改";

    // Attempt to switch to meme 2 while confirm returns false
    const confirmSpy = vi.fn().mockReturnValue(false);
    vi.stubGlobal("confirm", confirmSpy);
    document.querySelector<HTMLElement>('[data-meme-id="2"]')!.click();

    expect(confirmSpy).toHaveBeenCalled();
    // Selection remains meme 1 because user canceled
    const state = (app as unknown as { state: AppState }).state;
    expect(state.selectedMeme?.id).toBe(1);

    // Attempt to switch to meme 2 when confirm returns true
    confirmSpy.mockReturnValue(true);
    document.querySelector<HTMLElement>('[data-meme-id="2"]')!.click();

    expect(state.selectedMeme?.id).toBe(2);
  });

  it("shows enter hint and submit affordance in semantic search mode", async () => {
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([makeMeme(1)]),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    const searchMode = document.querySelector<HTMLSelectElement>("#search-mode")!;
    searchMode.value = "semantic";
    searchMode.dispatchEvent(new Event("change"));

    const searchInput = document.querySelector<HTMLInputElement>("#meme-search")!;
    const submitBtn = document.querySelector<HTMLButtonElement>("#semantic-search-button")!;

    expect(searchInput.placeholder).toContain("按 Enter ↵ 检索");
    expect(submitBtn.textContent).toContain("检索 ↵");
    expect(submitBtn.hidden).toBe(false);
  });

  it("v2.1: selecting a meme preserves DOM node identity, toggles .is-selected and indicator without rebuilding grid or triggering cascade", async () => {
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([makeMeme(1), makeMeme(2)]),
      listMemePage: vi.fn().mockResolvedValue({
        items: [makeMeme(1), makeMeme(2)],
        total: 2,
        page: 1,
        page_size: 24,
        total_pages: 1,
        sort: "default",
        shuffle_seed: null,
      }),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    const initialCard1 = document.querySelector<HTMLElement>('[data-meme-id="1"]')!;
    const initialCard2 = document.querySelector<HTMLElement>('[data-meme-id="2"]')!;
    expect(initialCard1).not.toBeNull();
    expect(initialCard2).not.toBeNull();

    initialCard1.click();
    // Grid was not rebuilt; exact DOM node references are preserved
    expect(document.querySelector('[data-meme-id="1"]')).toBe(initialCard1);
    expect(document.querySelector('[data-meme-id="2"]')).toBe(initialCard2);
    expect(initialCard1.classList.contains("is-selected")).toBe(true);
    expect(initialCard1.querySelector(".card-selected-indicator")).not.toBeNull();
    expect(initialCard1.hasAttribute("data-stagger-in")).toBe(false);

    initialCard2.click();
    // Again, DOM identity is strictly preserved
    expect(document.querySelector('[data-meme-id="1"]')).toBe(initialCard1);
    expect(document.querySelector('[data-meme-id="2"]')).toBe(initialCard2);
    expect(initialCard1.classList.contains("is-selected")).toBe(false);
    expect(initialCard1.querySelector(".card-selected-indicator")).toBeNull();
    expect(initialCard2.classList.contains("is-selected")).toBe(true);
    expect(initialCard2.querySelector(".card-selected-indicator")).not.toBeNull();
    expect(initialCard2.hasAttribute("data-stagger-in")).toBe(false);

    app.destroy();
  });

  it("v2.1: destroy() properly releases filterScrollFade and cascadeEntrance resources", async () => {
    const api = makeApi({
      listVaults: vi.fn().mockResolvedValue([
        { id: 1, name: "Vault 1", slug: "meme", profile: "generic" },
        { id: 2, name: "Vault 2", slug: "secondary", profile: "generic" },
      ]),
      listMemes: vi.fn().mockResolvedValue([makeMeme(1)]),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    const toolbar = document.querySelector<HTMLElement>(".library-filter-toolbar")!;
    expect(toolbar).not.toBeNull();

    const filterFadeDestroySpy = vi.spyOn((app as any).filterScrollFade, "destroy");
    const cascadeDestroySpy = vi.spyOn((app as any).cascadeEntrance, "destroy");
    const spatialLightDestroySpy = vi.spyOn((app as any).spatialLight, "destroy");

    expect(() => app.destroy()).not.toThrow();
    expect(filterFadeDestroySpy).toHaveBeenCalledTimes(1);
    expect(cascadeDestroySpy).toHaveBeenCalledTimes(1);
    expect(spatialLightDestroySpy).toHaveBeenCalledTimes(1);
  });

  it("v2.1: marks detail reveal only on meme change and sets data-ai-busy while analyzing", async () => {
    let resolveAnalyze!: (value: any) => void;
    const analyzeMeme = vi.fn().mockImplementation(
      () => new Promise((resolve) => { resolveAnalyze = resolve; }),
    );
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([makeMeme(1), makeMeme(2)]),
      listMemePage: vi.fn().mockResolvedValue({
        items: [makeMeme(1), makeMeme(2)],
        total: 2,
        page: 1,
        page_size: 24,
        total_pages: 1,
        sort: "default",
        shuffle_seed: null,
      }),
      analyzeMeme,
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    const detailPanel = document.querySelector<HTMLElement>("#detail-panel")!;
    expect(detailPanel.hasAttribute("data-detail-enter")).toBe(false);

    document.querySelector<HTMLElement>('[data-meme-id="1"]')?.click();
    await vi.waitFor(() => expect(document.querySelector(".detail-content")).not.toBeNull());
    expect(detailPanel.getAttribute("data-detail-enter")).toBe("true");
    delete detailPanel.dataset.detailEnter;

    document.querySelector<HTMLButtonElement>("[data-analyze-meme]")?.click();
    expect(document.querySelector(".ai-panel")?.getAttribute("data-ai-busy")).toBe("true");
    expect(detailPanel.hasAttribute("data-detail-enter")).toBe(false);

    resolveAnalyze({
      id: 1,
      meme_id: 1,
      model_name: "vision-test",
      suggested_title: "测试标题",
      description: "测试描述",
      suggested_template: null,
      suggestions: [],
      created_at: "2026-11-26T00:00:00Z",
    });
    await vi.waitFor(() => expect(document.querySelector(".ai-panel")?.hasAttribute("data-ai-busy")).toBe(false));
    expect(detailPanel.hasAttribute("data-detail-enter")).toBe(false);

    document.querySelector<HTMLElement>('[data-meme-id="2"]')?.click();
    await vi.waitFor(() => expect(detailPanel.getAttribute("data-detail-enter")).toBe("true"));

    app.destroy();
  });

  it("switches detail tabs and keeps active tab across AI analysis re-render", async () => {
    const analyzeMeme = vi.fn().mockResolvedValue({
      id: 1,
      meme_id: 1,
      model_name: "vision-test",
      suggested_title: "测试标题",
      description: "测试描述",
      suggested_template: null,
      suggestions: [],
      created_at: "2026-11-26T00:00:00Z",
    });
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([makeMeme(1)]),
      listMemePage: vi.fn().mockResolvedValue({
        items: [makeMeme(1)],
        total: 1,
        page: 1,
        page_size: 24,
        total_pages: 1,
        sort: "default",
        shuffle_seed: null,
      }),
      analyzeMeme,
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    document.querySelector<HTMLElement>('[data-meme-id="1"]')?.click();
    await vi.waitFor(() => expect(document.querySelector(".detail-tabs")).not.toBeNull());

    const exploreTab = document.querySelector<HTMLButtonElement>('[data-detail-tab="explore"]')!;
    const aiTab = document.querySelector<HTMLButtonElement>('[data-detail-tab="ai"]')!;
    const infoTab = document.querySelector<HTMLButtonElement>('[data-detail-tab="info"]')!;
    const explorePanel = document.querySelector<HTMLElement>('[data-detail-tab-panel="explore"]')!;
    const aiPanel = document.querySelector<HTMLElement>('[data-detail-tab-panel="ai"]')!;
    const infoPanel = document.querySelector<HTMLElement>('[data-detail-tab-panel="info"]')!;

    expect(exploreTab.getAttribute("aria-selected")).toBe("true");
    expect(explorePanel.hidden).toBe(false);
    expect(aiPanel.hidden).toBe(true);
    expect(infoPanel.hidden).toBe(true);

    infoTab.click();
    expect(infoTab.getAttribute("aria-selected")).toBe("true");
    expect(explorePanel.hidden).toBe(true);
    expect(infoPanel.hidden).toBe(false);

    aiTab.click();
    expect(aiTab.getAttribute("aria-selected")).toBe("true");
    expect(aiPanel.hidden).toBe(false);
    expect(infoPanel.hidden).toBe(true);

    document.querySelector<HTMLButtonElement>("[data-analyze-meme]")?.click();
    await vi.waitFor(() => expect(analyzeMeme).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(document.querySelector('[data-detail-tab="ai"]')?.getAttribute("aria-selected")).toBe("true"));
    expect(document.querySelector<HTMLElement>('[data-detail-tab-panel="ai"]')?.hidden).toBe(false);

    app.destroy();
  });

  it("only shows info tab in detail inspector for generic vault without AI or relation capabilities", async () => {
    const api = makeApi({
      listVaults: vi.fn().mockResolvedValue([
        {
          id: 1,
          name: "杂图",
          slug: "stuff",
          type: "generic",
          profile: "generic",
          capabilities: {},
          description: null,
          icon: null,
          meme_count: 1,
          max_file_size_mb: 100,
          appearance: {},
          background_image_url: null,
        },
      ]),
      listMemes: vi.fn().mockResolvedValue([makeMeme(1)]),
      listMemePage: vi.fn().mockResolvedValue({
        items: [makeMeme(1)],
        total: 1,
        page: 1,
        page_size: 24,
        total_pages: 1,
        sort: "default",
        shuffle_seed: null,
      }),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    document.querySelector<HTMLElement>('[data-meme-id="1"]')?.click();
    await vi.waitFor(() => expect(document.querySelector(".detail-content")).not.toBeNull());

    expect(document.querySelector('[data-detail-tab="explore"]')).toBeNull();
    expect(document.querySelector('[data-detail-tab="ai"]')).toBeNull();
    const infoTab = document.querySelector<HTMLButtonElement>('[data-detail-tab="info"]');
    expect(infoTab?.getAttribute("aria-selected")).toBe("true");
    expect(document.querySelector<HTMLElement>('[data-detail-tab-panel="info"]')?.hidden).toBe(false);

    app.destroy();
  });

  it("opens random draw ritual overlay, rolls thumbnails, rerolls, and opens viewer cleanly", async () => {
    vi.useFakeTimers();
    const first = makeMeme(1, "奖池一号");
    const second = makeMeme(2, "奖池二号");
    const third = makeMeme(3, "天选一抽");
    const rerolled = makeMeme(4, "再来一发");
    const getRandomMeme = vi.fn()
      .mockResolvedValueOnce(third)
      .mockResolvedValueOnce(rerolled);
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([first, second]),
      listMemePage: vi.fn().mockResolvedValue({
        items: [first, second],
        total: 2,
        page: 1,
        page_size: 24,
        total_pages: 1,
        sort: "default",
        shuffle_seed: null,
      }),
      getRandomMeme,
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0);
    button("随机一个").click();
    await vi.waitFor(() => expect(document.querySelector("[data-random-draw]")).not.toBeNull());
    const overlay = document.querySelector<HTMLElement>("[data-random-draw]")!;
    expect(overlay.dataset.drawStage).toBe("rolling");
    const firstRollSrc = overlay.querySelector<HTMLImageElement>("[data-draw-reel-image]")?.getAttribute("src");

    await vi.runAllTimersAsync();
    expect(overlay.dataset.drawStage).toBe("revealed");
    expect(overlay.querySelector("#random-draw-title")?.textContent).toBe("天选一抽");

    randomSpy.mockReturnValue(0.99);
    overlay.querySelector<HTMLButtonElement>("[data-draw-reroll]")?.click();
    await vi.waitFor(() => expect(overlay.dataset.drawStage).toBe("rolling"));
    const secondRollSrc = overlay.querySelector<HTMLImageElement>("[data-draw-reel-image]")?.getAttribute("src");
    expect(secondRollSrc).not.toBe(firstRollSrc);
    await vi.runAllTimersAsync();
    expect(getRandomMeme).toHaveBeenCalledTimes(2);
    expect(overlay.querySelector("#random-draw-title")?.textContent).toBe("再来一发");

    overlay.querySelector<HTMLButtonElement>("[data-draw-viewer]")?.click();
    expect(document.querySelector("[data-random-draw]")).toBeNull();
    expect(document.querySelector<HTMLDialogElement>("#image-viewer-dialog")?.open).toBe(true);

    app.destroy();
  });

  it("toggles tabletop layout, scatters cards, supports dragging in waterfall and tabletop modes", async () => {
    vi.useFakeTimers();
    const first = makeMeme(1, "桌面一号");
    const second = makeMeme(2, "桌面二号");
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([first, second]),
      listMemePage: vi.fn().mockResolvedValue({
        items: [first, second],
        total: 2,
        page: 1,
        page_size: 24,
        total_pages: 1,
        sort: "default",
        shuffle_seed: null,
      }),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    const grid = document.querySelector<HTMLElement>("#meme-grid")!;
    const cardPhysics = document.querySelector<HTMLElement>('.meme-card[data-meme-id="1"]')?.closest<HTMLElement>(".meme-card-physics")!;
    const cardButton = document.querySelector<HTMLElement>('.meme-card[data-meme-id="1"] [data-open-meme]')!;

    // Drag in normal waterfall mode: updates --card-drag-x/y and snaps back on release without selecting card
    cardButton.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 148, clientY: 136 }));
    expect(cardPhysics.classList.contains("is-card-dragging")).toBe(true);
    expect(cardPhysics.style.getPropertyValue("--card-drag-x")).toBe("48.0px");
    expect(cardPhysics.style.getPropertyValue("--card-drag-y")).toBe("36.0px");
    window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 148, clientY: 136 }));
    cardButton.click();
    expect(document.querySelector(".detail-content")).toBeNull();
    expect(cardPhysics.classList.contains("is-drag-returning")).toBe(true);
    await vi.runAllTimersAsync();
    expect(cardPhysics.style.getPropertyValue("--card-drag-x")).toBe("");

    // Toggle tabletop layout ("桌上摊牌")
    const toggle = document.querySelector<HTMLButtonElement>("[data-tabletop-toggle]")!;
    const scatter = document.querySelector<HTMLButtonElement>("[data-tabletop-scatter]")!;
    toggle.click();
    expect(grid.dataset.tabletop).toBe("active");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(scatter.hidden).toBe(false);
    const firstItem = document.querySelector<HTMLElement>('[data-immersive-layout-id="1"]')!;
    expect(firstItem.classList.contains("tabletop-card-item")).toBe(true);
    const initialX = firstItem.style.getPropertyValue("--tabletop-x");
    expect(initialX).not.toBe("");

    // Drag in tabletop mode: keeps dragged offset and raises z-index
    cardButton.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 175, clientY: 160 }));
    window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 175, clientY: 160 }));
    expect(cardPhysics.style.getPropertyValue("--card-drag-x")).toBe("75.0px");
    expect(cardPhysics.style.getPropertyValue("--card-drag-y")).toBe("60.0px");
    expect(Number(firstItem.style.zIndex)).toBeGreaterThan(20);

    // Scatter resets dragged positions cleanly
    scatter.click();
    expect(cardPhysics.style.getPropertyValue("--card-drag-x")).toBe("");

    // Entering immersive mode cleanly turns tabletop off
    document.querySelector<HTMLButtonElement>("#open-immersive")?.click();
    expect(grid.dataset.tabletop).toBeUndefined();

    app.destroy();
  });

  it("applies drunk drag swing and elastic return when card motion preset is drunk", async () => {
    vi.useFakeTimers();
    localStorage.setItem("meme-vault.card-motion-preset", "drunk");
    const first = makeMeme(1, "假酒一号");
    const second = makeMeme(2, "假酒二号");
    const api = makeApi({
      listMemes: vi.fn().mockResolvedValue([first, second]),
      listMemePage: vi.fn().mockResolvedValue({
        items: [first, second],
        total: 2,
        page: 1,
        page_size: 24,
        total_pages: 1,
        sort: "default",
        shuffle_seed: null,
      }),
    });
    const app = new MemeVaultApp(root(), api);
    await app.start();

    const cardPhysics = document.querySelector<HTMLElement>('.meme-card[data-meme-id="1"]')?.closest<HTMLElement>(".meme-card-physics")!;
    const cardButton = document.querySelector<HTMLElement>('.meme-card[data-meme-id="1"] [data-open-meme]')!;
    expect(document.querySelector("#meme-grid")?.getAttribute("data-card-motion")).toBe("drunk");

    cardButton.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 190, clientY: 140 }));
    expect(cardPhysics.classList.contains("is-card-drunk-dragging")).toBe(true);
    expect(Math.abs(Number.parseFloat(cardPhysics.style.getPropertyValue("--card-drag-rotate")))).toBeGreaterThan(8);

    window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 190, clientY: 140 }));
    expect(cardPhysics.classList.contains("is-card-drunk-dragging")).toBe(false);
    expect(cardPhysics.classList.contains("is-card-drunk-returning")).toBe(true);

    await vi.runAllTimersAsync();
    expect(cardPhysics.classList.contains("is-card-drunk-returning")).toBe(false);

    app.destroy();
  });
});
