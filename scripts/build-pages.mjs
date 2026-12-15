#!/usr/bin/env node
/**
 * Build a self-contained static GitHub Pages bundle in docs/
 * Uses the exact same integrity & evidence payload as server.js /api/bundle,
 * with staticHosted: true and freshRunConfigured: false.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyManifestIntegrity } from './verify-manifest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');

// Keep evidence/captions.vtt synced with media/captions.vtt
const mediaVtt = path.join(ROOT, 'media', 'captions.vtt');
const evidenceVtt = path.join(ROOT, 'evidence', 'captions.vtt');
if (fs.existsSync(mediaVtt)) {
  fs.copyFileSync(mediaVtt, evidenceVtt);
}

// Clean & recreate docs/
fs.rmSync(DOCS, { recursive: true, force: true });
fs.mkdirSync(DOCS, { recursive: true });

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

// 1. Copy public/ frontend files into docs/
copyDir(path.join(ROOT, 'public'), DOCS);

// 2. Copy evidence/ into docs/evidence/
copyDir(path.join(ROOT, 'evidence'), path.join(DOCS, 'evidence'));

// 3. Copy only active locked media assets into docs/media/
fs.mkdirSync(path.join(DOCS, 'media', 'voices'), { recursive: true });
for (const rel of ['media/holiday-dig-out.mp4', 'media/extracted-soundtrack.wav', 'media/captions.vtt']) {
  const s = path.join(ROOT, rel);
  if (fs.existsSync(s)) fs.copyFileSync(s, path.join(DOCS, rel));
}
copyDir(path.join(ROOT, 'media', 'voices'), path.join(DOCS, 'media', 'voices'));

// 4. Generate static docs/bundle.json matching server.js /api/bundle
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const bundle = {
  manifest: readJson('evidence/manifest.json'),
  integrity: verifyManifestIntegrity(ROOT),
  freshRunConfigured: false,
  freshRunInFlight: false,
  staticHosted: true,
  script: readJson('evidence/script.json'),
  humanReference: readJson('evidence/human-reference.json'),
  captures: {
    diarizationOff: readJson('evidence/capture-diarization-off.json'),
    diarizationOn: readJson('evidence/capture-diarization-on.json')
  }
};

fs.writeFileSync(path.join(DOCS, 'bundle.json'), JSON.stringify(bundle, null, 2) + '\n');
fs.writeFileSync(path.join(DOCS, '.nojekyll'), '');

console.log(`Built static GitHub Pages bundle in ${DOCS}`);
console.log(`  isAuthentic=${bundle.integrity.isAuthentic}, isStale=${bundle.integrity.isStale}, videoPresent=${bundle.integrity.videoPresent}`);
