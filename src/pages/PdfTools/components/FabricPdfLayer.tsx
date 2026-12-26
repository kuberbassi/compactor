import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import {
  ActiveSelection,
  Canvas as FabricCanvas,
  Ellipse,
  FabricImage,
  FabricObject,
  Group,
  InteractiveFabricObject,
  Line,
  Path,
  Rect,
  Textbox,
  Triangle,
} from 'fabric';
import { getAutoSignatureFontSize, getAutoStampFontSize } from '../../../utils/pdfEditor';
import type { FabricSerializedState } from '../../../utils/fabricRender';

export type PdfCanvasTool =
  | 'copy-text'
  | 'select'
  | 'text'
  | 'highlight'
  | 'rectangle'
  | 'circle'
  | 'line'
  | 'arrow'
  | 'redact';

export type PdfObjectType =
  | 'text'
  | 'image'
  | 'rectangle'
  | 'circle'
  | 'line'
  | 'arrow'
  | 'highlight'
  | 'redact'
  | 'stamp'
  | 'signature'
  | 'group';

export interface PdfCanvasObjectSummary {
  id: string;
  pageIndex: number;
  type: PdfObjectType;
  name: string;
  isVisible: boolean;
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
  borderRadius: number;
  opacity: number;
  rotation: number;
  text?: string;
  fontSize?: number;
  textAlign?: 'left' | 'center' | 'right' | 'justify';
  lineHeight?: number;
  letterSpacing?: number;
  isBold?: boolean;
  isItalic?: boolean;
  isUnderline?: boolean;
  isStrikethrough?: boolean;
  textColor?: string;
  fontFamily?: string;
  redactStyle?: 'blackout' | 'whiteout' | 'custom-text';
}

export interface PdfStyleDefaults {
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
  opacity: number;
  fontSize: number;
  textColor: string;
  fontFamily: string;
  textAlign: 'left' | 'center' | 'right' | 'justify';
  lineHeight?: number;
  letterSpacing?: number;
  isBold: boolean;
  isItalic: boolean;
  isUnderline?: boolean;
  isStrikethrough?: boolean;
  redactStyle: 'blackout' | 'whiteout' | 'custom-text';
  redactText: string;
  redactColor?: string;
  signatureStyle?: 'executive' | 'minimal' | 'seal';
  signatureName?: string;
  signatureColor?: string;
}

export interface VectorTextExportSpec {
  text: string;
  left: number;
  top: number;
  width: number;
  fontSize: number;
  fontFamily: string;
  isBold: boolean;
  isItalic: boolean;
  textColor: string;
  backgroundColor: string;
  opacity: number;
  lineHeight: number;
  angle: number;
}

export interface FabricPdfLayerHandle {
  hasObjects: () => boolean;
  getObjectCount: () => number;
  addTextbox: (defaults: PdfStyleDefaults) => void;
  addImageFile: (file: File) => Promise<void>;
  addStamp: (preset: { label: string; color: string; bg: string }) => void;
  addSignature: (
    signerName: string,
    dateStr: string,
    options?: { style?: 'executive' | 'minimal' | 'seal'; inkColor?: string },
  ) => void;
  selectById: (id: string) => void;
  updateById: (id: string, updates: Partial<PdfCanvasObjectSummary>) => void;
  toggleListFormat: (id: string | undefined, listStyle: 'bullet' | 'number') => void;
  toggleVisibility: (id: string) => void;
  moveLayer: (id: string, direction: 'up' | 'down') => void;
  deleteById: (id?: string) => void;
  groupSelected: () => boolean;
  ungroupSelected: () => boolean;
  selectAll: () => void;
  deselectAll: () => boolean;
  duplicateSelected: () => Promise<void>;
  copySelected: () => Promise<boolean>;
  pasteCopied: () => Promise<boolean>;
  nudgeSelected: (dx: number, dy: number) => void;
  clearAll: () => void;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  canUndo: () => boolean;
  canRedo: () => boolean;
  getVectorTextObjects: () => VectorTextExportSpec[];
  exportToCanvas: (multiplier: number, excludeText?: boolean) => HTMLCanvasElement | null;
  exportState: () => FabricSerializedState | null;
  loadState: (state: FabricSerializedState | null) => Promise<void>;
}

interface FabricPdfLayerProps {
  pageIndex: number;
  width: number;
  height: number;
  zoomScale?: number;
  activeTool: PdfCanvasTool;
  defaults: PdfStyleDefaults;
  initialState?: FabricSerializedState | null;
  onToolComplete: () => void;
  onPageActivated: (pageIndex: number) => void;
  onObjectsChanged: (pageIndex: number, items: PdfCanvasObjectSummary[]) => void;
  onSelectionChanged: (pageIndex: number, selectedId: string | null) => void;
  onHistoryChanged: () => void;
}

type TaggedFabricObject = FabricObject & {
  compactorId?: string;
  compactorType?: PdfObjectType;
  compactorName?: string;
  compactorRedactStyle?: 'blackout' | 'whiteout' | 'custom-text';
};

const CUSTOM_SERIALIZED_PROPS = [
  'compactorId',
  'compactorType',
  'compactorName',
  'compactorRedactStyle',
];

let copiedObjectsClipboard: FabricObject[] = [];

const HANDLE_DEFAULTS = {
  cornerColor: '#ffffff',
  cornerStrokeColor: '#151615',
  borderColor: '#2ce583',
  borderScaleFactor: 1.5,
  cornerSize: 9,
  cornerStyle: 'rect' as const,
  transparentCorners: false,
  padding: 4,
};

function isLightHexColor(hex: string): boolean {
  const clean = hex.trim().replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return false;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;
}

let defaultsConfigured = false;
function configureFabricHandleDefaults() {
  if (defaultsConfigured) return;
  defaultsConfigured = true;
  Object.assign(InteractiveFabricObject.ownDefaults, HANDLE_DEFAULTS);
}

function nextObjectId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function summarizeFabricObject(obj: FabricObject, pageIndex: number): PdfCanvasObjectSummary | null {
  const tagged = obj as TaggedFabricObject;
  const id = tagged.compactorId || nextObjectId('obj');
  tagged.compactorId = id;
  const type = tagged.compactorType || (obj instanceof Textbox ? 'text' : obj instanceof FabricImage ? 'image' : 'rectangle');

  const base: PdfCanvasObjectSummary = {
    id,
    pageIndex,
    type,
    name: tagged.compactorName || (type.charAt(0).toUpperCase() + type.slice(1)),
    isVisible: obj.visible !== false,
    strokeColor: typeof obj.stroke === 'string' && obj.stroke ? obj.stroke : 'transparent',
    fillColor: typeof obj.fill === 'string' && obj.fill ? obj.fill : 'transparent',
    strokeWidth: typeof obj.strokeWidth === 'number' ? obj.strokeWidth : 0,
    borderRadius: obj instanceof Rect ? Math.round(obj.rx || 0) : 0,
    opacity: typeof obj.opacity === 'number' ? obj.opacity : 1,
    rotation: Math.round(((obj.angle || 0) % 360 + 360) % 360),
    redactStyle: tagged.compactorRedactStyle,
  };

  if (obj instanceof Textbox) {
    base.text = obj.text || '';
    base.fontSize = Math.round(obj.fontSize || 18);
    base.textAlign = (obj.textAlign as 'left' | 'center' | 'right' | 'justify') || 'left';
    base.lineHeight = typeof obj.lineHeight === 'number' ? Number(obj.lineHeight.toFixed(2)) : 1.16;
    base.letterSpacing = typeof obj.charSpacing === 'number' ? Number((obj.charSpacing / 1000).toFixed(2)) : 0;
    base.isBold = obj.fontWeight === 'bold' || obj.fontWeight === 700;
    base.isItalic = obj.fontStyle === 'italic';
    base.isUnderline = Boolean(obj.underline);
    base.isStrikethrough = Boolean(obj.linethrough);
    base.textColor = typeof obj.fill === 'string' ? obj.fill : '#111827';
    base.fillColor = typeof obj.backgroundColor === 'string' && obj.backgroundColor ? obj.backgroundColor : 'transparent';
    base.fontFamily = obj.fontFamily || 'sans-serif';
  } else if (obj instanceof Group && type === 'redact') {
    const bg = obj.getObjects().find(child => child instanceof Rect) as Rect | undefined;
    const label = obj.getObjects().find(child => child instanceof Textbox) as Textbox | undefined;
    if (bg) {
      base.fillColor = typeof bg.fill === 'string' ? bg.fill : '#000000';
      base.strokeColor = typeof bg.stroke === 'string' ? bg.stroke : 'transparent';
      base.strokeWidth = bg.strokeWidth || 0;
    }
    if (label) {
      base.text = label.text || '';
      base.fontSize = Math.round(label.fontSize || 14);
    }
  } else if (obj instanceof Group) {
    const rectChild = obj.getObjects().find(child => child instanceof Rect) as Rect | undefined;
    if (rectChild) {
      base.strokeColor = typeof rectChild.stroke === 'string' ? rectChild.stroke : 'transparent';
      base.fillColor = typeof rectChild.fill === 'string' ? rectChild.fill : 'transparent';
      base.strokeWidth = rectChild.strokeWidth || 0;
    }
  }

  return base;
}

export const FabricPdfLayer = forwardRef<FabricPdfLayerHandle, FabricPdfLayerProps>(
  (
    {
      pageIndex,
      width,
      height,
      zoomScale = 1,
      activeTool,
      defaults,
      initialState,
      onToolComplete,
      onPageActivated,
      onObjectsChanged,
      onSelectionChanged,
      onHistoryChanged,
    },
    ref,
  ) => {
    const canvasElRef = useRef<HTMLCanvasElement>(null);
    const fabricRef = useRef<FabricCanvas | null>(null);
    const fallbackItemsRef = useRef<PdfCanvasObjectSummary[]>([]);
    const historyRef = useRef<string[]>([]);
    const historyIdxRef = useRef<number>(-1);
    const isRestoringRef = useRef(false);

    const activeToolRef = useRef(activeTool);
    activeToolRef.current = activeTool;
    const zoomScaleRef = useRef(zoomScale);
    zoomScaleRef.current = zoomScale;
    const defaultsRef = useRef(defaults);
    defaultsRef.current = defaults;
    const callbacksRef = useRef({
      onToolComplete,
      onPageActivated,
      onObjectsChanged,
      onSelectionChanged,
      onHistoryChanged,
    });
    callbacksRef.current = {
      onToolComplete,
      onPageActivated,
      onObjectsChanged,
      onSelectionChanged,
      onHistoryChanged,
    };

    const emitObjects = () => {
      const canvas = fabricRef.current;
      const list: PdfCanvasObjectSummary[] = [];
      if (canvas) {
        for (const obj of canvas.getObjects()) {
          const summary = summarizeFabricObject(obj, pageIndex);
          if (summary) list.push(summary);
        }
      }
      if (fallbackItemsRef.current.length > 0) {
        list.push(...fallbackItemsRef.current);
      }
      callbacksRef.current.onObjectsChanged(pageIndex, list);
    };

    const pushHistorySnapshot = () => {
      const canvas = fabricRef.current;
      if (!canvas || isRestoringRef.current) return;
      const json = JSON.stringify((canvas as unknown as { toObject: (props: string[]) => unknown }).toObject(CUSTOM_SERIALIZED_PROPS));
      const next = historyRef.current.slice(0, historyIdxRef.current + 1);
      if (next[next.length - 1] === json) return;
      next.push(json);
      if (next.length > 40) next.shift();
      historyRef.current = next;
      historyIdxRef.current = next.length - 1;
      callbacksRef.current.onHistoryChanged();
    };

    const tagObject = (obj: FabricObject, type: PdfObjectType, name: string, id = nextObjectId(type)) => {
      const tagged = obj as TaggedFabricObject;
      tagged.compactorId = id;
      tagged.compactorType = type;
      tagged.compactorName = name;
      Object.assign(obj, HANDLE_DEFAULTS);
      return id;
    };

    useEffect(() => {
      const el = canvasElRef.current;
      if (!el || width <= 0 || height <= 0) return undefined;

      configureFabricHandleDefaults();
      let canvas: FabricCanvas | null = null;
      try {
        const initialZoom = Math.max(0.1, zoomScaleRef.current);
        canvas = new FabricCanvas(el, {
          width: Math.max(1, Math.round(width * initialZoom)),
          height: Math.max(1, Math.round(height * initialZoom)),
          preserveObjectStacking: true,
          selection: true,
          stopContextMenu: true,
          enableRetinaScaling: true,
        });
        if (initialZoom !== 1) {
          canvas.setZoom(initialZoom);
        }
        fabricRef.current = canvas;
        if (initialState?.json) {
          isRestoringRef.current = true;
          void canvas.loadFromJSON(initialState.json).then(() => {
            const z = Math.max(0.1, zoomScaleRef.current);
            if (canvas && canvas.getZoom() !== z) canvas.setZoom(z);
            canvas?.requestRenderAll();
            isRestoringRef.current = false;
            emitObjects();
            pushHistorySnapshot();
          }).catch(() => {
            isRestoringRef.current = false;
            pushHistorySnapshot();
          });
        } else {
          pushHistorySnapshot();
        }
      } catch {
        fabricRef.current = null;
        return undefined;
      }

      let isDrawing = false;
      let origin = { x: 0, y: 0 };
      let draftObj: FabricObject | null = null;

      const syncSelection = () => {
        const active = canvas?.getActiveObject() as TaggedFabricObject | undefined;
        if (active instanceof ActiveSelection) {
          callbacksRef.current.onSelectionChanged(pageIndex, '__multi__');
          return;
        }
        callbacksRef.current.onSelectionChanged(pageIndex, active?.compactorId ?? null);
      };

      canvas.on('selection:created', () => {
        callbacksRef.current.onPageActivated(pageIndex);
        syncSelection();
      });
      canvas.on('selection:updated', syncSelection);
      canvas.on('selection:cleared', () => {
        callbacksRef.current.onSelectionChanged(pageIndex, null);
      });
      canvas.on('object:modified', () => {
        emitObjects();
        pushHistorySnapshot();
      });
      canvas.on('text:changed', () => {
        emitObjects();
      });

      canvas.on('mouse:down', (opt) => {
        callbacksRef.current.onPageActivated(pageIndex);
        const tool = activeToolRef.current;
        if (tool === 'select' || tool === 'copy-text' || !canvas) return;
        const e = opt.e as MouseEvent;
        if (e.altKey || e.button === 1) return;

        // If user clicks or drags on an existing object or while actively typing inside a textbox,
        // edit/move that element cleanly instead of spawning duplicate elements on top.
        const currentActive = canvas.getActiveObject() as (FabricObject & { isEditing?: boolean }) | undefined;
        if (opt.target || currentActive?.isEditing) {
          if (opt.target && !e.shiftKey && !(currentActive instanceof ActiveSelection)) {
            canvas.setActiveObject(opt.target);
            canvas.requestRenderAll();
          }
          return;
        }

        const ptr = canvas.getScenePoint(opt.e);
        origin = { x: ptr.x, y: ptr.y };
        isDrawing = true;
        const d = defaultsRef.current;

        if (tool === 'text') {
          draftObj = new Rect({
            left: ptr.x,
            top: ptr.y,
            originX: 'left',
            originY: 'top',
            width: 1,
            height: 1,
            fill: 'rgba(59, 130, 246, 0.06)',
            stroke: '#3b82f6',
            strokeWidth: 1,
            strokeDashArray: [4, 3],
            selectable: false,
            evented: false,
          });
        } else if (tool === 'highlight') {
          draftObj = new Rect({
            left: ptr.x,
            top: ptr.y,
            originX: 'left',
            originY: 'top',
            width: 1,
            height: 1,
            fill: '#facc15',
            stroke: 'transparent',
            strokeWidth: 0,
            opacity: 0.42,
            rx: 2,
            ry: 2,
          });
          tagObject(draftObj, 'highlight', 'Highlight');
        } else if (tool === 'redact') {
          const redactFill = d.redactStyle === 'whiteout' ? '#ffffff' : (d.redactColor || '#000000');
          draftObj = new Rect({
            left: ptr.x,
            top: ptr.y,
            originX: 'left',
            originY: 'top',
            width: 1,
            height: 1,
            fill: redactFill,
            stroke: d.strokeColor !== 'transparent' ? d.strokeColor : 'transparent',
            strokeWidth: d.strokeWidth || 0,
            opacity: 1,
          });
          const id = tagObject(draftObj, 'redact', 'Redaction Area');
          (draftObj as TaggedFabricObject).compactorId = id;
          (draftObj as TaggedFabricObject).compactorRedactStyle = d.redactStyle;
        } else if (tool === 'rectangle') {
          draftObj = new Rect({
            left: ptr.x,
            top: ptr.y,
            originX: 'left',
            originY: 'top',
            width: 1,
            height: 1,
            fill: d.fillColor === 'transparent' ? 'rgba(0,0,0,0)' : d.fillColor,
            stroke: d.strokeColor === 'transparent' ? '#ef4444' : d.strokeColor,
            strokeWidth: Math.max(1, d.strokeWidth || 2),
            opacity: d.opacity ?? 1,
          });
          tagObject(draftObj, 'rectangle', 'Rectangle');
        } else if (tool === 'circle') {
          draftObj = new Ellipse({
            left: ptr.x,
            top: ptr.y,
            originX: 'left',
            originY: 'top',
            rx: 1,
            ry: 1,
            fill: d.fillColor === 'transparent' ? 'rgba(0,0,0,0)' : d.fillColor,
            stroke: d.strokeColor === 'transparent' ? '#ef4444' : d.strokeColor,
            strokeWidth: Math.max(1, d.strokeWidth || 2),
            opacity: d.opacity ?? 1,
          });
          tagObject(draftObj, 'circle', 'Circle');
        } else if (tool === 'line' || tool === 'arrow') {
          draftObj = new Line([ptr.x, ptr.y, ptr.x, ptr.y], {
            stroke: d.strokeColor === 'transparent' ? '#ef4444' : d.strokeColor,
            strokeWidth: Math.max(2, d.strokeWidth || 2.5),
            opacity: d.opacity ?? 1,
          });
          tagObject(draftObj, tool, tool === 'arrow' ? 'Arrow' : 'Line');
        }

        if (draftObj) {
          canvas.selection = false;
          canvas.add(draftObj);
        }
      });

      canvas.on('mouse:move', (opt) => {
        if (!isDrawing || !draftObj || !canvas) return;
        const ptr = canvas.getScenePoint(opt.e);
        const ev = opt.e as MouseEvent;
        const tool = activeToolRef.current;

        let targetX = ptr.x;
        let targetY = ptr.y;

        if (ev.shiftKey) {
          const dx = ptr.x - origin.x;
          const dy = ptr.y - origin.y;
          if (tool === 'line' || tool === 'arrow') {
            const angle = Math.atan2(dy, dx);
            const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
            const dist = Math.hypot(dx, dy);
            targetX = origin.x + Math.cos(snapped) * dist;
            targetY = origin.y + Math.sin(snapped) * dist;
          } else {
            const side = Math.max(Math.abs(dx), Math.abs(dy));
            targetX = origin.x + (dx >= 0 ? side : -side);
            targetY = origin.y + (dy >= 0 ? side : -side);
          }
        }

        if (tool === 'circle' && draftObj instanceof Ellipse) {
          const w = Math.max(2, Math.abs(targetX - origin.x));
          const h = Math.max(2, Math.abs(targetY - origin.y));
          draftObj.set({
            originX: 'left',
            originY: 'top',
            left: Math.min(origin.x, targetX),
            top: Math.min(origin.y, targetY),
            rx: w / 2,
            ry: h / 2,
          });
        } else if ((tool === 'line' || tool === 'arrow') && draftObj instanceof Line) {
          draftObj.set({ x2: targetX, y2: targetY });
        } else {
          draftObj.set({
            originX: 'left',
            originY: 'top',
            left: Math.min(origin.x, targetX),
            top: Math.min(origin.y, targetY),
            width: Math.max(2, Math.abs(targetX - origin.x)),
            height: Math.max(2, Math.abs(targetY - origin.y)),
          });
        }
        draftObj.setCoords();
        canvas.requestRenderAll();
      });

      canvas.on('mouse:up', (opt) => {
        if (!isDrawing || !draftObj || !canvas) return;
        isDrawing = false;
        canvas.selection = activeToolRef.current === 'select';
        const ptr = canvas.getScenePoint(opt.e);
        const tool = activeToolRef.current;
        const dx = Math.abs(ptr.x - origin.x);
        const dy = Math.abs(ptr.y - origin.y);
        const wasTinyClick = dx < 6 && dy < 6;

        let finalObj: FabricObject = draftObj;
        const d = defaultsRef.current;

        if (tool === 'text') {
          const boxLeft = wasTinyClick ? origin.x : Math.min(origin.x, ptr.x);
          const boxTop = wasTinyClick ? origin.y : Math.min(origin.y, ptr.y);
          const boxWidth = wasTinyClick
            ? Math.max(180, Math.min(260, width - origin.x - 16))
            : Math.max(90, dx);
          canvas.remove(draftObj);
          draftObj = null;

          const id = nextObjectId('text');
          const tb = new Textbox('Type here...', {
            left: boxLeft,
            top: boxTop,
            originX: 'left',
            originY: 'top',
            width: boxWidth,
            fontSize: d.fontSize || 18,
            fontFamily: d.fontFamily || 'sans-serif',
            fill: d.textColor || '#111827',
            backgroundColor: d.fillColor === 'transparent' ? '' : d.fillColor,
            fontWeight: d.isBold ? 'bold' : 'normal',
            fontStyle: d.isItalic ? 'italic' : 'normal',
            underline: Boolean(d.isUnderline),
            linethrough: Boolean(d.isStrikethrough),
            textAlign: d.textAlign || 'left',
            lineHeight: d.lineHeight ?? 1.2,
            charSpacing: Math.round((d.letterSpacing ?? 0) * 1000),
            opacity: d.opacity ?? 1,
            splitByGrapheme: false,
            editable: true,
          });
          tagObject(tb, 'text', 'Text Box', id);
          canvas.add(tb);
          canvas.setActiveObject(tb);
          tb.enterEditing?.();
          tb.selectAll?.();
          canvas.requestRenderAll();
          emitObjects();
          pushHistorySnapshot();
          callbacksRef.current.onSelectionChanged(pageIndex, id);
          callbacksRef.current.onToolComplete();
          return;
        }

        if (wasTinyClick) {
          if (tool === 'redact') {
            canvas.remove(draftObj);
            draftObj = null;
            canvas.requestRenderAll();
            return;
          }
          if (draftObj instanceof Ellipse) {
            draftObj.set({ originX: 'left', originY: 'top', rx: 48, ry: 32, left: origin.x, top: origin.y });
          } else if (draftObj instanceof Line) {
            draftObj.set({ x1: origin.x, y1: origin.y, x2: origin.x + 120, y2: origin.y });
          } else {
            draftObj.set({
              originX: 'left',
              originY: 'top',
              left: origin.x,
              top: origin.y,
              width: tool === 'highlight' ? 160 : 120,
              height: tool === 'highlight' ? 22 : 64,
            });
          }
        }

        // Convert dragged line into an arrow group when activeTool === 'arrow'
        if (tool === 'arrow' && draftObj instanceof Line) {
          const x1 = draftObj.x1 ?? origin.x;
          const y1 = draftObj.y1 ?? origin.y;
          const x2 = draftObj.x2 ?? (origin.x + 120);
          const y2 = draftObj.y2 ?? origin.y;
          const angleDeg = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
          const stroke = typeof draftObj.stroke === 'string' ? draftObj.stroke : '#ef4444';
          const sw = draftObj.strokeWidth || 2.5;
          const head = new Triangle({
            left: x2,
            top: y2,
            originX: 'center',
            originY: 'center',
            angle: angleDeg + 90,
            width: Math.max(10, sw * 4),
            height: Math.max(12, sw * 4.5),
            fill: stroke,
          });
          canvas.remove(draftObj);
          const group = new Group([draftObj, head], { opacity: d.opacity ?? 1 });
          tagObject(group, 'arrow', 'Arrow');
          canvas.add(group);
          finalObj = group;
        }

        // Custom text label overlay on redaction box
        if (tool === 'redact' && d.redactStyle === 'custom-text' && finalObj instanceof Rect) {
          const rx = finalObj.left || origin.x;
          const ry = finalObj.top || origin.y;
          const rw = finalObj.width || 120;
          const rh = finalObj.height || 40;
          const bgFill = typeof finalObj.fill === 'string' ? finalObj.fill : '#000000';
          const label = new Textbox(d.redactText || 'REDACTED', {
            left: rx + 6,
            top: ry + Math.max(4, rh / 2 - 9),
            originX: 'left',
            originY: 'top',
            width: Math.max(24, rw - 12),
            fontSize: Math.min(18, Math.max(10, Math.round(rh * 0.42))),
            fontFamily: 'monospace',
            fontWeight: 'bold',
            fill: isLightHexColor(bgFill) ? '#111827' : '#ffffff',
            textAlign: 'center',
            editable: false,
          });
          canvas.remove(finalObj);
          const grp = new Group([finalObj, label], { opacity: 1 });
          const gid = tagObject(grp, 'redact', 'Redaction Area');
          (grp as TaggedFabricObject).compactorRedactStyle = d.redactStyle;
          (grp as TaggedFabricObject).compactorId = gid;
          canvas.add(grp);
          finalObj = grp;
        }

        finalObj.setCoords();
        canvas.setActiveObject(finalObj);
        canvas.requestRenderAll();
        draftObj = null;
        emitObjects();
        pushHistorySnapshot();
        callbacksRef.current.onSelectionChanged(pageIndex, (finalObj as TaggedFabricObject).compactorId ?? null);
        callbacksRef.current.onToolComplete();
      });

      return () => {
        try {
          canvas?.dispose();
        } catch {
          // Ignore teardown errors
        }
        fabricRef.current = null;
      };
      // Re-create canvas only when underlying PDF dimensions change
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pageIndex, width, height]);

    // Synchronize Fabric native viewport zoom & hit-testing dimensions without CSS transform drift
    useEffect(() => {
      const canvas = fabricRef.current;
      if (!canvas || width <= 0 || height <= 0) return;
      const safeZoom = Math.max(0.1, zoomScale);
      const targetW = Math.max(1, Math.round(width * safeZoom));
      const targetH = Math.max(1, Math.round(height * safeZoom));
      canvas.setDimensions({ width: targetW, height: targetH });
      canvas.setZoom(safeZoom);
      canvas.calcOffset();
      canvas.forEachObject(obj => obj.setCoords());
      canvas.getActiveObject()?.setCoords();
      canvas.requestRenderAll();
    }, [zoomScale, width, height]);

    // Toggle Fabric canvas selection interaction based on current tool mode
    useEffect(() => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const isSelect = activeTool === 'select';
      canvas.selection = isSelect;
      canvas.defaultCursor = activeTool === 'copy-text' ? 'text' : isSelect ? 'default' : 'crosshair';
      canvas.forEachObject(obj => {
        obj.selectable = activeTool !== 'copy-text';
        obj.evented = activeTool !== 'copy-text';
      });
      if (activeTool === 'copy-text') {
        canvas.discardActiveObject();
      }
      canvas.requestRenderAll();
    }, [activeTool]);

    const findObjById = (id?: string): TaggedFabricObject | undefined => {
      const canvas = fabricRef.current;
      if (!canvas) return undefined;
      if (!id) return (canvas.getActiveObject() as TaggedFabricObject | undefined) ?? undefined;
      return canvas.getObjects().find(o => (o as TaggedFabricObject).compactorId === id) as TaggedFabricObject | undefined;
    };

    useImperativeHandle(ref, () => ({
      hasObjects: () => (fabricRef.current?.getObjects().length ?? 0) + fallbackItemsRef.current.length > 0,
      getObjectCount: () => (fabricRef.current?.getObjects().length ?? 0) + fallbackItemsRef.current.length,

      addTextbox: (d) => {
        const canvas = fabricRef.current;
        const id = nextObjectId('text');
        const pushTextFallback = () => {
          fallbackItemsRef.current.push({
            id,
            pageIndex,
            type: 'text',
            name: 'Text Box',
            isVisible: true,
            strokeColor: 'transparent',
            fillColor: d.fillColor,
            strokeWidth: 0,
            borderRadius: 0,
            opacity: d.opacity,
            rotation: 0,
            text: 'Text Box',
            fontSize: d.fontSize,
            fontFamily: d.fontFamily,
            textAlign: d.textAlign,
            isBold: d.isBold,
            isItalic: d.isItalic,
            isUnderline: Boolean(d.isUnderline),
            isStrikethrough: Boolean(d.isStrikethrough),
            textColor: d.textColor,
          });
          emitObjects();
          callbacksRef.current.onSelectionChanged(pageIndex, id);
        };
        if (!canvas) {
          pushTextFallback();
          return;
        }
        try {
          const tb = new Textbox('Double-click to edit text', {
            left: Math.round(width * 0.14),
            top: Math.round(height * 0.16),
            width: Math.min(280, Math.round(width * 0.65)),
            fontSize: d.fontSize || 18,
            fontFamily: d.fontFamily || 'sans-serif',
            fill: d.textColor || '#111827',
            backgroundColor: d.fillColor === 'transparent' ? '' : d.fillColor,
            fontWeight: d.isBold ? 'bold' : 'normal',
            fontStyle: d.isItalic ? 'italic' : 'normal',
            underline: Boolean(d.isUnderline),
            linethrough: Boolean(d.isStrikethrough),
            textAlign: d.textAlign || 'left',
            lineHeight: d.lineHeight ?? 1.2,
            charSpacing: Math.round((d.letterSpacing ?? 0) * 1000),
            opacity: d.opacity ?? 1,
            splitByGrapheme: false,
            editable: true,
          });
          tagObject(tb, 'text', 'Text Box', id);
          canvas.add(tb);
          canvas.setActiveObject(tb);
          tb.enterEditing?.();
          tb.selectAll?.();
          canvas.requestRenderAll();
          emitObjects();
          pushHistorySnapshot();
          callbacksRef.current.onSelectionChanged(pageIndex, id);
        } catch {
          pushTextFallback();
        }
      },

      addImageFile: async (imageFile: File) => {
        const canvas = fabricRef.current;
        const url = URL.createObjectURL(imageFile);
        try {
          if (!canvas) {
            const id = nextObjectId('image');
            fallbackItemsRef.current.push({
              id,
              pageIndex,
              type: 'image',
              name: imageFile.name,
              isVisible: true,
              strokeColor: 'transparent',
              fillColor: 'transparent',
              strokeWidth: 0,
              borderRadius: 0,
              opacity: 1,
              rotation: 0,
            });
            emitObjects();
            return;
          }
          const img = await FabricImage.fromURL(url, { crossOrigin: 'anonymous' });
          const maxW = width * 0.55;
          if ((img.width || 1) > maxW) {
            img.scaleToWidth(maxW);
          }
          img.set({
            left: Math.round(width * 0.2),
            top: Math.round(height * 0.2),
          });
          const id = tagObject(img, 'image', imageFile.name);
          canvas.add(img);
          canvas.setActiveObject(img);
          canvas.requestRenderAll();
          emitObjects();
          pushHistorySnapshot();
          callbacksRef.current.onSelectionChanged(pageIndex, id);
        } finally {
          URL.revokeObjectURL(url);
        }
      },

      addStamp: (preset) => {
        const w = Math.round(width * 0.3);
        const h = Math.round(height * 0.1);
        const id = nextObjectId('stamp');
        const canvas = fabricRef.current;
        const pushStampFallback = () => {
          fallbackItemsRef.current.push({
            id,
            pageIndex,
            type: 'stamp',
            name: `Stamp (${preset.label})`,
            isVisible: true,
            strokeColor: preset.color,
            fillColor: preset.bg,
            strokeWidth: 3,
            borderRadius: 6,
            opacity: 0.95,
            rotation: -12,
            text: preset.label,
          });
          emitObjects();
          callbacksRef.current.onSelectionChanged(pageIndex, id);
        };
        if (!canvas) {
          pushStampFallback();
          return;
        }
        try {
          const box = new Rect({
            width: w,
            height: h,
            fill: preset.bg,
            stroke: preset.color,
            strokeWidth: 3,
            rx: 6,
            ry: 6,
            originX: 'center',
            originY: 'center',
          });
          const labelSize = getAutoStampFontSize(preset.label, w, h);
          const label = new Textbox(preset.label, {
            width: Math.max(40, w - 16),
            fontSize: labelSize,
            fontFamily: 'sans-serif',
            fontWeight: 'bold',
            fill: preset.color,
            textAlign: 'center',
            originX: 'center',
            originY: 'center',
          });
          const group = new Group([box, label], {
            left: Math.round(width * 0.35),
            top: Math.round(height * 0.4),
            angle: -12,
            opacity: 0.95,
          });
          tagObject(group, 'stamp', `Stamp (${preset.label})`, id);
          canvas.add(group);
          canvas.setActiveObject(group);
          canvas.requestRenderAll();
          emitObjects();
          pushHistorySnapshot();
          callbacksRef.current.onSelectionChanged(pageIndex, id);
        } catch {
          pushStampFallback();
        }
      },

      addSignature: (signerName, dateStr, options) => {
        const w = Math.round(width * 0.36);
        const h = Math.round(height * 0.13);
        const sigStyle = options?.style || defaultsRef.current.signatureStyle || 'executive';
        const inkColor = options?.inkColor || defaultsRef.current.signatureColor || '#0f172a';
        const id = nextObjectId('signature');
        const canvas = fabricRef.current;
        const pushSigFallback = () => {
          fallbackItemsRef.current.push({
            id,
            pageIndex,
            type: 'signature',
            name: `Signature (${signerName})`,
            isVisible: true,
            strokeColor: inkColor,
            fillColor: sigStyle === 'seal' ? 'rgba(15, 23, 42, 0.04)' : 'transparent',
            strokeWidth: sigStyle === 'seal' ? 1 : 0,
            borderRadius: 2,
            opacity: 1,
            rotation: 0,
            text: signerName,
          });
          emitObjects();
          callbacksRef.current.onSelectionChanged(pageIndex, id);
        };
        if (!canvas) {
          pushSigFallback();
          return;
        }
        try {
          const sigSize = getAutoSignatureFontSize(signerName, w, h);
          const halfW = Math.round(w / 2);
          const halfH = Math.round(h / 2);
          const parts: FabricObject[] = [];

          if (sigStyle === 'seal') {
            parts.push(
              new Rect({
                width: w,
                height: h,
                fill: 'rgba(15, 23, 42, 0.03)',
                stroke: inkColor,
                strokeWidth: 1.25,
                rx: 2,
                ry: 2,
                originX: 'center',
                originY: 'center',
              }),
              new Rect({
                left: -halfW + 3,
                top: 0,
                width: 4,
                height: h - 6,
                fill: inkColor,
                opacity: 0.85,
                originX: 'center',
                originY: 'center',
              }),
            );
          }

          parts.push(
            new Textbox(signerName, {
              width: Math.max(70, w - 22),
              top: sigStyle === 'minimal' ? -Math.round(h * 0.12) : -Math.round(h * 0.16),
              fontSize: Math.round(sigSize * 1.15),
              fontFamily: '"Brush Script MT", "Segoe Script", Georgia, serif',
              fontStyle: 'italic',
              fontWeight: 'bold',
              fill: inkColor,
              textAlign: 'center',
              originX: 'center',
              originY: 'center',
            }),
          );

          if (sigStyle === 'executive') {
            const flourishWidth = Math.max(80, Math.round(w * 0.72));
            const flourishPath = `M ${-flourishWidth / 2} ${Math.round(h * 0.08)} Q ${-flourishWidth * 0.15} ${Math.round(h * 0.19)} ${flourishWidth * 0.12} ${Math.round(h * 0.09)} T ${flourishWidth / 2} ${Math.round(h * 0.04)}`;
            parts.push(
              new Path(flourishPath, {
                fill: '',
                stroke: inkColor,
                strokeWidth: 1.6,
                strokeLineCap: 'round',
                opacity: 0.78,
                originX: 'center',
                originY: 'center',
              }),
            );
          } else {
            parts.push(
              new Line([-Math.round(w * 0.4), Math.round(h * 0.08), Math.round(w * 0.4), Math.round(h * 0.08)], {
                stroke: inkColor,
                strokeWidth: 1,
                opacity: 0.55,
                originX: 'center',
                originY: 'center',
              }),
            );
          }

          if (sigStyle !== 'minimal') {
            parts.push(
              new Textbox(`Signed · ${dateStr}`, {
                width: Math.max(70, w - 24),
                top: Math.round(h * 0.28),
                fontSize: Math.max(8, Math.round(sigSize * 0.36)),
                fontFamily: 'monospace',
                fontWeight: 'normal',
                charSpacing: 60,
                fill: '#475569',
                textAlign: 'center',
                originX: 'center',
                originY: 'center',
              }),
            );
          } else {
            parts.push(
              new Textbox(dateStr, {
                width: Math.max(60, w - 24),
                top: Math.round(h * 0.24),
                fontSize: Math.max(8, Math.round(sigSize * 0.34)),
                fontFamily: 'sans-serif',
                fill: '#64748b',
                textAlign: 'center',
                originX: 'center',
                originY: 'center',
              }),
            );
          }

          const group = new Group(parts, {
            left: Math.round(width * 0.56),
            top: Math.round(height * 0.76),
            originX: 'left',
            originY: 'top',
            opacity: 1,
          });
          // Suppress unused local in seal branch
          void halfH;
          tagObject(group, 'signature', `Signature (${signerName})`, id);
          canvas.add(group);
          canvas.setActiveObject(group);
          canvas.requestRenderAll();
          emitObjects();
          pushHistorySnapshot();
          callbacksRef.current.onSelectionChanged(pageIndex, id);
        } catch {
          pushSigFallback();
        }
      },

      selectById: (id) => {
        const canvas = fabricRef.current;
        if (!canvas) {
          callbacksRef.current.onSelectionChanged(pageIndex, id);
          return;
        }
        const obj = findObjById(id);
        if (obj) {
          canvas.setActiveObject(obj);
          canvas.requestRenderAll();
          callbacksRef.current.onSelectionChanged(pageIndex, id);
        }
      },

      updateById: (id, updates) => {
        const canvas = fabricRef.current;
        const obj = canvas ? findObjById(id) : null;
        if (!canvas || !obj) {
          if (fallbackItemsRef.current.some(item => item.id === id)) {
            fallbackItemsRef.current = fallbackItemsRef.current.map(item =>
              item.id === id ? { ...item, ...updates } : item,
            );
            emitObjects();
          }
          return;
        }

        if (updates.opacity !== undefined) obj.set('opacity', updates.opacity);
        if (updates.rotation !== undefined) obj.set('angle', updates.rotation);
        if (updates.isVisible !== undefined) obj.set('visible', updates.isVisible);

        if (obj instanceof Textbox) {
          if (updates.textColor !== undefined) obj.set('fill', updates.textColor);
          if (updates.fillColor !== undefined) {
            obj.set('backgroundColor', updates.fillColor === 'transparent' ? '' : updates.fillColor);
          }
          if (updates.fontSize !== undefined) obj.set('fontSize', updates.fontSize);
          if (updates.fontFamily !== undefined) obj.set('fontFamily', updates.fontFamily);
          if (updates.textAlign !== undefined) obj.set('textAlign', updates.textAlign);
          if (updates.lineHeight !== undefined) obj.set('lineHeight', updates.lineHeight);
          if (updates.letterSpacing !== undefined) obj.set('charSpacing', Math.round(updates.letterSpacing * 1000));
          if (updates.isBold !== undefined) obj.set('fontWeight', updates.isBold ? 'bold' : 'normal');
          if (updates.isItalic !== undefined) obj.set('fontStyle', updates.isItalic ? 'italic' : 'normal');
          if (updates.isUnderline !== undefined) obj.set('underline', updates.isUnderline);
          if (updates.isStrikethrough !== undefined) obj.set('linethrough', updates.isStrikethrough);
          if (updates.text !== undefined) obj.set('text', updates.text);
        } else if (obj instanceof Group) {
          const rect = obj.getObjects().find(child => child instanceof Rect) as Rect | undefined;
          const label = obj.getObjects().find(child => child instanceof Textbox) as Textbox | undefined;
          if (rect) {
            if (updates.fillColor !== undefined) {
              rect.set('fill', updates.fillColor === 'transparent' ? 'rgba(0,0,0,0)' : updates.fillColor);
            }
            if (updates.strokeColor !== undefined) rect.set('stroke', updates.strokeColor);
            if (updates.strokeWidth !== undefined) rect.set('strokeWidth', updates.strokeWidth);
          }
          if (label && updates.text !== undefined) label.set('text', updates.text);
          if (label && updates.fontSize !== undefined) label.set('fontSize', updates.fontSize);
        } else {
          if (updates.fillColor !== undefined) {
            obj.set('fill', updates.fillColor === 'transparent' ? 'rgba(0,0,0,0)' : updates.fillColor);
          }
          if (updates.strokeColor !== undefined) obj.set('stroke', updates.strokeColor);
          if (updates.strokeWidth !== undefined) obj.set('strokeWidth', updates.strokeWidth);
          if (updates.borderRadius !== undefined && obj instanceof Rect) {
            obj.set({ rx: updates.borderRadius, ry: updates.borderRadius });
          }
        }

        obj.setCoords();
        canvas.requestRenderAll();
        emitObjects();
        pushHistorySnapshot();
      },

      toggleListFormat: (id, listStyle) => {
        const canvas = fabricRef.current;
        const formatLines = (raw: string) => {
          const lines = (raw || 'Item 1').split('\n');
          const bulletRe = /^[•\-*]\s+/;
          const numRe = /^\d+\.\s+/;
          const allMatched =
            listStyle === 'bullet'
              ? lines.every(l => !l.trim() || bulletRe.test(l))
              : lines.every(l => !l.trim() || numRe.test(l));
          let counter = 1;
          return lines
            .map(line => {
              if (!line.trim()) return line;
              const cleaned = line.replace(bulletRe, '').replace(numRe, '');
              if (allMatched) return cleaned;
              if (listStyle === 'bullet') return `• ${cleaned}`;
              return `${counter++}. ${cleaned}`;
            })
            .join('\n');
        };
        if (!canvas) {
          fallbackItemsRef.current = fallbackItemsRef.current.map(item =>
            item.id === id && item.type === 'text' ? { ...item, text: formatLines(item.text || '') } : item,
          );
          emitObjects();
          return;
        }
        const obj = findObjById(id);
        if (!(obj instanceof Textbox)) return;
        obj.set('text', formatLines(obj.text || ''));
        obj.setCoords();
        canvas.requestRenderAll();
        emitObjects();
        pushHistorySnapshot();
      },

      toggleVisibility: (id) => {
        const canvas = fabricRef.current;
        if (!canvas) {
          fallbackItemsRef.current = fallbackItemsRef.current.map(item =>
            item.id === id ? { ...item, isVisible: !item.isVisible } : item,
          );
          emitObjects();
          return;
        }
        const obj = findObjById(id);
        if (!obj) return;
        obj.set('visible', obj.visible === false);
        canvas.requestRenderAll();
        emitObjects();
        pushHistorySnapshot();
      },

      moveLayer: (id, direction) => {
        const canvas = fabricRef.current;
        const obj = findObjById(id);
        if (!canvas || !obj) return;
        if (direction === 'up') canvas.bringObjectForward(obj);
        else canvas.sendObjectBackwards(obj);
        canvas.requestRenderAll();
        emitObjects();
        pushHistorySnapshot();
      },

      deleteById: (id) => {
        if (id && id !== '__multi__') {
          fallbackItemsRef.current = fallbackItemsRef.current.filter(item => item.id !== id);
        }
        const canvas = fabricRef.current;
        if (!canvas) {
          emitObjects();
          callbacksRef.current.onSelectionChanged(pageIndex, null);
          return;
        }
        const active = id && id !== '__multi__' ? findObjById(id) : canvas.getActiveObject();
        if (active) {
          if (active instanceof ActiveSelection) {
            active.getObjects().forEach(o => canvas.remove(o));
          } else {
            canvas.remove(active);
          }
          canvas.discardActiveObject();
          canvas.requestRenderAll();
          pushHistorySnapshot();
        }
        emitObjects();
        callbacksRef.current.onSelectionChanged(pageIndex, null);
      },

      groupSelected: () => {
        const canvas = fabricRef.current;
        if (!canvas) return false;
        const active = canvas.getActiveObject();
        if (!(active instanceof ActiveSelection)) return false;
        const items = active.removeAll();
        if (items.length < 2) return false;
        canvas.discardActiveObject();
        const group = new Group(items);
        const id = tagObject(group, 'group', 'Group');
        canvas.add(group);
        canvas.setActiveObject(group);
        canvas.requestRenderAll();
        emitObjects();
        pushHistorySnapshot();
        callbacksRef.current.onSelectionChanged(pageIndex, id);
        return true;
      },

      ungroupSelected: () => {
        const canvas = fabricRef.current;
        if (!canvas) return false;
        const active = canvas.getActiveObject();
        if (
          !(active instanceof Group) ||
          active instanceof ActiveSelection ||
          (active as TaggedFabricObject).compactorType !== 'group'
        ) {
          return false;
        }
        const items = active.removeAll();
        canvas.remove(active);
        items.forEach(item => {
          Object.assign(item, HANDLE_DEFAULTS);
          canvas.add(item);
        });
        if (items.length > 1) {
          const sel = new ActiveSelection(items, { canvas });
          Object.assign(sel, HANDLE_DEFAULTS);
          canvas.setActiveObject(sel);
          callbacksRef.current.onSelectionChanged(pageIndex, '__multi__');
        } else if (items[0]) {
          canvas.setActiveObject(items[0]);
          callbacksRef.current.onSelectionChanged(pageIndex, (items[0] as TaggedFabricObject).compactorId ?? null);
        }
        canvas.requestRenderAll();
        emitObjects();
        pushHistorySnapshot();
        return true;
      },

      selectAll: () => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        const objects = canvas.getObjects().filter(o => o.selectable !== false);
        if (objects.length === 0) return;
        canvas.discardActiveObject();
        if (objects.length === 1) {
          canvas.setActiveObject(objects[0]);
          callbacksRef.current.onSelectionChanged(pageIndex, (objects[0] as TaggedFabricObject).compactorId ?? null);
        } else {
          const sel = new ActiveSelection(objects, { canvas });
          Object.assign(sel, HANDLE_DEFAULTS);
          canvas.setActiveObject(sel);
          callbacksRef.current.onSelectionChanged(pageIndex, '__multi__');
        }
        canvas.requestRenderAll();
      },

      deselectAll: () => {
        const canvas = fabricRef.current;
        if (!canvas) return false;
        const active = canvas.getActiveObject() as (FabricObject & { isEditing?: boolean; exitEditing?: () => void }) | undefined;
        if (!active) return false;
        if (active.isEditing) {
          active.exitEditing?.();
        }
        canvas.discardActiveObject();
        canvas.requestRenderAll();
        callbacksRef.current.onSelectionChanged(pageIndex, null);
        return true;
      },

      duplicateSelected: async () => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        const active = canvas.getActiveObject();
        if (!active) return;
        const sources = active instanceof ActiveSelection ? active.getObjects() : [active];
        const cloned: FabricObject[] = [];
        for (const src of sources) {
          const copy = await src.clone(CUSTOM_SERIALIZED_PROPS);
          const tagged = copy as TaggedFabricObject;
          const objType = tagged.compactorType || 'rectangle';
          tagged.compactorId = nextObjectId(objType);
          copy.set({ left: (src.left ?? 0) + 16, top: (src.top ?? 0) + 16 });
          Object.assign(copy, HANDLE_DEFAULTS);
          canvas.add(copy);
          cloned.push(copy);
        }
        if (cloned.length === 1) {
          canvas.setActiveObject(cloned[0]);
          callbacksRef.current.onSelectionChanged(pageIndex, (cloned[0] as TaggedFabricObject).compactorId ?? null);
        } else if (cloned.length > 1) {
          const sel = new ActiveSelection(cloned, { canvas });
          Object.assign(sel, HANDLE_DEFAULTS);
          canvas.setActiveObject(sel);
          callbacksRef.current.onSelectionChanged(pageIndex, '__multi__');
        }
        canvas.requestRenderAll();
        emitObjects();
        pushHistorySnapshot();
      },

      copySelected: async () => {
        const canvas = fabricRef.current;
        if (!canvas) return false;
        const active = canvas.getActiveObject() as (FabricObject & { isEditing?: boolean }) | undefined;
        if (!active || active.isEditing) return false;
        const sources = active instanceof ActiveSelection ? active.getObjects() : [active];
        const clones: FabricObject[] = [];
        for (const src of sources) {
          clones.push(await src.clone(CUSTOM_SERIALIZED_PROPS));
        }
        copiedObjectsClipboard = clones;
        return clones.length > 0;
      },

      pasteCopied: async () => {
        const canvas = fabricRef.current;
        if (!canvas || copiedObjectsClipboard.length === 0) return false;
        const pasted: FabricObject[] = [];
        for (const src of copiedObjectsClipboard) {
          const copy = await src.clone(CUSTOM_SERIALIZED_PROPS);
          const tagged = copy as TaggedFabricObject;
          const objType = tagged.compactorType || 'rectangle';
          tagged.compactorId = nextObjectId(objType);
          copy.set({ left: (src.left ?? 0) + 18, top: (src.top ?? 0) + 18 });
          Object.assign(copy, HANDLE_DEFAULTS);
          canvas.add(copy);
          pasted.push(copy);
        }
        copiedObjectsClipboard = pasted;
        if (pasted.length === 1) {
          canvas.setActiveObject(pasted[0]);
          callbacksRef.current.onSelectionChanged(pageIndex, (pasted[0] as TaggedFabricObject).compactorId ?? null);
        } else if (pasted.length > 1) {
          const sel = new ActiveSelection(pasted, { canvas });
          Object.assign(sel, HANDLE_DEFAULTS);
          canvas.setActiveObject(sel);
          callbacksRef.current.onSelectionChanged(pageIndex, '__multi__');
        }
        canvas.requestRenderAll();
        emitObjects();
        pushHistorySnapshot();
        return true;
      },

      nudgeSelected: (dx, dy) => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        const active = canvas.getActiveObject() as (FabricObject & { isEditing?: boolean }) | undefined;
        if (!active || active.isEditing) return;
        active.set({
          left: (active.left ?? 0) + dx,
          top: (active.top ?? 0) + dy,
        });
        active.setCoords();
        canvas.requestRenderAll();
        emitObjects();
        pushHistorySnapshot();
      },

      clearAll: () => {
        fallbackItemsRef.current = [];
        const canvas = fabricRef.current;
        if (!canvas) {
          emitObjects();
          callbacksRef.current.onSelectionChanged(pageIndex, null);
          return;
        }
        canvas.getObjects().slice().forEach(o => canvas.remove(o));
        canvas.discardActiveObject();
        canvas.requestRenderAll();
        emitObjects();
        pushHistorySnapshot();
        callbacksRef.current.onSelectionChanged(pageIndex, null);
      },

      undo: async () => {
        const canvas = fabricRef.current;
        if (!canvas || historyIdxRef.current <= 0) return;
        historyIdxRef.current -= 1;
        isRestoringRef.current = true;
        try {
          await canvas.loadFromJSON(historyRef.current[historyIdxRef.current]);
          const z = Math.max(0.1, zoomScaleRef.current);
          if (canvas.getZoom() !== z) canvas.setZoom(z);
          canvas.forEachObject(obj => obj.setCoords());
          canvas.requestRenderAll();
          emitObjects();
          callbacksRef.current.onHistoryChanged();
        } finally {
          isRestoringRef.current = false;
        }
      },

      redo: async () => {
        const canvas = fabricRef.current;
        if (!canvas || historyIdxRef.current >= historyRef.current.length - 1) return;
        historyIdxRef.current += 1;
        isRestoringRef.current = true;
        try {
          await canvas.loadFromJSON(historyRef.current[historyIdxRef.current]);
          const z = Math.max(0.1, zoomScaleRef.current);
          if (canvas.getZoom() !== z) canvas.setZoom(z);
          canvas.forEachObject(obj => obj.setCoords());
          canvas.requestRenderAll();
          emitObjects();
          callbacksRef.current.onHistoryChanged();
        } finally {
          isRestoringRef.current = false;
        }
      },

      canUndo: () => historyIdxRef.current > 0,
      canRedo: () => historyIdxRef.current < historyRef.current.length - 1,

      getVectorTextObjects: () => {
        const canvas = fabricRef.current;
        if (!canvas) return [];
        const specs: VectorTextExportSpec[] = [];
        for (const obj of canvas.getObjects()) {
          if (obj.visible === false) continue;
          if ((obj as TaggedFabricObject).compactorType !== 'text' || !(obj instanceof Textbox)) continue;
          specs.push({
            text: obj.text || '',
            left: obj.left ?? 0,
            top: obj.top ?? 0,
            width: (obj.width ?? 180) * (obj.scaleX ?? 1),
            fontSize: (obj.fontSize ?? 18) * (obj.scaleY ?? 1),
            fontFamily: obj.fontFamily || 'sans-serif',
            isBold: obj.fontWeight === 'bold' || Number(obj.fontWeight) >= 700,
            isItalic: obj.fontStyle === 'italic',
            textColor: typeof obj.fill === 'string' ? obj.fill : '#111827',
            backgroundColor: typeof obj.backgroundColor === 'string' ? obj.backgroundColor : '',
            opacity: obj.opacity ?? 1,
            lineHeight: obj.lineHeight ?? 1.2,
            angle: obj.angle ?? 0,
          });
        }
        return specs;
      },

      exportToCanvas: (multiplier: number, excludeText = false) => {
        const canvas = fabricRef.current;
        if (!canvas || canvas.getObjects().length === 0) return null;
        const hiddenText: FabricObject[] = [];
        const prevZoom = canvas.getZoom();
        const prevWidth = canvas.getWidth();
        const prevHeight = canvas.getHeight();
        try {
          if (prevZoom !== 1 || prevWidth !== width || prevHeight !== height) {
            canvas.setDimensions({ width, height });
            canvas.setZoom(1);
          }
          canvas.discardActiveObject();
          if (excludeText) {
            for (const obj of canvas.getObjects()) {
              if (obj.visible !== false && (obj as TaggedFabricObject).compactorType === 'text' && obj instanceof Textbox) {
                obj.visible = false;
                hiddenText.push(obj);
              }
            }
          }
          const hasAnyVisible = canvas.getObjects().some(obj => obj.visible !== false);
          if (!hasAnyVisible) return null;
          canvas.requestRenderAll();
          return canvas.toCanvasElement(multiplier);
        } catch {
          return null;
        } finally {
          if (hiddenText.length > 0) {
            hiddenText.forEach(obj => { obj.visible = true; });
          }
          if (prevZoom !== 1 || prevWidth !== width || prevHeight !== height) {
            canvas.setDimensions({ width: prevWidth, height: prevHeight });
            canvas.setZoom(prevZoom);
            canvas.calcOffset();
          }
          if (hiddenText.length > 0 || prevZoom !== 1) {
            canvas.requestRenderAll();
          }
        }
      },

      exportState: () => {
        const canvas = fabricRef.current;
        if (!canvas || canvas.getObjects().length === 0) return null;
        const json = JSON.stringify((canvas as unknown as { toObject: (props: string[]) => unknown }).toObject(CUSTOM_SERIALIZED_PROPS));
        return { json, width, height };
      },

      loadState: async (state) => {
        fallbackItemsRef.current = [];
        const canvas = fabricRef.current;
        if (!canvas) {
          emitObjects();
          return;
        }
        isRestoringRef.current = true;
        try {
          canvas.discardActiveObject();
          canvas.clear();
          if (state?.json) {
            await canvas.loadFromJSON(state.json);
          }
          const z = Math.max(0.1, zoomScaleRef.current);
          if (canvas.getZoom() !== z) canvas.setZoom(z);
          canvas.forEachObject(obj => obj.setCoords());
          canvas.requestRenderAll();
          const snap = JSON.stringify((canvas as unknown as { toObject: (props: string[]) => unknown }).toObject(CUSTOM_SERIALIZED_PROPS));
          historyRef.current = [snap];
          historyIdxRef.current = 0;
          emitObjects();
          callbacksRef.current.onSelectionChanged(pageIndex, null);
          callbacksRef.current.onHistoryChanged();
        } finally {
          isRestoringRef.current = false;
        }
      },
    }));

    return (
      <div
        className={`pdf-editor__fabric-layer absolute inset-0 z-[3] ${
          activeTool === 'copy-text' ? 'is-copy-text pointer-events-none' : 'pointer-events-auto'
        }`}
        onKeyDown={(e) => {
          const canvas = fabricRef.current;
          const active = canvas?.getActiveObject();
          if (!(active instanceof Textbox)) return;
          const mod = e.ctrlKey || e.metaKey;
          if (!mod) return;
          const k = e.key.toLowerCase();
          if (k === 'b' || k === 'i' || k === 'u') {
            e.preventDefault();
            e.stopPropagation();
            if (k === 'b') active.set('fontWeight', active.fontWeight === 'bold' ? 'normal' : 'bold');
            if (k === 'i') active.set('fontStyle', active.fontStyle === 'italic' ? 'normal' : 'italic');
            if (k === 'u') active.set('underline', !active.underline);
            canvas?.requestRenderAll();
            emitObjects();
            pushHistorySnapshot();
          }
        }}
        data-tool={activeTool}
      >
        <canvas ref={canvasElRef} width={width} height={height} />
      </div>
    );
  },
);

FabricPdfLayer.displayName = 'FabricPdfLayer';
