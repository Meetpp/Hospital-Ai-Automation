import { namesMatch } from './names.js';
import type { CheckResult } from './types.js';

export interface ReplyFacts {
  decision: 'APPROVED' | 'QUERY' | 'DENIED' | null;
  approvedAmount: number | null;
  patientName: string | null;
  memberId: string | null;
  questions: string[];
  denialReason: string | null;
  matchConfirmed: boolean;
}

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const sameId = (a: string | null, b: string | null) => !!a && !!b && a.replace(/\s/g, '').toUpperCase() === b.replace(/\s/g, '').toUpperCase();

/** Fixed rules, no AI, for the insurer's reply before staff confirm it. */
export function checkReply(r: ReplyFacts, claim: { patientName: string; memberId: string | null; expectedCost: number | null }): CheckResult[] {
  const out: CheckResult[] = [];

  // 1. The reply is about this patient
  if (sameId(r.memberId, claim.memberId) || namesMatch(r.patientName, claim.patientName)) {
    out.push({ code: 'REPLY_MATCH', level: 'OK', message: 'The reply is about this patient.' });
  } else if (r.matchConfirmed) {
    out.push({ code: 'REPLY_MATCH', level: 'OK', message: 'Staff confirmed the reply is about this patient.' });
  } else {
    out.push({
      code: 'REPLY_MATCH', level: 'BLOCK',
      message: `The reply names "${r.patientName ?? 'no name'}"${r.memberId ? ` (${r.memberId})` : ''}, not ${claim.patientName}${claim.memberId ? ` (${claim.memberId})` : ''}. Confirm it is about this patient.`,
    });
  }

  // 2. The decision has what staff need to act on
  if (!r.decision) out.push({ code: 'REPLY_DECISION', level: 'BLOCK', message: 'Choose what the insurer decided.' });
  else if (r.decision === 'APPROVED') {
    if (r.approvedAmount === null) out.push({ code: 'REPLY_DECISION', level: 'BLOCK', message: 'Enter the approved amount from the reply.' });
    else if (claim.expectedCost !== null && r.approvedAmount < claim.expectedCost) {
      out.push({ code: 'REPLY_DECISION', level: 'WARNING', message: `Approved ${rupees(r.approvedAmount)} is ${rupees(claim.expectedCost - r.approvedAmount)} less than the expected cost ${rupees(claim.expectedCost)}. Ask for more, or tell the patient they may pay the difference.` });
    } else out.push({ code: 'REPLY_DECISION', level: 'OK', message: `Approved ${rupees(r.approvedAmount)}.` });
  } else if (r.decision === 'QUERY') {
    out.push(r.questions.length
      ? { code: 'REPLY_DECISION', level: 'OK', message: `The insurer asked ${r.questions.length} question${r.questions.length > 1 ? 's' : ''}.` }
      : { code: 'REPLY_DECISION', level: 'BLOCK', message: 'Write down what the insurer asked.' });
  } else {
    out.push(r.denialReason
      ? { code: 'REPLY_DECISION', level: 'OK', message: `Denied: ${r.denialReason}` }
      : { code: 'REPLY_DECISION', level: 'WARNING', message: 'No reason was given for the denial. Ask the insurer for it.' });
  }
  return out;
}
