import { formatMs, diffWords, evaluateSpeakersOncePerRun } from './eval.js';

const state = {
  bundle: null,
  activeView: 'home',
  captionsEnabled: true,
  previewFixturesOptIn: false,
  revealedOff: false,
  revealedOn: false,
  compareOpen: false,
  compareTab: 'eval',
  freshResult: null,
  freshInFlight: false,
  activeSegmentKey: null,
  playerMode: 'storyboard' // 'mp4' when authentic MP4 exists, else 'storyboard'
};

const sharedAudio = document.getElementById('shared-audio');
let activeVideoEl = null;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getMediaEl() {
  return state.playerMode === 'mp4' && activeVideoEl ? activeVideoEl : sharedAudio;
}

function getCurrentTimeMs() {
  const el = getMediaEl();
  return el ? (el.currentTime || 0) * 1000 : 0;
}

function getDurationMs() {
  const el = getMediaEl();
  if (el && Number.isFinite(el.duration) && el.duration > 0) return el.duration * 1000;
  return (state.bundle?.script?.durationSeconds || 68.5) * 1000;
}

function seekToMs(ms, autoPlay = true) {
  const el = getMediaEl();
  if (!el) return;
  const targetSec = Math.max(0, ms / 1000);
  el.currentTime = targetSec;
  if (autoPlay) {
    el.play().catch(() => {});
  }
  syncPlayerUI();
}

function togglePlayPause() {
  const el = getMediaEl();
  if (!el) return;
  if (el.paused) {
    el.play().catch(() => {});
  } else {
    el.pause();
  }
  syncPlayerUI();
}

function findTurnAtMs(ms) {
  const turns = state.bundle?.script?.turns || [];
  return turns.find((t) => ms >= t.startMs && ms <= t.endMs) || null;
}

function renderPlayerStage(containerId) {
  const container = document.getElementById(containerId);
  if (!container || !state.bundle) return;

  const isMp4 = state.playerMode === 'mp4';
  const durationMs = getDurationMs();

  if (isMp4) {
    container.innerHTML = `
      <video class="film-video" controls preload="metadata" crossorigin="anonymous">
        <source src="./media/holiday-dig-out.mp4" type="video/mp4">
        <track kind="captions" src="./evidence/captions.vtt" srclang="en" label="English captions" default>
      </video>
      <div class="player-controls">
        <button class="btn btn-sm" data-action="toggle-captions" aria-pressed="${state.captionsEnabled}">
          Captions: ${state.captionsEnabled ? 'ON' : 'OFF'}
        </button>
        <span class="time-readout" data-role="time-readout">00:00.0 / ${formatMs(durationMs)}</span>
      </div>
    `;
    const vid = container.querySelector('video');
    vid.addEventListener('timeupdate', syncPlayerUI);
    vid.addEventListener('play', syncPlayerUI);
    vid.addEventListener('pause', syncPlayerUI);
    if (vid.textTracks?.[0]) {
      vid.textTracks[0].mode = state.captionsEnabled ? 'showing' : 'hidden';
    }
    if (containerId === 'home-player-stage' && state.activeView === 'home') activeVideoEl = vid;
    if (containerId === 'lab-player-stage' && state.activeView === 'lab') activeVideoEl = vid;
  } else {
    container.innerHTML = `
      <div class="storyboard-canvas">
        <div class="storyboard-top">
          <span class="storyboard-badge">Development Storyboard — Visual Generation Pending Stage 2 Approval</span>
          <span class="pill" data-role="ambience-pill">Quiet Morning</span>
        </div>
        <div class="storyboard-scene-box">
          <div style="font-size: 0.78rem; color: var(--amber); font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;" data-role="shot-label">
            Opening Wide Shot — Maple Street, 7:15 AM
          </div>
          <p class="storyboard-shot-note" data-role="shot-note">
            Blue morning snow, warm amber porch windows, and four neighbors clearing the path to the community center.
          </p>
        </div>
        <div style="font-size: 0.78rem; color: #0b1626; font-weight: 700; text-align: right;">
          Synced to extracted mixed soundtrack (dev tone fixture)
        </div>
      </div>
      <div class="caption-bar" data-role="caption-bar" aria-live="polite">
        <span class="muted">Press Play to preview the 68-second storyboard and captions.</span>
      </div>
      <div class="player-controls">
        <button class="btn btn-primary btn-sm" data-action="play-pause">Play</button>
        <input type="range" class="player-scrubber" data-role="scrubber" min="0" max="${Math.round(durationMs)}" value="0" aria-label="Seek timeline">
        <span class="time-readout" data-role="time-readout">00:00.0 / ${formatMs(durationMs)}</span>
        <button class="btn btn-sm" data-action="toggle-captions" aria-pressed="${state.captionsEnabled}">
          Captions: ${state.captionsEnabled ? 'ON' : 'OFF'}
        </button>
      </div>
    `;
  }

  container.querySelector('[data-action="play-pause"]')?.addEventListener('click', togglePlayPause);
  container.querySelector('[data-action="toggle-captions"]')?.addEventListener('click', () => {
    state.captionsEnabled = !state.captionsEnabled;
    document.querySelectorAll('[data-action="toggle-captions"]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(state.captionsEnabled));
      btn.textContent = `Captions: ${state.captionsEnabled ? 'ON' : 'OFF'}`;
    });
    document.querySelectorAll('video').forEach((v) => {
      if (v.textTracks?.[0]) v.textTracks[0].mode = state.captionsEnabled ? 'showing' : 'hidden';
    });
    syncPlayerUI();
  });
  container.querySelector('[data-role="scrubber"]')?.addEventListener('input', (e) => {
    seekToMs(Number(e.target.value), false);
  });
}

function syncPlayerUI() {
  const el = getMediaEl();
  const ms = getCurrentTimeMs();
  const dur = getDurationMs();
  const turn = findTurnAtMs(ms);
  const paused = !el || el.paused;

  document.querySelectorAll('[data-action="play-pause"]').forEach((btn) => {
    btn.textContent = paused ? 'Play' : 'Pause';
  });

  document.querySelectorAll('[data-role="scrubber"]').forEach((slider) => {
    slider.max = String(Math.round(dur));
    slider.value = String(Math.round(ms));
  });

  document.querySelectorAll('[data-role="time-readout"]').forEach((elOut) => {
    elOut.textContent = `${formatMs(ms)} / ${formatMs(dur)}`;
  });

  document.querySelectorAll('[data-role="shot-label"]').forEach((lbl) => {
    lbl.textContent = turn
      ? `Turn ${turn.id.toUpperCase()} (${formatMs(turn.startMs)} – ${formatMs(turn.endMs)})`
      : 'Snowy Holiday Street — Twilight Walk-and-Talk';
  });

  document.querySelectorAll('[data-role="shot-note"]').forEach((note) => {
    note.textContent = turn
      ? turn.shotNote
      : 'Four friends strolling down a snowy holiday street toward the glowing market plaza.';
  });

  document.querySelectorAll('[data-role="ambience-pill"]').forEach((pill) => {
    const isNoisy = ms >= 28600;
    pill.textContent = isNoisy ? 'Ambience: Holiday Market Plaza' : 'Ambience: Crisp Snowy Street';
    pill.className = isNoisy ? 'pill pill-fresh' : 'pill';
  });

  document.querySelectorAll('[data-role="caption-bar"]').forEach((bar) => {
    bar.hidden = !state.captionsEnabled;
    if (!state.captionsEnabled) return;
    if (turn) {
      // Accessible captions show spoken words without revealing speaker names
      const prefix = ms >= 28600 ? '[Holiday market & bells] ' : '';
      bar.textContent = `${prefix}${turn.text}`;
    } else {
      bar.innerHTML = '<span class="muted">[Snowy street ambience]</span>';
    }
  });

  // Highlight active timestamped segment in Transcription Lab
  document.querySelectorAll('.segment-item').forEach((btn) => {
    const start = Number(btn.dataset.startMs);
    const end = Number(btn.dataset.endMs);
    btn.classList.toggle('is-active', ms >= start && ms <= end);
  });
}

function renderHeaderAndBanner() {
  const { integrity, manifest, freshRunConfigured } = state.bundle;
  const pills = document.getElementById('header-pills');
  const banner = document.getElementById('global-banner');

  const pillList = [];
  if (integrity.isAuthentic) {
    pillList.push(`<span class="pill pill-authentic">Recorded playback: Authentic</span>`);
  } else {
    pillList.push(`<span class="pill pill-fixture">Stage 1: Development Fixtures</span>`);
  }
  if (integrity.isStale) {
    pillList.push(`<span class="pill pill-stale">Stale capture</span>`);
  }
  pillList.push(
    freshRunConfigured
      ? `<span class="pill pill-fresh">Fresh run: Ready</span>`
      : `<span class="pill">Fresh run: Optional (No Azure key)</span>`
  );
  pills.innerHTML = pillList.join('');

  if (integrity.isStale) {
    banner.hidden = false;
    banner.className = 'global-banner banner-stale';
    banner.innerHTML = `
      <div>
        <strong>Capture staleness warning:</strong> ${escapeHtml(integrity.reasons.join(' '))}
      </div>
      <span class="mono">Run npm run capture &amp;&amp; npm run verify</span>
    `;
  } else if (!integrity.isAuthentic) {
    banner.hidden = false;
    banner.className = 'global-banner';
    banner.innerHTML = `
      <div>
        <strong>Stage 1 Shell Active (Labeled Development Fixtures &amp; Storyboard):</strong>
        ${escapeHtml(manifest.fixtureNotice || 'Genuine MAI-Voice-2.1 and MAI-Transcribe-2 captures are not bundled yet.')}
      </div>
      <span class="pill pill-fixture">No paid inference run yet</span>
    `;
  } else {
    banner.hidden = true;
  }
}

function renderHome() {
  const { script } = state.bundle;
  document.getElementById('story-setting').textContent = script.setting;
  renderPlayerStage('home-player-stage');

  const castGrid = document.getElementById('home-cast-grid');
  castGrid.innerHTML = script.cast
    .map(
      (c) => `
      <div class="cast-card">
        <div>
          <span class="cast-dot" style="background:${escapeHtml(c.color)}"></span>
          <strong>${escapeHtml(c.name)}</strong>
        </div>
        <p class="muted" style="margin:0; font-size:0.88rem;">${escapeHtml(c.role)}</p>
        <div class="voice-id">${escapeHtml(c.voiceName)}</div>
      </div>
    `
    )
    .join('');
}

function renderBehindTheScenes() {
  const { script, manifest, integrity } = state.bundle;

  const steps = [
    {
      num: 'Step 1 — Script',
      title: 'AI-Assisted Holiday Podcast Script',
      tool: 'LLM scriptwriting + human edit',
      detail: '45-second 4-host virtual holiday podcast with 8 natural non-overlapping turns, a clean Maya → Ben → Maya exchange, and a remote holiday market call-in.'
    },
    {
      num: 'Step 2 — Voices',
      title: 'Four Synthetic Voices',
      tool: 'Azure Speech MAI-Voice-2.1',
      detail: 'Four distinct prebuilt voices (Harper, Ethan, Olivia, Grant)—one per host at 1.00× natural studio speed, zero voice cloning.'
    },
    {
      num: 'Step 3 — Visuals & Mix',
      title: 'Studio Portraits, Live Waveforms & Mix',
      tool: manifest.video.visualTool || 'MAI-Image-2.7-Flash + FFmpeg Reactive Studio',
      detail: 'Four cohesive MAI-Image-2.7-Flash studio portraits rendered into a 2×2 broadcast grid with millisecond-accurate active-speaker borders and real-time audio waveforms.'
    },
    {
      num: 'Step 4 — Export',
      title: 'Final MP4 & Blind Extraction',
      tool: 'FFmpeg single-track WAV export',
      detail: 'The transcription input is extracted solely from the final MP4—never from isolated dialogue stems, script, or captions.'
    }
  ];

  document.getElementById('bts-pipeline').innerHTML = steps
    .map(
      (s) => `
      <div class="pipeline-step">
        <div class="step-num">${escapeHtml(s.num)}</div>
        <h3 style="margin:0.25rem 0 0.35rem; font-size:1rem;">${escapeHtml(s.title)}</h3>
        <div class="voice-id" style="margin-bottom:0.5rem;">${escapeHtml(s.tool)}</div>
        <p class="muted" style="margin:0; font-size:0.86rem;">${escapeHtml(s.detail)}</p>
      </div>
    `
    )
    .join('');

  const modePill = document.getElementById('bts-voice-mode-pill');
  modePill.textContent = integrity.isAuthentic ? 'Authentic MAI-Voice-2.1 samples' : 'Development tone fixtures (pre-Stage 3)';
  modePill.className = integrity.isAuthentic ? 'pill pill-authentic' : 'pill pill-fixture';

  document.getElementById('bts-audition-grid').innerHTML = script.cast
    .map((c) => {
      const line = script.turns[c.auditionLineIndex];
      return `
        <div class="cast-card">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
            <div>
              <span class="cast-dot" style="background:${escapeHtml(c.color)}"></span>
              <strong>${escapeHtml(c.name)}</strong>
              <span class="muted" style="font-size:0.84rem;">— ${escapeHtml(c.role)}</span>
            </div>
            <span class="voice-id">${escapeHtml(c.voiceName)}</span>
          </div>
          <blockquote style="margin:0.35rem 0; padding-left:0.75rem; border-left:3px solid ${escapeHtml(c.color)}; color:var(--snow-ice); font-size:0.9rem;">
            “${escapeHtml(line.text)}”
          </blockquote>
          <audio controls preload="none" src="./${escapeHtml(c.auditionFile)}" style="width:100%; height:36px;" aria-label="Audition ${escapeHtml(c.name)} voice sample"></audio>
        </div>
      `;
    })
    .join('');

  document.getElementById('bts-extraction-cmd').textContent = manifest.extractedAudio.extractionCommand;
}

function canShowRecordedData() {
  return Boolean(state.bundle?.integrity?.isAuthentic || state.previewFixturesOptIn);
}

function renderSegments(phrases, showSpeakers, sourceTag) {
  if (!Array.isArray(phrases) || phrases.length === 0) {
    return '<p class="muted">No timestamped segments returned.</p>';
  }
  return `
    <div class="segment-list" role="list">
      ${phrases
        .map((p, idx) => {
          const startMs = p.offsetMilliseconds ?? 0;
          const endMs = startMs + (p.durationMilliseconds ?? 0);
          const isNoisy = startMs >= 29000;
          const spk = p.speaker !== undefined && p.speaker !== null ? p.speaker : null;
          const spkClass = spk !== null ? `spk-${Math.abs(Number(spk)) % 5}` : 'spk-none';
          return `
            <button
              type="button"
              class="segment-item ${isNoisy ? 'is-noisy' : ''}"
              data-start-ms="${startMs}"
              data-end-ms="${endMs}"
              data-source="${escapeHtml(sourceTag)}"
              aria-label="Seek to ${formatMs(startMs)}${showSpeakers && spk !== null ? ', Speaker ' + spk : ''}: ${escapeHtml(p.text)}"
            >
              <div class="segment-meta">
                <span class="timestamp-chip">${formatMs(startMs)} – ${formatMs(endMs)}</span>
                ${
                  showSpeakers && spk !== null
                    ? `<span class="speaker-badge ${spkClass}">Speaker ${escapeHtml(spk)}</span>`
                    : `<span class="speaker-badge">No speaker label</span>`
                }
                ${isNoisy ? '<span class="pill pill-fresh" style="padding:0.05rem 0.45rem; font-size:0.7rem;">Noisy passage</span>' : ''}
                ${idx < 3 ? '<span class="pill" style="padding:0.05rem 0.45rem; font-size:0.7rem;">Returning-speaker window</span>' : ''}
              </div>
              <div>${escapeHtml(p.text)}</div>
            </button>
          `;
        })
        .join('')}
    </div>
  `;
}

function bindSegmentClicks(rootEl) {
  rootEl.querySelectorAll('.segment-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      seekToMs(Number(btn.dataset.startMs), true);
    });
  });
}

function renderLab() {
  const { integrity, captures, manifest } = state.bundle;
  const noticeEl = document.getElementById('lab-availability-notice');

  const btnOff = document.getElementById('btn-reveal-off');
  const btnOn = document.getElementById('btn-reveal-on');
  const btnCompare = document.getElementById('btn-toggle-compare');

  if (!integrity.isAuthentic && !state.previewFixturesOptIn) {
    noticeEl.innerHTML = `
      <div class="alert-box alert-warning">
        <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.75rem;">
          <div>
            <strong>Recorded run unavailable</strong> — Genuine <code>MAI-Transcribe-2</code> captures have not been bundled yet.
            Per evidence-honesty rules, development fixtures are hidden by default so they cannot be mistaken for authentic model output.
          </div>
          <button id="btn-opt-in-fixtures" class="btn btn-sm btn-primary">Preview Stage 1 development fixtures</button>
        </div>
      </div>
    `;
    document.getElementById('btn-opt-in-fixtures')?.addEventListener('click', () => {
      state.previewFixturesOptIn = true;
      renderLab();
    });

    btnOff.disabled = true;
    btnOn.disabled = true;
    btnCompare.disabled = true;
    document.getElementById('pill-run-a').textContent = 'Recorded run unavailable';
    document.getElementById('pill-run-a').className = 'pill pill-fixture';
    document.getElementById('pill-run-b').textContent = 'Recorded run unavailable';
    document.getElementById('pill-run-b').className = 'pill pill-fixture';
    document.getElementById('content-run-a').innerHTML =
      '<p class="muted"><strong>Recorded run unavailable.</strong> Capture authentic Azure responses in Stage 3, or click <em>Preview Stage 1 development fixtures</em> above to test the UI shell.</p>';
    document.getElementById('content-run-b').innerHTML =
      '<p class="muted"><strong>Recorded run unavailable.</strong></p>';
    return;
  }

  if (!integrity.isAuthentic && state.previewFixturesOptIn) {
    noticeEl.innerHTML = `
      <div class="alert-box alert-warning">
        <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.75rem;">
          <div>
            <strong>Previewing Development Fixtures (NOT authentic Azure output):</strong>
            All interactions, click-to-seek, and word/speaker diffs are active for Stage 1 testing.
          </div>
          <button id="btn-opt-out-fixtures" class="btn btn-sm">Hide fixtures</button>
        </div>
      </div>
    `;
    document.getElementById('btn-opt-out-fixtures')?.addEventListener('click', () => {
      state.previewFixturesOptIn = false;
      state.revealedOff = false;
      state.revealedOn = false;
      state.compareOpen = false;
      renderLab();
    });
  } else {
    noticeEl.innerHTML = '';
  }

  btnOff.disabled = false;
  btnOn.disabled = !state.revealedOff;
  btnCompare.disabled = !state.revealedOn;

  const badgeLabel = integrity.isAuthentic ? 'Recorded run' : 'Fixture preview';
  const badgeClass = integrity.isAuthentic ? 'pill pill-authentic' : 'pill pill-fixture';

  const pillA = document.getElementById('pill-run-a');
  const contentA = document.getElementById('content-run-a');
  if (state.revealedOff) {
    pillA.textContent = badgeLabel;
    pillA.className = badgeClass;
    contentA.innerHTML = renderSegments(captures.diarizationOff?.phrases, false, 'runA');
    bindSegmentClicks(contentA);
  } else {
    pillA.textContent = 'Hidden';
    pillA.className = 'pill';
    contentA.innerHTML =
      '<p class="muted">Click <strong>1. Reveal Diarization Off</strong> to inspect the baseline transcript without speaker attribution.</p>';
  }

  const pillB = document.getElementById('pill-run-b');
  const contentB = document.getElementById('content-run-b');
  if (state.revealedOn) {
    pillB.textContent = badgeLabel;
    pillB.className = badgeClass;
    contentB.innerHTML = renderSegments(captures.diarizationOn?.phrases, true, 'runB');
    bindSegmentClicks(contentB);
  } else {
    pillB.textContent = 'Hidden';
    pillB.className = 'pill';
    contentB.innerHTML =
      '<p class="muted">Reveal Run A first, then click <strong>2. Reveal Diarization On</strong> to see anonymous speaker labels appear.</p>';
  }

  // Fresh Run panel
  const freshPanel = document.getElementById('panel-fresh-run');
  if (state.freshResult) {
    freshPanel.hidden = false;
    document.getElementById('fresh-run-meta').textContent =
      `Captured ${new Date(state.freshResult.capturedAt).toLocaleString()} · Model: ${state.freshResult.model} · API ${state.freshResult.apiVersion} · Audio SHA-256: ${state.freshResult.submittedAudioSha256.slice(0, 12)}…`;
    const freshContent = document.getElementById('content-fresh-run');
    freshContent.innerHTML = renderSegments(state.freshResult.rawResponse?.phrases, true, 'fresh');
    bindSegmentClicks(freshContent);
  } else {
    freshPanel.hidden = true;
  }

  // Comparison panel
  const comparePanel = document.getElementById('panel-comparison');
  comparePanel.hidden = !state.compareOpen;
  if (state.compareOpen) {
    renderComparisonContent();
  }

  // Highlight active audio hash match
  if (manifest?.runs?.diarizationOff?.submittedAudioSha256) {
    syncPlayerUI();
  }
}

function renderComparisonContent() {
  const { script, humanReference, captures, manifest, integrity } = state.bundle;
  const container = document.getElementById('content-comparison');

  document.querySelectorAll('[data-compare-tab]').forEach((btn) => {
    btn.classList.toggle('btn-primary', btn.dataset.compareTab === state.compareTab);
  });

  if (state.compareTab === 'script') {
    container.innerHTML = `
      <p class="muted">Production script (character names shown here, never sent to the transcription runner):</p>
      <table class="eval-table">
        <thead><tr><th>Time</th><th>Character</th><th>Ambience</th><th>Script Line</th></tr></thead>
        <tbody>
          ${script.turns
            .map(
              (t) => `
              <tr>
                <td class="mono"><button class="btn btn-sm" data-seek-ms="${t.startMs}">${formatMs(t.startMs)}</button></td>
                <td><strong>${escapeHtml(t.character)}</strong></td>
                <td class="muted">${escapeHtml(t.ambience)}</td>
                <td>${escapeHtml(t.text)}</td>
              </tr>
            `
            )
            .join('')}
        </tbody>
      </table>
    `;
    container.querySelectorAll('[data-seek-ms]').forEach((b) =>
      b.addEventListener('click', () => seekToMs(Number(b.dataset.seekMs), true))
    );
    return;
  }

  if (state.compareTab === 'reference') {
    container.innerHTML = `
      ${
        humanReference.isFixture
          ? `<div class="alert-box alert-warning"><strong>${escapeHtml(humanReference.status)}</strong></div>`
          : `<div class="alert-box alert-success">Human-reviewed reference by ${escapeHtml(humanReference.reviewedBy)} (${escapeHtml(humanReference.reviewedAt)})</div>`
      }
      <table class="eval-table">
        <thead><tr><th>Time</th><th>Character</th><th>Condition</th><th>Words Actually Spoken</th></tr></thead>
        <tbody>
          ${humanReference.turns
            .map(
              (t) => `
              <tr>
                <td class="mono"><button class="btn btn-sm" data-seek-ms="${t.startMs}">${formatMs(t.startMs)} – ${formatMs(t.endMs)}</button></td>
                <td><strong>${escapeHtml(t.character)}</strong></td>
                <td>${escapeHtml(t.condition)}</td>
                <td>${escapeHtml(t.spokenText)}</td>
              </tr>
            `
            )
            .join('')}
        </tbody>
      </table>
    `;
    container.querySelectorAll('[data-seek-ms]').forEach((b) =>
      b.addEventListener('click', () => seekToMs(Number(b.dataset.seekMs), true))
    );
    return;
  }

  if (state.compareTab === 'manifest') {
    container.innerHTML = `
      <div class="evidence-grid">
        <div class="metric-box">
          <div class="muted">Asset Mode</div>
          <div class="metric-value">${escapeHtml(manifest.assetMode)}</div>
        </div>
        <div class="metric-box">
          <div class="muted">Same Audio Submitted (Run A = Run B)</div>
          <div class="metric-value">${integrity.sameAudioSubmitted ? 'YES' : 'NO'}</div>
        </div>
        <div class="metric-box">
          <div class="muted">Capture Freshness</div>
          <div class="metric-value">${integrity.isStale ? 'STALE' : 'VERIFIED'}</div>
        </div>
      </div>
      <table class="eval-table" style="margin-top:0.85rem;">
        <tbody>
          <tr><th>Video Path</th><td class="mono">${escapeHtml(manifest.video.path)} (${integrity.videoPresent ? 'present' : 'not present yet'})</td></tr>
          <tr><th>Video SHA-256</th><td class="mono">${escapeHtml(integrity.liveVideoHash || '—')}</td></tr>
          <tr><th>Extracted Audio Path</th><td class="mono">${escapeHtml(manifest.extractedAudio.path)}</td></tr>
          <tr><th>Live Audio SHA-256</th><td class="mono">${escapeHtml(integrity.liveAudioHash || '—')}</td></tr>
          <tr><th>Run A (Off) Audio SHA-256</th><td class="mono">${escapeHtml(manifest.runs.diarizationOff.submittedAudioSha256)} (${escapeHtml(manifest.runs.diarizationOff.captureDate)})</td></tr>
          <tr><th>Run B (On) Audio SHA-256</th><td class="mono">${escapeHtml(manifest.runs.diarizationOn.submittedAudioSha256)} (${escapeHtml(manifest.runs.diarizationOn.captureDate)})</td></tr>
          <tr><th>Model &amp; API Version</th><td class="mono">${escapeHtml(manifest.runs.diarizationOn.model)} · api-version=${escapeHtml(manifest.runs.diarizationOn.apiVersion)}</td></tr>
        </tbody>
      </table>
    `;
    return;
  }

  // Default tab: 'eval' — Separate Word Accuracy & Once-per-Run Speaker Attribution
  const evalTarget = state.freshResult ? state.freshResult.rawResponse : captures.diarizationOn;
  const evalTargetLabel = state.freshResult ? 'Fresh Run (Diarization On)' : 'Recorded Run B (Diarization On)';
  const refFullText = humanReference.turns.map((t) => t.spokenText).join(' ');
  const hypFullText = (evalTarget?.phrases || []).map((p) => p.text).join(' ');
  const wordEval = diffWords(refFullText, hypFullText);
  const spkEval = evaluateSpeakersOncePerRun(humanReference.turns, evalTarget?.phrases || []);

  const mapEntries = Object.entries(spkEval.speakerMap);
  const ret = spkEval.returningSpeakerCheck;

  container.innerHTML = `
    <p class="muted" style="margin-top:0;">Evaluating: <strong>${escapeHtml(evalTargetLabel)}</strong> against Human Reference (raw STT labels remain untouched).</p>

    <div class="evidence-grid">
      <div class="metric-box">
        <div class="muted">Word Accuracy (Independent of Speakers)</div>
        <div class="metric-value">${Math.max(0, (1 - wordEval.wer) * 100).toFixed(1)}%</div>
        <div class="muted" style="font-size:0.78rem;">
          Matched: ${wordEval.matched} · Missed: ${wordEval.missed} · Added: ${wordEval.added} · Changed: ${wordEval.changed}
        </div>
      </div>
      <div class="metric-box">
        <div class="muted">Speaker Attribution (Once-per-Run Map)</div>
        <div class="metric-value">${spkEval.correctCount} / ${spkEval.totalAttributed}</div>
        <div class="muted" style="font-size:0.78rem;">
          Errors: ${spkEval.errorCount} · Merges: ${spkEval.mergedSpeakers.length} · Splits: ${spkEval.splitCharacters.length}
        </div>
      </div>
      <div class="metric-box">
        <div class="muted">Returning-Speaker Check (Maya → Ben → Maya)</div>
        <div class="metric-value">${ret.consistent ? 'CONSISTENT' : 'INCONSISTENT'}</div>
        <div class="muted" style="font-size:0.78rem;">
          t1: ${escapeHtml(ret.t1Speaker || '—')} → t2: ${escapeHtml(ret.t2Speaker || '—')} → t3: ${escapeHtml(ret.t3Speaker || '—')}
        </div>
      </div>
    </div>

    <div class="card-subtle" style="margin-top:0.9rem;">
      <strong>Evaluation-Only Global Speaker Map (mapped once per run, never per line):</strong>
      <div class="btn-row" style="margin-top:0.45rem;">
        ${
          mapEntries.length
            ? mapEntries
                .map(([spk, ch]) => `<span class="pill">${escapeHtml(spk)} → <strong>${escapeHtml(ch)}</strong></span>`)
                .join('')
            : '<span class="muted">No speaker labels available.</span>'
        }
      </div>
    </div>

    <h4 style="margin:1rem 0 0.45rem;">1. Word-Level Diff (Independent of Speaker IDs)</h4>
    <div class="card-subtle" style="line-height:1.9;">
      ${wordEval.ops
        .map((op) => {
          if (op.type === 'match') return `<span>${escapeHtml(op.hyp)} </span>`;
          if (op.type === 'missed') return `<span class="diff-word diff-missed" title="Missed word">${escapeHtml(op.ref)}</span>`;
          if (op.type === 'added') return `<span class="diff-word diff-added" title="Added word">+${escapeHtml(op.hyp)}</span>`;
          return `<span class="diff-word diff-changed" title="Changed from '${escapeHtml(op.ref)}'">${escapeHtml(op.ref)}→${escapeHtml(op.hyp)}</span>`;
        })
        .join(' ')}
    </div>

    <h4 style="margin:1rem 0 0.45rem;">2. Turn-by-Turn Speaker Attribution Audit</h4>
    <table class="eval-table">
      <thead><tr><th>Time</th><th>Raw STT Label</th><th>Run-Level Mapped</th><th>Human Reference</th><th>Status</th></tr></thead>
      <tbody>
        ${spkEval.rows
          .map(
            (r) => `
            <tr>
              <td class="mono"><button class="btn btn-sm" data-seek-ms="${r.startMs}">${formatMs(r.startMs)}</button></td>
              <td>${escapeHtml(r.rawSpeaker || '—')}</td>
              <td>${escapeHtml(r.mappedChar || '—')}</td>
              <td><strong>${escapeHtml(r.expectedChar || '—')}</strong></td>
              <td>
                ${
                  r.status === 'match'
                    ? '<span class="pill pill-authentic">Match</span>'
                    : r.status === 'split'
                    ? '<span class="pill pill-fixture">Speaker Split</span>'
                    : '<span class="pill pill-stale">Speaker Swap / Merge</span>'
                }
              </td>
            </tr>
          `
          )
          .join('')}
      </tbody>
    </table>
  `;

  container.querySelectorAll('[data-seek-ms]').forEach((b) =>
    b.addEventListener('click', () => seekToMs(Number(b.dataset.seekMs), true))
  );
}

async function runFreshTranscription() {
  if (state.freshInFlight) return;
  const btn = document.getElementById('btn-fresh-run');
  const errBox = document.getElementById('lab-fresh-error');

  if (state.bundle?.staticHosted) {
    errBox.hidden = false;
    errBox.innerHTML = `<strong>Static GitHub Pages hosting:</strong> Live fresh runs require running the local Node server (<code>npm start</code>) with Azure Speech credentials. Authentic recorded playback (Run A &amp; Run B) is fully active here.`;
    return;
  }

  state.freshInFlight = true;
  btn.disabled = true;
  btn.textContent = 'Running fresh Azure Speech request…';
  errBox.hidden = true;

  try {
    const res = await fetch('./api/transcribe-fresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    const data = await res.json();
    if (!res.ok) {
      errBox.hidden = false;
      errBox.innerHTML = `
        <strong>Fresh run failed (${escapeHtml(data.error || 'error')}):</strong>
        ${escapeHtml(data.message || 'Unknown error.')}
        ${data.detail ? `<div class="mono" style="margin-top:0.4rem;">${escapeHtml(data.detail)}</div>` : ''}
      `;
      return;
    }
    state.freshResult = data;
    renderLab();
  } catch (err) {
    errBox.hidden = false;
    errBox.innerHTML = `<strong>Fresh run failed:</strong> ${escapeHtml(err.message)}. Recorded playback remains available.`;
  } finally {
    state.freshInFlight = false;
    btn.disabled = false;
    btn.textContent = 'Run transcription again (Fresh run)';
  }
}

function switchView(viewId) {
  state.activeView = viewId;
  document.querySelectorAll('.nav-tab').forEach((tab) => {
    tab.setAttribute('aria-selected', String(tab.dataset.view === viewId));
  });
  document.querySelectorAll('.view-panel').forEach((panel) => {
    panel.hidden = panel.id !== `view-${viewId}`;
  });

  if (state.playerMode === 'mp4') {
    if (viewId === 'home') activeVideoEl = document.querySelector('#home-player-stage video');
    if (viewId === 'lab') activeVideoEl = document.querySelector('#lab-player-stage video');
  }
  syncPlayerUI();
}

async function init() {
  let res = await fetch('./api/bundle').catch(() => null);
  if (!res || !res.ok || !(res.headers.get('content-type') || '').includes('application/json')) {
    res = await fetch('./bundle.json');
  }
  state.bundle = await res.json();

  state.playerMode = state.bundle.integrity.videoPresent ? 'mp4' : 'storyboard';
  sharedAudio.src = `./${state.bundle.manifest.extractedAudio.path}`;
  sharedAudio.addEventListener('timeupdate', syncPlayerUI);
  sharedAudio.addEventListener('play', syncPlayerUI);
  sharedAudio.addEventListener('pause', syncPlayerUI);
  sharedAudio.addEventListener('loadedmetadata', syncPlayerUI);

  renderHeaderAndBanner();
  renderHome();
  renderBehindTheScenes();
  renderPlayerStage('lab-player-stage');
  renderLab();

  // Navigation listeners
  document.querySelectorAll('.nav-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchView(tab.dataset.view));
  });
  document.querySelectorAll('[data-jump-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.jumpView));
  });

  // Lab controls
  document.getElementById('btn-reveal-off').addEventListener('click', () => {
    if (!canShowRecordedData()) return;
    state.revealedOff = true;
    renderLab();
  });

  document.getElementById('btn-reveal-on').addEventListener('click', () => {
    if (!canShowRecordedData() || !state.revealedOff) return;
    state.revealedOn = true;
    renderLab();
  });

  document.getElementById('btn-toggle-compare').addEventListener('click', () => {
    if (!state.revealedOn) return;
    state.compareOpen = !state.compareOpen;
    renderLab();
  });

  document.querySelectorAll('[data-compare-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.compareTab = btn.dataset.compareTab;
      renderComparisonContent();
    });
  });

  document.getElementById('btn-jump-returning').addEventListener('click', () => {
    const startMs = state.bundle.script.highlights.returningSpeakerExchange.startMs;
    seekToMs(startMs, true);
  });

  document.getElementById('btn-jump-noisy').addEventListener('click', () => {
    const startMs = state.bundle.script.highlights.noisyPassage.startMs;
    seekToMs(startMs, true);
  });

  const homeCiderBtn = document.getElementById('btn-home-jump-cider');
  if (homeCiderBtn) {
    homeCiderBtn.addEventListener('click', () => seekToMs(27200, true));
  }

  const teachingLabBtn = document.getElementById('btn-teaching-jump-lab');
  if (teachingLabBtn) {
    teachingLabBtn.addEventListener('click', () => {
      switchView('lab');
      if (canShowRecordedData()) {
        state.revealedOff = true;
        state.revealedOn = true;
        state.compareOpen = true;
        renderLab();
      }
      setTimeout(() => seekToMs(27200, true), 120);
    });
  }

  document.getElementById('btn-fresh-run').addEventListener('click', runFreshTranscription);
}

init().catch((err) => {
  document.getElementById('global-banner').hidden = false;
  document.getElementById('global-banner').className = 'global-banner banner-stale';
  document.getElementById('global-banner').textContent = `Failed to load demo bundle: ${err.message}`;
});
