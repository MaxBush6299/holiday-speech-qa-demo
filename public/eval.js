/**
 * Pure evaluation helpers for The Great Holiday Dig-Out.
 * Keeps word accuracy completely separate from speaker attribution,
 * and maps anonymous speaker IDs to reference characters ONCE PER RUN (never per line).
 */

export function formatMs(ms) {
  if (typeof ms !== 'number' || Number.isNaN(ms)) return '--:--.-';
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = (totalSec % 60).toFixed(1).padStart(4, '0');
  return `${String(mins).padStart(2, '0')}:${secs}`;
}

export function normalizeWords(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[—–-]/g, ' ')
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Word-level Levenshtein alignment between reference text and hypothesis text.
 * Returns counts of matched, missed (deleted), added (inserted), and changed (substituted) words,
 * plus token-level diff ops for display. Completely independent of speaker IDs.
 */
export function diffWords(refText, hypText) {
  const ref = normalizeWords(refText);
  const hyp = normalizeWords(hypText);
  const m = ref.length;
  const n = hyp.length;

  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (ref[i - 1] === hyp[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        dp[i][j] = 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  const ops = [];
  let i = m;
  let j = n;
  let matched = 0;
  let missed = 0;
  let added = 0;
  let changed = 0;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && ref[i - 1] === hyp[j - 1]) {
      ops.push({ type: 'match', ref: ref[i - 1], hyp: hyp[j - 1] });
      matched++;
      i--;
      j--;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      ops.push({ type: 'changed', ref: ref[i - 1], hyp: hyp[j - 1] });
      changed++;
      i--;
      j--;
    } else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      ops.push({ type: 'missed', ref: ref[i - 1], hyp: null });
      missed++;
      i--;
    } else {
      ops.push({ type: 'added', ref: null, hyp: hyp[j - 1] });
      added++;
      j--;
    }
  }

  ops.reverse();
  const totalRef = ref.length || 1;
  const wer = (missed + added + changed) / totalRef;

  return {
    refCount: ref.length,
    hypCount: hyp.length,
    matched,
    missed,
    added,
    changed,
    wer,
    ops
  };
}

function overlapMs(aStart, aEnd, bStart, bEnd) {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

/**
 * Aligns STT phrases to human-reference turns by time overlap, then computes
 * ONE global mapping from anonymous Speaker ID -> Reference Character for the entire run.
 * Exposes speaker swaps, splits, and merges without modifying raw STT output.
 */
export function evaluateSpeakersOncePerRun(referenceTurns, sttPhrases) {
  const phrases = Array.isArray(sttPhrases) ? sttPhrases : [];
  const refs = Array.isArray(referenceTurns) ? referenceTurns : [];

  // Step 1: align each STT phrase to best-overlapping reference turn
  const aligned = phrases.map((p, idx) => {
    const pStart = p.offsetMilliseconds ?? 0;
    const pEnd = pStart + (p.durationMilliseconds ?? 0);
    let bestRef = null;
    let bestOverlap = -1;
    for (const r of refs) {
      const ov = overlapMs(pStart, pEnd, r.startMs, r.endMs);
      if (ov > bestOverlap) {
        bestOverlap = ov;
        bestRef = r;
      }
    }
    const rawSpeaker = p.speaker !== undefined && p.speaker !== null ? `Speaker ${p.speaker}` : null;
    return {
      index: idx,
      phrase: p,
      startMs: pStart,
      endMs: pEnd,
      rawSpeaker,
      refTurn: bestOverlap > 0 ? bestRef : null,
      overlapMs: Math.max(0, bestOverlap)
    };
  });

  // Step 2: accumulate overlap matrix [rawSpeaker][character] -> ms
  const matrix = new Map();
  const charToSpeakers = new Map();

  for (const item of aligned) {
    if (!item.rawSpeaker || !item.refTurn) continue;
    const ch = item.refTurn.character;
    if (!matrix.has(item.rawSpeaker)) matrix.set(item.rawSpeaker, new Map());
    const row = matrix.get(item.rawSpeaker);
    row.set(ch, (row.get(ch) || 0) + item.overlapMs);

    if (!charToSpeakers.has(ch)) charToSpeakers.set(ch, new Set());
    charToSpeakers.get(ch).add(item.rawSpeaker);
  }

  // Step 3: greedy global 1-to-1 assignment (once per run, highest overlap first)
  // If an extra anonymous speaker remains (a split), map it to its highest-overlap character and flag as split.
  const pairs = [];
  for (const [spk, row] of matrix.entries()) {
    for (const [ch, ms] of row.entries()) {
      pairs.push({ spk, ch, ms });
    }
  }
  pairs.sort((a, b) => b.ms - a.ms);

  const speakerToChar = new Map();
  const usedChars = new Set();

  for (const { spk, ch } of pairs) {
    if (!speakerToChar.has(spk) && !usedChars.has(ch)) {
      speakerToChar.set(spk, ch);
      usedChars.add(ch);
    }
  }

  // Any remaining speakers (splits) map to their strongest overlapping character
  const splitSpeakers = new Set();
  for (const [spk, row] of matrix.entries()) {
    if (!speakerToChar.has(spk)) {
      let bestCh = null;
      let bestMs = -1;
      for (const [ch, ms] of row.entries()) {
        if (ms > bestMs) {
          bestMs = ms;
          bestCh = ch;
        }
      }
      if (bestCh) {
        speakerToChar.set(spk, bestCh);
        splitSpeakers.add(spk);
      }
    }
  }

  // Detect merges (one anonymous speaker ID assigned across multiple reference characters)
  const mergedSpeakers = new Set();
  for (const [spk, row] of matrix.entries()) {
    if (row.size > 1) mergedSpeakers.add(spk);
  }

  // Step 4: score each aligned phrase using the SINGLE run-level map
  let correctCount = 0;
  let errorCount = 0;
  const rows = aligned.map((item) => {
    const mappedChar = item.rawSpeaker ? speakerToChar.get(item.rawSpeaker) || null : null;
    const expectedChar = item.refTurn ? item.refTurn.character : null;
    let status = 'unlabeled';
    if (item.rawSpeaker && expectedChar) {
      if (mappedChar === expectedChar && !splitSpeakers.has(item.rawSpeaker)) {
        status = 'match';
        correctCount++;
      } else if (mappedChar === expectedChar && splitSpeakers.has(item.rawSpeaker)) {
        status = 'split';
        errorCount++;
      } else {
        status = 'swap';
        errorCount++;
      }
    }
    return {
      ...item,
      mappedChar,
      expectedChar,
      status
    };
  });

  // Check returning-speaker exchange (first 3 reference turns: Maya -> Ben -> Maya)
  const turn1 = rows.find((r) => r.refTurn?.id === 'ref-1');
  const turn2 = rows.find((r) => r.refTurn?.id === 'ref-2');
  const turn3 = rows.find((r) => r.refTurn?.id === 'ref-3');
  const returningSpeakerCheck = {
    t1Speaker: turn1?.rawSpeaker || null,
    t2Speaker: turn2?.rawSpeaker || null,
    t3Speaker: turn3?.rawSpeaker || null,
    consistent: Boolean(
      turn1?.rawSpeaker &&
        turn2?.rawSpeaker &&
        turn3?.rawSpeaker &&
        turn1.rawSpeaker === turn3.rawSpeaker &&
        turn1.rawSpeaker !== turn2.rawSpeaker
    )
  };

  const splitCharacters = [...charToSpeakers.entries()]
    .filter(([, set]) => set.size > 1)
    .map(([ch, set]) => ({ character: ch, speakers: [...set] }));

  return {
    speakerMap: Object.fromEntries(speakerToChar.entries()),
    rows,
    correctCount,
    errorCount,
    totalAttributed: correctCount + errorCount,
    mergedSpeakers: [...mergedSpeakers],
    splitCharacters,
    returningSpeakerCheck
  };
}
