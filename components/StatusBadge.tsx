import { cn, titleCase } from '@/lib/utils';

const TONES: Record<string, string> = {
  completed: 'green',
  ready: 'green',
  published: 'green',
  planned: 'blue',
  draft: 'neutral',
  writing: 'amber',
  auditing: 'amber',
  paused: 'amber',
  open: 'blue',
  escalating: 'amber',
  resolved: 'green',
  failed: 'red',
  stopped: 'neutral',
  running: 'amber',
  pending: 'neutral',
  passed: 'green',
  critical: 'red',
  minor: 'amber',
  protagonist: 'brass',
  antagonist: 'red',
  supporting: 'blue',
};

export function StatusBadge({
  status,
  label,
  tone,
  pulse = false,
  className,
}: {
  status?: string;
  label?: string;
  tone?: string;
  pulse?: boolean;
  className?: string;
}) {
  const key = status || 'neutral';
  const color = tone || TONES[key] || 'neutral';
  return (
    <span className={cn('badge', `badge-${color}`, pulse && 'badge-pulse', className)}>
      {pulse ? <span className="badge-dot" aria-hidden /> : null}
      {label || titleCase(status || '')}
    </span>
  );
}
