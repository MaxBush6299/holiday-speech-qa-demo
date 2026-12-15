import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const ENDPOINT = process.env.AZURE_FAL_ENDPOINT || 'https://aif-holiday-video-eus2.services.ai.azure.com';
const DEPLOYMENT = process.env.AZURE_FAL_DEPLOYMENT || 'fal-kling-v3-pro';
const MASTER = path.join(ROOT, 'media', 'storyboard', 'master-walk.png');
const OUT = path.join(ROOT, 'media', 'clips', 'walk-clip1-native-audio.mp4');

function getToken() {
  const azCmd = process.platform === 'win32' ? 'az.cmd' : 'az';
  return execFileSync(
    azCmd,
    ['account', 'get-access-token', '--scope', 'https://cognitiveservices.azure.com/.default', '--query', 'accessToken', '-o', 'tsv'],
    { encoding: 'utf8', shell: process.platform === 'win32' }
  ).trim();
}

const prompt =
  'Stylized Pixar and Klaus inspired 3D holiday animated feature film, smooth steady backward tracking medium-wide shot keeping all four friends walking side-by-side toward camera down the snowy cobblestone holiday street, warm amber shopfronts, string lights overhead, gently drifting snow, cinematic 24fps. ' +
  'First, Maya on the far left in the burgundy fur-hood parka and red knit beanie turns warmly toward her friends, gesturing naturally as she speaks in a bright, warm American female voice: "Be honest—is anyone actually ready for the holidays, or are we winging it?" ' +
  'Then Ben center-left in the navy puffer jacket and mustard yellow scarf laughs sheepishly, shrugs both shoulders, and replies in a friendly, warm American male voice: "Totally winging it. Zero gifts wrapped, and my sister lands tomorrow night." ' +
  'Priya in the emerald green coat and cream earmuffs and Luis on the far right in the charcoal jacket and dark knit cap walk alongside smiling and chuckling silently without speaking. ' +
  'Natural audio: clear conversational dialogue, soft crunch of boots on snowy cobblestones, gentle winter breeze, no background music.';

const payload = {
  model: DEPLOYMENT,
  prompt,
  start_image_url: `data:image/png;base64,${fs.readFileSync(MASTER).toString('base64')}`,
  duration: '10',
  aspect_ratio: '16:9',
  generate_audio: true,
  negative_prompt: 'background music, soundtrack, blur, distort, watermark, subtitles, swapping character positions, jarring cuts'
};

async function main() {
  const url = `${ENDPOINT}/providers/falai/v1/kling/v3/pro/image-to-video`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error(`Submit failed (${res.status}): ${await res.text()}`);
  const sub = await res.json();
  console.log(`Submitted native-audio test clip: ${sub.request_id}`);

  const statusUrl = sub.status_url || `${ENDPOINT}/providers/falai/v1/kling/v3/pro/requests/${sub.request_id}/status`;
  const responseUrl = sub.response_url || `${ENDPOINT}/providers/falai/v1/kling/v3/pro/requests/${sub.request_id}`;
  const started = Date.now();

  while (true) {
    await new Promise((r) => setTimeout(r, 12000));
    const token = getToken();
    const sRes = await fetch(statusUrl, { headers: { Authorization: `Bearer ${token}` } });
    if (!sRes.ok) continue;
    const sJson = await sRes.json();
    console.log(`  [native-audio-clip1] ${sJson.status} (${Math.round((Date.now() - started) / 1000)}s)`);
    if (sJson.status === 'COMPLETED') {
      const rRes = await fetch(responseUrl, { headers: { Authorization: `Bearer ${token}` } });
      if (!rRes.ok) throw new Error(`Result fetch failed: ${rRes.status} ${await rRes.text()}`);
      const rJson = await rRes.json();
      const videoUrl = rJson?.video?.url || rJson?.data?.video?.url;
      if (!videoUrl) throw new Error(`No video url: ${JSON.stringify(rJson).slice(0, 300)}`);
      const vHeaders = videoUrl.includes('azure.com') ? { Authorization: `Bearer ${token}` } : {};
      const vRes = await fetch(videoUrl, { headers: vHeaders });
      if (!vRes.ok) throw new Error(`Download failed: ${vRes.status}`);
      const buf = Buffer.from(await vRes.arrayBuffer());
      fs.writeFileSync(OUT, buf);
      console.log(`Saved ${OUT} (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
      return;
    }
    if (sJson.status === 'FAILED' || sJson.status === 'ERROR') {
      throw new Error(`Failed: ${JSON.stringify(sJson)}`);
    }
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
