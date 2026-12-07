import { type FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Database,
  Info,
  Loader2,
  Play,
  RefreshCw,
} from 'lucide-react';
import {
  DEFAULT_EVALUATION_PHRASE,
  MAX_SEARCH_PHRASE_LENGTH,
  type ProviderPreference,
  type RecencyWindow,
} from '../../../shared/schemas.ts';
import type { MatchingMode } from '../../../shared/discoverySchemas.ts';
import { PipelineStepper } from '../../components/workspace/PipelineStepper.tsx';
import { WorkspacePageHeader } from '../../components/workspace/WorkspacePageHeader.tsx';
import { activateTestDatasetApi, ApiClientError } from '../../features/data-sources/dataSourcesApi.ts';
import {
  PROVIDER_SPECS,
  RECENCY_OPTIONS,
} from '../../features/discovery/discoveryMetadata.ts';
import { useWorkspaceSession } from '../../features/session/SessionContext.tsx';
import {
  evaluateDiscoveryReadiness,
  validateSearchPhraseInput,
} from '../../features/session/sessionLogic.ts';

export function DiscoveryPage() {
  const {
    state,
    hydrateSession,
    updateConfig,
    executeDiscoveryRun,
    analyseCurrentRun,
    isRunningDiscovery,
    isAnalysingRun,
    runError,
    analysisError,
    clearRunError,
    modelInfo,
    runData,
  } = useWorkspaceSession();

  const [searchPhrase, setSearchPhrase] = useState(state.config.searchPhrase);
  const [recencyWindow, setRecencyWindow] = useState<RecencyWindow>(state.config.recencyWindow);
  const [customFrom, setCustomFrom] = useState(state.config.customDateRange?.from ?? '');
  const [customTo, setCustomTo] = useState(state.config.customDateRange?.to ?? '');
  const [providerPreference, setProviderPreference] = useState<ProviderPreference>(
    state.config.providerPreference
  );
  const [matchingMode, setMatchingMode] = useState<MatchingMode>('strict_phrase');

  const [activatingDataset, setActivatingDataset] = useState(false);
  const [activationError, setActivationError] = useState<string | null>(null);
  const [runFeedback, setRunFeedback] = useState<string | null>(null);

  useEffect(() => {
    setSearchPhrase(state.config.searchPhrase);
    setRecencyWindow(state.config.recencyWindow);
    setCustomFrom(state.config.customDateRange?.from ?? '');
    setCustomTo(state.config.customDateRange?.to ?? '');
    setProviderPreference(state.config.providerPreference);
  }, [
    state.sessionId,
    state.config.searchPhrase,
    state.config.recencyWindow,
    state.config.customDateRange?.from,
    state.config.customDateRange?.to,
    state.config.providerPreference,
  ]);

  const draftConfig = {
    ...state.config,
    searchPhrase,
    recencyWindow,
    customDateRange:
      recencyWindow === 'custom' && customFrom && customTo
        ? { from: customFrom, to: customTo }
        : null,
    providerPreference,
  };

  const busy = isRunningDiscovery || isAnalysingRun;
  const readiness = evaluateDiscoveryReadiness(draftConfig, state.activeDataset, {
    isRunning: busy,
  });
  const phraseCheck = validateSearchPhraseInput(searchPhrase);
  const activeDataset = state.activeDataset;
  const activeRun = state.activeRun;
  const activeAnalysis =
    state.activeAnalysis && activeRun && state.activeAnalysis.runId === activeRun.runId
      ? state.activeAnalysis
      : null;

  const isLicensedSelected = providerPreference === 'authorised_api';
  const datasetMatchesProvider =
    activeDataset !== null && activeDataset.providerId === providerPreference;

  const executionStatusLabel = busy
    ? isRunningDiscovery
      ? 'Running discovery & extraction...'
      : 'Running semantic AI ranking...'
    : runError
    ? 'Failed'
    : activeRun && activeAnalysis && activeAnalysis.status !== 'failed'
    ? activeRun.status === 'partial'
      ? 'AI analysis complete · Partial coverage'
      : 'AI analysis complete'
    : activeRun && analysisError
    ? 'Extraction complete · AI failed'
    : activeRun
    ? activeRun.status === 'partial'
      ? 'Extraction complete · Partial coverage'
      : 'Extraction complete'
    : readiness.canExecuteDiscovery
    ? 'Ready to run'
    : 'Awaiting valid input';

  const handleApplyExamplePhrase = () => {
    setSearchPhrase(DEFAULT_EVALUATION_PHRASE);
    setRunFeedback(null);
    clearRunError();
  };

  const handleQuickActivateTestDataset = async () => {
    setActivationError(null);
    setActivatingDataset(true);
    try {
      const res = await activateTestDatasetApi();
      hydrateSession(res.session);
      setProviderPreference('labelled_test_dataset');
      setRunFeedback(
        `Loaded "${res.dataset.datasetName}" (${res.dataset.postCount} posts, ${res.dataset.profileCount} profiles).`
      );
    } catch (err) {
      setActivationError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to activate the offline test dataset.'
      );
    } finally {
      setActivatingDataset(false);
    }
  };

  const handleRunDiscovery = async (event: FormEvent) => {
    event.preventDefault();
    setRunFeedback(null);
    setActivationError(null);
    clearRunError();

    if (!readiness.canExecuteDiscovery) return;

    // Persist draft configuration cleanly before execution
    await updateConfig({
      searchPhrase: phraseCheck.normalized,
      recencyWindow,
      customDateRange:
        recencyWindow === 'custom' && customFrom && customTo
          ? { from: customFrom, to: customTo }
          : null,
      providerPreference,
    });

    const outcome = await executeDiscoveryRun({
      searchPhrase: phraseCheck.normalized,
      recencyWindow,
      customDateRange:
        recencyWindow === 'custom' && customFrom && customTo
          ? { from: customFrom, to: customTo }
          : null,
      providerPreference,
      matchingMode,
    });

    if (outcome.ok) {
      const { selectedDiscoveredPosts, resolvedUniqueProfiles } = outcome.run.counts;
      if (selectedDiscoveredPosts === 0) {
        setRunFeedback(
          `Completed discovery for “${outcome.run.searchPhrase}”: 0 eligible posts matched in the selected date window.`
        );
      } else if (outcome.analysis && !outcome.analysisError) {
        setRunFeedback(
          `Completed discovery & semantic ranking for “${outcome.run.searchPhrase}”: ${selectedDiscoveredPosts} posts, ${resolvedUniqueProfiles} resolved profiles, ${outcome.analysis.rankedProfileCount} ranked (${outcome.analysis.highRelevanceCount} high relevance).`
        );
      } else {
        setRunFeedback(
          `Extracted ${selectedDiscoveredPosts} posts and ${resolvedUniqueProfiles} profiles for “${outcome.run.searchPhrase}”. AI ranking did not complete — use Retry AI analysis below.`
        );
      }
    }
  };

  const handleRetryAi = async () => {
    setRunFeedback(null);
    clearRunError();
    const res = await analyseCurrentRun(true);
    if (res.ok) {
      setRunFeedback(
        `AI semantic ranking completed: ${res.analysis.rankedProfileCount} ranked profiles (${res.analysis.highRelevanceCount} high relevance).`
      );
    }
  };

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        title="Discovery"
        description="Search for recent topic discussions, extract commenters, and rank school-ecosystem professionals with local semantic AI."
        action={
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] text-[var(--edx-ink-secondary)] whitespace-nowrap">
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--edx-accent)]" />}
            <span>{executionStatusLabel}</span>
          </span>
        }
      />

      {/* Compact Product Discovery Form */}
      <form
        onSubmit={(e) => void handleRunDiscovery(e)}
        noValidate
        className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] p-5 sm:p-6 space-y-5"
      >
        {/* Row 1: Search Phrase + Prominent One-Click Example */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="discovery-search-phrase"
              className="text-sm font-semibold text-[var(--edx-ink)]"
            >
              Topic search phrase
            </label>
            <button
              type="button"
              onClick={handleApplyExamplePhrase}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[var(--edx-accent)] bg-[var(--edx-accent-surface)]/70 hover:bg-[var(--edx-accent-surface)] border border-[var(--edx-accent)]/25 rounded-[var(--edx-radius-sm)] transition-colors cursor-pointer"
            >
              <span>Try example: {DEFAULT_EVALUATION_PHRASE}</span>
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              id="discovery-search-phrase"
              type="text"
              value={searchPhrase}
              maxLength={MAX_SEARCH_PHRASE_LENGTH}
              onChange={(e) => {
                setSearchPhrase(e.target.value);
                setRunFeedback(null);
                clearRunError();
              }}
              placeholder="e.g., K12 B2B Sales, School procurement, EdTech partnerships"
              aria-invalid={searchPhrase.length > 0 && !phraseCheck.valid}
              aria-describedby="phrase-feedback"
              className={`flex-1 px-3.5 py-2.5 text-base sm:text-sm bg-[var(--edx-canvas)] border rounded-[var(--edx-radius-md)] text-[var(--edx-ink)] placeholder:text-[var(--edx-ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--edx-accent)]/25 ${
                searchPhrase.length > 0 && !phraseCheck.valid
                  ? 'border-[#b91c1c]'
                  : 'border-[var(--edx-border)] focus:border-[var(--edx-accent)]'
              }`}
            />

            <button
              type="submit"
              disabled={!readiness.canExecuteDiscovery}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {busy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isRunningDiscovery ? 'Extracting...' : 'Ranking...'}</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  <span>Run discovery</span>
                </>
              )}
            </button>
          </div>

          <div id="phrase-feedback" className="text-xs">
            {searchPhrase.length > 0 && !phraseCheck.valid ? (
              <p className="text-[#b91c1c] flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{phraseCheck.error}</span>
              </p>
            ) : (
              <p className="text-[var(--edx-ink-muted)]">
                Selects up to 5 eligible recent posts, resolves commenter profiles, and runs local semantic ranking.
              </p>
            )}
          </div>
        </div>

        {/* Row 2: Compact Inline Controls (Time Range, Matching Strategy, Active Source) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-[var(--edx-border)]">
          {/* Time Range */}
          <div className="space-y-1.5">
            <label
              htmlFor="discovery-recency-select"
              className="block text-xs font-semibold text-[var(--edx-ink)]"
            >
              Time range
            </label>
            <select
              id="discovery-recency-select"
              value={recencyWindow}
              onChange={(e) => {
                setRecencyWindow(e.target.value as RecencyWindow);
                setRunFeedback(null);
              }}
              className="w-full px-3 py-2 text-base sm:text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] text-[var(--edx-ink)]"
            >
              {RECENCY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Matching Strategy */}
          <div className="space-y-1.5">
            <label
              htmlFor="discovery-matching-select"
              className="block text-xs font-semibold text-[var(--edx-ink)]"
            >
              Matching strategy
            </label>
            <select
              id="discovery-matching-select"
              value={matchingMode}
              onChange={(e) => {
                setMatchingMode(e.target.value as MatchingMode);
                setRunFeedback(null);
              }}
              className="w-full px-3 py-2 text-base sm:text-xs bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] text-[var(--edx-ink)]"
            >
              <option value="strict_phrase">Strict phrase match (Recommended)</option>
              <option value="related_terms">Related terms expansion</option>
            </select>
          </div>

          {/* Active Data Source */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--edx-ink)]">Active data source</span>
              <Link
                to="/app/data-sources"
                className="text-xs font-medium text-[var(--edx-accent)] hover:underline"
              >
                Manage
              </Link>
            </div>
            {activeDataset && datasetMatchesProvider ? (
              <div className="px-3 py-2 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[var(--edx-ink)] truncate">
                  {activeDataset.datasetName}
                </span>
                <span className="font-data text-[11px] text-[var(--edx-ink-muted)] shrink-0">
                  {activeDataset.postCount} posts
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleQuickActivateTestDataset()}
                  disabled={activatingDataset}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--edx-accent)] bg-[var(--edx-accent-surface)] hover:bg-[var(--edx-accent-surface)]/80 border border-[var(--edx-accent)]/30 rounded-[var(--edx-radius-md)] disabled:opacity-60 cursor-pointer"
                >
                  {activatingDataset ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Database className="w-3.5 h-3.5" />
                  )}
                  <span>{activatingDataset ? 'Loading...' : 'Load test dataset'}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Custom Date Range Inputs (shown immediately when Custom range is chosen) */}
        {recencyWindow === 'custom' && (
          <div className="p-4 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label htmlFor="custom-from-date" className="block text-xs font-medium text-[var(--edx-ink)]">
                Start date
              </label>
              <input
                id="custom-from-date"
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="w-full px-3 py-2 text-base sm:text-xs bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="custom-to-date" className="block text-xs font-medium text-[var(--edx-ink)]">
                End date
              </label>
              <input
                id="custom-to-date"
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="w-full px-3 py-2 text-base sm:text-xs bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-sm)] text-[var(--edx-ink)]"
              />
            </div>
            {readiness.recencyError && (
              <p className="sm:col-span-2 text-xs text-[#b91c1c] flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{readiness.recencyError}</span>
              </p>
            )}
          </div>
        )}

        {/* Readiness Hint if Action is Currently Blocked */}
        {!readiness.canExecuteDiscovery && !busy && (
          <div className="px-3.5 py-2.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] flex items-start gap-2 text-xs text-[var(--edx-ink-secondary)]">
            <Info className="w-4 h-4 text-[var(--edx-ink-muted)] shrink-0 mt-0.5" />
            <span>{readiness.gateReason}</span>
          </div>
        )}

        {/* Collapsible Advanced Options & Provider Selection */}
        <details className="pt-2 border-t border-[var(--edx-border)]">
          <summary className="cursor-pointer text-xs font-medium text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)] inline-flex items-center gap-1.5 select-none">
            <ChevronDown className="w-3.5 h-3.5" />
            <span>Advanced options &amp; provider settings</span>
          </summary>

          <div className="mt-4 space-y-4">
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-[var(--edx-ink)]">
                Data-source provider preference
              </legend>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {PROVIDER_SPECS.map((provider) => {
                  const selected = providerPreference === provider.id;
                  const isActiveProvider = activeDataset?.providerId === provider.id;
                  return (
                    <label
                      key={provider.id}
                      className={`p-3.5 border rounded-[var(--edx-radius-md)] cursor-pointer transition-colors space-y-1.5 block ${
                        selected
                          ? 'bg-[var(--edx-accent-surface)]/45 border-[var(--edx-accent)]'
                          : 'bg-[var(--edx-canvas)] border-[var(--edx-border)] hover:bg-[var(--edx-surface)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--edx-ink)]">
                          <input
                            type="radio"
                            name="providerPreference"
                            value={provider.id}
                            checked={selected}
                            onChange={() => setProviderPreference(provider.id)}
                            className="accent-[var(--edx-accent)]"
                          />
                          <span>{provider.name}</span>
                        </span>
                        {isActiveProvider && (
                          <span className="text-[11px] font-semibold text-[var(--edx-accent)]">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--edx-ink-secondary)] leading-relaxed">
                        {provider.accessApproach}
                      </p>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {isLicensedSelected && (
              <div className="p-3 bg-[#fffbeb] border border-[#fde68a] rounded-[var(--edx-radius-md)] text-xs text-[#92400e] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Licensed or official API integration is not configured on this instance. EDXSO never falls back silently to synthetic data.
                </span>
              </div>
            )}

            {modelInfo && (
              <div className="p-3 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--edx-ink-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-[var(--edx-accent)]" />
                  <span>
                    Local semantic engine: <strong className="text-[var(--edx-ink)]">{modelInfo.modelId}</strong> ({modelInfo.embeddingDimension}-dim, {modelInfo.rankingConfigVersion})
                  </span>
                </span>
                <span className="font-data text-[var(--edx-ink-muted)]">
                  Status: {modelInfo.readiness}
                </span>
              </div>
            )}
          </div>
        </details>
      </form>

      {/* Feedback & Error Notices */}
      {activationError && (
        <div
          role="alert"
          className="p-3.5 bg-[#fef2f2] border border-[#fecaca] rounded-[var(--edx-radius-md)] flex items-start gap-2.5 text-xs text-[#991b1b]"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{activationError}</span>
        </div>
      )}

      {runFeedback && (
        <div
          role="status"
          className="p-3.5 bg-[var(--edx-accent-surface)] border border-[var(--edx-accent)]/30 rounded-[var(--edx-radius-md)] flex items-start gap-2.5 text-xs text-[var(--edx-ink)]"
        >
          <CheckCircle2 className="w-4 h-4 text-[var(--edx-accent)] shrink-0 mt-0.5" />
          <span>{runFeedback}</span>
        </div>
      )}

      {runError && (
        <div
          role="alert"
          className="p-3.5 bg-[#fef2f2] border border-[#fecaca] rounded-[var(--edx-radius-md)] flex items-start gap-2.5 text-xs text-[#991b1b]"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{runError}</span>
        </div>
      )}

      {analysisError && activeRun && (
        <div
          role="alert"
          className="p-3.5 bg-[#fffbeb] border border-[#fde68a] rounded-[var(--edx-radius-md)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#92400e]"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Extraction succeeded ({activeRun.selectedDiscoveredPosts} posts,{' '}
              {activeRun.resolvedUniqueProfiles} profiles), but AI analysis failed: {analysisError}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleRetryAi()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#92400e] bg-white border border-[#fcd34d] rounded-[var(--edx-radius-sm)] cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry AI analysis</span>
          </button>
        </div>
      )}

      {/* Completed Run Summary */}
      {activeRun && (
        <section
          aria-label="Latest discovery run results"
          className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden"
        >
          <div className="px-5 py-3.5 bg-[var(--edx-surface-subtle)] border-b border-[var(--edx-border)] flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <h2 className="font-display text-sm font-bold text-[var(--edx-ink)]">
                Results for “{activeRun.searchPhrase}”
              </h2>
              <p className="text-xs text-[var(--edx-ink-secondary)]">
                {activeRun.coverageDisclosure}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeRun.resolvedUniqueProfiles > 0 && !activeAnalysis && (
                <button
                  type="button"
                  onClick={() => void handleRetryAi()}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] cursor-pointer"
                >
                  <Cpu className="w-3.5 h-3.5" />
                  <span>Run AI ranking</span>
                </button>
              )}
              <Link
                to="/app/people"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] whitespace-nowrap"
              >
                <span>Inspect ranked people</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          <div className="p-5 space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]">
                <p className="text-xs text-[var(--edx-ink-muted)]">Selected posts</p>
                <p className="font-data text-lg font-bold text-[var(--edx-ink)] mt-0.5">
                  {activeRun.selectedDiscoveredPosts} / {activeRun.targetPostCount}
                </p>
                <p className="text-[11px] text-[var(--edx-ink-secondary)] mt-0.5">
                  {activeRun.eligibleMatchingPosts} eligible matches
                </p>
              </div>
              <div className="p-3.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]">
                <p className="text-xs text-[var(--edx-ink-muted)]">Extracted comments</p>
                <p className="font-data text-lg font-bold text-[var(--edx-ink)] mt-0.5">
                  {activeRun.retrievedCommentEvents}
                </p>
                <p className="text-[11px] text-[var(--edx-ink-secondary)] mt-0.5">
                  {activeRun.relationshipCount} post–profile links
                </p>
              </div>
              <div className="p-3.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]">
                <p className="text-xs text-[var(--edx-ink-muted)]">Unique profiles</p>
                <p className="font-data text-lg font-bold text-[var(--edx-ink)] mt-0.5">
                  {activeRun.resolvedUniqueProfiles}
                </p>
                <p className="text-[11px] text-[var(--edx-ink-secondary)] mt-0.5">
                  {activeRun.identityMergeCount} merged · {activeRun.unresolvedCommenterRecords} unresolved
                </p>
              </div>
              <div className="p-3.5 bg-[var(--edx-canvas)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]">
                <p className="text-xs text-[var(--edx-ink-muted)]">Ranked profiles</p>
                <p className="font-data text-lg font-bold text-[var(--edx-accent)] mt-0.5">
                  {activeAnalysis ? activeAnalysis.rankedProfileCount : '—'}
                </p>
                <p className="text-[11px] text-[var(--edx-ink-secondary)] mt-0.5">
                  {activeAnalysis
                    ? `${activeAnalysis.highRelevanceCount} high · ${activeAnalysis.insufficientEvidenceCount} insufficient context`
                    : 'Awaiting AI analysis'}
                </p>
              </div>
            </div>

            {runData.run && runData.run.warnings.length > 0 && (
              <div className="p-3 bg-[#fffbeb] border border-[#fde68a] rounded-[var(--edx-radius-md)] text-xs text-[#92400e] space-y-1">
                {runData.run.warnings.map((w, idx) => (
                  <p key={idx}>{w}</p>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Link
                to="/app/posts"
                className="px-3 py-1.5 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-canvas)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]"
              >
                Discovered Posts ({activeRun.selectedDiscoveredPosts})
              </Link>
              <Link
                to="/app/network"
                className="px-3 py-1.5 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-canvas)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]"
              >
                Relationship Network
              </Link>
              <Link
                to="/app/analytics"
                className="px-3 py-1.5 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-canvas)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]"
              >
                Analytics
              </Link>
              <Link
                to="/app/exports"
                className="px-3 py-1.5 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-canvas)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)]"
              >
                Export CSV / JSON
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Collapsible Pipeline Execution Trace */}
      <details
        open={Boolean(activeRun)}
        className="bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-lg)] overflow-hidden"
      >
        <summary className="px-5 py-3.5 bg-[var(--edx-surface-subtle)] cursor-pointer text-xs font-semibold text-[var(--edx-ink)] flex items-center justify-between select-none">
          <span>Pipeline stage execution trace</span>
          <span className="text-[11px] font-normal text-[var(--edx-ink-muted)]">
            {activeRun ? `Run ${activeRun.runId.slice(0, 8)}` : '6 stages'}
          </span>
        </summary>
        <div className="border-t border-[var(--edx-border)]">
          <PipelineStepper stages={state.stages} detailed />
        </div>
      </details>
    </div>
  );
}

export default DiscoveryPage;
