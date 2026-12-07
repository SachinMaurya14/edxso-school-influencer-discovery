import { useMemo, useState } from 'react';
import type { CommenterProfile, TargetCategory } from '../../../shared/schemas.ts';
import { ILLUSTRATIVE_K12_SAMPLE } from '../../data/illustrativeSample.ts';

export type SortField = 'score' | 'posts' | 'name';
export type SortDirection = 'asc' | 'desc';

export type RoleFilter = 'all' | TargetCategory;

export const ROLE_FILTER_OPTIONS: { value: RoleFilter; label: string }[] = [
  { value: 'all', label: 'All Roles' },
  { value: 'consultant_advisor', label: 'Advisors' },
  { value: 'former_principal', label: 'Former Principals' },
  { value: 'director_trustee', label: 'Directors & Trustees' },
  { value: 'ed_entrepreneur', label: 'Entrepreneurs' },
  { value: 'network_professional', label: 'School Networks' },
];

export function usePreviewState(initialSelectedId: string | null = 'profile-01') {
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [sortField, setSortField] = useState<SortField>('score');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(initialSelectedId);
  const [selectedPostId, setSelectedPostId] = useState<string>('post-01');
  const [phraseInput, setPhraseInput] = useState<string>(ILLUSTRATIVE_K12_SAMPLE.searchPhrase);
  const [ctaNotice, setCtaNotice] = useState<string | null>(null);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'name' ? 'asc' : 'desc');
    }
  };

  const filteredProfiles = useMemo<CommenterProfile[]>(() => {
    const base =
      roleFilter === 'all'
        ? [...ILLUSTRATIVE_K12_SAMPLE.profiles]
        : ILLUSTRATIVE_K12_SAMPLE.profiles.filter((p) => p.targetCategory === roleFilter);

    base.sort((a, b) => {
      let comparison = 0;
      if (sortField === 'score') {
        comparison = (a.semanticRelevanceScore ?? 0) - (b.semanticRelevanceScore ?? 0);
      } else if (sortField === 'posts') {
        comparison = a.associatedPostIds.length - b.associatedPostIds.length;
      } else {
        comparison = a.name.localeCompare(b.name);
      }
      return sortDirection === 'asc' ? comparison : -comparison;
    });

    return base;
  }, [roleFilter, sortField, sortDirection]);

  const selectedProfile = useMemo<CommenterProfile | null>(() => {
    if (!selectedProfileId) return null;
    return (
      filteredProfiles.find((p) => p.id === selectedProfileId) ??
      ILLUSTRATIVE_K12_SAMPLE.profiles.find((p) => p.id === selectedProfileId) ??
      null
    );
  }, [filteredProfiles, selectedProfileId]);

  const triggerCtaDemo = (message: string) => {
    setCtaNotice(message);
  };

  return {
    posts: ILLUSTRATIVE_K12_SAMPLE.posts,
    filteredProfiles,
    roleFilter,
    setRoleFilter,
    sortField,
    sortDirection,
    toggleSort,
    selectedProfileId,
    setSelectedProfileId,
    selectedProfile,
    selectedPostId,
    setSelectedPostId,
    phraseInput,
    setPhraseInput,
    ctaNotice,
    setCtaNotice,
    triggerCtaDemo,
  };
}
