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
  Rect,
  Textbox,
  Triangle,
} from 'fabric';
import { getAutoSignatureFontSize, getAutoStampFontSize } from '../../../utils/pdfEditor';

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
  | 'signature';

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
  isBold: boolean;
  isItalic: boolean;
  isUnderline?: boolean;
  isStrikethrough?: boolean;
  redactStyle: 'blackout' | 'whiteout' | 'custom-text';
  redactText: string;
}

export interface FabricPdfLayerHandle {
  hasObjects: () => boolean;
  getObjectCount: () => number;
  addTextbox: (defaults: PdfStyleDefaults) => void;
  addImageFile: (file: File) => Promise<void>;
  addStamp: (preset: { label: string; color: string; bg: string }) => void;
  addSignature: (signerName: string, dateStr: string) => void;
  selectById: (id: string) => void;
  updateById: (id: string, updates: Partial<PdfCanvasObjectSummary>) => void;
  toggleListFormat: (id: string | undefined, listStyle: 'bullet' | 'number') => void;
  toggleVisibility: (id: string) => void;
  moveLayer: (id: string, direction: 'up' | 'down') => void;
  deleteById: (id?: string) => void;
  clearAll: () => void;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  canUndo: () => boolean;
  canRedo: () => boolean;
  exportToCanvas: (multiplier: number) => HTMLCanvasElement | null;
}

interface FabricPdfLayerProps {
  pageIndex: number;
  width: number;
  height: number;
  activeTool: PdfCanvasTool;
  defaults: PdfStyleDefaults;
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
      activeTool,
      defaults,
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
        canvas = new FabricCanvas(el, {
          width,
          height,
          preserveObjectStacking: true,
          selection: true,
          stopContextMenu: true,
        });
        fabricRef.current = canvas;
        pushHistorySnapshot();
      } catch {
        fabricRef.current = null;
        return undefined;
      }

      let isDrawing = false;
      let origin = { x: 0, y: 0 };
      let draftObj: FabricObject | null = null;

      const syncSelection = () => {
        const active = canvas?.getActiveObject() as TaggedFabricObject | undefined;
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
          if (opt.target) {
            canvas.setActiveObject(opt.target);
            canvas.requestRenderAll();
          }
          callbacksRef.current.onToolComplete();
          return;
        }

        const ptr = canvas.getScenePoint(opt.e);
        origin = { x: ptr.x, y: ptr.y };
        isDrawing = true;
        const d = defaultsRef.current;

        if (tool === 'text') {
          isDrawing = false;
          const id = nextObjectId('text');
          try {
            const tb = new Textbox('Type here...', {
              left: ptr.x,
              top: ptr.y,
              width: Math.max(180, Math.min(260, width - ptr.x - 16)),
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
          } catch {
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
          }
          callbacksRef.current.onSelectionChanged(pageIndex, id);
          callbacksRef.current.onToolComplete();
          return;
        }

        if (tool === 'highlight') {
          draftObj = new Rect({
            left: ptr.x,
            top: ptr.y,
            width: 4,
            height: 4,
            fill: '#facc15',
            stroke: 'transparent',
            strokeWidth: 0,
            opacity: 0.42,
            rx: 2,
            ry: 2,
          });
          tagObject(draftObj, 'highlight', 'Highlight');
        } else if (tool === 'redact') {
          draftObj = new Rect({
            left: ptr.x,
            top: ptr.y,
            width: 4,
            height: 4,
            fill: d.redactStyle === 'whiteout' ? '#ffffff' : '#000000',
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
            width: 4,
            height: 4,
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
            rx: 2,
            ry: 2,
            fill: d.fillColor === 'transparent' ? 'rgba(0,0,0,0)' : d.fillColor,
            stroke: d.strokeColor === 'transparent' ? '#ef4444' : d.strokeColor,
            strokeWidth: Math.max(1, d.strokeWidth || 2),
            opacity: d.opacity ?? 1,
          });
          tagObject(draftObj, 'circle', 'Circle');
        } else if (tool === 'line' || tool === 'arrow') {
          draftObj = new Line([ptr.x, ptr.y, ptr.x + 2, ptr.y + 2], {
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
        const tool = activeToolRef.current;

        if (tool === 'circle' && draftObj instanceof Ellipse) {
          draftObj.set({
            left: Math.min(origin.x, ptr.x),
            top: Math.min(origin.y, ptr.y),
            rx: Math.max(4, Math.abs(ptr.x - origin.x) / 2),
            ry: Math.max(4, Math.abs(ptr.y - origin.y) / 2),
          });
        } else if ((tool === 'line' || tool === 'arrow') && draftObj instanceof Line) {
          draftObj.set({ x2: ptr.x, y2: ptr.y });
        } else {
          draftObj.set({
            left: Math.min(origin.x, ptr.x),
            top: Math.min(origin.y, ptr.y),
            width: Math.max(8, Math.abs(ptr.x - origin.x)),
            height: Math.max(8, Math.abs(ptr.y - origin.y)),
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
        const wasTinyClick = dx < 8 && dy < 8;

        let finalObj: FabricObject = draftObj;
        const d = defaultsRef.current;

        if (wasTinyClick) {
          if (tool === 'redact') {
            canvas.remove(draftObj);
            draftObj = null;
            canvas.requestRenderAll();
            callbacksRef.current.onToolComplete();
            return;
          }
          if (draftObj instanceof Ellipse) {
            draftObj.set({ rx: 48, ry: 32, left: origin.x - 48, top: origin.y - 32 });
          } else if (draftObj instanceof Line) {
            draftObj.set({ x1: origin.x, y1: origin.y, x2: origin.x + 120, y2: origin.y });
          } else {
            draftObj.set({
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

        // Custom text label overlay on blackout/redaction area
        if (tool === 'redact' && d.redactStyle === 'custom-text' && finalObj instanceof Rect) {
          const rx = finalObj.left || origin.x;
          const ry = finalObj.top || origin.y;
          const rw = finalObj.width || 120;
          const rh = finalObj.height || 40;
          const label = new Textbox(d.redactText || 'REDACTED', {
            left: rx + 6,
            top: ry + Math.max(4, rh / 2 - 9),
            width: Math.max(24, rw - 12),
            fontSize: Math.min(18, Math.max(10, Math.round(rh * 0.42))),
            fontFamily: 'monospace',
            fontWeight: 'bold',
            fill: '#ffffff',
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

      addSignature: (signerName, dateStr) => {
        const w = Math.round(width * 0.35);
        const h = Math.round(height * 0.14);
        const id = nextObjectId('signature');
        const canvas = fabricRef.current;
        const pushSigFallback = () => {
          fallbackItemsRef.current.push({
            id,
            pageIndex,
            type: 'signature',
            name: `Signature (${signerName})`,
            isVisible: true,
            strokeColor: '#3b82f6',
            fillColor: 'rgba(59, 130, 246, 0.05)',
            strokeWidth: 1.5,
            borderRadius: 8,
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
          const box = new Rect({
            width: w,
            height: h,
            fill: 'rgba(59, 130, 246, 0.05)',
            stroke: '#3b82f6',
            strokeWidth: 1.5,
            rx: 8,
            ry: 8,
            originX: 'center',
            originY: 'center',
          });
          const sigSize = getAutoSignatureFontSize(signerName, w, h);
          const sigText = new Textbox(signerName, {
            width: Math.max(60, w - 20),
            top: -Math.round(h * 0.14),
            fontSize: sigSize,
            fontFamily: 'serif',
            fontStyle: 'italic',
            fontWeight: 'bold',
            fill: '#1e3a8a',
            textAlign: 'center',
            originX: 'center',
            originY: 'center',
          });
          const meta = new Textbox(`DIGITALLY SIGNED · ${dateStr}`, {
            width: Math.max(60, w - 20),
            top: Math.round(h * 0.25),
            fontSize: Math.max(8, Math.round(sigSize * 0.42)),
            fontFamily: 'monospace',
            fontWeight: 'bold',
            fill: '#2563eb',
            textAlign: 'center',
            originX: 'center',
            originY: 'center',
          });
          const group = new Group([box, sigText, meta], {
            left: Math.round(width * 0.55),
            top: Math.round(height * 0.74),
            opacity: 1,
          });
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
        if (!canvas) {
          fallbackItemsRef.current = fallbackItemsRef.current.map(item =>
            item.id === id ? { ...item, ...updates } : item,
          );
          emitObjects();
          return;
        }
        const obj = findObjById(id);
        if (!obj) return;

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
        if (id) {
          fallbackItemsRef.current = fallbackItemsRef.current.filter(item => item.id !== id);
        }
        const canvas = fabricRef.current;
        if (!canvas) {
          emitObjects();
          callbacksRef.current.onSelectionChanged(pageIndex, null);
          return;
        }
        const active = id ? findObjById(id) : canvas.getActiveObject();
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
          canvas.requestRenderAll();
          emitObjects();
          callbacksRef.current.onHistoryChanged();
        } finally {
          isRestoringRef.current = false;
        }
      },

      canUndo: () => historyIdxRef.current > 0,
      canRedo: () => historyIdxRef.current < historyRef.current.length - 1,

      exportToCanvas: (multiplier: number) => {
        const canvas = fabricRef.current;
        if (!canvas || canvas.getObjects().length === 0) return null;
        try {
          canvas.discardActiveObject();
          canvas.requestRenderAll();
          return canvas.toCanvasElement(multiplier);
        } catch {
          return null;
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
