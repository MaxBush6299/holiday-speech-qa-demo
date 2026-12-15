/**
 * Generates the ONE Master Establishing Keyframe (1360x768, 16:9) via MAI-Image-2.7-Flash
 * for the 40-second seamless walk-and-talk film.
 * Locks all four friends in exact left-to-right spatial order for last-frame chaining.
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

loadEnv();

const resourceName = (process.env.FOUNDRY_RESOURCE_NAME || 'aif-yazaki-obs-poc').trim();
const deployment = (process.env.MAI_IMAGE_DEPLOYMENT || 'mai-image-2-7-flash').trim();
const url = `https://${resourceName}.services.ai.azure.com/mai/v1/images/generations`;

const token = execSync(
  'az account get-access-token --scope https://cognitiveservices.azure.com/.default --query accessToken -o tsv',
  { encoding: 'utf8' }
).trim();

const prompt =
  'Charming stylized 3D animated holiday short film frame, Pixar and Klaus-inspired warm hand-crafted animation aesthetic, soft painterly winter lighting. Medium-wide cinematic tracking shot from slightly ahead of four young adult friends walking casually side-by-side toward the camera down a snow-dusted downtown holiday main street at blue hour as gentle snowflakes fall. Exact left-to-right character order: far-left Maya (woman in burgundy parka and dark red knit beanie smiling warmly), center-left Ben (man in navy puffer jacket and bright mustard yellow scarf grinning), center-right Priya (woman in emerald green wool coat and cream fluffy earmuffs smiling), far-right Luis (man in charcoal winter work jacket and dark knit cap smiling). Cozy brick storefronts with glowing amber windows, evergreen wreaths and warm string lights on vintage lampposts, festive holiday market lights twinkling in the background, crisp blue snow on the sidewalk, shallow depth of field, cohesive character proportions, no text, no watermarks.';

const outDir = path.join(ROOT, 'media', 'storyboard');
fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, 'master-walk.png');

console.log(`Generating master keyframe -> media/storyboard/master-walk.png via ${deployment}...`);
const res = await fetch(url, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`
  },
  body: JSON.stringify({
    model: deployment,
    prompt,
    width: 1360,
    height: 768
  })
});

const text = await res.text();
if (!res.ok) {
  throw new Error(`MAI-Image failed (${res.status}): ${text}`);
}
const json = JSON.parse(text);
const b64 = json?.data?.[0]?.b64_json;
if (!b64) throw new Error(`No b64_json returned: ${text.slice(0, 300)}`);

fs.writeFileSync(outPath, Buffer.from(b64, 'base64'));
console.log('Saved -> media/storyboard/master-walk.png');
