import { namesMatch } from './names.js';
import { todayIso } from './dates.js';
import { UNKNOWN, type CheckResult } from './types.js';

export interface PolicyFacts {
  holderName: string | null;
  validFrom: string | null; // YYYY-MM-DD
  validUntil: string | null;
  coverLeft: number | null;
  roomRentLimit: number | null;
  inForce?: boolean | null;
}
export interface ClaimFacts {
  patientName: string;
  expectedCost: number | null;
  roomRentPerDay: number | null;
  nameConfirmed: boolean;
}

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/**
 * Fixed rules, no AI. null means "not known": it is never shown as OK.
 * A hard BLOCK (POLICY_DATES) stops the claim. NAME_MATCH blocks until staff confirm.
 */
export function checkPolicy(policy: PolicyFacts, claim: ClaimFacts, today = todayIso()): CheckResult[] {
  const results: CheckResult[] = [];

  // 1. Policy covers today's date. The insurer's live "not in force" answer always wins.
  if (policy.inForce === false) {
    results.push({ code: 'POLICY_DATES', level: 'BLOCK', message: 'The insurer says this policy is not in force. It cannot be used.' });
  } else if (policy.inForce === true && !policy.validUntil) {
    results.push({ code: 'POLICY_DATES', level: 'OK', message: 'The insurer says the policy is in force today (checked live).' });
  } else if (!policy.validUntil) {
    results.push({ code: 'POLICY_DATES', level: 'WARNING', message: `End date not known. ${UNKNOWN}.` });
  } else if (policy.validUntil < today) {
    results.push({ code: 'POLICY_DATES', level: 'BLOCK', message: `Policy ended on ${policy.validUntil}. It cannot be used.` });
  } else if (policy.validFrom && policy.validFrom > today) {
    results.push({ code: 'POLICY_DATES', level: 'BLOCK', message: `Policy starts on ${policy.validFrom}. It does not cover today.` });
  } else if (!policy.validFrom) {
    results.push({ code: 'POLICY_DATES', level: 'WARNING', message: `Start date not known. ${UNKNOWN}.` });
  } else {
    results.push({ code: 'POLICY_DATES', level: 'OK', message: `Policy covers today (until ${policy.validUntil}).` });
  }

  // 2. Patient name matches the policy
  if (namesMatch(policy.holderName, claim.patientName)) {
    results.push({ code: 'NAME_MATCH', level: 'OK', message: 'Patient name matches the policy.' });
  } else if (claim.nameConfirmed) {
    results.push({ code: 'NAME_MATCH', level: 'OK', message: `Names differ ("${policy.holderName ?? 'not known'}"), but staff confirmed it is the same person.` });
  } else {
    results.push({
      code: 'NAME_MATCH',
      level: 'BLOCK',
      message: `Policy name "${policy.holderName ?? 'not known'}" does not match patient "${claim.patientName}". Confirm it is the same person.`,
    });
  }

  // 3. Cover left is at least the expected cost
  if (policy.coverLeft === null) {
    results.push({ code: 'COVER_LEFT', level: 'WARNING', message: `Cover left not known. ${UNKNOWN}.` });
  } else if (claim.expectedCost === null) {
    results.push({ code: 'COVER_LEFT', level: 'WARNING', message: `Expected cost not entered. Cover left is ${rupees(policy.coverLeft)}.` });
  } else if (policy.coverLeft < claim.expectedCost) {
    results.push({ code: 'COVER_LEFT', level: 'WARNING', message: `Cover left ${rupees(policy.coverLeft)} is lower than the expected cost ${rupees(claim.expectedCost)}.` });
  } else {
    results.push({ code: 'COVER_LEFT', level: 'OK', message: `Cover left ${rupees(policy.coverLeft)} is enough for ${rupees(claim.expectedCost)}.` });
  }

  // 4. Room rent is within the limit
  if (policy.roomRentLimit === null) {
    results.push({ code: 'ROOM_RENT', level: 'WARNING', message: `Room rent limit not known. ${UNKNOWN}.` });
  } else if (claim.roomRentPerDay === null) {
    results.push({ code: 'ROOM_RENT', level: 'WARNING', message: `Room rent not entered. Limit is ${rupees(policy.roomRentLimit)} a day.` });
  } else if (claim.roomRentPerDay > policy.roomRentLimit) {
    results.push({ code: 'ROOM_RENT', level: 'WARNING', message: `Room rent ${rupees(claim.roomRentPerDay)} a day is above the limit of ${rupees(policy.roomRentLimit)}.` });
  } else {
    results.push({ code: 'ROOM_RENT', level: 'OK', message: `Room rent ${rupees(claim.roomRentPerDay)} a day is within the limit of ${rupees(policy.roomRentLimit)}.` });
  }

  return results;
}

export const hasBlock = (checks: CheckResult[]) => checks.some((c) => c.level === 'BLOCK');
