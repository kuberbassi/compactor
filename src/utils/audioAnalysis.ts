/**
 * Studio-grade client-side audio key and BPM analysis powered by Essentia.js (WASM).
 *
 * BPM: Multi-segment energetic windowing + 3-estimator consensus
 *      (RhythmExtractor2013 'multifeature', 'degara', and PercivalBpmEstimator)
 *      with octave (half/double-time) disambiguation and web-audio-beat-detector fallback.
 * KEY: 36-bin high-resolution HPCP (44.1kHz, 8192/4096 full-band + 16384/8192 bass-band)
 *      across energetic segments with a 4-profile ensemble ('shaath', 'bgate', 'edma', 'temperley').
 */

import { analyze as analyzeBeat } from 'web-audio-beat-detector';
import type { Essentia as EssentiaType, VectorFloat, RhythmExtractorResult } from 'essentia.js';
import { EssentiaWASM } from 'essentia.js/dist/essentia-wasm.es.js';
import EssentiaCtor from 'essentia.js/dist/essentia.js-core.es.js';
import {
  markResourceBusy,
  markResourceIdle,
  registerManagedResource,
  touchManagedResource,
} from './resourceManager';

const ESSENTIA_RESOURCE_ID = 'essentia-analysis';
let essentiaRegistered = false;

export interface AudioAnalysisResult {
  bpm: number;
  key: string;
  camelot: string;
  mode: 'Major' | 'Minor';
  confidence: number;
  duration: number;
  sampleRate: number;
}

export const CAMELOT_MAP: Record<string, string> = {
  'C Major': '8B',  'A Minor': '8A',
  'G Major': '9B',  'E Minor': '9A',
  'D Major': '10B', 'B Minor': '10A',
  'A Major': '11B', 'F# Minor': '11A', 'F♯ Minor': '11A',
  'E Major': '12B', 'C# Minor': '12A', 'C♯ Minor': '12A',
  'B Major': '1B',  'G# Minor': '1A',  'G♯ Minor': '1A', 'Ab Minor': '1A', 'A♭ Minor': '1A',
  'F# Major': '2B', 'F♯ Major': '2B',  'Gb Major': '2B', 'G♭ Major': '2B', 'D# Minor': '2A', 'D♯ Minor': '2A', 'Eb Minor': '2A', 'E♭ Minor': '2A',
  'C# Major': '3B', 'C♯ Major': '3B',  'Db Major': '3B', 'D♭ Major': '3B', 'A# Minor': '3A', 'A♯ Minor': '3A', 'Bb Minor': '3A', 'B♭ Minor': '3A',
  'G# Major': '4B', 'G♯ Major': '4B',  'Ab Major': '4B', 'A♭ Major': '4B', 'F Minor': '4A',
  'D# Major': '5B', 'D♯ Major': '5B',  'Eb Major': '5B', 'E♭ Major': '5B', 'C Minor': '5A',
  'A# Major': '6B', 'A♯ Major': '6B',  'Bb Major': '6B', 'B♭ Major': '6B', 'G Minor': '6A',
  'F Major': '7B',  'D Minor': '7A',
};

const KEY_NAME_MAP: Record<string, string> = {
  c: 'C', 'c#': 'C♯', db: 'D♭',
  d: 'D', 'd#': 'D♯', eb: 'E♭',
  e: 'E',
  f: 'F', 'f#': 'F♯', gb: 'G♭',
  g: 'G', 'g#': 'G♯', ab: 'A♭',
  a: 'A', 'a#': 'A♯', bb: 'B♭',
  b: 'B',
};

type EssentiaWithPercival = EssentiaType & {
  PercivalBpmEstimator?: (
    signal: VectorFloat,
    frameSize?: number,
    frameSizeOSS?: number,
    hopSize?: number,
    hopSizeOSS?: number,
    maxBPM?: number,
    minBPM?: number,
    sampleRate?: number
  ) => { bpm: number };
};

let cachedEssentia: EssentiaWithPercival | null = null;
let readyPromise: Promise<void> | null = null;

export function releaseEssentiaEngine(): void {
  if (!cachedEssentia) return;
  try {
    (cachedEssentia as unknown as { shutdown?: () => void }).shutdown?.();
    (cachedEssentia as unknown as { delete?: () => void }).delete?.();
  } catch {
    // Safe WASM cleanup
  }
  cachedEssentia = null;
}

async function ensureEssentiaReady(): Promise<void> {
  if (typeof EssentiaWASM?.EssentiaJS === 'function') return;
  if (!readyPromise) {
    readyPromise = new Promise<void>((resolve, reject) => {
      const startedAt = Date.now();
      const prevInit = EssentiaWASM?.onRuntimeInitialized;
      if (EssentiaWASM) {
        EssentiaWASM.onRuntimeInitialized = () => {
          prevInit?.();
          if (typeof EssentiaWASM.EssentiaJS === 'function') {
            resolve();
          }
        };
      }
      const timer = setInterval(() => {
        if (typeof EssentiaWASM?.EssentiaJS === 'function') {
          clearInterval(timer);
          resolve();
        } else if (Date.now() - startedAt > 6000) {
          clearInterval(timer);
          reject(new Error('Timed out initializing Essentia WebAssembly runtime.'));
        }
      }, 25);
    });
  }
  return readyPromise;
}

function getEssentia(): EssentiaWithPercival {
  if (!essentiaRegistered) {
    essentiaRegistered = true;
    registerManagedResource({
      id: ESSENTIA_RESOURCE_ID,
      label: 'Essentia Audio Analysis WASM',
      idleTimeoutMs: 30_000,
      release: releaseEssentiaEngine,
    });
  }
  touchManagedResource(ESSENTIA_RESOURCE_ID);

  if (!cachedEssentia) {
    if (typeof EssentiaWASM?.EssentiaJS !== 'function') {
      throw new Error('Essentia WebAssembly runtime is still initializing.');
    }
    cachedEssentia = new EssentiaCtor(EssentiaWASM) as EssentiaWithPercival;
  }
  return cachedEssentia;
}

/**
 * Downmixes any AudioBuffer to mono and resamples to 44,100 Hz if needed.
 */
async function resampleTo44100MonoBuffer(buffer: AudioBuffer): Promise<AudioBuffer> {
  const targetSampleRate = 44100;
  const numChannels = Math.max(1, buffer.numberOfChannels);

  if (buffer.sampleRate === targetSampleRate) {
    if (numChannels === 1) return buffer;
    const mono = new Float32Array(buffer.length);
    const gain = 1 / numChannels;
    for (let ch = 0; ch < numChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < buffer.length; i++) {
        mono[i] += data[i] * gain;
      }
    }
    return {
      sampleRate: targetSampleRate,
      numberOfChannels: 1,
      length: mono.length,
      duration: mono.length / targetSampleRate,
      getChannelData: () => mono,
    } as unknown as AudioBuffer;
  }

  const targetLength = Math.max(1, Math.round(buffer.duration * targetSampleRate));
  const offlineCtx = new OfflineAudioContext(1, targetLength, targetSampleRate);
  const source = offlineCtx.createBufferSource();

  if (numChannels > 1) {
    const monoBuf = offlineCtx.createBuffer(1, buffer.length, buffer.sampleRate);
    const monoData = monoBuf.getChannelData(0);
    const gain = 1 / numChannels;
    for (let ch = 0; ch < numChannels; ch++) {
      const chData = buffer.getChannelData(ch);
      for (let i = 0; i < buffer.length; i++) {
        monoData[i] += chData[i] * gain;
      }
    }
    source.buffer = monoBuf;
  } else {
    source.buffer = buffer;
  }

  source.connect(offlineCtx.destination);
  source.start(0);
  return offlineCtx.startRendering();
}

interface AudioSegment {
  pcm: Float32Array;
  rmsWeight: number;
}

/**
 * Selects up to `maxSegments` high-energy non-overlapping windows from a 44.1kHz mono PCM array,
 * skipping silent intros/outros that degrade key & BPM accuracy.
 */
function extractEnergeticSegments(
  pcm: Float32Array,
  sampleRate: number,
  segmentSeconds: number,
  maxSegments: number
): AudioSegment[] {
  const segLen = Math.round(segmentSeconds * sampleRate);
  if (pcm.length <= segLen * 1.25) {
    return [{ pcm, rmsWeight: 1 }];
  }

  const step = Math.round(segLen * 0.5);
  const candidates: Array<{ start: number; end: number; rms: number }> = [];

  for (let start = 0; start + segLen <= pcm.length; start += step) {
    let sumSq = 0;
    // Stride by 8 samples for fast O(N/8) RMS estimation
    let count = 0;
    for (let i = start; i < start + segLen; i += 8) {
      const v = pcm[i];
      sumSq += v * v;
      count++;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    candidates.push({ start, end: start + segLen, rms });
  }

  if (candidates.length === 0) {
    return [{ pcm, rmsWeight: 1 }];
  }

  const maxRms = Math.max(...candidates.map(c => c.rms), 1e-6);
  candidates.sort((a, b) => b.rms - a.rms);

  const chosen: AudioSegment[] = [];
  const chosenRanges: Array<{ start: number; end: number }> = [];

  for (const cand of candidates) {
    if (chosen.length >= maxSegments) break;
    if (cand.rms < maxRms * 0.12 && chosen.length > 0) break;
    const overlaps = chosenRanges.some(r => cand.start < r.end && cand.end > r.start);
    if (overlaps) continue;
    chosenRanges.push({ start: cand.start, end: cand.end });
    chosen.push({
      pcm: pcm.subarray(cand.start, cand.end),
      rmsWeight: Math.max(0.25, cand.rms / maxRms),
    });
  }

  return chosen.length > 0 ? chosen : [{ pcm, rmsWeight: 1 }];
}

const KEY_PROFILES: Array<{ name: 'shaath' | 'bgate' | 'edma' | 'temperley'; weight: number }> = [
  { name: 'shaath', weight: 1.25 },
  { name: 'bgate', weight: 1.2 },
  { name: 'edma', weight: 1.1 },
  { name: 'temperley', weight: 1.0 },
];

/**
 * Detect musical key from a 44.1kHz mono AudioBuffer using 36-bin HPCP Essentia.js KeyExtractor
 * across energetic track segments and a 4-profile + bass-tonic ensemble.
 */
export function detectKeyFrom44kBuffer(audioBuffer: AudioBuffer): {
  keyName: string;
  mode: 'Major' | 'Minor';
  confidence: number;
} {
  const pcm = audioBuffer.getChannelData(0);
  if (!pcm || pcm.length < 4096) {
    return { keyName: 'C Major', mode: 'Major', confidence: 10 };
  }

  const essentia = getEssentia();
  const segments = extractEnergeticSegments(pcm, 44100, 28, 3);
  const scores = new Map<string, { score: number; rawStrengthSum: number; weightSum: number }>();

  const addVote = (rawKey: string, rawScale: string, strength: number, weight: number) => {
    const cleanKey = KEY_NAME_MAP[rawKey.toLowerCase()] || rawKey;
    const mode: 'Major' | 'Minor' = rawScale.toLowerCase() === 'minor' ? 'Minor' : 'Major';
    const keyName = `${cleanKey} ${mode}`;
    const safeStrength = Number.isFinite(strength) ? Math.max(0.05, Math.min(1.0, strength)) : 0.5;
    const prev = scores.get(keyName) ?? { score: 0, rawStrengthSum: 0, weightSum: 0 };
    scores.set(keyName, {
      score: prev.score + safeStrength * weight,
      rawStrengthSum: prev.rawStrengthSum + safeStrength * weight,
      weightSum: prev.weightSum + weight,
    });
  };

  for (const seg of segments) {
    let vec: VectorFloat | null = null;
    try {
      vec = essentia.arrayToVector(seg.pcm);
      const frameSize = seg.pcm.length >= 8192 ? 8192 : 4096;
      const hopSize = frameSize / 2;

      // Full harmonic spectrum (36-bin HPCP = 3 bins/semitone for detuned / A=432Hz resilience)
      for (const profile of KEY_PROFILES) {
        const res = essentia.KeyExtractor(
          vec, true, frameSize, hopSize, 36, 3500, 60, 25, 0.1, profile.name, 44100
        );
        addVote(res.key, res.scale, res.strength, seg.rmsWeight * profile.weight);
      }

      // High-resolution bass-band tonic confirmation (25-480 Hz)
      if (seg.pcm.length >= 16384) {
        const bassRes = essentia.KeyExtractor(
          vec, true, 16384, 8192, 36, 480, 60, 25, 0.1, 'shaath', 44100
        );
        addVote(bassRes.key, bassRes.scale, bassRes.strength, seg.rmsWeight * 0.9);
      }
    } finally {
      vec?.delete?.();
    }
  }

  let bestKey = 'C Major';
  let bestScore = -1;
  let totalScore = 0;
  let bestAvgStrength = 0.7;

  for (const [keyName, entry] of scores.entries()) {
    totalScore += entry.score;
    if (entry.score > bestScore) {
      bestScore = entry.score;
      bestKey = keyName;
      bestAvgStrength = entry.weightSum > 0 ? entry.rawStrengthSum / entry.weightSum : 0.7;
    }
  }

  const mode: 'Major' | 'Minor' = bestKey.endsWith('Minor') ? 'Minor' : 'Major';
  const consensusShare = totalScore > 0 ? bestScore / totalScore : 0.7;
  const blended = bestAvgStrength * 0.65 + consensusShare * 0.35;
  const confidence = Math.round(Math.max(1, Math.min(99, blended * 105)));

  return { keyName: bestKey, mode, confidence };
}

interface BpmVote {
  bpm: number;
  weight: number;
}

/**
 * Resolves BPM clusters and half/double-time octave ambiguity using weighted consensus.
 */
function resolveBpmConsensus(votes: BpmVote[]): number | null {
  if (votes.length === 0) return null;

  // Fold extreme outliers and evaluate octave candidates (x, x*2, x/2)
  const clusters: Array<{ center: number; weight: number }> = [];
  for (const vote of votes) {
    if (!Number.isFinite(vote.bpm) || vote.bpm < 45 || vote.bpm > 215) continue;
    const match = clusters.find(c => Math.abs(c.center - vote.bpm) / c.center <= 0.025);
    if (match) {
      const totalW = match.weight + vote.weight;
      match.center = (match.center * match.weight + vote.bpm * vote.weight) / totalW;
      match.weight = totalW;
    } else {
      clusters.push({ center: vote.bpm, weight: vote.weight });
    }
  }

  if (clusters.length === 0) return null;

  // Score each cluster, giving cross-octave support when e.g. 64 & 128 both appear,
  // and gently favoring standard modern musical tempo range (75-165 BPM) on close octave ties.
  let winner = clusters[0];
  let bestScore = -1;

  for (const c of clusters) {
    let score = c.weight;
    for (const other of clusters) {
      if (other === c) continue;
      if (Math.abs(other.center * 2 - c.center) / c.center <= 0.03) {
        score += other.weight * 0.35;
      } else if (Math.abs(other.center / 2 - c.center) / c.center <= 0.03) {
        score += other.weight * 0.35;
      }
    }
    if (c.center >= 75 && c.center <= 165) {
      score *= 1.08;
    }
    if (score > bestScore) {
      bestScore = score;
      winner = c;
    }
  }

  return Math.round(winner.center);
}

/**
 * Estimate BPM from 44.1kHz mono AudioBuffer using a 3-estimator consensus
 * ('multifeature', 'degara', and PercivalBpmEstimator) across energetic windows.
 */
export async function estimateBpmFromAudioBuffer(mono44kBuffer: AudioBuffer): Promise<number> {
  const pcm = mono44kBuffer.getChannelData(0);
  const sampleRate = mono44kBuffer.sampleRate || 44100;
  const duration = mono44kBuffer.duration || pcm.length / sampleRate;

  const segments = extractEnergeticSegments(pcm, sampleRate, 16, 2);
  let essentia: EssentiaWithPercival | null = null;
  try {
    essentia = getEssentia();
  } catch {
    essentia = null;
  }

  const votes: BpmVote[] = [];

  if (essentia) {
    for (const seg of segments) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      let vec: VectorFloat | null = null;
      try {
        vec = essentia.arrayToVector(seg.pcm);
        let multiBpm: number | null = null;
        let percivalBpm: number | null = null;

        // 1. RhythmExtractor2013 'multifeature' (5 onset functions + beat histogram)
        let rMulti: RhythmExtractorResult | null = null;
        try {
          rMulti = essentia.RhythmExtractor2013(vec, 210, 'multifeature', 45);
          if (rMulti && Number.isFinite(rMulti.bpm) && rMulti.bpm >= 45 && rMulti.bpm <= 215) {
            multiBpm = rMulti.bpm;
            const conf = Number.isFinite(rMulti.confidence) ? Math.max(0.5, Math.min(4.0, rMulti.confidence)) : 1.0;
            votes.push({ bpm: rMulti.bpm, weight: seg.rmsWeight * 1.4 * conf });
          }
        } finally {
          rMulti?.ticks?.delete?.();
          rMulti?.estimates?.delete?.();
          rMulti?.bpmIntervals?.delete?.();
        }

        // 2. PercivalBpmEstimator (fast autocorrelation + onset comb filter)
        if (typeof essentia.PercivalBpmEstimator === 'function') {
          try {
            const percival = essentia.PercivalBpmEstimator(vec, 1024, 2048, 128, 128, 210, 50, sampleRate);
            if (percival && Number.isFinite(percival.bpm) && percival.bpm >= 45 && percival.bpm <= 215) {
              percivalBpm = percival.bpm;
              votes.push({ bpm: percival.bpm, weight: seg.rmsWeight * 1.5 });
            }
          } catch {
            // Ignore on very short buffers
          }
        }

        // 3. Only run slower 'degara' tie-breaker if multifeature and Percival disagree
        const needsTieBreaker =
          multiBpm === null ||
          percivalBpm === null ||
          Math.abs(multiBpm - percivalBpm) > 3;

        if (needsTieBreaker) {
          let rDegara: RhythmExtractorResult | null = null;
          try {
            rDegara = essentia.RhythmExtractor2013(vec, 210, 'degara', 45);
            if (rDegara && Number.isFinite(rDegara.bpm) && rDegara.bpm >= 45 && rDegara.bpm <= 215) {
              const conf = Number.isFinite(rDegara.confidence) ? Math.max(0.5, Math.min(4.0, rDegara.confidence)) : 1.0;
              votes.push({ bpm: rDegara.bpm, weight: seg.rmsWeight * 1.0 * conf });
            }
          } finally {
            rDegara?.ticks?.delete?.();
            rDegara?.estimates?.delete?.();
            rDegara?.bpmIntervals?.delete?.();
          }
        }
      } finally {
        vec?.delete?.();
      }
    }
  }

  const consensusBpm = resolveBpmConsensus(votes);
  if (consensusBpm !== null && consensusBpm > 0) {
    return consensusBpm;
  }

  // Secondary fallback: web-audio-beat-detector
  try {
    const fallbackBpm = await analyzeBeat(mono44kBuffer, 0, Math.min(duration, 30), {
      minTempo: 60,
      maxTempo: 180,
    });
    if (fallbackBpm && Number.isFinite(fallbackBpm) && fallbackBpm > 0) {
      return Math.round(fallbackBpm);
    }
  } catch {
    // Ignore fallback error
  }

  return 120;
}

export interface LiveTransposedAudioInfo {
  root: string;
  mode: string;
  fullName: string;
  camelot: string;
  baseCamelot: string | null;
  currentBpm: number | null;
  exactBpm: number | null;
  hasDetectedKey: boolean;
}

const PITCH_TO_INDEX: Record<string, number> = {
  C: 0, 'C#': 1, 'C♯': 1, Db: 1, 'D♭': 1,
  D: 2, 'D#': 3, 'D♯': 3, Eb: 3, 'E♭': 3,
  E: 4,
  F: 5, 'F#': 6, 'F♯': 6, Gb: 6, 'G♭': 6,
  G: 7, 'G#': 8, 'G♯': 8, Ab: 8, 'A♭': 8,
  A: 9, 'A#': 10, 'A♯': 10, Bb: 10, 'B♭': 10,
  B: 11,
};

const MAJOR_ROOTS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const MINOR_ROOTS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];

/**
 * Computes exact live musical key, scale mode, Camelot code, and BPM when pitch (semitones)
 * and playback speed ratio are adjusted in real time.
 */
export function transposeKeyAndBpm(
  baseKey: string | null | undefined,
  baseBpm: number | null | undefined,
  pitchSemitones: number,
  speedRatio: number
): LiveTransposedAudioInfo {
  const currentBpm =
    typeof baseBpm === 'number' && baseBpm > 0 ? Math.round(baseBpm * speedRatio) : null;
  const exactBpm =
    typeof baseBpm === 'number' && baseBpm > 0 ? Math.round(baseBpm * speedRatio * 10) / 10 : null;

  if (!baseKey || !baseKey.trim()) {
    const idx = (((0 + Math.round(pitchSemitones)) % 12) + 12) % 12;
    const root = MAJOR_ROOTS[idx];
    const fullName = `${root} Major`;
    return {
      root,
      mode: 'major',
      fullName,
      camelot: CAMELOT_MAP[fullName] || '8B',
      baseCamelot: null,
      currentBpm,
      exactBpm,
      hasDetectedKey: false,
    };
  }

  const parts = baseKey.trim().split(/\s+/);
  const rawRoot = parts[0] || 'C';
  const modeStr = parts[1] || 'Major';
  const isMinor = modeStr.toLowerCase() === 'minor';

  const baseIdx = PITCH_TO_INDEX[rawRoot] !== undefined ? PITCH_TO_INDEX[rawRoot] : 0;
  const targetIdx = (((baseIdx + Math.round(pitchSemitones)) % 12) + 12) % 12;
  const root = isMinor ? MINOR_ROOTS[targetIdx] : MAJOR_ROOTS[targetIdx];
  const fullName = `${root} ${isMinor ? 'Minor' : 'Major'}`;
  const camelot = CAMELOT_MAP[fullName] || '8B';
  const baseCamelot = CAMELOT_MAP[baseKey.trim()] || null;

  return {
    root,
    mode: isMinor ? 'minor' : 'major',
    fullName,
    camelot,
    baseCamelot,
    currentBpm,
    exactBpm,
    hasDetectedKey: true,
  };
}

export async function analyzeAudioBPMAndKey(file: File): Promise<AudioAnalysisResult> {
  markResourceBusy(ESSENTIA_RESOURCE_ID);
  const arrayBuffer = await file.arrayBuffer();
  const audioCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();

  try {
    const decodedBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    const originalSampleRate = decodedBuffer.sampleRate;
    const duration = decodedBuffer.duration;

    // Wait for WebAssembly runtime and resample strictly to 44.1kHz Mono AudioBuffer
    await ensureEssentiaReady().catch(() => {});
    const mono44kBuffer = await resampleTo44100MonoBuffer(decodedBuffer);

    // 1. Multi-estimator BPM consensus
    const detectedBPM = await estimateBpmFromAudioBuffer(mono44kBuffer);

    // 2. 36-bin multi-profile & bass-tonic Key ensemble
    const keyInfo = detectKeyFrom44kBuffer(mono44kBuffer);
    const camelot = CAMELOT_MAP[keyInfo.keyName] || '8B';

    return {
      bpm: detectedBPM,
      key: keyInfo.keyName,
      camelot,
      mode: keyInfo.mode,
      confidence: keyInfo.confidence,
      duration,
      sampleRate: originalSampleRate,
    };
  } finally {
    await audioCtx.close().catch(() => {});
    markResourceIdle(ESSENTIA_RESOURCE_ID);
  }
}
