export type DesignId = 'A' | 'B' | 'C' | 'D';

export interface ColorTokenSpec {
  name: string;
  role: string;
  hex: string;
  usage: string;
}

export interface DesignThemeSpec {
  id: DesignId;
  shortLabel: string;
  title: string;
  subtitle: string;
  rationale: string;
  strengths: string[];
  palette: ColorTokenSpec[];
  typography: {
    displayFont: string;
    bodyFont: string;
    monoFont: string;
    displayLabel: string;
    bodyLabel: string;
    monoLabel: string;
    scaleSummary: string;
  };
  cssVars: {
    bg: string;
    surface: string;
    surfaceAlt: string;
    ink: string;
    inkMuted: string;
    border: string;
    accent: string;
    accentHover: string;
    accentInk: string;
    accentSoft: string;
    radiusButton: string;
    radiusCard: string;
  };
}

export const DESIGN_THEMES: Record<DesignId, DesignThemeSpec> = {
  A: {
    id: 'A',
    shortLabel: 'Design A',
    title: 'Editorial Intelligence',
    subtitle: 'Warm ivory canvas, charcoal serif authority, forest-green restraint',
    rationale:
      'Designed for executive trust and long-form analytical clarity. Generous whitespace, editorial serif headlines, and hairline rules frame school ecosystem evidence like an authoritative research briefing rather than a noisy sales tool.',
    strengths: [
      'High reading comfort during deep profile and comment evidence review',
      'Distinctive serif + neo-grotesque pairing that signals institutional credibility',
      'Calm visual hierarchy with inline expandable evidence drawers',
    ],
    palette: [
      { name: 'Warm Ivory', role: '60% Canvas', hex: '#FAF8F4', usage: 'Primary page background' },
      { name: 'Paper White', role: '30% Surface', hex: '#FFFFFF', usage: 'Table and inspector planes' },
      { name: 'Deep Charcoal', role: 'Primary Ink', hex: '#1C1E1C', usage: 'Headlines and primary prose' },
      { name: 'Forest Green', role: '10% Accent', hex: '#1F4E3D', usage: 'Primary CTAs and active states' },
      { name: 'Stone Hairline', role: 'Divider', hex: '#E4DFD5', usage: '1px structural borders' },
    ],
    typography: {
      displayFont: '"Fraunces", Georgia, serif',
      bodyFont: '"Plus Jakarta Sans", system-ui, sans-serif',
      monoFont: '"IBM Plex Mono", ui-monospace, monospace',
      displayLabel: 'Fraunces (600)',
      bodyLabel: 'Plus Jakarta Sans (400 / 500)',
      monoLabel: 'IBM Plex Mono (Tabular)',
      scaleSummary: 'Hero 48px · Section 26px · Body 15px · Table 13px',
    },
    cssVars: {
      bg: '#FAF8F4',
      surface: '#FFFFFF',
      surfaceAlt: '#F3EFE6',
      ink: '#1C1E1C',
      inkMuted: '#5A5D57',
      border: '#E4DFD5',
      accent: '#1F4E3D',
      accentHover: '#163A2D',
      accentInk: '#FFFFFF',
      accentSoft: '#EAF1EE',
      radiusButton: '6px',
      radiusCard: '8px',
    },
  },
  B: {
    id: 'B',
    shortLabel: 'Design B',
    title: 'Precision Enterprise',
    subtitle: 'Cool-neutral analytical surfaces, navy graphite ink, structured teal',
    rationale:
      'Built for speed, scannability, and multi-column comparison. Structured grid alignment, compact 40px data rows, and a left-rail workspace layout help B2B intelligence operators triage dozens of school ecosystem signals effortlessly.',
    strengths: [
      'Highest information density per viewport without visual clutter',
      'Clean left-rail enterprise navigation preview with structured KPI strip',
      'Sharp tabular alignment and slide-over evidence inspector',
    ],
    palette: [
      { name: 'Cool Slate Canvas', role: '60% Canvas', hex: '#F8FAFC', usage: 'Workspace background' },
      { name: 'Crisp White', role: '30% Surface', hex: '#FFFFFF', usage: 'Grid panels and tables' },
      { name: 'Deep Navy', role: 'Primary Ink', hex: '#0F172A', usage: 'Headings, table headers, values' },
      { name: 'Deep Teal', role: '10% Accent', hex: '#0F766E', usage: 'Primary CTAs, active tabs' },
      { name: 'Cool Border', role: 'Divider', hex: '#E2E8F0', usage: 'Grid lines and row rules' },
    ],
    typography: {
      displayFont: '"Manrope", system-ui, sans-serif',
      bodyFont: '"Public Sans", system-ui, sans-serif',
      monoFont: '"JetBrains Mono", ui-monospace, monospace',
      displayLabel: 'Manrope (600 / 700)',
      bodyLabel: 'Public Sans (400 / 500)',
      monoLabel: 'JetBrains Mono (Tabular)',
      scaleSummary: 'Hero 44px · Section 22px · Body 14px · Grid 12.5px',
    },
    cssVars: {
      bg: '#F8FAFC',
      surface: '#FFFFFF',
      surfaceAlt: '#F1F5F9',
      ink: '#0F172A',
      inkMuted: '#475569',
      border: '#E2E8F0',
      accent: '#0F766E',
      accentHover: '#115E59',
      accentInk: '#FFFFFF',
      accentSoft: '#E6F4F1',
      radiusButton: '6px',
      radiusCard: '6px',
    },
  },
  C: {
    id: 'C',
    shortLabel: 'Design C',
    title: 'Modern Education Intelligence',
    subtitle: 'Warm stone linen, evergreen sage, subtle network relationship clarity',
    rationale:
      'Tailored specifically to the K-12 education leadership ecosystem while remaining firmly enterprise-grade. Pairs approachable humanist display typography with an integrated post-to-commenter network diagram and evidence matrix.',
    strengths: [
      'Visually surfaces how professionals connect across multiple school discussions',
      'Warm, grounded neutral palette distinct from generic SaaS templates',
      'Balanced editorial rhythm between narrative context and structured discovery',
    ],
    palette: [
      { name: 'Warm Stone', role: '60% Canvas', hex: '#F6F5F0', usage: 'Primary warm neutral field' },
      { name: 'Soft Parchment', role: '30% Surface', hex: '#FDFCF9', usage: 'Cards and network viewport' },
      { name: 'Slate Olive', role: 'Primary Ink', hex: '#222621', usage: 'Primary text and headings' },
      { name: 'Sage Evergreen', role: '10% Accent', hex: '#3B5E4C', usage: 'Primary buttons and active links' },
      { name: 'Linen Rule', role: 'Divider', hex: '#DFDDD4', usage: 'Subtle section and row borders' },
    ],
    typography: {
      displayFont: '"Bricolage Grotesque", system-ui, sans-serif',
      bodyFont: '"DM Sans", system-ui, sans-serif',
      monoFont: '"IBM Plex Mono", ui-monospace, monospace',
      displayLabel: 'Bricolage Grotesque (600)',
      bodyLabel: 'DM Sans (400 / 500)',
      monoLabel: 'IBM Plex Mono (Tabular)',
      scaleSummary: 'Hero 46px · Section 24px · Body 15px · Table 13px',
    },
    cssVars: {
      bg: '#F6F5F0',
      surface: '#FDFCF9',
      surfaceAlt: '#ECEAE1',
      ink: '#222621',
      inkMuted: '#5C6158',
      border: '#DFDDD4',
      accent: '#3B5E4C',
      accentHover: '#2C4839',
      accentInk: '#FFFFFF',
      accentSoft: '#E8EFEA',
      radiusButton: '8px',
      radiusCard: '10px',
    },
  },
  D: {
    id: 'D',
    shortLabel: 'Design D',
    title: 'Minimal Research Workspace',
    subtitle: 'Near-monochromatic light planes, architectural rules, evidence-first split view',
    rationale:
      'An austere, high-precision research environment modeled after academic and market-intelligence dossiers. Removes ornamental framing in favor of razor-sharp 1px rules, a master-detail split dossier, and explicit source citation traceability.',
    strengths: [
      'Zero visual distraction—every pixel serves evidence inspection',
      'Master-detail split layout keeps ranked index and source evidence simultaneously visible',
      'Crisp architectural typography and disciplined single cobalt accent',
    ],
    palette: [
      { name: 'Alabaster Light', role: '60% Canvas', hex: '#FAFAFA', usage: 'Workspace canvas' },
      { name: 'Pure White', role: '30% Surface', hex: '#FFFFFF', usage: 'Dossier reading surfaces' },
      { name: 'Ink Black', role: 'Primary Ink', hex: '#111111', usage: 'Headlines, primary data' },
      { name: 'Architectural Cobalt', role: '10% Accent', hex: '#1E40AF', usage: 'Primary action and active selection' },
      { name: 'Graphite Rule', role: 'Divider', hex: '#E4E4E7', usage: 'Precision 1px dividers' },
    ],
    typography: {
      displayFont: '"Outfit", system-ui, sans-serif',
      bodyFont: '"Public Sans", system-ui, sans-serif',
      monoFont: '"IBM Plex Mono", ui-monospace, monospace',
      displayLabel: 'Outfit (500 / 600)',
      bodyLabel: 'Public Sans (400 / 500)',
      monoLabel: 'IBM Plex Mono (Tabular)',
      scaleSummary: 'Hero 44px · Section 22px · Body 14.5px · Index 13px',
    },
    cssVars: {
      bg: '#FAFAFA',
      surface: '#FFFFFF',
      surfaceAlt: '#F4F4F5',
      ink: '#111111',
      inkMuted: '#52525B',
      border: '#E4E4E7',
      accent: '#1E40AF',
      accentHover: '#1E3A8A',
      accentInk: '#FFFFFF',
      accentSoft: '#EFF4FF',
      radiusButton: '4px',
      radiusCard: '4px',
    },
  },
};

export const DESIGN_ORDER: DesignId[] = ['A', 'B', 'C', 'D'];
