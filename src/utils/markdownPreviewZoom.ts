export const nextPreviewZoom = (current: number, wheelDelta: number) =>
  Math.min(4.0, Math.max(0.4, current * Math.exp(-wheelDelta * 0.002)));
