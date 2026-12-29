export const UNKNOWN = 'Check with the insurer';
export const rupees = (n: number | null | undefined) => (n === null || n === undefined ? null : `₹${n.toLocaleString('en-IN')}`);
export const dateText = (iso: string | null | undefined) =>
  iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null;
export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
