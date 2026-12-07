import crypto from 'node:crypto';
import { parse as parseCsvSync } from 'csv-parse/sync';
import {
  DATASET_SCHEMA_VERSION,
  STORAGE_LIMITS,
  type ImportDiagnostic,
  type ImportValidateRequest,
} from '../../shared/providerSchemas.ts';
import {
  normalizeTextField,
  safeParseJsonText,
  stripUtf8Bom,
} from './normalisation.ts';
import { buildUserImportProvenance } from './provenance.ts';
import {
  validateAndNormalizeDataset,
  type NormalizedDatasetResult,
  type RawCommentInput,
  type RawPostInput,
  type RawProfileInput,
} from './validation.ts';

const REQUIRED_CSV_COLUMNS = [
  'post_id',
  'post_url',
  'post_author',
  'post_published_at',
  'post_snippet',
] as const;

const CSV_HEADER_ALIASES: Record<string, string> = {
  post_id: 'post_id',
  post_url: 'post_url',
  post_author: 'post_author',
  author: 'post_author',
  post_author_url: 'post_author_url',
  post_published_at: 'post_published_at',
  published_at: 'post_published_at',
  post_snippet: 'post_snippet',
  snippet: 'post_snippet',
  comment_id: 'comment_id',
  comment_text: 'comment_text',
  comment_published_at: 'comment_published_at',
  parent_comment_id: 'parent_comment_id',
  profile_id: 'profile_id',
  commenter_id: 'profile_id',
  profile_url: 'profile_url',
  commenter_url: 'profile_url',
  profile_name: 'profile_name',
  commenter_name: 'profile_name',
  role: 'role',
  current_role: 'role',
  organisation: 'organisation',
  organization: 'organisation',
  location: 'location',
  professional_summary: 'professional_summary',
  headline: 'professional_summary',
  summary: 'professional_summary',
  professional_evidence: 'professional_evidence',
  source_name: 'source_name',
  comment_completeness: 'comment_completeness',
  known_comment_total: 'known_comment_total',
};

function makeFatalReport(params: {
  format: 'json' | 'csv';
  datasetName: string;
  fileSizeBytes: number;
  diagnostics: ImportDiagnostic[];
}): NormalizedDatasetResult {
  const errorCount = params.diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = params.diagnostics.filter((d) => d.severity === 'warning').length;
  return {
    dataset: null,
    report: {
      valid: false,
      format: params.format,
      datasetName: params.datasetName,
      schemaVersion: null,
      fileSizeBytes: params.fileSizeBytes,
      totalInputRecords: 0,
      validRecords: 0,
      invalidRecords: 0,
      errorCount,
      warningCount,
      duplicateSourceRecordCount: 0,
      acceptedPostCount: 0,
      acceptedCommentCount: 0,
      acceptedProfileCount: 0,
      missingFieldStats: {
        missingRole: 0,
        missingOrganisation: 0,
        missingLocation: 0,
        missingSummary: 0,
        missingCommentTimestamp: 0,
        missingKnownCommentTotal: 0,
      },
      completenessBreakdown: { complete: 0, partial: 0, unknown: 0, unavailable: 0 },
      referentialIntegrityErrors: 0,
      metadataConflicts: 0,
      completenessWarnings: 0,
      diagnostics: params.diagnostics,
      diagnosticsTruncated: false,
      policy: 'atomic_strict',
    },
  };
}

export function validateJsonImport(
  req: ImportValidateRequest,
  nowIso: string = new Date().toISOString()
): NormalizedDatasetResult {
  const fileSizeBytes = Buffer.byteLength(req.content, 'utf8');
  const fallbackName = req.datasetName?.trim() || req.fileName.trim() || 'Uploaded JSON Dataset';

  if (fileSizeBytes > STORAGE_LIMITS.maxUploadBytes) {
    return makeFatalReport({
      format: 'json',
      datasetName: fallbackName,
      fileSizeBytes,
      diagnostics: [
        {
          location: 'file',
          field: null,
          code: 'PAYLOAD_TOO_LARGE',
          message: `Uploaded file is ${(fileSizeBytes / (1024 * 1024)).toFixed(2)} MiB, exceeding the 5.00 MiB maximum limit.`,
          severity: 'error',
          suggestion: 'Reduce the file size to 5 MiB or less before uploading.',
        },
      ],
    });
  }

  if (!req.authorisationConfirmed) {
    return makeFatalReport({
      format: 'json',
      datasetName: fallbackName,
      fileSizeBytes,
      diagnostics: [
        {
          location: 'import',
          field: 'authorisationConfirmed',
          code: 'AUTHORISATION_NOT_CONFIRMED',
          message: 'You must confirm authorised possession and permitted use before validating an imported dataset.',
          severity: 'error',
          suggestion: 'Check the user-asserted authorisation acknowledgement box.',
        },
      ],
    });
  }

  const parsed = safeParseJsonText(req.content);
  if (!parsed.ok) {
    return makeFatalReport({
      format: 'json',
      datasetName: fallbackName,
      fileSizeBytes,
      diagnostics: [
        {
          location: 'root',
          field: null,
          code: parsed.code,
          message: parsed.error,
          severity: 'error',
          suggestion: 'Verify the file is valid UTF-8 JSON matching the EDXSO JSON import template.',
        },
      ],
    });
  }

  if (
    parsed.value === null ||
    typeof parsed.value !== 'object' ||
    Array.isArray(parsed.value)
  ) {
    return makeFatalReport({
      format: 'json',
      datasetName: fallbackName,
      fileSizeBytes,
      diagnostics: [
        {
          location: 'root',
          field: null,
          code: 'INVALID_ROOT_STRUCTURE',
          message: 'JSON root document must be an object containing schemaVersion, posts, profiles, and comments.',
          severity: 'error',
          suggestion: 'Download the EDXSO JSON import template for the required structure.',
        },
      ],
    });
  }

  const root = parsed.value as Record<string, unknown>;
  const preDiagnostics: ImportDiagnostic[] = [];

  const schemaVersionRes = normalizeTextField(root.schemaVersion, 40);
  if (!schemaVersionRes.value) {
    preDiagnostics.push({
      location: 'root',
      field: 'schemaVersion',
      code: 'MISSING_REQUIRED_FIELD',
      message: 'Root JSON document is missing required "schemaVersion".',
      severity: 'error',
      suggestion: `Add "schemaVersion": "${DATASET_SCHEMA_VERSION}".`,
    });
  }

  if (!Array.isArray(root.posts)) {
    preDiagnostics.push({
      location: 'root',
      field: 'posts',
      code: 'INVALID_COLLECTION',
      message: 'Root JSON document must include a "posts" array.',
      severity: 'error',
      suggestion: 'Provide "posts": [ ... ].',
    });
  }
  if (!Array.isArray(root.profiles)) {
    preDiagnostics.push({
      location: 'root',
      field: 'profiles',
      code: 'INVALID_COLLECTION',
      message: 'Root JSON document must include a "profiles" array (may be empty if posts have no comments).',
      severity: 'error',
      suggestion: 'Provide "profiles": [ ... ].',
    });
  }
  if (!Array.isArray(root.comments)) {
    preDiagnostics.push({
      location: 'root',
      field: 'comments',
      code: 'INVALID_COLLECTION',
      message: 'Root JSON document must include a "comments" array (may be empty for post-only imports).',
      severity: 'error',
      suggestion: 'Provide "comments": [ ... ].',
    });
  }

  if (preDiagnostics.length > 0) {
    return makeFatalReport({
      format: 'json',
      datasetName: fallbackName,
      fileSizeBytes,
      diagnostics: preDiagnostics,
    });
  }

  const rawPostsArr = root.posts as unknown[];
  const rawProfilesArr = root.profiles as unknown[];
  const rawCommentsArr = root.comments as unknown[];

  const posts: RawPostInput[] = [];
  rawPostsArr.forEach((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      preDiagnostics.push({
        location: `posts[${idx}]`,
        field: null,
        code: 'INVALID_RECORD_TYPE',
        message: `posts[${idx}] must be a JSON object.`,
        severity: 'error',
        suggestion: 'Provide a structured post object.',
      });
      return;
    }
    const obj = item as Record<string, unknown>;
    posts.push({
      location: `posts[${idx}]`,
      id: obj.id,
      sourcePostId: obj.sourcePostId,
      postUrl: obj.postUrl ?? obj.url,
      authorName: obj.authorName ?? obj.author,
      authorProfileUrl: obj.authorProfileUrl,
      publishedAt: obj.publishedAt,
      contentSnippet: obj.contentSnippet ?? obj.snippet,
      topicTags: obj.topicTags,
      knownCommentTotal: obj.knownCommentTotal,
      commentCompleteness: obj.commentCompleteness,
      completenessNote: obj.completenessNote,
      sourceName: obj.sourceName,
    });
  });

  const profiles: RawProfileInput[] = [];
  rawProfilesArr.forEach((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      preDiagnostics.push({
        location: `profiles[${idx}]`,
        field: null,
        code: 'INVALID_RECORD_TYPE',
        message: `profiles[${idx}] must be a JSON object.`,
        severity: 'error',
        suggestion: 'Provide a structured profile object.',
      });
      return;
    }
    const obj = item as Record<string, unknown>;
    profiles.push({
      location: `profiles[${idx}]`,
      id: obj.id,
      sourceProfileId: obj.sourceProfileId,
      profileUrl: obj.profileUrl ?? obj.url,
      name: obj.name,
      currentRole: obj.currentRole ?? obj.role,
      organisation: obj.organisation ?? obj.organization,
      locationText: obj.location,
      headlineOrSummary: obj.headlineOrSummary ?? obj.professionalSummary ?? obj.summary,
      professionalEvidence: obj.professionalEvidence,
      sourceName: obj.sourceName,
    });
  });

  const comments: RawCommentInput[] = [];
  rawCommentsArr.forEach((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      preDiagnostics.push({
        location: `comments[${idx}]`,
        field: null,
        code: 'INVALID_RECORD_TYPE',
        message: `comments[${idx}] must be a JSON object.`,
        severity: 'error',
        suggestion: 'Provide a structured comment object.',
      });
      return;
    }
    const obj = item as Record<string, unknown>;
    comments.push({
      location: `comments[${idx}]`,
      id: obj.id,
      sourceCommentId: obj.sourceCommentId,
      postId: obj.postId,
      commenterProfileId: obj.commenterProfileId ?? obj.profileId,
      commenterSourceId: obj.commenterSourceId,
      publishedAt: obj.publishedAt,
      content: obj.content ?? obj.commentText,
      parentCommentId: obj.parentCommentId,
      sourceName: obj.sourceName,
    });
  });

  const datasetName =
    normalizeTextField(req.datasetName, 160).value ??
    normalizeTextField(root.datasetName, 160).value ??
    fallbackName;
  const sourceName =
    normalizeTextField(root.sourceName, 160).value ?? `User JSON Import (${req.fileName})`;
  const sourceDescription =
    normalizeTextField(root.sourceDescription, 500).value ??
    `User-supplied JSON dataset imported from ${req.fileName}.`;
  const sourceRetrievedAt = normalizeTextField(root.sourceRetrievedAt, 64).value;

  const authNote =
    req.authorisationNote?.trim() ||
    'User asserted authorised possession and permitted evaluation use on upload (not independently verified by EDXSO).';

  const baseProvenance = buildUserImportProvenance({
    sourceName,
    authorisationNote: authNote,
    ingestedAt: nowIso,
    sourceRetrievedAt,
  });

  const supportedTopics: string[] = [];
  if (Array.isArray(root.supportedTopics)) {
    for (const t of root.supportedTopics.slice(0, 12)) {
      const nt = normalizeTextField(t, 80).value;
      if (nt) supportedTopics.push(nt);
    }
  }

  return validateAndNormalizeDataset({
    format: 'json',
    datasetId: `imp-json-${crypto.randomBytes(6).toString('hex')}`,
    datasetName,
    schemaVersion: schemaVersionRes.value,
    fileSizeBytes,
    totalInputRecords: rawPostsArr.length + rawProfilesArr.length + rawCommentsArr.length,
    isSynthetic: false,
    sourceDescription,
    authorisationDeclaration: authNote,
    referenceTimestamp: null,
    dateStrategyNote: null,
    sourceRetrievedAt,
    supportedTopics,
    baseProvenance,
    posts,
    profiles,
    comments,
    preDiagnostics,
    nowIso,
  });
}

function sameOptionalValue(a: string | null, b: string | null): boolean {
  return (a ?? '') === (b ?? '');
}

export function validateCsvImport(
  req: ImportValidateRequest,
  nowIso: string = new Date().toISOString()
): NormalizedDatasetResult {
  const fileSizeBytes = Buffer.byteLength(req.content, 'utf8');
  const datasetName =
    req.datasetName?.trim() || req.fileName.trim() || 'Uploaded CSV Dataset';

  if (fileSizeBytes > STORAGE_LIMITS.maxUploadBytes) {
    return makeFatalReport({
      format: 'csv',
      datasetName,
      fileSizeBytes,
      diagnostics: [
        {
          location: 'file',
          field: null,
          code: 'PAYLOAD_TOO_LARGE',
          message: `Uploaded CSV is ${(fileSizeBytes / (1024 * 1024)).toFixed(2)} MiB, exceeding the 5.00 MiB limit.`,
          severity: 'error',
          suggestion: 'Reduce the CSV file to 5 MiB or less.',
        },
      ],
    });
  }

  if (!req.authorisationConfirmed) {
    return makeFatalReport({
      format: 'csv',
      datasetName,
      fileSizeBytes,
      diagnostics: [
        {
          location: 'import',
          field: 'authorisationConfirmed',
          code: 'AUTHORISATION_NOT_CONFIRMED',
          message: 'You must confirm authorised possession and permitted use before validating a CSV dataset.',
          severity: 'error',
          suggestion: 'Check the user-asserted authorisation acknowledgement box.',
        },
      ],
    });
  }

  const cleaned = stripUtf8Bom(req.content);
  if (cleaned.trim().length === 0) {
    return makeFatalReport({
      format: 'csv',
      datasetName,
      fileSizeBytes,
      diagnostics: [
        {
          location: 'file',
          field: null,
          code: 'EMPTY_FILE',
          message: 'The uploaded CSV file is empty.',
          severity: 'error',
          suggestion: 'Upload a UTF-8 CSV file with a header row and at least one data row.',
        },
      ],
    });
  }

  let rawRows: string[][];
  try {
    rawRows = parseCsvSync(cleaned, {
      columns: false,
      bom: true,
      skip_empty_lines: true,
      relax_column_count: false,
      relax_quotes: false,
    }) as string[][];
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Malformed CSV syntax.';
    return makeFatalReport({
      format: 'csv',
      datasetName,
      fileSizeBytes,
      diagnostics: [
        {
          location: 'csv',
          field: null,
          code: 'CSV_PARSE_ERROR',
          message: `Malformed CSV structure: ${msg}`,
          severity: 'error',
          suggestion:
            'Verify RFC-4180 quoting (double quotes inside quoted fields must be escaped as "") and consistent column counts.',
        },
      ],
    });
  }

  if (rawRows.length === 0) {
    return makeFatalReport({
      format: 'csv',
      datasetName,
      fileSizeBytes,
      diagnostics: [
        {
          location: 'row 1',
          field: null,
          code: 'EMPTY_FILE',
          message: 'CSV contains no header or data rows.',
          severity: 'error',
          suggestion: 'Download the EDXSO CSV template and add at least one post row.',
        },
      ],
    });
  }

  // Parse and map header aliases cleanly
  const rawHeaders = rawRows[0].map((h) => h.trim().toLowerCase());
  const columnIndex = new Map<string, number>();
  const preDiagnostics: ImportDiagnostic[] = [];

  rawHeaders.forEach((rawHeader, idx) => {
    const canonical = CSV_HEADER_ALIASES[rawHeader];
    if (!canonical) {
      if (rawHeader.length > 0) {
        preDiagnostics.push({
          location: 'row 1',
          field: rawHeader,
          code: 'UNKNOWN_HEADER_IGNORED',
          message: `Unrecognised CSV header "${rawHeader}" was ignored.`,
          severity: 'warning',
          suggestion: 'Check docs/DATA_IMPORT_FORMAT.md for supported column names.',
        });
      }
      return;
    }
    if (columnIndex.has(canonical)) {
      preDiagnostics.push({
        location: 'row 1',
        field: rawHeader,
        code: 'DUPLICATE_HEADER_ALIAS',
        message: `Header "${rawHeader}" duplicates canonical column "${canonical}".`,
        severity: 'error',
        suggestion: `Keep only one column mapping to "${canonical}".`,
      });
      return;
    }
    columnIndex.set(canonical, idx);
  });

  const missingHeaders = REQUIRED_CSV_COLUMNS.filter((col) => !columnIndex.has(col));
  if (missingHeaders.length > 0) {
    for (const missing of missingHeaders) {
      preDiagnostics.push({
        location: 'row 1',
        field: missing,
        code: 'MISSING_REQUIRED_HEADER',
        message: `Missing required CSV header "${missing}".`,
        severity: 'error',
        suggestion: `Add column "${missing}" to the CSV header row (or download the EDXSO CSV template).`,
      });
    }
    return makeFatalReport({
      format: 'csv',
      datasetName,
      fileSizeBytes,
      diagnostics: preDiagnostics,
    });
  }

  const dataRows = rawRows.slice(1);
  if (dataRows.length === 0) {
    return makeFatalReport({
      format: 'csv',
      datasetName,
      fileSizeBytes,
      diagnostics: [
        ...preDiagnostics,
        {
          location: 'row 2',
          field: null,
          code: 'NO_DATA_ROWS',
          message: 'CSV contains a header row but zero data rows.',
          severity: 'error',
          suggestion: 'Add at least one post or comment row beneath the header.',
        },
      ],
    });
  }

  const getCell = (row: string[], canonicalCol: string): string => {
    const idx = columnIndex.get(canonicalCol);
    if (idx === undefined) return '';
    return row[idx] ?? '';
  };

  // Reconcile repeated posts & profiles across denormalised CSV rows while catching metadata conflicts!
  const seenPosts = new Map<
    string,
    {
      postUrl: string;
      authorName: string;
      publishedAt: string;
      contentSnippet: string;
      commentCompleteness: string;
      knownCommentTotal: string;
      firstRow: number;
    }
  >();
  const seenProfiles = new Map<
    string,
    {
      profileUrl: string;
      name: string;
      role: string;
      organisation: string;
      location: string;
      summary: string;
      firstRow: number;
    }
  >();

  const rawPosts: RawPostInput[] = [];
  const rawProfiles: RawProfileInput[] = [];
  const rawComments: RawCommentInput[] = [];
  let duplicateSourceRecordCount = 0;
  let metadataConflicts = 0;
  let detectedSourceName: string | null = null;

  dataRows.forEach((row, index) => {
    const rowNum = index + 2; // 1-indexed including header
    const loc = `row ${rowNum}`;

    const postId = getCell(row, 'post_id').trim();
    const postUrl = getCell(row, 'post_url').trim();
    const postAuthor = getCell(row, 'post_author').trim();
    const postAuthorUrl = getCell(row, 'post_author_url').trim();
    const postPublishedAt = getCell(row, 'post_published_at').trim();
    const postSnippet = getCell(row, 'post_snippet').trim();
    const completeness = getCell(row, 'comment_completeness').trim();
    const knownTotal = getCell(row, 'known_comment_total').trim();
    const sourceName = getCell(row, 'source_name').trim();
    if (sourceName && !detectedSourceName) detectedSourceName = sourceName;

    // Reconcile post entity
    if (!postId) {
      rawPosts.push({
        location: loc,
        id: '',
        postUrl,
        authorName: postAuthor,
        authorProfileUrl: postAuthorUrl || null,
        publishedAt: postPublishedAt,
        contentSnippet: postSnippet,
        commentCompleteness: completeness || null,
        knownCommentTotal: knownTotal || null,
        sourceName: sourceName || null,
      });
    } else if (!seenPosts.has(postId)) {
      seenPosts.set(postId, {
        postUrl,
        authorName: postAuthor,
        publishedAt: postPublishedAt,
        contentSnippet: postSnippet,
        commentCompleteness: completeness,
        knownCommentTotal: knownTotal,
        firstRow: rowNum,
      });
      rawPosts.push({
        location: loc,
        id: postId,
        sourcePostId: postId,
        postUrl,
        authorName: postAuthor,
        authorProfileUrl: postAuthorUrl || null,
        publishedAt: postPublishedAt,
        contentSnippet: postSnippet,
        commentCompleteness: completeness || null,
        knownCommentTotal: knownTotal || null,
        sourceName: sourceName || null,
      });
    } else {
      duplicateSourceRecordCount += 1;
      const prev = seenPosts.get(postId)!;
      const conflicts: string[] = [];
      if (postUrl && prev.postUrl !== postUrl) conflicts.push('post_url');
      if (postAuthor && prev.authorName !== postAuthor) conflicts.push('post_author');
      if (postPublishedAt && prev.publishedAt !== postPublishedAt)
        conflicts.push('post_published_at');
      if (postSnippet && prev.contentSnippet !== postSnippet)
        conflicts.push('post_snippet');
      if (
        completeness &&
        prev.commentCompleteness &&
        prev.commentCompleteness.toLowerCase() !== completeness.toLowerCase()
      ) {
        conflicts.push('comment_completeness');
      }
      if (knownTotal && prev.knownCommentTotal && prev.knownCommentTotal !== knownTotal) {
        conflicts.push('known_comment_total');
      }

      if (conflicts.length > 0) {
        metadataConflicts += 1;
        preDiagnostics.push({
          location: loc,
          field: conflicts[0],
          code: 'METADATA_CONFLICT',
          message: `Post "${postId}" has conflicting ${conflicts.join(', ')} compared to row ${prev.firstRow}.`,
          severity: 'error',
          suggestion: `Ensure repeated CSV rows for post "${postId}" report consistent post metadata.`,
        });
      }
    }

    // Comment & profile columns — optional for post-only rows (e.g., 0-comment or unavailable-comment posts)
    const commentId = getCell(row, 'comment_id').trim();
    const commentText = getCell(row, 'comment_text').trim();
    const commentPublishedAt = getCell(row, 'comment_published_at').trim();
    const parentCommentId = getCell(row, 'parent_comment_id').trim();
    const profileId = getCell(row, 'profile_id').trim();
    const profileUrl = getCell(row, 'profile_url').trim();
    const profileName = getCell(row, 'profile_name').trim();
    const role = getCell(row, 'role').trim();
    const organisation = getCell(row, 'organisation').trim();
    const location = getCell(row, 'location').trim();
    const summary = getCell(row, 'professional_summary').trim();
    const evidence = getCell(row, 'professional_evidence').trim();

    const hasAnyCommentOrProfileData = Boolean(
      commentId || commentText || profileId || profileUrl || profileName
    );

    if (!hasAnyCommentOrProfileData) {
      // Valid post-only row (e.g., post with 0 available comments)
      return;
    }

    // Reconcile profile entity
    if (!profileId) {
      rawProfiles.push({
        location: loc,
        id: '',
        profileUrl,
        name: profileName,
        currentRole: role || null,
        organisation: organisation || null,
        locationText: location || null,
        headlineOrSummary: summary || null,
        professionalEvidence: evidence || null,
        sourceName: sourceName || null,
      });
    } else if (!seenProfiles.has(profileId)) {
      seenProfiles.set(profileId, {
        profileUrl,
        name: profileName,
        role,
        organisation,
        location,
        summary,
        firstRow: rowNum,
      });
      rawProfiles.push({
        location: loc,
        id: profileId,
        sourceProfileId: profileId,
        profileUrl,
        name: profileName,
        currentRole: role || null,
        organisation: organisation || null,
        locationText: location || null,
        headlineOrSummary: summary || null,
        professionalEvidence: evidence || null,
        sourceName: sourceName || null,
      });
    } else {
      duplicateSourceRecordCount += 1;
      const prev = seenProfiles.get(profileId)!;
      const conflicts: string[] = [];
      if (profileUrl && prev.profileUrl !== profileUrl) conflicts.push('profile_url');
      if (profileName && prev.name !== profileName) conflicts.push('profile_name');
      if (role && prev.role && !sameOptionalValue(prev.role, role)) conflicts.push('role');
      if (
        organisation &&
        prev.organisation &&
        !sameOptionalValue(prev.organisation, organisation)
      ) {
        conflicts.push('organisation');
      }
      if (conflicts.length > 0) {
        metadataConflicts += 1;
        preDiagnostics.push({
          location: loc,
          field: conflicts[0],
          code: 'METADATA_CONFLICT',
          message: `Profile "${profileId}" has conflicting ${conflicts.join(', ')} compared to row ${prev.firstRow}.`,
          severity: 'error',
          suggestion: `Ensure repeated CSV rows for profile "${profileId}" report consistent profile metadata.`,
        });
      }
    }

    rawComments.push({
      location: loc,
      id: commentId,
      sourceCommentId: commentId || null,
      postId,
      commenterProfileId: profileId,
      commenterSourceId: profileId || null,
      publishedAt: commentPublishedAt || null,
      content: commentText,
      parentCommentId: parentCommentId || null,
      sourceName: sourceName || null,
    });
  });

  const authNote =
    req.authorisationNote?.trim() ||
    'User asserted authorised possession and permitted evaluation use on CSV upload (not independently verified by EDXSO).';

  const baseProvenance = buildUserImportProvenance({
    sourceName: detectedSourceName || `User CSV Import (${req.fileName})`,
    authorisationNote: authNote,
    ingestedAt: nowIso,
    sourceRetrievedAt: null,
  });

  return validateAndNormalizeDataset({
    format: 'csv',
    datasetId: `imp-csv-${crypto.randomBytes(6).toString('hex')}`,
    datasetName,
    schemaVersion: DATASET_SCHEMA_VERSION,
    fileSizeBytes,
    totalInputRecords: dataRows.length,
    isSynthetic: false,
    sourceDescription: `User-supplied denormalised CSV dataset imported from ${req.fileName}.`,
    authorisationDeclaration: authNote,
    referenceTimestamp: null,
    dateStrategyNote: null,
    sourceRetrievedAt: null,
    supportedTopics: [],
    baseProvenance,
    posts: rawPosts,
    profiles: rawProfiles,
    comments: rawComments,
    preDiagnostics,
    duplicateSourceRecordCount,
    metadataConflicts,
    nowIso,
  });
}

export function getJsonImportTemplate(): string {
  const template = {
    schemaVersion: DATASET_SCHEMA_VERSION,
    datasetName: 'Example Authorised K-12 Import Dataset',
    sourceName: 'Authorised Export Example',
    sourceDescription:
      'Example JSON template showing posts, profiles, comments, and completeness declarations. Replace example .invalid URLs with your authorised source records.',
    sourceRetrievedAt: '2026-11-30T10:00:00Z',
    posts: [
      {
        id: 'example-post-01',
        sourcePostId: 'src-post-1001',
        postUrl: 'https://www.linkedin.invalid/feed/update/urn:li:activity:example-1001',
        authorName: 'Example Education Author',
        authorProfileUrl: 'https://www.linkedin.invalid/in/example-author',
        publishedAt: '2026-11-25T14:00:00Z',
        contentSnippet:
          'Example K12 B2B Sales discussion on multi-campus school procurement and onboarding.',
        knownCommentTotal: 2,
        commentCompleteness: 'complete',
        completenessNote: 'Source-reported complete comment list.',
      },
      {
        id: 'example-post-02',
        sourcePostId: 'src-post-1002',
        postUrl: 'https://www.linkedin.invalid/feed/update/urn:li:activity:example-1002',
        authorName: 'Example District Forum',
        authorProfileUrl: null,
        publishedAt: '2026-11-22T09:30:00Z',
        contentSnippet: 'Example post where comment retrieval is unavailable.',
        knownCommentTotal: 5,
        commentCompleteness: 'unavailable',
        completenessNote: 'Comments could not be accessed.',
      },
    ],
    profiles: [
      {
        id: 'example-profile-01',
        sourceProfileId: 'src-prof-2001',
        profileUrl: 'https://www.linkedin.invalid/in/example-school-consultant',
        name: 'Example School Consultant',
        currentRole: 'Independent School Advisor',
        organisation: 'Example School Advisory',
        location: 'Chicago, IL',
        headlineOrSummary:
          'Advising independent K-12 school leaders on curriculum adoption and procurement.',
        professionalEvidence: 'Works across 12 independent K-12 schools.',
      },
      {
        id: 'example-profile-02',
        sourceProfileId: 'src-prof-2002',
        profileUrl: 'https://www.linkedin.invalid/in/example-former-principal',
        name: 'Example Former Principal',
        currentRole: 'Former Secondary Principal',
        organisation: null,
        location: null,
        headlineOrSummary: 'Mentoring new school principals and board committees.',
        professionalEvidence: null,
      },
    ],
    comments: [
      {
        id: 'example-comment-01',
        sourceCommentId: 'src-cmt-3001',
        postId: 'example-post-01',
        commenterProfileId: 'example-profile-01',
        publishedAt: '2026-11-25T15:10:00Z',
        content:
          'Principals typically evaluate teacher onboarding effort before reviewing multi-year pricing.',
        parentCommentId: null,
      },
      {
        id: 'example-comment-02',
        sourceCommentId: 'src-cmt-3002',
        postId: 'example-post-01',
        commenterProfileId: 'example-profile-02',
        publishedAt: '2026-11-25T16:00:00Z',
        content:
          'Agreed — peer references from neighbouring heads of school matter most.',
        parentCommentId: 'example-comment-01',
      },
    ],
  };

  return JSON.stringify(template, null, 2) + '\n';
}

export function getCsvImportTemplate(): string {
  const rows = [
    [
      'post_id',
      'post_url',
      'post_author',
      'post_published_at',
      'post_snippet',
      'comment_id',
      'comment_text',
      'comment_published_at',
      'profile_id',
      'profile_url',
      'profile_name',
      'role',
      'organisation',
      'location',
      'professional_summary',
      'source_name',
      'comment_completeness',
      'known_comment_total',
    ],
    [
      'csv-post-01',
      'https://www.linkedin.invalid/feed/update/urn:li:activity:csv-1001',
      'Example Education Author',
      '2026-11-25T14:00:00Z',
      'Discussion on K12 B2B Sales, multi-campus governance, and school onboarding.',
      'csv-cmt-01',
      '"Principals review classroom fit, teacher workload, and renewal evidence first."',
      '2026-11-25T15:10:00Z',
      'csv-prof-01',
      'https://www.linkedin.invalid/in/example-school-advisor',
      'Example School Advisor',
      'Independent School Consultant',
      'Example School Advisory',
      'Chicago, IL',
      'Advising 10 independent K-12 schools on academic strategy and procurement.',
      'Authorised CSV Export Example',
      'complete',
      '2',
    ],
    [
      'csv-post-01',
      'https://www.linkedin.invalid/feed/update/urn:li:activity:csv-1001',
      'Example Education Author',
      '2026-11-25T14:00:00Z',
      'Discussion on K12 B2B Sales, multi-campus governance, and school onboarding.',
      'csv-cmt-02',
      '"Agreed — ""peer references"" from neighbouring school directors carry major weight."',
      '2026-11-25T16:05:00Z',
      'csv-prof-02',
      'https://www.linkedin.invalid/in/example-former-headteacher',
      'Example Former Principal',
      'Former K-12 Principal',
      '',
      '',
      'Mentoring school leaders on external partnership evaluations.',
      'Authorised CSV Export Example',
      'complete',
      '2',
    ],
    [
      'csv-post-02',
      'https://www.linkedin.invalid/feed/update/urn:li:activity:csv-1002',
      'Example District Forum',
      '2026-11-20T09:00:00Z',
      'Post-only row example representing a post with unavailable comments.',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      'Authorised CSV Export Example',
      'unavailable',
      '4',
    ],
  ];

  // Properly CSV-escape cells not already explicitly quoted in rows above
  return (
    rows
      .map((cols) =>
        cols
          .map((cell) => {
            if (cell.startsWith('"') && cell.endsWith('"')) return cell;
            if (cell.includes(',') || cell.includes('"') || cell.includes('\n')) {
              return `"${cell.replace(/"/g, '""')}"`;
            }
            return cell;
          })
          .join(',')
      )
      .join('\n') + '\n'
  );
}
