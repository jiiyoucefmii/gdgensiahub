import { CLUB } from '../../shared/constants';

const DAY = 864e5;

/** Today as YYYY-MM-DD in local time. */
export function todayIso(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * DAY);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const parseDay = (iso: string) => new Date(iso.slice(0, 10) + 'T12:00:00');

export function addDays(iso: string, n: number) {
  const d = parseDay(iso);
  d.setDate(d.getDate() + n);
  return isoOf(d);
}

export function daysUntil(iso: string) {
  return Math.round((parseDay(iso).getTime() - parseDay(todayIso()).getTime()) / DAY);
}

export function fmtDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) {
  if (!iso) return '';
  const d = parseDay(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-GB', { ...opts, ...(sameYear || opts.year ? {} : { year: 'numeric' }) });
}

export function fmtRange(start: string, end: string) {
  if (start === end) return fmtDate(start, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const s = parseDay(start);
  const e = parseDay(end);
  if (s.getMonth() === e.getMonth())
    return `${s.getDate()}–${e.getDate()} ${e.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}`;
  return `${fmtDate(start)} – ${fmtDate(end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

export function dueLabel(iso: string | null, done = false): { text: string; tone: '' | 'late' | 'soon' } {
  if (!iso) return { text: 'No date', tone: '' };
  const n = daysUntil(iso);
  if (done) return { text: fmtDate(iso), tone: '' };
  if (n < 0) return { text: n === -1 ? 'Yesterday' : `${-n} days late`, tone: 'late' };
  if (n === 0) return { text: 'Today', tone: 'soon' };
  if (n === 1) return { text: 'Tomorrow', tone: 'soon' };
  if (n < 7) return { text: `In ${n} days`, tone: n <= 3 ? 'soon' : '' };
  return { text: fmtDate(iso), tone: '' };
}

export function countdown(start: string, end: string) {
  const s = daysUntil(start);
  const e = daysUntil(end);
  if (e < 0) return 'Finished';
  if (s <= 0) return 'Happening now';
  return `D-${s}`;
}

export function timeAgo(iso: string) {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d} d ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

const nf = new Intl.NumberFormat('en-US');
export const money = (n: number) => `${nf.format(Math.round(n))} ${CLUB.currency}`;
export const compactMoney = (n: number) =>
  `${new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n)} ${CLUB.currency}`;
export const num = (n: number) => nf.format(n);

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('');

export const firstName = (name: string) => name.split(/\s+/)[0];

export function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

export function generatePassword() {
  const words = ['Pixel', 'Kotlin', 'Gemini', 'Flutter', 'Android', 'Chrome', 'Firebase', 'Tensor', 'Cloud', 'Dart'];
  const w = words[Math.floor(Math.random() * words.length)];
  const n = Math.floor(1000 + Math.random() * 9000);
  const s = '!#%&*'[Math.floor(Math.random() * 5)];
  return `${w}${s}${n}`;
}
