import { useEffect, useRef } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { TextContent } from 'pdfjs-dist/types/src/display/api';
import type { PageViewport } from 'pdfjs-dist/types/src/display/page_viewport';

interface SelectablePdfTextLayerProps {
  textContent: TextContent;
  viewport: PageViewport;
  interactive: boolean;
  ariaLabel?: string;
}

/**
 * Shared PDF.js v6 TextLayer overlay configured with exact `--total-scale-factor`
 * metrics and `.endOfContent` selection stabilization for crisp, copyable text.
 */
export function SelectablePdfTextLayer({
  textContent,
  viewport,
  interactive,
  ariaLabel = 'Selectable PDF text',
}: SelectablePdfTextLayerProps) {
  const layerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = layerRef.current;
    if (!container) return;

    container.replaceChildren();
    container.classList.remove('selecting');
    container.style.setProperty('--total-scale-factor', String(viewport.scale || 1));
    container.style.setProperty('--scale-factor', String(viewport.scale || 1));
    container.style.setProperty('--scale-round-x', '1px');
    container.style.setProperty('--scale-round-y', '1px');

    const textLayer = new pdfjsLib.TextLayer({
      textContentSource: textContent,
      container,
      viewport,
    });

    let settled = false;
    const renderPromise = textLayer
      .render()
      .then(() => {
        if (!settled) {
          const endOfContent = document.createElement('div');
          endOfContent.className = 'endOfContent';
          container.append(endOfContent);
        }
      })
      .catch((error) => {
        if (error?.name !== 'AbortException') {
          console.error('Could not render selectable PDF text:', error);
        }
      })
      .finally(() => {
        settled = true;
      });

    const handleMouseDown = () => {
      container.classList.add('selecting');
    };
    const handleMouseUp = () => {
      container.classList.remove('selecting');
    };

    container.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      container.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mouseup', handleMouseUp);
      if (settled) textLayer.cancel();
      else void renderPromise.then(() => textLayer.cancel());
    };
  }, [textContent, viewport]);

  return (
    <div
      ref={layerRef}
      className={`pdf-editor__text-layer textLayer ${interactive ? 'is-copy-text' : ''}`}
      aria-label={ariaLabel}
    />
  );
}
