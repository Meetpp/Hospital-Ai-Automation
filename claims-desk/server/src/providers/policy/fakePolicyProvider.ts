import { addDays, todayIso } from '../../rules/dates.js';
import type { PolicyProvider, PolicyResult, PolicySearch } from './types.js';

type FakeRow = { mobile: string } & Omit<PolicyResult, 'source' | 'validFrom' | 'validUntil' | 'inForce' | 'productName' | 'payerId' | 'externalId'> & { fromDays: number; untilDays: number };

const B = { insurer: 'Sample Health B', tpa: 'Sample TPA' };
const A = { insurer: 'Sample Health A', tpa: null };

/** Made-up policies from the build plan. Dates are worked out from today so the expired one stays expired. */
const ROWS: FakeRow[] = [
  { mobile: '9000000001', ...B, memberId: 'B-77302', holderName: 'Neha Kapoor', fromDays: -180, untilDays: 185, coverLeft: 300000, roomRentLimit: 5000, coPayPercent: 0 },
  { mobile: '9000000002', ...A, memberId: 'A-20418', holderName: 'Arun Das', fromDays: -100, untilDays: 265, coverLeft: 20000, roomRentLimit: 6000, coPayPercent: 10 },
  { mobile: '9000000003', ...B, memberId: 'B-55110', holderName: 'Meena Joshi', fromDays: -50, untilDays: 315, coverLeft: 250000, roomRentLimit: 2000, coPayPercent: 0 },
  { mobile: '9000000004', ...A, memberId: 'A-90871', holderName: 'Vikram Singh', fromDays: -395, untilDays: -30, coverLeft: 150000, roomRentLimit: 4000, coPayPercent: 0 },
  // 9000000005 has no policy.
  { mobile: '9000000006', ...B, memberId: 'B-61001', holderName: 'Kavita Nair', fromDays: -20, untilDays: 345, coverLeft: 400000, roomRentLimit: 5000, coPayPercent: 0 },
  { mobile: '9000000006', ...B, memberId: 'B-61002', holderName: 'Rohan Nair', fromDays: -20, untilDays: 345, coverLeft: 400000, roomRentLimit: 5000, coPayPercent: 0 },
];

export class FakePolicyProvider implements PolicyProvider {
  async search({ type, value }: PolicySearch): Promise<PolicyResult[]> {
    const v = value.trim().toUpperCase();
    const today = todayIso();
    return ROWS.filter((r) => (type === 'MOBILE' ? r.mobile === v : r.memberId?.toUpperCase() === v)).map(
      ({ mobile: _m, fromDays, untilDays, ...rest }) => ({
        ...rest,
        validFrom: addDays(today, fromDays),
        validUntil: addDays(today, untilDays),
        inForce: null,
        productName: null,
        payerId: null,
        externalId: null,
        source: 'FAKE' as const,
      }),
    );
  }
}
