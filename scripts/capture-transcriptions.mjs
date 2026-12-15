/**
 * Stage 3 Blind Transcription Capture Script (MAI-Transcribe-2 via Azure Speech Fast Transcription)
 *
 * BLINDNESS GUARANTEE:
 * This script reads ONLY media/extracted-soundtrack.wav and API settings.
 * It never reads script.json, human-reference.json, captions.vtt, cast names, voice IDs, or phrase hints.
 * It submits the EXACT same audio bytes to Run A (diarization=false) and Run B (diarization=true),
 * preserves the raw returned JSON unmodified, and records SHA-256 hashes in evidence/manifest.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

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

function getSpeechAuthHeaders() {
  const key = (process.env.AZURE_SPEECH_KEY || '').trim();
  if (key) return { 'Ocp-Apim-Subscription-Key': key };
  if ((process.env.AZURE_SPEECH_AUTH_MODE || '').trim().toLowerCase() === 'entra') {
    const token = execSync(
      'az account get-access-token --scope https://cognitiveservices.azure.com/.default --query accessToken -o tsv',
      { encoding: 'utf8' }
    ).trim();
    if (!token) throw new Error('Failed to acquire Entra ID token via az CLI.');
    return { Authorization: `Bearer ${token}` };
  }
  throw new Error('Configure AZURE_SPEECH_KEY or AZURE_SPEECH_AUTH_MODE=entra in .env.');
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function buildTranscribeUrl() {
  const apiVersion = process.env.AZURE_SPEECH_API_VERSION || '2025-10-15';
  const rawEndpoint = (process.env.AZURE_SPEECH_ENDPOINT || '').trim().replace(/\/+$/, '');
  const region = (process.env.AZURE_SPEECH_REGION || '').trim();
  const base = rawEndpoint || (region ? `https://${region}.api.cognitive.microsoft.com` : '');
  if (!base) {
    throw new Error('Set AZURE_SPEECH_ENDPOINT or AZURE_SPEECH_REGION in .env.');
  }
  return `${base}/speechtotext/transcriptions:transcribe?api-version=${encodeURIComponent(apiVersion)}`;
}

async function runBlindFastTranscription(audioBytes, diarizationEnabled) {
  const authHeaders = getSpeechAuthHeaders();
  const url = buildTranscribeUrl();
  const definition = {
    enhancedMode: {
      enabled: true,
      model: 'MAI-Transcribe-2'
    },
    diarization: {
      enabled: diarizationEnabled
    }
  };

  const form = new FormData();
  form.append('audio', new Blob([audioBytes], { type: 'audio/wav' }), 'extracted-soundtrack.wav');
  form.append('definition', JSON.stringify(definition));

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      ...authHeaders
    },
    body: form
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Azure Speech Fast Transcription failed (${res.status}): ${text}`);
  }
  return JSON.parse(text);
}

loadEnv();

const audioPath = path.join(ROOT, 'media', 'extracted-soundtrack.wav');
const videoPath = path.join(ROOT, 'media', 'holiday-dig-out.mp4');

if (!fs.existsSync(audioPath)) {
  console.error('Missing media/extracted-soundtrack.wav. Extract audio from the final MP4 first.');
  process.exit(1);
}

const audioBytes = fs.readFileSync(audioPath);
const audioSha256 = sha256Buffer(audioBytes);
const videoPresent = fs.existsSync(videoPath);
const videoSha256 = videoPresent ? sha256Buffer(fs.readFileSync(videoPath)) : null;
const apiVersion = process.env.AZURE_SPEECH_API_VERSION || '2025-10-15';

console.log(`Submitting identical audio bytes (${audioBytes.length} bytes, sha256=${audioSha256.slice(0, 12)}...)`);

console.log('Running Run A (MAI-Transcribe-2, diarization=false)...');
const runAResult = await runBlindFastTranscription(audioBytes, false);
const runADate = new Date().toISOString();

console.log('Running Run B (MAI-Transcribe-2, diarization=true)...');
const runBResult = await runBlindFastTranscription(audioBytes, true);
const runBDate = new Date().toISOString();

fs.writeFileSync(
  path.join(ROOT, 'evidence', 'capture-diarization-off.json'),
  JSON.stringify(runAResult, null, 2) + '\n'
);
fs.writeFileSync(
  path.join(ROOT, 'evidence', 'capture-diarization-on.json'),
  JSON.stringify(runBResult, null, 2) + '\n'
);

const manifestPath = path.join(ROOT, 'evidence', 'manifest.json');
const prevManifest = fs.existsSync(manifestPath)
  ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  : {};

const updatedManifest = {
  ...prevManifest,
  schemaVersion: '1.0',
  assetMode: 'authentic',
  fixtureNotice: null,
  video: {
    ...(prevManifest.video || {}),
    path: 'media/holiday-dig-out.mp4',
    present: videoPresent,
    sha256: videoSha256
  },
  extractedAudio: {
    ...(prevManifest.extractedAudio || {}),
    path: 'media/extracted-soundtrack.wav',
    sha256: audioSha256
  },
  runs: {
    diarizationOff: {
      label: 'Run A — Diarization Off',
      file: 'evidence/capture-diarization-off.json',
      isFixture: false,
      model: 'MAI-Transcribe-2',
      enhancedModeEnabled: true,
      diarizationEnabled: false,
      apiVersion,
      captureDate: runADate,
      submittedAudioSha256: audioSha256
    },
    diarizationOn: {
      label: 'Run B — Diarization On',
      file: 'evidence/capture-diarization-on.json',
      isFixture: false,
      model: 'MAI-Transcribe-2',
      enhancedModeEnabled: true,
      diarizationEnabled: true,
      apiVersion,
      captureDate: runBDate,
      submittedAudioSha256: audioSha256
    }
  }
};

fs.writeFileSync(manifestPath, JSON.stringify(updatedManifest, null, 2) + '\n');
console.log('Saved authentic Run A and Run B captures and updated evidence/manifest.json.');
