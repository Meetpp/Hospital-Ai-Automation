import { useCallback, useEffect, useState } from 'react';
import { getClaim, type ClaimDetail } from '../api/client';
import { Icon, type IconName } from '../components/Icon';
import { StatusBadge } from '../components/StatusBadge';
import { PolicyStep } from './claim/PolicyStep';
import { HistoryStep } from './claim/HistoryStep';
import { PapersStep } from './claim/PapersStep';
import { PaStep } from './claim/PaStep';
import { rupees } from '../format';

type StepKey = 'policy' | 'papers' | 'pa' | 'history';
const STEPS: { key: StepKey; label: string; icon: IconName }[] = [
  { key: 'policy', label: 'Policy', icon: 'shield' },
  { key: 'papers', label: 'Papers', icon: 'file' },
  { key: 'pa', label: 'PA request', icon: 'send' },
  { key: 'history', label: 'History', icon: 'clock' },
];

const STEP_STATE: Record<ClaimDetail['status'], Record<'policy' | 'papers' | 'pa', 'done' | 'current' | 'later'>> = {
  POLICY_CHECK: { policy: 'current', papers: 'later', pa: 'later' },
  CLOSED: { policy: 'current', papers: 'later', pa: 'later' },
  PA_PREPARING: { policy: 'done', papers: 'current', pa: 'later' },
  PA_READY: { policy: 'done', papers: 'done', pa: 'current' },
  PA_SENT: { policy: 'done', papers: 'done', pa: 'done' },
};
const stepState = (claim: ClaimDetail, key: StepKey) => (key === 'history' ? 'info' : STEP_STATE[claim.status][key]);

const defaultStep = (c: ClaimDetail): StepKey => (c.status === 'POLICY_CHECK' || c.status === 'CLOSED' ? 'policy' : c.status === 'PA_PREPARING' ? 'papers' : 'pa');

export function ClaimPage({ id }: { id: string }) {
  const [claim, setClaim] = useState<ClaimDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<StepKey | null>(null);

  const load = useCallback(() => getClaim(id).then(setClaim).catch((e: Error) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);

  const onChange = (c: ClaimDetail) => {
    if (c.status !== claim?.status) setStep(defaultStep(c));
    setClaim(c);
  };

  if (error) return <div className="card state state-error" role="alert">{error} <a href="#/">Back to claims</a></div>;
  if (!claim) return <div className="card state">Loading claim…</div>;

  const active = step ?? defaultStep(claim);
  const p = claim.patient;

  return (
    <>
      <a className="back" href="#/"><Icon name="back" size={16} /> All claims</a>
      <section className="card patient-head">
        <div className="patient-id">
          <span className="avatar avatar-lg" aria-hidden="true"><Icon name="user" size={22} /></span>
          <div>
            <h1>{p.name}</h1>
            <p className="sub">{[p.age !== null ? `${p.age} yrs` : null, p.mobile, claim.treatment].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        <div className="patient-meta">
          <StatusBadge status={claim.status} />
          <span className="sub">Next: {claim.nextStep}</span>
        </div>
        <dl className="facts">
          <div><dt>Doctor</dt><dd>{claim.doctorName ?? '—'}</dd></div>
          <div><dt>Room</dt><dd>{claim.roomType ?? '—'}{claim.roomRentPerDay !== null ? ` · ${rupees(claim.roomRentPerDay)}/day` : ''}</dd></div>
          <div><dt>Expected stay</dt><dd>{claim.expectedDays !== null ? `${claim.expectedDays} days` : '—'}</dd></div>
          <div><dt>Expected cost</dt><dd>{rupees(claim.expectedCost) ?? '—'}</dd></div>
        </dl>
      </section>

      <div className="claim-layout">
        <nav className="stepper" aria-label="Claim steps">
          {STEPS.map((s, i) => {
            const st = stepState(claim, s.key);
            return (
              <button key={s.key} className={`step step-${st}${active === s.key ? ' step-active' : ''}`} onClick={() => setStep(s.key)} aria-current={active === s.key ? 'step' : undefined}>
                <span className="step-num">{st === 'done' ? <Icon name="check" size={14} /> : s.key === 'history' ? <Icon name="clock" size={14} /> : i + 1}</span>
                <span className="step-label">{s.label}</span>
              </button>
            );
          })}
        </nav>
        <section className="card step-panel">
          {active === 'policy' && <PolicyStep claim={claim} onChange={onChange} />}
          {active === 'papers' && <PapersStep claim={claim} onReload={load} />}
          {active === 'pa' && <PaStep claim={claim} onChange={onChange} />}
          {active === 'history' && <HistoryStep history={claim.history} />}
        </section>
      </div>
    </>
  );
}
