import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EVIDENCE_DIR = path.join(ROOT, 'evidence');
const MEDIA_DIR = path.join(ROOT, 'media');
const VOICES_DIR = path.join(MEDIA_DIR, 'voices');

fs.mkdirSync(VOICES_DIR, { recursive: true });

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function writePcm16MonoWav(filePath, sampleRate, samplesFloat32) {
  const numSamples = samplesFloat32.length;
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20);  // PCM format
  buffer.writeUInt16LE(1, 22);  // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buffer.writeUInt16LE(2, 32);  // block align
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samplesFloat32[i]));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  fs.writeFileSync(filePath, buffer);
}

// Deterministic PRNG for reproducible dev fixture audio & hashes
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const script = JSON.parse(fs.readFileSync(path.join(EVIDENCE_DIR, 'script.json'), 'utf8'));
const SAMPLE_RATE = 16000;
const TOTAL_SAMPLES = Math.round(script.durationSeconds * SAMPLE_RATE);
const mix = new Float32Array(TOTAL_SAMPLES);
const rand = mulberry32(20261214);

const charFreq = {
  Maya: 392.0,   // G4
  Ben: 246.94,   // B3
  Priya: 493.88, // B4
  Luis: 196.0    // G3
};

// Gentle winter wind + snowblower rumble during noisy passage (42.0s - 68.5s)
let lpState = 0;
for (let i = 0; i < TOTAL_SAMPLES; i++) {
  const t = i / SAMPLE_RATE;
  const white = rand() * 2 - 1;
  lpState = lpState * 0.94 + white * 0.06;

  if (t >= 42.0 && t <= 68.5) {
    const ramp = t < 43.2 ? (t - 42.0) / 1.2 : t > 66.5 ? Math.max(0, (68.5 - t) / 2.0) : 1.0;
    const engine = Math.sin(2 * Math.PI * 82 * t) * 0.06 + Math.sin(2 * Math.PI * 164 * t) * 0.03;
    mix[i] += (lpState * 0.16 + engine) * ramp;
  } else {
    mix[i] += lpState * 0.012;
  }
}

// Add soft syllable-like tone pulses per turn so timeline scrubbing is audibly verifiable
for (const turn of script.turns) {
  const startIdx = Math.floor((turn.startMs / 1000) * SAMPLE_RATE);
  const endIdx = Math.min(TOTAL_SAMPLES, Math.floor((turn.endMs / 1000) * SAMPLE_RATE));
  const f0 = charFreq[turn.character] || 330;

  for (let i = startIdx; i < endIdx; i++) {
    const localT = (i - startIdx) / SAMPLE_RATE;
    const dur = (endIdx - startIdx) / SAMPLE_RATE;
    const env = Math.min(1, localT / 0.08) * Math.min(1, (dur - localT) / 0.12);
    const cadence = 0.55 + 0.45 * Math.sin(2 * Math.PI * 3.4 * localT);
    const tone =
      Math.sin(2 * Math.PI * f0 * localT) * 0.14 +
      Math.sin(2 * Math.PI * f0 * 1.5 * localT) * 0.04;
    mix[i] += tone * env * cadence;
  }
}

const extractedWavPath = path.join(MEDIA_DIR, 'extracted-soundtrack.wav');
writePcm16MonoWav(extractedWavPath, SAMPLE_RATE, mix);

// Generate 4 short dev audition WAVs (1 per character)
for (const member of script.cast) {
  const turn = script.turns[member.auditionLineIndex];
  const durSec = Math.min(4.0, (turn.endMs - turn.startMs) / 1000);
  const n = Math.round(durSec * SAMPLE_RATE);
  const samples = new Float32Array(n);
  const f0 = charFreq[member.name] || 330;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.min(1, t / 0.06) * Math.min(1, (durSec - t) / 0.12);
    const cadence = 0.6 + 0.4 * Math.sin(2 * Math.PI * 3.8 * t);
    samples[i] =
      (Math.sin(2 * Math.PI * f0 * t) * 0.18 +
        Math.sin(2 * Math.PI * f0 * 2 * t) * 0.05) *
      env *
      cadence;
  }
  writePcm16MonoWav(path.join(ROOT, member.auditionFile), SAMPLE_RATE, samples);
}

// Development fixture captures (matching Azure Speech Fast Transcription 2025-10-15 JSON shape)
// Deliberately includes 2 realistic word errors in the noisy section and 1 speaker-attribution
// imperfection in the noisy section so the UI's separate word/speaker evaluation is genuinely exercised.
const fixtureOff = {
  _fixture: true,
  _fixtureNotice: 'DEVELOPMENT FIXTURE — NOT AN AUTHENTIC AZURE SPEECH RESPONSE. Replace via npm run capture in Stage 3.',
  durationMilliseconds: 68500,
  combinedPhrases: [
    {
      text: "Good morning, Maple Street! Breakfast starts at eight thirty, so let's clear the corner ramp to the community center first. I'm right behind you, Maya, wait. Did I seriously just pile three feet of snow on top of my own shovel? Classic Ben. Grab the spare blue scoop by my porch steps while I push through the drift near the mailbox. Hold on, if we bank the snow against the curb, we'll block the crosswalk drain. Let's stack it along the park hedge instead. Smart call, Priya. And good news, I dug out the handle, so we're officially back to full shovel power. Perfect. That leaves the long stretch past the bakery, which is still knee deep from the overnight plow. Did somebody say knee deep? Make room, neighbors, I got the big two stage snowblower fired up. Luis, you are our holiday hero! Aim the chute toward the park edge so we keep the crosswalk clear. Copy that, chute aimed left. Give me five minutes and you'll have a runway all the way to the pancake line. Hot cocoa's on the porch when we finish, let's open that path before the first guests arrive."
    }
  ],
  phrases: [
    {
      offsetMilliseconds: 820,
      durationMilliseconds: 6750,
      text: "Good morning, Maple Street! Breakfast starts at eight thirty, so let's clear the corner ramp to the community center first.",
      locale: 'en-US',
      confidence: 0.96
    },
    {
      offsetMilliseconds: 8310,
      durationMilliseconds: 6480,
      text: "I'm right behind you, Maya, wait. Did I seriously just pile three feet of snow on top of my own shovel?",
      locale: 'en-US',
      confidence: 0.95
    },
    {
      offsetMilliseconds: 15510,
      durationMilliseconds: 5860,
      text: 'Classic Ben. Grab the spare blue scoop by my porch steps while I push through the drift near the mailbox.',
      locale: 'en-US',
      confidence: 0.96
    },
    {
      offsetMilliseconds: 22220,
      durationMilliseconds: 6540,
      text: "Hold on, if we bank the snow against the curb, we'll block the crosswalk drain. Let's stack it along the park hedge instead.",
      locale: 'en-US',
      confidence: 0.95
    },
    {
      offsetMilliseconds: 29520,
      durationMilliseconds: 5450,
      text: "Smart call, Priya. And good news, I dug out the handle, so we're officially back to full shovel power.",
      locale: 'en-US',
      confidence: 0.95
    },
    {
      offsetMilliseconds: 35820,
      durationMilliseconds: 5640,
      text: 'Perfect. That leaves the long stretch past the bakery, which is still knee deep from the overnight plow.',
      locale: 'en-US',
      confidence: 0.94
    },
    {
      offsetMilliseconds: 42850,
      durationMilliseconds: 5720,
      text: 'Did somebody say knee deep? Make room, neighbors, I got the big two stage snowblower fired up.',
      locale: 'en-US',
      confidence: 0.89
    },
    {
      offsetMilliseconds: 49460,
      durationMilliseconds: 5510,
      text: 'Luis, you are our holiday hero! Aim the chute toward the park edge so we keep the crosswalk clear.',
      locale: 'en-US',
      confidence: 0.86
    },
    {
      offsetMilliseconds: 55840,
      durationMilliseconds: 5720,
      text: "Copy that, chute aimed left. Give me five minutes and you'll have a runway all the way to the pancake line.",
      locale: 'en-US',
      confidence: 0.88
    },
    {
      offsetMilliseconds: 62450,
      durationMilliseconds: 5310,
      text: "Hot cocoa's on the porch when we finish, let's open that path before the first guests arrive.",
      locale: 'en-US',
      confidence: 0.91
    }
  ]
};

// Run B (Diarization ON): anonymous speaker IDs (1..4).
// Clean returning-speaker exchange: Maya (1) -> Ben (2) -> Maya (1).
// In the noisy snowblower section, t10 (Priya) is shown with a realistic speaker-ID swap/error
// in the dev fixture so presenters can see how the once-per-run evaluator highlights real errors.
const fixtureOn = {
  _fixture: true,
  _fixtureNotice: 'DEVELOPMENT FIXTURE — NOT AN AUTHENTIC AZURE SPEECH RESPONSE. Replace via npm run capture in Stage 3.',
  durationMilliseconds: 68500,
  combinedPhrases: fixtureOff.combinedPhrases,
  phrases: [
    { ...fixtureOff.phrases[0], speaker: 1 },
    { ...fixtureOff.phrases[1], speaker: 2 },
    { ...fixtureOff.phrases[2], speaker: 1 },
    { ...fixtureOff.phrases[3], speaker: 3 },
    { ...fixtureOff.phrases[4], speaker: 2 },
    { ...fixtureOff.phrases[5], speaker: 3 },
    { ...fixtureOff.phrases[6], speaker: 4 },
    { ...fixtureOff.phrases[7], speaker: 1 },
    { ...fixtureOff.phrases[8], speaker: 4 },
    { ...fixtureOff.phrases[9], speaker: 1 }
  ]
};

fs.writeFileSync(
  path.join(EVIDENCE_DIR, 'capture-diarization-off.json'),
  JSON.stringify(fixtureOff, null, 2) + '\n'
);
fs.writeFileSync(
  path.join(EVIDENCE_DIR, 'capture-diarization-on.json'),
  JSON.stringify(fixtureOn, null, 2) + '\n'
);

const audioHash = sha256File(extractedWavPath);
const mp4Path = path.join(MEDIA_DIR, 'holiday-dig-out.mp4');
const videoHash = fs.existsSync(mp4Path) ? sha256File(mp4Path) : null;

const manifest = {
  schemaVersion: '1.0',
  assetMode: 'fixture',
  fixtureNotice:
    'Stage 1 development fixtures & storyboard active. No paid Azure TTS, visual generation, or MAI-Transcribe-2 inference has been run yet.',
  video: {
    path: 'media/holiday-dig-out.mp4',
    present: fs.existsSync(mp4Path),
    sha256: videoHash,
    visualTool: 'Pending Stage 2 approval (labeled storyboard active in Stage 1)'
  },
  extractedAudio: {
    path: 'media/extracted-soundtrack.wav',
    format: 'WAV PCM 16-bit mono 16kHz',
    sha256: audioHash,
    extractionCommand:
      'ffmpeg -y -i media/holiday-dig-out.mp4 -vn -ac 1 -ar 16000 -c:a pcm_s16le media/extracted-soundtrack.wav'
  },
  runs: {
    diarizationOff: {
      label: 'Run A — Diarization Off',
      file: 'evidence/capture-diarization-off.json',
      isFixture: true,
      model: 'MAI-Transcribe-2',
      enhancedModeEnabled: true,
      diarizationEnabled: false,
      apiVersion: '2025-10-15',
      captureDate: '2026-12-14T00:00:00Z',
      submittedAudioSha256: audioHash
    },
    diarizationOn: {
      label: 'Run B — Diarization On',
      file: 'evidence/capture-diarization-on.json',
      isFixture: true,
      model: 'MAI-Transcribe-2',
      enhancedModeEnabled: true,
      diarizationEnabled: true,
      apiVersion: '2025-10-15',
      captureDate: '2026-12-14T00:00:00Z',
      submittedAudioSha256: audioHash
    }
  }
};

fs.writeFileSync(
  path.join(EVIDENCE_DIR, 'manifest.json'),
  JSON.stringify(manifest, null, 2) + '\n'
);

console.log('Generated Stage 1 development fixtures:');
console.log('  media/extracted-soundtrack.wav sha256:', audioHash);
console.log('  media/voices/*-audition.wav (4 files)');
console.log('  evidence/capture-diarization-off.json (fixture)');
console.log('  evidence/capture-diarization-on.json (fixture)');
console.log('  evidence/manifest.json (assetMode: fixture)');
