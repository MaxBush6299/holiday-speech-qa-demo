#!/usr/bin/env node
/**
 * Generates 4 seamless, last-frame-chained Fal-Kling-V3-Pro clips for the
 * 43-second Holiday Walk-and-Talk film using exact audio-first beat durations.
 *
 * Clip 1 (10s): master-walk.png -> t1 (Maya, 5s) + t2 (Ben, 5s)
 * Clip 2 (13s): clip1-last.png  -> t3 (Maya, 7s) + t4 (Priya, 6s)
 * Clip 3 (11s): clip2-last.png  -> t5 (Luis, 6s) + t6 (Ben, 5s)
 * Clip 4 (9s):  clip3-last.png  -> t7 (Priya, 4s) + t8 (Luis, 5s)
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CLIPS_DIR = path.join(ROOT, 'media', 'clips');
const MASTER_KEYFRAME = path.join(ROOT, 'media', 'storyboard', 'master-walk.png');

const ENDPOINT = process.env.AZURE_FAL_ENDPOINT || 'https://aif-holiday-video-eus2.services.ai.azure.com';
const DEPLOYMENT = process.env.AZURE_FAL_DEPLOYMENT || 'fal-kling-v3-pro';
const FFMPEG =
  process.env.FFMPEG_PATH ||
  'C:\\Users\\maxbush\\AppData\\Local\\Programs\\Python\\Python311\\Lib\\site-packages\\imageio_ffmpeg\\binaries\\ffmpeg-win-x86_64-v7.1.exe';

const STYLE_LOCK =
  'Stylized Pixar and Klaus inspired 3D holiday animated feature film, smooth steady backward tracking medium-wide shot keeping all four friends walking side-by-side toward camera down the snowy cobblestone holiday street, warm amber shopfronts, string lights overhead, gently drifting snow, soft breath vapor in crisp twilight air, cinematic 24fps, consistent outfits and exact left-to-right order: Maya far-left in burgundy fur-hood parka and red knit beanie, Ben center-left in navy puffer jacket and mustard scarf, Priya center-right in emerald wool coat and cream earmuffs, Luis far-right in charcoal jacket with burnt-orange hoodie and dark knit cap.';

const NEGATIVE_PROMPT =
  'blur, distort, low quality, text, watermark, subtitles, lip-sync distortion, extra people blocking cast, outfit changes, swapping character positions, jarring camera cuts, morphing faces, frozen mannequins';

const CLIPS = [
  {
    id: 'walk-clip1',
    duration: 10,
    beats: [
      {
        duration: 5,
        prompt: `${STYLE_LOCK} Beat 1: Maya on the far left in the burgundy parka turns warmly toward her friends, speaking animatedly with natural mouth movement and expressive hand gestures; Ben, Priya, and Luis walk forward smiling and listening attentively with closed mouths.`
      },
      {
        duration: 5,
        prompt: `${STYLE_LOCK} Beat 2: Continuing the exact same unbroken walking shot, Ben in the navy puffer and mustard scarf laughs sheepishly, shrugs both shoulders, and speaks expressively with natural mouth movement while Maya, Priya, and Luis smile and chuckle listening with closed mouths.`
      }
    ],
    fallbackPrompt: `${STYLE_LOCK} First 5 seconds: Maya on the far left in the burgundy parka turns toward her friends speaking warmly with expressive hand gestures while the others smile and listen. Next 5 seconds: Ben in the navy puffer and mustard scarf laughs sheepishly, shrugs, and speaks expressively while Maya, Priya, and Luis chuckle and keep walking forward.`
  },
  {
    id: 'walk-clip2',
    duration: 13,
    beats: [
      {
        duration: 7,
        prompt: `${STYLE_LOCK} Beat 1: Continuing the exact same unbroken walking shot, Maya on the far left in the burgundy parka grins teasingly at Ben, gesturing warmly with her hands as she speaks happily about her family cabin; Ben nods sheepishly while Priya and Luis listen with warm smiles and closed mouths.`
      },
      {
        duration: 6,
        prompt: `${STYLE_LOCK} Beat 2: Continuing the exact same unbroken walking shot, Priya in the emerald green coat and cream earmuffs leans in smiling wistfully, gesturing with both hands as she speaks expressively; Maya, Ben, and Luis react with amused smiles and widening eyes while walking forward.`
      }
    ],
    fallbackPrompt: `${STYLE_LOCK} First 7 seconds: Maya on the far left in the burgundy parka grins teasingly and speaks warmly with expressive hand gestures while Ben nods sheepishly and the others listen. Next 6 seconds: Priya in the emerald coat and cream earmuffs leans in gesturing with both hands speaking expressively while the others react with amused smiles.`
  },
  {
    id: 'walk-clip3',
    duration: 11,
    beats: [
      {
        duration: 6,
        prompt: `${STYLE_LOCK} Beat 1: Continuing the exact same unbroken walking shot toward the glowing holiday market plaza, Luis on the far right in the charcoal jacket and dark knit cap widens his eyes in playful disbelief, shakes his head grinning, and speaks animatedly while Maya, Ben, and Priya smile and listen with closed mouths.`
      },
      {
        duration: 5,
        prompt: `${STYLE_LOCK} Beat 2: Continuing the exact same unbroken walking shot as warm holiday market tents and festive lights draw closer behind them, Ben in the navy puffer and mustard scarf laughs, points playfully at Luis, then turns earnestly toward Priya speaking warmly while the others grin listening.`
      }
    ],
    fallbackPrompt: `${STYLE_LOCK} First 6 seconds: Luis on the far right in the charcoal jacket and dark knit cap widens his eyes in playful disbelief, shakes his head smiling, and speaks animatedly while the others listen. Next 5 seconds: Ben in the navy puffer and mustard scarf laughs, points playfully at Luis, then turns to Priya speaking warmly as glowing holiday market tents draw closer.`
  },
  {
    id: 'walk-clip4',
    duration: 9,
    beats: [
      {
        duration: 4,
        prompt: `${STYLE_LOCK} Beat 1: Continuing the exact same unbroken walking shot past glowing holiday market stalls, Priya in the emerald green coat and cream earmuffs laughs warmly, shaking her head playfully at Ben as she speaks with natural mouth movement; Maya, Ben, and Luis chuckle listening.`
      },
      {
        duration: 5,
        prompt: `${STYLE_LOCK} Beat 2: Continuing the exact same unbroken walking shot into the festive glowing holiday plaza, Luis on the far right in the charcoal jacket and dark knit cap grins broadly, points ahead toward the warm market lights, and claps Ben's shoulder playfully while speaking; all four friends laugh warmly together as snow drifts down.`
      }
    ],
    fallbackPrompt: `${STYLE_LOCK} First 4 seconds: Priya in the emerald coat and cream earmuffs laughs warmly, shaking her head playfully at Ben as she speaks. Next 5 seconds: Luis on the far right in the charcoal jacket grins broadly, points ahead toward the glowing holiday market, and claps Ben's shoulder while speaking; all four friends laugh together in the falling snow.`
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

function toDataUri(imgPath) {
  const b64 = fs.readFileSync(imgPath).toString('base64');
  return `data:image/png;base64,${b64}`;
}

function extractLastFrame(videoPath, outPngPath) {
  execFileSync(
    FFMPEG,
    ['-y', '-sseof', '-0.06', '-i', videoPath, '-frames:v', '1', '-q:v', '1', outPngPath],
    { stdio: 'pipe' }
  );
  if (!fs.existsSync(outPngPath)) {
    throw new Error(`Failed to extract last frame from ${videoPath}`);
  }
}

async function submitClip(clip, startImagePath) {
  const token = getToken();
  const url = `${ENDPOINT}/providers/falai/v1/kling/v3/pro/image-to-video`;
  const startImageUrl = toDataUri(startImagePath);

  const fallbackPayload = {
    model: DEPLOYMENT,
    prompt: clip.fallbackPrompt,
    start_image_url: startImageUrl,
    duration: String(clip.duration),
    aspect_ratio: '16:9',
    generate_audio: false,
    negative_prompt: NEGATIVE_PROMPT
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(fallbackPayload)
  });

  if (!res.ok) {
    const err2 = await res.text();
    throw new Error(`Submit failed for ${clip.id} (${res.status}): ${err2}`);
  }
  console.log(`  [${clip.id}] Submitted with timed single prompt (${clip.duration}s)`);
  return res.json();
}

async function pollAndDownload(clip, submission) {
  const requestId = submission.request_id;
  const statusUrl = submission.status_url || `${ENDPOINT}/providers/falai/v1/kling/v3/pro/requests/${requestId}/status`;
  const responseUrl = submission.response_url || `${ENDPOINT}/providers/falai/v1/kling/v3/pro/requests/${requestId}`;
  const outMp4 = path.join(CLIPS_DIR, `${clip.id}.mp4`);

  const started = Date.now();
  while (true) {
    await new Promise((r) => setTimeout(r, 12000));
    const token = getToken();
    const sRes = await fetch(statusUrl, { headers: { Authorization: `Bearer ${token}` } });
    if (!sRes.ok) {
      const t = await sRes.text();
      console.log(`  [${clip.id}] poll HTTP ${sRes.status}: ${t.slice(0, 100)}`);
      continue;
    }
    const statusJson = await sRes.json();
    const elapsed = Math.round((Date.now() - started) / 1000);
    console.log(`  [${clip.id}] ${statusJson.status} (${elapsed}s)`);
    if (statusJson.status === 'COMPLETED') {
      const rRes = await fetch(responseUrl, { headers: { Authorization: `Bearer ${token}` } });
      if (!rRes.ok) throw new Error(`Result fetch failed for ${clip.id}: ${rRes.status}`);
      const rJson = await rRes.json();
      const videoUrl = rJson?.video?.url || rJson?.data?.video?.url;
      if (!videoUrl) throw new Error(`No video.url in response for ${clip.id}: ${JSON.stringify(rJson).slice(0, 300)}`);
      const vHeaders = videoUrl.includes('azure.com') ? { Authorization: `Bearer ${token}` } : {};
      const vRes = await fetch(videoUrl, { headers: vHeaders });
      if (!vRes.ok) throw new Error(`Video download failed for ${clip.id}: ${vRes.status}`);
      const buf = Buffer.from(await vRes.arrayBuffer());
      fs.writeFileSync(outMp4, buf);
      console.log(`  [${clip.id}] Saved ${outMp4} (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
      return outMp4;
    }
    if (statusJson.status === 'FAILED' || statusJson.status === 'ERROR') {
      throw new Error(`Kling generation failed for ${clip.id}: ${JSON.stringify(statusJson)}`);
    }
  }
}

async function main() {
  fs.mkdirSync(CLIPS_DIR, { recursive: true });
  let startImg = MASTER_KEYFRAME;

  for (const clip of CLIPS) {
    const outMp4 = path.join(CLIPS_DIR, `${clip.id}.mp4`);
    const lastFramePng = path.join(CLIPS_DIR, `${clip.id}-last.png`);

    if (fs.existsSync(outMp4) && fs.statSync(outMp4).size > 50000) {
      console.log(`[${clip.id}] Already exists — reusing ${outMp4}`);
    } else {
      console.log(`[${clip.id}] Generating ${clip.duration}s from ${path.basename(startImg)}...`);
      const jobsPath = path.join(CLIPS_DIR, '.walk-jobs.json');
      const jobs = fs.existsSync(jobsPath) ? JSON.parse(fs.readFileSync(jobsPath, 'utf8')) : {};
      let submission = jobs[clip.id];
      if (!submission) {
        submission = await submitClip(clip, startImg);
        jobs[clip.id] = submission;
        fs.writeFileSync(jobsPath, JSON.stringify(jobs, null, 2));
      } else {
        console.log(`  [${clip.id}] Resuming saved job ${submission.request_id}`);
      }
      await pollAndDownload(clip, submission);
    }

    extractLastFrame(outMp4, lastFramePng);
    console.log(`  [${clip.id}] Extracted last frame -> ${path.basename(lastFramePng)}`);
    startImg = lastFramePng;
  }

  console.log('\nAll 4 last-frame-chained Fal-Kling-V3-Pro clips ready!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
