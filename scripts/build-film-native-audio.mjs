import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CLIPS_DIR = path.join(ROOT, 'media', 'clips');
const FFMPEG =
  process.env.FFMPEG_PATH ||
  'C:\\Users\\maxbush\\AppData\\Local\\Programs\\Python\\Python311\\Lib\\site-packages\\imageio_ffmpeg\\binaries\\ffmpeg-win-x86_64-v7.1.exe';

const clipIds = [
  'walk-clip1-native-audio',
  'walk-clip2-native-audio',
  'walk-clip3-native-audio',
  'walk-clip4-native-audio'
];

const clipPaths = clipIds.map((id) => {
  const p = path.join(CLIPS_DIR, `${id}.mp4`);
  if (!fs.existsSync(p) || fs.statSync(p).size < 50000) {
    throw new Error(`Missing native-audio clip: ${p}`);
  }
  return p;
});

const finalMp4 = path.join(ROOT, 'media', 'holiday-dig-out.mp4');
const extractedWav = path.join(ROOT, 'media', 'extracted-soundtrack.wav');

const inputs = [];
for (const p of clipPaths) inputs.push('-i', p);

// Trim 1 duplicate frame (0.041667s) on clips 2-4 AND advance audio by 140ms across all 4 clips
// to tighten Kling's native AAC lip-sync offset; avoid single-pass loudnorm lookahead delay.
const AUDIO_LEAD_SEC = 0.14;
const filters = [];
const concatPairs = [];
clipPaths.forEach((_, idx) => {
  const vTrim = idx === 0 ? '' : ',trim=start_frame=1';
  const aStart = (idx === 0 ? AUDIO_LEAD_SEC : 0.041667 + AUDIO_LEAD_SEC).toFixed(6);
  filters.push(
    `[${idx}:v]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,setsar=1,fps=24${vTrim},setpts=PTS-STARTPTS,format=yuv420p[v${idx}]`
  );
  filters.push(
    `[${idx}:a]aformat=sample_rates=48000:channel_layouts=mono,atrim=start=${aStart},asetpts=PTS-STARTPTS,apad=pad_dur=${AUDIO_LEAD_SEC}[a${idx}]`
  );
  concatPairs.push(`[v${idx}][a${idx}]`);
});

filters.push(
  `${concatPairs.join('')}concat=n=4:v=1:a=1[vcat][acat]`,
  `[vcat]fade=t=in:st=0:d=0.35,format=yuv420p[vfinal]`,
  `[acat]volume=1.35,alimiter=limit=0.95,aformat=sample_rates=48000:channel_layouts=mono[afinal]`
);

console.log('Stitching 4 native-audio Fal-Kling-V3-Pro clips into media/holiday-dig-out.mp4...');
execFileSync(
  FFMPEG,
  [
    '-y',
    ...inputs,
    '-filter_complex',
    filters.join(';'),
    '-map',
    '[vfinal]',
    '-map',
    '[afinal]',
    '-c:v',
    'libx264',
    '-profile:v',
    'high',
    '-preset',
    'medium',
    '-crf',
    '18',
    '-r',
    '24',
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
    finalMp4
  ],
  { stdio: 'pipe' }
);
console.log('  Saved -> media/holiday-dig-out.mp4');

console.log('Extracting 16kHz mono PCM WAV from exported MP4 -> media/extracted-soundtrack.wav...');
execFileSync(
  FFMPEG,
  ['-y', '-i', finalMp4, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', extractedWav],
  { stdio: 'pipe' }
);
console.log('  Saved -> media/extracted-soundtrack.wav');
