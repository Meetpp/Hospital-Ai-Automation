import type { ClaimStatus } from '../api/client';

export const STATUS_LABEL: Record<ClaimStatus, string> = {
  POLICY_CHECK: 'Policy check',
  PA_PREPARING: 'Preparing PA',
  PA_READY: 'PA ready',
  PA_SENT: 'PA sent',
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
