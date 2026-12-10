export type CountEntry = { name: string; count: number };

export type PostingPeriod = 'early bird' | 'noon' | 'late owl';

export function classifyPostingHour(hour: number): PostingPeriod {
  if (hour >= 6 && hour < 10) return 'early bird';
  if (hour >= 10 && hour < 18) return 'noon';
  return 'late owl';
}

export function averagePostingHour(hours: number[]): number {
  if (!hours.length) return 12;
  return hours.reduce((total, hour) => total + hour, 0) / hours.length;
}

export function formatPostingHour(hour: number): string {
  const rounded = Math.round(hour) % 24;
  const suffix = rounded >= 12 ? 'pm' : 'am';
  const display = rounded % 12 || 12;
  return `${display}${suffix}`;
}

export function topCountEntries(counts: Map<string, number>, limit = 5): CountEntry[] {
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }));
}
