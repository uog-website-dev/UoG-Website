// A single observer handles late-mounted cards and gallery images, including filter changes.
let observer: IntersectionObserver | undefined;

export function revealOnScroll(node: HTMLElement | null) {
  if (!node || typeof IntersectionObserver === "undefined" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

  observer ??= new IntersectionObserver(entries => {
    let order = 0;
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const element = entry.target as HTMLElement;
      observer?.unobserve(element);
      element.style.setProperty("--event-delay", Math.min(order++, 3) * 65 + "ms");
      element.dataset.eventEntered = "true";
    }
  });
  observer.observe(node);
  return () => observer?.unobserve(node);
}
