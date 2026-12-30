/** Error from the server, with a message staff can read. */
export class ApiError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      headers: init?.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json', ...init.headers } : init?.headers,
    });
  } catch {
    throw new ApiError('NETWORK', 'Cannot reach the server. Is it running?');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(data?.error?.code ?? 'SERVER_ERROR', data?.error?.message ?? 'Something went wrong. Please try again.');
  }
  return data as T;
}

export interface Health {
  status: 'ok' | 'error';
  database: 'ok' | 'down';
  modes: { ai: string; policy: string; email: string };
}

export const getHealth = () => api<Health>('/health');

export type ClaimStatus = 'POLICY_CHECK' | 'PA_PREPARING' | 'PA_READY' | 'PA_SENT' | 'PA_APPROVED' | 'PA_QUERY' | 'PA_DENIED' | 'FINAL_PREPARING' | 'FINAL_READY' | 'FINAL_SENT' | 'PAID_SHORT' | 'SETTLED' | 'CLOSED';

export interface ClaimListItem {
  id: string;
  patientName: string;
  mobile: string | null;
  insurer: string | null;
  treatment: string | null;
  status: ClaimStatus;
  nextStep: string;
  createdAt: string;
}

export interface NewClaimInput {
  patientName: string;
  age?: number | null;
  mobile: string;
  doctorName?: string;
  treatment?: string;
  roomType?: string;
  roomRentPerDay?: number | null;
  expectedDays?: number | null;
  expectedCost?: number | null;
}

export const listClaims = () => api<{ claims: ClaimListItem[] }>('/claims').then((r) => r.claims);
export const createClaim = (input: NewClaimInput) =>
  api<{ claim: { id: string } }>('/claims', { method: 'POST', body: JSON.stringify(input) }).then((r) => r.claim);

export type CheckLevel = 'OK' | 'WARNING' | 'BLOCK';
export interface Check { code: string; level: CheckLevel; message: string }

export interface PolicyData {
  insurer: string | null;
  tpa: string | null;
  memberId: string | null;
  holderName: string | null;
  validFrom: string | null;
  validUntil: string | null;
  coverLeft: number | null;
  roomRentLimit: number | null;
  coPayPercent: number | null;
  inForce: boolean | null;
  productName: string | null;
  source: 'FAKE' | 'EKA' | 'MANUAL';
}

export interface ClaimDetail {
  id: string;
  status: ClaimStatus;
  nextStep: string;
  treatment: string | null;
  doctorName: string | null;
  roomType: string | null;
  roomRentPerDay: number | null;
  expectedDays: number | null;
  expectedCost: number | null;
  nameConfirmed: boolean;
  policyConfirmedAt: string | null;
  closeReason: string | null;
  approvedAmount: number | null;
  insurerRef: string | null;
  claimedAmount: number | null;
  createdAt: string;
  patient: { id: string; name: string; age: number | null; mobile: string | null };
  policy: (PolicyData & { id: string }) | null;
  payer: { name: string; type: 'INSURER' | 'TPA'; sendBy: 'EMAIL' | 'WEBSITE'; address: string | null } | null;
  checks: Check[];
  paperChecks: Check[];
  documents: DocumentItem[];
  messages: MessageItem[];
  replies: ReplyItem[];
  replyChecks: Check[];
  finalChecks: Check[];
  finalFacts: FinalFacts | null;
  payments: PaymentItem[];
  money: { summary: MoneySummary; checks: Check[] } | null;
  paFacts: PaFacts;
  emailTestMode: boolean;
  history: { id: string; actor: string; action: string; createdAt: string }[];
}

export type ManualPolicy = Omit<PolicyData, 'source' | 'inForce' | 'productName'>;
type ClaimRes = { claim: ClaimDetail };
const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });

export const getClaim = (id: string) => api<ClaimRes>(`/claims/${id}`).then((r) => r.claim);
export const searchPolicy = (id: string, type: 'MOBILE' | 'MEMBER_ID', value: string) =>
  api<{ results: PolicyData[] }>(`/claims/${id}/policy/search`, post({ type, value })).then((r) => r.results);
export const chooseSearchedPolicy = (id: string, memberId: string, source: 'FAKE' | 'EKA') =>
  api<ClaimRes>(`/claims/${id}/policy`, { method: 'PUT', body: JSON.stringify({ source, memberId }) }).then((r) => r.claim);
export const saveManualPolicy = (id: string, p: ManualPolicy) =>
  api<ClaimRes>(`/claims/${id}/policy`, { method: 'PUT', body: JSON.stringify({ source: 'MANUAL', ...p }) }).then((r) => r.claim);
export const confirmPolicy = (id: string, namesConfirmed: boolean) =>
  api<ClaimRes>(`/claims/${id}/policy/confirm`, post({ namesConfirmed })).then((r) => r.claim);
export const closeClaim = (id: string, reason: string) => api<ClaimRes>(`/claims/${id}/close`, post({ reason })).then((r) => r.claim);

export type DocType = 'POLICY_CARD' | 'PHOTO_ID' | 'DOCTOR_NOTE' | 'TEST_REPORT' | 'FINAL_BILL' | 'DISCHARGE_SUMMARY' | 'OTHER';
export type DocStatus = 'UPLOADED' | 'READING' | 'NEEDS_CHECK' | 'CONFIRMED' | 'FAILED';
export interface DocumentItem {
  id: string;
  type: DocType;
  mimeType: string;
  status: DocStatus;
  unclearFields: string[];
  extracted: { type: DocType; fields: Fields; unclearFields: FieldKey[] } | null;
  confirmed: Fields | null;
  nameConfirmed: boolean;
  readError: string | null;
  fileUrl: string;
  createdAt: string;
}

export const uploadDocument = (claimId: string, file: File, type: DocType) => {
  const body = new FormData();
  body.append('type', type);
  body.append('file', file);
  return api<{ document: DocumentItem }>(`/claims/${claimId}/documents`, { method: 'POST', body }).then((r) => r.document);
};

export const FIELD_KEYS = ['patientName', 'age', 'insurer', 'tpa', 'memberId', 'validUntil', 'doctorName', 'illness', 'illnessSince', 'treatment', 'testName', 'testDate', 'admissionDate', 'dischargeDate', 'billNo', 'billTotal'] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];
export const NUMBER_KEYS: FieldKey[] = ['age', 'billTotal'];
export type Fields = { [K in FieldKey]: K extends 'age' | 'billTotal' ? number | null : string | null };

export const confirmPaper = (docId: string, body: { type: DocType; fields: Fields; checkedFields: FieldKey[]; nameConfirmed: boolean }) =>
  api<{ document: DocumentItem }>(`/documents/${docId}/confirm`, { method: 'PATCH', body: JSON.stringify(body) }).then((r) => r.document);

export type MessageKind = 'PA_REQUEST' | 'QUERY_ANSWER' | 'ENHANCEMENT' | 'FINAL_CLAIM';
export interface MessageItem {
  id: string;
  kind: MessageKind;
  toAddress: string | null;
  subject: string;
  body: string;
  status: 'DRAFT' | 'OUT_OF_DATE' | 'SENT' | 'SUBMITTED';
  missing: string[];
  requestedAmount: number | null;
  replyId: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface PaFacts {
  patientName: string;
  age: number | null;
  insurer: string | null;
  tpa: string | null;
  memberId: string | null;
  policyValidUntil: string | null;
  doctorName: string | null;
  illness: string | null;
  illnessSince: string | null;
  treatment: string | null;
  tests: { name: string | null; date: string | null }[];
  roomType: string | null;
  roomRentPerDay: number | null;
  expectedDays: number | null;
  expectedCost: number | null;
  attachedPapers: string[];
}

export const draftPa = (claimId: string) => api<{ claim: ClaimDetail }>(`/claims/${claimId}/pa/draft`, { method: 'POST' }).then((r) => r.claim);
export const editMessage = (id: string, subject: string, body: string) =>
  api<{ message: MessageItem }>(`/messages/${id}`, { method: 'PATCH', body: JSON.stringify({ subject, body }) }).then((r) => r.message);
export const sendMessage = (id: string, idempotencyKey: string) =>
  api<{ claim: ClaimDetail }>(`/messages/${id}/send`, { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey } }).then((r) => r.claim);

export type ReplyDecision = 'APPROVED' | 'QUERY' | 'DENIED';
export interface ReplyFields {
  decision: ReplyDecision;
  approvedAmount: number | null;
  referenceNo: string | null;
  questions: string[];
  denialReason: string | null;
}
export interface ReplyItem {
  id: string;
  source: 'UPLOAD' | 'PASTE';
  mimeType: string | null;
  text: string | null;
  extracted: (ReplyFields & { patientName: string | null; memberId: string | null }) | null;
  confirmed: ReplyFields | null;
  decision: ReplyDecision | null;
  status: DocStatus;
  matchConfirmed: boolean;
  readError: string | null;
  fileUrl: string | null;
  createdAt: string;
}

export const addReplyFile = (claimId: string, file: File) => {
  const body = new FormData();
  body.append('file', file);
  return api<ClaimRes>(`/claims/${claimId}/replies`, { method: 'POST', body }).then((r) => r.claim);
};
export const addReplyText = (claimId: string, text: string) => api<ClaimRes>(`/claims/${claimId}/replies`, post({ text })).then((r) => r.claim);
export const confirmReply = (replyId: string, body: ReplyFields & { matchConfirmed: boolean }) =>
  api<ClaimRes>(`/replies/${replyId}/confirm`, { method: 'PATCH', body: JSON.stringify(body) }).then((r) => r.claim);

export type FollowUpInput =
  | { kind: 'QUERY_ANSWER'; answers: string[] }
  | { kind: 'ENHANCEMENT'; newExpectedCost: number; extraDays: number | null; reason: string };
export const draftFollowUp = (claimId: string, input: FollowUpInput) => api<ClaimRes>(`/claims/${claimId}/follow-up`, post(input)).then((r) => r.claim);

export interface FinalFacts {
  patientName: string;
  memberId: string | null;
  insurer: string | null;
  tpa: string | null;
  insurerRef: string | null;
  approvedAmount: number | null;
  admissionDate: string | null;
  dischargeDate: string | null;
  diagnosis: string | null;
  procedure: string | null;
  doctorName: string | null;
  billNo: string | null;
  billTotal: number | null;
  attachedPapers: string[];
}
export const startFinal = (claimId: string) => api<ClaimRes>(`/claims/${claimId}/final/start`, { method: 'POST' }).then((r) => r.claim);
export const draftFinal = (claimId: string) => api<ClaimRes>(`/claims/${claimId}/final/draft`, { method: 'POST' }).then((r) => r.claim);

export type DeductionAction = 'PATIENT' | 'WRITE_OFF' | 'DISPUTE';
export interface Deduction { reason: string; amount: number; action: DeductionAction }
export interface PaymentItem { id: string; amount: number; paidOn: string; utr: string | null; deductions: Deduction[]; note: string | null; createdAt: string }
export interface MoneySummary { claimed: number; paid: number; patientDue: number; writtenOff: number; disputed: number; missing: number }
export interface PaymentInput { amount: number; paidOn: string; utr: string | null; deductions: Deduction[]; note: string | null }
export const recordPayment = (claimId: string, input: PaymentInput) => api<ClaimRes>(`/claims/${claimId}/payments`, post(input)).then((r) => r.claim);
export const writeOffRest = (claimId: string, reason: string) => api<ClaimRes>(`/claims/${claimId}/write-off`, post({ reason })).then((r) => r.claim);

export interface MissingRow {
  claimId: string; patientName: string; insurer: string | null; insurerRef: string | null;
  reason: 'PAID_SHORT' | 'OVERDUE'; claimed: number; paid: number; disputed: number; missing: number; daysWaiting: number; finalSentAt: string | null;
}
export const getMissingMoney = () => api<{ rows: MissingRow[]; totalMissing: number; dueDays: number; waitingCount: number }>('/money/missing');
