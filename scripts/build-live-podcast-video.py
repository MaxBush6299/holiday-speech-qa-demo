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

HEADER_H = 54
FOOTER_H = 32
PAD_X = 24
PAD_Y = 14
GAP = 16
TILE_W = (W - PAD_X * 2 - GAP) // 2  # 608
TILE_H = (H - HEADER_H - FOOTER_H - PAD_Y * 2 - GAP) // 2  # 295
RADIUS = 16

SPEAKERS = [
    {"id": "maya",  "name": "Maya",  "role": "Host · Studio A",          "color": (245, 176, 65),  "hex": "#f5b041", "grid": (0, 0), "remote": False},
    {"id": "ben",   "name": "Ben",   "role": "Co-Host · Studio B",       "color": (93, 173, 226),  "hex": "#5dade2", "grid": (1, 0), "remote": False},
    {"id": "priya", "name": "Priya", "role": "Guest · Fireplace Studio", "color": (82, 190, 128),  "hex": "#52be80", "grid": (0, 1), "remote": False},
    {"id": "luis",  "name": "Luis",  "role": "Remote · Holiday Market",  "color": (236, 112, 99),  "hex": "#ec7063", "grid": (1, 1), "remote": True},
]
SPEAKER_BY_ID = {s["id"]: s for s in SPEAKERS}

TURNS_SPEC = [
    {"id": "t1", "speaker": "maya",  "clip": "t1-maya.mp4",  "ambience": "studio-clean",   "text": "Welcome back to the Holiday Check-In! Quick honesty round—how's everyone's holiday prep actually going this week?"},
    {"id": "t2", "speaker": "ben",   "clip": "t2-ben.mp4",   "ambience": "studio-clean",   "text": "Honestly? Terrible. I bought wrapping paper yesterday, lost the tape, and now I'm just considering gift bags for everyone."},
    {"id": "t3", "speaker": "maya",  "clip": "t3-maya.mp4",  "ambience": "studio-clean",   "text": "Honestly, gift bags are underrated. Priya, tell me you're at least keeping it together over there?"},
    {"id": "t4", "speaker": "priya", "clip": "t4-priya.mp4", "ambience": "studio-clean",   "text": "Oh, barely. My oven decided to quit last night, so Christmas dinner might be slow-cooker chili and a lot of confidence."},
    {"id": "t5", "speaker": "luis",  "clip": "t5-luis.mp4",  "ambience": "holiday-market", "text": "Hey everyone, calling in live from the downtown market! It's freezing out here, and the line for hot cider is already around the block."},
    {"id": "t6", "speaker": "ben",   "clip": "t6-ben.mp4",   "ambience": "holiday-market", "text": "Wait, Luis—if you're already in line, can you grab me a spiced cider? I'll pay you back when you thaw out."},
    {"id": "t7", "speaker": "priya", "clip": "t7-priya.mp4", "ambience": "holiday-market", "text": "Forget cider, grab a spare turkey if they have one! My relatives arrive in three hours."},
    {"id": "t8", "speaker": "luis",  "clip": "t8-luis.mp4",  "ambience": "holiday-market", "text": "No turkeys out here, Priya, just roasted chestnuts and carolers—I'll bring a bag to save dinner!"},
]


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


def decode_audio_48k(video_path: Path) -> np.ndarray:
    cmd = [FFMPEG, "-v", "error", "-i", str(video_path), "-vn", "-ac", "1", "-ar", str(SR), "-f", "f32le", "pipe:1"]
    raw = subprocess.check_output(cmd)
    return np.frombuffer(raw, dtype=np.float32).copy()


def decode_video_frames(video_path: Path, ss: float = 0.0, dur: float | None = None, dim: float = 1.0) -> list[Image.Image]:
    """Decode video frames scaled & center-cropped to TILE_W x TILE_H at FPS."""
    vf = f"fps={FPS},scale={TILE_W}:{TILE_H}:force_original_aspect_ratio=increase,crop={TILE_W}:{TILE_H}"
    cmd = [FFMPEG, "-v", "error"]
    if ss > 0:
        cmd += ["-ss", f"{ss:.4f}"]
    cmd += ["-i", str(video_path)]
    if dur is not None:
        cmd += ["-t", f"{dur:.4f}"]
    cmd += ["-vf", vf, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]
    raw = subprocess.check_output(cmd)
    frame_bytes = TILE_W * TILE_H * 3
    n = len(raw) // frame_bytes
    frames = []
    for i in range(n):
        img = Image.frombytes("RGB", (TILE_W, TILE_H), raw[i * frame_bytes : (i + 1) * frame_bytes])
        if abs(dim - 1.0) > 0.01:
            img = ImageEnhance.Brightness(img).enhance(dim)
        frames.append(img)
    return frames


def detect_speech_bounds(arr: np.ndarray, pad_pre: float = 0.14, pad_post: float = 0.30) -> tuple[float, float]:
    """Find active speech window in a Kling native-audio clip using 20ms RMS blocks."""
    win = int(0.02 * SR)
    n_blocks = len(arr) // win
    if n_blocks == 0:
        return 0.0, len(arr) / SR
    blocks = arr[: n_blocks * win].reshape(n_blocks, win)
    rms = np.sqrt(np.mean(blocks ** 2, axis=1))
    peak_rms = float(np.max(rms)) + 1e-9
    # Adaptive threshold: 8% of peak RMS (floor 0.012) cleanly ignores quiet room/wind bed
    thresh = max(0.012, peak_rms * 0.085)
    active = np.where(rms > thresh)[0]
    if len(active) == 0:
        return 0.0, len(arr) / SR
    s_sec = max(0.0, active[0] * 0.02 - pad_pre)
    e_sec = min(len(arr) / SR, (active[-1] + 1) * 0.02 + pad_post)
    return s_sec, e_sec


def synth_ambience(total_samples: int, noisy_start_sample: int) -> np.ndarray:
    rng = np.random.default_rng(42)
    t = np.arange(total_samples, dtype=np.float32) / SR
    k = np.ones(24, dtype=np.float32) / 24.0
    studio_bed = np.convolve(rng.normal(0.0, 1.0, total_samples).astype(np.float32), k, mode="same") * 0.003

    k_wind = np.ones(64, dtype=np.float32) / 64.0
    wind = np.convolve(rng.normal(0.0, 1.0, total_samples).astype(np.float32), k_wind, mode="same")
    wind_mod = 0.65 + 0.35 * np.sin(2.0 * np.pi * 0.22 * t)
    market_bed = wind * wind_mod * 0.028

    fade = int(0.8 * SR)
    mask = np.zeros(total_samples, dtype=np.float32)
    if noisy_start_sample < total_samples:
        f_end = min(total_samples, noisy_start_sample + fade)
        mask[noisy_start_sample:f_end] = np.linspace(0.0, 1.0, f_end - noisy_start_sample, dtype=np.float32)
        mask[f_end:] = 1.0

    # Brief warm intro chime (0.05s - 0.75s)
    intro = np.zeros(total_samples, dtype=np.float32)
    for idx_n, freq in enumerate([523.25, 659.25, 783.99]):
        s0 = int((0.05 + idx_n * 0.13) * SR)
        dur = int(0.65 * SR)
        s1 = min(total_samples, s0 + dur)
        lt = np.arange(s1 - s0, dtype=np.float32) / SR
        env = np.exp(-lt * 5.2) * (1.0 - np.exp(-lt * 80.0))
        intro[s0:s1] += np.sin(2 * np.pi * freq * lt) * env * 0.028

    bed = studio_bed + mask * market_bed + intro
    fo = int(0.5 * SR)
    bed[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)
    return bed


def main():
    podcast_dir = ROOT / "media" / "podcast"
    cells_dir = podcast_dir / "cells"

    # 1. Load 4 silent idle loops as seamless ping-pong frame buffers
    print("Loading 4 idle listening loops...")
    idle_loops: dict[str, list[Image.Image]] = {}
    for sp in SPEAKERS:
        sid = sp["id"]
        fwd = decode_video_frames(cells_dir / f"idle-{sid}.mp4", dim=0.86)
        # Ping-pong (exclude duplicate endpoints) for seamless infinite listening loop
        pingpong = fwd + fwd[-2:0:-1] if len(fwd) > 2 else fwd
        idle_loops[sid] = pingpong
        print(f"  idle-{sid}: {len(fwd)} frames -> {len(pingpong)} ping-pong loop frames")

    # 2. Load & speech-trim all 8 speaking clips (keeping audio & video 100% locked!)
    lead_in = 0.85
    gap_sec = 0.58
    tail_out = 0.90

    cursor = lead_in
    loaded_turns = []
    print("Loading & trimming 8 lip-synced speaking clips...")
    for spec in TURNS_SPEC:
        clip_path = cells_dir / spec["clip"]
        raw_audio = decode_audio_48k(clip_path)
        s_sec, e_sec = detect_speech_bounds(raw_audio)
        dur_sec = max(1.0, e_sec - s_sec)

        s_samp = int(round(s_sec * SR))
        e_samp = min(len(raw_audio), int(round(e_sec * SR)))
        aud = raw_audio[s_samp:e_samp].copy()

        # Normalize level cleanly across all 4 hosts
        rms = float(np.sqrt(np.mean(aud ** 2)) + 1e-9)
        gain = min(0.16 / rms, 0.88 / (float(np.max(np.abs(aud))) + 1e-9))
        aud = (aud * gain).astype(np.float32)

        # Micro fade 25ms in/out for zero clicks
        f = min(int(0.025 * SR), len(aud) // 6)
        if f > 0:
            aud[:f] *= np.linspace(0.0, 1.0, f, dtype=np.float32)
            aud[-f:] *= np.linspace(1.0, 0.0, f, dtype=np.float32)

        vid_frames = decode_video_frames(clip_path, ss=s_sec, dur=dur_sec, dim=1.03)
        actual_dur = len(aud) / SR
        start_ms = int(round(cursor * 1000))
        end_ms = int(round((cursor + actual_dur) * 1000))

        loaded_turns.append({
            **spec,
            "audio": aud,
            "frames": vid_frames,
            "startSec": cursor,
            "endSec": cursor + actual_dur,
            "startMs": start_ms,
            "endMs": end_ms,
            "startFrame": int(round(cursor * FPS)),
            "endFrame": int(round((cursor + actual_dur) * FPS)),
        })
        print(f"  {spec['id']} ({spec['speaker']}): trimmed {s_sec:.2f}s..{e_sec:.2f}s -> {actual_dur:.2f}s ({len(vid_frames)} frames) @ {cursor:.2f}s")
        cursor += actual_dur + gap_sec

    total_sec = cursor - gap_sec + tail_out
    total_samples = int(math.ceil(total_sec * SR))
    noisy_start_sec = loaded_turns[4]["startSec"] - 0.30
    noisy_start_sample = int(noisy_start_sec * SR)

    # 3. Mix master 48kHz soundtrack
    dialogue = np.zeros(total_samples, dtype=np.float32)
    for tr in loaded_turns:
        s0 = int(round(tr["startSec"] * SR))
        s1 = min(total_samples, s0 + len(tr["audio"]))
        dialogue[s0:s1] += tr["audio"][: s1 - s0]

    ambience = synth_ambience(total_samples, noisy_start_sample)
    mixed = np.clip(dialogue + ambience, -0.96, 0.96)

    mix_wav = podcast_dir / "podcast-live-mix.wav"
    pcm16 = (mixed * 32767.0).astype(np.int16)
    stereo = np.stack([pcm16, pcm16], axis=1).reshape(-1)
    with wave.open(str(mix_wav), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(stereo.tobytes())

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

    # 4. Precompute 12-bar real-time waveform energies from dialogue track
    total_frames = int(math.ceil(total_sec * FPS))
    spf = SR // FPS
    n_bars = 12
    bar_energies = np.zeros((total_frames, n_bars), dtype=np.float32)
    for fi in range(total_frames):
        s0 = fi * spf
        s1 = min(total_samples, s0 + spf)
        chunk = dialogue[s0:s1]
        if len(chunk) < 64:
            continue
        rms = float(np.sqrt(np.mean(chunk ** 2)))
        if rms > 0.008:
            spec_fft = np.abs(np.fft.rfft(chunk * np.hanning(len(chunk))))
            freqs = np.fft.rfftfreq(len(chunk), d=1.0 / SR)
            edges = np.geomspace(120.0, 4200.0, n_bars + 1)
            for bi in range(n_bars):
                m = (freqs >= edges[bi]) & (freqs < edges[bi + 1])
                val = float(np.mean(spec_fft[m])) if np.any(m) else 0.0
                bar_energies[fi, bi] = min(1.0, math.log1p(val * 0.22) / 2.2)

    for fi in range(1, total_frames):
        for bi in range(n_bars):
            prev = bar_energies[fi - 1, bi]
            curr = bar_energies[fi, bi]
            bar_energies[fi, bi] = curr if curr > prev else prev * 0.68 + curr * 0.32

    # 5. Composite 1280x720 @ 30fps live 2x2 studio grid into FFmpeg
    tile_mask = rounded_mask(TILE_W, TILE_H, RADIUS)
    tile_rects = {}
    for sp in SPEAKERS:
        gx, gy = sp["grid"]
        tile_rects[sp["id"]] = (PAD_X + gx * (TILE_W + GAP), HEADER_H + PAD_Y + gy * (TILE_H + GAP), TILE_W, TILE_H)

    grad = Image.new("RGBA", (TILE_W, 84), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    for row in range(84):
        alpha = int(185 * (row / 83.0) ** 1.45)
        gd.line([(0, row), (TILE_W, row)], fill=(9, 15, 24, alpha))

    f_title = load_font(17, bold=True)
    f_sub = load_font(13, bold=False)
    f_pill = load_font(12, bold=True)
    f_name = load_font(18, bold=True)
    f_role = load_font(12, bold=False)
    f_time = load_font(14, bold=True)

    temp_mp4 = podcast_dir / "holiday-dig-out-live-temp.mp4"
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
    BG_COLOR = (12, 20, 32)
    XFADE_FRAMES = 4  # 133ms silky crossfade between idle and speaking clip

    print(f"Rendering {total_frames} frames ({total_sec:.2f}s @ {FPS}fps)...")
    for fi in range(total_frames):
        t_sec = fi / FPS
        active_turn = None
        for tr in loaded_turns:
            if tr["startFrame"] <= fi < tr["endFrame"]:
                active_turn = tr
                break
        active_id = active_turn["speaker"] if active_turn else None
        is_noisy = t_sec >= noisy_start_sec

        frame = Image.new("RGB", (W, H), BG_COLOR)
        draw = ImageDraw.Draw(frame, "RGBA")

        # Header
        draw.rectangle([0, 0, W, HEADER_H], fill=(16, 26, 42, 245))
        draw.line([(0, HEADER_H - 1), (W, HEADER_H - 1)], fill=(255, 255, 255, 22), width=1)
        pulse = 0.55 + 0.45 * math.sin(t_sec * 4.2)
        draw.ellipse([24, 21, 36, 33], fill=(231, 76, 60, int(140 + 115 * pulse)))
        draw.text((44, 17), "THE HOLIDAY CHECK-IN", font=f_title, fill=(247, 244, 238))
        draw.text((254, 20), "EP. 12 · HOLIDAY PREP SURVIVAL GUIDE", font=f_sub, fill=(154, 173, 196))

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

        # 4 live video tiles
        for idx_s, sp in enumerate(SPEAKERS):
            sid = sp["id"]
            x, y, tw, th = tile_rects[sid]
            is_act = (sid == active_id)
            col = sp["color"]

            # Idle frame (offset each host's loop phase slightly so they don't nod in unison)
            loop = idle_loops[sid]
            idle_img = loop[(fi + idx_s * 27) % len(loop)]

            if is_act and active_turn is not None:
                local_f = fi - active_turn["startFrame"]
                spk_frames = active_turn["frames"]
                spk_img = spk_frames[min(local_f, len(spk_frames) - 1)]
                rem_f = active_turn["endFrame"] - 1 - fi
                if local_f < XFADE_FRAMES:
                    alpha = (local_f + 1) / (XFADE_FRAMES + 1)
                    tile_img = Image.blend(idle_img, spk_img, alpha)
                elif rem_f < XFADE_FRAMES:
                    alpha = (rem_f + 1) / (XFADE_FRAMES + 1)
                    tile_img = Image.blend(idle_img, spk_img, alpha)
                else:
                    tile_img = spk_img
            else:
                tile_img = idle_img

            if is_act:
                draw.rounded_rectangle(
                    [x - 4, y - 4, x + tw + 4, y + th + 4],
                    radius=RADIUS + 4,
                    fill=(col[0], col[1], col[2], 55),
                )

            frame.paste(tile_img, (x, y), tile_mask)
            frame.paste(grad, (x, y + th - 84), grad)

            border_col = (col[0], col[1], col[2], 255) if is_act else (255, 255, 255, 36)
            draw.rounded_rectangle([x, y, x + tw - 1, y + th - 1], radius=RADIUS, outline=border_col, width=4 if is_act else 1)

            if sp["remote"]:
                bx, by = x + 14, y + 12
                draw.rounded_rectangle([bx, by, bx + 112, by + 24], radius=12, fill=(14, 22, 34, 195), outline=(236, 112, 99, 175), width=1)
                draw.ellipse([bx + 10, by + 8, bx + 18, by + 16], fill=(236, 112, 99, 255))
                draw.text((bx + 24, by + 5), "LIVE REMOTE", font=f_pill, fill=(255, 214, 208))

            if is_act:
                sx, sy = x + tw - 110, y + 12
                draw.rounded_rectangle([sx, sy, sx + 96, sy + 24], radius=12, fill=(col[0], col[1], col[2], 235))
                draw.text((sx + 16, sy + 5), "SPEAKING", font=f_pill, fill=(14, 20, 30))

            nx, ny = x + 16, y + th - 50
            draw.ellipse([nx, ny + 7, nx + 10, ny + 17], fill=(col[0], col[1], col[2], 255 if is_act else 160))
            draw.text((nx + 18, ny), sp["name"], font=f_name, fill=(250, 248, 244))
            draw.text((nx + 18, ny + 22), sp["role"], font=f_role, fill=(195, 209, 224))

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

        # Footer timeline
        fy = H - FOOTER_H
        draw.rectangle([0, fy, W, H], fill=(16, 26, 42, 245))
        bar_x0, bar_x1 = PAD_X, W - PAD_X
        bar_y0, bar_y1 = fy + 11, fy + 21
        bar_w = bar_x1 - bar_x0
        draw.rounded_rectangle([bar_x0, bar_y0, bar_x1, bar_y1], radius=5, fill=(32, 46, 68, 255))
        for tr in loaded_turns:
            tx0 = bar_x0 + int((tr["startSec"] / total_sec) * bar_w)
            tx1 = bar_x0 + int((tr["endSec"] / total_sec) * bar_w)
            tc = SPEAKER_BY_ID[tr["speaker"]]["color"]
            alpha = 245 if (active_turn and active_turn["id"] == tr["id"]) else 135
            draw.rounded_rectangle([tx0, bar_y0, max(tx0 + 3, tx1), bar_y1], radius=4, fill=(tc[0], tc[1], tc[2], alpha))
        px = bar_x0 + int((t_sec / total_sec) * bar_w)
        draw.rounded_rectangle([px - 2, bar_y0 - 3, px + 2, bar_y1 + 3], radius=2, fill=(255, 255, 255, 255))

        proc.stdin.write(frame.tobytes())

    proc.stdin.close()
    rc = proc.wait()
    if rc != 0:
        raise RuntimeError(f"FFmpeg exited with code {rc}")

    final_mp4 = ROOT / "media" / "holiday-dig-out.mp4"
    shutil.copyfile(temp_mp4, final_mp4)
    temp_mp4.unlink(missing_ok=True)
    print(f"Wrote {final_mp4} ({final_mp4.stat().st_size / 1024 / 1024:.2f} MB)")

    extracted_wav = ROOT / "media" / "extracted-soundtrack.wav"
    temp_wav = podcast_dir / "extracted-live-temp.wav"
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
