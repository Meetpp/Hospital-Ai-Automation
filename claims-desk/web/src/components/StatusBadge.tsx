import type { ClaimStatus } from '../api/client';

export const STATUS_LABEL: Record<ClaimStatus, string> = {
  POLICY_CHECK: 'Policy check',
  PA_PREPARING: 'Preparing PA',
  PA_READY: 'PA ready',
  PA_SENT: 'PA sent',
  PA_APPROVED: 'Approved',
  PA_QUERY: 'Insurer query',
  PA_DENIED: 'Denied',
  FINAL_PREPARING: 'Final claim',
  FINAL_READY: 'Final ready',
  FINAL_SENT: 'Final sent',
  PAID_SHORT: 'Paid short',
  SETTLED: 'Settled',
  CLOSED: 'Closed',
};

export function StatusBadge({ status }: { status: ClaimStatus }) {
  return (
    <span className={`badge badge-${status.toLowerCase()}`}>
      <span className="dot" aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  );
}
