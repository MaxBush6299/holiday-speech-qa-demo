/**
 * Stage 3 Voice Synthesis Script (MAI-Voice-2.1)
 * Run ONLY after Stage 2 approval (voice selection, Azure region, and budget confirmed).
 *
 * Synthesizes every turn in evidence/script.json using MAI-Voice-2.1 via Azure Speech REST SSML,
 * writing per-turn WAVs to media/stems/ and 1 audition WAV per character to media/voices/.
 */
import fs from 'node:fs';
import path from 'node:path';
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
  if (key) {
    return { 'Ocp-Apim-Subscription-Key': key };
  }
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

function escapeXml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildSsml(voiceName, style, text) {
  const escaped = escapeXml(text);
  const inner =
    style && style !== 'neutral'
      ? `<mstts:express-as style="${escapeXml(style)}">${escaped}</mstts:express-as>`
      : escaped;
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="http://www.w3.org/2001/mstts" xml:lang="en-US"><voice name="${escapeXml(voiceName)}">${inner}</voice></speak>`;
}

loadEnv();

const authHeaders = getSpeechAuthHeaders();
const rawEndpoint = (process.env.AZURE_SPEECH_ENDPOINT || '').trim().replace(/\/+$/, '');
const region = (process.env.AZURE_SPEECH_REGION || '').trim();
if (!rawEndpoint && !region) {
  console.error('Missing AZURE_SPEECH_ENDPOINT or AZURE_SPEECH_REGION in .env.');
  process.exit(1);
}

const script = JSON.parse(fs.readFileSync(path.join(ROOT, 'evidence', 'script.json'), 'utf8'));
const stemsDir = path.join(ROOT, 'media', 'stems');
const voicesDir = path.join(ROOT, 'media', 'voices');
fs.mkdirSync(stemsDir, { recursive: true });
fs.mkdirSync(voicesDir, { recursive: true });

const castByName = new Map(script.cast.map((c) => [c.name, c]));
const endpoint = rawEndpoint
  ? `${rawEndpoint}/tts/cognitiveservices/v1`
  : `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`;

for (let i = 0; i < script.turns.length; i++) {
  const turn = script.turns[i];
  const member = castByName.get(turn.character);
  if (!member) throw new Error(`Unknown character in script: ${turn.character}`);

  const ssml = buildSsml(member.voiceName, turn.ssmlStyle || member.ssmlStyle, turn.text);
  console.log(`Synthesizing ${turn.id} (${member.name} — ${member.voiceName})...`);

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'riff-24khz-16bit-mono-pcm',
      'User-Agent': 'the-great-holiday-dig-out/1.0'
    },
    body: ssml
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`TTS failed for ${turn.id} (${res.status}): ${errText}`);
  }

  const audioBuf = Buffer.from(await res.arrayBuffer());
  const stemPath = path.join(stemsDir, `${turn.id}-${member.id}.wav`);
  fs.writeFileSync(stemPath, audioBuf);

  if (i === member.auditionLineIndex) {
    const auditionPath = path.join(ROOT, member.auditionFile);
    fs.writeFileSync(auditionPath, audioBuf);
    console.log(`  Saved audition clip -> ${member.auditionFile}`);
  }
}

console.log('Done synthesizing MAI-Voice-2.1 stems. Next: mix stems + ambience with video, export MP4, and extract WAV.');
