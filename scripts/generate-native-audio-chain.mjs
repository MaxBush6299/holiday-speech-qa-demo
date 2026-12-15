#!/usr/bin/env node
/**
 * Chains 4 seamless Fal-Kling-V3-Pro native-audio clips (generate_audio: true):
 *   Clip 1 (10s): ALREADY GENERATED -> media/clips/walk-clip1-native-audio.mp4
 *   Clip 2 (11s): walk-clip1-native-audio-last.png -> t3 (Maya) + t4 (Priya)
 *   Clip 3 (11s): walk-clip2-native-audio-last.png -> t5 (Luis) + t6 (Ben)
 *   Clip 4 (10s): walk-clip3-native-audio-last.png -> t7 (Priya) + t8 (Luis)
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CLIPS_DIR = path.join(ROOT, 'media', 'clips');
const MASTER = path.join(ROOT, 'media', 'storyboard', 'master-walk.png');
const JOBS_PATH = path.join(CLIPS_DIR, '.native-audio-jobs.json');

const ENDPOINT = process.env.AZURE_FAL_ENDPOINT || 'https://aif-holiday-video-eus2.services.ai.azure.com';
const DEPLOYMENT = process.env.AZURE_FAL_DEPLOYMENT || 'fal-kling-v3-pro';
const FFMPEG =
  process.env.FFMPEG_PATH ||
  'C:\\Users\\maxbush\\AppData\\Local\\Programs\\Python\\Python311\\Lib\\site-packages\\imageio_ffmpeg\\binaries\\ffmpeg-win-x86_64-v7.1.exe';

const STYLE =
  'Stylized Pixar and Klaus inspired 3D holiday animated feature film, smooth steady backward tracking medium-wide shot keeping all four friends walking side-by-side toward camera down the snowy cobblestone holiday street, warm amber shopfronts, string lights overhead, gently drifting snow, cinematic 24fps, consistent outfits and exact left-to-right order: Maya far-left in burgundy fur-hood parka and red knit beanie, Ben center-left in navy puffer jacket and mustard yellow scarf, Priya center-right in emerald green wool coat and cream earmuffs, Luis far-right in charcoal jacket with burnt-orange hoodie and dark knit cap.';

const NEGATIVE =
  'background music, soundtrack, singing, blur, distort, watermark, subtitles, swapping character positions, jarring camera cuts, morphing faces';

const CLIPS = [
  {
    id: 'walk-clip1-native-audio',
    duration: 10,
    prompt: '' // Already generated!
  },
  {
    id: 'walk-clip2-native-audio',
    duration: 11,
    prompt:
      `${STYLE} Continuing the exact same unbroken walking shot: ` +
      `First, Maya on the far left in the burgundy fur-hood parka and red knit beanie grins teasingly at Ben, gesturing warmly as she speaks in a high, bright, bubbly soprano American female voice: "Classic Ben! I'm heading to my parents' cabin Thursday—just fireplaces and board games." ` +
      `She closes her mouth and smiles during a clear one-second silent beat while they keep walking. ` +
      `Then Priya center-right in the emerald green wool coat and cream earmuffs leans in smiling wistfully, gesturing with both hands as she replies in a distinctly deeper, warm, slightly husky alto female voice: "So jealous. My whole family's cramming into my place, so I'm cooking for twenty." ` +
      `Ben and Luis walk alongside smiling and reacting silently with closed mouths. ` +
      `Natural audio: crisp lip-synced conversational dialogue with two clearly different female voices, soft crunch of boots on snowy cobblestones, gentle winter breeze, no background music.`
  },
  {
    id: 'walk-clip3-native-audio',
    duration: 11,
    prompt:
      `${STYLE} Continuing the exact same unbroken walking shot as glowing red-and-white holiday market tents and festive string lights draw closer behind them: ` +
      `First, Luis on the far right in the charcoal jacket and dark knit cap widens his eyes in playful disbelief, shakes his head grinning, and speaks in a deep, booming, resonant bass-baritone male voice: "Twenty people? No way. I booked a last-minute Chicago train to skate downtown." ` +
      `He closes his mouth grinning during a clear one-second silent beat while they keep walking. ` +
      `Then Ben center-left in the navy puffer jacket and mustard yellow scarf laughs, points playfully at Luis, then turns earnestly to Priya speaking in a noticeably lighter, higher-pitched, upbeat tenor American male voice: "Bring back deep-dish if you survive the wind! Priya, I'll bring dessert." ` +
      `Maya and Priya walk alongside smiling and listening silently with closed mouths. ` +
      `Natural audio: crisp lip-synced conversational dialogue with two clearly different male voices over soft distant holiday market plaza murmur, faint sleigh bells, and snowy footsteps, no background music.`
  },
  {
    id: 'walk-clip4-native-audio',
    duration: 10,
    prompt:
      `${STYLE} Continuing the exact same unbroken walking shot into the festive glowing holiday market plaza: ` +
      `First, Priya center-right in the emerald green wool coat and cream earmuffs laughs warmly, shaking her head playfully at Ben as she speaks in a deep, warm, slightly husky alto female voice: "Deal—just buy it this time instead of baking at two in the morning." ` +
      `Brief half-second beat as she smiles. ` +
      `Then Luis on the far right in the charcoal jacket and dark knit cap grins broadly, points ahead toward the glowing hot-cider stall, and claps Ben's shoulder playfully while speaking in a deep, booming, resonant bass-baritone male voice: "Hot cider up ahead! First round's on whoever's least prepared. Sorry, Ben!" ` +
      `All four friends laugh warmly together as snow drifts down. ` +
      `Natural audio: crisp lip-synced conversational dialogue with warm outdoor holiday market plaza ambience, gentle sleigh bells, and friendly laughter, no background music.`
  }
];

function getToken() {
  const azCmd = process.platform === 'win32' ? 'az.cmd' : 'az';
  return execFileSync(
    azCmd,
    ['account', 'get-access-token', '--scope', 'https://cognitiveservices.azure.com/.default', '--query', 'accessToken', '-o', 'tsv'],
    { encoding: 'utf8', shell: process.platform === 'win32' }
  ).trim();
}

function extractLastFrame(videoPath, outPng) {
  execFileSync(FFMPEG, ['-y', '-sseof', '-0.06', '-i', videoPath, '-frames:v', '1', '-q:v', '1', outPng], {
    stdio: 'pipe'
  });
}

async function submitAndDownload(clip, startImgPath) {
  const jobs = fs.existsSync(JOBS_PATH) ? JSON.parse(fs.readFileSync(JOBS_PATH, 'utf8')) : {};
  let sub = jobs[clip.id];
  const url = `${ENDPOINT}/providers/falai/v1/kling/v3/pro/image-to-video`;

  if (!sub) {
    const payload = {
      model: DEPLOYMENT,
      prompt: clip.prompt,
      start_image_url: `data:image/png;base64,${fs.readFileSync(startImgPath).toString('base64')}`,
      duration: String(clip.duration),
      aspect_ratio: '16:9',
      generate_audio: true,
      negative_prompt: NEGATIVE
    };
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`Submit failed for ${clip.id} (${res.status}): ${await res.text()}`);
    sub = await res.json();
    jobs[clip.id] = sub;
    fs.writeFileSync(JOBS_PATH, JSON.stringify(jobs, null, 2));
    console.log(`  [${clip.id}] Submitted (${clip.duration}s, generate_audio: true) -> ${sub.request_id}`);
  } else {
    console.log(`  [${clip.id}] Resuming saved job ${sub.request_id}`);
  }

  const statusUrl = sub.status_url || `${ENDPOINT}/providers/falai/v1/kling/v3/pro/requests/${sub.request_id}/status`;
  const responseUrl = sub.response_url || `${ENDPOINT}/providers/falai/v1/kling/v3/pro/requests/${sub.request_id}`;
  const outMp4 = path.join(CLIPS_DIR, `${clip.id}.mp4`);
  const started = Date.now();

  while (true) {
    await new Promise((r) => setTimeout(r, 12000));
    const token = getToken();
    let sRes;
    try {
      sRes = await fetch(statusUrl, { headers: { Authorization: `Bearer ${token}` } });
    } catch (netErr) {
      console.log(`  [${clip.id}] transient poll error (${netErr.message}), retrying...`);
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
      console.log(`  [${clip.id}] Saved ${outMp4} (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
      return outMp4;
    }
    if (sJson.status === 'FAILED' || sJson.status === 'ERROR') {
      throw new Error(`Failed for ${clip.id}: ${JSON.stringify(sJson)}`);
    }
  }
}

async function main() {
  let startImg = MASTER;
  for (const clip of CLIPS) {
    const outMp4 = path.join(CLIPS_DIR, `${clip.id}.mp4`);
    const lastPng = path.join(CLIPS_DIR, `${clip.id}-last.png`);

    if (fs.existsSync(outMp4) && fs.statSync(outMp4).size > 50000) {
      console.log(`[${clip.id}] Reusing existing clip (${(fs.statSync(outMp4).size / 1024 / 1024).toFixed(2)} MB)`);
    } else {
      console.log(`[${clip.id}] Generating ${clip.duration}s from ${path.basename(startImg)}...`);
      await submitAndDownload(clip, startImg);
    }

    extractLastFrame(outMp4, lastPng);
    console.log(`  [${clip.id}] Extracted last frame -> ${path.basename(lastPng)}`);
    startImg = lastPng;
  }
  console.log('\nAll 4 native-audio Fal-Kling-V3-Pro clips ready!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
