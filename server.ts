import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createApp } from './server/app.ts';
import { config } from './server/config.ts';

async function startServer() {
  const app = createApp();
  const httpServer = http.createServer(app);
  let viteClose: (() => Promise<void>) | null = null;

  if (!config.isProd) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          allowedHosts: true,
          hmr: hmrDisabled ? false : { server: httpServer },
          watch: hmrDisabled ? null : {},
        },
        appType: 'spa',
      })
    );

    vitePromise
      .then((vite) => {
        viteClose = () => vite.close();
      })
      .catch((err) => {
        console.error('Failed to initialize Vite dev middleware:', err);
      });

    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  httpServer.on('clientError', (err, socket) => {
    if ((err as NodeJS.ErrnoException).code === 'ECONNRESET' || !socket.writable) {
      return;
    }
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
  });

  const shutdown = () => {
    void (async () => {
      try {
        if (viteClose) await viteClose();
      } catch {
        // Ignore cleanup errors on exit
      }
      httpServer.close(() => process.exit(0));
    })();
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  httpServer.listen(config.port, '0.0.0.0', () => {
    console.log(`The Lost & Found Detective running on http://0.0.0.0:${config.port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
