import type { LucideIcon } from 'lucide-react';
import { Card, CardContent } from './card';
import { cn } from '@/lib/utils';

interface StatCardProps {
  title: string;
  value: string;
  subtitle?: string;
  icon: LucideIcon;
  tone?: 'default' | 'success' | 'warning' | 'destructive' | 'info';
}

const toneClasses = {
  default: 'bg-slate-100 text-slate-700',
  success: 'bg-emerald-50 text-emerald-700',
  warning: 'bg-amber-50 text-amber-700',
  destructive: 'bg-red-50 text-red-700',
  info: 'bg-sky-50 text-sky-700',
};

export function StatCard({ title, value, subtitle, icon: Icon, tone = 'default' }: StatCardProps) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-muted-foreground">{title}</p>
            <p className="mt-1.5 truncate text-xl font-bold tracking-tight text-foreground">
              {value}
            </p>
            {subtitle && (
              <p className="mt-1 truncate text-[11px] text-muted-foreground">{subtitle}</p>
            )}
          </div>
          <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-md', toneClasses[tone])}>
            <Icon className="h-4 w-4" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
