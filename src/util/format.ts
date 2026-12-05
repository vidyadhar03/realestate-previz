import { format, parseISO } from 'date-fns';

export const fmtDay = (iso: string) => format(parseISO(iso), 'EEE d MMM');
export const fmtLong = (iso: string) => format(parseISO(iso), 'EEE d MMM yyyy');
export function fmtRange(a: string, b: string): string {
  const x = parseISO(a);
  const y = parseISO(b);
  if (format(x, 'yyyyMM') === format(y, 'yyyyMM')) return `${format(x, 'd')} – ${format(y, 'd MMM yyyy')}`;
  if (format(x, 'yyyy') === format(y, 'yyyy')) return `${format(x, 'd MMM')} – ${format(y, 'd MMM yyyy')}`;
  return `${format(x, 'd MMM yyyy')} – ${format(y, 'd MMM yyyy')}`;
}
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
