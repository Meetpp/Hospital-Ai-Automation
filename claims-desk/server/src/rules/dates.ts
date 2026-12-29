/** Today's date in India as YYYY-MM-DD. */
export function todayIso(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
}

/** Add days to a YYYY-MM-DD date. */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const toIsoDate = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
export const fromIsoDate = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);
