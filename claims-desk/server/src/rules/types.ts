export type CheckLevel = 'OK' | 'WARNING' | 'BLOCK';
export interface CheckResult {
  code: string;
  level: CheckLevel;
  message: string;
}
export const UNKNOWN = 'Check with the insurer';
