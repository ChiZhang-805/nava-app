type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void | Promise<void>) => { finished: Promise<void> };
};

let transitionInFlight = false;

export function reducedMotionPreferred() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Progressive enhancement: WebKit without View Transitions still updates synchronously. */
export function runViewTransition(update: () => void, name?: string) {
  const documentWithTransitions = document as ViewTransitionDocument;
  if (reducedMotionPreferred() || !documentWithTransitions.startViewTransition || transitionInFlight) {
    update();
    return;
  }
  if (name) document.documentElement.dataset.viewTransition = name;
  transitionInFlight = true;
  const transition = documentWithTransitions.startViewTransition(update);
  void transition.finished.finally(() => {
    transitionInFlight = false;
    if (name && document.documentElement.dataset.viewTransition === name) delete document.documentElement.dataset.viewTransition;
  });
}

export function motionName(prefix: string, id: string) {
  return `${prefix}-${id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

/** Rubber-band upward movement and soften excessive downward sheet travel. */
export function resistedSheetOffset(rawDistance: number, viewportHeight: number) {
  if (rawDistance < 0) return -Math.min(28, Math.sqrt(Math.abs(rawDistance)) * 3.2);
  const softEdge = Math.max(180, viewportHeight * .62);
  if (rawDistance <= softEdge) return rawDistance;
  return softEdge + Math.sqrt(rawDistance - softEdge) * 5;
}

export function sheetDismissProgress(distance: number, viewportHeight: number) {
  return Math.max(0, Math.min(1, distance / Math.max(180, viewportHeight * .38)));
}

export function shouldDismissSheet(distance: number, velocityY: number, viewportHeight: number) {
  const distanceThreshold = Math.min(132, Math.max(72, viewportHeight * .14));
  return distance >= distanceThreshold || (distance >= 28 && velocityY >= .58);
}

export function pullVisualDistance(rawDistance: number) {
  if (rawDistance <= 0) return 0;
  return Math.min(104, rawDistance * .54 + Math.sqrt(rawDistance) * 2.1);
}

export const HOME_PULL_THRESHOLD = 82;

export function selectionHaptic(strength: "light" | "medium" = "light") {
  navigator.vibrate?.(strength === "medium" ? 12 : 7);
}
