import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import express, { type Request, type Response } from 'express';

interface PendingReq {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

class PythonBridge {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private pending = new Map<number, PendingReq>();
  private seq = 0;
  private readyPromise: Promise<void> | null = null;

  constructor() {
    this.start();
  }

  private start(): void {
    this.readyPromise = new Promise<void>((resolveReady, rejectReady) => {
      const isWindows = process.platform === 'win32';
      const pythonCommand = process.env.PYTHON_BIN || (isWindows ? 'py' : 'python3');
      const pythonPrefixArgs = !process.env.PYTHON_BIN && isWindows ? ['-3'] : [];
      const child = spawn(pythonCommand, [...pythonPrefixArgs, '-u', '-m', 'nirvaha.bridge'], {
        cwd: process.cwd(),
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      this.proc = child;

      let resolved = false;
      const rl = readline.createInterface({ input: child.stdout });

      rl.on('line', (line: string) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        try {
          const msg = JSON.parse(trimmed) as {
            ready?: boolean;
            req_id?: number;
            ok?: boolean;
            data?: unknown;
            error?: string;
          };
          if (msg.ready && !resolved) {
            resolved = true;
            resolveReady();
            return;
          }
          if (typeof msg.req_id === 'number') {
            const entry = this.pending.get(msg.req_id);
            if (entry) {
              clearTimeout(entry.timer);
              this.pending.delete(msg.req_id);
              if (msg.ok) {
                entry.resolve(msg.data);
              } else {
                entry.reject(new Error(msg.error || 'Python worker error'));
              }
            }
          }
        } catch (err) {
          console.error('[python-bridge] parse error:', err);
        }
      });

      child.stderr.on('data', (chunk: Buffer) => {
        console.error('[python-bridge stderr]', chunk.toString());
      });

      child.on('error', (err) => {
        console.error('[python-bridge] failed to spawn Python worker:', err);
        this.proc = null;
        for (const entry of this.pending.values()) {
          clearTimeout(entry.timer);
          entry.reject(err);
        }
        this.pending.clear();
        if (!resolved) {
          resolved = true;
          rejectReady(err);
        }
      });

      child.on('exit', (code) => {
        console.error(`[python-bridge] exited with code ${code}`);
        for (const entry of this.pending.values()) {
          clearTimeout(entry.timer);
          entry.reject(new Error('Python bridge restarted'));
        }
        this.pending.clear();
        this.proc = null;
        if (!resolved) {
          resolved = true;
          rejectReady(new Error(`Python bridge failed to start (code ${code})`));
        }
      });
    });
  }

  async call(cmd: string, args: Record<string, unknown> = {}, timeoutMs = 25000): Promise<unknown> {
    if (!this.proc || !this.readyPromise) {
      this.start();
    }
    await this.readyPromise;
    if (!this.proc) {
      throw new Error('Python worker unavailable');
    }

    const reqId = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new Error(`Python bridge timeout on command "${cmd}"`));
      }, timeoutMs);

      this.pending.set(reqId, { resolve, reject, timer });
      const line = JSON.stringify({ req_id: reqId, cmd, args }) + '\n';
      this.proc?.stdin.write(line);
    });
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  const bridge = new PythonBridge();

  app.get('/api/health', async (_req: Request, res: Response) => {
    try {
      await bridge.call('state', {}, 5000);
      res.json({ ok: true, engine: 'nirvaha-python', python_worker: 'ready' });
    } catch (err) {
      res.status(503).json({
        ok: false,
        engine: 'nirvaha-python',
        python_worker: 'unavailable',
        error: (err as Error).message,
      });
    }
  });

  app.get('/api/state', async (_req: Request, res: Response) => {
    try {
      const data = await bridge.call('state');
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/scenarios', async (_req: Request, res: Response) => {
    try {
      const data = await bridge.call('scenarios');
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/regions', async (_req: Request, res: Response) => {
    try {
      const data = await bridge.call('regions');
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/configure', async (req: Request, res: Response) => {
    try {
      const data = await bridge.call('configure_twin', req.body || {});
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/import-geojson', async (req: Request, res: Response) => {
    try {
      const data = await bridge.call('import_geojson', req.body || {});
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/step', async (req: Request, res: Response) => {
    try {
      const steps = typeof req.body?.steps === 'number' ? req.body.steps : 2;
      const data = await bridge.call('step', { steps });
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/reset', async (req: Request, res: Response) => {
    try {
      const data = await bridge.call('reset', req.body || {});
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/mode', async (req: Request, res: Response) => {
    try {
      const data = await bridge.call('set_mode', { mode: req.body?.mode });
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/density', async (req: Request, res: Response) => {
    try {
      const data = await bridge.call('set_density', { density_scale: req.body?.density_scale });
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/weather', async (req: Request, res: Response) => {
    try {
      const data = await bridge.call('set_weather', { weather: req.body?.weather });
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/fault', async (req: Request, res: Response) => {
    try {
      const data = await bridge.call('set_fault', req.body || {});
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/emergency', async (req: Request, res: Response) => {
    try {
      const data = await bridge.call('dispatch_emergency', req.body || {});
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/incident', async (req: Request, res: Response) => {
    try {
      const data = await bridge.call('set_incident', req.body || {});
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/vision', async (req: Request, res: Response) => {
    try {
      const intersection_id = typeof req.query.intersection_id === 'string' ? req.query.intersection_id : 'I1';
      const data = await bridge.call('vision', { intersection_id });
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/perception/provider', async (req: Request, res: Response) => {
    try {
      const data = await bridge.call('set_perception_provider', req.body || {});
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/compare', async (req: Request, res: Response) => {
    try {
      const data = await bridge.call('compare', req.body || {}, 45000);
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/compare/csv', async (req: Request, res: Response) => {
    try {
      const data = (await bridge.call('export_benchmark_csv', req.body || {}, 45000)) as {
        csv: string;
        filename: string;
      };
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${data.filename}"`);
      res.send(data.csv);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  const handleZipDownload = (_req: Request, res: Response) => {
    const zipPath = path.resolve(process.cwd(), 'nirvaha_platform.zip');
    if (!fs.existsSync(zipPath)) {
      res.status(404).json({ error: 'Archive nirvaha_platform.zip not found' });
      return;
    }
    res.download(zipPath, 'nirvaha_platform.zip');
  };

  app.get('/api/download-zip', handleZipDownload);
  app.get('/nirvaha_platform.zip', handleZipDownload);

  const distPath = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distPath);

  if (isProd) {
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number.parseInt(process.env.PORT || '3000', 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT value: ${process.env.PORT}`);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`NIRVĀHA Control Center listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server error:', err);
  process.exit(1);
});
