import http from 'node:http';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

loadEnv(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const TOKEN = process.env.HEALTH_INGEST_TOKEN || '';
const DATA_DIR = path.resolve(__dirname, process.env.DATA_DIR || './data');
const LOG_JSON = process.env.LOG_JSON !== '0';
const MAX_BODY_BYTES = Math.max(1024 * 1024, Number(process.env.MAX_BODY_MB || 10) * 1024 * 1024);
const ALLOW_BEARER = process.env.ALLOW_BEARER !== '0';

if (!TOKEN) {
  console.error('Missing HEALTH_INGEST_TOKEN in .env');
  process.exit(1);
}

await fs.mkdir(DATA_DIR, { recursive: true });

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'GET' && url.pathname === '/healthz') {
      return sendJson(res, 200, { ok: true, service: 'health-ingest' });
    }

    if (req.method !== 'POST') {
      return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
    }

    if (!['/ingest/metrics', '/ingest/workouts', '/ingest/generic'].includes(url.pathname)) {
      return sendJson(res, 404, { ok: false, error: 'not_found' });
    }

    if (!isAuthorized(req)) {
      return sendJson(res, 401, { ok: false, error: 'unauthorized' });
    }

    const bodyBuffer = await readBody(req, MAX_BODY_BYTES);
    const contentType = String(req.headers['content-type'] || '');
    const receivedAt = new Date().toISOString();
    const requestId = req.headers['session-id'] || crypto.randomUUID();
    const kind = url.pathname.split('/').pop();

    let parsed = null;
    if (contentType.includes('application/json') || bodyLooksLikeJson(bodyBuffer)) {
      try {
        parsed = JSON.parse(bodyBuffer.toString('utf8'));
      } catch {
        // Keep raw body if parsing fails.
      }
    }

    const stamp = new Date();
    const yyyy = String(stamp.getUTCFullYear());
    const mm = String(stamp.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(stamp.getUTCDate()).padStart(2, '0');
    const dir = path.join(DATA_DIR, 'raw', yyyy, mm, dd, kind);
    await fs.mkdir(dir, { recursive: true });

    const safeId = String(requestId).replace(/[^a-zA-Z0-9._-]/g, '_');
    const ts = stamp.toISOString().replace(/[:.]/g, '-');
    const ext = parsed ? 'json' : 'bin';
    const rawPath = path.join(dir, `${ts}__${safeId}.${ext}`);

    if (parsed) {
      await fs.writeFile(rawPath, JSON.stringify(parsed, null, 2));
    } else {
      await fs.writeFile(rawPath, bodyBuffer);
    }

    const event = {
      receivedAt,
      kind,
      path: rawPath,
      contentType,
      bytes: bodyBuffer.length,
      automationName: req.headers['automation-name'] || null,
      automationId: req.headers['automation-id'] || null,
      aggregation: req.headers['automation-aggregation'] || null,
      period: req.headers['automation-period'] || null,
      sessionId: req.headers['session-id'] || null,
      userAgent: req.headers['user-agent'] || null,
      remoteAddress: req.socket.remoteAddress || null,
      parsed: Boolean(parsed),
      summary: buildSummary(parsed),
    };

    await appendLine(path.join(DATA_DIR, 'events.ndjson'), JSON.stringify(event));
    if (LOG_JSON) console.log(JSON.stringify({ level: 'info', msg: 'ingested', ...event }));

    return sendJson(res, 202, {
      ok: true,
      stored: true,
      requestId,
      kind,
      bytes: bodyBuffer.length,
      parsed: Boolean(parsed),
    });
  } catch (error) {
    console.error(error);
    return sendJson(res, 500, { ok: false, error: 'internal_error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(JSON.stringify({ level: 'info', msg: 'listening', host: HOST, port: PORT, dataDir: DATA_DIR }));
});

function sendJson(res, status, obj) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function bodyLooksLikeJson(buf) {
  const s = buf.toString('utf8', 0, Math.min(buf.length, 100)).trim();
  return s.startsWith('{') || s.startsWith('[');
}

function isAuthorized(req) {
  const apiKey = req.headers['x-api-key'];
  if (apiKey && apiKey === TOKEN) return true;

  if (ALLOW_BEARER) {
    const auth = req.headers.authorization || '';
    if (auth.startsWith('Bearer ') && auth.slice(7) === TOKEN) return true;
  }

  return false;
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('body_too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function appendLine(file, line) {
  await fs.appendFile(file, line + '\n');
}

function buildSummary(parsed) {
  if (!parsed) return null;
  if (Array.isArray(parsed)) return { type: 'array', length: parsed.length };
  if (typeof parsed !== 'object') return { type: typeof parsed };

  const keys = Object.keys(parsed).slice(0, 20);
  const summary = { type: 'object', keys };

  for (const candidate of ['data', 'metrics', 'workouts', 'items', 'results']) {
    if (Array.isArray(parsed[candidate])) {
      summary[candidate] = parsed[candidate].length;
    }
  }

  return summary;
}

function loadEnv(envPath) {
  try {
    const raw = fsSync.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      if (!line || /^\s*#/.test(line)) continue;
      const idx = line.indexOf('=');
      if (idx === -1) continue;
      const key = line.slice(0, idx).trim();
      const value = line.slice(idx + 1).trim();
      if (!(key in process.env)) process.env[key] = value;
    }
  } catch {}
}
