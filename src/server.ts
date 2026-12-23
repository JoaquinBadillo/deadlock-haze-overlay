import http from 'node:http';
import { ANIMATION_SEQUENCES, isValidAnimation, SUPPORTED_ANIMATIONS } from './lib/animations.js';
import { queueBus } from './lib/queueBus.js';

const PORT = Number(process.env.PORT || 4321);
const HOST = process.env.HOST || '0.0.0.0';
const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, '');

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function sendJson(res: http.ServerResponse, status: number, data: unknown) {
  res.writeHead(status, {
    ...CORS_HEADERS,
    'Content-Type': 'application/json',
  });
  res.end(JSON.stringify(data));
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > 64 * 1024) {
        req.destroy();
        reject(new Error('Request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleAnimate(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  let animation = (url.searchParams.get('animation') || '').trim().toLowerCase();

  if (!animation && req.method === 'POST') {
    const contentType = req.headers['content-type'] || '';
    const raw = await readBody(req);
    if (contentType.includes('application/json')) {
      try {
        const body = JSON.parse(raw || '{}') as { animation?: string };
        animation = (body.animation || '').trim().toLowerCase();
      } catch {
        sendJson(res, 400, { ok: false, error: 'Invalid JSON body' });
        return;
      }
    } else if (contentType.includes('application/x-www-form-urlencoded')) {
      const form = new URLSearchParams(raw);
      animation = (form.get('animation') || '').trim().toLowerCase();
    }
  }

  if (!isValidAnimation(animation)) {
    sendJson(res, 400, {
      ok: false,
      error: `Unsupported animation "${animation}".`,
      supported: SUPPORTED_ANIMATIONS,
    });
    return;
  }

  const { event, clientCount } = queueBus.enqueue(animation);
  sendJson(res, 200, {
    ok: true,
    queued: event.animation,
    id: event.id,
    clients: clientCount,
  });
}

function handleEvents(req: http.IncomingMessage, res: http.ServerResponse) {
  res.writeHead(200, {
    ...CORS_HEADERS,
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });

  const send = (chunk: string) => {
    if (!res.writableEnded) {
      res.write(chunk);
    }
  };

  send(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

  const unsubscribe = queueBus.subscribe((evt) => {
    send(`id: ${evt.id}\nevent: animate\ndata: ${JSON.stringify(evt)}\n\n`);
  });

  const heartbeat = setInterval(() => {
    send(': ping\n\n');
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  let pathname = url.pathname;

  if (BASE_PATH && pathname.startsWith(BASE_PATH)) {
    pathname = pathname.slice(BASE_PATH.length) || '/';
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  if (pathname === '/api/health' && req.method === 'GET') {
    sendJson(res, 200, { ok: true, clients: queueBus.clientCount });
    return;
  }

  if (pathname === '/api/animations' && req.method === 'GET') {
    sendJson(res, 200, {
      supported: SUPPORTED_ANIMATIONS,
      sequences: ANIMATION_SEQUENCES,
    });
    return;
  }

  if (pathname === '/api/events' && req.method === 'GET') {
    handleEvents(req, res);
    return;
  }

  if (pathname === '/api/animate' && (req.method === 'GET' || req.method === 'POST')) {
    try {
      await handleAnimate(req, res, url);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Internal error' });
    }
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Not found' });
});

server.listen(PORT, HOST, () => {
  console.log(`deadlock-overlay API listening on http://${HOST}:${PORT}${BASE_PATH}`);
});
