import type { ReviewDecisionStatus } from '../../../shared/schemas.ts';

export type ExplorerSortKey =
  | 'rank_asc'
  | 'score_desc'
  | 'score_asc'
  | 'confidence_desc'
  | 'confidence_asc'
  | 'name_asc'
  | 'name_desc'
  | 'org_asc'
  | 'org_desc'
  | 'posts_desc'
  | 'posts_asc'
  | 'comments_desc'
  | 'comments_asc';

export interface PeopleExplorerFilters {
  q: string;
  category: string;
  includeSecondary: boolean;
  band: string;
  minScore: string;
  maxScore: string;
  confidence: string;
  minConfidence: string;
  maxConfidence: string;
  postId: string;
  hasProfileUrl: 'all' | 'yes' | 'no';
  missingContext: 'all' | 'missing' | 'complete';
  hasConflicts: boolean;
  manualReviewOnly: boolean;
  insufficientOnly: boolean;
  shortlistedOnly: boolean;
  rankedState: 'all' | 'ranked' | 'unranked';
  reviewStatus: 'all' | ReviewDecisionStatus;
  sort: ExplorerSortKey;
  page: number;
  pageSize: 10 | 25 | 50;
}

export function createDefaultPeopleFilters(hasAnalysis: boolean = true): PeopleExplorerFilters {
  return {
    q: '',
    category: 'all',
    includeSecondary: false,
    band: 'all',
    minScore: '',
    maxScore: '',
    confidence: 'all',
    minConfidence: '',
    maxConfidence: '',
    postId: 'all',
    hasProfileUrl: 'all',
    missingContext: 'all',
    hasConflicts: false,
    manualReviewOnly: false,
    insufficientOnly: false,
    shortlistedOnly: false,
    rankedState: 'all',
    reviewStatus: 'all',
    sort: hasAnalysis ? 'rank_asc' : 'name_asc',
    page: 1,
    pageSize: 10,
  };
}

export const REVIEW_STATUS_META: Record<
  ReviewDecisionStatus,
  { label: string; shortLabel: string; toneClass: string }
> = {
  not_reviewed: {
    label: 'Not reviewed',
    shortLabel: 'Unreviewed',
    toneClass: 'text-[var(--edx-ink-muted)]',
  },
  relevant_for_review: {
    label: 'Relevant for review',
    shortLabel: 'Relevant',
    toneClass: 'text-[var(--edx-accent)]',
  },
  needs_evidence: {
    label: 'Needs more evidence',
    shortLabel: 'Needs evidence',
    toneClass: 'text-[#b45309]',
  },
  not_shortlisted: {
    label: 'Not shortlisted',
    shortLabel: 'Not shortlisted',
    toneClass: 'text-[#64748b]',
  },
};

export function isLiveExternalProfileUrl(url: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host.endsWith('.invalid') ||
      host.endsWith('.example') ||
      host === 'example.com' ||
      host === 'localhost' ||
      host === '127.0.0.1'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
