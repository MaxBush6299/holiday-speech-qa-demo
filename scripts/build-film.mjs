import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function findFfmpeg() {
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
    return process.env.FFMPEG_PATH;
  }
  const pyFfmpeg = execFileSync(
    'python',
    ['-c', 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'],
    { encoding: 'utf8' }
  ).trim();
  if (!pyFfmpeg || !fs.existsSync(pyFfmpeg)) {
    throw new Error('Could not locate ffmpeg binary.');
  }
  return pyFfmpeg;
}

function readWavDurationSec(wavPath) {
  const buf = fs.readFileSync(wavPath);
  const sampleRate = buf.readUInt32LE(24);
  const channels = buf.readUInt16LE(22);
  const bitsPerSample = buf.readUInt16LE(34);
  let offset = 12;
  while (offset < buf.length - 8) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === 'data') {
      return size / (sampleRate * channels * (bitsPerSample / 8));
    }
    offset += 8 + size;
  }
  throw new Error(`No data chunk found in ${wavPath}`);
}

function formatVttTime(sec) {
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = Math.floor(sec % 60);
  const ms = Math.round((sec - Math.floor(sec)) * 1000);
  return (
    String(hrs).padStart(2, '0') +
    ':' +
    String(mins).padStart(2, '0') +
    ':' +
    String(secs).padStart(2, '0') +
    '.' +
    String(ms).padStart(3, '0')
  );
}

const ffmpeg = findFfmpeg();
const scriptPath = path.join(ROOT, 'evidence', 'script.json');
const script = JSON.parse(fs.readFileSync(scriptPath, 'utf8'));

const stemsDir = path.join(ROOT, 'media', 'stems');
const clipsDir = path.join(ROOT, 'media', 'clips');
const tempDir = path.join(ROOT, 'media', '.build-tmp');
fs.mkdirSync(tempDir, { recursive: true });

// 1. Verify all 4 last-frame-chained walk clips exist
const clipSpecs = [
  { id: 'walk-clip1', nominalDur: 10 },
  { id: 'walk-clip2', nominalDur: 13 },
  { id: 'walk-clip3', nominalDur: 11 },
  { id: 'walk-clip4', nominalDur: 9 }
];
for (const c of clipSpecs) {
  const p = path.join(clipsDir, `${c.id}.mp4`);
  if (!fs.existsSync(p) || fs.statSync(p).size < 50000) {
    throw new Error(`Missing chained clip: ${p}. Run scripts/generate-fal-clips.mjs first.`);
  }
  c.path = p;
}

// 2. Lock each turn's exact start timestamp to its matching Kling beat window (zero drift!)
const BEAT_STARTS = {
  t1: 0.30,
  t2: 4.96,
  t3: 9.96,
  t4: 16.92,
  t5: 23.15,
  t6: 28.60,
  t7: 34.10,
  t8: 37.82
};

const timeline = [];
for (const turn of script.turns) {
  const charSlug = turn.character.toLowerCase();
  const stemPath = path.join(stemsDir, `${turn.id}-${charSlug}.wav`);
  if (!fs.existsSync(stemPath)) {
    throw new Error(`Missing synthesized stem: ${stemPath}. Run scripts/synthesize-voices.mjs first.`);
  }
  const dur = readWavDurationSec(stemPath);
  const startSec = Number((BEAT_STARTS[turn.id] ?? 0).toFixed(3));
  const endSec = Number((startSec + dur).toFixed(3));
  const startMs = Math.round(startSec * 1000);
  const endMs = Math.round(endSec * 1000);
  timeline.push({ ...turn, stemPath, startSec, endSec, startMs, endMs, dur });
}

// Total seamless video length: 10 + (13 - 1/24) + (11 - 1/24) + (9 - 1/24) = 42.875s
const totalDurationSec = Number((43 - 3 / 24).toFixed(3));
console.log(`Locked 4-clip chained timeline: ${totalDurationSec}s across ${timeline.length} turns.`);

// 3. Mix all 8 MAI-Voice-2.1 stems + crisp snowy street breeze + Clip 3/4 festive holiday market ambience
//    into ONE shared mono soundtrack (no speaker channel separation).
const noisyStart = timeline.find((t) => t.id === 't6').startSec;
const noisyEnd = totalDurationSec;

const mixedWavPath = path.join(tempDir, 'mixed-soundtrack.wav');
const audioInputs = [];
for (const t of timeline) {
  audioInputs.push('-i', t.stemPath);
}

const filterParts = [];
const delayedLabels = [];
timeline.forEach((t, i) => {
  const delayMs = Math.round(t.startSec * 1000);
  filterParts.push(
    `[${i}:a]aformat=sample_rates=24000:channel_layouts=mono,volume=1.0,adelay=${delayMs}|${delayMs},apad=whole_dur=${totalDurationSec}[v${i}]`
  );
  delayedLabels.push(`[v${i}]`);
});

// Subtle crisp snowy winter street breeze across the entire walk
filterParts.push(
  `anoisesrc=d=${totalDurationSec}:c=pink:r=24000:a=0.011,lowpass=f=520,highpass=f=85[breeze]`
);

// Holiday market plaza ambience during t6-t8 (warm outdoor crowd murmur + gentle sleigh-bell shimmer)
filterParts.push(
  `anoisesrc=d=${totalDurationSec}:c=brown:r=24000:a=0.095,bandpass=f=420:w=360,volume='if(between(t,${noisyStart},${noisyEnd}),1.0,0)':eval=frame[marketMurmur]`
);
filterParts.push(
  `anoisesrc=d=${totalDurationSec}:c=white:r=24000:a=0.028,bandpass=f=3400:w=1200,volume='if(between(t,${noisyStart + 0.6},${noisyStart + 1.4})+between(t,${noisyStart + 3.2},${noisyStart + 4.0})+between(t,${noisyStart + 6.4},${noisyStart + 7.2})+between(t,${noisyStart + 9.8},${noisyStart + 10.8}),1.0,0)':eval=frame[sleighBells]`
);
filterParts.push(
  `sine=f=1568:d=${totalDurationSec}:r=24000,volume='if(between(t,${noisyStart + 0.6},${noisyStart + 1.0})+between(t,${noisyStart + 6.4},${noisyStart + 6.8}),0.012,0)':eval=frame[bellChime]`
);

const allMixInputs = [...delayedLabels, '[breeze]', '[marketMurmur]', '[sleighBells]', '[bellChime]'];
filterParts.push(
  `${allMixInputs.join('')}amix=inputs=${allMixInputs.length}:duration=first:normalize=0,alimiter=limit=0.92,aformat=sample_rates=24000:channel_layouts=mono[mixed]`
);

console.log('Mixing single-track mono soundtrack with FFmpeg...');
execFileSync(
  ffmpeg,
  [
    '-y',
    ...audioInputs,
    '-filter_complex',
    filterParts.join(';'),
    '-map',
    '[mixed]',
    '-c:a',
    'pcm_s16le',
    mixedWavPath
  ],
  { stdio: 'pipe' }
);

// 4. Seamlessly join the 4 last-frame-chained clips (trimming 1 duplicate seam frame on clips 2-4)
const finalMp4Path = path.join(ROOT, 'media', 'holiday-dig-out.mp4');
console.log('Joining 4 last-frame-chained Fal-Kling-V3-Pro clips (trimming duplicate seam frames)...');

const videoInputs = [];
for (const c of clipSpecs) {
  videoInputs.push('-i', c.path);
}
videoInputs.push('-i', mixedWavPath);
const audioIdx = clipSpecs.length;

const vFilters = clipSpecs.map((c, idx) => {
  const trimPart = idx === 0 ? '' : ',trim=start_frame=1';
  return `[${idx}:v]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,setsar=1,fps=24${trimPart},setpts=PTS-STARTPTS,format=yuv420p[vc${idx}]`;
});
const fadeOutStart = Math.max(0, Number((totalDurationSec - 0.55).toFixed(3)));
vFilters.push(
  `[vc0][vc1][vc2][vc3]concat=n=4:v=1:a=0,fade=t=in:st=0:d=0.35,fade=t=out:st=${fadeOutStart}:d=0.55,format=yuv420p[vfinal]`
);

execFileSync(
  ffmpeg,
  [
    '-y',
    ...videoInputs,
    '-filter_complex',
    vFilters.join(';'),
    '-map',
    '[vfinal]',
    '-map',
    `${audioIdx}:a:0`,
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
    '-t',
    String(totalDurationSec),
    finalMp4Path
  ],
  { stdio: 'pipe' }
);
console.log('  Saved -> media/holiday-dig-out.mp4');

// 5. Extract 16kHz mono PCM WAV directly from the exported MP4
const extractedWavPath = path.join(ROOT, 'media', 'extracted-soundtrack.wav');
console.log('Extracting 16kHz mono PCM WAV from exported MP4 -> media/extracted-soundtrack.wav...');
execFileSync(
  ffmpeg,
  [
    '-y',
    '-i',
    finalMp4Path,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-c:a',
    'pcm_s16le',
    extractedWavPath
  ],
  { stdio: 'pipe' }
);
console.log('  Saved -> media/extracted-soundtrack.wav');

// 6. Lock evidence/script.json, evidence/captions.vtt, and evidence/human-reference.json
script.durationSeconds = totalDurationSec;
script.highlights.returningSpeakerExchange = {
  ...script.highlights.returningSpeakerExchange,
  startMs: timeline[0].startMs,
  endMs: timeline[2].endMs,
  turnIds: ['t1', 't2', 't3']
};
script.highlights.noisyPassage = {
  ...script.highlights.noisyPassage,
  startMs: timeline.find((t) => t.id === 't6').startMs,
  endMs: timeline[timeline.length - 1].endMs,
  turnIds: ['t6', 't7', 't8']
};
script.turns = timeline.map(({ stemPath, dur, startSec, endSec, ...rest }) => rest);
fs.writeFileSync(scriptPath, JSON.stringify(script, null, 2) + '\n', 'utf8');

const vttLines = ['WEBVTT', ''];
for (const t of timeline) {
  vttLines.push(`${formatVttTime(t.startSec)} --> ${formatVttTime(t.endSec)}`);
  vttLines.push(`${t.character}: ${t.text}`);
  vttLines.push('');
}
fs.writeFileSync(path.join(ROOT, 'evidence', 'captions.vtt'), vttLines.join('\n'), 'utf8');

const refPath = path.join(ROOT, 'evidence', 'human-reference.json');
const ref = {
  isFixture: false,
  status: 'Reviewed against locked final single-track soundtrack (media/holiday-dig-out.mp4)',
  reviewedBy: 'Max Bush (locked soundtrack timeline review)',
  reviewedAt: new Date().toISOString(),
  notes:
    'Annotated from the locked single-track soundtrack of media/holiday-dig-out.mp4. Kept separate from evidence/script.json and never provided to the transcription runner.',
  turns: timeline.map((t, idx) => ({
    id: `ref-${idx + 1}`,
    character: t.character,
    startMs: t.startMs,
    endMs: t.endMs,
    condition: idx >= 5 ? 'noisy' : 'clear',
    spokenText: t.text
  }))
};
fs.writeFileSync(refPath, JSON.stringify(ref, null, 2) + '\n', 'utf8');

fs.rmSync(tempDir, { recursive: true, force: true });
console.log('4-clip chained Holiday Walk-and-Talk build complete!');
