/** One policy found by a policy source. Dates are YYYY-MM-DD; null means not known. */
export interface PolicyResult {
  insurer: string | null;
  tpa: string | null;
  memberId: string | null;
  holderName: string | null;
  validFrom: string | null;
  validUntil: string | null;
  coverLeft: number | null;
  roomRentLimit: number | null;
  coPayPercent: number | null;
  /** The insurer's live answer: is the policy in force today? null = not known. */
  inForce: boolean | null;
  productName: string | null;
  payerId: string | null;
  externalId: string | null;
  source: 'FAKE' | 'EKA';
}

export type PolicySearch = { type: 'MOBILE' | 'MEMBER_ID'; value: string };

export interface PolicyProvider {
  search(input: PolicySearch): Promise<PolicyResult[]>;
}
