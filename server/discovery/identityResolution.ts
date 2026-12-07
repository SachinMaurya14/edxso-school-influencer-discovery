import crypto from 'node:crypto';
import type {
  CanonicalCommentRecord,
  CanonicalProfileRecord,
} from '../../shared/providerSchemas.ts';
import type {
  ExtractedCommentEvent,
  FieldConflict,
  IdentityConflictRecord,
  IdentityResolutionEvidence,
  ResolvedProfessionalProfile,
  UnresolvedCommenterRecord,
} from '../../shared/discoverySchemas.ts';
import type { ProviderPreference } from '../../shared/schemas.ts';
import {
  computeProfileDataCompleteness,
  normalizeAndValidateUrl,
} from '../data/normalisation.ts';
import type { IdentityResolutionOutput } from './types.ts';

interface IndexedProfileObservation {
  record: CanonicalProfileRecord;
  canonicalUrl: string | null;
  originalUrl: string | null;
  namespacedSourceId: string | null;
  latestCommentMs: number;
  firstAppearanceIdx: number;
}

interface IdentityGroupAccumulator {
  groupKey: string;
  resolvedId: string;
  matchBasis: 'canonical_url' | 'source_profile_id' | 'single_record';
  canonicalUrl: string | null;
  firstAppearanceIdx: number;
  observations: IndexedProfileObservation[];
  commentIds: string[];
  postIds: Set<string>;
}

function makeDeterministicResolvedId(groupKey: string): string {
  const digest = crypto.createHash('sha256').update(groupKey).digest('hex').slice(0, 12);
  return `res-prof-${digest}`;
}

function reconcileField(
  field: FieldConflict['field'],
  observations: IndexedProfileObservation[],
  getter: (record: CanonicalProfileRecord) => string | null
): { value: string | null; conflict: FieldConflict | null } {
  // Deterministic priority: latest associated comment timestamp DESC, then record.id ASC
  const ordered = [...observations].sort((a, b) => {
    if (a.latestCommentMs !== b.latestCommentMs) {
      return b.latestCommentMs - a.latestCommentMs;
    }
    return a.record.id.localeCompare(b.record.id);
  });

  const uniqueValues: {
    value: string;
    sourceRecordId: string;
    sourceProfileId: string | null;
  }[] = [];
  const seenNormalized = new Set<string>();

  for (const obs of ordered) {
    const raw = getter(obs.record);
    if (!raw) continue;
    const trimmed = raw.normalize('NFC').trim();
    if (!trimmed) continue;
    if (seenNormalized.has(trimmed)) continue;
    seenNormalized.add(trimmed);
    uniqueValues.push({
      value: trimmed,
      sourceRecordId: obs.record.id,
      sourceProfileId: obs.record.sourceProfileId,
    });
  }

  if (uniqueValues.length === 0) {
    return { value: null, conflict: null };
  }

  const chosen = uniqueValues[0].value;
  if (uniqueValues.length === 1) {
    return { value: chosen, conflict: null };
  }

  return {
    value: chosen,
    conflict: {
      field,
      chosenValue: chosen,
      conflictingValues: uniqueValues,
      note: `Conflicting source values preserved for ${field}; selected primary value from deterministic timestamp/record precedence without discarding alternatives.`,
    },
  };
}

/**
 * Deterministic, evidence-based cross-post identity resolution & field reconciliation.
 *
 * Rules:
 * - Merges ONLY on strong identity signals: canonicalised profile URL (via Phase 04 offline canonicaliser)
 *   or non-conflicting provider-namespaced sourceProfileId.
 * - NEVER merges solely on identical/similar names, roles, organisations, locations, or biographies.
 * - Detects conflicting URLs for the same sourceProfileId and blocks unsafe transitive merges.
 * - Preserves unresolved comments separately without fabricating LinkedIn profile URLs.
 * - Reconciles missing fields from explicit values and preserves conflicting field values with provenance.
 */
export function resolveCommenterIdentities(params: {
  comments: CanonicalCommentRecord[];
  profilesById: Map<string, CanonicalProfileRecord>;
  providerId: ProviderPreference;
}): IdentityResolutionOutput {
  const { comments, profilesById, providerId } = params;

  const warnings: string[] = [];
  const identityConflicts: IdentityConflictRecord[] = [];
  const unresolvedCommenters: UnresolvedCommenterRecord[] = [];

  // Pass 1: Collect referenced profile records and inspect strong signals
  const observationByRecordId = new Map<string, IndexedProfileObservation>();
  const urlsByNamespacedSourceId = new Map<string, Set<string>>();
  const recordsByNamespacedSourceId = new Map<string, Set<string>>();

  for (let i = 0; i < comments.length; i++) {
    const comment = comments[i];
    const profile = comment.commenterProfileId
      ? profilesById.get(comment.commenterProfileId)
      : undefined;
    if (!profile) {
      continue;
    }

    const commentMs = comment.publishedAt ? Date.parse(comment.publishedAt) : -1;
    const validCommentMs = Number.isNaN(commentMs) ? -1 : commentMs;

    const existing = observationByRecordId.get(profile.id);
    if (existing) {
      if (validCommentMs > existing.latestCommentMs) {
        existing.latestCommentMs = validCommentMs;
      }
      continue;
    }

    // Reuse Phase 04 offline URL canonicaliser (never calls fetch)
    const urlCheck = normalizeAndValidateUrl(profile.originalProfileUrl);
    const canonicalUrl =
      urlCheck.error === null && urlCheck.canonicalUrl
        ? urlCheck.canonicalUrl
        : profile.canonicalProfileUrl;
    const originalUrl =
      urlCheck.error === null && urlCheck.originalUrl
        ? urlCheck.originalUrl
        : profile.originalProfileUrl?.trim() || null;

    const namespacedSourceId =
      profile.sourceProfileId && profile.sourceProfileId.trim().length > 0
        ? `${providerId}::${profile.sourceProfileId.trim()}`
        : null;

    observationByRecordId.set(profile.id, {
      record: profile,
      canonicalUrl,
      originalUrl,
      namespacedSourceId,
      latestCommentMs: validCommentMs,
      firstAppearanceIdx: i,
    });

    if (namespacedSourceId) {
      if (!recordsByNamespacedSourceId.has(namespacedSourceId)) {
        recordsByNamespacedSourceId.set(namespacedSourceId, new Set());
      }
      recordsByNamespacedSourceId.get(namespacedSourceId)!.add(profile.id);

      if (canonicalUrl) {
        if (!urlsByNamespacedSourceId.has(namespacedSourceId)) {
          urlsByNamespacedSourceId.set(namespacedSourceId, new Set());
        }
        urlsByNamespacedSourceId.get(namespacedSourceId)!.add(canonicalUrl);
      }
    }
  }

  // Detect conflicting canonical URLs tied to the same provider-namespaced sourceProfileId
  const conflictedSourceIds = new Set<string>();
  for (const [nsId, urlSet] of urlsByNamespacedSourceId.entries()) {
    if (urlSet.size > 1) {
      conflictedSourceIds.add(nsId);
      const involvedRecordIds = Array.from(recordsByNamespacedSourceId.get(nsId) ?? []).sort();
      const involvedUrls = Array.from(urlSet).sort();
      const rawSourceId = nsId.slice(providerId.length + 2);
      identityConflicts.push({
        code: 'CONFLICTING_URLS_FOR_SOURCE_ID',
        message: `Source profile ID "${rawSourceId}" appeared with ${involvedUrls.length} conflicting canonical URLs. Records were kept separate instead of performing an unsafe merge.`,
        involvedSourceRecordIds: involvedRecordIds,
        involvedSourceProfileIds: [rawSourceId],
        involvedUrls,
        resolutionAction:
          'Separated conflicting URL records into distinct identities and blocked transitive merges through this source ID.',
      });
    }
  }

  // Pass 2: Assign each profile observation to a deterministic, conflict-safe identity group
  const groupsByKey = new Map<string, IdentityGroupAccumulator>();
  const resolvedIdByRecordId = new Map<string, string>();
  const unresolvedReasonByRecordId = new Map<string, string>();

  const sortedObservations = Array.from(observationByRecordId.values()).sort(
    (a, b) => a.firstAppearanceIdx - b.firstAppearanceIdx
  );

  for (const obs of sortedObservations) {
    const { canonicalUrl, namespacedSourceId, record } = obs;

    if (!canonicalUrl && !namespacedSourceId) {
      unresolvedReasonByRecordId.set(
        record.id,
        'Commenter profile lacks both a valid profile URL and a reliable source profile identifier.'
      );
      continue;
    }

    let groupKey: string;
    let effectiveCanonicalUrl: string | null = canonicalUrl;
    let basisHint: 'canonical_url' | 'source_profile_id' | 'single_record' = 'single_record';

    if (namespacedSourceId && conflictedSourceIds.has(namespacedSourceId)) {
      if (canonicalUrl) {
        // Keep distinct per contradictory URL without merging across contradictory signals
        groupKey = `conflict::${namespacedSourceId}::${canonicalUrl}`;
        basisHint = 'canonical_url';
      } else {
        // Record lacks URL and its sourceProfileId points to contradictory URLs -> block transitive merge
        groupKey = `conflict::record::${record.id}`;
        const rawSourceId = namespacedSourceId.slice(providerId.length + 2);
        identityConflicts.push({
          code: 'TRANSITIVE_MERGE_BLOCKED',
          message: `Blocked transitive merge for record "${record.id}" because source profile ID "${rawSourceId}" is linked to conflicting canonical URLs.`,
          involvedSourceRecordIds: [record.id],
          involvedSourceProfileIds: [rawSourceId],
          involvedUrls: Array.from(urlsByNamespacedSourceId.get(namespacedSourceId) ?? []).sort(),
          resolutionAction: 'Preserved record as an isolated identity pending source clarification.',
        });
      }
    } else if (canonicalUrl) {
      groupKey = `url::${canonicalUrl}`;
      basisHint = 'canonical_url';
    } else if (namespacedSourceId) {
      const associatedUrls = urlsByNamespacedSourceId.get(namespacedSourceId);
      if (associatedUrls && associatedUrls.size === 1) {
        const soleUrl = Array.from(associatedUrls)[0];
        groupKey = `url::${soleUrl}`;
        effectiveCanonicalUrl = soleUrl;
        basisHint = 'source_profile_id';
      } else {
        groupKey = `src::${namespacedSourceId}`;
        basisHint = 'source_profile_id';
      }
    } else {
      unresolvedReasonByRecordId.set(
        record.id,
        'Commenter identity could not be resolved from available strong signals.'
      );
      continue;
    }

    const resolvedId = makeDeterministicResolvedId(groupKey);
    resolvedIdByRecordId.set(record.id, resolvedId);

    const existingGroup = groupsByKey.get(groupKey);
    if (existingGroup) {
      existingGroup.observations.push(obs);
      if (!existingGroup.canonicalUrl && effectiveCanonicalUrl) {
        existingGroup.canonicalUrl = effectiveCanonicalUrl;
      }
      if (existingGroup.observations.length > 1) {
        // If multiple source records joined on canonicalUrl, mark matchBasis accordingly
        if (basisHint === 'source_profile_id' && existingGroup.matchBasis === 'single_record') {
          existingGroup.matchBasis = 'source_profile_id';
        } else if (existingGroup.canonicalUrl && obs.canonicalUrl) {
          existingGroup.matchBasis = 'canonical_url';
        } else {
          existingGroup.matchBasis = 'source_profile_id';
        }
      }
    } else {
      groupsByKey.set(groupKey, {
        groupKey,
        resolvedId,
        matchBasis: 'single_record',
        canonicalUrl: effectiveCanonicalUrl,
        firstAppearanceIdx: obs.firstAppearanceIdx,
        observations: [obs],
        commentIds: [],
        postIds: new Set<string>(),
      });
    }
  }

  const groupByResolvedId = new Map<string, IdentityGroupAccumulator>();
  for (const group of groupsByKey.values()) {
    groupByResolvedId.set(group.resolvedId, group);
  }

  // Pass 3: Bind every extracted comment event to its resolved identity OR unresolved bucket
  const extractedComments: ExtractedCommentEvent[] = [];

  for (const comment of comments) {
    const profile = comment.commenterProfileId
      ? profilesById.get(comment.commenterProfileId)
      : undefined;

    if (!profile) {
      const reason =
        'Referenced commenter profile record was missing from the active provider dataset. No LinkedIn URL was fabricated.';
      unresolvedCommenters.push({
        commentId: comment.id,
        sourceCommentId: comment.sourceCommentId,
        postId: comment.postId,
        commenterProfileId: comment.commenterProfileId || null,
        commenterSourceId: comment.commenterSourceId,
        publishedAt: comment.publishedAt,
        content: comment.content,
        reason,
        provenance: comment.provenance,
      });
      extractedComments.push({
        id: comment.id,
        sourceCommentId: comment.sourceCommentId,
        postId: comment.postId,
        commenterProfileId: comment.commenterProfileId || null,
        commenterSourceId: comment.commenterSourceId,
        resolvedProfileId: null,
        identityStatus: 'unresolved',
        publishedAt: comment.publishedAt,
        content: comment.content,
        parentCommentId: comment.parentCommentId,
        provenance: comment.provenance,
      });
      continue;
    }

    const resolvedId = resolvedIdByRecordId.get(profile.id);
    if (!resolvedId) {
      const reason =
        unresolvedReasonByRecordId.get(profile.id) ??
        'Commenter record lacked reliable identity signals.';
      unresolvedCommenters.push({
        commentId: comment.id,
        sourceCommentId: comment.sourceCommentId,
        postId: comment.postId,
        commenterProfileId: profile.id,
        commenterSourceId: profile.sourceProfileId ?? comment.commenterSourceId,
        publishedAt: comment.publishedAt,
        content: comment.content,
        reason,
        provenance: comment.provenance,
      });
      extractedComments.push({
        id: comment.id,
        sourceCommentId: comment.sourceCommentId,
        postId: comment.postId,
        commenterProfileId: profile.id,
        commenterSourceId: profile.sourceProfileId ?? comment.commenterSourceId,
        resolvedProfileId: null,
        identityStatus: 'unresolved',
        publishedAt: comment.publishedAt,
        content: comment.content,
        parentCommentId: comment.parentCommentId,
        provenance: comment.provenance,
      });
      continue;
    }

    const group = groupByResolvedId.get(resolvedId)!;
    group.commentIds.push(comment.id);
    group.postIds.add(comment.postId);

    extractedComments.push({
      id: comment.id,
      sourceCommentId: comment.sourceCommentId,
      postId: comment.postId,
      commenterProfileId: profile.id,
      commenterSourceId: profile.sourceProfileId ?? comment.commenterSourceId,
      resolvedProfileId: resolvedId,
      identityStatus: 'resolved',
      publishedAt: comment.publishedAt,
      content: comment.content,
      parentCommentId: comment.parentCommentId,
      provenance: comment.provenance,
    });
  }

  // Pass 4: Build final ResolvedProfessionalProfile records with field reconciliation & evidence
  const activeGroups = Array.from(groupsByKey.values())
    .filter((g) => g.commentIds.length > 0)
    .sort((a, b) => {
      if (a.firstAppearanceIdx !== b.firstAppearanceIdx) {
        return a.firstAppearanceIdx - b.firstAppearanceIdx;
      }
      return a.resolvedId.localeCompare(b.resolvedId);
    });

  let identityMergeCount = 0;
  const resolvedProfiles: ResolvedProfessionalProfile[] = [];

  for (let idx = 0; idx < activeGroups.length; idx++) {
    const group = activeGroups[idx];
    const observations = group.observations;
    const mergedExtraRecords = Math.max(0, observations.length - 1);
    identityMergeCount += mergedExtraRecords;

    const fieldConflicts: FieldConflict[] = [];
    const nameRec = reconcileField('name', observations, (r) => r.name);
    const roleRec = reconcileField('currentRole', observations, (r) => r.currentRole);
    const orgRec = reconcileField('organisation', observations, (r) => r.organisation);
    const locRec = reconcileField('location', observations, (r) => r.location);
    const summaryRec = reconcileField(
      'headlineOrSummary',
      observations,
      (r) => r.headlineOrSummary
    );

    for (const conflict of [
      nameRec.conflict,
      roleRec.conflict,
      orgRec.conflict,
      locRec.conflict,
      summaryRec.conflict,
    ]) {
      if (conflict) {
        fieldConflicts.push(conflict);
        identityConflicts.push({
          code: 'CONFLICTING_FIELD_VALUES',
          message: `Merged identity "${nameRec.value ?? group.resolvedId}" has conflicting source values for "${conflict.field}".`,
          involvedSourceRecordIds: observations.map((o) => o.record.id).sort(),
          involvedSourceProfileIds: Array.from(
            new Set(
              observations
                .map((o) => o.record.sourceProfileId)
                .filter((id): id is string => Boolean(id))
            )
          ).sort(),
          involvedUrls: Array.from(
            new Set(
              observations
                .map((o) => o.originalUrl)
                .filter((u): u is string => Boolean(u))
            )
          ).sort(),
          resolutionAction: conflict.note,
        });
      }
    }

    // Combine non-null professionalEvidence snippets without duplicating identical entries
    const evidenceSet = new Set<string>();
    for (const obs of observations) {
      if (obs.record.professionalEvidence?.trim()) {
        evidenceSet.add(obs.record.professionalEvidence.normalize('NFC').trim());
      }
    }
    const professionalEvidence =
      evidenceSet.size > 0 ? Array.from(evidenceSet).join(' | ') : null;

    const sourceRecordIds = Array.from(new Set(observations.map((o) => o.record.id))).sort();
    const sourceProfileIds = Array.from(
      new Set(
        observations
          .map((o) => o.record.sourceProfileId)
          .filter((id): id is string => Boolean(id))
      )
    ).sort();
    const originalProfileUrls = Array.from(
      new Set(
        observations
          .map((o) => o.originalUrl)
          .filter((u): u is string => Boolean(u))
      )
    );

    const dataCompleteness = computeProfileDataCompleteness({
      currentRole: roleRec.value,
      organisation: orgRec.value,
      location: locRec.value,
      headlineOrSummary: summaryRec.value,
    });

    const matchBasis: IdentityResolutionEvidence['matchBasis'] =
      observations.length === 1 ? 'single_record' : group.matchBasis;

    const evidenceNote =
      observations.length === 1
        ? `Single source profile record (${sourceRecordIds[0]})${group.canonicalUrl ? ` verified via canonical URL ${group.canonicalUrl}` : ' resolved via provider source ID (no profile URL available)'}.`
        : matchBasis === 'canonical_url'
        ? `Merged ${observations.length} source profile records (${sourceRecordIds.join(', ')}) sharing canonical profile URL ${group.canonicalUrl}.`
        : `Merged ${observations.length} source profile records (${sourceRecordIds.join(', ')}) sharing non-conflicting provider source profile ID.`;

    const associatedPostIds = Array.from(group.postIds);

    resolvedProfiles.push({
      id: group.resolvedId,
      extractionOrder: idx + 1,
      sourceRecordIds,
      sourceProfileIds,
      name: nameRec.value ?? 'Unnamed Commenter',
      canonicalProfileUrl: group.canonicalUrl,
      originalProfileUrls,
      currentRole: roleRec.value,
      organisation: orgRec.value,
      location: locRec.value,
      headlineOrSummary: summaryRec.value,
      professionalEvidence,
      dataCompleteness,
      fieldConflicts,
      associatedPostIds,
      associatedCommentIds: group.commentIds,
      commentCount: group.commentIds.length,
      distinctPostCount: associatedPostIds.length,
      identityEvidence: {
        matchBasis,
        mergedRecordCount: observations.length,
        sourceRecordIds,
        sourceProfileIds,
        canonicalProfileUrl: group.canonicalUrl,
        originalProfileUrls,
        note: evidenceNote,
      },
      provenance: observations[0].record.provenance,
      aiAnalysisStatus: 'pending_phase_06',
      semanticRelevanceScore: null,
      evidenceConfidence: null,
      rankingExplanation: null,
      targetCategory: null,
    });
  }

  if (unresolvedCommenters.length > 0) {
    warnings.push(
      `${unresolvedCommenters.length} comment event${unresolvedCommenters.length === 1 ? '' : 's'} had unresolved commenter identities and were recorded separately without inventing LinkedIn URLs.`
    );
  }
  if (identityConflicts.length > 0) {
    warnings.push(
      `${identityConflicts.length} identity or field-reconciliation conflict${identityConflicts.length === 1 ? '' : 's'} detected and preserved in run diagnostics.`
    );
  }

  return {
    resolvedProfiles,
    extractedComments,
    unresolvedCommenters,
    identityConflicts,
    identityMergeCount,
    warnings,
  };
}
