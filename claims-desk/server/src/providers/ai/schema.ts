import { z } from 'zod';

export const FIELD_KEYS = [
  'patientName', 'age', 'insurer', 'tpa', 'memberId', 'validUntil',
  'doctorName', 'illness', 'illnessSince', 'treatment', 'testName', 'testDate',
] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

const DATE_FIELDS: FieldKey[] = ['validUntil', 'illnessSince', 'testDate'];
const text = z.string().trim().max(300).nullable();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').nullable();

export const FieldsSchema = z.object({
  patientName: text,
  age: z.number().int().min(0).max(130).nullable(),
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
}).strict();
export type Fields = z.infer<typeof FieldsSchema>;

export const DOC_TYPES = ['POLICY_CARD', 'PHOTO_ID', 'DOCTOR_NOTE', 'TEST_REPORT', 'OTHER'] as const;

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
