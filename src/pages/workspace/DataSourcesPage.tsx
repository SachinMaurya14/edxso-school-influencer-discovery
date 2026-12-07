import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Database,
  Eye,
  FileUp,
  Info,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  CanonicalDatasetMetadata,
  ImportValidationReport,
  ProviderDescriptor,
} from '../../../shared/providerSchemas.ts';
import type { WorkspaceSessionState } from '../../../shared/schemas.ts';
import { WorkspacePageHeader } from '../../components/workspace/WorkspacePageHeader.tsx';
import {
  activateTestDatasetApi,
  ApiClientError,
  fetchCurrentDataset,
  fetchProviders,
  fetchTestFixtureMetadata,
  removeCurrentDatasetApi,
  type TestFixtureInspectionResponse,
} from '../../features/data-sources/dataSourcesApi.ts';
import { DatasetRecordInspector } from '../../features/data-sources/DatasetRecordInspector.tsx';
import { ImportWorkspacePanel } from '../../features/data-sources/ImportWorkspacePanel.tsx';
import { TestDatasetPanel } from '../../features/data-sources/TestDatasetPanel.tsx';
import { useWorkspaceSession } from '../../features/session/SessionContext.tsx';

function formatSourceTypeLabel(sourceType: string): string {
  switch (sourceType) {
    case 'synthetic_test':
      return 'Synthetic test fixture';
    case 'user_asserted':
    case 'user_import':
      return 'Authorised user dataset';
    case 'official_api':
    case 'authorised_api':
      return 'Licensed / Official API';
    default:
      return sourceType.replace(/_/g, ' ');
  }
}

function formatCompletenessBasisLabel(basis: string): string {
  switch (basis) {
    case 'synthetic_fixture':
    case 'synthetic_test':
      return 'Declared by synthetic fixture';
    case 'user_asserted':
      return 'User-asserted on import';
    case 'provider_reported':
      return 'Reported by provider';
    default:
      return basis.replace(/_/g, ' ');
  }
}

export function DataSourcesPage() {
  const { state, hydrateSession, refreshSession } = useWorkspaceSession();

  const [providers, setProviders] = useState<ProviderDescriptor[]>([]);
  const [userImportsAllowed, setUserImportsAllowed] = useState<boolean>(true);
  const [loadingProviders, setLoadingProviders] = useState<boolean>(true);
  const [providersError, setProvidersError] = useState<string | null>(null);

  const [fixtureInspection, setFixtureInspection] = useState<
    TestFixtureInspectionResponse['inspection'] | null
  >(null);
  const [loadingFixture, setLoadingFixture] = useState<boolean>(true);
  const [fixtureError, setFixtureError] = useState<string | null>(null);

  const [activeDataset, setActiveDataset] = useState<CanonicalDatasetMetadata | null>(null);
  const [activeValidationReport, setActiveValidationReport] =
    useState<ImportValidationReport | null>(null);

  const [activatingTest, setActivatingTest] = useState<boolean>(false);
  const [removingDataset, setRemovingDataset] = useState<boolean>(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [activePanel, setActivePanel] = useState<'test' | 'import'>('test');
  const [showInspector, setShowInspector] = useState<boolean>(false);

  const inspectorRef = useRef<HTMLDivElement | null>(null);
  const workspaceSectionRef = useRef<HTMLDivElement | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    setLoadingProviders(true);
    setProvidersError(null);
    try {
      const [provRes, currentRes] = await Promise.all([
        fetchProviders(),
        fetchCurrentDataset().catch(() => ({
          active: false,
          dataset: null,
          validationReport: null,
        })),
      ]);
      setProviders(provRes.providers);
      const importsAllowed = provRes.userImportsAllowed !== false;
      setUserImportsAllowed(importsAllowed);
      if (!importsAllowed) {
        setActivePanel('test');
      }
      setActiveDataset(currentRes.active ? currentRes.dataset : null);
      setActiveValidationReport(currentRes.active ? currentRes.validationReport : null);
    } catch (err) {
      setProvidersError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to reach EDXSO data-source endpoints.'
      );
    } finally {
      setLoadingProviders(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData, state.sessionId, state.activeDataset?.datasetId]);

  useEffect(() => {
    let active = true;
    async function loadFixture() {
      setLoadingFixture(true);
      setFixtureError(null);
      try {
        const res = await fetchTestFixtureMetadata();
        if (active) setFixtureInspection(res.inspection);
      } catch (err) {
        if (active) {
          setFixtureError(
            err instanceof ApiClientError
              ? err.message
              : 'Unable to load offline test dataset metadata.'
          );
        }
      } finally {
        if (active) setLoadingFixture(false);
      }
    }
    void loadFixture();
    return () => {
      active = false;
    };
  }, []);

  const handleActivateTestDataset = async () => {
    setActionError(null);
    setActionFeedback(null);
    setActivatingTest(true);
    try {
      const res = await activateTestDatasetApi();
      hydrateSession(res.session);
      setActiveDataset(res.dataset);
      await loadWorkspaceData();
      setActionFeedback(
        `Activated "${res.dataset.datasetName}" (${res.dataset.postCount} posts, ${res.dataset.commentCount} comments, ${res.dataset.profileCount} profiles).`
      );
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 410)) {
        await refreshSession();
        setActionError('Your previous temporary session expired. A fresh session is ready—please click Activate again.');
      } else {
        setActionError(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to activate the test dataset.'
        );
      }
    } finally {
      setActivatingTest(false);
    }
  };

  const handleImportCommitted = (
    updatedSession: WorkspaceSessionState,
    datasetName: string
  ) => {
    hydrateSession(updatedSession);
    setActionError(null);
    setActionFeedback(`Imported and activated "${datasetName}" in your current session.`);
    void loadWorkspaceData();
  };

  const handleRemoveDataset = async () => {
    setActionError(null);
    setActionFeedback(null);
    setRemovingDataset(true);
    try {
      const res = await removeCurrentDatasetApi();
      hydrateSession(res.session);
      setActiveDataset(null);
      setActiveValidationReport(null);
      setShowInspector(false);
      await loadWorkspaceData();
      setActionFeedback('Active dataset removed from your temporary session.');
    } catch (err) {
      setActionError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to remove active dataset.'
      );
    } finally {
      setRemovingDataset(false);
    }
  };

  const scrollToInspector = () => {
    setShowInspector(true);
    setTimeout(() => {
      inspectorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const scrollToWorkspace = (panel: 'test' | 'import') => {
    if (panel === 'import' && !userImportsAllowed) return;
    setActivePanel(panel);
    setTimeout(() => {
      workspaceSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        title="Data sources"
        description="Select the offline synthetic test dataset or import a validated JSON or CSV file to supply discovery runs."
        action={
          <Link
            to="/app/discovery"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] whitespace-nowrap"
          >
            <span>Continue to Discovery</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        }
      />

      {/* Mode A notice when uploads are disabled */}
      {!loadingProviders && !userImportsAllowed && (
        <div
          role="note"
          className="px-4 py-3 bg-[var(--edx-accent-surface)]/50 border border-[var(--edx-accent)]/30 rounded-[var(--edx-radius-md)] flex items-start gap-2.5 text-xs text-[var(--edx-ink)]"
        >
          <ShieldCheck className="w-4 h-4 text-[var(--edx-accent)] shrink-0 mt-0.5" />
          <p className="text-[var(--edx-ink-secondary)] leading-relaxed">
            <strong className="text-[var(--edx-ink)]">Public synthetic mode active.</strong>{' '}
            JSON and CSV uploads are disabled on this public instance to prevent uploading personal data. Activate the offline test dataset below to run the full discovery and AI ranking workflow.
          </p>
        </div>
      )}

      {actionFeedback && (
        <div
          role="status"
          className="p-3.5 bg-[var(--edx-accent-surface)] border border-[var(--edx-accent)]/30 rounded-[var(--edx-radius-md)] flex items-start gap-2.5 text-xs text-[var(--edx-ink)]"
        >
          <CheckCircle2 className="w-4 h-4 text-[var(--edx-accent)] shrink-0 mt-0.5" />
          <span>{actionFeedback}</span>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="p-3.5 bg-[#fef2f2] border border-[#fecaca] rounded-[var(--edx-radius-md)] flex items-start gap-2.5 text-xs text-[#991b1b]"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Active Dataset Summary */}
      {activeDataset && (
        <section
          aria-labelledby="active-dataset-heading"
          className="bg-[var(--edx-surface)] border border-[var(--edx-accent)]/45 rounded-[var(--edx-radius-lg)] overflow-hidden"
        >
          <div className="px-5 py-4 bg-[var(--edx-accent-surface)]/40 border-b border-[var(--edx-border)] flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[var(--edx-accent)] shrink-0" />
                <h2
                  id="active-dataset-heading"
                  className="font-display text-sm font-bold text-[var(--edx-ink)] truncate"
                >
                  Active dataset: {activeDataset.datasetName}
                </h2>
              </div>
              <p className="text-xs text-[var(--edx-ink-secondary)]">
                {activeDataset.isSynthetic
                  ? 'Synthetic test fixture'
                  : 'Authorised user dataset'}{' '}
                · Loaded{' '}
                <span className="font-data">
                  {new Date(activeDataset.importedAt).toLocaleString()}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={scrollToInspector}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-[var(--edx-accent)]" />
                <span>{showInspector ? 'Viewing records' : 'Dataset preview'}</span>
              </button>
              {userImportsAllowed && (
                <button
                  type="button"
                  onClick={() => scrollToWorkspace('import')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Replace</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleRemoveDataset()}
                disabled={removingDataset}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#b91c1c] bg-[var(--edx-surface)] hover:bg-[#fef2f2] border border-[#fecaca] rounded-[var(--edx-radius-md)] disabled:opacity-50 cursor-pointer"
              >
                {removingDataset ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>Remove</span>
              </button>
            </div>
          </div>

          <div className="p-5 space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <div className="p-3 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]">
                <span className="block text-[11px] text-[var(--edx-ink-muted)]">Source posts</span>
                <span className="font-data text-base font-bold text-[var(--edx-ink)]">
                  {activeDataset.postCount}
                </span>
              </div>
              <div className="p-3 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]">
                <span className="block text-[11px] text-[var(--edx-ink-muted)]">Comments</span>
                <span className="font-data text-base font-bold text-[var(--edx-ink)]">
                  {activeDataset.commentCount}
                </span>
              </div>
              <div className="p-3 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]">
                <span className="block text-[11px] text-[var(--edx-ink-muted)]">Profiles</span>
                <span className="font-data text-base font-bold text-[var(--edx-ink)]">
                  {activeDataset.profileCount}
                </span>
              </div>
              <div className="p-3 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] col-span-2 lg:col-span-1">
                <span className="block text-[11px] text-[var(--edx-ink-muted)]">Completeness</span>
                <span className="font-data text-[11px] font-medium text-[var(--edx-ink)] leading-snug block mt-0.5">
                  {activeDataset.completenessBreakdown.complete} complete ·{' '}
                  {activeDataset.completenessBreakdown.partial} partial ·{' '}
                  {activeDataset.completenessBreakdown.unavailable} unavailable
                </span>
              </div>
              <div className="p-3 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] col-span-2 lg:col-span-1">
                <span className="block text-[11px] text-[var(--edx-ink-muted)]">Validation</span>
                <span className="font-semibold text-[var(--edx-ink)] block mt-0.5">
                  {activeDataset.validationStatus === 'valid'
                    ? 'Valid'
                    : `Valid (${activeDataset.warningCount} warning${activeDataset.warningCount === 1 ? '' : 's'})`}
                </span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-[var(--edx-ink-muted)] pt-2 border-t border-[var(--edx-border)]">
              <span>{activeDataset.retentionNote}</span>
              <span className="shrink-0">
                Basis: {formatCompletenessBasisLabel(activeDataset.completenessBasis)}
              </span>
            </div>
          </div>
        </section>
      )}

      {/* Available Data Providers */}
      <section aria-labelledby="provider-overview-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2
            id="provider-overview-heading"
            className="font-display text-sm font-bold text-[var(--edx-ink)]"
          >
            Data providers
          </h2>
          {loadingProviders && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--edx-ink-muted)]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Refreshing...
            </span>
          )}
        </div>

        {providersError ? (
          <div
            role="alert"
            className="p-4 bg-[#fef2f2] border border-[#fecaca] rounded-[var(--edx-radius-lg)] text-xs text-[#991b1b]"
          >
            {providersError}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {providers.map((provider) => {
              const Icon =
                provider.id === 'labelled_test_dataset'
                  ? Database
                  : provider.id === 'authorised_import'
                  ? FileUp
                  : Lock;

              const isImportDisabled = provider.id === 'authorised_import' && !userImportsAllowed;

              const statusText = provider.isActive
                ? 'Active'
                : isImportDisabled
                ? 'Disabled in demo mode'
                : provider.readiness === 'available'
                ? 'Available'
                : provider.readiness === 'requires_import'
                ? 'Ready to import'
                : 'Not configured';

              return (
                <article
                  key={provider.id}
                  className={`bg-[var(--edx-surface)] border rounded-[var(--edx-radius-lg)] p-5 flex flex-col justify-between gap-4 ${
                    provider.isActive
                      ? 'border-[var(--edx-accent)]'
                      : 'border-[var(--edx-border)]'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Icon className="w-4 h-4 text-[var(--edx-accent)] shrink-0" />
                        <h3 className="font-display text-sm font-bold text-[var(--edx-ink)] truncate">
                          {provider.name}
                        </h3>
                      </div>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          provider.isActive
                            ? 'text-[var(--edx-accent)]'
                            : 'text-[var(--edx-ink-muted)]'
                        }`}
                      >
                        {statusText}
                      </span>
                    </div>

                    <p className="text-xs text-[var(--edx-ink-secondary)] leading-relaxed">
                      {provider.description}
                    </p>

                    <dl className="space-y-1.5 text-xs pt-2 border-t border-[var(--edx-border)]">
                      <div>
                        <dt className="font-semibold text-[var(--edx-ink)]">Source type</dt>
                        <dd className="text-[var(--edx-ink-secondary)]">
                          {formatSourceTypeLabel(provider.sourceType)}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-[var(--edx-ink)]">Limitations</dt>
                        <dd className="text-[var(--edx-ink-secondary)] leading-relaxed">
                          {provider.limitations}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="pt-3 border-t border-[var(--edx-border)]">
                    {provider.id === 'labelled_test_dataset' && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void handleActivateTestDataset()}
                          disabled={activatingTest}
                          className="flex-1 px-3 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] disabled:opacity-60 cursor-pointer"
                        >
                          {activatingTest
                            ? 'Activating...'
                            : provider.isActive
                            ? 'Reload test dataset'
                            : 'Activate test dataset'}
                        </button>
                        <button
                          type="button"
                          onClick={() => scrollToWorkspace('test')}
                          className="px-3 py-2 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-canvas)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] cursor-pointer"
                        >
                          Details
                        </button>
                      </div>
                    )}

                    {provider.id === 'authorised_import' &&
                      (userImportsAllowed ? (
                        <button
                          type="button"
                          onClick={() => scrollToWorkspace('import')}
                          className="w-full px-3 py-2 text-xs font-semibold text-[var(--edx-ink)] bg-[var(--edx-canvas)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] cursor-pointer"
                        >
                          {provider.isActive ? 'Import replacement file' : 'Import JSON or CSV'}
                        </button>
                      ) : (
                        <div className="flex items-start gap-2 text-[11px] text-[var(--edx-ink-muted)]">
                          <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>
                            Uploads are disabled in public synthetic mode. Run EDXSO locally to import authorised files.
                          </span>
                        </div>
                      ))}

                    {provider.id === 'authorised_api' && (
                      <div className="flex items-start gap-2 text-[11px] text-[var(--edx-ink-muted)]">
                        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>
                          Requires an authorised API agreement and server-side configuration.
                        </span>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Dataset Workbench */}
      <div ref={workspaceSectionRef} className="space-y-4">
        {userImportsAllowed && (
          <div
            role="tablist"
            aria-label="Data source tools"
            className="inline-flex border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] bg-[var(--edx-surface)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activePanel === 'test'}
              onClick={() => setActivePanel('test')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-[var(--edx-radius-sm)] transition-colors cursor-pointer ${
                activePanel === 'test'
                  ? 'bg-[var(--edx-accent)] text-[var(--edx-accent-ink)]'
                  : 'text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)]'
              }`}
            >
              Test dataset details
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activePanel === 'import'}
              onClick={() => setActivePanel('import')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-[var(--edx-radius-sm)] transition-colors cursor-pointer ${
                activePanel === 'import'
                  ? 'bg-[var(--edx-accent)] text-[var(--edx-accent-ink)]'
                  : 'text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)]'
              }`}
            >
              JSON / CSV import
            </button>
          </div>
        )}

        {activePanel === 'test' || !userImportsAllowed ? (
          <TestDatasetPanel
            inspection={fixtureInspection}
            loading={loadingFixture}
            error={fixtureError}
            isActive={activeDataset?.providerId === 'labelled_test_dataset'}
            activating={activatingTest}
            hasOtherActiveDataset={
              activeDataset !== null && activeDataset.providerId !== 'labelled_test_dataset'
            }
            onActivate={handleActivateTestDataset}
          />
        ) : (
          <ImportWorkspacePanel
            activeDatasetName={activeDataset?.datasetName ?? null}
            onCommitted={handleImportCommitted}
          />
        )}
      </div>

      {/* Dataset Preview Table */}
      {activeDataset && showInspector && (
        <div ref={inspectorRef}>
          <DatasetRecordInspector
            dataset={activeDataset}
            validationReport={activeValidationReport}
          />
        </div>
      )}
    </div>
  );
}

export default DataSourcesPage;
