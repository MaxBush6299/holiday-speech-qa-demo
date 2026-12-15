# The Great Holiday Dig-Out

A presenter-friendly web app demonstrating **text-to-speech (`MAI-Voice-2.1`)**, **speech-to-text (`MAI-Transcribe-2`)**, and **speaker diarization** through a 68-second holiday neighborhood film.

**Recorded playback is the default** and works with **zero Azure credentials**. An optional server-side **Run transcription again** control lets presenters trigger a live `MAI-Transcribe-2` request against the exact bundled soundtrack.

---

## Quick Start (Local, No Azure Credentials Required)

Requires **Node.js 20+** (zero npm dependencies).

```powershell
cd C:\Users\maxbush\.copilot\session-state\da6d0bfa-e28a-4c0b-8936-f7cebc09955d\files\holiday-dig-out
npm start
```

Open **http://127.0.0.1:3080**.

> **Stage 1 status:** Development fixtures and a labeled storyboard are bundled so you can exercise all three views, click-to-seek, progressive reveal, and error states before authorizing paid TTS, visual generation, or Azure Speech inference. Until genuine Stage 3 captures are generated, the Transcription Lab honestly displays **Recorded run unavailable** with an explicit opt-in toggle to preview fixtures.

---

## Optional Fresh-Run Configuration

1. Copy `.env.example` to `.env`:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Set `AZURE_SPEECH_KEY` and either `AZURE_SPEECH_ENDPOINT` (e.g. `https://<resource>.cognitiveservices.azure.com`) or `AZURE_SPEECH_REGION` (supported regions for both `MAI-Voice-2.1` and `MAI-Transcribe-2`: `eastus`, `westus2`, `westeurope`, `northeurope`, `swedencentral`, `centralindia`, `southeastasia`).
3. Restart `npm start`. Credentials remain strictly server-side in `server.js`.
4. `POST /api/transcribe-fresh` accepts **only** the bundled `media/extracted-soundtrack.wav` (rejects uploads, URLs, file paths, or phrase hints), blocks duplicate in-flight requests (`409`), enforces a request timeout (`504`), and surfaces errors explicitly without ever substituting a recorded run.

---

## Reproducible Media & Capture Workflow (Stage 3 — After Approval)

1. **Synthesize dialogue stems & audition clips (`MAI-Voice-2.1`):**
   ```powershell
   npm run synthesize
   ```
   Uses four distinct prebuilt voices (`en-US-Harper:MAI-Voice-2.1`, `en-US-Ethan:MAI-Voice-2.1`, `en-US-Olivia:MAI-Voice-2.1`, `en-US-Grant:MAI-Voice-2.1`) and saves stems to `media/stems/` plus one audition clip per character in `media/voices/`.
2. **Generate visuals & mix single-track MP4:**
   Generate wide shots/cutaways in the approved visual tool, mix all four voices + winter ambience/snowblower into **one shared soundtrack** (never separate speaker channels), and export to `media/holiday-dig-out.mp4`.
3. **Extract transcription audio from the exported MP4:**
   ```powershell
   ffmpeg -y -i media/holiday-dig-out.mp4 -vn -ac 1 -ar 16000 -c:a pcm_s16le media/extracted-soundtrack.wav
   ```
4. **Run blind same-audio captures (Run A: Diarization Off, Run B: Diarization On):**
   ```powershell
   npm run capture
   ```
   Submits the exact same WAV bytes to `MAI-Transcribe-2` (`api-version=2025-10-15`) with zero script, cast names, or phrase hints, saves raw responses unmodified, and updates `evidence/manifest.json` SHA-256 hashes.
5. **Human reference review & manifest verification:**
   Listen to the locked soundtrack, update `evidence/human-reference.json` (`isFixture: false`), and verify hashes:
   ```powershell
   npm run verify
   ```

---

## Three-Minute Presenter Walkthrough

- **0:00 – 0:50 · Home View:** Introduce Maple Street the morning after a heavy snowfall. Play the 68-second film with accessible captions on from the start. Frame the reveal: *"Captions show the words—the real test is whether a blind speech-to-text model can tell who said what from one mixed soundtrack."*
- **0:50 – 1:35 · Behind the Scenes:** Walk through the 4-stage pipeline (**Script → MAI-Voice-2.1 → Visuals & Single-Track Mix → Exported MP4**). Note that `MAI-Voice-2.1` produces dialogue audio only. Audition 1–2 neighbor voices.
- **1:35 – 2:35 · Transcription Lab:**
  1. Click **1. Reveal Diarization Off (Run A)** — show accurate words and timestamps, but no speaker separation.
  2. Click **2. Reveal Diarization On (Run B)** — show anonymous `Speaker 1..4` labels appear. Click **Jump: Returning Speaker** to check whether Maya’s separated turns (`t1` and `t3`) received the same speaker ID.
  3. Click **Jump: Noisy Passage** — click a timestamped segment in the snowblower section to hear the background noise contrast.
- **2:35 – 3:00 · Honest Comparison (and Optional Fresh Run):** Click **3. Compare vs Script & Reference** to show separate **Word Accuracy** vs **Once-per-Run Speaker Attribution** and verified SHA-256 hashes. Optionally click **Run transcription again** to run a live request (never required to present).
