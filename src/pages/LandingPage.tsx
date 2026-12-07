import { MotionConfig } from 'motion/react';
import { AIIntelligenceSection } from '../components/landing/AIIntelligenceSection.tsx';
import { FinalCTA } from '../components/landing/FinalCTA.tsx';
import { HeroSection } from '../components/landing/HeroSection.tsx';
import { LandingFooter } from '../components/landing/LandingFooter.tsx';
import { LandingNavbar } from '../components/landing/LandingNavbar.tsx';
import { ProblemSolutionSection } from '../components/landing/ProblemSolutionSection.tsx';
import { ProductShowcase } from '../components/landing/ProductShowcase.tsx';
import { ProfessionalEcosystemSection } from '../components/landing/ProfessionalEcosystemSection.tsx';
import { ResponsibleDataSection } from '../components/landing/ResponsibleDataSection.tsx';
import { WorkflowSection } from '../components/landing/WorkflowSection.tsx';

export function LandingPage() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[var(--edx-canvas)] text-[var(--edx-ink)] flex flex-col">
        <LandingNavbar />
        <main className="flex-1">
          <HeroSection />
          <ProblemSolutionSection />
          <WorkflowSection />
          <ProductShowcase />
          <AIIntelligenceSection />
          <ProfessionalEcosystemSection />
          <ResponsibleDataSection />
          <FinalCTA />
        </main>
        <LandingFooter />
      </div>
    </MotionConfig>
  );
}

export default LandingPage;
