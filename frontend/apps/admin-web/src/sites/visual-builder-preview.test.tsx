import { render } from "@testing-library/react";
import { useLayoutEffect, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { usePreviewScale } from "./visual-builder-preview";

function ScaleProbe({ width, active }: { width: number; active: boolean }) {
  const { frameRef, scale } = usePreviewScale(width, active);
  const [reads, setReads] = useState(0);
  useLayoutEffect(() => {
    setReads((count) => count + 1);
  }, [scale]);
  return (
    <div ref={frameRef} data-testid="frame" style={{ width: 900 }}>
      <div data-testid="scale">{scale}</div>
      <div data-testid="reads">{reads}</div>
    </div>
  );
}

describe("usePreviewScale", () => {
  it("does not thrash setState when ResizeObserver fires repeatedly with a stable width", () => {
    const Original = globalThis.ResizeObserver;
    let cb: ResizeObserverCallback = () => {};
    globalThis.ResizeObserver = class {
      constructor(fn: ResizeObserverCallback) {
        cb = fn;
      }
      observe() {
        cb?.([] as unknown as ResizeObserverEntry[], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;

    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get() {
        return 900;
      },
    });

    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const view = render(<ScaleProbe width={1280} active />);
    expect(Number(view.getByTestId("scale").textContent)).toBeCloseTo(900 / 1280, 5);

    const before = Number(view.getByTestId("reads").textContent);
    for (let i = 0; i < 40; i++) {
      cb?.([] as unknown as ResizeObserverEntry[], {} as ResizeObserver);
    }
    const after = Number(view.getByTestId("reads").textContent);
    expect(after - before).toBeLessThan(3);
    expect(spy.mock.calls.some((call) => String(call[0]).includes("Maximum update depth"))).toBe(false);

    spy.mockRestore();
    if (descriptor) Object.defineProperty(HTMLElement.prototype, "clientWidth", descriptor);
    else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    globalThis.ResizeObserver = Original;
  });
});
