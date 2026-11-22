import { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import SwipeToast from '../SwipeToast';

export interface ExportToastDetail {
  id: number;
  title: string;
  description?: string;
}

const EXPORT_TOAST_EVENT = 'compactor:export-toast';

export function notifyExportSuccess(title: string, description = 'Export completed locally on this device.') {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<ExportToastDetail>(EXPORT_TOAST_EVENT, {
      detail: {
        id: Date.now() + Math.random(),
        title,
        description,
      },
    })
  );
}

export function ExportToastHost() {
  const [toast, setToast] = useState<ExportToastDetail | null>(null);

  useEffect(() => {
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<ExportToastDetail>).detail;
      if (detail?.title) setToast(detail);
    };
    window.addEventListener(EXPORT_TOAST_EVENT, onToast);
    return () => window.removeEventListener(EXPORT_TOAST_EVENT, onToast);
  }, []);

  if (!toast) return null;

  return (
    <div className="fixed bottom-5 right-5 z-[10000] pointer-events-auto">
      <SwipeToast
        key={toast.id}
        open
        title={toast.title}
        description={toast.description}
        icon={<CheckCircle2 className="w-4 h-4 text-[#2ce583]" aria-hidden="true" />}
        background="#1b1c1b"
        color="#ececed"
        fuseColor="#2ce583"
        radius={0}
        duration={4200}
        onClose={() => setToast(null)}
        className="border border-white/15 font-mono shadow-2xl"
      />
    </div>
  );
}
