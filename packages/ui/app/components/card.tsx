import type { HTMLAttributes } from 'react';

import { cn } from '@/lib/utils';

type CardProps = HTMLAttributes<HTMLElement> & {
  as?: 'div' | 'article' | 'section' | 'details';
};

export function Card({ as: Component = 'div', className, ...props }: CardProps) {
  return (
    <Component
      {...props}
      className={cn('rounded-2xl border border-white/10 bg-white/4 backdrop-blur-sm', className)}
    />
  );
}
