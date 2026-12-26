import React, { Suspense, lazy, useRef, useState } from 'react';
import { FileUp, AlertCircle, ClipboardPaste, HardDrive } from 'lucide-react';
import { isTauriDesktop } from '../../utils/desktopBridge';
import AnimatedContent from '../AnimatedContent';
import { WarmTooltip, WarmTooltipGroup } from '../WarmTooltip';

const CursorGrid = lazy(() => import('../CursorGrid'));
const StrokeText = lazy(() => import('../StrokeText'));

interface FileUploaderProps {
  accept: string;
  multiple?: boolean;
  onFilesSelected: (files: File[]) => void;
  label: string;
  subLabel?: string;
  maxSizeMB?: number;
  enableClipboard?: boolean;
  compact?: boolean;
  watermarkLabel?: string;
  modeSwitcher?: React.ReactNode;
  toolTitle?: string;
  toolDescription?: string;
  toolEngine?: string;
}

function inferWatermarkLabel(label: string, accept: string): string {
  const combined = `${label} ${accept}`.toLowerCase();
  if (combined.includes('convert')) return 'CONVERT';
  if (combined.includes('metadata') || combined.includes('exif')) return 'METADATA';
  if (combined.includes('archive') || combined.includes('zip') || combined.includes('hash') || combined.includes('checksum')) return 'ARCHIVE';
  if (combined.includes('audio') || combined.includes('mp3') || combined.includes('wav')) return 'AUDIO';
  if (combined.includes('poster')) return 'POSTER';
  if (combined.includes('pdf') || combined.includes('.pdf')) return 'PDF';
  if (combined.includes('image') || combined.includes('jpeg') || combined.includes('png')) return 'IMAGES';
  if (combined.includes('video') || combined.includes('mp4') || combined.includes('webm')) return 'VIDEO';
  return 'WORKBENCH';
}

export const FileUploader: React.FC<FileUploaderProps> = ({
  accept,
  multiple = false,
  onFilesSelected,
  label,
  subLabel = "Select or drag files here",
  maxSizeMB = 500,
  enableClipboard = true,
  compact = false,
  watermarkLabel,
  modeSwitcher,
  toolTitle,
  toolDescription,
  toolEngine,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resolvedWatermark = (watermarkLabel || inferWatermarkLabel(label, accept)).toUpperCase();
  const resolvedToolTitle = toolTitle || (isTauriDesktop() ? 'Desktop sandbox' : 'Browser sandbox');
  const resolvedToolDescription = toolDescription || 'Files stay in memory on your device and are processed locally.';
  const resolvedToolEngine = toolEngine || (isTauriDesktop() ? 'Desktop Native' : 'In-Browser Local');

  const effectiveMaxSizeMB = isTauriDesktop() ? Infinity : maxSizeMB;
  const maxSizeLabel = effectiveMaxSizeMB === Infinity
    ? 'No limit'
    : effectiveMaxSizeMB >= 1024
    ? `${Math.round(effectiveMaxSizeMB / 1024)} GB`
    : `${effectiveMaxSizeMB} MB`;

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      if (e.currentTarget.contains(e.relatedTarget as Node)) return;
      setDragActive(false);
    }
  };

  const processFiles = (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const filesArray = Array.from(fileList);

    const validFiles: File[] = [];
    const allowedTokens = accept.split(',').map(ext => ext.trim().toLowerCase());

    for (const file of filesArray) {
      const fileSizeMB = file.size / (1024 * 1024);
      if (fileSizeMB > effectiveMaxSizeMB) {
        setError(`File "${file.name}" exceeds the ${effectiveMaxSizeMB}MB limit for client-side processing.`);
        return;
      }

      const fileExtension = '.' + file.name.split('.').pop()?.toLowerCase();
      const fileMime = (file.type || '').toLowerCase();

      // Check MIME type or extension flexibly
      const isAllowed = allowedTokens.some(allowed => {
        if (allowed === '*' || allowed === '*/*') return true;
        if (allowed.startsWith('.')) return fileExtension === allowed;
        if (allowed.includes('/*')) {
          const typeGroup = allowed.split('/')[0];
          return typeGroup === '*' || fileMime.startsWith(typeGroup + '/');
        }
        if (allowed.includes('/')) {
          return fileMime === allowed || fileMime.startsWith(allowed.split('/')[0] + '/');
        }
        return fileExtension === '.' + allowed;
      }) 
      || (accept.includes('video') && (fileMime.startsWith('video/') || fileExtension.match(/\.(mp4|webm|mov|mkv|avi|flv|wmv|3gp|mpeg|m4v|ts|ogv)$/i)))
      || (accept.includes('image') && (fileMime.startsWith('image/') || fileExtension.match(/\.(jpg|jpeg|png|webp|gif|bmp|tiff|svg|heic|avif)$/i)))
      || (accept.includes('audio') && (fileMime.startsWith('audio/') || fileExtension.match(/\.(mp3|wav|ogg|aac|m4a|flac|opus|wma|aiff)$/i)))
      || (accept.includes('pdf') && fileExtension === '.pdf');

      if (!isAllowed && accept !== '*' && accept !== '*/*') {
        setError(`File "${file.name}" is not supported. Please upload: ${accept}`);
        return;
      }

      validFiles.push(file);
    }

    if (validFiles.length > 0) {
      onFilesSelected(validFiles);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.target.files && e.target.files.length > 0) {
      processFiles(e.target.files);
      // Reset input value so re-selecting the same file always triggers onChange
      e.target.value = '';
    }
  };

  const onButtonClick = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    fileInputRef.current?.click();
  };

  const acceptedTokens = accept
    .split(',')
    .map(value => value.trim().replace(/^\./, '').replace('/*', ''))
    .filter(value => Boolean(value) && value !== '*')
    .map(value => value.split('/').pop() || value)
    .filter((value, idx, arr) => value && value !== '*' && arr.indexOf(value) === idx)
    .slice(0, 8)
    .map(value => value.toUpperCase());

  const acceptedLabel = acceptedTokens.length > 0 ? acceptedTokens.slice(0, 6).join(' · ') : '';
  const processFilesRef = useRef(processFiles);
  processFilesRef.current = processFiles;

  React.useEffect(() => {
    if (!enableClipboard) return;
    const handlePaste = (event: ClipboardEvent) => {
      const pastedFiles = Array.from(event.clipboardData?.files || []);
      if (pastedFiles.length > 0) processFilesRef.current(pastedFiles);
    };
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        fileInputRef.current?.click();
      }
    };
    window.addEventListener('paste', handlePaste);
    window.addEventListener('keydown', handleShortcut);
    return () => {
      window.removeEventListener('paste', handlePaste);
      window.removeEventListener('keydown', handleShortcut);
    };
  }, [enableClipboard]);

  const dropzoneEl = (
    <div
      className={`upload-dropzone ${compact ? 'upload-dropzone--compact' : ''} ${
        dragActive ? 'upload-dropzone--active' : ''
      }`}
      onDragEnter={handleDrag}
      onDragOver={handleDrag}
      onDragLeave={handleDrag}
      onDrop={handleDrop}
      onClick={onButtonClick}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onButtonClick();
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={label}
    >
      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        accept={accept}
        multiple={multiple}
        onChange={handleChange}
        onClick={(e) => e.stopPropagation()}
      />

      <div className="upload-dropzone__icon">
        <FileUp aria-hidden="true" />
      </div>

      <div className="upload-dropzone__copy">
        <h3>{label}</h3>
        <p>{subLabel}</p>
      </div>

      <WarmTooltipGroup delay={260} warmWindow={500}>
        <div className="upload-dropzone__actions">
          <WarmTooltip content="Browse files on this device" shortcut={!compact ? 'Ctrl O' : undefined} side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
            <button type="button" className="button upload-dropzone__primary" onClick={onButtonClick}>
              <HardDrive aria-hidden="true" />
              <span>Choose {multiple ? 'files' : 'file'}</span>
              {!compact && <kbd>Ctrl + O</kbd>}
            </button>
          </WarmTooltip>
          {enableClipboard && (
            <WarmTooltip content="Paste file from clipboard" shortcut="Ctrl V" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
              <span className="upload-dropzone__paste-hint">
                <ClipboardPaste aria-hidden="true" />
                <span>Paste</span>
                <kbd>Ctrl + V</kbd>
              </span>
            </WarmTooltip>
          )}
        </div>
      </WarmTooltipGroup>

      {(acceptedLabel || effectiveMaxSizeMB !== Infinity || !compact) && (
        <div className="upload-dropzone__meta">
          {acceptedLabel ? <span>{acceptedLabel}</span> : null}
          <span>{effectiveMaxSizeMB !== Infinity ? `Up to ${maxSizeLabel} per file` : 'No file size limit'}</span>
        </div>
      )}
    </div>
  );

  if (compact) {
    return (
      <div className="w-full">
        {error && (
          <div className="upload-error">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
            <div>{error}</div>
          </div>
        )}
        {dropzoneEl}
      </div>
    );
  }

  return (
    <div className="upload-workbench-wrap w-full">
      <div className="upload-page-cursor-bg" aria-hidden="true">
        <Suspense fallback={null}>
          <CursorGrid
            cellSize={56}
            color="#ff4d2e"
            gridColor="#ffffff"
            radius={180}
            falloff="smooth"
            highlight="area"
            gridStyle="lines"
            gridOpacity={0.075}
            maxOpacity={0.28}
            fillOpacity={0.04}
            spotlight={0.22}
            ambient={0.14}
            edgeFade={0}
            intro={false}
          />
        </Suspense>
      </div>

      {error && (
        <div className="upload-error">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
          <div>{error}</div>
        </div>
      )}

      <div className="upload-workbench__hero">
        <div className="upload-workbench__watermark" aria-hidden="true">
          <Suspense fallback={null}>
            <StrokeText
              text={resolvedWatermark}
              strokeColor="rgba(255, 255, 255, 0.2)"
              fillColor="rgba(255, 255, 255, 0.04)"
              strokeWidth={2.2}
              drawDuration={1.1}
              fillDelay={0.2}
              fontSize={260}
              fontWeight={900}
              fontFamily="Inter, system-ui, sans-serif"
              letterSpacing={-9}
              className="upload-workbench__watermark-stroke"
            />
          </Suspense>
        </div>

        {modeSwitcher && (
          <div className="upload-workbench__mode-slot">
            {modeSwitcher}
          </div>
        )}
      </div>

      <AnimatedContent distance={14} duration={0.28} ease="power2.out" trigger="mount" animateOpacity className="w-full">
        <div className="upload-workbench">
          <div className="upload-workbench__main">{dropzoneEl}</div>

          <aside className="upload-workbench__rail" aria-label="Workspace specifications">
            <div className="upload-workbench__rail-block">
              <div className="upload-workbench__rail-head">
                <span>01 // ACTIVE TOOL</span>
                <span className="upload-dropzone__status">
                  <i aria-hidden="true" />
                  <span>{isTauriDesktop() ? 'NATIVE' : 'LOCAL'}</span>
                </span>
              </div>
              <strong>{resolvedToolTitle}</strong>
              <p>{resolvedToolDescription}</p>
            </div>

            <div className="upload-workbench__rail-block">
              <div className="upload-workbench__rail-head">
                <span>02 // ACCEPTED FORMATS</span>
              </div>
              <div className="upload-workbench__format-list">
                {(acceptedTokens.length > 0 ? acceptedTokens : ['ALL FILES']).map(token => (
                  <span key={token}>{token}</span>
                ))}
              </div>
            </div>

            <div className="upload-workbench__rail-block">
              <div className="upload-workbench__rail-head">
                <span>03 // TOOL SPECS &amp; INPUTS</span>
              </div>
              <div className="upload-workbench__shortcuts">
                <div>
                  <span>Pipeline</span>
                  <kbd>{resolvedToolEngine}</kbd>
                </div>
                <div>
                  <span>Max file size</span>
                  <kbd>{maxSizeLabel}</kbd>
                </div>
                <div>
                  <span>Selection</span>
                  <kbd>{multiple ? 'Multiple' : 'Single'}</kbd>
                </div>
                <div>
                  <span>File picker</span>
                  <kbd>Ctrl + O</kbd>
                </div>
                {enableClipboard && (
                  <div>
                    <span>Clipboard</span>
                    <kbd>Ctrl + V</kbd>
                  </div>
                )}
              </div>
            </div>
          </aside>
        </div>
      </AnimatedContent>
    </div>
  );
};
