import json
import math
import os
import shutil
import subprocess
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFont

ROOT = Path(r"C:\Users\maxbush\.copilot\session-state\da6d0bfa-e28a-4c0b-8936-f7cebc09955d\files\holiday-dig-out")
FFMPEG = r"C:\Users\maxbush\AppData\Local\Programs\Python\Python311\Lib\site-packages\imageio_ffmpeg\binaries\ffmpeg-win-x86_64-v7.1.exe"

W, H = 1280, 720
FPS = 30
SR = 48000

SPEAKERS = [
    {"id": "maya",  "name": "Maya",  "role": "Host · Studio A",          "color": (245, 176, 65),  "hex": "#f5b041", "grid": (0, 0), "remote": False},
    {"id": "ben",   "name": "Ben",   "role": "Co-Host · Studio B",       "color": (93, 173, 226),  "hex": "#5dade2", "grid": (1, 0), "remote": False},
    {"id": "priya", "name": "Priya", "role": "Guest · Fireplace Studio", "color": (82, 190, 128),  "hex": "#52be80", "grid": (0, 1), "remote": False},
    {"id": "luis",  "name": "Luis",  "role": "Remote · Holiday Market",  "color": (236, 112, 99),  "hex": "#ec7063", "grid": (1, 1), "remote": True},
]
SPEAKER_BY_ID = {s["id"]: s for s in SPEAKERS}

TURNS_SPEC = [
    {"id": "t1", "speaker": "maya",  "file": "t1-maya.wav",  "ambience": "studio-clean",   "text": "Be honest—is anyone actually ready for the holidays, or are we winging it?"},
    {"id": "t2", "speaker": "ben",   "file": "t2-ben.wav",   "ambience": "studio-clean",   "text": "Totally winging it. Zero gifts wrapped, and my sister lands tomorrow night."},
    {"id": "t3", "speaker": "maya",  "file": "t3-maya.wav",  "ambience": "studio-clean",   "text": "Classic Ben! I'm heading to my parents' cabin Thursday—just fireplaces and board games."},
    {"id": "t4", "speaker": "priya", "file": "t4-priya.wav", "ambience": "studio-clean",   "text": "So jealous. My whole family's cramming into my place, so I'm cooking for twenty."},
    {"id": "t5", "speaker": "luis",  "file": "t5-luis.wav",  "ambience": "holiday-market", "text": "Twenty people? No way. I booked a last-minute Chicago train to skate downtown."},
    {"id": "t6", "speaker": "ben",   "file": "t6-ben.wav",   "ambience": "holiday-market", "text": "Bring back deep-dish if you survive the wind! Priya, I'll bring dessert."},
    {"id": "t7", "speaker": "priya", "file": "t7-priya.wav", "ambience": "holiday-market", "text": "Deal—just buy it this time instead of baking at two in the morning."},
    {"id": "t8", "speaker": "luis",  "file": "t8-luis.wav",  "ambience": "holiday-market", "text": "Hot cider up ahead! First round's on whoever's least prepared. Sorry, Ben!"},
]


def load_wav_mono_48k(path: Path) -> np.ndarray:
    """Decode any WAV to float32 mono at 48 kHz using FFmpeg."""
    cmd = [FFMPEG, "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(SR), "-f", "f32le", "pipe:1"]
    raw = subprocess.check_output(cmd)
    arr = np.frombuffer(raw, dtype=np.float32).copy()
    return arr


def trim_silence(arr: np.ndarray, thresh: float = 0.008, pad_sec: float = 0.08) -> np.ndarray:
    idx = np.where(np.abs(arr) > thresh)[0]
    if len(idx) == 0:
        return arr
    pad = int(pad_sec * SR)
    s = max(0, int(idx[0]) - pad)
    e = min(len(arr), int(idx[-1]) + pad)
    out = arr[s:e].copy()
    # 15ms micro fade in/out to avoid any click
    f = min(int(0.015 * SR), len(out) // 4)
    if f > 0:
        out[:f] *= np.linspace(0.0, 1.0, f, dtype=np.float32)
        out[-f:] *= np.linspace(1.0, 0.0, f, dtype=np.float32)
    return out


def synth_ambience(total_samples: int, noisy_start_sample: int) -> np.ndarray:
    """Generate subtle cozy studio room tone (first half) + festive snowy market ambience (second half)."""
    rng = np.random.default_rng(42)
    t = np.arange(total_samples, dtype=np.float32) / SR

    # Very soft pink-ish room tone across whole podcast
    white = rng.normal(0.0, 1.0, total_samples).astype(np.float32)
    # 3-tap moving average low-pass for warm room tone
    k = np.ones(24, dtype=np.float32) / 24.0
    warm = np.convolve(white, k, mode="same")
    studio_bed = warm * 0.0045

    # Soft winter wind + distant market bustle for second half (starting at noisy_start_sample)
    k_wind = np.ones(64, dtype=np.float32) / 64.0
    wind = np.convolve(rng.normal(0.0, 1.0, total_samples).astype(np.float32), k_wind, mode="same")
    # Gentle swirling wind envelope
    wind_mod = 0.65 + 0.35 * np.sin(2.0 * np.pi * 0.22 * t) + 0.2 * np.sin(2.0 * np.pi * 0.47 * t)
    market_bed = wind * wind_mod * 0.042

    # Gentle distant holiday chimes / sleigh-bell shimmer during noisy segment (non-speech-like, pure high harmonics)
    chime = np.zeros(total_samples, dtype=np.float32)
    chime_times = [noisy_start_sample / SR + dt for dt in [0.4, 3.8, 7.6, 11.4, 15.2, 18.8]]
    for ct in chime_times:
        s0 = int(ct * SR)
        dur = int(1.4 * SR)
        if s0 >= total_samples:
            continue
        s1 = min(total_samples, s0 + dur)
        lt = np.arange(s1 - s0, dtype=np.float32) / SR
        env = np.exp(-lt * 3.8) * (1.0 - np.exp(-lt * 60.0))
        # Warm music-box fifth (C6 + G6)
        tone = (np.sin(2 * np.pi * 1046.5 * lt) + 0.55 * np.sin(2 * np.pi * 1568.0 * lt)) * env * 0.014
        chime[s0:s1] += tone

    # Smooth 0.8s crossfade into market ambience at noisy_start_sample
    fade = int(0.8 * SR)
    mask = np.zeros(total_samples, dtype=np.float32)
    if noisy_start_sample < total_samples:
        f_end = min(total_samples, noisy_start_sample + fade)
        mask[noisy_start_sample:f_end] = np.linspace(0.0, 1.0, f_end - noisy_start_sample, dtype=np.float32)
        mask[f_end:] = 1.0

    # Brief warm podcast intro chime (0.05s - 0.85s)
    intro = np.zeros(total_samples, dtype=np.float32)
    for idx_n, freq in enumerate([523.25, 659.25, 783.99]):
        s0 = int((0.06 + idx_n * 0.14) * SR)
        dur = int(0.7 * SR)
        s1 = min(total_samples, s0 + dur)
        lt = np.arange(s1 - s0, dtype=np.float32) / SR
        env = np.exp(-lt * 5.2) * (1.0 - np.exp(-lt * 80.0))
        intro[s0:s1] += np.sin(2 * np.pi * freq * lt) * env * 0.032

    bed = studio_bed + mask * (market_bed + chime) + intro
    # Fade out last 0.6s
    fo = int(0.6 * SR)
    bed[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)
    return bed


def load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = (
        ["C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/arialbd.ttf"]
        if bold
        else ["C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/arial.ttf"]
    )
    for c in candidates:
        if os.path.exists(c):
            return ImageFont.truetype(c, size)
    return ImageFont.load_default()


def rounded_mask(w: int, h: int, r: int) -> Image.Image:
    m = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle([0, 0, w - 1, h - 1], radius=r, fill=255)
    return m


def fit_cover(img: Image.Image, tw: int, th: int, zoom: float = 1.0) -> Image.Image:
    iw, ih = img.size
    scale = max(tw / iw, th / ih) * zoom
    nw, nh = int(round(iw * scale)), int(round(ih * scale))
    resized = img.resize((nw, nh), Image.Resampling.LANCZOS)
    left = (nw - tw) // 2
    top = int((nh - th) * 0.38)  # bias slightly upward to frame faces cleanly
    return resized.crop((left, top, left + tw, top + th))


def main():
    stems_dir = ROOT / "media" / "stems"
    podcast_dir = ROOT / "media" / "podcast"
    podcast_dir.mkdir(parents=True, exist_ok=True)

    # 1. Assemble 1.00x natural-speed MAI-Voice-2.1 timeline with clean 0.60s gaps
    lead_in = 0.90
    gap_sec = 0.62
    tail_out = 1.00

    cursor = lead_in
    loaded_turns = []
    for spec in TURNS_SPEC:
        arr = trim_silence(load_wav_mono_48k(stems_dir / spec["file"]))
        # Normalize each stem cleanly to -16 dBFS RMS (capped at -1 dBFS peak)
        rms = float(np.sqrt(np.mean(arr ** 2)) + 1e-9)
        target_rms = 0.16
        gain = min(target_rms / rms, 0.88 / (float(np.max(np.abs(arr))) + 1e-9))
        arr = (arr * gain).astype(np.float32)

        dur = len(arr) / SR
        start_ms = int(round(cursor * 1000))
        end_ms = int(round((cursor + dur) * 1000))
        loaded_turns.append({
            **spec,
            "audio": arr,
            "startSec": cursor,
            "endSec": cursor + dur,
            "startMs": start_ms,
            "endMs": end_ms,
        })
        cursor += dur + gap_sec

    total_sec = cursor - gap_sec + tail_out
    total_samples = int(math.ceil(total_sec * SR))
    noisy_start_sec = loaded_turns[4]["startSec"] - 0.35
    noisy_start_sample = int(noisy_start_sec * SR)

    dialogue = np.zeros(total_samples, dtype=np.float32)
    for t in loaded_turns:
        s0 = int(round(t["startSec"] * SR))
        s1 = min(total_samples, s0 + len(t["audio"]))
        dialogue[s0:s1] += t["audio"][: s1 - s0]

    ambience = synth_ambience(total_samples, noisy_start_sample)
    mixed = np.clip(dialogue + ambience, -0.96, 0.96)

    # Write 48kHz stereo WAV mix
    mix_wav = podcast_dir / "podcast-mix.wav"
    pcm16 = (mixed * 32767.0).astype(np.int16)
    stereo = np.stack([pcm16, pcm16], axis=1).reshape(-1)
    with wave.open(str(mix_wav), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(stereo.tobytes())

    # Save exact turn timings for script/reference/captions sync
    timings_out = {
        "durationSeconds": round(total_sec, 2),
        "noisyStartMs": int(round(loaded_turns[4]["startMs"])),
        "noisyEndMs": int(round(loaded_turns[7]["endMs"])),
        "turns": [
            {
                "id": t["id"],
                "character": SPEAKER_BY_ID[t["speaker"]]["name"],
                "speakerId": t["speaker"],
                "startMs": t["startMs"],
                "endMs": t["endMs"],
                "ambience": t["ambience"],
                "text": t["text"],
            }
            for t in loaded_turns
        ],
    }
    (podcast_dir / "turn-timings.json").write_text(json.dumps(timings_out, indent=2), encoding="utf-8")
    print(f"Mixed audio: {total_sec:.2f}s ({len(loaded_turns)} turns, noisy starts at {noisy_start_sec:.2f}s)")

    # 2. Precompute per-frame (30fps) 12-band audio spectrum/energy from the dialogue track
    total_frames = int(math.ceil(total_sec * FPS))
    spf = SR // FPS  # 1600 samples per frame
    n_bars = 12
    bar_energies = np.zeros((total_frames, n_bars), dtype=np.float32)
    frame_rms = np.zeros(total_frames, dtype=np.float32)

    for fi in range(total_frames):
        s0 = fi * spf
        s1 = min(total_samples, s0 + spf)
        chunk = dialogue[s0:s1]
        if len(chunk) < 64:
            continue
        rms = float(np.sqrt(np.mean(chunk ** 2)))
        frame_rms[fi] = rms
        if rms > 0.006:
            spec_fft = np.abs(np.fft.rfft(chunk * np.hanning(len(chunk))))
            # Map speech frequencies (120 Hz - 4200 Hz) into 12 visually lively bars
            freqs = np.fft.rfftfreq(len(chunk), d=1.0 / SR)
            edges = np.geomspace(120.0, 4200.0, n_bars + 1)
            for bi in range(n_bars):
                m = (freqs >= edges[bi]) & (freqs < edges[bi + 1])
                val = float(np.mean(spec_fft[m])) if np.any(m) else 0.0
                # Soft log compression for broadcast equalizer feel
                bar_energies[fi, bi] = min(1.0, math.log1p(val * 0.22) / 2.2)

    # Smooth bar energies temporally (fast attack, gentle decay)
    for fi in range(1, total_frames):
        for bi in range(n_bars):
            prev = bar_energies[fi - 1, bi]
            curr = bar_energies[fi, bi]
            bar_energies[fi, bi] = curr if curr > prev else prev * 0.68 + curr * 0.32

    # 3. Pre-load & pre-render base + active + dimmed portraits for each tile
    HEADER_H = 54
    FOOTER_H = 32
    PAD_X = 24
    PAD_Y = 14
    GAP = 16
    TILE_W = (W - PAD_X * 2 - GAP) // 2  # 608
    TILE_H = (H - HEADER_H - FOOTER_H - PAD_Y * 2 - GAP) // 2  # 295
    RADIUS = 16

    tile_mask = rounded_mask(TILE_W, TILE_H, RADIUS)
    tile_rects = {}
    portraits_idle = {}
    portraits_active = {}

    for sp in SPEAKERS:
        gx, gy = sp["grid"]
        x = PAD_X + gx * (TILE_W + GAP)
        y = HEADER_H + PAD_Y + gy * (TILE_H + GAP)
        tile_rects[sp["id"]] = (x, y, TILE_W, TILE_H)

        raw_img = Image.open(podcast_dir / f"{sp['id']}.png").convert("RGB")
        # Idle: subtly dimmed (84% brightness) so active speaker pops
        idle_crop = fit_cover(raw_img, TILE_W, TILE_H, zoom=1.00)
        portraits_idle[sp["id"]] = ImageEnhance.Brightness(idle_crop).enhance(0.84)
        # Active: crisp 104% brightness + slight 2.5% zoom-in
        act_crop = fit_cover(raw_img, TILE_W, TILE_H, zoom=1.028)
        portraits_active[sp["id"]] = ImageEnhance.Brightness(act_crop).enhance(1.04)

    # Pre-build subtle bottom gradient overlay for tile nameplates
    grad = Image.new("RGBA", (TILE_W, 84), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    for row in range(84):
        alpha = int(190 * (row / 83.0) ** 1.45)
        gd.line([(0, row), (TILE_W, row)], fill=(9, 15, 24, alpha))

    f_title = load_font(17, bold=True)
    f_sub = load_font(13, bold=False)
    f_pill = load_font(12, bold=True)
    f_name = load_font(18, bold=True)
    f_role = load_font(12, bold=False)
    f_time = load_font(14, bold=True)

    # Subtle decorative snowfall dots in background canvas
    rng_snow = np.random.default_rng(7)
    snow_x = rng_snow.uniform(0, W, 38)
    snow_y = rng_snow.uniform(0, H, 38)
    snow_s = rng_snow.uniform(1.2, 2.8, 38)
    snow_v = rng_snow.uniform(14.0, 32.0, 38)

    # 4. Stream raw RGB24 frames directly into FFmpeg + mux podcast-mix.wav
    temp_mp4 = podcast_dir / "holiday-dig-out-temp.mp4"
    ffmpeg_cmd = [
        FFMPEG, "-y", "-v", "error",
        "-f", "rawvideo", "-vcodec", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{W}x{H}", "-r", str(FPS), "-i", "pipe:0",
        "-i", str(mix_wav),
        "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-ar", str(SR),
        "-movflags", "+faststart",
        "-shortest",
        str(temp_mp4),
    ]
    proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE)

    # Background base frame
    BG_COLOR = (12, 20, 32)  # #0c1420 deep warm editorial navy

    for fi in range(total_frames):
        t_sec = fi / FPS
        t_ms = t_sec * 1000.0

        # Determine active speaker at this exact millisecond
        active_turn = None
        for tr in loaded_turns:
            if tr["startMs"] <= t_ms <= tr["endMs"]:
                active_turn = tr
                break
        active_id = active_turn["speaker"] if active_turn else None
        is_noisy = t_sec >= noisy_start_sec

        frame = Image.new("RGB", (W, H), BG_COLOR)
        draw = ImageDraw.Draw(frame, "RGBA")

        # Gentle background snowfall specks in gutters
        for si in range(len(snow_x)):
            sx = (snow_x[si] + math.sin(t_sec * 0.7 + si) * 8.0) % W
            sy = (snow_y[si] + t_sec * snow_v[si]) % H
            r = snow_s[si]
            draw.ellipse([sx - r, sy - r, sx + r, sy + r], fill=(216, 233, 248, 55))

        # --- HEADER BAR ---
        draw.rectangle([0, 0, W, HEADER_H], fill=(16, 26, 42, 245))
        draw.line([(0, HEADER_H - 1), (W, HEADER_H - 1)], fill=(255, 255, 255, 22), width=1)

        # Pulsing REC indicator
        pulse = 0.55 + 0.45 * math.sin(t_sec * 4.2)
        rec_alpha = int(140 + 115 * pulse)
        draw.ellipse([24, 21, 36, 33], fill=(231, 76, 60, rec_alpha))
        draw.text((44, 17), "THE HOLIDAY PODCAST", font=f_title, fill=(247, 244, 238))
        draw.text((246, 20), "EP. 12 · HOLIDAY PLANS CHECK-IN", font=f_sub, fill=(154, 173, 196))

        # Right-side audio condition pill + timecode
        pill_text = "REMOTE MARKET AMBIENCE" if is_noisy else "CLEAN STUDIO AUDIO"
        pill_bg = (236, 112, 99, 46) if is_noisy else (82, 190, 128, 42)
        pill_border = (236, 112, 99, 190) if is_noisy else (82, 190, 128, 170)
        pill_fg = (255, 195, 188) if is_noisy else (169, 235, 196)
        pill_w = 196 if is_noisy else 166
        pill_x = W - 122 - pill_w
        draw.rounded_rectangle([pill_x, 14, pill_x + pill_w, 40], radius=13, fill=pill_bg, outline=pill_border, width=1)
        draw.ellipse([pill_x + 11, 23, pill_x + 19, 31], fill=pill_border)
        draw.text((pill_x + 25, 19), pill_text, font=f_pill, fill=pill_fg)

        mm, ss = divmod(int(t_sec), 60)
        tmm, tss = divmod(int(total_sec), 60)
        draw.text((W - 108, 18), f"{mm:02d}:{ss:02d} / {tmm:02d}:{tss:02d}", font=f_time, fill=(214, 224, 236))

        # --- 4 STUDIO TILES ---
        for sp in SPEAKERS:
            sid = sp["id"]
            x, y, tw, th = tile_rects[sid]
            is_act = (sid == active_id)
            col = sp["color"]

            # Soft outer glow when active
            if is_act:
                draw.rounded_rectangle(
                    [x - 4, y - 4, x + tw + 4, y + th + 4],
                    radius=RADIUS + 4,
                    fill=(col[0], col[1], col[2], 55),
                )

            tile_img = portraits_active[sid] if is_act else portraits_idle[sid]
            frame.paste(tile_img, (x, y), tile_mask)

            # Bottom vignette for crisp text readability
            frame.paste(grad, (x, y + th - 84), grad)

            # Crisp border
            border_col = (col[0], col[1], col[2], 255) if is_act else (255, 255, 255, 36)
            border_w = 4 if is_act else 1
            draw.rounded_rectangle([x, y, x + tw - 1, y + th - 1], radius=RADIUS, outline=border_col, width=border_w)

            # Top-left LIVE REMOTE badge on Luis
            if sp["remote"]:
                bx, by = x + 14, y + 12
                draw.rounded_rectangle([bx, by, bx + 112, by + 24], radius=12, fill=(14, 22, 34, 195), outline=(236, 112, 99, 175), width=1)
                draw.ellipse([bx + 10, by + 8, bx + 18, by + 16], fill=(236, 112, 99, 255))
                draw.text((bx + 24, by + 5), "LIVE REMOTE", font=f_pill, fill=(255, 214, 208))

            # Top-right SPEAKING pill when active
            if is_act:
                sx, sy = x + tw - 110, y + 12
                draw.rounded_rectangle([sx, sy, sx + 96, sy + 24], radius=12, fill=(col[0], col[1], col[2], 235))
                draw.text((sx + 16, sy + 5), "SPEAKING", font=f_pill, fill=(14, 20, 30))

            # Bottom-left nameplate
            nx, ny = x + 16, y + th - 50
            draw.ellipse([nx, ny + 7, nx + 10, ny + 17], fill=(col[0], col[1], col[2], 255 if is_act else 160))
            draw.text((nx + 18, ny), sp["name"], font=f_name, fill=(250, 248, 244))
            draw.text((nx + 18, ny + 22), sp["role"], font=f_role, fill=(195, 209, 224))

            # Bottom-right 12-bar real-time audio-reactive waveform
            wf_x = x + tw - 16 - n_bars * 8
            wf_base_y = y + th - 18
            for bi in range(n_bars):
                bx0 = wf_x + bi * 8
                if is_act:
                    bh = max(4, int(round(bar_energies[fi, bi] * 36)))
                    bar_fill = (col[0], col[1], col[2], 235)
                else:
                    bh = 4
                    bar_fill = (255, 255, 255, 55)
                draw.rounded_rectangle([bx0, wf_base_y - bh, bx0 + 5, wf_base_y], radius=2, fill=bar_fill)

        # --- FOOTER TIMELINE BAR ---
        fy = H - FOOTER_H
        draw.rectangle([0, fy, W, H], fill=(16, 26, 42, 245))
        bar_x0, bar_x1 = PAD_X, W - PAD_X
        bar_y0, bar_y1 = fy + 11, fy + 21
        bar_w = bar_x1 - bar_x0
        draw.rounded_rectangle([bar_x0, bar_y0, bar_x1, bar_y1], radius=5, fill=(32, 46, 68, 255))

        # Color-coded turn blocks on timeline
        for tr in loaded_turns:
            tx0 = bar_x0 + int((tr["startSec"] / total_sec) * bar_w)
            tx1 = bar_x0 + int((tr["endSec"] / total_sec) * bar_w)
            tc = SPEAKER_BY_ID[tr["speaker"]]["color"]
            alpha = 245 if (active_turn and active_turn["id"] == tr["id"]) else 135
            draw.rounded_rectangle([tx0, bar_y0, max(tx0 + 3, tx1), bar_y1], radius=4, fill=(tc[0], tc[1], tc[2], alpha))

        # Playhead marker
        px = bar_x0 + int((t_sec / total_sec) * bar_w)
        draw.rounded_rectangle([px - 2, bar_y0 - 3, px + 2, bar_y1 + 3], radius=2, fill=(255, 255, 255, 255))

        proc.stdin.write(frame.tobytes())

    proc.stdin.close()
    rc = proc.wait()
    if rc != 0:
        raise RuntimeError(f"FFmpeg exited with code {rc}")

    # Copy safely over media/holiday-dig-out.mp4 (avoids Windows EPERM if server holds handle)
    final_mp4 = ROOT / "media" / "holiday-dig-out.mp4"
    shutil.copyfile(temp_mp4, final_mp4)
    temp_mp4.unlink(missing_ok=True)
    print(f"Wrote {final_mp4} ({final_mp4.stat().st_size / 1024:.0f} KB)")

    # Extract 16kHz mono PCM WAV directly from the final MP4 for blind MAI-Transcribe-2
    extracted_wav = ROOT / "media" / "extracted-soundtrack.wav"
    temp_wav = podcast_dir / "extracted-temp.wav"
    subprocess.check_call([
        FFMPEG, "-y", "-v", "error",
        "-i", str(final_mp4),
        "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le",
        str(temp_wav),
    ])
    shutil.copyfile(temp_wav, extracted_wav)
    temp_wav.unlink(missing_ok=True)
    print(f"Extracted {extracted_wav} ({extracted_wav.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
