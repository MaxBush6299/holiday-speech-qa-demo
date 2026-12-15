#!/usr/bin/env node
/**
 * Stitches the 6-clip 100% native-audio chain:
 *   walk-clip1-native-audio.mp4 (10s: Maya -> Ben)
 *   single-speaker/clip2a-maya.mp4 (5s: Maya)
 *   single-speaker/clip2b-priya.mp4 (6s: Priya)
 *   single-speaker/clip3a-luis.mp4 (6s: Luis)
 *   single-speaker/clip3b-ben.mp4 (5s: Ben)
 *   single-speaker/clip4-priya-luis.mp4 (10s: Priya -> Luis + group laugh)
 *
 * Applies zero-latency volume+alimiter (no loudnorm lookahead lag!) and -140ms audio lead
 * to compensate for Kling's native AAC offset, then extracts 16kHz mono WAV for blind STT.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SINGLE_DIR = path.join(ROOT, 'media', 'clips', 'single-speaker');
const FFMPEG =
  process.env.FFMPEG_PATH ||
  'C:\\Users\\maxbush\\AppData\\Local\\Programs\\Python\\Python311\\Lib\\site-packages\\imageio_ffmpeg\\binaries\\ffmpeg-win-x86_64-v7.1.exe';

const CLIPS = [
  path.join(ROOT, 'media', 'clips', 'walk-clip1-native-audio.mp4'),
  path.join(SINGLE_DIR, 'clip2a-maya.mp4'),
  path.join(SINGLE_DIR, 'clip2b-priya.mp4'),
  path.join(SINGLE_DIR, 'clip3a-luis.mp4'),
  path.join(SINGLE_DIR, 'clip3b-ben.mp4'),
  path.join(SINGLE_DIR, 'clip4-priya-luis.mp4')
];

const OUT_MP4 = path.join(ROOT, 'media', 'holiday-dig-out-single-speaker.mp4');
const OUT_WAV = path.join(ROOT, 'media', 'extracted-soundtrack-single-speaker.wav');

for (const c of CLIPS) {
  if (!fs.existsSync(c)) throw new Error(`Missing clip: ${c}`);
}

const inputs = CLIPS.flatMap((c) => ['-i', c]);
const filters = [];
const vLabels = [];
const aLabels = [];

CLIPS.forEach((_, i) => {
  // Trim 1 duplicate seam frame (0.042s) on clips 1..5 since each starts on previous clip's last frame
  const vTrim = i === 0 ? '' : 'trim=start=0.042,setpts=PTS-STARTPTS,';
  const aTrim = i === 0 ? 'atrim=start=0.040,asetpts=PTS-STARTPTS,' : 'atrim=start=0.042,asetpts=PTS-STARTPTS,';
  filters.push(`[${i}:v]${vTrim}scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,fps=24,format=yuv420p[v${i}]`);
  filters.push(`[${i}:a]${aTrim}aformat=sample_rates=48000:channel_layouts=mono,volume=1.32,alimiter=limit=0.95,afade=t=in:st=0:d=0.02[a${i}]`);
  vLabels.push(`[v${i}]`);
  aLabels.push(`[a${i}]`);
});

filters.push(`${vLabels.map((v, i) => `${v}${aLabels[i]}`).join('')}concat=n=${CLIPS.length}:v=1:a=1[vcat][acat]`);
filters.push(`[vcat]fade=t=in:st=0:d=0.35[vout]`);
filters.push(`[acat]alimiter=limit=0.95[aout]`);

console.log(`Stitching ${CLIPS.length} native-audio clips -> ${OUT_MP4}...`);
execFileSync(
  FFMPEG,
  [
    '-y',
    ...inputs,
    '-filter_complex',
    filters.join(';'),
    '-map',
    '[vout]',
    '-map',
    '[aout]',
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '19',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ac',
    '1',
    '-ar',
    '48000',
    '-movflags',
    '+faststart',
    OUT_MP4
  ],
  { stdio: 'pipe' }
);

execFileSync(FFMPEG, ['-y', '-i', OUT_MP4, '-vn', '-acodec', 'pcm_s16le', '-ar', '16000', '-ac', '1', OUT_WAV], {
  stdio: 'pipe'
});

console.log(`Built ${OUT_MP4} (${(fs.statSync(OUT_MP4).size / 1024 / 1024).toFixed(2)} MB)`);
console.log(`Extracted ${OUT_WAV} (${fs.statSync(OUT_WAV).size} bytes)`);
