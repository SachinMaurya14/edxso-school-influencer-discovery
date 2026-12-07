import type {
  DiscoveredPostRecord,
  ExtractedCommentEvent,
  ResolvedProfessionalProfile,
} from '../../shared/discoverySchemas.ts';

export interface SourcedFieldFragment {
  sourceRecordType: 'profile' | 'comment';
  sourceRecordId: string;
  sourceField:
    | 'currentRole'
    | 'organisation'
    | 'headlineOrSummary'
    | 'professionalEvidence'
    | 'comment.content'
    | 'fieldConflicts';
  text: string;
  postId: string | null;
}

export interface ProfessionalContextRepresentation {
  resolvedProfileId: string;
  /**
   * Combined occupational/professional text sent to the semantic embedding model.
   * Strictly EXCLUDES personal names, profile URLs, IDs, location alone, and comment counts.
   */
  occupationalText: string;
  /**
   * Separate text derived ONLY from the professional's own comment statements.
   * Never merged with post author text so commenting on a relevant post cannot
   * fabricate school-ecosystem credentials for an unrelated commenter.
   */
  engagementText: string;
  /**
   * Available structured fragments with exact source provenance for grounded explanations.
   */
  professionalFragments: SourcedFieldFragment[];
  engagementFragments: SourcedFieldFragment[];
  availableProfessionalFieldCount: number;
  totalExpectedProfessionalFields: number;
  missingProfessionalFields: string[];
  hasSubstantiveProfessionalContext: boolean;
  hasFieldConflicts: boolean;
  conflictDescriptions: string[];
  substantiveCharCount: number;
}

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

function cleanField(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (normalized.length < 2) return null;
  if (GENERIC_UNINFORMATIVE_VALUES.has(normalized.toLowerCase())) return null;
  return normalized;
}

/**
 * Constructs strictly separated professional-context and topic-engagement
 * representations from a Phase 05 ResolvedProfessionalProfile and its comments.
 *
 * Privacy & fairness rules (Section 9):
 * - Excludes personal names, LinkedIn URLs, source record IDs, and location alone.
 * - Keeps occupational identity separate from comment engagement so post content
 *   cannot inflate an unrelated commenter's professional relevance.
 * - Explicitly flags missing fields and field conflicts without fabricating facts.
 */
export function buildProfessionalContext(params: {
  profile: ResolvedProfessionalProfile;
  comments: readonly ExtractedCommentEvent[];
  postsById: ReadonlyMap<string, DiscoveredPostRecord>;
}): ProfessionalContextRepresentation {
  const { profile, comments } = params;
  const primarySourceId = profile.sourceRecordIds[0] ?? profile.id;

  const role = cleanField(profile.currentRole);
  const organisation = cleanField(profile.organisation);
  const headlineOrSummary = cleanField(profile.headlineOrSummary);
  const professionalEvidence = cleanField(profile.professionalEvidence);

  const professionalFragments: SourcedFieldFragment[] = [];
  const missingProfessionalFields: string[] = [];

  if (role) {
    professionalFragments.push({
      sourceRecordType: 'profile',
      sourceRecordId: primarySourceId,
      sourceField: 'currentRole',
      text: role,
      postId: null,
    });
  } else {
    missingProfessionalFields.push('currentRole');
  }

  if (organisation) {
    professionalFragments.push({
      sourceRecordType: 'profile',
      sourceRecordId: primarySourceId,
      sourceField: 'organisation',
      text: organisation,
      postId: null,
    });
  } else {
    missingProfessionalFields.push('organisation');
  }

  if (headlineOrSummary) {
    professionalFragments.push({
      sourceRecordType: 'profile',
      sourceRecordId: primarySourceId,
      sourceField: 'headlineOrSummary',
      text: headlineOrSummary,
      postId: null,
    });
  } else {
    missingProfessionalFields.push('headlineOrSummary');
  }

  if (professionalEvidence) {
    professionalFragments.push({
      sourceRecordType: 'profile',
      sourceRecordId: primarySourceId,
      sourceField: 'professionalEvidence',
      text: professionalEvidence,
      postId: null,
    });
  } else {
    missingProfessionalFields.push('professionalEvidence');
  }

  // Construct concise, PII-free natural-language occupational text for embedding
  const occupationalParts: string[] = [];
  if (role && organisation) {
    occupationalParts.push(`Role: ${role} at ${organisation}.`);
  } else if (role) {
    occupationalParts.push(`Role: ${role}.`);
  } else if (organisation) {
    occupationalParts.push(`Organisation: ${organisation}.`);
  }
  if (headlineOrSummary) {
    occupationalParts.push(`Professional summary: ${headlineOrSummary}`);
  }
  if (professionalEvidence) {
    occupationalParts.push(`Background evidence: ${professionalEvidence}`);
  }

  const occupationalText = occupationalParts.join(' ').trim();

  // Deduplicate identical comment texts so repeated copies do not inflate engagement context
  const profileComments = comments.filter((c) => c.resolvedProfileId === profile.id);
  const seenCommentNorm = new Set<string>();
  const engagementFragments: SourcedFieldFragment[] = [];

  for (const comment of profileComments) {
    const cleaned = cleanField(comment.content);
    if (!cleaned) continue;
    const normKey = cleaned.toLowerCase();
    if (seenCommentNorm.has(normKey)) continue;
    seenCommentNorm.add(normKey);
    engagementFragments.push({
      sourceRecordType: 'comment',
      sourceRecordId: comment.id,
      sourceField: 'comment.content',
      text: cleaned,
      postId: comment.postId,
    });
  }

  const engagementText = engagementFragments.map((f) => f.text).join(' ').trim();

  const conflictDescriptions: string[] = [];
  for (const conflict of profile.fieldConflicts) {
    if (
      conflict.field === 'currentRole' ||
      conflict.field === 'organisation' ||
      conflict.field === 'headlineOrSummary'
    ) {
      const alts = conflict.conflictingValues.map((v) => `"${v.value}"`).join(' vs ');
      conflictDescriptions.push(`Conflicting ${conflict.field} values across merged records (${alts}).`);
    }
  }

  const substantiveCharCount = professionalFragments.reduce(
    (sum, frag) => sum + frag.text.length,
    0
  );

  // Evidence Gate: requires at least one meaningful occupational descriptor (role, summary, or evidence)
  // with sufficient character content. Organisation alone without role/summary/evidence or < 12 chars
  // is treated as insufficient professional context so we never fabricate a classification.
  const hasCoreDescriptor = Boolean(role || headlineOrSummary || professionalEvidence);
  const hasSubstantiveProfessionalContext =
    hasCoreDescriptor && substantiveCharCount >= 12;

  return {
    resolvedProfileId: profile.id,
    occupationalText,
    engagementText,
    professionalFragments,
    engagementFragments,
    availableProfessionalFieldCount: professionalFragments.length,
    totalExpectedProfessionalFields: 4,
    missingProfessionalFields,
    hasSubstantiveProfessionalContext,
    hasFieldConflicts: conflictDescriptions.length > 0,
    conflictDescriptions,
    substantiveCharCount,
  };
}
