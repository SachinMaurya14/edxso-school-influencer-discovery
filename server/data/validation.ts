import {
  DATASET_SCHEMA_VERSION,
  RetrievalCompletenessSchema,
  STORAGE_LIMITS,
  SUPPORTED_DATASET_SCHEMA_VERSIONS,
  type CanonicalCommentRecord,
  type CanonicalDatasetMetadata,
  type CanonicalPostCommenterRelation,
  type CanonicalPostRecord,
  type CanonicalProfileRecord,
  type CanonicalSourceProvenance,
  type CompletenessBreakdown,
  type ImportDiagnostic,
  type ImportValidationReport,
  type MissingFieldStats,
  type RetrievalCompleteness,
} from '../../shared/providerSchemas.ts';
import {
  computeProfileDataCompleteness,
  normalizeAndValidateUrl,
  normalizeIsoDate,
  normalizeTextField,
} from './normalisation.ts';
import { DEFAULT_RETENTION_NOTE } from './provenance.ts';

export interface RawPostInput {
  location: string;
  id?: unknown;
  sourcePostId?: unknown;
  postUrl?: unknown;
  authorName?: unknown;
  authorProfileUrl?: unknown;
  publishedAt?: unknown;
  contentSnippet?: unknown;
  topicTags?: unknown;
  knownCommentTotal?: unknown;
  commentCompleteness?: unknown;
  completenessNote?: unknown;
  sourceName?: unknown;
}

export interface RawProfileInput {
  location: string;
  id?: unknown;
  sourceProfileId?: unknown;
  profileUrl?: unknown;
  name?: unknown;
  currentRole?: unknown;
  organisation?: unknown;
  locationText?: unknown;
  headlineOrSummary?: unknown;
  professionalEvidence?: unknown;
  sourceName?: unknown;
}

export interface RawCommentInput {
  location: string;
  id?: unknown;
  sourceCommentId?: unknown;
  postId?: unknown;
  commenterProfileId?: unknown;
  commenterSourceId?: unknown;
  publishedAt?: unknown;
  content?: unknown;
  parentCommentId?: unknown;
  sourceName?: unknown;
}

export interface NormalizedDatasetResult {
  report: ImportValidationReport;
  dataset: ValidatedDatasetBundle | null;
}

export interface ValidatedDatasetBundle {
  metadata: CanonicalDatasetMetadata;
  posts: CanonicalPostRecord[];
  comments: CanonicalCommentRecord[];
  profiles: CanonicalProfileRecord[];
  relationships: CanonicalPostCommenterRelation[];
  validationReport: ImportValidationReport;
}

export interface ValidationPipelineInput {
  format: 'json' | 'csv' | 'fixture';
  datasetId: string;
  datasetName: string;
  schemaVersion: string | null;
  fileSizeBytes: number;
  totalInputRecords: number;
  isSynthetic: boolean;
  sourceDescription: string;
  authorisationDeclaration: string;
  referenceTimestamp: string | null;
  dateStrategyNote: string | null;
  sourceRetrievedAt: string | null;
  supportedTopics: string[];
  baseProvenance: CanonicalSourceProvenance;
  posts: RawPostInput[];
  profiles: RawProfileInput[];
  comments: RawCommentInput[];
  preDiagnostics?: ImportDiagnostic[];
  duplicateSourceRecordCount?: number;
  metadataConflicts?: number;
  nowIso: string;
}

function parseCompleteness(
  raw: unknown
): { value: RetrievalCompleteness; defaulted: boolean; invalid: boolean } {
  if (raw === null || raw === undefined) {
    return { value: 'unknown', defaulted: true, invalid: false };
  }
  if (typeof raw !== 'string') {
    return { value: 'unknown', defaulted: false, invalid: true };
  }
  const lower = raw.trim().toLowerCase();
  if (lower.length === 0) {
    return { value: 'unknown', defaulted: true, invalid: false };
  }
  const parsed = RetrievalCompletenessSchema.safeParse(lower);
  if (!parsed.success) {
    return { value: 'unknown', defaulted: false, invalid: true };
  }
  return { value: parsed.data, defaulted: false, invalid: false };
}

function parseKnownTotal(
  raw: unknown
): { value: number | null; invalid: boolean } {
  if (raw === null || raw === undefined || raw === '') {
    return { value: null, invalid: false };
  }
  if (typeof raw === 'number') {
    if (!Number.isInteger(raw) || raw < 0) {
      return { value: null, invalid: true };
    }
    return { value: raw, invalid: false };
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0) return { value: null, invalid: false };
    if (!/^\d+$/.test(trimmed)) return { value: null, invalid: true };
    const n = Number(trimmed);
    if (!Number.isSafeInteger(n) || n < 0) return { value: null, invalid: true };
    return { value: n, invalid: false };
  }
  return { value: null, invalid: true };
}

export function validateAndNormalizeDataset(
  input: ValidationPipelineInput
): NormalizedDatasetResult {
  const allDiagnostics: ImportDiagnostic[] = [...(input.preDiagnostics ?? [])];
  let errorCount = allDiagnostics.filter((d) => d.severity === 'error').length;
  let warningCount = allDiagnostics.filter((d) => d.severity === 'warning').length;
  let referentialIntegrityErrors = 0;
  let metadataConflicts = input.metadataConflicts ?? 0;
  let completenessWarnings = 0;
  let duplicateSourceRecordCount = input.duplicateSourceRecordCount ?? 0;
  let invalidRecords = 0;

  const pushDiag = (diag: ImportDiagnostic) => {
    if (diag.severity === 'error') errorCount += 1;
    if (diag.severity === 'warning') warningCount += 1;
    allDiagnostics.push(diag);
  };

  // 1. Schema version validation
  if (
    input.schemaVersion !== null &&
    !(SUPPORTED_DATASET_SCHEMA_VERSIONS as readonly string[]).includes(
      input.schemaVersion
    )
  ) {
    pushDiag({
      location: 'root',
      field: 'schemaVersion',
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      message: `Unsupported schemaVersion "${input.schemaVersion}". Supported versions: ${SUPPORTED_DATASET_SCHEMA_VERSIONS.join(', ')}.`,
      severity: 'error',
      suggestion: `Set "schemaVersion": "${DATASET_SCHEMA_VERSION}".`,
    });
  }

  // 2. Record-count limits check
  if (input.posts.length > STORAGE_LIMITS.maxPostsPerDataset) {
    pushDiag({
      location: 'posts',
      field: 'posts',
      code: 'LIMIT_EXCEEDED',
      message: `Dataset contains ${input.posts.length} posts, exceeding the ceiling of ${STORAGE_LIMITS.maxPostsPerDataset} posts per dataset.`,
      severity: 'error',
      suggestion: `Split the import into ${STORAGE_LIMITS.maxPostsPerDataset} or fewer posts.`,
    });
  }
  if (input.comments.length > STORAGE_LIMITS.maxCommentsPerDataset) {
    pushDiag({
      location: 'comments',
      field: 'comments',
      code: 'LIMIT_EXCEEDED',
      message: `Dataset contains ${input.comments.length} comments, exceeding the ceiling of ${STORAGE_LIMITS.maxCommentsPerDataset} comments per dataset.`,
      severity: 'error',
      suggestion: `Reduce the import to ${STORAGE_LIMITS.maxCommentsPerDataset} or fewer comments.`,
    });
  }
  if (input.profiles.length > STORAGE_LIMITS.maxProfilesPerDataset) {
    pushDiag({
      location: 'profiles',
      field: 'profiles',
      code: 'LIMIT_EXCEEDED',
      message: `Dataset contains ${input.profiles.length} profiles, exceeding the ceiling of ${STORAGE_LIMITS.maxProfilesPerDataset} profiles per dataset.`,
      severity: 'error',
      suggestion: `Reduce the import to ${STORAGE_LIMITS.maxProfilesPerDataset} or fewer profiles.`,
    });
  }

  if (input.posts.length === 0) {
    pushDiag({
      location: 'posts',
      field: 'posts',
      code: 'NO_POSTS',
      message: 'Dataset must include at least one valid post record.',
      severity: 'error',
      suggestion: 'Provide at least one post record with id, url, author, publication date, and snippet.',
    });
  }

  const missingFieldStats: MissingFieldStats = {
    missingRole: 0,
    missingOrganisation: 0,
    missingLocation: 0,
    missingSummary: 0,
    missingCommentTimestamp: 0,
    missingKnownCommentTotal: 0,
  };

  // 3. Validate posts
  const postMap = new Map<string, CanonicalPostRecord>();
  const seenPostIds = new Set<string>();
  const postOrder: string[] = [];

  for (const rawPost of input.posts) {
    let recordHasError = false;

    const idRes = normalizeTextField(rawPost.id, STORAGE_LIMITS.maxShortFieldLength);
    if (!idRes.value || idRes.exceededMaxLength) {
      recordHasError = true;
      pushDiag({
        location: rawPost.location,
        field: 'id',
        code: idRes.exceededMaxLength ? 'FIELD_TOO_LONG' : 'MISSING_REQUIRED_FIELD',
        message: idRes.exceededMaxLength
          ? `Post ID exceeds ${STORAGE_LIMITS.maxShortFieldLength} characters.`
          : 'Post record is missing a required id.',
        severity: 'error',
        suggestion: 'Provide a unique non-empty post identifier.',
      });
    } else if (seenPostIds.has(idRes.value)) {
      recordHasError = true;
      duplicateSourceRecordCount += 1;
      pushDiag({
        location: rawPost.location,
        field: 'id',
        code: 'DUPLICATE_ID',
        message: `Duplicate post identifier "${idRes.value}".`,
        severity: 'error',
        suggestion: 'Ensure each post record in the JSON posts collection has a unique id.',
      });
    } else {
      seenPostIds.add(idRes.value);
    }

    const urlRes = normalizeAndValidateUrl(rawPost.postUrl);
    if (!urlRes.originalUrl || urlRes.error) {
      recordHasError = true;
      pushDiag({
        location: rawPost.location,
        field: 'postUrl',
        code: urlRes.errorCode ?? 'MISSING_REQUIRED_FIELD',
        message: urlRes.error ?? 'Post record is missing a required postUrl.',
        severity: 'error',
        suggestion: 'Supply a valid https:// post URL.',
      });
    }

    const authorRes = normalizeTextField(
      rawPost.authorName,
      STORAGE_LIMITS.maxShortFieldLength
    );
    if (!authorRes.value || authorRes.exceededMaxLength) {
      recordHasError = true;
      pushDiag({
        location: rawPost.location,
        field: 'authorName',
        code: authorRes.exceededMaxLength ? 'FIELD_TOO_LONG' : 'MISSING_REQUIRED_FIELD',
        message: authorRes.exceededMaxLength
          ? `Author name exceeds ${STORAGE_LIMITS.maxShortFieldLength} characters.`
          : 'Post record is missing a required authorName.',
        severity: 'error',
        suggestion: 'Provide the post author name.',
      });
    }

    const authorUrlRes = normalizeAndValidateUrl(rawPost.authorProfileUrl);
    if (authorUrlRes.error) {
      recordHasError = true;
      pushDiag({
        location: rawPost.location,
        field: 'authorProfileUrl',
        code: authorUrlRes.errorCode ?? 'INVALID_URL',
        message: authorUrlRes.error,
        severity: 'error',
        suggestion: 'Provide a valid https:// author profile URL or leave blank.',
      });
    }

    const dateRes = normalizeIsoDate(rawPost.publishedAt);
    if (!dateRes.iso || dateRes.error) {
      recordHasError = true;
      pushDiag({
        location: rawPost.location,
        field: 'publishedAt',
        code: 'INVALID_DATE',
        message: dateRes.error ?? 'Post record is missing a required publishedAt date.',
        severity: 'error',
        suggestion: 'Use ISO 8601 format such as 2026-11-20T12:00:00Z or 2026-11-20.',
      });
    }

    const snippetRes = normalizeTextField(
      rawPost.contentSnippet,
      STORAGE_LIMITS.maxSnippetLength
    );
    if (!snippetRes.value || snippetRes.exceededMaxLength) {
      recordHasError = true;
      pushDiag({
        location: rawPost.location,
        field: 'contentSnippet',
        code: snippetRes.exceededMaxLength ? 'FIELD_TOO_LONG' : 'MISSING_REQUIRED_FIELD',
        message: snippetRes.exceededMaxLength
          ? `Post contentSnippet exceeds ${STORAGE_LIMITS.maxSnippetLength} characters.`
          : 'Post record is missing a required contentSnippet.',
        severity: 'error',
        suggestion: 'Provide a permitted post text snippet.',
      });
    }

    const knownTotalRes = parseKnownTotal(rawPost.knownCommentTotal);
    if (knownTotalRes.invalid) {
      recordHasError = true;
      pushDiag({
        location: rawPost.location,
        field: 'knownCommentTotal',
        code: 'INVALID_NUMBER',
        message: 'knownCommentTotal must be a non-negative integer or null.',
        severity: 'error',
        suggestion: 'Use a whole number >= 0 or omit the field when unknown.',
      });
    } else if (knownTotalRes.value === null) {
      missingFieldStats.missingKnownCommentTotal += 1;
    }

    const completenessRes = parseCompleteness(rawPost.commentCompleteness);
    if (completenessRes.invalid) {
      recordHasError = true;
      pushDiag({
        location: rawPost.location,
        field: 'commentCompleteness',
        code: 'INVALID_COMPLETENESS_STATUS',
        message: `Invalid commentCompleteness value "${String(rawPost.commentCompleteness)}".`,
        severity: 'error',
        suggestion: 'Use one of: complete, partial, unknown, unavailable.',
      });
    } else if (completenessRes.defaulted && !input.isSynthetic) {
      completenessWarnings += 1;
      pushDiag({
        location: rawPost.location,
        field: 'commentCompleteness',
        code: 'COMPLETENESS_DEFAULTED_UNKNOWN',
        message:
          'commentCompleteness was omitted; defaulted to "unknown" rather than assuming complete coverage.',
        severity: 'warning',
        suggestion: 'Specify complete, partial, unknown, or unavailable when known.',
      });
    }

    const sourcePostIdRes = normalizeTextField(
      rawPost.sourcePostId,
      STORAGE_LIMITS.maxShortFieldLength
    );
    const noteRes = normalizeTextField(rawPost.completenessNote, 400);
    const sourceNameRes = normalizeTextField(rawPost.sourceName, STORAGE_LIMITS.maxShortFieldLength);

    const topicTags: string[] = [];
    if (Array.isArray(rawPost.topicTags)) {
      for (const t of rawPost.topicTags.slice(0, 12)) {
        const tn = normalizeTextField(t, 80);
        if (tn.value && !tn.exceededMaxLength) topicTags.push(tn.value);
      }
    }

    if (recordHasError) {
      invalidRecords += 1;
      continue;
    }

    const postId = idRes.value as string;
    const postProvenance: CanonicalSourceProvenance = sourceNameRes.value
      ? { ...input.baseProvenance, sourceName: sourceNameRes.value }
      : input.baseProvenance;

    postMap.set(postId, {
      id: postId,
      sourcePostId: sourcePostIdRes.value,
      originalUrl: urlRes.originalUrl as string,
      canonicalUrl: urlRes.canonicalUrl,
      authorName: authorRes.value as string,
      authorProfileUrl: authorUrlRes.originalUrl,
      publishedAt: dateRes.iso as string,
      contentSnippet: snippetRes.value as string,
      topicTags,
      knownCommentTotal: knownTotalRes.value,
      retrievedCommentCount: 0, // computed from actual accepted comments below
      commentCompleteness: completenessRes.value,
      completenessNote: noteRes.value,
      provenance: postProvenance,
    });
    postOrder.push(postId);
  }

  // 4. Validate profiles
  const profileMap = new Map<string, CanonicalProfileRecord>();
  const seenProfileIds = new Set<string>();
  const profileOrder: string[] = [];

  for (const rawProf of input.profiles) {
    let recordHasError = false;

    const idRes = normalizeTextField(rawProf.id, STORAGE_LIMITS.maxShortFieldLength);
    if (!idRes.value || idRes.exceededMaxLength) {
      recordHasError = true;
      pushDiag({
        location: rawProf.location,
        field: 'id',
        code: idRes.exceededMaxLength ? 'FIELD_TOO_LONG' : 'MISSING_REQUIRED_FIELD',
        message: idRes.exceededMaxLength
          ? `Profile ID exceeds ${STORAGE_LIMITS.maxShortFieldLength} characters.`
          : 'Profile record is missing a required id.',
        severity: 'error',
        suggestion: 'Provide a unique profile identifier.',
      });
    } else if (seenProfileIds.has(idRes.value)) {
      recordHasError = true;
      duplicateSourceRecordCount += 1;
      pushDiag({
        location: rawProf.location,
        field: 'id',
        code: 'DUPLICATE_ID',
        message: `Duplicate profile identifier "${idRes.value}".`,
        severity: 'error',
        suggestion: 'Ensure each profile record has a unique id.',
      });
    } else {
      seenProfileIds.add(idRes.value);
    }

    const urlRes = normalizeAndValidateUrl(rawProf.profileUrl);
    if (!urlRes.originalUrl || urlRes.error) {
      recordHasError = true;
      pushDiag({
        location: rawProf.location,
        field: 'profileUrl',
        code: urlRes.errorCode ?? 'MISSING_REQUIRED_FIELD',
        message: urlRes.error ?? 'Profile record is missing a required profileUrl.',
        severity: 'error',
        suggestion: 'Provide a valid https:// profile URL.',
      });
    }

    const nameRes = normalizeTextField(rawProf.name, STORAGE_LIMITS.maxShortFieldLength);
    if (!nameRes.value || nameRes.exceededMaxLength) {
      recordHasError = true;
      pushDiag({
        location: rawProf.location,
        field: 'name',
        code: nameRes.exceededMaxLength ? 'FIELD_TOO_LONG' : 'MISSING_REQUIRED_FIELD',
        message: nameRes.exceededMaxLength
          ? `Profile name exceeds ${STORAGE_LIMITS.maxShortFieldLength} characters.`
          : 'Profile record is missing a required name.',
        severity: 'error',
        suggestion: 'Provide the professional name.',
      });
    }

    const roleRes = normalizeTextField(rawProf.currentRole, STORAGE_LIMITS.maxShortFieldLength);
    const orgRes = normalizeTextField(rawProf.organisation, STORAGE_LIMITS.maxShortFieldLength);
    const locRes = normalizeTextField(rawProf.locationText, STORAGE_LIMITS.maxShortFieldLength);
    const summaryRes = normalizeTextField(
      rawProf.headlineOrSummary,
      STORAGE_LIMITS.maxTextFieldLength
    );
    const evidenceRes = normalizeTextField(
      rawProf.professionalEvidence,
      STORAGE_LIMITS.maxTextFieldLength
    );
    const sourceProfileIdRes = normalizeTextField(
      rawProf.sourceProfileId,
      STORAGE_LIMITS.maxShortFieldLength
    );
    const sourceNameRes = normalizeTextField(
      rawProf.sourceName,
      STORAGE_LIMITS.maxShortFieldLength
    );

    for (const [fieldName, res, maxLen] of [
      ['currentRole', roleRes, STORAGE_LIMITS.maxShortFieldLength],
      ['organisation', orgRes, STORAGE_LIMITS.maxShortFieldLength],
      ['location', locRes, STORAGE_LIMITS.maxShortFieldLength],
      ['headlineOrSummary', summaryRes, STORAGE_LIMITS.maxTextFieldLength],
      ['professionalEvidence', evidenceRes, STORAGE_LIMITS.maxTextFieldLength],
    ] as const) {
      if (res.exceededMaxLength) {
        recordHasError = true;
        pushDiag({
          location: rawProf.location,
          field: fieldName,
          code: 'FIELD_TOO_LONG',
          message: `Field "${fieldName}" exceeds ${maxLen} characters.`,
          severity: 'error',
          suggestion: `Shorten "${fieldName}" to ${maxLen} characters or fewer.`,
        });
      }
    }

    if (recordHasError) {
      invalidRecords += 1;
      continue;
    }

    // Track missing optional fields as warnings without rejecting valid profiles
    if (!roleRes.value) missingFieldStats.missingRole += 1;
    if (!orgRes.value) missingFieldStats.missingOrganisation += 1;
    if (!locRes.value) missingFieldStats.missingLocation += 1;
    if (!summaryRes.value) missingFieldStats.missingSummary += 1;

    const dataCompleteness = computeProfileDataCompleteness({
      currentRole: roleRes.value,
      organisation: orgRes.value,
      location: locRes.value,
      headlineOrSummary: summaryRes.value,
    });

    if (dataCompleteness.missingFields.length > 0 && !input.isSynthetic) {
      pushDiag({
        location: rawProf.location,
        field: dataCompleteness.missingFields[0] ?? null,
        code: 'OPTIONAL_FIELD_MISSING',
        message: `Profile "${idRes.value}" is missing optional professional context: ${dataCompleteness.missingFields.join(', ')}. Preserved as null.`,
        severity: 'warning',
        suggestion: 'Supply role, organisation, location, or summary when available in the authorised source.',
      });
    }

    const profProvenance: CanonicalSourceProvenance = sourceNameRes.value
      ? { ...input.baseProvenance, sourceName: sourceNameRes.value }
      : input.baseProvenance;

    const profId = idRes.value as string;
    profileMap.set(profId, {
      id: profId,
      sourceProfileId: sourceProfileIdRes.value,
      originalProfileUrl: urlRes.originalUrl as string,
      canonicalProfileUrl: urlRes.canonicalUrl,
      name: nameRes.value as string,
      currentRole: roleRes.value,
      organisation: orgRes.value,
      location: locRes.value,
      headlineOrSummary: summaryRes.value,
      professionalEvidence: evidenceRes.value,
      dataCompleteness,
      provenance: profProvenance,
    });
    profileOrder.push(profId);
  }

  // 5. Validate comments & referential integrity
  const commentMap = new Map<string, CanonicalCommentRecord>();
  const seenCommentIds = new Set<string>();
  const commentsList: CanonicalCommentRecord[] = [];

  for (const rawCmt of input.comments) {
    let recordHasError = false;

    const idRes = normalizeTextField(rawCmt.id, STORAGE_LIMITS.maxShortFieldLength);
    if (!idRes.value || idRes.exceededMaxLength) {
      recordHasError = true;
      pushDiag({
        location: rawCmt.location,
        field: 'id',
        code: idRes.exceededMaxLength ? 'FIELD_TOO_LONG' : 'MISSING_REQUIRED_FIELD',
        message: idRes.exceededMaxLength
          ? `Comment ID exceeds ${STORAGE_LIMITS.maxShortFieldLength} characters.`
          : 'Comment record is missing a required id.',
        severity: 'error',
        suggestion: 'Provide a unique comment identifier.',
      });
    } else if (seenCommentIds.has(idRes.value)) {
      recordHasError = true;
      duplicateSourceRecordCount += 1;
      pushDiag({
        location: rawCmt.location,
        field: 'id',
        code: 'DUPLICATE_ID',
        message: `Duplicate comment identifier "${idRes.value}".`,
        severity: 'error',
        suggestion: 'Ensure each comment event has a unique id.',
      });
    } else {
      seenCommentIds.add(idRes.value);
    }

    const postIdRes = normalizeTextField(rawCmt.postId, STORAGE_LIMITS.maxShortFieldLength);
    if (!postIdRes.value) {
      recordHasError = true;
      pushDiag({
        location: rawCmt.location,
        field: 'postId',
        code: 'MISSING_REQUIRED_FIELD',
        message: 'Comment record is missing a required postId.',
        severity: 'error',
        suggestion: 'Reference an existing post id.',
      });
    } else if (!postMap.has(postIdRes.value)) {
      recordHasError = true;
      referentialIntegrityErrors += 1;
      pushDiag({
        location: rawCmt.location,
        field: 'postId',
        code: 'REFERENTIAL_INTEGRITY',
        message: `Comment references unknown postId "${postIdRes.value}".`,
        severity: 'error',
        suggestion: 'Include the matching post record in posts or correct the postId.',
      });
    }

    const profIdRes = normalizeTextField(
      rawCmt.commenterProfileId,
      STORAGE_LIMITS.maxShortFieldLength
    );
    if (!profIdRes.value) {
      recordHasError = true;
      pushDiag({
        location: rawCmt.location,
        field: 'commenterProfileId',
        code: 'MISSING_REQUIRED_FIELD',
        message: 'Comment record is missing a required commenterProfileId.',
        severity: 'error',
        suggestion: 'Reference an existing profile id.',
      });
    } else if (!profileMap.has(profIdRes.value)) {
      recordHasError = true;
      referentialIntegrityErrors += 1;
      pushDiag({
        location: rawCmt.location,
        field: 'commenterProfileId',
        code: 'REFERENTIAL_INTEGRITY',
        message: `Comment references unknown commenterProfileId "${profIdRes.value}".`,
        severity: 'error',
        suggestion: 'Include the matching profile record in profiles or correct commenterProfileId.',
      });
    }

    const contentRes = normalizeTextField(
      rawCmt.content,
      STORAGE_LIMITS.maxTextFieldLength
    );
    if (!contentRes.value || contentRes.exceededMaxLength) {
      recordHasError = true;
      pushDiag({
        location: rawCmt.location,
        field: 'content',
        code: contentRes.exceededMaxLength ? 'FIELD_TOO_LONG' : 'MISSING_REQUIRED_FIELD',
        message: contentRes.exceededMaxLength
          ? `Comment content exceeds ${STORAGE_LIMITS.maxTextFieldLength} characters.`
          : 'Comment record is missing required content text.',
        severity: 'error',
        suggestion: 'Provide permitted comment text or evidence snippet.',
      });
    }

    const dateRes = normalizeIsoDate(rawCmt.publishedAt);
    if (dateRes.error) {
      recordHasError = true;
      pushDiag({
        location: rawCmt.location,
        field: 'publishedAt',
        code: 'INVALID_DATE',
        message: dateRes.error,
        severity: 'error',
        suggestion: 'Use ISO 8601 format or omit comment timestamp if unavailable.',
      });
    } else if (!dateRes.iso) {
      missingFieldStats.missingCommentTimestamp += 1;
    }

    const parentIdRes = normalizeTextField(
      rawCmt.parentCommentId,
      STORAGE_LIMITS.maxShortFieldLength
    );
    const sourceCommentIdRes = normalizeTextField(
      rawCmt.sourceCommentId,
      STORAGE_LIMITS.maxShortFieldLength
    );
    const commenterSourceIdRes = normalizeTextField(
      rawCmt.commenterSourceId,
      STORAGE_LIMITS.maxShortFieldLength
    );
    const sourceNameRes = normalizeTextField(
      rawCmt.sourceName,
      STORAGE_LIMITS.maxShortFieldLength
    );

    if (recordHasError) {
      invalidRecords += 1;
      continue;
    }

    const cmtId = idRes.value as string;
    const cmtProvenance: CanonicalSourceProvenance = sourceNameRes.value
      ? { ...input.baseProvenance, sourceName: sourceNameRes.value }
      : input.baseProvenance;

    const record: CanonicalCommentRecord = {
      id: cmtId,
      sourceCommentId: sourceCommentIdRes.value,
      postId: postIdRes.value as string,
      commenterProfileId: profIdRes.value as string,
      commenterSourceId: commenterSourceIdRes.value,
      publishedAt: dateRes.iso,
      content: contentRes.value as string,
      parentCommentId: parentIdRes.value,
      provenance: cmtProvenance,
    };

    commentMap.set(cmtId, record);
    commentsList.push(record);
  }

  // 6. Validate parentCommentId references after all comments are indexed
  for (const cmt of commentsList) {
    if (cmt.parentCommentId) {
      const parent = commentMap.get(cmt.parentCommentId);
      if (!parent) {
        referentialIntegrityErrors += 1;
        invalidRecords += 1;
        pushDiag({
          location: `comment:${cmt.id}`,
          field: 'parentCommentId',
          code: 'REFERENTIAL_INTEGRITY',
          message: `Comment "${cmt.id}" references missing parentCommentId "${cmt.parentCommentId}".`,
          severity: 'error',
          suggestion: 'Ensure the parent comment is included or clear parentCommentId.',
        });
      } else if (parent.postId !== cmt.postId) {
        referentialIntegrityErrors += 1;
        invalidRecords += 1;
        pushDiag({
          location: `comment:${cmt.id}`,
          field: 'parentCommentId',
          code: 'REFERENTIAL_INTEGRITY',
          message: `Comment "${cmt.id}" references parentCommentId "${cmt.parentCommentId}" belonging to a different post.`,
          severity: 'error',
          suggestion: 'Parent comment must belong to the same postId.',
        });
      }
    }
  }

  // 7. Reconcile retrieved comment counts, completeness contradictions, and relationships
  const commentsByPost = new Map<string, number>();
  const relationMap = new Map<string, CanonicalPostCommenterRelation>();

  for (const cmt of commentsList) {
    commentsByPost.set(cmt.postId, (commentsByPost.get(cmt.postId) ?? 0) + 1);
    const relKey = `${cmt.postId}::${cmt.commenterProfileId}`;
    const existing = relationMap.get(relKey);
    if (existing) {
      existing.commentIds.push(cmt.id);
      existing.commentCount += 1;
    } else {
      relationMap.set(relKey, {
        postId: cmt.postId,
        profileId: cmt.commenterProfileId,
        commentIds: [cmt.id],
        commentCount: 1,
      });
    }
  }

  const completenessBreakdown: CompletenessBreakdown = {
    complete: 0,
    partial: 0,
    unknown: 0,
    unavailable: 0,
  };

  const postsList: CanonicalPostRecord[] = [];
  for (const postId of postOrder) {
    const post = postMap.get(postId)!;
    const retrievedCount = commentsByPost.get(postId) ?? 0;
    post.retrievedCommentCount = retrievedCount;
    completenessBreakdown[post.commentCompleteness] += 1;

    // Validate impossible/contradictory completeness declarations
    if (post.knownCommentTotal !== null && retrievedCount > post.knownCommentTotal) {
      pushDiag({
        location: `post:${post.id}`,
        field: 'knownCommentTotal',
        code: 'COMPLETENESS_CONTRADICTION',
        message: `Post "${post.id}" has ${retrievedCount} retrieved comments but declares knownCommentTotal=${post.knownCommentTotal}.`,
        severity: 'error',
        suggestion: 'Ensure knownCommentTotal is greater than or equal to the number of supplied comment records.',
      });
    }

    if (
      post.commentCompleteness === 'complete' &&
      post.knownCommentTotal !== null &&
      retrievedCount < post.knownCommentTotal
    ) {
      pushDiag({
        location: `post:${post.id}`,
        field: 'commentCompleteness',
        code: 'COMPLETENESS_CONTRADICTION',
        message: `Post "${post.id}" is marked "complete" but only ${retrievedCount} of ${post.knownCommentTotal} known comments are present.`,
        severity: 'error',
        suggestion: 'Change commentCompleteness to "partial" or include all remaining comment records.',
      });
    }

    if (post.commentCompleteness === 'unavailable' && retrievedCount > 0) {
      pushDiag({
        location: `post:${post.id}`,
        field: 'commentCompleteness',
        code: 'COMPLETENESS_CONTRADICTION',
        message: `Post "${post.id}" is marked "unavailable" but contains ${retrievedCount} comment record(s).`,
        severity: 'error',
        suggestion: 'Use "partial", "unknown", or "complete" when comment records are present.',
      });
    }

    if (
      post.commentCompleteness === 'partial' &&
      post.knownCommentTotal !== null &&
      retrievedCount === post.knownCommentTotal
    ) {
      completenessWarnings += 1;
      pushDiag({
        location: `post:${post.id}`,
        field: 'commentCompleteness',
        code: 'COMPLETENESS_WARNING',
        message: `Post "${post.id}" is marked "partial" even though retrieved count (${retrievedCount}) equals knownCommentTotal (${post.knownCommentTotal}).`,
        severity: 'warning',
        suggestion: 'Verify whether additional unretrieved comments exist or update completeness status.',
      });
    }

    if (
      post.commentCompleteness === 'complete' &&
      post.knownCommentTotal === null &&
      !input.isSynthetic
    ) {
      completenessWarnings += 1;
      pushDiag({
        location: `post:${post.id}`,
        field: 'knownCommentTotal',
        code: 'COMPLETENESS_UNVERIFIED_TOTAL',
        message: `Post "${post.id}" is marked "complete" without a knownCommentTotal; treated as user-asserted rather than verified.`,
        severity: 'warning',
        suggestion: 'Include knownCommentTotal when available from the authorised source.',
      });
    }

    postsList.push(post);
  }

  const profilesList = profileOrder.map((id) => profileMap.get(id)!);
  const relationships = Array.from(relationMap.values());

  const valid = errorCount === 0;
  const truncated = allDiagnostics.length > STORAGE_LIMITS.maxDiagnosticsReturned;
  const returnedDiagnostics = truncated
    ? allDiagnostics.slice(0, STORAGE_LIMITS.maxDiagnosticsReturned)
    : allDiagnostics;

  const validRecords = Math.max(0, input.totalInputRecords - invalidRecords);

  const report: ImportValidationReport = {
    valid,
    format: input.format,
    datasetName: input.datasetName,
    schemaVersion: input.schemaVersion,
    fileSizeBytes: input.fileSizeBytes,
    totalInputRecords: input.totalInputRecords,
    validRecords,
    invalidRecords,
    errorCount,
    warningCount,
    duplicateSourceRecordCount,
    acceptedPostCount: valid ? postsList.length : 0,
    acceptedCommentCount: valid ? commentsList.length : 0,
    acceptedProfileCount: valid ? profilesList.length : 0,
    missingFieldStats,
    completenessBreakdown,
    referentialIntegrityErrors,
    metadataConflicts,
    completenessWarnings,
    diagnostics: returnedDiagnostics,
    diagnosticsTruncated: truncated,
    policy: 'atomic_strict',
  };

  if (!valid) {
    return { report, dataset: null };
  }

  const warningSummaries = allDiagnostics
    .filter((d) => d.severity === 'warning')
    .slice(0, 20)
    .map((d) => `${d.location}: ${d.message}`);

  const serializedEstimate = Buffer.byteLength(
    JSON.stringify({
      posts: postsList,
      comments: commentsList,
      profiles: profilesList,
      relationships,
    }),
    'utf8'
  );
  // Account for V8 parsed object overhead (~1.6x raw JSON)
  const estimatedMemoryBytes = Math.ceil(serializedEstimate * 1.6);

  const metadata: CanonicalDatasetMetadata = {
    schemaVersion: input.schemaVersion ?? DATASET_SCHEMA_VERSION,
    datasetId: input.datasetId,
    datasetName: input.datasetName,
    sourceType: input.baseProvenance.sourceType,
    providerId: input.baseProvenance.providerId,
    providerLabel: input.baseProvenance.providerLabel,
    isSynthetic: input.isSynthetic,
    authorisationStatus: input.baseProvenance.authorisationStatus,
    authorisationDeclaration: input.authorisationDeclaration,
    completenessBasis: input.baseProvenance.completenessBasis,
    importedAt: input.nowIso,
    sourceRetrievedAt: input.sourceRetrievedAt,
    sourceDescription: input.sourceDescription,
    referenceTimestamp: input.referenceTimestamp,
    dateStrategyNote: input.dateStrategyNote,
    postCount: postsList.length,
    commentCount: commentsList.length,
    profileCount: profilesList.length,
    relationshipCount: relationships.length,
    supportedTopics: input.supportedTopics,
    completenessBreakdown,
    validationStatus: warningCount > 0 ? 'valid_with_warnings' : 'valid',
    warningCount,
    warnings: warningSummaries,
    estimatedMemoryBytes,
    retentionNote: DEFAULT_RETENTION_NOTE,
  };

  return {
    report,
    dataset: {
      metadata,
      posts: postsList,
      comments: commentsList,
      profiles: profilesList,
      relationships,
      validationReport: report,
    },
  };
}
