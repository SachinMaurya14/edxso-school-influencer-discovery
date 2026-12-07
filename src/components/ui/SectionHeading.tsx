interface SectionHeadingProps {
  eyebrow: string;
  title: string;
  description?: string;
  align?: 'left' | 'center';
}

export function SectionHeading({
  eyebrow,
  title,
  description,
  align = 'left',
}: SectionHeadingProps) {
  const isCentered = align === 'center';
  return (
    <div className={isCentered ? 'max-w-2xl mx-auto text-center space-y-3' : 'max-w-2xl space-y-3'}>
      <p className="font-data text-xs font-medium tracking-wide text-[var(--edx-accent)]">
        {eyebrow}
      </p>
      <h2 className="font-display text-2xl sm:text-3xl lg:text-[2.125rem] font-bold tracking-[-0.025em] leading-[1.16] text-[var(--edx-ink)] text-balance">
        {title}
      </h2>
      {description && (
        <p className="text-base leading-relaxed text-[var(--edx-ink-secondary)]">
          {description}
        </p>
      )}
    </div>
  );
}
