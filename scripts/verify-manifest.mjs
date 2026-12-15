import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function sha256File(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

export function verifyManifestIntegrity(rootDir = ROOT) {
  const manifestPath = path.join(rootDir, 'evidence', 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  const videoPath = path.join(rootDir, manifest.video.path);
  const audioPath = path.join(rootDir, manifest.extractedAudio.path);

  const liveVideoHash = sha256File(videoPath);
  const liveAudioHash = sha256File(audioPath);

  const runAHash = manifest.runs?.diarizationOff?.submittedAudioSha256 || null;
  const runBHash = manifest.runs?.diarizationOn?.submittedAudioSha256 || null;

  const sameAudioSubmitted = Boolean(runAHash && runBHash && runAHash === runBHash);
  const audioMatchesManifest = Boolean(liveAudioHash && liveAudioHash === manifest.extractedAudio.sha256);
  const audioMatchesRuns = Boolean(liveAudioHash && liveAudioHash === runAHash && liveAudioHash === runBHash);
  const videoPresent = Boolean(liveVideoHash);
  const videoMatchesManifest = manifest.video.sha256
    ? liveVideoHash === manifest.video.sha256
    : !videoPresent;

  const reasons = [];
  if (!liveAudioHash) reasons.push('Extracted audio file is missing.');
  if (!sameAudioSubmitted) reasons.push('Run A and Run B submittedAudioSha256 hashes do not match.');
  if (liveAudioHash && !audioMatchesManifest) reasons.push('Extracted audio hash changed since manifest was written.');
  if (liveAudioHash && !audioMatchesRuns) reasons.push('Extracted audio hash does not match captured run hashes.');
  if (manifest.assetMode === 'authentic' && !videoPresent) reasons.push('Final MP4 video file is missing.');
  if (videoPresent && manifest.video.sha256 && !videoMatchesManifest) {
    reasons.push('Final MP4 video hash changed since manifest was written.');
  }

  return {
    assetMode: manifest.assetMode,
    isAuthentic: manifest.assetMode === 'authentic',
    isStale: reasons.length > 0,
    reasons,
    videoPresent,
    liveVideoHash,
    liveAudioHash,
    sameAudioSubmitted,
    audioMatchesRuns,
    videoMatchesManifest
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = verifyManifestIntegrity();
  console.log(JSON.stringify(report, null, 2));
  if (process.argv.includes('--strict') && (report.isStale || !report.isAuthentic)) {
    process.exit(1);
  }
}
