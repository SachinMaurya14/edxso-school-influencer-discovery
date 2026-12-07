import type { ModelRuntimeInfo } from '../../../shared/aiSchemas';
import type { CompleteEvaluationReport } from '../../../shared/evaluationSchemas';

export interface EvaluationStatusPayload {
  status: {
    state: 'idle' | 'running' | 'ready' | 'error';
    hasResults: boolean;
    isRunning: boolean;
    lastRunId: string | null;
    lastExecutedAt: string | null;
    partitionEvaluated: 'heldout' | 'development' | null;
    lastError: string | null;
    availableArtifacts: Array<{
      name: string;
      format: 'json' | 'csv';
      description: string;
    }>;
  };
  model: ModelRuntimeInfo;
}

export interface EvaluationResultsPayload {
  report: CompleteEvaluationReport;
  status: EvaluationStatusPayload['status'];
  reusedInFlight?: boolean;
}

export async function fetchEvaluationStatus(): Promise<EvaluationStatusPayload> {
  const res = await fetch('/api/evaluation/status', {
    credentials: 'include',
    headers: { 'X-Requested-With': 'EDXSO-Workspace' },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch evaluation status (${res.status}).`);
  }
  return (await res.json()) as EvaluationStatusPayload;
}

export async function fetchEvaluationResults(): Promise<EvaluationResultsPayload | null> {
  const res = await fetch('/api/evaluation/results', {
    credentials: 'include',
    headers: { 'X-Requested-With': 'EDXSO-Workspace' },
  });
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(
      (body as { error?: string }).error || `Failed to load evaluation results (${res.status}).`
    );
  }
  return (await res.json()) as EvaluationResultsPayload;
}

export async function triggerEvaluationRun(
  partition: 'heldout' | 'development' = 'heldout'
): Promise<EvaluationResultsPayload> {
  const res = await fetch('/api/evaluation/run', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'EDXSO-Workspace',
    },
    body: JSON.stringify({ partition }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      (body as { error?: string }).error || `Evaluation run failed (${res.status}).`
    );
  }
  return body as EvaluationResultsPayload;
}

export async function downloadEvaluationArtifact(artifactName: string): Promise<void> {
  const res = await fetch(`/api/evaluation/reports/${encodeURIComponent(artifactName)}`, {
    credentials: 'include',
    headers: { 'X-Requested-With': 'EDXSO-Workspace' },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(
      (body as { error?: string }).error || `Failed to download ${artifactName} (${res.status}).`
    );
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = artifactName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
