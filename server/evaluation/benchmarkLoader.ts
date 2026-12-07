import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  EVALUATION_ANNOTATION_VERSION,
  EvaluationPartitionFileSchema,
  type BenchmarkDatasetSummary,
  type EvaluationRecord,
  type EvaluationScenario,
  type LeakageCheckReport,
} from '../../shared/evaluationSchemas.ts';
import { CATEGORY_PROTOTYPES, DIMENSION_PROTOTYPES } from '../ai/prototypes.ts';
import {
  EVALUATION_DATA_DIR,
  FIXTURE_DATASET_PATH,
  type LoadedEvaluationCorpus,
} from './types.ts';

const NEAR_DUPLICATE_JACCARD_THRESHOLD = 0.65;

function normalizeTextForComparison(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildRecordContentString(record: {
  currentRole?: string | null;
  organisation?: string | null;
  headlineOrSummary?: string | null;
  professionalEvidence?: string | null;
  commentText?: string | null;
}): string {
  return normalizeTextForComparison(
    [
      record.currentRole ?? '',
      record.organisation ?? '',
      record.headlineOrSummary ?? '',
      record.professionalEvidence ?? '',
      record.commentText ?? '',
    ].join(' ')
  );
}

function wordShingles(normalized: string, k = 3): Set<string> {
  const tokens = normalized.split(' ').filter((t) => t.length >= 2);
  const shingles = new Set<string>();
  if (tokens.length === 0) return shingles;
  if (tokens.length < k) {
    shingles.add(tokens.join(' '));
    return shingles;
  }
  for (let i = 0; i <= tokens.length - k; i += 1) {
    shingles.add(tokens.slice(i, i + k).join(' '));
  }
  return shingles;
}

function jaccardSimilarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function loadEvaluationCorpus(dataDir: string = EVALUATION_DATA_DIR): LoadedEvaluationCorpus {
  const devPath = path.join(dataDir, 'development.json');
  const heldoutPath = path.join(dataDir, 'heldout.json');

  const devRaw = fs.readFileSync(devPath, 'utf8');
  const heldoutRaw = fs.readFileSync(heldoutPath, 'utf8');

  const devParsed = EvaluationPartitionFileSchema.parse(JSON.parse(devRaw));
  const heldoutParsed = EvaluationPartitionFileSchema.parse(JSON.parse(heldoutRaw));

  if (devParsed.partition !== 'development') {
    throw new Error('development.json must have partition === "development"');
  }
  if (heldoutParsed.partition !== 'heldout') {
    throw new Error('heldout.json must have partition === "heldout"');
  }

  // Verify scenario alignment across partitions
  const devScenarioIds = devParsed.scenarios.map((s) => s.scenarioId);
  const heldoutScenarioIds = heldoutParsed.scenarios.map((s) => s.scenarioId);
  if (JSON.stringify(devScenarioIds) !== JSON.stringify(heldoutScenarioIds)) {
    throw new Error('Development and held-out partitions have mismatched scenario definitions.');
  }

  const datasetFingerprintSha256 = crypto
    .createHash('sha256')
    .update(devRaw)
    .update('\n---PARTITION-BOUNDARY---\n')
    .update(heldoutRaw)
    .digest('hex');

  const allRecords = [...devParsed.records, ...heldoutParsed.records];

  return {
    benchmarkVersion: heldoutParsed.benchmarkVersion,
    annotationVersion: EVALUATION_ANNOTATION_VERSION,
    frozenAt: heldoutParsed.frozenAt,
    datasetFingerprintSha256,
    scenarios: heldoutParsed.scenarios,
    developmentRecords: devParsed.records,
    heldoutRecords: heldoutParsed.records,
    allRecords,
  };
}

interface FixtureLikeProfile {
  id?: string;
  name?: string;
  currentRole?: string | null;
  organisation?: string | null;
  headlineOrSummary?: string | null;
  professionalEvidence?: string | null;
}

export function runLeakageAndIntegrityChecks(
  corpus: LoadedEvaluationCorpus,
  fixturePath: string = FIXTURE_DATASET_PATH
): LeakageCheckReport {
  const details: string[] = [];

  // 1. Load production synthetic test fixture for overlap comparison
  let fixtureProfiles: FixtureLikeProfile[] = [];
  let fixtureCommentByProfileId = new Map<string, string>();
  if (fs.existsSync(fixturePath)) {
    const rawFixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as {
      profiles?: FixtureLikeProfile[];
      comments?: Array<{ authorProfileId?: string; content?: string }>;
    };
    fixtureProfiles = rawFixture.profiles ?? [];
    for (const c of rawFixture.comments ?? []) {
      if (c.authorProfileId && c.content) {
        const prev = fixtureCommentByProfileId.get(c.authorProfileId) ?? '';
        fixtureCommentByProfileId.set(c.authorProfileId, `${prev} ${c.content}`.trim());
      }
    }
  } else {
    details.push(`Fixture file not found at ${fixturePath}; skipped fixture text check.`);
  }

  const fixtureIds = new Set(fixtureProfiles.map((p) => (p.id ?? '').toLowerCase()).filter(Boolean));
  const fixtureNames = new Set(
    fixtureProfiles.map((p) => normalizeTextForComparison(p.name ?? '')).filter(Boolean)
  );
  const fixtureShingles = fixtureProfiles.map((p) => {
    const combined = buildRecordContentString({
      currentRole: p.currentRole,
      organisation: p.organisation,
      headlineOrSummary: p.headlineOrSummary,
      professionalEvidence: p.professionalEvidence,
      commentText: p.id ? fixtureCommentByProfileId.get(p.id) : null,
    });
    return {
      id: p.id ?? 'unknown',
      shingles: wordShingles(combined, 3),
    };
  });

  // 2. Gather all production prototype sentences for verbatim copy detection
  const prototypeNormalizedStrings: string[] = [];
  for (const cat of CATEGORY_PROTOTYPES) {
    for (const p of cat.descriptions) {
      prototypeNormalizedStrings.push(normalizeTextForComparison(p));
    }
  }
  for (const dim of DIMENSION_PROTOTYPES) {
    for (const p of dim.positive) prototypeNormalizedStrings.push(normalizeTextForComparison(p));
    for (const p of dim.negative) prototypeNormalizedStrings.push(normalizeTextForComparison(p));
  }

  let fixtureIdOverlapCount = 0;
  let fixtureNameOverlapCount = 0;
  let fixtureNearDuplicateCount = 0;
  let prototypeVerbatimCopyCount = 0;
  let maxFixtureSimilarity = 0;

  for (const rec of corpus.allRecords) {
    if (fixtureIds.has(rec.recordId.toLowerCase())) {
      fixtureIdOverlapCount += 1;
      details.push(`Record ID overlap with Phase 04 fixture: ${rec.recordId}`);
    }
    const normName = normalizeTextForComparison(rec.displayName);
    if (normName && fixtureNames.has(normName)) {
      fixtureNameOverlapCount += 1;
      details.push(`Display name overlap with Phase 04 fixture: ${rec.displayName}`);
    }

    const normContent = buildRecordContentString(rec);
    const recShingles = wordShingles(normContent, 3);

    for (const fItem of fixtureShingles) {
      const sim = jaccardSimilarity(recShingles, fItem.shingles);
      if (sim > maxFixtureSimilarity) maxFixtureSimilarity = sim;
      if (sim >= NEAR_DUPLICATE_JACCARD_THRESHOLD) {
        fixtureNearDuplicateCount += 1;
        details.push(
          `Near-duplicate with fixture (${fItem.id}) for ${rec.recordId}: jaccard=${sim.toFixed(3)}`
        );
      }
    }

    // Check if any production prototype sentence (>= 30 chars) was verbatim-copied into the evaluation record
    for (const proto of prototypeNormalizedStrings) {
      if (proto.length >= 30 && normContent.includes(proto)) {
        prototypeVerbatimCopyCount += 1;
        details.push(`Verbatim prototype substring detected in ${rec.recordId}`);
        break;
      }
    }
  }

  // 3. Cross-partition checks (development vs heldout)
  const devIds = new Set(corpus.developmentRecords.map((r) => r.recordId));
  const devArchetypes = new Set(corpus.developmentRecords.map((r) => r.archetypeGroupId));
  const devShingles = corpus.developmentRecords.map((r) => ({
    recordId: r.recordId,
    shingles: wordShingles(buildRecordContentString(r), 3),
  }));

  let crossPartitionIdOverlapCount = 0;
  let crossPartitionArchetypeOverlapCount = 0;
  let crossPartitionNearDuplicateCount = 0;
  let maxCrossPartitionSimilarity = 0;

  for (const held of corpus.heldoutRecords) {
    if (devIds.has(held.recordId)) {
      crossPartitionIdOverlapCount += 1;
      details.push(`Cross-partition record ID overlap: ${held.recordId}`);
    }
    if (devArchetypes.has(held.archetypeGroupId)) {
      crossPartitionArchetypeOverlapCount += 1;
      details.push(`Cross-partition archetypeGroupId overlap: ${held.archetypeGroupId}`);
    }
    const heldShingles = wordShingles(buildRecordContentString(held), 3);
    for (const dev of devShingles) {
      const sim = jaccardSimilarity(heldShingles, dev.shingles);
      if (sim > maxCrossPartitionSimilarity) maxCrossPartitionSimilarity = sim;
      if (sim >= NEAR_DUPLICATE_JACCARD_THRESHOLD) {
        crossPartitionNearDuplicateCount += 1;
        details.push(
          `Cross-partition near-duplicate (${dev.recordId} vs ${held.recordId}): jaccard=${sim.toFixed(3)}`
        );
      }
    }
  }

  const passed =
    fixtureIdOverlapCount === 0 &&
    fixtureNameOverlapCount === 0 &&
    fixtureNearDuplicateCount === 0 &&
    prototypeVerbatimCopyCount === 0 &&
    crossPartitionIdOverlapCount === 0 &&
    crossPartitionArchetypeOverlapCount === 0 &&
    crossPartitionNearDuplicateCount === 0;

  if (passed) {
    details.push(
      `Verified 0 ID/name overlaps, 0 near-duplicates (max fixture Jaccard=${maxFixtureSimilarity.toFixed(4)}, max dev-vs-heldout Jaccard=${maxCrossPartitionSimilarity.toFixed(4)} < ${NEAR_DUPLICATE_JACCARD_THRESHOLD}), 0 verbatim prototype copies, and 0 shared archetypeGroupIds across partitions.`
    );
  }

  return {
    passed,
    checkedAt: new Date().toISOString(),
    methodology:
      'Deterministic check across record IDs, normalized display names, archetypeGroupIds, verbatim production prototype substrings (>=30 chars), and word-trigram Jaccard similarity (threshold 0.65) comparing evaluation partitions against data/fixtures/k12-discovery-test-dataset.json and against each other.',
    nearDuplicateJaccardThreshold: NEAR_DUPLICATE_JACCARD_THRESHOLD,
    fixtureIdOverlapCount,
    fixtureNameOverlapCount,
    fixtureNearDuplicateCount,
    prototypeVerbatimCopyCount,
    crossPartitionIdOverlapCount,
    crossPartitionArchetypeOverlapCount,
    crossPartitionNearDuplicateCount,
    maxFixtureSimilarity: Number(maxFixtureSimilarity.toFixed(4)),
    maxCrossPartitionSimilarity: Number(maxCrossPartitionSimilarity.toFixed(4)),
    details,
  };
}

function countGrades(records: readonly EvaluationRecord[]) {
  return {
    grade3: records.filter((r) => r.expectedRelevanceGrade === 3).length,
    grade2: records.filter((r) => r.expectedRelevanceGrade === 2).length,
    grade1: records.filter((r) => r.expectedRelevanceGrade === 1).length,
    grade0: records.filter((r) => r.expectedRelevanceGrade === 0).length,
    uncertain: records.filter((r) => r.expectedRelevanceGrade === 'uncertain').length,
  };
}

export function buildBenchmarkDatasetSummary(
  corpus: LoadedEvaluationCorpus,
  leakageCheck: LeakageCheckReport
): BenchmarkDatasetSummary {
  const sliceCountsHeldout: Record<string, number> = {};
  for (const rec of corpus.heldoutRecords) {
    for (const tag of rec.sliceTags) {
      sliceCountsHeldout[tag] = (sliceCountsHeldout[tag] ?? 0) + 1;
    }
  }

  return {
    benchmarkVersion: corpus.benchmarkVersion,
    annotationVersion: corpus.annotationVersion,
    datasetFingerprintSha256: corpus.datasetFingerprintSha256,
    frozenAt: corpus.frozenAt,
    totalRecords: corpus.allRecords.length,
    developmentRecordCount: corpus.developmentRecords.length,
    heldoutRecordCount: corpus.heldoutRecords.length,
    scenarioCount: corpus.scenarios.length,
    gradeDistribution: countGrades(corpus.allRecords),
    heldoutGradeDistribution: countGrades(corpus.heldoutRecords),
    sliceCountsHeldout,
    labelProvenance:
      'AI-authored rubric-based synthetic labels (rubric-v1.0.0) generated independently of Phase 04 fixtures and Phase 06 prototypes. Not independently human-annotated; human review CSV template provided at data/evaluation/annotation-review-template.csv.',
    humanValidated: false,
    limitations: [
      'All 180 records are synthetic evaluation personas (SYNTHETIC_EVALUATION_RECORD) rather than live LinkedIn commenters.',
      'Ground-truth grades and supported categories are AI-authored rubric-based synthetic labels (humanValidated: false), so all benchmark conclusions are provisional pending independent multi-annotator human review.',
      'Held-out evaluation covers 8 K12 discovery scenarios (130 records; 15–20 records per scenario), so per-scenario metrics carry wide statistical uncertainty.',
    ],
    leakageCheck,
  };
}

export function getRecordsForScenario(
  records: readonly EvaluationRecord[],
  scenario: EvaluationScenario
): EvaluationRecord[] {
  return records.filter((r) => r.scenarioId === scenario.scenarioId);
}
