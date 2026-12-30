import { z } from 'zod';

export const FIELD_KEYS = [
  'patientName', 'age', 'insurer', 'tpa', 'memberId', 'validUntil',
  'doctorName', 'illness', 'illnessSince', 'treatment', 'testName', 'testDate',
  'admissionDate', 'dischargeDate', 'billNo', 'billTotal',
] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

const DATE_FIELDS: FieldKey[] = ['validUntil', 'illnessSince', 'testDate', 'admissionDate', 'dischargeDate'];
/** Fields that hold whole numbers, not text. */
export const NUMBER_FIELDS: FieldKey[] = ['age', 'billTotal'];
// A field the AI leaves out means "not on the paper": null. Unknown extra fields are still refused (strict).
const text = z.string().trim().max(300).nullable().default(null);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').nullable().default(null);

export const FieldsSchema = z.object({
  patientName: text,
  age: z.number().int().min(0).max(130).nullable().default(null),
  insurer: text,
  tpa: text,
  memberId: text,
  validUntil: date,
  doctorName: text,
  illness: text,
  illnessSince: date,
  treatment: text,
  testName: text,
  testDate: date,
  admissionDate: date,
  dischargeDate: date,
  billNo: text,
  billTotal: z.number().int().min(0).max(100_000_000).nullable().default(null),
}).strict();
export type Fields = z.infer<typeof FieldsSchema>;

export const DOC_TYPES = ['POLICY_CARD', 'PHOTO_ID', 'DOCTOR_NOTE', 'TEST_REPORT', 'FINAL_BILL', 'DISCHARGE_SUMMARY', 'OTHER'] as const;

/** The only answer shape accepted from any AI. Anything else is retried once, then the paper is FAILED. */
export const ReadResultSchema = z.object({
  type: z.enum(DOC_TYPES),
  fields: FieldsSchema,
  unclearFields: z.array(z.enum(FIELD_KEYS)).max(FIELD_KEYS.length),
}).strict();
export type ReadResult = z.infer<typeof ReadResultSchema>;

export const isDateField = (k: FieldKey) => DATE_FIELDS.includes(k);
export const emptyFields = (): Fields => Object.fromEntries(FIELD_KEYS.map((k) => [k, null])) as Fields;

/** Facts for the PA email. Only confirmed details go in. null means not known. */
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

export const PaEmailSchema = z.object({
  subject: z.string().trim().min(5).max(200),
  body: z.string().trim().min(20).max(3000),
  missing: z.array(z.string().trim().min(1).max(120)).max(20),
}).strict();
export type PaEmail = z.infer<typeof PaEmailSchema>;

/** Facts for the final claim after discharge (B3). Confirmed facts only. */
export interface FinalClaimFacts {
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

/** Facts for a follow-up email (B2): an answer to the insurer's question, or a request for a higher amount. Confirmed facts only. */
export interface FollowUpFacts {
  kind: 'QUERY_ANSWER' | 'ENHANCEMENT';
  patientName: string;
  memberId: string | null;
  insurer: string | null;
  tpa: string | null;
  insurerRef: string | null;
  treatment: string | null;
  /** QUERY_ANSWER: each question with the answer staff wrote. */
  answers: { question: string; answer: string }[];
  /** ENHANCEMENT: what was approved, the new total asked for, and why. */
  approvedAmount: number | null;
  newExpectedCost: number | null;
  extraDays: number | null;
  reason: string | null;
  attachedPapers: string[];
}

/** The insurer's reply as the AI read it. Staff check it before anything changes. */
export const ReplyResultSchema = z.object({
  decision: z.enum(['APPROVED', 'QUERY', 'DENIED']),
  approvedAmount: z.number().int().min(0).nullable(),
  referenceNo: z.string().trim().max(100).nullable(),
  patientName: z.string().trim().max(200).nullable(),
  memberId: z.string().trim().max(100).nullable(),
  questions: z.array(z.string().trim().min(1).max(500)).max(20),
  denialReason: z.string().trim().max(1000).nullable(),
}).strict();
export type ReplyResult = z.infer<typeof ReplyResultSchema>;
