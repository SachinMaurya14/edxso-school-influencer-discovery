import type {
  DimensionAssessment,
  EvidenceConfidenceAssessment,
} from '../../shared/aiSchemas.ts';
import type { EvidenceConfidence } from '../../shared/schemas.ts';
import type { ProfessionalContextRepresentation } from './contextBuilder.ts';
import type { SemanticClassificationResult } from './semanticClassifier.ts';

/**
 * Calculates a heuristic Evidence-Confidence Index (0–100) strictly separate from
 * semantic relevance.
 *
 * Factors:
 * 1. Professional field availability (up to 40 pts across role, org, headline/summary, evidence)
 * 2. Substantive description depth (up to 25 pts based on total non-duplicate occupational text)
 * 3. Assessed scoring-dimension coverage (up to 20 pts across the 5 dimensions)
 * 4. Semantic classification clarity / non-ambiguity (up to 15 pts based on contrastive margin)
 * 5. Penalties for unresolved field conflicts (-18 pts) and missing core descriptors
 *
 * Explicitly does NOT reward repeated comments or post comment-retrieval coverage as
 * independent corroboration of a person's professional background.
 */
export function computeEvidenceConfidence(params: {
  context: ProfessionalContextRepresentation;
  classification: SemanticClassificationResult;
  dimensions: readonly DimensionAssessment[];
  analysisFailed?: boolean;
}): EvidenceConfidenceAssessment {
  const { context, classification, dimensions, analysisFailed = false } = params;

  const missingEvidence: string[] = [];
  for (const field of context.missingProfessionalFields) {
    if (field === 'currentRole') missingEvidence.push('Current professional role is missing in source.');
    if (field === 'organisation') missingEvidence.push('Organisation name is missing in source.');
    if (field === 'headlineOrSummary')
      missingEvidence.push('Professional headline or biography summary is missing in source.');
    if (field === 'professionalEvidence')
      missingEvidence.push('Additional structured professional evidence note is not supplied.');
  }
  if (context.engagementFragments.length === 0) {
    missingEvidence.push('No substantive comment text available for topical engagement verification.');
  }

  const assessedDimensions = dimensions.filter((d) => d.status !== 'unknown').length;
  const conflictWarnings = [...context.conflictDescriptions];

  if (analysisFailed) {
    return {
      index: 0,
      band: 'limited',
      availableFieldCount: context.availableProfessionalFieldCount,
      totalExpectedFields: context.totalExpectedProfessionalFields,
      assessedDimensionCount: 0,
      classificationAmbiguous: true,
      hasFieldConflicts: context.hasFieldConflicts,
      missingEvidence,
      conflictWarnings,
      manualReviewRecommended: true,
      manualReviewReasons: ['AI semantic inference failed for this profile record.'],
      methodologyNote:
        'Heuristic evidence-quality index (0–100) measuring supplied professional context completeness, dimension coverage, and classification clarity. Not a statistically calibrated probability.',
    };
  }

  // 1. Field availability (0–40)
  const fieldRatio =
    context.availableProfessionalFieldCount / context.totalExpectedProfessionalFields;
  const fieldScore = fieldRatio * 40;

  // 2. Substantive text richness (0–25): reaches full 25 around >= 180 chars of occupational context
  const depthScore = Math.min(1, context.substantiveCharCount / 180) * 25;

  // 3. Dimension coverage (0–20)
  const dimensionScore = (assessedDimensions / 5) * 20;

  // 4. Classification clarity (0–15): clear margin |pos - neg| >= 0.14 earns full 15
  const clarityScore = context.hasSubstantiveProfessionalContext
    ? Math.min(1, Math.abs(classification.positiveVsNegativeMargin) / 0.14) * 15
    : 0;

  let rawIndex = fieldScore + depthScore + dimensionScore + clarityScore;

  // Penalize unresolved conflicts and missing substantive context
  if (context.hasFieldConflicts) {
    rawIndex -= 18;
  }
  if (!context.hasSubstantiveProfessionalContext) {
    rawIndex = Math.min(rawIndex, 25);
  }

  const index = Math.round(Math.max(0, Math.min(100, rawIndex)));
  const band: EvidenceConfidence =
    index >= 75 ? 'high' : index >= 45 ? 'moderate' : 'limited';

  const manualReviewReasons: string[] = [];
  if (!context.hasSubstantiveProfessionalContext) {
    manualReviewReasons.push(
      'Insufficient supplied professional context to classify or score reliably.'
    );
  }
  if (context.hasFieldConflicts) {
    manualReviewReasons.push(
      'Conflicting professional attributes were preserved across merged source records.'
    );
  }
  if (context.hasSubstantiveProfessionalContext && classification.classificationAmbiguous) {
    manualReviewReasons.push(
      'Narrow semantic margin between school-ecosystem and non-target occupational prototypes.'
    );
  }
  if (band === 'limited' && manualReviewReasons.length === 0) {
    manualReviewReasons.push('Limited supplied profile fields reduce evidence confidence.');
  }

  return {
    index,
    band,
    availableFieldCount: context.availableProfessionalFieldCount,
    totalExpectedFields: context.totalExpectedProfessionalFields,
    assessedDimensionCount: assessedDimensions,
    classificationAmbiguous: classification.classificationAmbiguous,
    hasFieldConflicts: context.hasFieldConflicts,
    missingEvidence,
    conflictWarnings,
    manualReviewRecommended: manualReviewReasons.length > 0,
    manualReviewReasons,
    methodologyNote:
      'Heuristic evidence-quality index (0–100) reflecting supplied professional field availability, substantive description depth, dimension coverage, classification clarity, and field conflicts. Not a statistically calibrated probability.',
  };
}
