import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCode2,
  FileSpreadsheet,
  Loader2,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { STORAGE_LIMITS } from '../../../shared/providerSchemas.ts';
import type { WorkspaceSessionState } from '../../../shared/schemas.ts';
import {
  ApiClientError,
  commitImportApi,
  validateImportApi,
  type ImportValidateResponse,
} from './dataSourcesApi.ts';

interface ImportWorkspacePanelProps {
  activeDatasetName: string | null;
  onCommitted: (session: WorkspaceSessionState, datasetName: string) => void;
}

export function ImportWorkspacePanel({
  activeDatasetName,
  onCommitted,
}: ImportWorkspacePanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [format, setFormat] = useState<'json' | 'csv'>('json');
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [fileContent, setFileContent] = useState<string>('');
  const [fileSizeBytes, setFileSizeBytes] = useState<number>(0);
  const [datasetName, setDatasetName] = useState<string>('');
  const [authorisationConfirmed, setAuthorisationConfirmed] = useState<boolean>(false);
  const [authorisationNote, setAuthorisationNote] = useState<string>('');
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const [clientError, setClientError] = useState<string | null>(null);
  const [validating, setValidating] = useState<boolean>(false);
  const [validationResult, setValidationResult] = useState<ImportValidateResponse | null>(null);

  const [committing, setCommitting] = useState<boolean>(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [confirmReplaceChecked, setConfirmReplaceChecked] = useState<boolean>(false);

  const resetValidation = () => {
    setValidationResult(null);
    setCommitError(null);
    setConfirmReplaceChecked(false);
  };

  const handleFileLoad = async (file: File) => {
    setClientError(null);
    resetValidation();

    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith('.json')) {
      setFormat('json');
    } else if (lowerName.endsWith('.csv')) {
      setFormat('csv');
    } else {
      setClientError(
        `Unsupported file extension for "${file.name}". Upload a UTF-8 .json or .csv file.`
      );
      return;
    }

    if (file.size === 0) {
      setClientError(`File "${file.name}" is empty (0 bytes).`);
      return;
    }

    if (file.size > STORAGE_LIMITS.maxUploadBytes) {
      setClientError(
        `File "${file.name}" is ${(file.size / (1024 * 1024)).toFixed(2)} MiB, exceeding the 5.00 MiB upload limit.`
      );
      return;
    }

    try {
      const text = await file.text();
      setSelectedFileName(file.name);
      setFileContent(text);
      setFileSizeBytes(file.size);
      if (!datasetName.trim()) {
        setDatasetName(file.name.replace(/\.(json|csv)$/i, ''));
      }
    } catch {
      setClientError('Unable to read the selected file. Ensure it is readable UTF-8 text.');
    }
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handleFileLoad(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFileLoad(file);
    }
  };

  const handleValidate = async () => {
    setClientError(null);
    setCommitError(null);

    if (!fileContent || !selectedFileName) {
      setClientError('Select a JSON or CSV file before running validation.');
      return;
    }
    if (!authorisationConfirmed) {
      setClientError(
        'Confirm authorised possession and permitted use before validating the file.'
      );
      return;
    }

    setValidating(true);
    try {
      const result = await validateImportApi({
        format,
        fileName: selectedFileName,
        datasetName: datasetName.trim() || undefined,
        content: fileContent,
        authorisationConfirmed,
        authorisationNote: authorisationNote.trim() || undefined,
      });
      setValidationResult(result);
      setConfirmReplaceChecked(false);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setClientError(`${err.message} (${err.code})`);
      } else {
        setClientError('Network error while validating dataset. Please try again.');
      }
    } finally {
      setValidating(false);
    }
  };

  const handleCommit = async () => {
    if (!validationResult?.valid || !validationResult.validationToken) {
      return;
    }

    const needsReplaceConfirm =
      Boolean(activeDatasetName) || Boolean(validationResult.requiresReplacementConfirmation);
    if (needsReplaceConfirm && !confirmReplaceChecked) {
      setCommitError('Confirm replacement of the currently active dataset before committing.');
      return;
    }

    setCommitError(null);
    setCommitting(true);
    try {
      const response = await commitImportApi({
        validationToken: validationResult.validationToken,
        confirmReplacement: needsReplaceConfirm ? confirmReplaceChecked : true,
      });
      onCommitted(response.session, response.dataset.datasetName);
      setValidationResult(null);
      setSelectedFileName('');
      setFileContent('');
      setFileSizeBytes(0);
      setDatasetName('');
      setConfirmReplaceChecked(false);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setCommitError(`${err.message} (${err.code})`);
      } else {
        setCommitError('Network error while committing validated dataset.');
      }
    } finally {
      setCommitting(false);
    }
  };

  const needsReplace =
    Boolean(activeDatasetName) || Boolean(validationResult?.requiresReplacementConfirmation);

  return (
    <section
      aria-labelledby="import-workspace-heading"
      className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden"
    >
      <div className="px-5 py-4 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2
            id="import-workspace-heading"
            className="font-display text-sm font-bold text-[var(--edx-ink)]"
          >
            Authorised JSON / CSV Dataset Import
          </h2>
          <p className="text-xs text-[var(--edx-ink-secondary)] mt-0.5">
            Validate structure, referential integrity, and completeness before committing to your session.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/datasets/templates/json"
            download="edxso-import-template-v1.json"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[var(--edx-accent)]" />
            <span>JSON Template</span>
          </a>
          <a
            href="/api/datasets/templates/csv"
            download="edxso-import-template-v1.csv"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[var(--edx-accent)]" />
            <span>CSV Template</span>
          </a>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {/* Step 1: Format Selector */}
        <div className="space-y-2">
          <span className="block text-xs font-semibold text-[var(--edx-ink)]">
            1. Select Input Format
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                setFormat('json');
                resetValidation();
              }}
              aria-pressed={format === 'json'}
              className={`p-3.5 text-left border rounded-[var(--edx-radius-md)] transition-colors cursor-pointer ${
                format === 'json'
                  ? 'border-[var(--edx-accent)] bg-[var(--edx-accent-surface)]/50'
                  : 'border-[var(--edx-border)] bg-[var(--edx-surface)] hover:bg-[var(--edx-canvas)]'
              }`}
            >
              <div className="flex items-center gap-2">
                <FileCode2 className="w-4 h-4 text-[var(--edx-accent)]" />
                <span className="text-xs font-semibold text-[var(--edx-ink)]">
                  Structured JSON (Schema v1.0.0)
                </span>
              </div>
              <p className="text-[11px] text-[var(--edx-ink-secondary)] mt-1">
                Separate posts, profiles, and comments collections with explicit completeness metadata.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setFormat('csv');
                resetValidation();
              }}
              aria-pressed={format === 'csv'}
              className={`p-3.5 text-left border rounded-[var(--edx-radius-md)] transition-colors cursor-pointer ${
                format === 'csv'
                  ? 'border-[var(--edx-accent)] bg-[var(--edx-accent-surface)]/50'
                  : 'border-[var(--edx-border)] bg-[var(--edx-surface)] hover:bg-[var(--edx-canvas)]'
              }`}
            >
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[var(--edx-accent)]" />
                <span className="text-xs font-semibold text-[var(--edx-ink)]">
                  Denormalised RFC-4180 CSV
                </span>
              </div>
              <p className="text-[11px] text-[var(--edx-ink-secondary)] mt-1">
                One row per comment event (or post-only rows for 0-comment posts). Supports UTF-8 BOM, multiline quotes &amp; aliases.
              </p>
            </button>
          </div>
        </div>

        {/* Step 2: File Picker & Dropzone */}
        <div className="space-y-2">
          <span className="block text-xs font-semibold text-[var(--edx-ink)]">
            2. Select or Drop Dataset File (Max 5 MiB)
          </span>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`border border-dashed rounded-[var(--edx-radius-md)] p-5 text-center transition-colors ${
              isDragging
                ? 'border-[var(--edx-accent)] bg-[var(--edx-accent-surface)]/40'
                : 'border-[var(--edx-border-strong)] bg-[var(--edx-canvas)]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.csv,application/json,text/csv"
              onChange={handleFileInputChange}
              className="sr-only"
              id="edxso-dataset-file-input"
            />
            <Upload className="w-5 h-5 text-[var(--edx-accent)] mx-auto mb-2" />
            {selectedFileName ? (
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[var(--edx-ink)]">
                  {selectedFileName}{' '}
                  <span className="font-data font-normal text-[var(--edx-ink-muted)]">
                    ({(fileSizeBytes / 1024).toFixed(1)} KB · {format.toUpperCase()})
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-xs font-medium text-[var(--edx-accent)] hover:underline cursor-pointer"
                >
                  Choose a different file
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <p className="text-xs text-[var(--edx-ink-secondary)]">
                  Drop a UTF-8 <span className="font-data">.json</span> or{' '}
                  <span className="font-data">.csv</span> file here, or
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] cursor-pointer"
                >
                  Select File from Computer
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Step 3: Optional Name + User-Asserted Authorisation */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="import-dataset-name"
              className="block text-xs font-semibold text-[var(--edx-ink)]"
            >
              3. Dataset Label (Optional)
            </label>
            <input
              id="import-dataset-name"
              type="text"
              value={datasetName}
              onChange={(e) => setDatasetName(e.target.value)}
              placeholder="e.g., Q4 Authorised K-12 Export"
              maxLength={160}
              className="w-full px-3 py-2 text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] text-[var(--edx-ink)]"
            />
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="import-auth-note"
              className="block text-xs font-semibold text-[var(--edx-ink)]"
            >
              Source Provenance Note (Optional)
            </label>
            <input
              id="import-auth-note"
              type="text"
              value={authorisationNote}
              onChange={(e) => setAuthorisationNote(e.target.value)}
              placeholder="e.g., Licensed partner export · Nov 2026"
              maxLength={400}
              className="w-full px-3 py-2 text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] text-[var(--edx-ink)]"
            />
          </div>
        </div>

        <div className="p-3.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] space-y-2">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={authorisationConfirmed}
              onChange={(e) => {
                setAuthorisationConfirmed(e.target.checked);
                setClientError(null);
              }}
              className="mt-0.5 accent-[var(--edx-accent)]"
            />
            <span className="text-xs text-[var(--edx-ink)] leading-relaxed">
              <strong className="font-semibold">
                User-Asserted Authorisation Acknowledgement:
              </strong>{' '}
              I confirm that I hold lawful or authorised possession of this dataset and permission to evaluate it in this temporary EDXSO session. EDXSO records this as a user-asserted declaration rather than independent third-party verification, and will never automatically fetch imported URLs.
            </span>
          </label>
        </div>

        {clientError && (
          <div
            role="alert"
            className="p-3 bg-[#fef2f2] border border-[#fecaca] rounded-[var(--edx-radius-md)] flex items-start gap-2 text-xs text-[#991b1b]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{clientError}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleValidate()}
            disabled={validating || !selectedFileName}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] disabled:opacity-50 cursor-pointer"
          >
            {validating ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Validating Dataset...</span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>4. Validate Dataset</span>
              </>
            )}
          </button>

          <span className="text-[11px] text-[var(--edx-ink-muted)]">
            Atomic strict policy: failed imports never overwrite an active valid dataset.
          </span>
        </div>

        {/* Step 5: Validation Diagnostics & Preview */}
        {validationResult && (
          <div className="border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden">
            <div
              className={`px-4 py-3 border-b border-[var(--edx-border)] flex flex-wrap items-center justify-between gap-2 ${
                validationResult.valid
                  ? 'bg-[var(--edx-accent-surface)]/50'
                  : 'bg-[#fef2f2]'
              }`}
            >
              <div className="flex items-center gap-2">
                {validationResult.valid ? (
                  <CheckCircle2 className="w-4 h-4 text-[var(--edx-accent)]" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-[#dc2626]" />
                )}
                <span className="text-xs font-bold text-[var(--edx-ink)]">
                  {validationResult.valid
                    ? 'Validation Passed — Ready to Commit'
                    : `Validation Failed (${validationResult.report.errorCount} fatal error${validationResult.report.errorCount === 1 ? '' : 's'})`}
                </span>
              </div>
              <span className="font-data text-[11px] text-[var(--edx-ink-secondary)]">
                {validationResult.report.format.toUpperCase()} ·{' '}
                {validationResult.report.warningCount} warnings
              </span>
            </div>

            <div className="p-4 space-y-4">
              {/* Summary metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                <div className="p-2.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)]">
                  <span className="block text-[11px] text-[var(--edx-ink-muted)]">Input rows/items</span>
                  <span className="font-data font-bold text-[var(--edx-ink)]">
                    {validationResult.report.totalInputRecords}
                  </span>
                </div>
                <div className="p-2.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)]">
                  <span className="block text-[11px] text-[var(--edx-ink-muted)]">Accepted Posts</span>
                  <span className="font-data font-bold text-[var(--edx-ink)]">
                    {validationResult.report.acceptedPostCount}
                  </span>
                </div>
                <div className="p-2.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)]">
                  <span className="block text-[11px] text-[var(--edx-ink-muted)]">Accepted Comments</span>
                  <span className="font-data font-bold text-[var(--edx-ink)]">
                    {validationResult.report.acceptedCommentCount}
                  </span>
                </div>
                <div className="p-2.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)]">
                  <span className="block text-[11px] text-[var(--edx-ink-muted)]">Accepted Profiles</span>
                  <span className="font-data font-bold text-[var(--edx-ink)]">
                    {validationResult.report.acceptedProfileCount}
                  </span>
                </div>
                <div className="p-2.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)]">
                  <span className="block text-[11px] text-[var(--edx-ink-muted)]">Reconciled Refs</span>
                  <span className="font-data font-bold text-[var(--edx-ink)]">
                    {validationResult.report.duplicateSourceRecordCount}
                  </span>
                </div>
              </div>

              {/* Diagnostics Table */}
              {validationResult.report.diagnostics.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[var(--edx-ink)]">
                    Validation Diagnostics ({validationResult.report.diagnostics.length}
                    {validationResult.report.diagnosticsTruncated ? ' shown · truncated' : ''})
                  </h3>
                  <div className="max-h-64 overflow-y-auto border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] sticky top-0">
                        <tr>
                          <th className="px-3 py-2 font-semibold text-[var(--edx-ink-secondary)]">
                            Severity
                          </th>
                          <th className="px-3 py-2 font-semibold text-[var(--edx-ink-secondary)]">
                            Location
                          </th>
                          <th className="px-3 py-2 font-semibold text-[var(--edx-ink-secondary)]">
                            Code / Field
                          </th>
                          <th className="px-3 py-2 font-semibold text-[var(--edx-ink-secondary)]">
                            Message &amp; Suggested Fix
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--edx-border)]">
                        {validationResult.report.diagnostics.map((d, idx) => (
                          <tr key={`${d.location}-${d.code}-${idx}`} className="align-top">
                            <td className="px-3 py-2 whitespace-nowrap font-semibold">
                              <span
                                className={
                                  d.severity === 'error'
                                    ? 'text-[#dc2626]'
                                    : d.severity === 'warning'
                                    ? 'text-[#b45309]'
                                    : 'text-[var(--edx-ink-muted)]'
                                }
                              >
                                {d.severity.toUpperCase()}
                              </span>
                            </td>
                            <td className="px-3 py-2 font-data whitespace-nowrap text-[var(--edx-ink)]">
                              {d.location}
                            </td>
                            <td className="px-3 py-2 font-data text-[var(--edx-ink-secondary)]">
                              <div>{d.code}</div>
                              {d.field && (
                                <div className="text-[11px] text-[var(--edx-ink-muted)]">
                                  field: {d.field}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 text-[var(--edx-ink)] space-y-0.5">
                              <p>{d.message}</p>
                              {d.suggestion && (
                                <p className="text-[11px] text-[var(--edx-ink-muted)]">
                                  Fix: {d.suggestion}
                                </p>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Step 6: Commit & Optional Replacement Confirmation */}
              {validationResult.valid && validationResult.validationToken && (
                <div className="pt-2 border-t border-[var(--edx-border)] space-y-3">
                  {needsReplace && (
                    <div className="p-3 bg-[#fffbeb] border border-[#fde68a] rounded-[var(--edx-radius-md)] space-y-2">
                      <div className="flex items-start gap-2 text-xs text-[#92400e]">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          Committing this import will replace the currently active dataset{' '}
                          <strong>
                            “{activeDatasetName ?? validationResult.existingDatasetName}”
                          </strong>{' '}
                          in your session.
                        </span>
                      </div>
                      <label className="flex items-center gap-2 text-xs text-[var(--edx-ink)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={confirmReplaceChecked}
                          onChange={(e) => {
                            setConfirmReplaceChecked(e.target.checked);
                            setCommitError(null);
                          }}
                          className="accent-[var(--edx-accent)]"
                        />
                        <span>Confirm replacement of the active session dataset</span>
                      </label>
                    </div>
                  )}

                  {commitError && (
                    <div
                      role="alert"
                      className="p-3 bg-[#fef2f2] border border-[#fecaca] rounded-[var(--edx-radius-md)] text-xs text-[#991b1b]"
                    >
                      {commitError}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[11px] text-[var(--edx-ink-muted)]">
                      Validation token expires at{' '}
                      <span className="font-data">
                        {validationResult.expiresAt
                          ? new Date(validationResult.expiresAt).toLocaleTimeString()
                          : '10m'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCommit()}
                      disabled={committing || (needsReplace && !confirmReplaceChecked)}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] disabled:opacity-50 cursor-pointer"
                    >
                      {committing ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Activating Dataset...</span>
                        </>
                      ) : (
                        <span>5. Confirm &amp; Activate Imported Dataset</span>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
