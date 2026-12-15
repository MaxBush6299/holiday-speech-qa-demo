#!/usr/bin/env node
/**
 * Generate 12 independent single-speaker Fal-Kling-V3-Pro podcast cell clips:
 *   - 4 silent listening/nodding idle loops (5s each, generate_audio: false)
 *   - 8 lip-synced speaking turns (6-7s each, generate_audio: true)
 *
 * Each clip starts from its host's exact MAI-Image-2.7-Flash portrait so
 * idle -> speaking -> idle transitions in the 2x2 studio grid stay seamless!
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORTRAITS_DIR = path.join(ROOT, 'media', 'podcast');
const OUT_DIR = path.join(ROOT, 'media', 'podcast', 'cells');
const JOBS_PATH = path.join(OUT_DIR, '.podcast-cell-jobs.json');

fs.mkdirSync(OUT_DIR, { recursive: true });

const ENDPOINT = process.env.AZURE_FAL_ENDPOINT || 'https://aif-holiday-video-eus2.services.ai.azure.com';
const DEPLOYMENT = process.env.AZURE_FAL_DEPLOYMENT || 'fal-kling-v3-pro';

const NEGATIVE =
  'background music, soundtrack, singing, extra people, camera cuts, zoom jump, blur, distort, watermark, text, subtitles, morphing face, flickering headphones';

const FRAME_RULE =
  'Fixed static tripod webcam framing matching the exact input portrait, stylized Pixar and Klaus inspired 3D animation, warm cozy lighting, natural eye blinks and subtle expressive hand/head motion, zero camera cuts.';

// Consistent, highly distinct vocal timbres across all 4 hosts so returning turns lock cleanly
const VOICE = {
  maya: 'a bright, warm, clear higher-pitched soprano American female podcast host voice speaking into a close studio condenser mic, crisp clean studio acoustics, no background music',
  ben: 'a lively, playful, youthful higher-pitched tenor American male voice with a light chuckle speaking into a close studio condenser mic, crisp clean studio acoustics, no background music',
  priya: 'a distinctly deeper, rich, calm, slightly husky alto South Asian-American female voice with dry wit speaking into a close studio condenser mic, crisp clean studio acoustics, no background music',
  luis: 'a deep, booming, resonant bass-baritone Latino-American male voice speaking enthusiastically on outdoor wireless earbuds, subtle snowy winter breeze and soft distant holiday market crowd ambience, no background music'
};

const CLIPS = [
  // Batch 1: 4 silent listening/nodding idle loops
  {
    id: 'idle-maya',
    speaker: 'maya',
    duration: 5,
    audio: false,
    prompt: `${FRAME_RULE} Maya sits comfortably at her podcast desk listening attentively to her co-hosts, gently nodding with a warm relaxed smile, natural blinks, mouth stays closed and not speaking, soft twinkling fairy lights and gently falling snow visible through the window behind her.`
  },
  {
    id: 'idle-ben',
    speaker: 'ben',
    duration: 5,
    audio: false,
    prompt: `${FRAME_RULE} Ben sits comfortably at his podcast desk listening attentively to his co-hosts, gently nodding with a friendly amused grin, natural blinks, subtle steam rising from his ceramic mug, mouth stays closed and not speaking, softly falling snow outside the window.`
  },
  {
    id: 'idle-priya',
    speaker: 'priya',
    duration: 5,
    audio: false,
    prompt: `${FRAME_RULE} Priya sits comfortably at her podcast desk listening attentively to her friends, gently nodding with a warm amused smile, natural blinks, mouth stays closed and not speaking, soft flickering fireplace glow and gently falling snow outside the window behind her.`
  },
  {
    id: 'idle-luis',
    speaker: 'luis',
    duration: 5,
    audio: false,
    prompt: `${FRAME_RULE} Luis holds his warm steaming cup while standing at the festive snowy outdoor holiday market listening on his wireless earbuds, gently nodding with a cheerful smile, natural blinks, mouth stays closed and not speaking, softly drifting snow and warm glowing market stalls behind him.`
  },

  // Batch 2: Clean Studio Turns (T1 - T4)
  {
    id: 't1-maya',
    speaker: 'maya',
    duration: 7,
    audio: true,
    prompt: `${FRAME_RULE} Maya smiles warmly into the camera as podcast host, gesturing welcomingly as she says clearly in ${VOICE.maya}: "Welcome back to the Holiday Check-In! Quick honesty round—how's everyone's holiday prep actually going this week?" She finishes with a friendly expectant smile.`
  },
  {
    id: 't2-ben',
    speaker: 'ben',
    duration: 7,
    audio: true,
    prompt: `${FRAME_RULE} Ben chuckles sheepishly and shrugs with an expressive open hand toward his studio mic as he says clearly in ${VOICE.ben}: "Honestly? Terrible. I bought wrapping paper yesterday, lost the tape, and now I'm just considering gift bags for everyone." He grins playfully at the end.`
  },
  {
    id: 't3-maya',
    speaker: 'maya',
    duration: 6,
    audio: true,
    prompt: `${FRAME_RULE} Maya laughs lightly and nods in playful agreement into her studio mic as she says clearly in ${VOICE.maya}: "Honestly, gift bags are underrated. Priya, tell me you're at least keeping it together over there?" She tilts her head curiously at the end.`
  },
  {
    id: 't4-priya',
    speaker: 'priya',
    duration: 7,
    audio: true,
    prompt: `${FRAME_RULE} Priya gives a wry, amused smile and raises an expressive eyebrow into her studio mic as she says clearly in ${VOICE.priya}: "Oh, barely. My oven decided to quit last night, so Christmas dinner might be slow-cooker chili and a lot of confidence." She chuckles warmly at the end.`
  },

  // Batch 3: Remote Market Ambience Turns (T5 - T8)
  {
    id: 't5-luis',
    speaker: 'luis',
    duration: 7,
    audio: true,
    prompt: `${FRAME_RULE} Luis waves cheerfully toward the camera from the snowy outdoor holiday market holding his steaming cup as he says clearly in ${VOICE.luis}: "Hey everyone, calling in live from the downtown market! It's freezing out here, and the line for hot cider is already around the block." Soft snow drifts past glowing stalls.`
  },
  {
    id: 't6-ben',
    speaker: 'ben',
    duration: 7,
    audio: true,
    prompt: `${FRAME_RULE} Ben perks up excitedly, leaning toward his studio mic and gesturing enthusiastically as he says clearly in ${VOICE.ben}: "Wait, Luis—if you're already in line, can you grab me a spiced cider? I'll pay you back when you thaw out." He flashes a cheeky grin.`
  },
  {
    id: 't7-priya',
    speaker: 'priya',
    duration: 6,
    audio: true,
    prompt: `${FRAME_RULE} Priya laughs brightly and waves a hand playfully toward her studio mic as she says clearly in ${VOICE.priya}: "Forget cider, grab a spare turkey if they have one! My relatives arrive in three hours." She smiles with amused mock-urgency.`
  },
  {
    id: 't8-luis',
    speaker: 'luis',
    duration: 7,
    audio: true,
    prompt: `${FRAME_RULE} Luis laughs heartily from the snowy glowing holiday market, gesturing toward the festive stalls behind him as he says clearly in ${VOICE.luis}: "No turkeys out here, Priya, just roasted chestnuts and carolers—I'll bring a bag to save dinner!" He lifts his cup in a warm holiday toast.`
  }
];

let cachedToken = null;
let cachedAt = 0;
function getToken() {
  if (cachedToken && Date.now() - cachedAt < 15 * 60 * 1000) return cachedToken;
  const azCmd = process.platform === 'win32' ? 'az.cmd' : 'az';
  cachedToken = execFileSync(
    azCmd,
    ['account', 'get-access-token', '--scope', 'https://cognitiveservices.azure.com/.default', '--query', 'accessToken', '-o', 'tsv'],
    { encoding: 'utf8', shell: process.platform === 'win32' }
  ).trim();
  cachedAt = Date.now();
  return cachedToken;
}

const jobs = fs.existsSync(JOBS_PATH) ? JSON.parse(fs.readFileSync(JOBS_PATH, 'utf8')) : {};
function saveJobs() {
  fs.writeFileSync(JOBS_PATH, JSON.stringify(jobs, null, 2));
}

async function generateClip(clip) {
  const outMp4 = path.join(OUT_DIR, `${clip.id}.mp4`);
  if (fs.existsSync(outMp4) && fs.statSync(outMp4).size > 50000) {
    console.log(`[${clip.id}] Reusing existing clip (${(fs.statSync(outMp4).size / 1024 / 1024).toFixed(2)} MB)`);
    return outMp4;
  }

  const startImgPath = path.join(PORTRAITS_DIR, `${clip.speaker}.png`);
  let sub = jobs[clip.id];
  if (!sub) {
    const url = `${ENDPOINT}/providers/falai/v1/kling/v3/pro/image-to-video`;
    const payload = {
      model: DEPLOYMENT,
      prompt: clip.prompt,
      start_image_url: `data:image/png;base64,${fs.readFileSync(startImgPath).toString('base64')}`,
      duration: String(clip.duration),
      aspect_ratio: '16:9',
      generate_audio: clip.audio,
      negative_prompt: NEGATIVE
    };
    let res;
    for (let attempt = 1; attempt <= 6; attempt++) {
      res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.status === 429 || res.status >= 500) {
        const waitMs = 15000 * attempt;
        console.log(`  [${clip.id}] HTTP ${res.status} on submit (attempt ${attempt}/6), retrying in ${waitMs / 1000}s...`);
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      break;
    }
    if (!res.ok) throw new Error(`Submit failed for ${clip.id} (${res.status}): ${await res.text()}`);
    sub = await res.json();
    jobs[clip.id] = sub;
    saveJobs();
    console.log(`  [${clip.id}] Submitted (${clip.duration}s, audio=${clip.audio}) -> ${sub.request_id}`);
  } else {
    console.log(`  [${clip.id}] Resuming saved job ${sub.request_id}`);
  }

  const statusUrl = sub.status_url || `${ENDPOINT}/providers/falai/v1/kling/v3/pro/requests/${sub.request_id}/status`;
  const responseUrl = sub.response_url || `${ENDPOINT}/providers/falai/v1/kling/v3/pro/requests/${sub.request_id}`;
  const started = Date.now();

  while (true) {
    await new Promise((r) => setTimeout(r, 12000));
    const token = getToken();
    let sRes;
    try {
      sRes = await fetch(statusUrl, { headers: { Authorization: `Bearer ${token}` } });
    } catch (e) {
      console.log(`  [${clip.id}] transient poll error (${e.message}), retrying...`);
      continue;
    }
    if (!sRes.ok) continue;
    const sJson = await sRes.json();
    console.log(`  [${clip.id}] ${sJson.status} (${Math.round((Date.now() - started) / 1000)}s)`);
    if (sJson.status === 'COMPLETED') {
      const rRes = await fetch(responseUrl, { headers: { Authorization: `Bearer ${token}` } });
      if (!rRes.ok) throw new Error(`Result fetch failed for ${clip.id}: ${rRes.status}`);
      const rJson = await rRes.json();
      const videoUrl = rJson?.video?.url || rJson?.data?.video?.url;
      if (!videoUrl) throw new Error(`No video url for ${clip.id}`);
      const vHeaders = videoUrl.includes('azure.com') ? { Authorization: `Bearer ${token}` } : {};
      const vRes = await fetch(videoUrl, { headers: vHeaders });
      if (!vRes.ok) throw new Error(`Download failed for ${clip.id}: ${vRes.status}`);
      const buf = Buffer.from(await vRes.arrayBuffer());
      fs.writeFileSync(outMp4, buf);
      console.log(`  [${clip.id}] Saved (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
      return outMp4;
    }
    if (sJson.status === 'FAILED' || sJson.status === 'ERROR') {
      throw new Error(`Failed for ${clip.id}: ${JSON.stringify(sJson)}`);
    }
  }
}

async function main() {
  // Run in staggered pairs (concurrency 2) to stay safely under Foundry Kling RPM limits
  for (let i = 0; i < CLIPS.length; i += 2) {
    const pair = CLIPS.slice(i, i + 2);
    console.log(`\n=== Batch ${Math.floor(i / 2) + 1}/${Math.ceil(CLIPS.length / 2)} (${pair.map((c) => c.id).join(', ')}) ===`);
    await Promise.all(pair.map(async (c, idx) => {
      if (idx > 0) await new Promise((r) => setTimeout(r, 5000));
      return generateClip(c);
    }));
  }
  console.log('\nAll 12 independent podcast cell clips complete!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
