export const navScrubActivationDistance = 8;
export const edgeBackActivationDistance = 10;

export type GestureIntent = "pending" | "horizontal" | "vertical";

export function resolveGestureIntent(
  deltaX: number,
  deltaY: number,
  activationDistance = navScrubActivationDistance,
): GestureIntent {
  const horizontalDistance = Math.abs(deltaX);
  const verticalDistance = Math.abs(deltaY);
  if (Math.max(horizontalDistance, verticalDistance) < activationDistance) return "pending";
  return horizontalDistance > verticalDistance * 1.15 ? "horizontal" : "vertical";
}

export function edgeBackProgress(deltaX: number, viewportWidth: number) {
  const travel = Math.min(Math.max(viewportWidth * 0.52, 180), 280);
  return Math.min(Math.max(deltaX / travel, 0), 1);
}

export function shouldCompleteEdgeBack(
  deltaX: number,
  deltaY: number,
  elapsedMs: number,
  viewportWidth: number,
) {
  if (deltaX <= 0 || Math.abs(deltaY) > deltaX * 0.72) return false;
  const distanceThreshold = Math.min(104, Math.max(72, viewportWidth * 0.22));
  const velocity = deltaX / Math.max(elapsedMs, 1);
  return deltaX >= distanceThreshold || (deltaX >= 46 && velocity >= 0.48);
}

