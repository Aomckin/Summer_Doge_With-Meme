import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpatialLightController } from "./spatial-light";

describe("SpatialLightController", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.documentElement.removeAttribute("style");
    delete document.documentElement.dataset.cardMotion;
    delete document.documentElement.dataset.vaultMode;
    Object.defineProperty(document, "hidden", { configurable: true, value: false });

    vi.stubGlobal("matchMedia", vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.documentElement.removeAttribute("style");
    delete document.documentElement.dataset.cardMotion;
    delete document.documentElement.dataset.vaultMode;
  });

  it("updates root CSS variables when pointer moves, throttled by requestAnimationFrame", () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const controller = new SpatialLightController({ target });

    const pointerMove = new MouseEvent("pointermove", { clientX: 350, clientY: 220 }) as PointerEvent;
    target.dispatchEvent(pointerMove);

    expect(document.documentElement.style.getPropertyValue("--canvas-pointer-active")).toBe("");

    vi.advanceTimersByTime(20);

    expect(document.documentElement.style.getPropertyValue("--canvas-pointer-x")).toBe("350px");
    expect(document.documentElement.style.getPropertyValue("--canvas-pointer-y")).toBe("220px");
    expect(document.documentElement.style.getPropertyValue("--canvas-pointer-active")).toBe("1");

    controller.destroy();
    target.remove();
  });

  it("sets pointer-active to 0 when pointer leaves target or window blurs", () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const controller = new SpatialLightController({ target });

    target.dispatchEvent(new MouseEvent("pointermove", { clientX: 100, clientY: 100 }) as PointerEvent);
    vi.advanceTimersByTime(20);
    expect(document.documentElement.style.getPropertyValue("--canvas-pointer-active")).toBe("1");

    target.dispatchEvent(new Event("pointerleave"));
    expect(document.documentElement.style.getPropertyValue("--canvas-pointer-active")).toBe("0");

    target.dispatchEvent(new MouseEvent("pointermove", { clientX: 150, clientY: 150 }) as PointerEvent);
    vi.advanceTimersByTime(20);
    expect(document.documentElement.style.getPropertyValue("--canvas-pointer-active")).toBe("1");

    window.dispatchEvent(new Event("blur"));
    expect(document.documentElement.style.getPropertyValue("--canvas-pointer-active")).toBe("0");

    controller.destroy();
    target.remove();
  });

  it("deactivates when document visibility changes to hidden", () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const controller = new SpatialLightController({ target });

    target.dispatchEvent(new MouseEvent("pointermove", { clientX: 200, clientY: 200 }) as PointerEvent);
    vi.advanceTimersByTime(20);
    expect(document.documentElement.style.getPropertyValue("--canvas-pointer-active")).toBe("1");

    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));

    expect(document.documentElement.style.getPropertyValue("--canvas-pointer-active")).toBe("0");

    controller.destroy();
    target.remove();
  });

  it("does not activate when prefers-reduced-motion or coarse pointer or motion off", () => {
    vi.stubGlobal("matchMedia", vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    const target = document.createElement("div");
    const controller = new SpatialLightController({ target });
    target.dispatchEvent(new MouseEvent("pointermove", { clientX: 120, clientY: 80 }) as PointerEvent);
    vi.advanceTimersByTime(20);
    expect(document.documentElement.style.getPropertyValue("--canvas-pointer-active")).toBe("");
    controller.destroy();

    vi.stubGlobal("matchMedia", vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    document.documentElement.dataset.cardMotion = "off";
    const offController = new SpatialLightController({ target });
    target.dispatchEvent(new MouseEvent("pointermove", { clientX: 120, clientY: 80 }) as PointerEvent);
    vi.advanceTimersByTime(20);
    expect(document.documentElement.style.getPropertyValue("--canvas-pointer-active")).toBe("");
    offController.destroy();
  });

  it("removes CSS properties and aborts listeners on destroy", () => {
    const target = document.createElement("div");
    const abort = new AbortController();
    const controller = new SpatialLightController({ target, signal: abort.signal });
    target.dispatchEvent(new MouseEvent("pointermove", { clientX: 50, clientY: 60 }) as PointerEvent);
    vi.advanceTimersByTime(20);
    expect(document.documentElement.style.getPropertyValue("--canvas-pointer-x")).toBe("50px");
    abort.abort();
    expect(document.documentElement.style.getPropertyValue("--canvas-pointer-x")).toBe("");
    expect(document.documentElement.style.getPropertyValue("--canvas-pointer-active")).toBe("");
    controller.destroy();
  });
});
