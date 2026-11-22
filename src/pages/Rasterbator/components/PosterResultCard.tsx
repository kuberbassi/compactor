import React, { useEffect } from 'react';
import { Button } from '../../../components/ui/button';
import { CheckCircle2, Printer as PrinterIcon, RefreshCw, ShieldCheck } from 'lucide-react';
import { ResultDownloadButton } from '../../../components/Common/ResultDownloadButton';
import { notifyExportSuccess } from '../../../components/Common/ExportToastHost';
import CallChip from '../../../components/CallChip';
import AnimatedContent from '../../../components/AnimatedContent';
import { WarmTooltip, WarmTooltipGroup } from '../../../components/WarmTooltip';

export interface PosterResultCardProps {
  resultUrl: string;
  resultName: string;
  columns: number;
  rows: number;
  pageSize: string;
  posterMeterW: string;
  posterMeterH: string;
  onReset: () => void;
}

export const PosterResultCard: React.FC<PosterResultCardProps> = ({
  resultUrl,
  resultName,
  columns,
  rows,
  pageSize,
  posterMeterW,
  posterMeterH,
  onReset,
}) => {
  useEffect(() => {
    notifyExportSuccess('Poster PDF ready', `${columns * rows} ${pageSize} sheets compiled.`);
  }, [columns, rows, pageSize]);

  return (
    <div className="result-workbench-wrap">
      <AnimatedContent distance={14} duration={0.28} ease="power2.out" trigger="mount" animateOpacity>
        <section className="result-workbench-card">
          <div className="result-workbench-card__topbar">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="result-workbench-card__kicker">00 // EXPORT COMPLETE</span>
              <CallChip
                icon="file"
                name="poster"
                argument={`${columns * rows} ${pageSize} sheets`}
                status="done"
                size={24}
                radius={0}
                surfaceColor="#151615"
                doneColor="#2ce583"
                className="font-mono text-[11px]"
              />
            </div>
            <span className="result-workbench-card__local">
              <ShieldCheck className="w-3.5 h-3.5 text-[#2ce583]" aria-hidden="true" />
              0 B UPLOADED · LOCAL
            </span>
          </div>

          <header className="result-workbench-card__header">
            <div className="result-workbench-card__badge">
              <CheckCircle2 className="w-5 h-5 text-[#2ce583]" aria-hidden="true" />
            </div>
            <div>
              <h2>Poster Package Ready</h2>
              <p>Multi-page vector PDF compiled with precision crop guides.</p>
            </div>
          </header>

          <dl className="result-workbench-card__metrics">
            <div><dt>GRID</dt><dd>{columns} × {rows}</dd></div>
            <div><dt>SHEETS</dt><dd>{columns * rows} {pageSize}</dd></div>
            <div><dt>DIMENSIONS</dt><dd className="is-accent">{posterMeterW}m × {posterMeterH}m</dd></div>
          </dl>

          <div className="result-workbench-card__filebar">
            <div className="flex items-center gap-3 min-w-0">
              <PrinterIcon className="w-5 h-5 text-zinc-400 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <strong title={resultName}>{resultName}</strong>
                <span>{columns * rows} {pageSize} sheets · Vector PDF</span>
              </div>
            </div>
            <WarmTooltipGroup delay={220} warmWindow={500}>
              <div className="flex items-center gap-2 flex-wrap">
                <WarmTooltip content="Create a new tiled poster" side="top" size="sm" radius={0} surfaceColor="#1b1c1b" inkColor="#ececed">
                  <Button variant="outline" onClick={onReset} className="result-workbench-card__btn-secondary">
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Create Another
                  </Button>
                </WarmTooltip>
                <ResultDownloadButton result={{ url: resultUrl, name: resultName }} className="result-workbench-card__btn-primary">
                  Download Poster PDF
                </ResultDownloadButton>
              </div>
            </WarmTooltipGroup>
          </div>
        </section>
      </AnimatedContent>
    </div>
  );
};
