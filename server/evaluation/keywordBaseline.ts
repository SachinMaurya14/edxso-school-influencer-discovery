import { performance } from 'node:perf_hooks';
import type { EvaluationRecord, EvaluationScenario } from '../../shared/evaluationSchemas.ts';
import type { ModelCandidatePrediction } from './types.ts';

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'into',
  'over',
  'under',
  'about',
  'across',
  'their',
  'they',
  'have',
  'been',
  'were',
  'will',
  'would',
  'could',
  'should',
  'also',
  'more',
  'most',
  'very',
  'just',
  'some',
  'such',
  'role',
  'work',
  'working',
  'help',
  'helping',
  'teams',
  'team',
  'people',
  'person',
  'at',
  'in',
  'on',
  'of',
  'to',
  'by',
  'as',
  'an',
  'or',
  'is',
  'are',
  'be',
]);

const GENERIC_UNINFORMATIVE_VALUES = new Set([
  'n/a',
  'na',
  'none',
  'unknown',
  'unavailable',
  '-',
  '--',
  'member',
  'professional',
  'user',
  'linkedin member',
  'self',
  'self-employed',
  'independent',
]);

/**
 * Neutral K12 / school-ecosystem domain vocabulary used by M1 (lexical BM25 baseline)
 * alongside the active scenario's search phrase and neutral target description.
 * Strictly lexical: no neural embeddings, no production prototypes, and no PII/name/URL fields.
 */
const DOMAIN_LEXICAL_VOCABULARY = [
  'school',
  'schools',
  'k12',
  'k-12',
  'district',
  'districts',
  'superintendent',
  'principal',
  'headteacher',
  'headmaster',
  'headmistress',
  'edtech',
  'curriculum',
  'instructional',
  'procurement',
  'campus',
  'classroom',
  'academy',
  'trust',
  'mat',
  'bursar',
  'charter',
  'elementary',
  'secondary',
  'highschool',
  'education',
  'educator',
  'pedagogy',
  'teacher',
  'teachers',
  'student',
  'students',
  'literacy',
  'stem',
  'safeguarding',
  'send',
  'senco',
  'governor',
  'trustee',
  'dean',
  'director',
  'cio',
  'cto',
  'sales',
  'partnerships',
  'advisor',
  'consultant',
];

function cleanField(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (normalized.length < 2) return null;
  if (GENERIC_UNINFORMATIVE_VALUES.has(normalized.toLowerCase())) return null;
  return normalized;
}

function tokenize(text: string): string[] {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/k-12/g, 'k12')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

function hasSubstantiveContext(record: EvaluationRecord): {
  ok: boolean;
  occupationalText: string;
  commentText: string;
} {
  const role = cleanField(record.currentRole);
  const org = cleanField(record.organisation);
  const headline = cleanField(record.headlineOrSummary);
  const evidence = cleanField(record.professionalEvidence);
  const comment = cleanField(record.commentText);

  const fragments = [role, org, headline, evidence].filter((v): v is string => v !== null);
  const charCount = fragments.reduce((sum, f) => sum + f.length, 0);
  const hasCoreDescriptor = Boolean(role || headline || evidence);
  const ok = hasCoreDescriptor && charCount >= 12;

  return {
    ok,
    occupationalText: fragments.join(' '),
    commentText: comment ?? '',
  };
}

/**
 * M1 — Competitive Lexical / BM25 Baseline
 *
 * Uses standard Okapi BM25 scoring (k1=1.5, b=0.75) computed across the scenario's candidate
 * occupational texts (75% weight) + comment texts (25% weight) against the query terms
 * derived from the scenario search phrase, neutral target description, and school-ecosystem
 * lexical terms. Enforces the exact same missing-context abstention gate as M3 so comparisons
 * remain scientifically fair.
 */
export function evaluateKeywordBaselineForScenario(params: {
  scenario: EvaluationScenario;
  records: readonly EvaluationRecord[];
}): { predictions: ModelCandidatePrediction[]; runtimeMs: number } {
  const { scenario, records } = params;
  const start = performance.now();

  // Build weighted query terms from scenario search phrase (weight 2.5),
  // target description (weight 1.2), and neutral school vocabulary (weight 0.8)
  const queryTermWeights = new Map<string, number>();
  for (const term of tokenize(scenario.searchPhrase)) {
    queryTermWeights.set(term, (queryTermWeights.get(term) ?? 0) + 2.5);
  }
  for (const term of tokenize(scenario.targetDescription)) {
    queryTermWeights.set(term, Math.max(queryTermWeights.get(term) ?? 0, 1.2));
  }
  for (const term of DOMAIN_LEXICAL_VOCABULARY) {
    queryTermWeights.set(term, Math.max(queryTermWeights.get(term) ?? 0, 0.8));
  }

  const parsedDocs = records.map((record) => {
    const ctx = hasSubstantiveContext(record);
    const occTokens = tokenize(ctx.occupationalText);
    const commentTokens = tokenize(ctx.commentText);
    return {
      record,
      hasContext: ctx.ok,
      occTokens,
      commentTokens,
    };
  });

  // Compute corpus document frequencies for BM25 over occupational + comment documents
  const N = Math.max(1, parsedDocs.length);
  const occDf = new Map<string, number>();
  const comDf = new Map<string, number>();
  let totalOccLen = 0;
  let totalComLen = 0;

  for (const doc of parsedDocs) {
    totalOccLen += doc.occTokens.length;
    totalComLen += doc.commentTokens.length;
    for (const uniqueTerm of new Set(doc.occTokens)) {
      occDf.set(uniqueTerm, (occDf.get(uniqueTerm) ?? 0) + 1);
    }
    for (const uniqueTerm of new Set(doc.commentTokens)) {
      comDf.set(uniqueTerm, (comDf.get(uniqueTerm) ?? 0) + 1);
    }
  }

  const avgOccLen = Math.max(1, totalOccLen / N);
  const avgComLen = Math.max(1, totalComLen / N);
  const k1 = 1.5;
  const b = 0.75;

  function bm25(
    tokens: readonly string[],
    dfMap: ReadonlyMap<string, number>,
    avgLen: number
  ): number {
    if (tokens.length === 0) return 0;
    const tf = new Map<string, number>();
    for (const t of tokens) {
      tf.set(t, (tf.get(t) ?? 0) + 1);
    }
    let score = 0;
    for (const [term, qWeight] of queryTermWeights.entries()) {
      const freq = tf.get(term) ?? 0;
      if (freq === 0) continue;
      const df = dfMap.get(term) ?? 0;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const denom = freq + k1 * (1 - b + b * (tokens.length / avgLen));
      score += qWeight * idf * ((freq * (k1 + 1)) / denom);
    }
    return score;
  }

  const rawScores = parsedDocs.map((doc) => {
    const recStart = performance.now();
    if (!doc.hasContext) {
      return {
        record: doc.record,
        abstained: true,
        rawScore: null as number | null,
        runtimeMs: Math.max(0, performance.now() - recStart),
      };
    }
    const occScore = bm25(doc.occTokens, occDf, avgOccLen);
    const comScore = bm25(doc.commentTokens, comDf, avgComLen);
    const combined = occScore * 0.78 + comScore * 0.22;
    return {
      record: doc.record,
      abstained: false,
      rawScore: combined,
      runtimeMs: Math.max(0, performance.now() - recStart),
    };
  });

  // Normalize BM25 raw scores smoothly to [0, 100] via monotonic saturating map so scores are
  // comparable across scenarios while preserving exact BM25 rank order.
  const scoredEntries = rawScores.map((item) => {
    if (item.abstained || item.rawScore === null) {
      return {
        ...item,
        normalizedScore: null as number | null,
      };
    }
    const normalizedScore = Number(((100 * item.rawScore) / (item.rawScore + 12)).toFixed(4));
    return {
      ...item,
      normalizedScore,
    };
  });

  // Deterministic ranking: assessable descending score, then recordId ascending; abstained after scored
  const sorted = [...scoredEntries].sort((a, b) => {
    if (!a.abstained && b.abstained) return -1;
    if (a.abstained && !b.abstained) return 1;
    if (!a.abstained && !b.abstained) {
      const diff = (b.normalizedScore as number) - (a.normalizedScore as number);
      if (Math.abs(diff) > 1e-9) return diff;
    }
    return a.record.recordId.localeCompare(b.record.recordId);
  });

  const predictions: ModelCandidatePrediction[] = [];
  let nextRank = 1;
  sorted.forEach((entry, idx) => {
    const score = entry.normalizedScore;
    const rank = !entry.abstained && score !== null ? nextRank++ : null;
    const band =
      entry.abstained || score === null
        ? 'insufficient_evidence'
        : score >= 70
        ? 'high'
        : score >= 45
        ? 'moderate'
        : 'low';

    predictions.push({
      modelKey: 'M1',
      scenarioId: scenario.scenarioId,
      recordId: entry.record.recordId,
      score,
      abstained: entry.abstained,
      failed: false,
      rank,
      fullPopulationPosition: idx + 1,
      predictedCategory: null,
      predictedSecondaryCategories: [],
      predictedBand: band,
      evidenceConfidenceIndex: null,
      evidenceConfidenceBand: null,
      manualReviewRecommended: entry.abstained,
      runtimeMs: Number(entry.runtimeMs.toFixed(3)),
    });
  });

  return {
    predictions,
    runtimeMs: Number(Math.max(0, performance.now() - start).toFixed(2)),
  };
}
