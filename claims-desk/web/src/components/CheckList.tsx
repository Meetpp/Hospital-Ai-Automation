import type { Check } from '../api/client';
import { Icon } from './Icon';

const ICON = { OK: 'check', WARNING: 'alert', BLOCK: 'block' } as const;
const LEVEL = { OK: 'Passed', WARNING: 'Warning', BLOCK: 'Stops the claim' } as const;
const TITLE: Record<string, string> = {
  POLICY_DATES: 'Policy dates',
  NAME_MATCH: 'Patient name',
  COVER_LEFT: 'Cover left',
  ROOM_RENT: 'Room rent',
  PAPERS_CONFIRMED: 'Papers',
  UNCLEAR_FIELDS: 'Unclear details',
  NAME_ON_PAPERS: 'Name on papers',
  PAYER_ADDRESS: 'PA address',
  REPLY_MATCH: 'Right patient',
  REPLY_DECISION: 'Decision',
  ANSWERS: 'Answers',
  NEW_AMOUNT: 'New amount',
  FINAL_PAPERS: 'Final papers',
  STAY_DATES: 'Stay dates',
  BILL_TOTAL: 'Bill total',
  MONEY_MISSING: 'Missing money',
  MONEY_OVER: 'Amounts',
  PATIENT_DUE: 'Patient to pay',
};

export function CheckList({ checks, title = 'Checks' }: { checks: Check[]; title?: string }) {
  if (checks.length === 0) return null;
  const blocks = checks.filter((c) => c.level === 'BLOCK').length;
  const warns = checks.filter((c) => c.level === 'WARNING').length;
  return (
    <div className="checks">
      <div className="checks-head">
        <h3>{title}</h3>
        <span className="sub">
          {blocks ? `${blocks} stop${blocks > 1 ? 's' : ''}` : 'Nothing stops the claim'}
          {warns ? ` · ${warns} warning${warns > 1 ? 's' : ''}` : ''}
        </span>
      </div>
      <ul>
        {checks.map((c) => (
          <li key={c.code} className={`check check-${c.level.toLowerCase()}`}>
            <span className="check-icon"><Icon name={ICON[c.level]} size={16} /></span>
            <span>
              <b>{TITLE[c.code] ?? c.code}</b> <span className="check-level">{LEVEL[c.level]}</span>
              <span className="check-msg">{c.message}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
