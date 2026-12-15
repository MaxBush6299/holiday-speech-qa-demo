/**
 * Stage 3 Storyboard Image Generator (MAI-Image-2.7-Flash on Microsoft Foundry)
 * Generates 10 wide-shot & cutaway holiday storyboard frames (1280x720, 16:9)
 * with a consistent warm holiday palette: blue morning snow, amber windows, modest festive accents.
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

const script = JSON.parse(fs.readFileSync(path.join(ROOT, 'evidence', 'script.json'), 'utf8'));
const outDir = path.join(ROOT, 'media', 'storyboard');
fs.mkdirSync(outDir, { recursive: true });

const STYLE_PREFIX =
  'Charming stylized 3D animated holiday short film frame, warm hand-crafted Pixar and Klaus-inspired animation aesthetic, soft painterly winter lighting, cozy neighborhood street at 7:15 AM the morning after a heavy December snowfall. Warm holiday palette: crisp blue morning snow, glowing amber cottage windows, modest evergreen wreaths and warm string lights on lamp posts. Consistent animated characters in winter coats: Maya (burgundy parka, knit beanie), Ben (navy puffer, mustard scarf), Priya (emerald coat, cream earmuffs), Luis (charcoal work jacket, knit cap). Wide shots and environmental cutaways, expressive silhouette and posture, no text, no watermarks, no close-up talking faces.';

for (const turn of script.turns) {
  const outPath = path.join(outDir, `${turn.id}.png`);
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 10000) {
    console.log(`Skipping ${turn.id}.png (already exists)`);
    continue;
  }

  const prompt = `${STYLE_PREFIX} Scene: ${turn.shotNote}`;
  console.log(`Generating ${turn.id}.png via ${deployment}...`);

  let json;
  for (let attempt = 1; attempt <= 8; attempt++) {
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
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get('retry-after') || 20);
      const waitSec = Math.max(retryAfter, 15) + 2;
      console.log(`  429 on ${turn.id} (attempt ${attempt}/8); waiting ${waitSec}s...`);
      await new Promise((r) => setTimeout(r, waitSec * 1000));
      continue;
    }

    if (!res.ok) {
      throw new Error(`MAI-Image failed for ${turn.id} (${res.status}): ${text}`);
    }

    json = JSON.parse(text);
    break;
  }

  if (!json) {
    throw new Error(`Exhausted retries for ${turn.id}`);
  }
  const b64 = json?.data?.[0]?.b64_json;
  if (!b64) {
    throw new Error(`Unexpected MAI-Image response for ${turn.id}: ${JSON.stringify(json).slice(0, 300)}`);
  }
  fs.writeFileSync(outPath, Buffer.from(b64, 'base64'));
  console.log(`  Saved -> media/storyboard/${turn.id}.png`);
  await new Promise((r) => setTimeout(r, 2000));
}

console.log('All 10 MAI-Image-2.7-Flash storyboard frames generated.');
