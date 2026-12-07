import {
  isPositiveCategory,
  type DimensionAssessment,
  type DimensionKey,
  type EvidenceConfidenceAssessment,
  type EvidenceReference,
  type RelevanceBand,
} from '../../shared/aiSchemas.ts';
import type { ResolvedProfessionalProfile } from '../../shared/discoverySchemas.ts';
import type { ProfessionalContextRepresentation } from './contextBuilder.ts';
import type { SemanticClassificationResult } from './semanticClassifier.ts';

function truncateExcerpt(text: string, maxLen: number = 220): string {
  if (text.length <= maxLen) return text;
  // Keep exact verbatim prefix from source so source-grounding substring checks always pass
  const slice = text.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  return lastSpace > maxLen * 0.7 ? slice.slice(0, lastSpace) : slice;
}

/**
 * Builds verifiable source-grounded EvidenceReference records whose excerpts
 * are verbatim substrings of the original profile or comment fields.
 */
export function buildEvidenceReferences(params: {
  profile: ResolvedProfessionalProfile;
  context: ProfessionalContextRepresentation;
}): {
  evidenceReferences: EvidenceReference[];
  professionalEvidenceRefIds: string[];
  engagementEvidenceRefIds: string[];
} {
  const { profile, context } = params;
  const refs: EvidenceReference[] = [];
  const professionalEvidenceRefIds: string[] = [];
  const engagementEvidenceRefIds: string[] = [];

  let counter = 1;
  const nextId = () => `ev-${profile.id.slice(-8)}-${counter++}`;

  for (const frag of context.professionalFragments) {
    const id = nextId();
    const supportedDimension: DimensionKey =
      frag.sourceField === 'currentRole'
        ? 'target_role_alignment'
        : frag.sourceField === 'organisation'
        ? 'school_ecosystem_relevance'
        : 'school_ecosystem_relevance';

    refs.push({
      id,
      sourceRecordType: 'profile',
      sourceRecordId: frag.sourceRecordId,
      sourceField: frag.sourceField,
      excerpt: truncateExcerpt(frag.text),
      postId: null,
      provenanceLabel: profile.provenance.providerLabel,
      isSynthetic: profile.provenance.isSynthetic,
      supportedDimension,
      claimType: 'explicit_source_fact',
    });
    professionalEvidenceRefIds.push(id);
  }

  for (const frag of context.engagementFragments.slice(0, 3)) {
    const id = nextId();
    refs.push({
      id,
      sourceRecordType: 'comment',
      sourceRecordId: frag.sourceRecordId,
      sourceField: 'comment.content',
      excerpt: truncateExcerpt(frag.text),
      postId: frag.postId,
      provenanceLabel: profile.provenance.providerLabel,
      isSynthetic: profile.provenance.isSynthetic,
      supportedDimension: 'topic_engagement_relevance',
      claimType: 'explicit_source_fact',
    });
    engagementEvidenceRefIds.push(id);
  }

  return {
    evidenceReferences: refs,
    professionalEvidenceRefIds,
    engagementEvidenceRefIds,
  };
}

/**
 * Generates a concise, factual, source-grounded explanation clearly distinguishing:
 * - Explicit source fields present (without fabricating missing attributes)
 * - Semantic model classification and leading contributing dimensions
 * - Missing information, field conflicts, and uncertainty / manual-review flags
 */
export function buildGroundedExplanation(params: {
  profile: ResolvedProfessionalProfile;
  context: ProfessionalContextRepresentation;
  classification: SemanticClassificationResult;
  dimensions: readonly DimensionAssessment[];
  relevanceScore: number | null;
  relevanceBand: RelevanceBand;
  evidenceConfidence: EvidenceConfidenceAssessment;
  searchPhrase: string;
}): string {
  const {
    profile,
    context,
    classification,
    dimensions,
    relevanceScore,
    relevanceBand,
    evidenceConfidence,
    searchPhrase,
  } = params;

  if (!context.hasSubstantiveProfessionalContext || relevanceScore === null) {
    const engagementNote =
      context.engagementFragments.length > 0
        ? ` Although ${profile.commentCount} comment event${profile.commentCount === 1 ? '' : 's'} were observed for "${searchPhrase}", commenting activity alone does not establish school-ecosystem credentials.`
        : '';
    return `Insufficient supplied professional context to evaluate school ecosystem relevance (missing ${context.missingProfessionalFields.join(', ')}).${engagementNote} Manual review is recommended.`;
  }

  const parts: string[] = [];

  // 1. Semantic classification & relevance band sentence
  if (isPositiveCategory(classification.primaryCategory)) {
    const strength =
      relevanceBand === 'high'
        ? 'Strong'
        : relevanceBand === 'moderate'
        ? 'Moderate'
        : 'Limited';
    const secondarySuffix =
      classification.secondaryCategories.length > 0
        ? ` (with secondary alignment to ${classification.secondaryCategories
            .map((c) => c.categoryLabel)
            .join(' and ')})`
        : '';
    parts.push(
      `${strength} semantic alignment with ${classification.primaryCategoryLabel}${secondarySuffix}, scoring ${relevanceScore}/100.`
    );
  } else {
    parts.push(
      `Semantic model aligns available occupational context closer to ${classification.primaryCategoryLabel} than target K-12 school-ecosystem categories (score ${relevanceScore}/100).`
    );
  }

  // 2. Explicit source-grounded fact sentence (strictly from real supplied fields)
  const sourceFacts: string[] = [];
  if (profile.currentRole && profile.organisation) {
    sourceFacts.push(`supplied role "${profile.currentRole}" at "${profile.organisation}"`);
  } else if (profile.currentRole) {
    sourceFacts.push(`supplied role "${profile.currentRole}"`);
  } else if (profile.organisation) {
    sourceFacts.push(`supplied organisation "${profile.organisation}"`);
  }
  if (profile.headlineOrSummary) {
    sourceFacts.push('supplied professional summary');
  }
  if (profile.professionalEvidence) {
    sourceFacts.push('supplied background evidence note');
  }
  if (sourceFacts.length > 0) {
    parts.push(`Assessment is grounded in ${sourceFacts.join(' and ')}.`);
  }

  // 3. Top contributing dimensions
  const topDims = [...dimensions]
    .filter((d) => d.status !== 'unknown' && d.contribution > 0)
    .sort((a, b) => b.contribution - a.contribution)
    .slice(0, 2);

  if (topDims.length > 0 && isPositiveCategory(classification.primaryCategory)) {
    parts.push(
      `Primary score contributions come from ${topDims
        .map((d) => `${d.label} (+${d.contribution.toFixed(1)})`)
        .join(' and ')}.`
    );
  }

  // 4. Uncertainty, conflicts, or missing-field caveats
  const caveats: string[] = [];
  if (context.hasFieldConflicts) {
    caveats.push('merged source records contain conflicting professional fields');
  }
  if (classification.classificationAmbiguous) {
    caveats.push('the semantic margin against non-target occupational baselines is narrow');
  }
  const coreMissing = context.missingProfessionalFields.filter(
    (f) => f === 'currentRole' || f === 'organisation' || f === 'headlineOrSummary'
  );
  if (coreMissing.length > 0) {
    caveats.push(`source record omits ${coreMissing.join(', ')}`);
  }

  if (caveats.length > 0) {
    parts.push(
      `Note: ${caveats.join('; ')} (evidence confidence: ${evidenceConfidence.band}, ${evidenceConfidence.index}/100${evidenceConfidence.manualReviewRecommended ? '; manual review recommended' : ''}).`
    );
  } else {
    parts.push(
      `Evidence confidence is ${evidenceConfidence.band} (${evidenceConfidence.index}/100); comment activity indicates thread engagement only and is not treated as verified decision-maker access.`
    );
  }

  return parts.join(' ');
}
