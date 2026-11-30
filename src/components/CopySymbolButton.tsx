import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface CopySymbolButtonProps {
  text: string;
  label?: string;
  stopPropagation?: boolean;
}

export function CopySymbolButton({
  text,
  label,
  stopPropagation = false,
}: CopySymbolButtonProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent<HTMLButtonElement>) => {
    if (stopPropagation) {
      e.stopPropagation();
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={`Copy ${text}`}
      aria-label={`Copy ${text}`}
      className={`inline-flex items-center gap-1 px-2 py-1 min-h-[26px] rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
        copied
          ? 'border-green-300 text-green-700 bg-green-50'
          : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:border-slate-300 hover:bg-slate-50'
      }`}
    >
      {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
      {label ? <span>{copied ? 'Copied' : label}</span> : copied ? <span>Copied</span> : null}
    </button>
  );
}
