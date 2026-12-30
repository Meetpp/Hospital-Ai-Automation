import { useState, type FormEvent } from 'react';
import { recordPayment, writeOffRest, type ClaimDetail, type Deduction, type DeductionAction } from '../../api/client';
import { CheckList } from '../../components/CheckList';
import { Icon } from '../../components/Icon';
import { dateText, rupees } from '../../format';

type Props = { claim: ClaimDetail; onChange: (c: ClaimDetail) => void };
const ACTION_LABEL: Record<DeductionAction, string> = { PATIENT: 'Collect from patient', WRITE_OFF: 'Write off', DISPUTE: 'Dispute: still owed' };
const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, local date

export function PaymentStep({ claim, onChange }: Props) {
  if (!claim.money) {
    return (
      <>
        <div className="panel-head"><h2>Payment</h2></div>
        <p className="alert alert-muted">{claim.status === 'CLOSED' ? 'This claim is closed.' : 'Record the payment here after the final claim is sent.'}</p>
      </>
    );
  }
  const m = claim.money.summary;
  const open = claim.status === 'FINAL_SENT' || claim.status === 'PAID_SHORT';

  return (
    <>
      <div className="panel-head">
        <h2>Payment</h2>
        {claim.status === 'SETTLED' && <span className="pill pill-ok"><Icon name="check" size={14} /> Settled</span>}
      </div>
      <div className="money">
        <div><span>Claimed</span><b>{rupees(m.claimed)}</b></div>
        <div><span>Paid</span><b>{rupees(m.paid)}</b></div>
        <div><span>Patient to pay</span><b>{rupees(m.patientDue)}</b></div>
        <div><span>Written off</span><b>{rupees(m.writtenOff)}</b></div>
        <div className={m.missing > 0 ? 'money-missing' : 'money-ok'}><span>Missing</span><b>{rupees(m.missing)}</b></div>
      </div>
      <CheckList checks={claim.money.checks} title="Where the money went" />

      {claim.payments.length > 0 && (
        <table className="list payments">
          <thead><tr><th>Date</th><th>Paid</th><th>UTR</th><th>Deductions</th></tr></thead>
          <tbody>
            {claim.payments.map((p) => (
              <tr key={p.id}>
                <td>{dateText(p.paidOn)}</td>
                <td>{rupees(p.amount)}</td>
                <td className="mono">{p.utr ?? '—'}</td>
                <td>{p.deductions.length ? p.deductions.map((d, i) => <div key={i}>{rupees(d.amount)} · {d.reason} <span className="sub">({ACTION_LABEL[d.action]})</span></div>) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* A new key after each saved payment gives a fresh, empty form. */}
      {open && <PaymentForm key={claim.payments.length} claim={claim} onChange={onChange} />}
      {claim.status === 'PAID_SHORT' && <WriteOff claim={claim} onChange={onChange} />}
    </>
  );
}

function PaymentForm({ claim, onChange }: Props) {
  const [amount, setAmount] = useState('');
  const [paidOn, setPaidOn] = useState(today);
  const [utr, setUtr] = useState('');
  const [deductions, setDeductions] = useState<{ reason: string; amount: string; action: DeductionAction }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setRow = (i: number, patch: Partial<(typeof deductions)[number]>) => setDeductions((ds) => ds.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const ds: Deduction[] = deductions.map((d) => ({ reason: d.reason, amount: Number(d.amount), action: d.action }));
      onChange(await recordPayment(claim.id, { amount: Number(amount || 0), paidOn, utr: utr.trim() || null, deductions: ds, note: null }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="form pay-form" onSubmit={onSubmit}>
      <h3>Record a payment</h3>
      <p className="sub">Copy the figures from the insurer's settlement letter and your bank statement.</p>
      <div className="fields">
        <label className="field"><span className="field-label">Amount received (₹)</span>
          <input type="number" min={0} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
        </label>
        <label className="field"><span className="field-label">Paid on</span>
          <input type="date" value={paidOn} max={today()} onChange={(e) => setPaidOn(e.target.value)} required />
        </label>
        <label className="field span-2"><span className="field-label">Bank reference (UTR)</span>
          <input value={utr} onChange={(e) => setUtr(e.target.value)} maxLength={60} placeholder="From the bank statement" />
        </label>
      </div>
      <div className="deductions">
        <span className="field-label">Deductions on the settlement letter</span>
        {deductions.map((d, i) => (
          <div key={i} className="deduction">
            <input aria-label={`Deduction ${i + 1} reason`} value={d.reason} onChange={(e) => setRow(i, { reason: e.target.value })} placeholder="What for" required minLength={3} maxLength={200} />
            <input aria-label={`Deduction ${i + 1} amount`} type="number" min={1} step={1} value={d.amount} onChange={(e) => setRow(i, { amount: e.target.value })} placeholder="₹" required />
            <select aria-label={`Deduction ${i + 1} action`} value={d.action} onChange={(e) => setRow(i, { action: e.target.value as DeductionAction })}>
              {(Object.keys(ACTION_LABEL) as DeductionAction[]).map((a) => <option key={a} value={a}>{ACTION_LABEL[a]}</option>)}
            </select>
            <button type="button" className="btn btn-small" onClick={() => setDeductions((ds) => ds.filter((_, j) => j !== i))} aria-label={`Remove deduction ${i + 1}`}>Remove</button>
          </div>
        ))}
        <button type="button" className="link small" onClick={() => setDeductions((ds) => [...ds, { reason: '', amount: '', action: 'PATIENT' }])}>+ Add a deduction</button>
      </div>
      {error && <p className="alert alert-block" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn btn-primary" disabled={busy || (!amount && deductions.length === 0)}><Icon name="check" size={16} /> {busy ? 'Saving…' : 'Record payment'}</button>
      </div>
    </form>
  );
}

function WriteOff({ claim, onChange }: Props) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      onChange(await writeOffRest(claim.id, reason));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <form className="close-form" onSubmit={onSubmit}>
      <p className="sub">If the missing {rupees(claim.money!.summary.missing)} will not come, write it off. This settles the claim.</p>
      <label>Why is it written off?
        <input value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={200} required />
      </label>
      {error && <p className="alert alert-block" role="alert">{error}</p>}
      <div className="actions"><button className="btn btn-danger" disabled={busy}>Write off and settle</button></div>
    </form>
  );
}
