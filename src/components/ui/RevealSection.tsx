import type { ReactNode } from 'react';
import { motion } from 'motion/react';

interface RevealSectionProps {
  children: ReactNode;
  id?: string;
  className?: string;
  delay?: number;
}

export function RevealSection({
  children,
  id,
  className = '',
  delay = 0,
}: RevealSectionProps) {
  return (
    <motion.section
      id={id}
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.36, delay, ease: [0.16, 1, 0.3, 1] }}
      className={className}
    >
      {children}
    </motion.section>
  );
}
