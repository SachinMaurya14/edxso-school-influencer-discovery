import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { LoadingState } from './components/ui/LoadingState.tsx';

// Route-level code splitting: landing page (with motion) and workspace (with Zod) load independently
const LandingPage = lazy(() => import('./pages/LandingPage.tsx'));
const WorkspaceLayout = lazy(() => import('./layouts/WorkspaceLayout.tsx'));
const OverviewPage = lazy(() => import('./pages/workspace/OverviewPage.tsx'));
const DiscoveryPage = lazy(() => import('./pages/workspace/DiscoveryPage.tsx'));
const PostsPage = lazy(() => import('./pages/workspace/PostsPage.tsx'));
const PeoplePage = lazy(() => import('./pages/workspace/PeoplePage.tsx'));
const NetworkPage = lazy(() => import('./pages/workspace/NetworkPage.tsx'));
const AnalyticsPage = lazy(() => import('./pages/workspace/AnalyticsPage.tsx'));
const ShortlistPage = lazy(() => import('./pages/workspace/ShortlistPage.tsx'));
const ExportsPage = lazy(() => import('./pages/workspace/ExportsPage.tsx'));
const DataSourcesPage = lazy(() => import('./pages/workspace/DataSourcesPage.tsx'));
const EvaluationPage = lazy(() => import('./pages/workspace/EvaluationPage.tsx'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage.tsx'));

function RouteLoadingFallback() {
  return (
    <div className="min-h-screen bg-[var(--edx-canvas)] p-6 sm:p-10 max-w-4xl mx-auto">
      <LoadingState label="Loading EDXSO..." />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />

          <Route path="/app" element={<WorkspaceLayout />}>
            <Route index element={<OverviewPage />} />
            <Route path="discovery" element={<DiscoveryPage />} />
            <Route path="posts" element={<PostsPage />} />
            <Route path="people" element={<PeoplePage />} />
            <Route path="network" element={<NetworkPage />} />
            <Route path="analytics" element={<AnalyticsPage />} />
            <Route path="shortlist" element={<ShortlistPage />} />
            <Route path="exports" element={<ExportsPage />} />
            <Route path="data-sources" element={<DataSourcesPage />} />
            <Route path="evaluation" element={<EvaluationPage />} />
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
