import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Menu, X } from 'lucide-react';

const NAV_LINKS = [
  { href: '#how-it-works', label: 'How It Works' },
  { href: '#product', label: 'Product' },
  { href: '#ai-intelligence', label: 'AI Intelligence' },
  { href: '#responsible-data', label: 'Responsible Data' },
];

export function LandingNavbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 bg-[var(--edx-surface)] border-b border-[var(--edx-border)]">
      <div className="max-w-[var(--edx-container-max)] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#top"
          className="font-display text-lg font-bold tracking-tight text-[var(--edx-ink)] whitespace-nowrap shrink-0"
        >
          EDXSO
        </a>

        {/* Zone 2: Clean single-line anchor links */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-sm font-medium text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)] transition-colors whitespace-nowrap shrink-0"
            >
              {link.label}
            </a>
          ))}
        </nav>

        {/* Zone 3: Single Primary Action + Mobile Drawer Toggle */}
        <div className="flex items-center gap-3 shrink-0">
          <Link
            to="/app"
            className="hidden sm:inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)] transition-colors whitespace-nowrap shrink-0"
          >
            Get Started
          </Link>

          <button
            type="button"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-[var(--edx-radius-md)] border border-[var(--edx-border)] text-[var(--edx-ink)] bg-[var(--edx-surface)] cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Panel */}
      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-[var(--edx-border)] bg-[var(--edx-surface)] px-4 py-4 space-y-1"
        >
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={() => setMobileMenuOpen(false)}
              className="block px-3 py-3 text-sm font-medium text-[var(--edx-ink-secondary)] hover:text-[var(--edx-ink)] hover:bg-[var(--edx-surface-subtle)] rounded-[var(--edx-radius-md)]"
            >
              {link.label}
            </a>
          ))}
          <div className="pt-2">
            <Link
              to="/app"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center justify-center w-full px-4 py-3 text-sm font-semibold text-[var(--edx-accent-ink)] bg-[var(--edx-accent)] hover:bg-[var(--edx-accent-hover)] rounded-[var(--edx-radius-md)]"
            >
              Get Started
            </Link>
          </div>
        </nav>
      )}
    </header>
  );
}
