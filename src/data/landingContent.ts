export interface WorkflowComparisonItem {
  step: string;
  manualTitle: string;
  manualDetail: string;
  edxsoTitle: string;
  edxsoDetail: string;
}

export const WORKFLOW_COMPARISON: WorkflowComparisonItem[] = [
  {
    step: '01',
    manualTitle: 'Search topic-related posts',
    manualDetail: 'Run repeated ad-hoc searches across feeds with inconsistent filtering and missed discussions.',
    edxsoTitle: 'Enter a search phrase',
    edxsoDetail: 'Start from a single topic phrase such as K12 B2B Sales to anchor the discovery run.',
  },
  {
    step: '02',
    manualTitle: 'Inspect individual discussions',
    manualDetail: 'Open posts one by one to judge recency, substantive engagement, and school relevance.',
    edxsoTitle: 'Discover posts through authorised data sources',
    edxsoDetail: 'Retrieve up to five eligible recent posts with transparent source provenance.',
  },
  {
    step: '03',
    manualTitle: 'Review commenters',
    manualDetail: 'Scroll long comment threads manually without knowing whether all comments loaded.',
    edxsoTitle: 'Consolidate commenter records',
    edxsoDetail: 'Extract available commenter records across posts, deduplicate profiles, and disclose completeness.',
  },
  {
    step: '04',
    manualTitle: 'Visit professional profiles',
    manualDetail: 'Click through dozens of tabs to check current roles, organisations, and school ties.',
    edxsoTitle: 'Analyse professional relevance',
    edxsoDetail: 'Evaluate role context and commentary semantics beyond literal keyword matching.',
  },
  {
    step: '05',
    manualTitle: 'Identify relevant school ecosystem roles',
    manualDetail: 'Guess who advises districts, serves as trustee, or collaborates across multiple schools.',
    edxsoTitle: 'Review ranked evidence',
    edxsoDetail: 'Inspect separated relevance and evidence-confidence rationale linked to source excerpts.',
  },
  {
    step: '06',
    manualTitle: 'Organise findings manually',
    manualDetail: 'Copy links and notes into spreadsheets with brittle or missing source traceability.',
    edxsoTitle: 'Export structured results',
    edxsoDetail: 'Preserve deduplicated profiles, indicators, and source post links in CSV or JSON.',
  },
];

export interface WorkflowStageDetail {
  id: string;
  stepNumber: string;
  title: string;
  description: string;
  inputLabel: string;
  outputLabel: string;
  statusNote: string;
}

export const WORKFLOW_STAGE_DETAILS: WorkflowStageDetail[] = [
  {
    id: 'phrase_input',
    stepNumber: '01',
    title: 'Phrase Input',
    description: 'Initiate discovery from a topic phrase rather than a pre-existing reference profile.',
    inputLabel: 'Topic phrase (e.g., "K12 B2B Sales")',
    outputLabel: 'Validated session query scope',
    statusNote: 'Supports strict phrase and related-terms matching with configurable recency windows',
  },
  {
    id: 'post_discovery',
    stepNumber: '02',
    title: 'Post Discovery',
    description: 'Identify up to five eligible recent posts from the active authorised or test data source.',
    inputLabel: 'Session query + active data source',
    outputLabel: 'Up to 5 sourced post records with metadata',
    statusNote: 'Deterministic ranking and selection with explicit coverage disclosure',
  },
  {
    id: 'commenter_extraction',
    stepNumber: '03',
    title: 'Commenter Extraction',
    description: 'Collect available commenter records, track extraction completeness, and deduplicate identities.',
    inputLabel: 'Selected source posts',
    outputLabel: 'Deduplicated profiles + completeness flags',
    statusNote: 'Cross-post identity resolution using strong signals with audit-preserved merges',
  },
  {
    id: 'ai_analysis',
    stepNumber: '04',
    title: 'AI Analysis',
    description: 'Assess professional context, multi-school signals, and commentary semantics beyond exact keywords.',
    inputLabel: 'Deduplicated profiles + comment excerpts',
    outputLabel: 'Semantic categories + ecosystem indicators',
    statusNote: 'Local CPU Transformer inference (Xenova/all-MiniLM-L6-v2) with no external AI uploads',
  },
  {
    id: 'ranking',
    stepNumber: '05',
    title: 'Ranking',
    description: 'Separate relevance alignment from evidence confidence while generating source-grounded rationale.',
    inputLabel: 'Semantic + role + network evidence',
    outputLabel: 'Ordered profiles with traceable explanations',
    statusNote: '5-dimension weighted relevance scoring paired with independent evidence confidence',
  },
  {
    id: 'results',
    stepNumber: '06',
    title: 'Results',
    description: 'Explore ranked school-ecosystem professionals, inspect relationships and analytics, and export CSV or JSON.',
    inputLabel: 'Ranked & explained dossier',
    outputLabel: 'Filterable explorer, network graph & exports',
    statusNote: 'Full People Explorer, side-by-side comparison, shortlist, and traceable CSV/JSON bundles',
  },
];

export interface AIArchetypeEvaluation {
  id: string;
  label: string;
  roleSummary: string;
  semanticFocus: string;
  multiSchoolSignal: string;
  relationshipEvidence: string;
  missingDataHandling: string;
  confidenceOutlook: string;
}

export const AI_ARCHETYPE_EVALUATIONS: AIArchetypeEvaluation[] = [
  {
    id: 'advisor',
    label: 'School & Education Advisor',
    roleSummary: 'Independent K-12 procurement and instructional strategy consultant advising district leaders.',
    semanticFocus: 'Recognises advisory vocabulary around RFP governance, pilot-to-district renewals, and board alignment even when exact product terms differ.',
    multiSchoolSignal: 'Identifies multi-district engagements and cross-institution advisory tenure from profile and comment context.',
    relationshipEvidence: 'Comment excerpts discussing superintendent and finance-director evaluation committees across two source posts.',
    missingDataHandling: 'Evaluates available headline and comment evidence without assuming unverified school counts.',
    confidenceOutlook: 'High evidence confidence when cross-post engagement and explicit multi-school role context align.',
  },
  {
    id: 'principal',
    label: 'Former Principal / Headteacher',
    roleSummary: 'Former secondary school leader now guiding school trusts on curriculum and vendor selection.',
    semanticFocus: 'Connects "headteacher", "school trust", and "peer validation" context to K-12 buying influence.',
    multiSchoolSignal: 'Detects governance or advisory work spanning school cohorts or academy trusts.',
    relationshipEvidence: 'Demonstrates active dialogue with serving principals on peer reference requirements.',
    missingDataHandling: 'Separates historical leadership roles from current advisory capacity cleanly.',
    confidenceOutlook: 'High evidence confidence when current advisory scope is corroborated in discussion context.',
  },
  {
    id: 'trustee',
    label: 'School Director & Trustee',
    roleSummary: 'Board trustee overseeing governance and capital budgets for an independent schools group.',
    semanticFocus: 'Identifies fiduciary and multi-campus oversight responsibilities relevant to enterprise school decisions.',
    multiSchoolSignal: 'Captures board-level governance across multiple campuses within a single school group.',
    relationshipEvidence: 'Substantive commentary on multi-year total cost transparency during budget cycles.',
    missingDataHandling: 'Retains single-post observations transparently without inflating cross-post weight.',
    confidenceOutlook: 'Moderate evidence confidence when only one post discussion supports the organisational context.',
  },
  {
    id: 'incomplete',
    label: 'Incomplete Source Record',
    roleSummary: 'Consortium partnership role where geographic location or secondary comment threads are unavailable.',
    semanticFocus: 'Evaluates confirmed organisational role context fairly without inventing missing metadata.',
    multiSchoolSignal: 'Recognises consortium-level institutional scope stated in profile metadata.',
    relationshipEvidence: 'Limited to a single brief comment excerpt on shared procurement frameworks.',
    missingDataHandling: 'Explicitly marks missing fields (such as location unavailable) instead of fabricating or guessing values.',
    confidenceOutlook: 'Limited evidence confidence—intentionally separated from semantic relevance so gaps stay visible.',
  },
];

export interface TargetProfessionalGroup {
  layer: string;
  summary: string;
  categories: {
    id: string;
    title: string;
    description: string;
    ecosystemSignals: string;
  }[];
}

export const TARGET_PROFESSIONAL_GROUPS: TargetProfessionalGroup[] = [
  {
    layer: 'Advisory & School Leadership',
    summary: 'Experienced practitioners and advisors shaping purchasing and instructional choices.',
    categories: [
      {
        id: 'consultants',
        title: 'School and education consultants',
        description: 'Independent advisors guiding curriculum adoption, technology procurement, and district strategy.',
        ecosystemSignals: 'Advisory practice scope · RFP and district rollout commentary',
      },
      {
        id: 'principals',
        title: 'Former principals and headteachers',
        description: 'Former school executives whose peer authority carries trust among sitting school leaders.',
        ecosystemSignals: 'Prior headship tenure · Ongoing school-leadership mentorship',
      },
      {
        id: 'decision-makers',
        title: 'Professionals with evidenced decision-maker relationships',
        description: 'Operators whose public commentary demonstrates direct collaboration with superintendents and school boards.',
        ecosystemSignals: 'Substantive discussion replies · Shared governance threads',
      },
    ],
  },
  {
    layer: 'Governance & Ownership',
    summary: 'Executive stewards accountable for institutional budgets, compliance, and long-term direction.',
    categories: [
      {
        id: 'directors',
        title: 'School directors',
        description: 'Operational and academic directors managing school-wide programs and vendor evaluations.',
        ecosystemSignals: 'Institutional leadership titles · Operations and budget context',
      },
      {
        id: 'owners-trustees',
        title: 'Owners and trustees',
        description: 'School founders, proprietors, and governing trustees approving capital and enterprise commitments.',
        ecosystemSignals: 'Board governance · Multi-campus oversight responsibilities',
      },
      {
        id: 'entrepreneurs',
        title: 'Education entrepreneurs',
        description: 'Founders building school-facing programmes and partnerships across K-12 institutions.',
        ecosystemSignals: 'School partnership models · Adoption and onboarding insights',
      },
    ],
  },
  {
    layer: 'Multi-School & Network Reach',
    summary: 'Connectors and consortium leaders working across multiple schools simultaneously.',
    categories: [
      {
        id: 'network-pros',
        title: 'School network professionals',
        description: 'Coordinators within academy trusts, charter networks, and regional school alliances.',
        ecosystemSignals: 'Network-wide coordination · Shared framework discussions',
      },
      {
        id: 'multi-school',
        title: 'Multi-school service professionals',
        description: 'Specialists supporting implementation, procurement, or compliance across multiple school sites.',
        ecosystemSignals: 'Cross-campus scope · Multi-school engagement evidence',
      },
    ],
  },
];

export interface ResponsiblePrinciple {
  id: string;
  title: string;
  detail: string;
  rule: string;
}

export const RESPONSIBLE_DATA_PRINCIPLES: ResponsiblePrinciple[] = [
  {
    id: 'authorised',
    title: 'Authorised Data Sources Only',
    detail: 'Live LinkedIn post and commenter retrieval depends strictly on authorised data providers, official APIs, or user-supplied exports with verified access permissions. EDXSO does not claim privileged LinkedIn access and never bypasses authentication, CAPTCHA, or rate limits.',
    rule: 'Zero unauthorised scraping',
  },
  {
    id: 'synthetic',
    title: 'Clearly Labelled Test Datasets',
    detail: 'Every illustrative record in demonstration mode is marked explicitly as a sample archetype. Synthetic datasets are never presented as real LinkedIn profiles and never silently replace failed live retrieval.',
    rule: 'Explicit sample disclosure',
  },
  {
    id: 'traceability',
    title: 'Source-to-Profile Traceability',
    detail: 'Every ranked professional links back to the specific source post URLs, comment excerpts, and organisational indicators used to form the assessment.',
    rule: 'Verifiable evidence chain',
  },
  {
    id: 'completeness',
    title: 'Data Completeness Indicators',
    detail: 'When a provider returns partial comment threads or omits unavailable fields such as location, EDXSO surfaces completeness status directly rather than inventing data or claiming full extraction.',
    rule: 'No fabricated profile fields',
  },
  {
    id: 'privacy',
    title: 'Responsible Personal Data Handling',
    detail: 'Session data stays isolated in bounded server memory without persistent public databases, and external AI processing is permitted only where applicable terms and agreements allow.',
    rule: 'Session-scoped & governed',
  },
];
