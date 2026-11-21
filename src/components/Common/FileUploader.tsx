import React, { useRef, useState } from 'react';
import { FileUp, AlertCircle, ClipboardPaste, HardDrive, ShieldCheck } from 'lucide-react';
import { isTauriDesktop } from '../../utils/desktopBridge';
import CursorGrid from '../CursorGrid';

interface FileUploaderProps {
  accept: string;
  multiple?: boolean;
  onFilesSelected: (files: File[]) => void;
  label: string;
  subLabel?: string;
  maxSizeMB?: number;
  enableClipboard?: boolean;
  compact?: boolean;
}

export const FileUploader: React.FC<FileUploaderProps> = ({
  accept,
  multiple = false,
  onFilesSelected,
  label,
  subLabel = "Select or drag files here",
  maxSizeMB = 500,
  enableClipboard = true,
  compact = false
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveMaxSizeMB = isTauriDesktop() ? Infinity : maxSizeMB;

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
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
    .filter(Boolean)
    .map(value => value.split('/').pop() || value)
    .filter((value, idx, arr) => value && arr.indexOf(value) === idx)
    .slice(0, 8)
    .map(value => value.toUpperCase());

  const acceptedLabel = acceptedTokens.slice(0, 6).join(' · ');

  React.useEffect(() => {
    if (!enableClipboard) return;
    const handlePaste = (event: ClipboardEvent) => {
      const pastedFiles = Array.from(event.clipboardData?.files || []);
      if (pastedFiles.length > 0) processFiles(pastedFiles);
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
  });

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

      <span className="upload-dropzone__reticle upload-dropzone__reticle--tl" aria-hidden="true" />
      <span className="upload-dropzone__reticle upload-dropzone__reticle--tr" aria-hidden="true" />
      <span className="upload-dropzone__reticle upload-dropzone__reticle--bl" aria-hidden="true" />
      <span className="upload-dropzone__reticle upload-dropzone__reticle--br" aria-hidden="true" />

      <div className="upload-dropzone__eyebrow">
        <em className="hw-index">/ 01</em>
        <ShieldCheck aria-hidden="true" />
        <span>LOCAL DOCUMENT WORKSPACE</span>
      </div>

      <div className="upload-dropzone__icon">
        <FileUp aria-hidden="true" />
      </div>

      <div className="upload-dropzone__copy">
        <h3>{label}</h3>
        <p>{subLabel}</p>
      </div>

      <div className="upload-dropzone__actions">
        <button type="button" className="button upload-dropzone__primary" onClick={onButtonClick}>
          <HardDrive aria-hidden="true" />
          <span>Choose {multiple ? 'files' : 'file'}</span>
          {!compact && <kbd>Ctrl O</kbd>}
        </button>
        {!compact && enableClipboard && (
          <span className="upload-dropzone__paste-hint">
            <ClipboardPaste aria-hidden="true" />
            <span>or paste</span>
            <kbd>Ctrl V</kbd>
          </span>
        )}
      </div>

      {compact && (
        <div className="upload-dropzone__meta">
          {acceptedLabel ? <span>{acceptedLabel}</span> : null}
          {effectiveMaxSizeMB !== Infinity ? <span>Up to {effectiveMaxSizeMB} MB</span> : null}
          {enableClipboard ? <span><ClipboardPaste aria-hidden="true" /> Paste supported</span> : null}
        </div>
      )}

      <p className="upload-dropzone__privacy">Nothing is uploaded. Processing starts only after you choose a file.</p>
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
        <CursorGrid
          cellSize={56}
          color="#ff4d2e"
          gridColor="#ffffff"
          radius={180}
          falloff="smooth"
          highlight="area"
          gridStyle="lines"
          gridOpacity={0.055}
          maxOpacity={0.28}
          fillOpacity={0.04}
          spotlight={0.22}
          edgeFade={0}
          intro={false}
        />
      </div>

      {error && (
        <div className="upload-error">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
          <div>{error}</div>
        </div>
      )}

      <div className="upload-workbench">
        <div className="upload-workbench__main">{dropzoneEl}</div>

        <aside className="upload-workbench__rail" aria-label="Workspace specifications">
          <div className="upload-workbench__rail-block">
            <div className="upload-workbench__rail-head">
              <span>01 // ENVIRONMENT</span>
              <span className="upload-dropzone__status">
                <i aria-hidden="true" />
                <span>{isTauriDesktop() ? 'NATIVE' : 'LOCAL'}</span>
              </span>
            </div>
            <strong>On-device sandbox</strong>
            <p>Files stay in memory on your machine with zero server uploads or retention.</p>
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

          <div className="upload-workbench__rail-block upload-workbench__rail-grid">
            <div>
              <span>SIZE CAP</span>
              <strong>{effectiveMaxSizeMB !== Infinity ? `${effectiveMaxSizeMB} MB` : 'No limit'}</strong>
            </div>
            <div>
              <span>NETWORK</span>
              <strong>0 B sent</strong>
            </div>
          </div>

          <div className="upload-workbench__rail-block">
            <div className="upload-workbench__rail-head">
              <span>03 // INPUT CONTROLS</span>
            </div>
            <div className="upload-workbench__shortcuts">
              <div><span>Drag &amp; drop</span><kbd>Anywhere</kbd></div>
              <div><span>File picker</span><kbd>Ctrl O</kbd></div>
              {enableClipboard && <div><span>Clipboard</span><kbd>Ctrl V</kbd></div>}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
