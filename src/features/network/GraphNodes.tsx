import { memo } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { AlertTriangle, Bookmark, FileText, Users } from 'lucide-react';
import type {
  NetworkPostNode,
  NetworkProfileNode,
  NetworkUnresolvedNode,
} from '../../../shared/intelligenceSchemas.ts';

export type PostFlowNodeData = {
  record: NetworkPostNode;
  highlighted: boolean;
  dimmed: boolean;
};

export type ProfileFlowNodeData = {
  record: NetworkProfileNode;
  highlighted: boolean;
  dimmed: boolean;
};

export type UnresolvedFlowNodeData = {
  record: NetworkUnresolvedNode;
  highlighted: boolean;
  dimmed: boolean;
};

export type PostFlowNode = Node<PostFlowNodeData, 'post'>;
export type ProfileFlowNode = Node<ProfileFlowNodeData, 'profile'>;
export type UnresolvedFlowNode = Node<UnresolvedFlowNodeData, 'unresolved_group'>;

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function getCompletenessTone(status: NetworkPostNode['commentCompleteness']): string {
  switch (status) {
    case 'complete':
      return 'text-[#0F766E]';
    case 'partial':
      return 'text-[#92400E]';
    case 'unavailable':
      return 'text-[#991B1B]';
    default:
      return 'text-[#475569]';
  }
}

function getCompletenessLabel(status: NetworkPostNode['commentCompleteness']): string {
  switch (status) {
    case 'complete':
      return 'Complete';
    case 'partial':
      return 'Partial';
    case 'unavailable':
      return 'Unavailable';
    default:
      return 'Unknown total';
  }
}

function getBandAccent(band: NetworkProfileNode['relevanceBand']): {
  bar: string;
  text: string;
  label: string;
} {
  switch (band) {
    case 'high':
      return { bar: 'bg-[#0F766E]', text: 'text-[#0F766E]', label: 'High' };
    case 'moderate':
      return { bar: 'bg-[#334155]', text: 'text-[#334155]', label: 'Moderate' };
    case 'low':
      return { bar: 'bg-[#94A3B8]', text: 'text-[#475569]', label: 'Low' };
    case 'insufficient_evidence':
      return { bar: 'bg-[#CBD5E1]', text: 'text-[#64748B]', label: 'Insufficient' };
    case 'analysis_failed':
      return { bar: 'bg-[#DC2626]', text: 'text-[#991B1B]', label: 'Failed' };
    default:
      return { bar: 'bg-[#CBD5E1]', text: 'text-[#64748B]', label: 'Unranked' };
  }
}

export const PostGraphNode = memo(function PostGraphNode({
  data,
  selected,
}: NodeProps<PostFlowNode>) {
  const { record, highlighted, dimmed } = data;
  const completenessClass = getCompletenessTone(record.commentCompleteness);

  return (
    <div
      className={`w-[268px] rounded-[var(--edx-radius-md)] border bg-[var(--edx-surface)] transition-opacity ${
        selected
          ? 'border-[#0F766E] ring-2 ring-[#0F766E]/20 shadow-sm'
          : highlighted
          ? 'border-[#0F766E]/70 shadow-xs'
          : 'border-[var(--edx-border)]'
      } ${dimmed ? 'opacity-30' : 'opacity-100'}`}
    >
      <div className="px-3 py-2 border-b border-[var(--edx-border)] bg-[var(--edx-surface-subtle)] flex items-center justify-between gap-2 rounded-t-[var(--edx-radius-md)]">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--edx-ink)]">
          <FileText className="w-3.5 h-3.5 text-[#0F766E]" />
          <span className="font-data tabular-nums">Post #{record.retrievalOrder}</span>
        </span>
        <span className={`text-[11px] font-medium ${completenessClass}`}>
          {getCompletenessLabel(record.commentCompleteness)}
        </span>
      </div>

      <div className="p-3 space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-xs font-semibold text-[var(--edx-ink)] truncate">
            {record.authorName}
          </p>
          <span className="text-[10px] font-data tabular-nums text-[var(--edx-ink-muted)] shrink-0">
            {formatShortDate(record.publishedAt)}
          </span>
        </div>

        <p className="text-[11px] text-[var(--edx-ink-secondary)] leading-snug line-clamp-2">
          {record.contentSnippet}
        </p>

        <div className="pt-1.5 border-t border-[var(--edx-border)] flex items-center justify-between text-[11px] font-data tabular-nums text-[var(--edx-ink-secondary)]">
          <span>
            <strong className="text-[var(--edx-ink)]">{record.uniqueResolvedCommenterCount}</strong>{' '}
            profiles
          </span>
          <span>
            <strong className="text-[var(--edx-ink)]">{record.retrievedCommentCount}</strong>
            {record.knownCommentTotal !== null ? `/${record.knownCommentTotal}` : ''} comments
          </span>
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!w-2.5 !h-2.5 !bg-[#0F766E] !border-2 !border-white"
      />
    </div>
  );
});

export const ProfileGraphNode = memo(function ProfileGraphNode({
  data,
  selected,
}: NodeProps<ProfileFlowNode>) {
  const { record, highlighted, dimmed } = data;
  const band = getBandAccent(record.relevanceBand);
  const isRanked = record.relevanceScore !== null && record.rank !== null;
  const isMultiPost = record.distinctPostCount > 1;

  return (
    <div
      className={`w-[244px] rounded-[var(--edx-radius-md)] border transition-opacity overflow-hidden ${
        isRanked ? 'bg-[var(--edx-surface)]' : 'bg-[#F8FAFC] border-dashed'
      } ${
        selected
          ? 'border-[#0F766E] ring-2 ring-[#0F766E]/20 shadow-sm'
          : highlighted
          ? 'border-[#0F766E]/70 shadow-xs'
          : isMultiPost
          ? 'border-[#0F766E]/45'
          : 'border-[var(--edx-border)]'
      } ${dimmed ? 'opacity-25' : 'opacity-100'}`}
    >
      <div className={`h-1 w-full ${band.bar}`} />

      <div className="px-3 py-2.5 space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-7 h-7 rounded-[var(--edx-radius-sm)] flex items-center justify-center text-[11px] font-semibold font-data shrink-0 ${
                isRanked
                  ? 'bg-[#E7F3F0] text-[#0F766E]'
                  : 'bg-[#E2E8F0] text-[#475569]'
              }`}
            >
              {record.initials}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--edx-ink)] truncate">
                {record.name}
              </p>
              <p className="text-[11px] text-[var(--edx-ink-secondary)] truncate">
                {record.currentRole ?? 'Role unavailable'}
              </p>
            </div>
          </div>

          <div className="text-right shrink-0">
            {isRanked ? (
              <div className="font-data tabular-nums leading-none">
                <span className={`text-sm font-bold ${band.text}`}>
                  {record.relevanceScore}
                </span>
                <span className="block text-[10px] text-[var(--edx-ink-muted)] mt-0.5">
                  #{record.rank}
                </span>
              </div>
            ) : (
              <span className="text-[10px] font-medium text-[var(--edx-ink-muted)]">
                Unranked
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--edx-border)] text-[10px] text-[var(--edx-ink-secondary)]">
          <span className="truncate">
            {record.primaryCategoryLabel ?? 'No AI category'}
          </span>
          <span className="inline-flex items-center gap-1.5 font-data tabular-nums shrink-0">
            {record.isShortlisted && (
              <Bookmark
                className="w-3 h-3 text-[#0F766E] fill-[#0F766E]"
                aria-label="Shortlisted"
              />
            )}
            <span className={isMultiPost ? 'text-[#0F766E] font-semibold' : ''}>
              {record.distinctPostCount}p · {record.commentCount}c
            </span>
          </span>
        </div>
      </div>

      <Handle
        type="target"
        position={Position.Left}
        className="!w-2 !h-2 !bg-[#475569] !border-2 !border-white"
      />
    </div>
  );
});

export const UnresolvedGroupNode = memo(function UnresolvedGroupNode({
  data,
  selected,
}: NodeProps<UnresolvedFlowNode>) {
  const { record, highlighted, dimmed } = data;

  return (
    <div
      className={`w-[244px] rounded-[var(--edx-radius-md)] border border-dashed bg-[#FFFBEB] transition-opacity ${
        selected
          ? 'border-[#B45309] ring-2 ring-[#B45309]/20'
          : highlighted
          ? 'border-[#B45309]/70'
          : 'border-[#F59E0B]/60'
      } ${dimmed ? 'opacity-25' : 'opacity-100'}`}
    >
      <div className="px-3 py-2.5 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#92400E]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Unresolved Commenters
          </span>
          <span className="font-data tabular-nums text-xs font-semibold text-[#92400E]">
            {record.unresolvedCommentCount}
          </span>
        </div>
        <p className="text-[11px] text-[#92400E]/90 leading-snug">
          Insufficient profile identity fields; kept unmerged rather than fabricated.
        </p>
        <div className="pt-1 flex items-center gap-1 text-[10px] font-data text-[#92400E]/80">
          <Users className="w-3 h-3" />
          <span>{record.commentIds.length} source comment event(s)</span>
        </div>
      </div>

      <Handle
        type="target"
        position={Position.Left}
        className="!w-2 !h-2 !bg-[#B45309] !border-2 !border-white"
      />
    </div>
  );
});
