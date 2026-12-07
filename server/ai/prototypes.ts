import {
  CATEGORY_LABELS,
  PROTOTYPE_LIBRARY_VERSION,
  type DimensionKey,
  type NegativeOrUncertainCategoryId,
  type PositiveCategoryId,
  type ProfessionalCategoryId,
} from '../../shared/aiSchemas.ts';
import { meanPoolVectors, type EmbeddingProvider } from './types.ts';

export interface CategoryPrototypeDefinition {
  categoryId: ProfessionalCategoryId;
  label: string;
  polarity: 'positive' | 'negative';
  descriptions: readonly string[];
}

/**
 * Versioned semantic prototype library (`taxonomy-v1.0.0`).
 *
 * Authored from general K-12 education domain descriptions and contrastive
 * negative occupational profiles — NEVER copied from fixture biographies or
 * tuned to individual fixture identities.
 */
export const CATEGORY_PROTOTYPES: readonly CategoryPrototypeDefinition[] = [
  // ---- Positive Target Categories (10) ----
  {
    categoryId: 'school_education_consultant',
    label: CATEGORY_LABELS.school_education_consultant,
    polarity: 'positive',
    descriptions: [
      'An independent school and K-12 education consultant advising headteachers and boards on institutional strategy, academic operations, and curriculum improvement.',
      'An experienced education advisor helping private and state schools evaluate instructional programmes, accreditation standards, and school growth initiatives.',
      'A specialist consultancy advisor working closely with school leadership teams on strategic transformation, enrolment, and educational quality.',
    ],
  },
  {
    categoryId: 'former_principal_headteacher',
    label: CATEGORY_LABELS.former_principal_headteacher,
    polarity: 'positive',
    descriptions: [
      'A former school principal or headteacher with prior executive responsibility for leading a K-12 campus, faculty, and academic outcomes.',
      'A retired head of school and veteran school leader who now mentors principals, coaches leadership teams, and advises educational institutions.',
      'An ex-headteacher and former academy principal bringing firsthand school management experience to school improvement boards and advisory roles.',
    ],
  },
  {
    categoryId: 'school_director_leader',
    label: CATEGORY_LABELS.school_director_leader,
    polarity: 'positive',
    descriptions: [
      'A school director, superintendent, or executive head overseeing academic delivery, campus staffing, budgets, and institutional strategy in K-12 schools.',
      'A senior institutional school leader responsible for managing primary or secondary school operations, curriculum adoption, and faculty leadership.',
      'An executive director of education leading a K-12 school campus or multi-academy trust with direct administrative authority.',
    ],
  },
  {
    categoryId: 'school_owner_proprietor',
    label: CATEGORY_LABELS.school_owner_proprietor,
    polarity: 'positive',
    descriptions: [
      'A school owner, founder, or proprietor who established and governs an independent K-12 school or private school group.',
      'A proprietor and managing chairperson owning private primary and secondary schools and making executive investment decisions.',
      'An owner-operator of independent K-12 campuses overseeing long-term campus expansion, governance, and institutional partnerships.',
    ],
  },
  {
    categoryId: 'education_trustee_governance',
    label: CATEGORY_LABELS.education_trustee_governance,
    polarity: 'positive',
    descriptions: [
      'A school board trustee, chair of governors, or multi-academy trust board member responsible for K-12 educational governance and fiduciary oversight.',
      'An education trust governor serving on independent school boards to oversee headteacher appointments, capital budgets, and strategic policy.',
      'A non-executive trustee of a school foundation or charter school network guiding institutional accountability and leadership governance.',
    ],
  },
  {
    categoryId: 'education_entrepreneur',
    label: CATEGORY_LABELS.education_entrepreneur,
    polarity: 'positive',
    descriptions: [
      'An education entrepreneur and founder building K-12 learning platforms, school management ventures, or institutional education services sold to schools.',
      'A founder of an EdTech or school-services company partnering with principals and school districts to deploy classroom and administrative solutions.',
      'An education venture builder launching initiatives that serve K-12 schools, teachers, and school networks.',
    ],
  },
  {
    categoryId: 'school_network_partnerships',
    label: CATEGORY_LABELS.school_network_partnerships,
    polarity: 'positive',
    descriptions: [
      'A school network director or institutional partnerships lead coordinating collaboration, vendor programmes, and shared services across a network of K-12 schools.',
      'A professional managing strategic partnerships and alliances across multiple independent schools, charter networks, or school associations.',
      'A head of school partnerships connecting educational programmes with superintendents, principals, and multi-campus school groups.',
    ],
  },
  {
    categoryId: 'multi_school_advisor',
    label: CATEGORY_LABELS.multi_school_advisor,
    polarity: 'positive',
    descriptions: [
      'A multi-school academic and operational advisor supporting curriculum alignment, teacher development, and school performance across dozens of K-12 schools.',
      'A regional education improvement advisor working across a portfolio of primary and secondary schools to strengthen leadership and operations.',
      'An operational specialist advising multiple school trusts and international school campuses on academic systems and institutional effectiveness.',
    ],
  },
  {
    categoryId: 'school_procurement_decision_support',
    label: CATEGORY_LABELS.school_procurement_decision_support,
    polarity: 'positive',
    descriptions: [
      'A school procurement advisor, bursar, or district purchasing specialist managing vendor evaluation, RFP processes, and EdTech contracting for K-12 schools.',
      'A K-12 business operations and procurement leader guiding school finance directors and principals through institutional technology and curriculum purchases.',
      'A district purchasing and institutional decision-support professional evaluating education vendors and multi-school procurement frameworks.',
    ],
  },
  {
    categoryId: 'other_school_ecosystem_professional',
    label: CATEGORY_LABELS.other_school_ecosystem_professional,
    polarity: 'positive',
    descriptions: [
      'A K-12 education sector specialist working within school associations, accreditation bodies, or district curriculum offices supporting school leaders.',
      'An institutional K-12 education professional collaborating with schools, faculty leaders, and school administrators on student outcomes and school programmes.',
      'A professional embedded in the K-12 school ecosystem supporting primary and secondary school communities and institutional initiatives.',
    ],
  },

  // ---- Contrastive Negative Categories (5) ----
  {
    categoryId: 'unrelated_sales_professional',
    label: CATEGORY_LABELS.unrelated_sales_professional,
    polarity: 'negative',
    descriptions: [
      'An enterprise B2B sales executive selling SaaS, manufacturing equipment, telecom, or financial software to corporate clients outside the school sector.',
      'A commercial account executive focused on B2B pipeline, cold outreach, and SaaS sales quotas with no school or K-12 institutional involvement.',
      'A corporate business development manager selling retail, logistics, or industrial solutions to commercial enterprises unrelated to schools.',
    ],
  },
  {
    categoryId: 'unrelated_technology_professional',
    label: CATEGORY_LABELS.unrelated_technology_professional,
    polarity: 'negative',
    descriptions: [
      'A software engineer, cloud architect, or mobile app developer building consumer entertainment, fintech, e-commerce, or infrastructure software unrelated to K-12 schools.',
      'A principal cloud architect or systems engineer designing distributed backend infrastructure and DevOps platforms for technology companies.',
      'A full-stack developer or data engineer working on commercial software products with no responsibilities in school leadership or education institutions.',
    ],
  },
  {
    categoryId: 'student_early_career',
    label: CATEGORY_LABELS.student_early_career,
    polarity: 'negative',
    descriptions: [
      'An undergraduate university student, graduate learner, or intern currently studying and seeking an entry-level job with no institutional leadership authority.',
      'A college student or bootcamp participant learning software or business fundamentals with no professional advisory role in K-12 schools.',
      'An early-career student or recent graduate exploring career opportunities without experience advising school decision-makers.',
    ],
  },
  {
    categoryId: 'individual_tutor',
    label: CATEGORY_LABELS.individual_tutor,
    polarity: 'negative',
    descriptions: [
      'A private freelance tutor offering one-on-one exam coaching and homework help directly to individual families and students at home.',
      'A self-employed math or language tutor teaching individual learners after school without institutional partnerships or school leadership responsibilities.',
      'An independent test-prep instructor helping individual students prepare for exams without working with school administrators or school networks.',
    ],
  },
  {
    categoryId: 'unrelated_business_professional',
    label: CATEGORY_LABELS.unrelated_business_professional,
    polarity: 'negative',
    descriptions: [
      'A corporate operations manager in maritime shipping, freight logistics, hospitality, retail merchandising, real estate, or wealth management unrelated to K-12 schools.',
      'A hospitality director, culinary or mixology instructor, or estate trust lawyer working in commercial non-school industries.',
      'A general corporate finance, marketing, or supply-chain professional operating wholly outside primary and secondary school ecosystems.',
    ],
  },
];

export interface DimensionPrototypePair {
  dimension: Exclude<DimensionKey, 'target_role_alignment' | 'topic_engagement_relevance'>;
  positive: readonly string[];
  negative: readonly string[];
}

/**
 * Dedicated contrastive semantic anchors for Dimensions 1–3 so each dimension
 * evaluates a genuinely distinct facet of institutional relevance.
 */
export const DIMENSION_PROTOTYPES: readonly DimensionPrototypePair[] = [
  {
    dimension: 'school_ecosystem_relevance',
    positive: [
      'Works directly inside the K-12 school education ecosystem supporting primary schools, secondary schools, independent schools, charter networks, or school districts.',
      'Deep institutional experience in K-12 school leadership, curriculum, school governance, accreditation, school operations, or school partnerships.',
      'Dedicated career within primary and secondary educational institutions, school trusts, and K-12 education advisory.',
    ],
    negative: [
      'Works exclusively in commercial industries outside K-12 schools such as shipping logistics, consumer apps, hospitality, corporate fintech, or general retail.',
      'Corporate technology engineering, estate law, or B2B commercial sales with no K-12 school institutional involvement.',
      'Individual consumer tutoring or undergraduate studying with no K-12 institutional engagement.',
    ],
  },
  {
    dimension: 'decision_maker_access',
    positive: [
      'Holds executive school decision-making authority as a principal, headteacher, superintendent, school director, school owner, bursar, or board trustee.',
      'Directly advises school leadership teams, chairs of governors, school procurement committees, and superintendents on institutional strategy and vendor selection.',
      'Manages institutional school purchasing, budget approvals, governance oversight, or executive partnerships with school decision-makers.',
    ],
    negative: [
      'Individual contributor, student, freelance private tutor, or commercial employee with no authority or advisory access to K-12 school decision-makers.',
      'Works in non-school corporate departments with no documented relationships with principals, superintendents, or school boards.',
      'No evidence of advising school leadership, institutional governance, or K-12 purchasing decisions.',
    ],
  },
  {
    dimension: 'multi_school_involvement',
    positive: [
      'Works across multiple K-12 schools, a multi-academy trust, a school district, a regional association of schools, or an international school network.',
      'Advises a portfolio of several independent or state schools on shared academic strategy, procurement, or network-wide school operations.',
      'Coordinates institutional partnerships, curriculum programmes, or governance across numerous primary and secondary school campuses.',
    ],
    negative: [
      'Works solely within a single non-school commercial company, as a solo private tutor for individual families, or as an individual student.',
      'No evidence of working across multiple K-12 schools, school networks, or multi-campus educational groups.',
      'Focused exclusively on unrelated single-company commercial operations outside school networks.',
    ],
  },
];

export interface EmbeddedCategoryPrototype {
  categoryId: ProfessionalCategoryId;
  label: string;
  polarity: 'positive' | 'negative';
  vectors: Float32Array[];
  centroid: Float32Array;
}

export interface EmbeddedDimensionAnchors {
  dimension: Exclude<DimensionKey, 'target_role_alignment' | 'topic_engagement_relevance'>;
  positiveVectors: Float32Array[];
  positiveCentroid: Float32Array;
  negativeVectors: Float32Array[];
  negativeCentroid: Float32Array;
}

export interface EmbeddedPrototypeBank {
  cacheKey: string;
  modelId: string;
  modelRevision: string;
  prototypeLibraryVersion: string;
  categories: EmbeddedCategoryPrototype[];
  positiveCategories: EmbeddedCategoryPrototype[];
  negativeCategories: EmbeddedCategoryPrototype[];
  dimensions: Map<
    Exclude<DimensionKey, 'target_role_alignment' | 'topic_engagement_relevance'>,
    EmbeddedDimensionAnchors
  >;
}

// Public non-personal prototype embedding cache keyed by (modelId, revision, libraryVersion).
// NEVER stores personal or session-specific profile embeddings.
const prototypeBankCache = new Map<string, Promise<EmbeddedPrototypeBank>>();

export function clearPrototypeEmbeddingCache(): void {
  prototypeBankCache.clear();
}

export async function getEmbeddedPrototypeBank(
  provider: EmbeddingProvider
): Promise<EmbeddedPrototypeBank> {
  const cacheKey = `${provider.modelId}::${provider.modelRevision}::${provider.algorithm}::${PROTOTYPE_LIBRARY_VERSION}`;
  const existing = prototypeBankCache.get(cacheKey);
  if (existing) {
    return existing;
  }

  const buildPromise = (async (): Promise<EmbeddedPrototypeBank> => {
    const allTexts: string[] = [];
    for (const cat of CATEGORY_PROTOTYPES) {
      allTexts.push(...cat.descriptions);
    }
    for (const dim of DIMENSION_PROTOTYPES) {
      allTexts.push(...dim.positive, ...dim.negative);
    }

    const allVectors = await provider.embedTexts(allTexts);
    let cursor = 0;

    const categories: EmbeddedCategoryPrototype[] = [];
    for (const cat of CATEGORY_PROTOTYPES) {
      const vecs = allVectors.slice(cursor, cursor + cat.descriptions.length);
      cursor += cat.descriptions.length;
      categories.push({
        categoryId: cat.categoryId,
        label: cat.label,
        polarity: cat.polarity,
        vectors: vecs,
        centroid: meanPoolVectors(vecs),
      });
    }

    const dimensions = new Map<
      Exclude<DimensionKey, 'target_role_alignment' | 'topic_engagement_relevance'>,
      EmbeddedDimensionAnchors
    >();
    for (const dim of DIMENSION_PROTOTYPES) {
      const posVecs = allVectors.slice(cursor, cursor + dim.positive.length);
      cursor += dim.positive.length;
      const negVecs = allVectors.slice(cursor, cursor + dim.negative.length);
      cursor += dim.negative.length;
      dimensions.set(dim.dimension, {
        dimension: dim.dimension,
        positiveVectors: posVecs,
        positiveCentroid: meanPoolVectors(posVecs),
        negativeVectors: negVecs,
        negativeCentroid: meanPoolVectors(negVecs),
      });
    }

    return {
      cacheKey,
      modelId: provider.modelId,
      modelRevision: provider.modelRevision,
      prototypeLibraryVersion: PROTOTYPE_LIBRARY_VERSION,
      categories,
      positiveCategories: categories.filter((c) => c.polarity === 'positive'),
      negativeCategories: categories.filter((c) => c.polarity === 'negative'),
      dimensions,
    };
  })().catch((err) => {
    prototypeBankCache.delete(cacheKey);
    throw err;
  });

  prototypeBankCache.set(cacheKey, buildPromise);
  return buildPromise;
}

export type PositivePrototypeId = PositiveCategoryId;
export type NegativePrototypeId = NegativeOrUncertainCategoryId;
