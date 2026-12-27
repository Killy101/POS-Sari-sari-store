import type { LucideIcon } from 'lucide-react';
import { Card, CardContent } from './card';
import { cn } from '@/lib/utils';

interface StatCardProps {
  title: string;
  value: string;
  subtitle?: string;
  icon: LucideIcon;
  tone?: 'default' | 'success' | 'warning' | 'destructive' | 'info';
  compact?: boolean;
}

const toneClasses = {
  default: 'bg-slate-100 text-slate-700',
  success: 'bg-emerald-50 text-emerald-700',
  warning: 'bg-amber-50 text-amber-700',
  destructive: 'bg-red-50 text-red-700',
  info: 'bg-sky-50 text-sky-700',
};

export function StatCard({
  title,
  value,
  subtitle,
  icon: Icon,
  tone = 'default',
  compact = false,
}: StatCardProps) {
  return (
    <Card>
      <CardContent className={compact ? 'p-2.5' : 'p-4'}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p
              className={cn(
                'truncate font-medium text-muted-foreground',
                compact ? 'text-[11px] leading-tight' : 'text-xs'
              )}
            >
              {title}
            </p>
            <p
              className={cn(
                'truncate font-bold tracking-tight text-foreground',
                compact ? 'mt-0.5 text-base leading-tight' : 'mt-1.5 text-xl'
              )}
            >
              {value}
            </p>
            {subtitle && (
              <p
                className={cn(
                  'truncate text-muted-foreground',
                  compact ? 'mt-0.5 text-[10px] leading-tight' : 'mt-1 text-[11px]'
                )}
              >
                {subtitle}
              </p>
            )}
          </div>
          <div
            className={cn(
              'flex shrink-0 items-center justify-center rounded-md',
              compact ? 'h-7 w-7' : 'h-9 w-9',
              toneClasses[tone]
            )}
          >
            <Icon className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
