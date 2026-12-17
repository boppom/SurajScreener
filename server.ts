import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolvePort(): number {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const parsed = Number(process.argv[portFlagIdx + 1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const envPort = process.env.PORT;
  const nginxPort = process.env.NGINX_PORT;
  if (envPort && envPort !== nginxPort) {
    const parsed = Number(envPort);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const defaultAppPort = Number(process.env.DEFAULT_APP_PORT || 3000);
  return Number.isFinite(defaultAppPort) && defaultAppPort > 0 ? defaultAppPort : 3000;
}

const PORT = resolvePort();
const isProduction = process.env.NODE_ENV === 'production';
const DATA_DIR = path.join(__dirname, 'data');
const JOURNAL_FILE = path.join(DATA_DIR, 'journal.json');

interface ScanRequestBody {
  mode?: 'bullish' | 'bearish';
  candleSlot?: string;
  universe?: string;
  customSymbols?: string[];
  forceRefresh?: boolean;
  enabledRules?: Record<string, boolean>;
}

export interface JournalRecord {
  id: string;
  createdAt: string;
  tradeDate: string;
  entryTime: string;
  symbol: string;
  optionContract: string;
  optionType: 'CE' | 'PE';
  bias: 'bullish' | 'bearish';
  spotEntry: number | null;
  vwapRef: number | null;
  pivotRef: string;
  optionEntry: number;
  optionFirstLowSl: number | null;
  optionTarget: number | null;
  optionExit: number | null;
  qty: number;
  status: 'OPEN' | 'CLOSED';
  exitReason: string;
  notes: string;
}

function readJournal(): JournalRecord[] {
  try {
    if (!fs.existsSync(JOURNAL_FILE)) return [];
    const raw = fs.readFileSync(JOURNAL_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJournal(entries: JournalRecord[]): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(JOURNAL_FILE, JSON.stringify(entries, null, 2), 'utf8');
}

function runPythonCommand(args: string[], stdinJson?: unknown): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(__dirname, 'python', 'scanner.py');
    const child = spawn('python3', [scriptPath, ...args], {
      cwd: __dirname,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Python scanner timed out after 90 seconds.'));
    }, 90000);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });

    child.on('close', (code) => {
      clearTimeout(timeout);
      if (code !== 0) {
        reject(new Error(stderr.trim() || `Python scanner exited with code ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (err) {
        reject(new Error(`Invalid JSON returned from Python scanner: ${(err as Error).message}`));
      }
    });

    if (stdinJson !== undefined) {
      child.stdin.write(JSON.stringify(stdinJson));
    }
    child.stdin.end();
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, engine: 'python/scanner.py' });
  });

  let sectorsCache: { ts: number; data: unknown } | null = null;
  let sectorsInFlight: Promise<unknown> | null = null;

  app.get('/api/sectors', async (req: Request, res: Response) => {
    try {
      const force = req.query.force === 'true';
      if (!force && sectorsCache && Date.now() - sectorsCache.ts < 30000) {
        res.json(sectorsCache.data);
        return;
      }
      if (!force && sectorsInFlight) {
        const data = await sectorsInFlight;
        res.json(data);
        return;
      }
      const promise = runPythonCommand(['--sectors']);
      sectorsInFlight = promise;
      try {
        const result = await promise;
        sectorsCache = { ts: Date.now(), data: result };
        res.json(result);
      } finally {
        sectorsInFlight = null;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sector rankings fetch failed';
      res.status(500).json({ error: message });
    }
  });

  let indexDivCache: { ts: number; data: unknown } | null = null;
  let indexDivInFlight: Promise<unknown> | null = null;

  app.get('/api/index-divergence', async (req: Request, res: Response) => {
    try {
      const force = req.query.force === 'true';
      const livePoll = req.query.livePoll === 'true';
      if (!force && indexDivCache && Date.now() - indexDivCache.ts < 8000) {
        res.json(indexDivCache.data);
        return;
      }
      if (!force && indexDivInFlight) {
        const data = await indexDivInFlight;
        res.json(data);
        return;
      }
      const args = ['--index-divergence'];
      if (force) {
        args.push('--force');
      } else if (livePoll) {
        args.push('--live-poll');
      }
      const promise = runPythonCommand(args);
      if (!force) {
        indexDivInFlight = promise;
      }
      try {
        const result = await promise;
        indexDivCache = { ts: Date.now(), data: result };
        res.json(result);
      } finally {
        if (!force) {
          indexDivInFlight = null;
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Index divergence fetch failed';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/scan', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as ScanRequestBody;
      const result = await runPythonCommand(['--stdin'], body);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Scan execution failed';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/backtest', async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const result = await runPythonCommand(['--backtest', '--stdin'], body);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Backtest execution failed';
      res.status(500).json({ error: message });
    }
  });

  const entryAlertsCache = new Map<string, { ts: number; data: unknown }>();
  const entryAlertsInFlight = new Map<string, Promise<unknown>>();

  app.post('/api/entry-alerts', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        items?: Array<Record<string, unknown>>;
        symbols?: string[];
        mode?: string;
        signalSlot?: string;
        forceRefresh?: boolean;
        livePoll?: boolean;
      };
      const force = Boolean(body.forceRefresh);
      const cacheKey = crypto
        .createHash('md5')
        .update(
          JSON.stringify({
            items: body.items ?? [],
            symbols: body.symbols ?? [],
            mode: body.mode ?? 'bullish',
            signalSlot: body.signalSlot ?? '09:15',
          })
        )
        .digest('hex');

      if (!force) {
        const cached = entryAlertsCache.get(cacheKey);
        if (cached && Date.now() - cached.ts < 14000) {
          res.json(cached.data);
          return;
        }
        const pending = entryAlertsInFlight.get(cacheKey);
        if (pending) {
          const result = await pending;
          res.json(result);
          return;
        }
      }

      const promise = runPythonCommand(['--entry-alerts', '--stdin'], body);
      if (!force) {
        entryAlertsInFlight.set(cacheKey, promise);
      }
      try {
        const result = await promise;
        entryAlertsCache.set(cacheKey, { ts: Date.now(), data: result });
        res.json(result);
      } finally {
        if (!force) {
          entryAlertsInFlight.delete(cacheKey);
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Batch entry alerts evaluation failed';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/swing-scan', async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const result = await runPythonCommand(['--swing', '--stdin'], body);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Swing scanner execution failed';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/bearish-futures', async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const result = await runPythonCommand(['--bearish-futures', '--stdin'], body);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Bearish futures scanner execution failed';
      res.status(500).json({ error: message });
    }
  });

  const intradayCache = new Map<string, { ts: number; data: unknown }>();
  const intradayInFlight = new Map<string, Promise<unknown>>();

  app.get('/api/intraday/:symbol', async (req: Request, res: Response) => {
    try {
      const rawSymbol = String(req.params.symbol || '').trim().toUpperCase();
      if (!rawSymbol) {
        res.status(400).json({ error: 'Symbol is required' });
        return;
      }
      const mode = req.query.mode === 'bearish' ? 'bearish' : 'bullish';
      const rawSlot = String(req.query.signalSlot || '09:15').trim();
      const validSlots = new Set(['09:15', '10:15', '11:15', '12:15', '13:15', '14:15', '15:15']);
      const signalSlot = validSlots.has(rawSlot) ? rawSlot : '09:15';
      const force = req.query.force === 'true';
      const livePoll = req.query.livePoll === 'true';
      const cacheKey = `${rawSymbol}:${mode}:${signalSlot}`;
      if (!force) {
        const cached = intradayCache.get(cacheKey);
        if (cached && Date.now() - cached.ts < 12000) {
          res.json(cached.data);
          return;
        }
        const pending = intradayInFlight.get(cacheKey);
        if (pending) {
          const result = await pending;
          res.json(result);
          return;
        }
      }
      const args = ['--intraday', rawSymbol, '--mode', mode, '--signal-slot', signalSlot];
      if (force) {
        args.push('--force');
      } else if (livePoll) {
        args.push('--live-poll');
      }
      const promise = runPythonCommand(args);
      if (!force) {
        intradayInFlight.set(cacheKey, promise);
      }
      try {
        const result = await promise;
        intradayCache.set(cacheKey, { ts: Date.now(), data: result });
        res.json(result);
      } finally {
        if (!force) {
          intradayInFlight.delete(cacheKey);
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Intraday VWAP/Pivot fetch failed';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/journal', (_req: Request, res: Response) => {
    res.json({ entries: readJournal() });
  });

  app.post('/api/journal/live-prices', async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const result = await runPythonCommand(['--journal-prices', '--stdin'], body);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Journal live option price fetch failed';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/journal', (req: Request, res: Response) => {
    try {
      const b = req.body || {};
      const symbol = String(b.symbol || '').trim().toUpperCase().replace(/\.NS$/, '');
      const optionContract = String(b.optionContract || '').trim().toUpperCase();
      if (!symbol || !optionContract) {
        res.status(400).json({ error: 'Stock symbol and option contract are required.' });
        return;
      }
      const entryPrice = Number(b.optionEntry);
      const qty = Math.max(1, Number(b.qty) || 1);
      if (!Number.isFinite(entryPrice) || entryPrice <= 0) {
        res.status(400).json({ error: 'Valid option entry price is required.' });
        return;
      }

      const optionExit =
        b.optionExit !== undefined && b.optionExit !== null && b.optionExit !== ''
          ? Number(b.optionExit)
          : null;
      const status: 'OPEN' | 'CLOSED' =
        b.status === 'CLOSED' || optionExit !== null ? 'CLOSED' : 'OPEN';

      const record: JournalRecord = {
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        tradeDate: String(b.tradeDate || new Date().toISOString().slice(0, 10)),
        entryTime: String(b.entryTime || '10:15'),
        symbol,
        optionContract,
        optionType: b.optionType === 'PE' ? 'PE' : 'CE',
        bias: b.bias === 'bearish' ? 'bearish' : 'bullish',
        spotEntry: b.spotEntry !== undefined && b.spotEntry !== null && b.spotEntry !== '' ? Number(b.spotEntry) : null,
        vwapRef: b.vwapRef !== undefined && b.vwapRef !== null && b.vwapRef !== '' ? Number(b.vwapRef) : null,
        pivotRef: String(b.pivotRef || ''),
        optionEntry: entryPrice,
        optionFirstLowSl:
          b.optionFirstLowSl !== undefined && b.optionFirstLowSl !== null && b.optionFirstLowSl !== ''
            ? Number(b.optionFirstLowSl)
            : null,
        optionTarget:
          b.optionTarget !== undefined && b.optionTarget !== null && b.optionTarget !== ''
            ? Number(b.optionTarget)
            : null,
        optionExit,
        qty,
        status,
        exitReason: String(b.exitReason || ''),
        notes: String(b.notes || ''),
      };

      const entries = [record, ...readJournal()];
      writeJournal(entries);
      res.status(201).json({ entry: record, entries });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save trade';
      res.status(500).json({ error: message });
    }
  });

  app.put('/api/journal/:id', (req: Request, res: Response) => {
    try {
      const id = String(req.params.id || '');
      const entries = readJournal();
      const idx = entries.findIndex((e) => e.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'Journal entry not found' });
        return;
      }
      const b = req.body || {};
      const existing = entries[idx];
      const nextExit =
        b.optionExit !== undefined
          ? b.optionExit === null || b.optionExit === ''
            ? null
            : Number(b.optionExit)
          : existing.optionExit;
      const updated: JournalRecord = {
        ...existing,
        optionExit: nextExit,
        status: b.status === 'OPEN' || b.status === 'CLOSED' ? b.status : nextExit !== null ? 'CLOSED' : existing.status,
        exitReason: b.exitReason !== undefined ? String(b.exitReason) : existing.exitReason,
        notes: b.notes !== undefined ? String(b.notes) : existing.notes,
      };
      entries[idx] = updated;
      writeJournal(entries);
      res.json({ entry: updated, entries });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update trade';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/journal/:id', (req: Request, res: Response) => {
    try {
      const id = String(req.params.id || '');
      const entries = readJournal().filter((e) => e.id !== id);
      writeJournal(entries);
      res.json({ entries });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to delete trade';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/python-files', (_req: Request, res: Response) => {
    try {
      const files = ['scanner.py', 'streamlit_app.py', 'requirements.txt'].map((name) => {
        const fullPath = path.join(__dirname, 'python', name);
        return {
          name,
          path: `python/${name}`,
          content: fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : '',
        };
      });
      res.json({ files });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load Python files';
      res.status(500).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);

  let viteServer: { close: () => Promise<void> } | null = null;

  if (!isProduction) {
    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          hmr: process.env.DISABLE_HMR === 'true' ? false : true,
          ws: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        },
        appType: 'spa',
      }).then((server) => {
        viteServer = server;
        return server;
      })
    );

    app.use(async (req: Request, res: Response, next: NextFunction) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`NSE Futures Scanner server listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    httpServer.close(() => {
      if (viteServer) {
        void viteServer.close().finally(() => process.exit(0));
      } else {
        process.exit(0);
      }
    });
    setTimeout(() => process.exit(0), 1500).unref();
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
