import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { verifyManifestIntegrity } from './scripts/verify-manifest.mjs';

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname;

function loadEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
}

loadEnv();

const PORT = Number(process.env.PORT || 3080);
const TIMEOUT_MS = Math.min(120000, Math.max(5000, Number(process.env.FRESH_RUN_TIMEOUT_MS || 60000)));
const API_VERSION = process.env.AZURE_SPEECH_API_VERSION || '2025-10-15';

let freshRunInFlight = false;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readJsonFile(relPath) {
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) return null;
  return JSON.parse(fs.readFileSync(full, 'utf8'));
}

function serveStaticFile(req, res, filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  const stat = fs.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const range = req.headers.range;

  if (range) {
    const match = range.match(/bytes=(\d*)-(\d*)/);
    if (!match) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
    if (start > end || start >= stat.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      'Content-Type': contentType,
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-cache'
  });
  fs.createReadStream(filePath).pipe(res);
}

function isFreshRunConfigured() {
  const hasKey = Boolean((process.env.AZURE_SPEECH_KEY || '').trim());
  const isEntra = (process.env.AZURE_SPEECH_AUTH_MODE || '').trim().toLowerCase() === 'entra';
  return Boolean((hasKey || isEntra) && buildTranscribeUrl());
}

async function getSpeechAuthHeaders() {
  const key = (process.env.AZURE_SPEECH_KEY || '').trim();
  if (key) return { 'Ocp-Apim-Subscription-Key': key };
  if ((process.env.AZURE_SPEECH_AUTH_MODE || '').trim().toLowerCase() === 'entra') {
    const azCmd = process.platform === 'win32' ? 'az.cmd' : 'az';
    const { stdout } = await execFileAsync(
      azCmd,
      ['account', 'get-access-token', '--scope', 'https://cognitiveservices.azure.com/.default', '--query', 'accessToken', '-o', 'tsv'],
      { timeout: 15000, shell: process.platform === 'win32' }
    );
    const token = stdout.trim();
    if (!token) throw new Error('Failed to acquire Microsoft Entra ID token.');
    return { Authorization: `Bearer ${token}` };
  }
  return null;
}

function buildTranscribeUrl() {
  const rawEndpoint = (process.env.AZURE_SPEECH_ENDPOINT || '').trim().replace(/\/+$/, '');
  const region = (process.env.AZURE_SPEECH_REGION || '').trim();
  const base = rawEndpoint || (region ? `https://${region}.api.cognitive.microsoft.com` : '');
  if (!base) return null;
  return `${base}/speechtotext/transcriptions:transcribe?api-version=${encodeURIComponent(API_VERSION)}`;
}

async function readBoundedBody(req, maxBytes = 2048) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Request body too large. This endpoint accepts only the bundled demo audio.'), { status: 400 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleFreshTranscribe(req, res) {
  // Reject uploads, URLs, or custom file paths — bundled demo audio ONLY
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (contentType.includes('multipart/form-data') || contentType.includes('audio/') || contentType.includes('application/octet-stream')) {
    return sendJson(res, 400, {
      error: 'bundled_asset_only',
      message: 'This endpoint only transcribes the bundled demo soundtrack. Arbitrary uploads, URLs, or file paths are not accepted.'
    });
  }

  let rawBody = '';
  try {
    rawBody = await readBoundedBody(req, 2048);
  } catch (err) {
    return sendJson(res, err.status || 400, {
      error: 'invalid_request',
      message: err.message
    });
  }

  if (rawBody.trim()) {
    try {
      const parsed = JSON.parse(rawBody);
      const forbiddenKeys = ['url', 'audioUrl', 'file', 'filePath', 'path', 'audio', 'script', 'phrases', 'phraseList'];
      if (parsed && typeof parsed === 'object' && forbiddenKeys.some((k) => k in parsed)) {
        return sendJson(res, 400, {
          error: 'bundled_asset_only',
          message: 'Custom audio paths, URLs, scripts, or phrase hints are rejected. The runner uses only the bundled soundtrack.'
        });
      }
    } catch {
      return sendJson(res, 400, {
        error: 'invalid_json',
        message: 'Invalid JSON request body.'
      });
    }
  }

  if (freshRunInFlight) {
    return sendJson(res, 409, {
      error: 'in_flight',
      message: 'A fresh Azure Speech transcription request is already in progress. Duplicate submissions are blocked.'
    });
  }

  const url = buildTranscribeUrl();
  if (!isFreshRunConfigured() || !url) {
    return sendJson(res, 503, {
      error: 'not_configured',
      message:
        'Azure Speech credentials are not configured on the server (set AZURE_SPEECH_KEY or AZURE_SPEECH_AUTH_MODE=entra plus AZURE_SPEECH_ENDPOINT/AZURE_SPEECH_REGION in .env). Recorded playback remains available.'
    });
  }

  let authHeaders;
  try {
    authHeaders = await getSpeechAuthHeaders();
  } catch (err) {
    return sendJson(res, 503, {
      error: 'auth_error',
      message: `Unable to acquire Azure Speech authentication token: ${err.message}. Recorded playback remains available.`
    });
  }

  const audioPath = path.join(ROOT, 'media', 'extracted-soundtrack.wav');
  if (!fs.existsSync(audioPath)) {
    return sendJson(res, 500, {
      error: 'missing_bundled_audio',
      message: 'Bundled soundtrack media/extracted-soundtrack.wav is missing on disk.'
    });
  }

  freshRunInFlight = true;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    // Strictly blind: read ONLY the bundled WAV bytes and send ONLY MAI-Transcribe-2 + diarization=true
    const audioBytes = fs.readFileSync(audioPath);
    const submittedAudioSha256 = crypto.createHash('sha256').update(audioBytes).digest('hex');

    const definition = {
      enhancedMode: {
        enabled: true,
        model: 'MAI-Transcribe-2'
      },
      diarization: {
        enabled: true
      }
    };

    const form = new FormData();
    form.append('audio', new Blob([audioBytes], { type: 'audio/wav' }), 'extracted-soundtrack.wav');
    form.append('definition', JSON.stringify(definition));

    const azureRes = await fetch(url, {
      method: 'POST',
      headers: {
        ...authHeaders
      },
      body: form,
      signal: controller.signal
    });

    const responseText = await azureRes.text();
    if (!azureRes.ok) {
      return sendJson(res, 502, {
        error: 'azure_service_error',
        upstreamStatus: azureRes.status,
        message: `Azure Speech Fast Transcription returned HTTP ${azureRes.status}. Recorded playback was not substituted.`,
        detail: responseText.slice(0, 600)
      });
    }

    const rawResponse = JSON.parse(responseText);
    return sendJson(res, 200, {
      runType: 'fresh',
      capturedAt: new Date().toISOString(),
      model: 'MAI-Transcribe-2',
      enhancedModeEnabled: true,
      diarizationEnabled: true,
      apiVersion: API_VERSION,
      submittedAudioSha256,
      rawResponse
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      return sendJson(res, 504, {
        error: 'timeout',
        message: `Azure Speech request timed out after ${Math.round(TIMEOUT_MS / 1000)}s. Recorded playback was not substituted.`
      });
    }
    return sendJson(res, 502, {
      error: 'network_error',
      message: `Fresh transcription request failed: ${err.message}. Recorded playback was not substituted.`
    });
  } finally {
    clearTimeout(timer);
    freshRunInFlight = false;
  }
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = decodeURIComponent(parsedUrl.pathname);

  if (req.method === 'GET' && pathname === '/api/bundle') {
    try {
      const manifest = readJsonFile('evidence/manifest.json');
      const script = readJsonFile('evidence/script.json');
      const humanReference = readJsonFile('evidence/human-reference.json');
      const captureOff = readJsonFile('evidence/capture-diarization-off.json');
      const captureOn = readJsonFile('evidence/capture-diarization-on.json');
      const integrity = verifyManifestIntegrity(ROOT);

      return sendJson(res, 200, {
        manifest,
        integrity,
        freshRunConfigured: isFreshRunConfigured(),
        freshRunInFlight,
        script,
        humanReference,
        captures: {
          diarizationOff: captureOff,
          diarizationOn: captureOn
        }
      });
    } catch (err) {
      return sendJson(res, 500, { error: 'bundle_load_failed', message: err.message });
    }
  }

  if (req.method === 'POST' && pathname === '/api/transcribe-fresh') {
    return handleFreshTranscribe(req, res);
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method not allowed');
    return;
  }

  // Safe static routing: /media/*, /evidence/*, and /public/*
  let targetPath;
  if (pathname.startsWith('/media/')) {
    targetPath = path.resolve(ROOT, pathname.slice(1));
    if (!targetPath.startsWith(path.join(ROOT, 'media'))) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
  } else if (pathname.startsWith('/evidence/')) {
    targetPath = path.resolve(ROOT, pathname.slice(1));
    if (!targetPath.startsWith(path.join(ROOT, 'evidence'))) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
  } else {
    const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
    targetPath = path.resolve(ROOT, 'public', rel);
    if (!targetPath.startsWith(path.join(ROOT, 'public'))) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
  }

  return serveStaticFile(req, res, targetPath);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`The Great Holiday Dig-Out running at http://127.0.0.1:${PORT}`);
});
