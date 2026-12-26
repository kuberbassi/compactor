import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Check, Download } from 'lucide-react';
import { downloadResult, type DownloadableResult } from '../../utils/batch';

interface ResultDownloadButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  result: DownloadableResult;
  children?: ReactNode;
  onDownloadError?: (error: Error) => void;
}

export function ResultDownloadButton({
  result,
  children = 'Download',
  onDownloadError,
  type = 'button',
  className,
  ...props
}: ResultDownloadButtonProps) {
  const [justSaved, setJustSaved] = useState(false);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  return (
    <button
      {...props}
      type={type}
      className={`result-download-action${className ? ` ${className}` : ''}`}
      onClick={() => {
        try {
          downloadResult(result);
          setJustSaved(true);
          if (resetTimerRef.current !== null) {
            window.clearTimeout(resetTimerRef.current);
          }
          resetTimerRef.current = window.setTimeout(() => {
            setJustSaved(false);
            resetTimerRef.current = null;
          }, 2600);
        } catch (error) {
          onDownloadError?.(error instanceof Error ? error : new Error(String(error)));
        }
      }}
    >
      {justSaved ? (
        <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
      ) : (
        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
      )}
      <span aria-live="polite">{justSaved ? 'Downloaded' : children}</span>
    </button>
  );
}
