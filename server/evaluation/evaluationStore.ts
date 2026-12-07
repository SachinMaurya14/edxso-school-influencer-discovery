import fs from 'node:fs';
import path from 'node:path';
import {
  CompleteEvaluationReportSchema,
  type CompleteEvaluationReport,
} from '../../shared/evaluationSchemas.ts';
import type { AiModelRegistry } from '../ai/modelRegistry.ts';
import {
  ALLOWED_EVALUATION_ARTIFACTS,
  EVALUATION_ARTIFACT_SPECS,
  runCompleteEvaluation,
} from './evaluationRunner.ts';
import { EVALUATION_REPORTS_DIR } from './types.ts';

export interface EvaluationServiceStatus {
  state: 'idle' | 'running' | 'ready' | 'error';
  hasResults: boolean;
  isRunning: boolean;
  lastRunId: string | null;
  lastExecutedAt: string | null;
  partitionEvaluated: 'heldout' | 'development' | null;
  lastError: string | null;
  availableArtifacts: typeof EVALUATION_ARTIFACT_SPECS;
}

/**
 * Bounded, single-flight server service managing evaluation execution, persisted
 * report loading, and safe allowlisted artifact reads under reports/evaluation/.
 */
export class EvaluationService {
  private readonly modelRegistry: AiModelRegistry;
  private readonly reportsDir: string;
  private latestReport: CompleteEvaluationReport | null = null;
  private activeRunPromise: Promise<CompleteEvaluationReport> | null = null;
  private lastError: string | null = null;

  constructor(modelRegistry: AiModelRegistry, reportsDir: string = EVALUATION_REPORTS_DIR) {
    this.modelRegistry = modelRegistry;
    this.reportsDir = path.resolve(reportsDir);
    this.loadPersistedReportIfAvailable();
  }

  private loadPersistedReportIfAvailable(): void {
    const filePath = path.join(this.reportsDir, 'evaluation-results.json');
    if (!fs.existsSync(filePath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const validated = CompleteEvaluationReportSchema.safeParse(parsed);
      if (validated.success) {
        this.latestReport = validated.data;
      }
    } catch {
      // Ignore corrupt/unreadable persisted file; user or CLI can regenerate cleanly
    }
  }

  getStatus(): EvaluationServiceStatus {
    return {
      state: this.activeRunPromise
        ? 'running'
        : this.latestReport
        ? 'ready'
        : this.lastError
        ? 'error'
        : 'idle',
      hasResults: this.latestReport !== null,
      isRunning: this.activeRunPromise !== null,
      lastRunId: this.latestReport?.evaluationRunId ?? null,
      lastExecutedAt: this.latestReport?.executedAt ?? null,
      partitionEvaluated: this.latestReport?.partitionEvaluated ?? null,
      lastError: this.lastError,
      availableArtifacts: EVALUATION_ARTIFACT_SPECS,
    };
  }

  getLatestReport(): CompleteEvaluationReport | null {
    if (!this.latestReport) {
      this.loadPersistedReportIfAvailable();
    }
    return this.latestReport;
  }

  async runEvaluation(partition: 'heldout' | 'development' = 'heldout'): Promise<{
    report: CompleteEvaluationReport;
    reusedInFlight: boolean;
  }> {
    if (this.activeRunPromise) {
      const report = await this.activeRunPromise;
      return { report, reusedInFlight: true };
    }

    this.lastError = null;
    const promise = runCompleteEvaluation({
      partition,
      modelRegistry: this.modelRegistry,
      reportsDir: this.reportsDir,
      writeArtifacts: true,
    })
      .then((report) => {
        this.latestReport = report;
        return report;
      })
      .catch((err: unknown) => {
        this.lastError = err instanceof Error ? err.message : 'Evaluation execution failed.';
        throw err;
      })
      .finally(() => {
        this.activeRunPromise = null;
      });

    this.activeRunPromise = promise;
    const report = await promise;
    return { report, reusedInFlight: false };
  }

  /**
   * Safely resolves an allowlisted evaluation artifact path inside reportsDir.
   * Rejects any path traversal, unknown filename, or missing file.
   */
  readArtifact(artifactName: string): {
    fileName: string;
    contentType: string;
    content: Buffer;
  } | null {
    if (!ALLOWED_EVALUATION_ARTIFACTS.has(artifactName)) {
      return null;
    }

    const resolvedPath = path.resolve(this.reportsDir, artifactName);
    const relative = path.relative(this.reportsDir, resolvedPath);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      return null;
    }

    if (!fs.existsSync(resolvedPath)) {
      return null;
    }

    const content = fs.readFileSync(resolvedPath);
    const contentType = artifactName.endsWith('.csv')
      ? 'text/csv; charset=utf-8'
      : 'application/json; charset=utf-8';

    return {
      fileName: artifactName,
      contentType,
      content,
    };
  }
}
