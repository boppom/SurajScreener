import { BellRing, ChevronRight, Volume2, X } from 'lucide-react';
import { CopySymbolButton } from './CopySymbolButton';

export interface AlertPopupRow {
  id: string;
  symbol: string;
  strikeLabel: string;
  copyText?: string;
  triggerText: string;
  entryPrice?: string;
  slPrice?: string;
  sectorLabel?: string;
  onOpen?: () => void;
}

export interface AlertPopupItem {
  id: string;
  title: string;
  sourceLabel: string;
  detail: string;
  rows?: AlertPopupRow[];
  extraCount?: number;
  time: string;
  tone: 'bullish' | 'bearish' | 'neutral';
  actionLabel?: string;
  onAction?: () => void;
  onReplaySound?: () => void;
}

interface AlertNotificationPopupProps {
  popups: AlertPopupItem[];
  onDismiss: (id: string) => void;
}

export function AlertNotificationPopup({
  popups,
  onDismiss,
}: AlertNotificationPopupProps) {
  if (popups.length === 0) return null;

  return (
    <div
      className="fixed bottom-[74px] left-2.5 right-2.5 sm:left-auto sm:right-4 sm:bottom-4 z-50 w-auto sm:w-[420px] max-h-[68vh] sm:max-h-[75vh] overflow-y-auto space-y-2.5 pointer-events-none"
      role="region"
      aria-label="Live scanner alert notifications"
    >
      {popups.map((popup) => {
        const borderTone =
          popup.tone === 'bullish'
            ? 'border-green-300 dark:border-emerald-700/80'
            : popup.tone === 'bearish'
            ? 'border-red-300 dark:border-red-800/80'
            : 'border-blue-300 dark:border-blue-800/80';
        const labelTone =
          popup.tone === 'bullish'
            ? 'text-green-700 dark:text-emerald-400'
            : popup.tone === 'bearish'
            ? 'text-red-700 dark:text-red-400'
            : 'text-blue-700 dark:text-blue-400';

        const hasRows = Boolean(popup.rows && popup.rows.length > 0);

        return (
          <div
            key={popup.id}
            role="alert"
            className={`pointer-events-auto bg-white dark:bg-slate-900 border ${borderTone} rounded-2xl sm:rounded-lg shadow-lg p-3 sm:p-3.5 space-y-2.5`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <BellRing className={`w-3.5 h-3.5 shrink-0 ${labelTone}`} />
                  <span className={`font-semibold truncate ${labelTone}`}>
                    {popup.sourceLabel}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums shrink-0">{popup.time}</span>
                </div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5 leading-snug">
                  {popup.title}
                </h4>
              </div>

              <button
                type="button"
                onClick={() => onDismiss(popup.id)}
                aria-label="Dismiss notification"
                className="p-2 min-h-[44px] min-w-[44px] -mt-1 -mr-1 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {hasRows ? (
              <div className="space-y-1.5 max-h-48 sm:max-h-64 overflow-y-auto pr-0.5">
                {popup.rows!.map((row) => (
                  <div
                    key={row.id}
                    onClick={() => {
                      if (row.onOpen) {
                        row.onOpen();
                        onDismiss(popup.id);
                      }
                    }}
                    className={`rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 px-2.5 py-2 space-y-1 ${
                      row.onOpen ? 'hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-bold font-mono text-slate-900 dark:text-slate-100 break-words">
                          {row.strikeLabel}
                        </span>
                        {row.copyText && (
                          <CopySymbolButton text={row.copyText} stopPropagation />
                        )}
                      </div>

                      {(row.entryPrice || row.slPrice) && (
                        <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums shrink-0">
                          {row.entryPrice && (
                            <span className="font-semibold text-blue-700 dark:text-blue-400">
                              {row.entryPrice}
                            </span>
                          )}
                          {row.slPrice && (
                            <span className="font-semibold text-red-700 dark:text-red-400">
                              {row.slPrice}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <span className="text-slate-700 dark:text-slate-300 font-medium">
                        {row.triggerText}
                      </span>
                      {row.sectorLabel && (
                        <span
                          className={`font-bold ${
                            popup.tone === 'bullish'
                              ? 'text-green-700 dark:text-emerald-400'
                              : popup.tone === 'bearish'
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {row.sectorLabel}
                        </span>
                      )}
                    </div>
                  </div>
                ))}

                {popup.extraCount && popup.extraCount > 0 ? (
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 px-0.5">
                    +{popup.extraCount} more ready stock{popup.extraCount > 1 ? 's' : ''}
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed break-words">
                {popup.detail}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                Shown once today
              </span>

              <div className="flex items-center gap-1.5 shrink-0">
                {popup.onReplaySound && (
                  <button
                    type="button"
                    onClick={popup.onReplaySound}
                    className="inline-flex items-center gap-1 px-3 py-2 min-h-[44px] text-[11px] font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    Sound
                  </button>
                )}
                {popup.onAction && popup.actionLabel && (
                  <button
                    type="button"
                    onClick={() => {
                      popup.onAction?.();
                      onDismiss(popup.id);
                    }}
                    className="inline-flex items-center gap-1 px-3.5 py-2 min-h-[44px] text-[11px] font-semibold bg-slate-900 dark:bg-blue-600 text-white rounded hover:bg-slate-800 dark:hover:bg-blue-500 cursor-pointer"
                  >
                    {popup.actionLabel}
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
