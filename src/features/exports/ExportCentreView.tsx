import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileJson,
  FileSpreadsheet,
  Info,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import type {
  ExportFilters,
  ExportFormat,
  ExportPreviewResponse,
  ExportRecordType,
  ExportRequest,
  ExportScope,
} from '../../../shared/exportSchemas.ts';
import {
  downloadRunExportApi,
  formatBytesCompact,
  previewRunExportApi,
  type ExportDownloadMetadata,
} from '../intelligence/intelligenceApi.ts';
import type { PeopleExplorerFilters } from '../people/resultsTypes.ts';
import { useWorkspaceSession } from '../session/SessionContext.tsx';

function toExportFilters(filters: PeopleExplorerFilters): ExportFilters {
  const minScore =
    filters.minScore.trim() !== '' && Number.isFinite(Number(filters.minScore))
      ? Number(filters.minScore)
      : null;
  const maxScore =
    filters.maxScore.trim() !== '' && Number.isFinite(Number(filters.maxScore))
      ? Number(filters.maxScore)
      : null;
  const minConfidence =
    filters.minConfidence.trim() !== '' && Number.isFinite(Number(filters.minConfidence))
      ? Number(filters.minConfidence)
      : null;
  const maxConfidence =
    filters.maxConfidence.trim() !== '' && Number.isFinite(Number(filters.maxConfidence))
      ? Number(filters.maxConfidence)
      : null;

  return {
    q: filters.q.trim() || undefined,
    category: filters.category !== 'all' ? filters.category : undefined,
    includeSecondary: filters.includeSecondary,
    band: filters.band !== 'all' ? filters.band : undefined,
    minScore,
    maxScore,
    confidence: filters.confidence !== 'all' ? filters.confidence : undefined,
    minConfidence,
    maxConfidence,
    postId: filters.postId !== 'all' ? filters.postId : undefined,
    hasProfileUrl: filters.hasProfileUrl !== 'all' ? filters.hasProfileUrl : undefined,
    missingContext: filters.missingContext !== 'all' ? filters.missingContext : undefined,
    hasConflicts: filters.hasConflicts,
    shortlistedOnly: filters.shortlistedOnly,
    reviewStatus: filters.reviewStatus !== 'all' ? filters.reviewStatus : undefined,
    manualReviewOnly: filters.manualReviewOnly,
    insufficientOnly: filters.insufficientOnly,
    rankedState: filters.rankedState,
    sort: filters.sort,
  };
}

function hasActiveExplorerFilters(filters: PeopleExplorerFilters): boolean {
  return (
    filters.q.trim().length > 0 ||
    filters.category !== 'all' ||
    filters.band !== 'all' ||
    filters.minScore.trim().length > 0 ||
    filters.maxScore.trim().length > 0 ||
    filters.confidence !== 'all' ||
    filters.minConfidence.trim().length > 0 ||
    filters.maxConfidence.trim().length > 0 ||
    filters.postId !== 'all' ||
    filters.hasProfileUrl !== 'all' ||
    filters.missingContext !== 'all' ||
    filters.hasConflicts ||
    filters.shortlistedOnly ||
    filters.reviewStatus !== 'all' ||
    filters.manualReviewOnly ||
    filters.insufficientOnly ||
    filters.rankedState !== 'all'
  );
}

interface QuickExportPreset {
  id: string;
  title: string;
  subtitle: string;
  format: ExportFormat;
  scope: ExportScope;
  recordType: ExportRecordType;
  disabled?: boolean;
  disabledReason?: string;
}

export function ExportCentreView() {
  const { state, peopleFilters } = useWorkspaceSession();
  const activeRun = state.activeRun;
  const activeAnalysis =
    state.activeAnalysis && activeRun && state.activeAnalysis.runId === activeRun.runId
      ? state.activeAnalysis
      : null;

  const shortlistCount = state.shortlistedIds.length;
  const hasFilters = hasActiveExplorerFilters(peopleFilters);
  const serializedFilters = useMemo(() => toExportFilters(peopleFilters), [peopleFilters]);

  // Configurator state
  const [format, setFormat] = useState<ExportFormat>('csv');
  const [scope, setScope] = useState<ExportScope>('complete');
  const [recordType, setRecordType] = useState<ExportRecordType>('professionals');
  const [includeBom, setIncludeBom] = useState<boolean>(true);
  const [includeReviewNotes, setIncludeReviewNotes] = useState<boolean>(false);

  // Preview & download status
  const [preview, setPreview] = useState<ExportPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [lastDownload, setLastDownload] = useState<ExportDownloadMetadata | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const handleFormatChange = (nextFormat: ExportFormat) => {
    setFormat(nextFormat);
    if (nextFormat === 'json') {
      setRecordType('bundle');
    } else if (recordType === 'bundle') {
      setRecordType('professionals');
    }
  };

  const buildRequestPayload = useCallback(
    (overrides?: {
      format?: ExportFormat;
      scope?: ExportScope;
      recordType?: ExportRecordType;
    }): ExportRequest => {
      const targetFormat = overrides?.format ?? format;
      const targetScope = overrides?.scope ?? scope;
      const targetRecordType =
        overrides?.recordType ??
        (targetFormat === 'json'
          ? 'bundle'
          : recordType === 'bundle'
          ? 'professionals'
          : recordType);

      return {
        format: targetFormat,
        scope: targetScope,
        recordType: targetRecordType,
        includeBom: targetFormat === 'csv' ? includeBom : false,
        includeReviewNotes,
        expectedDatasetId: activeRun?.datasetId,
        expectedAnalysisRunId: activeAnalysis?.analysisRunId ?? undefined,
        filters: targetScope === 'filtered' ? serializedFilters : undefined,
      };
    },
    [
      format,
      scope,
      recordType,
      includeBom,
      includeReviewNotes,
      activeRun?.datasetId,
      activeAnalysis?.analysisRunId,
      serializedFilters,
    ]
  );

  // Live bounded export preview
  useEffect(() => {
    if (!activeRun) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);

    const payload = buildRequestPayload();
    void previewRunExportApi(activeRun.runId, payload)
      .then((res) => {
        if (!cancelled) {
          setPreview(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPreview(null);
          setPreviewError(
            err instanceof Error ? err.message : 'Unable to preview export configuration.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setPreviewLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeRun, buildRequestPayload, shortlistCount, state.updatedAt]);

  const executeDownload = async (
    presetId: string,
    overrides?: {
      format?: ExportFormat;
      scope?: ExportScope;
      recordType?: ExportRecordType;
    }
  ) => {
    if (!activeRun) return;
    setDownloadingId(presetId);
    setDownloadError(null);
    setLastDownload(null);
    try {
      const payload = buildRequestPayload(overrides);
      const meta = await downloadRunExportApi(activeRun.runId, payload);
      setLastDownload(meta);
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'Export download failed.'
      );
    } finally {
      setDownloadingId(null);
    }
  };

  if (!activeRun) return null;

  const quickPresets: QuickExportPreset[] = [
    {
      id: 'complete_csv',
      title: 'Complete Discovery CSV',
      subtitle: 'All resolved professionals with AI scores, 5 dimensions, confidence, and evidence links.',
      format: 'csv',
      scope: 'complete',
      recordType: 'professionals',
    },
    {
      id: 'complete_json',
      title: 'Complete Discovery JSON',
      subtitle: 'Versioned bundle (v1.0.0) with posts, comments, profiles, relationships, and AI analyses.',
      format: 'json',
      scope: 'complete',
      recordType: 'bundle',
    },
    {
      id: 'shortlist_csv',
      title: `Shortlist CSV (${shortlistCount})`,
      subtitle: 'Shortlisted professionals only with review status and source provenance.',
      format: 'csv',
      scope: 'shortlist',
      recordType: 'professionals',
      disabled: shortlistCount === 0,
      disabledReason: 'Shortlist at least one profile to enable shortlist CSV.',
    },
    {
      id: 'shortlist_json',
      title: `Shortlist JSON (${shortlistCount})`,
      subtitle: 'Referentially closed JSON bundle restricted to shortlisted profiles and their evidence.',
      format: 'json',
      scope: 'shortlist',
      recordType: 'bundle',
      disabled: shortlistCount === 0,
      disabledReason: 'Shortlist at least one profile to enable shortlist JSON.',
    },
    {
      id: 'posts_csv',
      title: 'Source Posts CSV',
      subtitle: 'Selected source posts with publication metadata, URLs, and comment completeness status.',
      format: 'csv',
      scope: 'complete',
      recordType: 'posts',
    },
    {
      id: 'comments_csv',
      title: 'Comment Events CSV',
      subtitle: 'Every extracted comment event linked by post_id, comment_id, and resolved_profile_id.',
      format: 'csv',
      scope: 'complete',
      recordType: 'comments',
    },
    {
      id: 'relationships_csv',
      title: 'Relationships CSV',
      subtitle: 'Post-to-professional bipartite edges with aggregated comment counts and source comment IDs.',
      format: 'csv',
      scope: 'complete',
      recordType: 'relationships',
    },
  ];

  if (hasFilters) {
    quickPresets.push(
      {
        id: 'filtered_csv',
        title: 'Filtered People CSV',
        subtitle: 'Matches your active People Explorer filter selection.',
        format: 'csv',
        scope: 'filtered',
        recordType: 'professionals',
      },
      {
        id: 'filtered_json',
        title: 'Filtered People JSON',
        subtitle: 'Referentially closed JSON bundle for your active People Explorer filter subset.',
        format: 'json',
        scope: 'filtered',
        recordType: 'bundle',
      }
    );
  }

  return (
    <div className="space-y-6">
      {/* Current Run Summary Strip */}
      <section
        aria-label="Export source run summary"
        className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs"
      >
        <div>
          <p className="text-[11px] text-[var(--edx-ink-muted)]">Search Phrase</p>
          <p className="font-semibold text-[var(--edx-ink)] truncate mt-0.5">
            {activeRun.searchPhrase}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-[var(--edx-ink-muted)]">Dataset Provenance</p>
          <p className="font-semibold text-[var(--edx-ink)] truncate mt-0.5">
            {activeRun.isSynthetic ? 'Synthetic fixture' : 'Authorised import'}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-[var(--edx-ink-muted)]">Selected Posts</p>
          <p className="font-data tabular-nums text-sm font-semibold text-[var(--edx-ink)] mt-0.5">
            {activeRun.selectedDiscoveredPosts}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-[var(--edx-ink-muted)]">Resolved Profiles</p>
          <p className="font-data tabular-nums text-sm font-semibold text-[var(--edx-ink)] mt-0.5">
            {activeRun.resolvedUniqueProfiles}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-[var(--edx-ink-muted)]">AI Ranking Status</p>
          <p className="font-data tabular-nums text-sm font-semibold text-[#0F766E] mt-0.5">
            {activeAnalysis ? `${activeAnalysis.rankedProfileCount} ranked` : 'Extraction only'}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-[var(--edx-ink-muted)]">Shortlisted</p>
          <p className="font-data tabular-nums text-sm font-semibold text-[#0F766E] mt-0.5">
            {shortlistCount}
          </p>
        </div>
      </section>

      {/* Download Feedback Banners */}
      {lastDownload && (
        <div
          role="status"
          className="px-4 py-3 rounded-[var(--edx-radius-md)] bg-[#E7F3F0] border border-[#0F766E]/35 text-xs text-[#0F766E] flex flex-wrap items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            Downloaded <strong className="font-data">{lastDownload.filename}</strong> (
            {formatBytesCompact(lastDownload.byteLength)}
            {lastDownload.rowCount !== null ? ` · ${lastDownload.rowCount} rows` : ''}
            {lastDownload.durationMs !== null ? ` · ${lastDownload.durationMs} ms` : ''})
          </span>
          {lastDownload.exportId && (
            <span className="font-data text-[11px]">Export ID: {lastDownload.exportId}</span>
          )}
        </div>
      )}

      {downloadError && (
        <div
          role="alert"
          className="px-4 py-3 rounded-[var(--edx-radius-md)] bg-[#FEF2F2] border border-[#FCA5A5] text-xs text-[#991B1B] flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{downloadError}</span>
        </div>
      )}

      {/* Quick Download Grid */}
      <section aria-labelledby="quick-exports-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2
              id="quick-exports-heading"
              className="font-display text-sm font-bold text-[var(--edx-ink)]"
            >
              Quick Traceable Downloads
            </h2>
            <p className="text-xs text-[var(--edx-ink-secondary)] mt-0.5">
              Every download is generated on demand from your verified session run with full source
              IDs and provenance flags.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-[var(--edx-ink-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeReviewNotes}
              onChange={(e) => setIncludeReviewNotes(e.target.checked)}
              className="accent-[#0F766E]"
            />
            Include optional free-text review notes (excluded by default)
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {quickPresets.map((preset) => {
            const busy = downloadingId === preset.id;
            const Icon = preset.format === 'json' ? FileJson : FileSpreadsheet;
            return (
              <div
                key={preset.id}
                className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--edx-ink)]">
                      <Icon className="w-4 h-4 text-[#0F766E]" />
                      {preset.title}
                    </span>
                    <span className="font-data text-[10px] uppercase tracking-wider text-[var(--edx-ink-muted)]">
                      {preset.format}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--edx-ink-secondary)] leading-relaxed">
                    {preset.subtitle}
                  </p>
                  {preset.disabled && preset.disabledReason && (
                    <p className="text-[11px] text-[#92400E]">{preset.disabledReason}</p>
                  )}
                </div>

                <button
                  type="button"
                  disabled={preset.disabled || busy}
                  onClick={() =>
                    void executeDownload(preset.id, {
                      format: preset.format,
                      scope: preset.scope,
                      recordType: preset.recordType,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 w-full py-2 px-3 text-xs font-semibold rounded-[var(--edx-radius-md)] border border-[var(--edx-border)] bg-[var(--edx-canvas)] hover:bg-[#E7F3F0] hover:border-[#0F766E]/40 hover:text-[#0F766E] text-[var(--edx-ink)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  {busy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>{busy ? 'Generating...' : `Download ${preset.format.toUpperCase()}`}</span>
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Custom Export Configurator & Live Bounded Preview */}
      <section
        aria-labelledby="custom-export-heading"
        className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden"
      >
        <div className="px-5 py-3.5 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="custom-export-heading"
              className="font-display text-sm font-bold text-[var(--edx-ink)]"
            >
              Export Configurator &amp; Live Schema Preview
            </h2>
            <p className="text-xs text-[var(--edx-ink-secondary)]">
              Inspect exact row counts, columns, estimated file size, and sample rows before
              downloading.
            </p>
          </div>
          <button
            type="button"
            disabled={
              downloadingId === 'custom' ||
              Boolean(preview?.exceedsSizeLimit) ||
              (scope === 'shortlist' && shortlistCount === 0)
            }
            onClick={() => void executeDownload('custom')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
          >
            {downloadingId === 'custom' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>Download Configured Export</span>
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <label className="space-y-1.5">
              <span className="font-semibold text-[var(--edx-ink)] block">Format</span>
              <select
                value={format}
                onChange={(e) => handleFormatChange(e.target.value as ExportFormat)}
                className="w-full h-9 px-2.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
              >
                <option value="csv">CSV (RFC-4180 UTF-8)</option>
                <option value="json">JSON (Versioned Bundle v1.0.0)</option>
              </select>
            </label>

            <label className="space-y-1.5">
              <span className="font-semibold text-[var(--edx-ink)] block">Population Scope</span>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as ExportScope)}
                className="w-full h-9 px-2.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
              >
                <option value="complete">Complete Discovery Run</option>
                <option value="shortlist">Shortlisted Profiles ({shortlistCount})</option>
                <option value="filtered" disabled={!hasFilters}>
                  Current People Explorer Filters {hasFilters ? '(active)' : '(none active)'}
                </option>
              </select>
            </label>

            <label className="space-y-1.5">
              <span className="font-semibold text-[var(--edx-ink)] block">Record Table</span>
              <select
                value={recordType}
                disabled={format === 'json'}
                onChange={(e) => setRecordType(e.target.value as ExportRecordType)}
                className="w-full h-9 px-2.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)] disabled:opacity-60"
              >
                {format === 'json' ? (
                  <option value="bundle">Complete Traceable Bundle</option>
                ) : (
                  <>
                    <option value="professionals">Professionals &amp; AI Scores</option>
                    <option value="posts">Source Posts</option>
                    <option value="comments">Comment Events</option>
                    <option value="relationships">Post-to-Professional Relationships</option>
                  </>
                )}
              </select>
            </label>

            <div className="space-y-2 pt-1">
              <span className="font-semibold text-[var(--edx-ink)] block">Export Options</span>
              {format === 'csv' && (
                <label className="flex items-center gap-2 text-[var(--edx-ink-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeBom}
                    onChange={(e) => setIncludeBom(e.target.checked)}
                    className="accent-[#0F766E]"
                  />
                  Include UTF-8 BOM (Excel compatibility)
                </label>
              )}
              <label className="flex items-center gap-2 text-[var(--edx-ink-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeReviewNotes}
                  onChange={(e) => setIncludeReviewNotes(e.target.checked)}
                  className="accent-[#0F766E]"
                />
                Include session review notes
              </label>
            </div>
          </div>

          {previewLoading && (
            <p className="text-xs text-[var(--edx-ink-secondary)] flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F766E]" />
              Computing live export preview...
            </p>
          )}

          {previewError && (
            <div className="p-3 rounded-[var(--edx-radius-sm)] bg-[#FEF2F2] border border-[#FCA5A5] text-xs text-[#991B1B]">
              {previewError}
            </div>
          )}

          {preview && (
            <div className="space-y-4 pt-3 border-t border-[var(--edx-border)]">
              {preview.emptyExportWarning && (
                <div className="p-3 rounded-[var(--edx-radius-sm)] bg-[#FFFBEB] border border-[#F59E0B]/40 text-xs text-[#92400E] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{preview.emptyExportWarning}</span>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-[var(--edx-radius-sm)] bg-[var(--edx-canvas)] border border-[var(--edx-border)]">
                  <p className="text-[11px] text-[var(--edx-ink-muted)]">Filename</p>
                  <p className="font-data text-[11px] font-semibold text-[var(--edx-ink)] break-all mt-0.5">
                    {preview.suggestedFilename}
                  </p>
                </div>
                <div className="p-3 rounded-[var(--edx-radius-sm)] bg-[var(--edx-canvas)] border border-[var(--edx-border)]">
                  <p className="text-[11px] text-[var(--edx-ink-muted)]">Exported Records</p>
                  <p className="font-data tabular-nums text-sm font-semibold text-[#0F766E] mt-0.5">
                    {preview.counts.exportedRows} rows
                  </p>
                  <p className="text-[10px] text-[var(--edx-ink-muted)] mt-0.5">
                    {preview.counts.exportedProfessionals}/{preview.counts.wholeRunProfessionals}{' '}
                    profiles · {preview.counts.exportedPosts}/{preview.counts.wholeRunPosts} posts
                  </p>
                </div>
                <div className="p-3 rounded-[var(--edx-radius-sm)] bg-[var(--edx-canvas)] border border-[var(--edx-border)]">
                  <p className="text-[11px] text-[var(--edx-ink-muted)]">Estimated Size</p>
                  <p className="font-data tabular-nums text-sm font-semibold text-[var(--edx-ink)] mt-0.5">
                    {formatBytesCompact(preview.estimatedBytes)}
                  </p>
                  <p className="text-[10px] text-[var(--edx-ink-muted)] mt-0.5">
                    Max {formatBytesCompact(preview.maxExportBytes)}
                  </p>
                </div>
                <div className="p-3 rounded-[var(--edx-radius-sm)] bg-[var(--edx-canvas)] border border-[var(--edx-border)]">
                  <p className="text-[11px] text-[var(--edx-ink-muted)]">Schema Version</p>
                  <p className="font-data tabular-nums text-sm font-semibold text-[var(--edx-ink)] mt-0.5">
                    v{preview.schemaVersion}
                  </p>
                  <p className="text-[10px] text-[var(--edx-ink-muted)] mt-0.5">
                    {preview.isSubset ? 'Subset export' : 'Complete run'}
                  </p>
                </div>
              </div>

              {preview.sampleRows.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[var(--edx-ink)]">
                    Bounded Sample Preview (first {preview.sampleRows.length} rows, showing first 7
                    of {preview.columns.length} columns)
                  </p>
                  <div className="overflow-x-auto border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)]">
                    <table className="w-full text-left border-collapse text-[11px] font-data">
                      <thead>
                        <tr className="bg-[var(--edx-canvas)] border-b border-[var(--edx-border)] text-[var(--edx-ink-secondary)]">
                          {preview.columns.slice(0, 7).map((col) => (
                            <th key={col} className="py-2 px-3 font-semibold whitespace-nowrap">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--edx-border)]">
                        {preview.sampleRows.map((row, idx) => (
                          <tr key={idx}>
                            {preview.columns.slice(0, 7).map((col) => (
                              <td
                                key={col}
                                className="py-2 px-3 text-[var(--edx-ink)] max-w-[200px] truncate"
                              >
                                {row[col] === null || row[col] === undefined || row[col] === ''
                                  ? '—'
                                  : String(row[col])}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Relational Join, Coverage & Security Safeguards */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-4 space-y-2">
          <p className="font-semibold text-[var(--edx-ink)] flex items-center gap-1.5">
            <Info className="w-4 h-4 text-[#0F766E]" />
            Relational Traceability &amp; Source Coverage
          </p>
          <p className="text-[var(--edx-ink-secondary)] leading-relaxed">
            CSV tables join cleanly via <code className="font-data">run_id</code>,{' '}
            <code className="font-data">post_id</code>,{' '}
            <code className="font-data">resolved_profile_id</code>, and{' '}
            <code className="font-data">comment_id</code>. Every row preserves source URLs,
            provenance flags (<code className="font-data">is_synthetic</code>), and completeness
            status.
          </p>
          <p className="text-[11px] text-[var(--edx-ink-muted)] leading-relaxed">
            {preview?.coverageNotice ?? activeRun.coverageDisclosure}
          </p>
        </div>

        <div className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-4 space-y-2">
          <p className="font-semibold text-[var(--edx-ink)] flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
            Export Security &amp; Data Hygiene
          </p>
          <p className="text-[var(--edx-ink-secondary)] leading-relaxed">
            {preview?.securityNotice ??
              'CSV text cells apply formula-injection neutralization while keeping numeric columns numeric. Structured JSON preserves exact source text. Session secrets, raw embeddings, and unselected dataset posts are never exported.'}
          </p>
          <p className="text-[11px] text-[var(--edx-ink-muted)] leading-relaxed">
            {preview?.provenanceNotice}
          </p>
        </div>
      </section>
    </div>
  );
}
