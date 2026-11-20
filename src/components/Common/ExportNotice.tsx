import React from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import SwipeToast from '../SwipeToast';

interface ExportNoticeProps {
  fileName: string;
  onDismiss: () => void;
  actionLabel?: string;
  onAction?: () => void;
}

export const ExportNotice: React.FC<ExportNoticeProps> = ({ fileName, onDismiss, actionLabel, onAction }) => {
  const notice = (
    <div className="fixed top-4 right-4 z-[9999] pointer-events-auto">
      <SwipeToast
        open={true}
        title="Export complete"
        description={fileName}
        icon={
          <div className="w-5 h-5 rounded-full border border-emerald-400/80 flex items-center justify-center text-emerald-400">
            <Check className="w-3 h-3 stroke-[3]" />
          </div>
        }
        actionLabel={actionLabel}
        onAction={onAction}
        onClose={() => onDismiss()}
        background="#181918"
        color="#ffffff"
        fuseColor="#f59e0b"
        fuse="bottom"
        radius={12}
        width={340}
        duration={4500}
        closeButton={false}
        className="shadow-2xl border border-white/10 font-sans"
      />
    </div>
  );

  return typeof document === 'undefined' ? notice : createPortal(notice, document.body);
};
