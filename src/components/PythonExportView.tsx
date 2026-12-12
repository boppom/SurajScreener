import { useEffect, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import type { PythonSourceFile } from '../types/scanner';

export function PythonExportView() {
  const [files, setFiles] = useState<PythonSourceFile[]>([]);
  const [selectedName, setSelectedName] = useState<string>('scanner.py');
  const [loading, setLoading] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    fetch('/api/python-files')
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        setFiles(data.files || []);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const currentFile = files.find((f) => f.name === selectedName) ?? files[0];

  const handleCopy = async () => {
    if (!currentFile) return;
    await navigator.clipboard.writeText(currentFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = (file: PythonSourceFile) => {
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm p-6">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-2">
          Standalone Python Backend &amp; Streamlit Frontend
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mb-4 max-w-3xl leading-relaxed">
          The live web scanner runs <code className="font-mono text-xs bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 px-1.5 py-0.5 rounded">python/scanner.py</code> directly on the backend. You can also run the standalone Streamlit frontend locally against the exact same Python scanner module:
        </p>
        <div className="bg-slate-900 dark:bg-slate-950 border border-transparent dark:border-slate-800 text-slate-100 rounded-md p-4 font-mono text-xs overflow-x-auto">
          <div>pip install -r python/requirements.txt</div>
          <div className="mt-1 text-slate-300">streamlit run python/streamlit_app.py</div>
        </div>
      </div>

      <div className="border border-slate-300/90 dark:border-slate-700/90 bg-white dark:bg-slate-900 rounded-lg shadow-sm overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-4 bg-slate-50 dark:bg-slate-800/70">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-950/70 rounded-md">
            {files.map((file) => (
              <button
                key={file.name}
                type="button"
                onClick={() => setSelectedName(file.name)}
                className={`px-3 py-1.5 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  currentFile?.name === file.name
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {file.path}
              </button>
            ))}
          </div>

          {currentFile && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-green-700 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy Code'}
              </button>
              <button
                type="button"
                onClick={() => handleDownload(currentFile)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-blue-600 text-white rounded-md hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download {currentFile.name}
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="p-6 text-sm text-slate-500 dark:text-slate-400">Loading Python source files...</div>
        ) : currentFile ? (
          <pre className="p-5 text-xs font-mono text-slate-800 dark:text-slate-200 overflow-x-auto max-h-[560px] leading-relaxed bg-white dark:bg-slate-950/60">
            <code>{currentFile.content}</code>
          </pre>
        ) : (
          <div className="p-6 text-sm text-slate-500 dark:text-slate-400">No Python source files found.</div>
        )}
      </div>
    </div>
  );
}
