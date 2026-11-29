// 悬浮胶囊图标环：弧线布局计算（自用改造）。
// 贴边时环自动退化为半圆扇形并 clamp 到屏幕内，避免图标甩出屏幕。

export type RingLayoutIcon = {
  key: string;
  label: string;
  /** 相对环心的偏移 */
  x: number;
  y: number;
};

export const RING_RADIUS = 90;
export const ICON_SIZE = 32;
export const ICON_HIT_RADIUS = 48; // 命中判定半径，比图标视觉尺寸大一圈

const SCREEN_MARGIN = 12;

export function getRingLayout(
  capsuleX: number,
  capsuleY: number,
  screenW: number,
  screenH: number,
  entries: ReadonlyArray<{ key: string; label: string }>,
): RingLayoutIcon[] {
  const nearRightEdge = capsuleX > screenW - RING_RADIUS - 40;
  const nearLeftEdge = capsuleX < RING_RADIUS + 40;

  // 贴边时环退化成半圆扇形，避免图标甩出屏幕外
  const arcSpan = nearRightEdge || nearLeftEdge ? 180 : 320;
  const startAngle = nearRightEdge ? 90 : nearLeftEdge ? -90 : -160;

  const count = entries.length;
  const step = count > 1 ? arcSpan / (count - 1) : 0;

  return entries.map((entry, i) => {
    const angleDeg = startAngle + step * i;
    const angleRad = (angleDeg * Math.PI) / 180;
    return {
      key: entry.key,
      label: entry.label,
      x: clampValue(
        Math.cos(angleRad) * RING_RADIUS,
        -(screenW - SCREEN_MARGIN * 2),
        screenW - SCREEN_MARGIN * 2,
      ),
      y: clampValue(
        Math.sin(angleRad) * RING_RADIUS,
        TOP_MARGIN - capsuleY,
        screenH - BOTTOM_MARGIN - capsuleY,
      ),
    };
  });
}

const TOP_MARGIN = 60;
const BOTTOM_MARGIN = 96;

function clampValue(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * 手指划入某图标判定半径内即视为选中（半径比视觉大一圈，
 * 参考 WeChat 语音「上滑取消」的识别体验）。
 */
export function findNearestIcon(
  fingerX: number,
  fingerY: number,
  icons: ReadonlyArray<RingLayoutIcon & { absX: number; absY: number }>,
): string | null {
  let nearest: string | null = null;
  let minDist = Infinity;
  for (const icon of icons) {
    const dist = Math.hypot(fingerX - icon.absX, fingerY - icon.absY);
    if (dist < ICON_HIT_RADIUS && dist < minDist) {
      minDist = dist;
      nearest = icon.key;
    }
  }
  return nearest;
}
