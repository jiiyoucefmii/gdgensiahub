// Accounts with infinite points: a comma-separated list of emails in INFINITE_AURA.
const emails = new Set(
  (process.env.INFINITE_AURA ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
);
export const hasAura = (email: string) => emails.has(email.toLowerCase());
