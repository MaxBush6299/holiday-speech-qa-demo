# Production Best Practices: Seamless 40-Second Animated Multi-Speaker Video

> Reference guide for rebuilding **The Great Holiday Dig-Out** as a tight, natural **40-second** animated walk-and-talk of four friends strolling down a snowy holiday street talking about their holiday plans — with continuous visual flow and exact audio-to-video synchronization.

---

## 1. Why the First Pass Felt Disjointed (Root Causes)

1. **10 independent start keyframes = 10 visual resets.** Generating 10 standalone still images and animating each separately resets the street geometry, lighting, snowfall density, and character positions every 7 seconds. Even with crossfades, the viewer feels constant teleporting.
2. **Too many micro-cuts for a single conversation.** Real film walk-and-talks hold a continuous tracking camera for 10–15 seconds at a time, letting characters react naturally in the same space.
3. **Script written like stage exposition instead of real friends talking.** Long, information-dense monologues (~7–9.5s each) feel stiff; real friends trade quick, warm 3.5–5.5s turns with natural reactions ("Wait, seriously?", "No way—", "Count me in").
4. **Clip timing wasn't driven by sub-shot beats.** When a single clip runs 8–10s without beat-level direction, the character's gesture peak doesn't land on the punchline of the voiceover.

---

## 2. Core Visual Continuity Architecture (Zero-Jump Flow)

### A. One Master Keyframe + Last-Frame Chaining (3 Clips × ~13–14s = 40s)
Instead of 10 disconnected images, build the entire 40-second walk-and-talk as **one unbroken stroll** composed of **3 chained `Fal-Kling-V3-Pro` clips**:

1. **Generate ONE Master Keyframe (`MAI-Image-2.7-Flash`)**:
   - Wide-medium tracking shot looking slightly ahead of all four friends walking toward the camera down a snow-dusted holiday main street (warm glowing shop windows, wreaths on lampposts, falling snow).
   - **Lock left-to-right spatial order** and never swap it:
     - **Far-left:** Maya (burgundy parka, knit beanie)
     - **Center-left:** Ben (navy puffer, mustard scarf)
     - **Center-right:** Priya (emerald coat, cream earmuffs)
     - **Far-right:** Luis (charcoal work jacket, knit cap)
   - Keep framing **medium-wide (waist-up / three-quarter)** so expressive posture, hand gestures, head turns, and puffs of winter breath clearly show *who is speaking* without triggering uncanny close-up lip-sync artifacts.

2. **Chain Clip 1 → Clip 2 → Clip 3 via Exact Final Frame**:
   - **Clip 1 (`0.0s – ~13.5s`)**: `start_image_url` = Master Keyframe.
   - **Extract exact last frame of Clip 1** via FFmpeg (`-sseof -0.05 -frames:v 1`) → becomes `start_image_url` of **Clip 2 (`~13.5s – ~27.0s`)**.
   - **Extract exact last frame of Clip 2** → becomes `start_image_url` of **Clip 3 (`~27.0s – ~40.0s`)**.
   - **Result:** Same four faces, same coats, same street, same snowfall, continuous forward walking momentum across all 40 seconds — **zero teleporting**.

### B. Use Kling V3 Pro `multi_prompt` (Beat-Level Camera & Speaker Direction)
Kling V3 Pro natively supports splitting a single 10–15s generation into discrete timed beats (each 1–15s) stitched seamlessly in one continuous generation:
- Inside each ~13–14s clip, align each sub-beat's duration directly to the speaking turn durations (e.g., Beat 1 = 5s Maya speaking, Beat 2 = 4s Ben reacting & replying, Beat 3 = 5s Maya laughing & answering).
- Specify **explicit action verbs**, **speaker identity by outfit & position**, **listener reactions** (nodding, glancing at the speaker, laughing), and **consistent camera direction** ("smooth backward steadicam tracking shot matching their walking pace").
- Write **2–5 short, punchy sentences per beat** — no comma-separated keyword lists ("4K, trending, cinematic").
- Always pass `generate_audio: false` so our authentic **`MAI-Voice-2.1`** stems remain the sole voice source.
- Optional upgrade: pass character reference `elements` (`@Element1`–`@Element4`) if identity drift appears across clips.

---

## 3. Audio-First Pipeline (Exact Millisecond Sync)

**Never guess video timing before generating speech.** Lock the soundtrack first, then generate video to fit the exact audio timeline:

1. **Write a natural 40-second script (8 turns, ~3.5–5.5s each)**:
   - 2 turns per friend (Maya, Ben, Priya, Luis) — short, conversational, warm, human.
   - Preserve the demo requirements seamlessly inside the story:
     - **Clean returning-speaker exchange** in Clip 1: `Maya → Ben → Maya` so presenters can immediately verify consistent speaker IDs.
     - **Natural ambient noise contrast** in Clip 3 (final ~13s): the friends approach a bustling holiday market corner with festive sleigh bells, distant streetcar/plaza chatter, and crisp footsteps in snow — keeping turns **non-overlapping** so the effect of background noise on `MAI-Transcribe-2` is easy to explain.
2. **Synthesize all 8 stems first (`MAI-Voice-2.1`)**:
   - Measure every WAV stem's exact duration to the millisecond.
   - If any line runs too long or sounds stiff, tweak the line and re-synthesize *before* spending a single video credit.
3. **Lock conversational spacing (`0.15s – 0.22s` gaps)**:
   - Real friends don't pause for 0.8 seconds between replies; `0.15s–0.22s` breath gaps feel lively and human while remaining cleanly separated for diarization.
   - Target total duration: **39.0 – 41.0 seconds**.
4. **Generate the 3 chained Kling clips to exact clip durations**:
   - Compute exact clip durations from the locked stem timeline (e.g., Clip 1 covers Turns 1–3 = `14s`, Clip 2 covers Turns 4–5 = `13s`, Clip 3 covers Turns 6–8 = `13s`).
   - Inside each clip's prompt / `multi_prompt`, allocate each turn's exact integer seconds so **the exact character who is speaking on the audio track is visibly turning, gesturing, and talking on screen at that exact timestamp**.
5. **Frame-accurate FFmpeg assembly**:
   - Normalize all 3 clips to `1280×720 @ 24fps`, `setpts=PTS-STARTPTS`.
   - Trim **1 duplicate seam frame** at each chain boundary (since Clip N+1 starts on Clip N's exact last frame) so the join is completely invisible — no muddy dissolves.
   - Add a subtle `0.35s` fade-in at `0.0s` and `0.5s` fade-out at the end.
   - Mix all 8 `MAI-Voice-2.1` stems + subtle continuous snowy footstep/breeze bed + final-third holiday plaza ambience into **one shared mono soundtrack**, mux to `media/holiday-dig-out.mp4`, and extract `media/extracted-soundtrack.wav` directly from the final MP4.

---

## 4. Prompting Checklist for Kling V3 Pro (Walk-and-Talk)

- **Spatial anchor in every prompt:** Repeat left-to-right order ("Maya in burgundy parka on the left, Ben in navy puffer beside her, Priya in emerald coat, Luis in charcoal jacket on the right").
- **One active speaker per beat:** Explicitly state who is speaking and gesturing *and* that the other three are listening, reacting, and keeping their mouths closed.
- **Consistent camera physics:** Keep the camera moving smoothly backward at walking speed throughout all 3 clips so momentum never stalls or reverses.
- **Consistent lighting & weather:** "Early evening blue-hour snowfall, warm glowing amber shop windows, festive evergreen wreaths on lampposts, soft puffs of breath in cold air."
- **Negative prompt hygiene:** `"blur, distort, face morphing, outfit change, sudden jump cut, teleporting characters, jittery camera, text, watermark"`.

---

## 5. Blind Speech & Diarization Verification Checklist

After locking the new 40-second MP4:
1. Extract `media/extracted-soundtrack.wav` (16kHz, mono, 16-bit PCM) directly from `media/holiday-dig-out.mp4`.
2. Update `evidence/script.json`, `evidence/captions.vtt`, and `evidence/human-reference.json` to the new 40s timeline.
3. Run blind same-audio **`MAI-Transcribe-2`** captures: Run A (`diarization=false`) and Run B (`diarization=true`).
4. Confirm `node scripts/verify-manifest.mjs --strict` passes (`isAuthentic: true`, `isStale: false`, identical SHA-256 audio hashes) and verify that `Maya → Ben → Maya` receives a consistent anonymous speaker ID in Run B.

---

## 6. Empirical Field Lessons (What We Proved in Production)

### A. Audio-First vs. Video-First vs. Smart Hybrid
| Pipeline | Strengths | Failure Modes Observed | When to Use |
| --- | --- | --- | --- |
| **Video-first (Kling native audio)** | Best natural performance: synchronized laughs, chuckles, breaths, snow footsteps, and micro-expressions. | Same-gender back-to-back turns in one clip collapse into a single timbre (3/4 speakers in diarization); occasional pronunciation slips (`"sid-her"`, `"Praia"`); ~`140ms` AAC/loudnorm A/V lag if not compensated. | Single-speaker shots, or when using **voice-bound character elements** (e.g., Kling 3.0 Omni Elements with 3s+ voice reference). |
| **Audio-first → Studio overlay (`MAI-Voice-2.1`)** | **100% speaker separation (4/4 speakers, 8/8 turns)** and exact script pronunciation under blind `MAI-Transcribe-2`. | **Syllable-cadence mismatch (deal-breaker on visible lips):** global `atempo` matches start/end, never mid-sentence pauses or syllables, so mouths visually drift from the voice. Also strips out animated laughs/foley. | **Do not overlay raw TTS onto visible talking lips.** Use only with a dedicated **phoneme-driven lip-sync model** or off-camera/wide shots where mouths aren't visible. |
| **Smart Hybrid (Studio dialogue + ducked native reactions/foley)** | Keeps `MAI-Voice-2.1` for 100% speaker identity & script fidelity while **ducking** Kling's native track (to `-34dB` during dialogue, raised during gaps and reactions) to preserve laughs and footsteps. | Raising gap audio too high (`>0.4`) across short inter-turn gaps bridges VAD silence and merges adjacent speakers; keep returning-speaker gaps subtle (`~0.14`) and open up reactions (`0.45–0.88`) on longer beats and endings. | Best zero-reshoot polish when combining native-audio video with studio TTS stems. |

### B. Azure Speech & Diarization Findings
- **`diarization.maxSpeakers` is not yet supported for MAI transcription** (returns HTTP 400: `"maxSpeakers is not supported for MAI transcription yet."`). Speaker separation must be won acoustically (distinct vocal timbres + clean breath gaps), not via API hints.
- **Model selection:** `MAI-Transcribe-2` outperformed `MAI-Transcribe-2.5` on multi-speaker studio-voice separation (`4/4` speakers, `8/8` turns vs. `3/4` merged turns).
- **Blind STT as an automated QA gate:** Running blind `MAI-Transcribe-2` caught real production defects humans missed on first watch — pronunciation drift (`"hot sid-her"`, `"Praia"`), cross-clip voice collapse, and even an `atempo` truncation that clipped `"board games."` on Turn 3.
- **Zero-latency mastering:** Avoid single-pass FFmpeg `loudnorm` on lip-synced video (it introduces ~`100–140ms` lookahead audio lag). Use zero-latency `volume` + `alimiter` instead.

### C. Automated Visual & UI QA Loop (Don't Rely on Manual Viewing Alone)
1. **Frame-by-frame lip-sync contact sheets:** Extract 5 cropped face frames per speaking turn (`pre -0.25s`, `+0.20s`, `mid`, `-0.20s`, `post +0.25s`), tile with even dimensions (`hstack`/`vstack` at `360×102`), and visually inspect mouth-open/close timing to tune millisecond windows (`startMs`/`endMs`).
2. **Headless Playwright UI audit:** Script Edge via Playwright to visit every tab, trigger interactive reveals, assert `0` broken images and valid video dimensions/duration, and visually inspect screenshots for contrast/layout regressions (caught invisible `Speaker 0` badges caused by falsy `0` check).

