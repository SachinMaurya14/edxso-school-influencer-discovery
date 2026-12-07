import type {
  DiscoverySessionSnapshot,
  PipelineStageId,
} from '../../shared/schemas.ts';

export interface PipelineStageDefinition {
  id: PipelineStageId;
  stepNumber: string;
  label: string;
  summary: string;
}

export const PIPELINE_STAGES: PipelineStageDefinition[] = [
  {
    id: 'phrase_input',
    stepNumber: '01',
    label: 'Phrase Input',
    summary: 'Start from a topic phrase such as "K12 B2B Sales".',
  },
  {
    id: 'post_discovery',
    stepNumber: '02',
    label: 'Post Discovery',
    summary: 'Retrieve up to 5 eligible recent posts from an authorised source.',
  },
  {
    id: 'commenter_extraction',
    stepNumber: '03',
    label: 'Commenter Extraction',
    summary: 'Extract available commenter records and deduplicate across posts.',
  },
  {
    id: 'ai_analysis',
    stepNumber: '04',
    label: 'AI Analysis',
    summary: 'Evaluate semantic alignment and school ecosystem context.',
  },
  {
    id: 'ranking',
    stepNumber: '05',
    label: 'Ranking',
    summary: 'Combine relevance, evidence confidence, and source traceability.',
  },
  {
    id: 'results',
    stepNumber: '06',
    label: 'Results',
    summary: 'Inspect ranked profiles, explanations, and export CSV/JSON.',
  },
];

export interface PlannedRouteDefinition {
  path: string;
  label: string;
  phase: string;
}

export const PLANNED_ROUTES: PlannedRouteDefinition[] = [
  { path: '/', label: 'Landing Page', phase: 'Phase 02' },
  { path: '/app', label: 'Workspace Overview', phase: 'Phase 03' },
  { path: '/app/discovery', label: 'Discovery Pipeline', phase: 'Phase 05' },
  { path: '/app/posts', label: 'Discovered Posts', phase: 'Phase 05' },
  { path: '/app/people', label: 'Ranked People Explorer', phase: 'Phase 07' },
  { path: '/app/network', label: 'Post-to-Commenter Network', phase: 'Phase 08' },
  { path: '/app/analytics', label: 'Discovery Analytics', phase: 'Phase 08' },
  { path: '/app/shortlist', label: 'Selected Profiles', phase: 'Phase 08' },
  { path: '/app/exports', label: 'CSV & JSON Export', phase: 'Phase 08' },
  { path: '/app/data-sources', label: 'Data Source Management', phase: 'Phase 04' },
  { path: '/app/evaluation', label: 'AI Evaluation & Benchmarks', phase: 'Phase 09' },
];

/**
 * Clearly labelled illustrative sample dataset for the landing page preview.
 * Represents the "K12 B2B Sales" example phrase using explicit placeholder archetypes.
 * Never represents real LinkedIn profiles or live discovery results.
 */
export const ILLUSTRATIVE_K12_SAMPLE: DiscoverySessionSnapshot = {
    sessionId: 'illustrative-landing-sample',
    searchPhrase: 'K12 B2B Sales',
    dataNotice:
      'Illustrative sample records for preview only. Run live discovery inside the workspace.',
    activeStage: 'results',
    posts: [
      {
        id: 'post-01',
        postUrl: 'https://example.invalid/illustrative-post/01',
        author: 'Illustrative Author A · Independent K-12 Procurement Advisor',
        publicationDate: '2026-11-18',
        contentSnippet:
          'District technology renewals increasingly hinge on implementation governance and teacher onboarding evidence rather than feature checklists.',
        sourceInfo: {
          sourceType: 'synthetic_test',
          providerLabel: 'Illustrative Sample Dataset',
          isIllustrativeSample: true,
          retrievedAt: '2026-12-01T09:00:00Z',
        },
        commentCompleteness: 'partial',
        extractedCommentCount: 14,
      },
      {
        id: 'post-02',
        postUrl: 'https://example.invalid/illustrative-post/02',
        author: 'Illustrative Author B · Former Secondary Principal & Trust Advisor',
        publicationDate: '2026-11-14',
        contentSnippet:
          'When multi-school trusts evaluate external curriculum vendors, headteachers look first for peer references from comparable school cohorts.',
        sourceInfo: {
          sourceType: 'synthetic_test',
          providerLabel: 'Illustrative Sample Dataset',
          isIllustrativeSample: true,
          retrievedAt: '2026-12-01T09:00:00Z',
        },
        commentCompleteness: 'complete',
        extractedCommentCount: 19,
      },
      {
        id: 'post-03',
        postUrl: 'https://example.invalid/illustrative-post/03',
        author: 'Illustrative Author C · K-12 Commercial Strategy Lead',
        publicationDate: '2026-11-10',
        contentSnippet:
          'Moving from single-school pilots to district-wide agreements requires aligning academic leads, finance directors, and governing trustees.',
        sourceInfo: {
          sourceType: 'synthetic_test',
          providerLabel: 'Illustrative Sample Dataset',
          isIllustrativeSample: true,
          retrievedAt: '2026-12-01T09:00:00Z',
        },
        commentCompleteness: 'partial',
        extractedCommentCount: 11,
      },
      {
        id: 'post-04',
        postUrl: 'https://example.invalid/illustrative-post/04',
        author: 'Illustrative Author D · Multi-Campus School Operations Director',
        publicationDate: '2026-11-05',
        contentSnippet:
          'Procurement windows for K-12 academic software are compressing ahead of spring budget reviews across independent school networks.',
        sourceInfo: {
          sourceType: 'synthetic_test',
          providerLabel: 'Illustrative Sample Dataset',
          isIllustrativeSample: true,
          retrievedAt: '2026-12-01T09:00:00Z',
        },
        commentCompleteness: 'complete',
        extractedCommentCount: 8,
      },
      {
        id: 'post-05',
        postUrl: 'https://example.invalid/illustrative-post/05',
        author: 'Illustrative Author E · Education Venture Advisor',
        publicationDate: '2026-11-01',
        contentSnippet:
          'Advisory partnerships with former superintendents help education founders avoid misaligned district outreach during Q1 budget planning.',
        sourceInfo: {
          sourceType: 'synthetic_test',
          providerLabel: 'Illustrative Sample Dataset',
          isIllustrativeSample: true,
          retrievedAt: '2026-12-01T09:00:00Z',
        },
        commentCompleteness: 'unavailable',
        extractedCommentCount: 0,
      },
    ],
    profiles: [
      {
        id: 'profile-01',
        name: 'Illustrative Profile #01',
        profileUrl: 'https://example.invalid/illustrative-profile/01',
        currentRole: 'Principal K-12 Commercial & District Advisor',
        organisation: 'Sample School Strategy Practice',
        location: 'Chicago, IL (Illustrative)',
        targetCategory: 'consultant_advisor',
        categoryLabel: 'School Advisor',
        ecosystemIndicators: [
          {
            label: 'Multi-district advisory tenure',
            evidenceType: 'role_context',
            sourcePostId: 'post-01',
          },
          {
            label: 'Procurement governance commentary',
            evidenceType: 'comment_signal',
            sourcePostId: 'post-03',
          },
        ],
        semanticRelevanceScore: 91,
        evidenceConfidence: 'high',
        rankingExplanation:
          'Illustrative explanation: Engaged across two separate K-12 procurement discussions while holding an independent advisory role spanning multiple school districts.',
        supportingEvidence: [
          {
            excerpt:
              'District technology renewals depend on board-level ROI clarity and realistic teacher onboarding schedules.',
            sourcePostId: 'post-01',
            signalNote: 'Demonstrates direct familiarity with superintendent buying committees.',
          },
          {
            excerpt:
              'Pilot conversions stall when vendors overlook business-office compliance checklists.',
            sourcePostId: 'post-03',
            signalNote: 'Cross-post engagement corroborates K-12 B2B sales expertise.',
          },
        ],
        associatedPostIds: ['post-01', 'post-03'],
        isIllustrative: true,
      },
      {
        id: 'profile-02',
        name: 'Illustrative Profile #02',
        profileUrl: 'https://example.invalid/illustrative-profile/02',
        currentRole: 'Former Secondary Principal & Governance Consultant',
        organisation: 'Sample Academy Trust Network',
        location: 'Manchester, UK (Illustrative)',
        targetCategory: 'former_principal',
        categoryLabel: 'Former Principal',
        ecosystemIndicators: [
          {
            label: 'Former headteacher credentials',
            evidenceType: 'role_context',
            sourcePostId: 'post-02',
          },
          {
            label: 'Peer-reference network across 14 schools',
            evidenceType: 'network_overlap',
            sourcePostId: 'post-04',
          },
        ],
        semanticRelevanceScore: 87,
        evidenceConfidence: 'high',
        rankingExplanation:
          'Illustrative explanation: Combines prior school leadership experience with ongoing advisory work across a multi-school network.',
        supportingEvidence: [
          {
            excerpt:
              'Headteachers rarely respond to cold product claims without validation from a neighbouring school leader.',
            sourcePostId: 'post-02',
            signalNote: 'Highlights trusted peer influence within school leadership circles.',
          },
          {
            excerpt:
              'Spring governance committees review multi-campus vendor consolidations early.',
            sourcePostId: 'post-04',
            signalNote: 'Shows timing awareness across multi-school operations.',
          },
        ],
        associatedPostIds: ['post-02', 'post-04'],
        isIllustrative: true,
      },
      {
        id: 'profile-03',
        name: 'Illustrative Profile #03',
        profileUrl: 'https://example.invalid/illustrative-profile/03',
        currentRole: 'Board Trustee & Independent Schools Director',
        organisation: 'Sample Regional Schools Group',
        location: 'Austin, TX (Illustrative)',
        targetCategory: 'director_trustee',
        categoryLabel: 'Director & Trustee',
        ecosystemIndicators: [
          {
            label: 'Trustee oversight across 6 campuses',
            evidenceType: 'role_context',
            sourcePostId: 'post-03',
          },
          {
            label: 'Budget committee alignment commentary',
            evidenceType: 'comment_signal',
            sourcePostId: 'post-04',
          },
        ],
        semanticRelevanceScore: 84,
        evidenceConfidence: 'moderate',
        rankingExplanation:
          'Illustrative explanation: Direct governance role over independent school group budgets with evidenced commentary on vendor evaluation.',
        supportingEvidence: [
          {
            excerpt:
              'Finance trustees look for clear multi-year total cost transparency before approving campus-wide rollouts.',
            sourcePostId: 'post-03',
            signalNote: 'Identifies decision-maker criteria at the trustee level.',
          },
        ],
        associatedPostIds: ['post-03', 'post-04'],
        isIllustrative: true,
      },
      {
        id: 'profile-04',
        name: 'Illustrative Profile #04',
        profileUrl: 'https://example.invalid/illustrative-profile/04',
        currentRole: 'Founder & Multi-School Curriculum Partner',
        organisation: 'Sample Education Collective',
        location: 'Toronto, ON (Illustrative)',
        targetCategory: 'ed_entrepreneur',
        categoryLabel: 'Education Entrepreneur',
        ecosystemIndicators: [
          {
            label: 'Founder serving 20+ K-12 schools',
            evidenceType: 'role_context',
            sourcePostId: 'post-01',
          },
          {
            label: 'Curriculum adoption partnerships',
            evidenceType: 'comment_signal',
            sourcePostId: 'post-02',
          },
        ],
        semanticRelevanceScore: 79,
        evidenceConfidence: 'moderate',
        rankingExplanation:
          'Illustrative explanation: Education entrepreneur working directly with multiple K-12 institutions on instructional adoption.',
        supportingEvidence: [
          {
            excerpt:
              'Co-designing onboarding workshops with department chairs reduces year-one churn across partner schools.',
            sourcePostId: 'post-01',
            signalNote: 'Demonstrates active B2B school implementation experience.',
          },
        ],
        associatedPostIds: ['post-01', 'post-02'],
        isIllustrative: true,
      },
      {
        id: 'profile-05',
        name: 'Illustrative Profile #05',
        profileUrl: 'https://example.invalid/illustrative-profile/05',
        currentRole: 'Director of School Network Partnerships',
        organisation: 'Sample K-12 Alliance',
        location: null,
        targetCategory: 'network_professional',
        categoryLabel: 'School Network',
        ecosystemIndicators: [
          {
            label: 'Consortium coordination role',
            evidenceType: 'role_context',
            sourcePostId: 'post-02',
          },
        ],
        semanticRelevanceScore: 74,
        evidenceConfidence: 'limited',
        rankingExplanation:
          'Illustrative explanation: Holds a consortium partnership role; location unavailable in sample source record, lowering evidence completeness.',
        supportingEvidence: [
          {
            excerpt:
              'Shared procurement frameworks help smaller member schools negotiate enterprise terms.',
            sourcePostId: 'post-02',
            signalNote: 'Relevant to multi-school buying groups; single-post evidence only.',
          },
        ],
        associatedPostIds: ['post-02'],
        isIllustrative: true,
      },
    ],
  };
