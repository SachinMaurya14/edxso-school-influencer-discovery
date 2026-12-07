import {
  BarChart3,
  BookmarkCheck,
  Database,
  Download,
  FileText,
  FlaskConical,
  LayoutDashboard,
  Network,
  Search,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface WorkspaceNavItem {
  to: string;
  label: string;
  breadcrumb: string;
  icon: LucideIcon;
  section: 'workspace' | 'system';
  end?: boolean;
}

export const WORKSPACE_NAV_ITEMS: WorkspaceNavItem[] = [
  {
    to: '/app',
    label: 'Overview',
    breadcrumb: 'Overview',
    icon: LayoutDashboard,
    section: 'workspace',
    end: true,
  },
  {
    to: '/app/discovery',
    label: 'Discovery',
    breadcrumb: 'Discovery',
    icon: Search,
    section: 'workspace',
  },
  {
    to: '/app/posts',
    label: 'Posts',
    breadcrumb: 'Discovered Posts',
    icon: FileText,
    section: 'workspace',
  },
  {
    to: '/app/people',
    label: 'People Explorer',
    breadcrumb: 'People Explorer',
    icon: Users,
    section: 'workspace',
  },
  {
    to: '/app/network',
    label: 'Network',
    breadcrumb: 'Network',
    icon: Network,
    section: 'workspace',
  },
  {
    to: '/app/analytics',
    label: 'Analytics',
    breadcrumb: 'Analytics',
    icon: BarChart3,
    section: 'workspace',
  },
  {
    to: '/app/shortlist',
    label: 'Shortlist',
    breadcrumb: 'Shortlist',
    icon: BookmarkCheck,
    section: 'workspace',
  },
  {
    to: '/app/exports',
    label: 'Exports',
    breadcrumb: 'Export Centre',
    icon: Download,
    section: 'workspace',
  },
  {
    to: '/app/data-sources',
    label: 'Data Sources',
    breadcrumb: 'Data Sources',
    icon: Database,
    section: 'system',
  },
  {
    to: '/app/evaluation',
    label: 'AI Evaluation',
    breadcrumb: 'AI Evaluation',
    icon: FlaskConical,
    section: 'system',
  },
];

export function getRouteNavItem(pathname: string): WorkspaceNavItem | null {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return (
    WORKSPACE_NAV_ITEMS.find((item) => item.to === normalized) ??
    null
  );
}
