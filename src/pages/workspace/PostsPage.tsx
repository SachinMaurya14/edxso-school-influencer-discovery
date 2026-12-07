import { Link, useSearchParams } from 'react-router-dom';
import { WorkspacePageHeader } from '../../components/workspace/WorkspacePageHeader.tsx';
import { PostsTable } from '../../features/posts/PostsTable.tsx';
import { useWorkspaceSession } from '../../features/session/SessionContext.tsx';

export function PostsPage() {
  const { state, runData, isLoadingRunData } = useWorkspaceSession();
  const [searchParams] = useSearchParams();
  const focusedPostId = searchParams.get('postId');
  const activeRun = state.activeRun;

  return (
    <div className="space-y-6">
      <WorkspacePageHeader
        title="Discovered posts"
        description={
          activeRun
            ? `Showing ${activeRun.selectedDiscoveredPosts} selected post${activeRun.selectedDiscoveredPosts === 1 ? '' : 's'} for “${activeRun.searchPhrase}” (${activeRun.isSynthetic ? 'Synthetic fixture' : 'User-supplied import'}).`
            : 'Inspect up to five topic-specific posts retrieved from authorised sources, including match evidence, comment retrieval completeness, and associated profile AI summaries.'
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            {activeRun && (
              <Link
                to="/app/people"
                className="inline-flex items-center justify-center px-3.5 py-2 text-xs font-medium text-[var(--edx-ink)] bg-[var(--edx-surface)] hover:bg-[var(--edx-surface-subtle)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] whitespace-nowrap"
              >
                Open People Explorer
              </Link>
            )}
            <Link
              to="/app/discovery"
              className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] whitespace-nowrap"
            >
              {activeRun ? 'New Discovery' : 'Configure Discovery'}
            </Link>
          </div>
        }
      />

      {activeRun && (
        <div className="px-4 py-3 bg-[var(--edx-surface)] border border-[var(--edx-border)] rounded-[var(--edx-radius-md)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--edx-ink-secondary)]">
          <span>
            <strong className="text-[var(--edx-ink)]">Coverage summary:</strong>{' '}
            {activeRun.coverageDisclosure} (Associated profile AI summaries reflect scored commenters only — posts are not assigned artificial post-level AI scores.)
          </span>
          <span className="font-data text-[11px] text-[var(--edx-ink-muted)]">
            Clock: {activeRun.referenceClockLabel}
          </span>
        </div>
      )}

      <PostsTable
        posts={runData.posts}
        comments={runData.comments}
        profiles={runData.profiles}
        profileAnalysesById={runData.profileAnalysesById}
        postAiSummaries={runData.postAiSummaries}
        focusedPostId={focusedPostId}
        hasCompletedRun={Boolean(activeRun)}
        searchPhrase={activeRun?.searchPhrase ?? null}
        loading={isLoadingRunData}
      />
    </div>
  );
}

export default PostsPage;
