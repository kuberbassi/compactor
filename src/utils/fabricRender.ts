import { StaticCanvas } from 'fabric';

export interface FabricSerializedState {
  json: string;
  width: number;
  height: number;
}

export async function renderFabricStateToCanvas(
  state: FabricSerializedState,
  targetWidth: number,
  targetHeight: number,
): Promise<HTMLCanvasElement | null> {
  if (!state.json || state.width <= 0 || state.height <= 0 || targetWidth <= 0 || targetHeight <= 0) {
    return null;
  }
  const el = document.createElement('canvas');
  el.width = state.width;
  el.height = state.height;
  let staticCanvas: StaticCanvas | null = null;
  try {
    staticCanvas = new StaticCanvas(el, {
      width: state.width,
      height: state.height,
      enableRetinaScaling: false,
    });
    await staticCanvas.loadFromJSON(state.json);
    staticCanvas.requestRenderAll();
    const out = document.createElement('canvas');
    out.width = targetWidth;
    out.height = targetHeight;
    const ctx = out.getContext('2d');
    if (!ctx) return null;
    const multiplier = Math.max(targetWidth / state.width, targetHeight / state.height);
    const rendered = staticCanvas.toCanvasElement(multiplier);
    ctx.drawImage(rendered, 0, 0, targetWidth, targetHeight);
    rendered.width = 0;
    rendered.height = 0;
    return out;
  } catch {
    return null;
  } finally {
    void staticCanvas?.dispose();
    el.width = 0;
    el.height = 0;
  }
}
