import { useState, type FormEvent } from 'react';
import {
  chooseSearchedPolicy, closeClaim, confirmPolicy, saveManualPolicy, searchPolicy,
  type ClaimDetail, type ManualPolicy, type PolicyData,
} from '../../api/client';
import { CheckList } from '../../components/CheckList';
import { Icon } from '../../components/Icon';
import { dateText, rupees, UNKNOWN } from '../../format';

type Props = { claim: ClaimDetail; onChange: (c: ClaimDetail) => void };

export function PolicyStep({ claim, onChange }: Props) {
  const [editing, setEditing] = useState(false);
  const canEdit = claim.status === 'POLICY_CHECK';

  if (canEdit && (!claim.policy || editing)) {
    return (
      <PolicyFinder
        claim={claim}
        onCancel={claim.policy ? () => setEditing(false) : undefined}
        onSaved={(c) => {
          setEditing(false);
          onChange(c);
        }}
      />
    );
  }

  return (
    <>
      <div className="panel-head">
        <h2>Policy</h2>
        {claim.policyConfirmedAt && <span className="pill pill-ok"><Icon name="check" size={14} /> Confirmed {dateText(claim.policyConfirmedAt)}</span>}
      </div>
      {claim.status === 'CLOSED' && (
        <p className="alert alert-muted">This claim is closed: {claim.closeReason ?? 'no reason given'}.</p>
      )}
      {claim.policy ? (
        <>
          <PolicySummary policy={claim.policy} payer={claim.payer} />
          <CheckList checks={claim.checks} />
          {canEdit && <ConfirmActions claim={claim} onChange={onChange} onChangePolicy={() => setEditing(true)} />}
        </>
      ) : (
        <p className="state">No policy was chosen.</p>
      )}
    </>
  );
}

function Value({ v }: { v: string | null }) {
  return v === null ? <span className="unknown">{UNKNOWN}</span> : <>{v}</>;
}

function PolicySummary({ policy, payer }: { policy: PolicyData; payer: ClaimDetail['payer'] }) {
  return (
    <dl className="policy-grid">
      <div><dt>Policy holder</dt><dd><Value v={policy.holderName} /></dd></div>
      <div><dt>Member ID</dt><dd className="mono"><Value v={policy.memberId} /></dd></div>
      <div><dt>Insurer</dt><dd><Value v={policy.insurer} /></dd></div>
      <div><dt>TPA</dt><dd>{policy.tpa ?? 'None'}</dd></div>
      {policy.productName && <div><dt>Product</dt><dd>{policy.productName}</dd></div>}
      {policy.inForce !== null && <div><dt>Insurer says</dt><dd>{policy.inForce ? 'In force today (checked live)' : 'Not in force'}</dd></div>}
      <div><dt>Valid</dt><dd><Value v={policy.validFrom || policy.validUntil ? `${dateText(policy.validFrom) ?? '?'} – ${dateText(policy.validUntil) ?? '?'}` : null} /></dd></div>
      <div><dt>Cover left</dt><dd><Value v={rupees(policy.coverLeft)} /></dd></div>
      <div><dt>Room rent limit</dt><dd><Value v={policy.roomRentLimit !== null ? `${rupees(policy.roomRentLimit)} a day` : null} /></dd></div>
      <div><dt>Co-pay</dt><dd><Value v={policy.coPayPercent !== null ? `${policy.coPayPercent}%` : null} /></dd></div>
      <div className="span-2">
        <dt>PA request goes to</dt>
        <dd>
          {payer ? (
            <>{payer.name} <span className="sub">· {payer.sendBy === 'EMAIL' ? `email ${payer.address ?? ''}` : `website ${payer.address ?? ''}`}</span></>
          ) : (
            <span className="unknown">No address saved for {policy.tpa ?? policy.insurer ?? 'this insurer'}</span>
          )}
        </dd>
      </div>
      <div className="span-2 sub">Source: {policy.source === 'MANUAL' ? 'typed by staff' : policy.source === 'FAKE' ? 'policy search (test data)' : 'live search through Eka Care (NHCX)'}</div>
    </dl>
  );
}

function ConfirmActions({ claim, onChange, onChangePolicy }: Props & { onChangePolicy: () => void }) {
  const [same, setSame] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState('');

  const dateBlock = claim.checks.find((c) => c.code === 'POLICY_DATES' && c.level === 'BLOCK');
  const nameBlock = claim.checks.find((c) => c.code === 'NAME_MATCH' && c.level === 'BLOCK');
  const canConfirm = !dateBlock && (!nameBlock || same);

  async function run(fn: () => Promise<ClaimDetail>) {
    setBusy(true);
    setError(null);
    try {
      onChange(await fn());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="confirm-box">
      {nameBlock && !dateBlock && (
        <label className="tick">
          <input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} />
          I checked the ID: <b>{claim.policy?.holderName ?? 'the policy holder'}</b> is the same person as <b>{claim.patient.name}</b>.
        </label>
      )}
      {dateBlock && <p className="alert alert-block">This policy cannot be used. Choose another policy, or close the claim.</p>}
      {error && <p className="alert alert-block" role="alert">{error}</p>}

      {closing ? (
        <form className="close-form" onSubmit={(e) => { e.preventDefault(); run(() => closeClaim(claim.id, reason)); }}>
          <label>Why is the claim closed?
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Policy has ended, patient will pay" required minLength={3} autoFocus />
          </label>
          <div className="actions">
            <button type="button" className="btn" onClick={() => setClosing(false)}>Keep open</button>
            <button type="submit" className="btn btn-danger" disabled={busy}>Close claim</button>
          </div>
        </form>
      ) : (
        <div className="actions">
          <button className="btn btn-ghost-danger" onClick={() => setClosing(true)}>No usable policy</button>
          <button className="btn" onClick={onChangePolicy}>Change policy</button>
          <button className="btn btn-primary" disabled={!canConfirm || busy} onClick={() => run(() => confirmPolicy(claim.id, same))}>
            {busy ? 'Saving…' : 'Confirm policy'}
          </button>
        </div>
      )}
    </div>
  );
}

function PolicyFinder({ claim, onSaved, onCancel }: { claim: ClaimDetail; onSaved: (c: ClaimDetail) => void; onCancel?: () => void }) {
  const [type, setType] = useState<'MOBILE' | 'MEMBER_ID'>('MOBILE');
  const [value, setValue] = useState(claim.patient.mobile ?? '');
  const [results, setResults] = useState<PolicyData[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState(false);

  async function onSearch(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setResults(await searchPolicy(claim.id, type, value));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function choose(memberId: string, source: 'FAKE' | 'EKA') {
    setBusy(true);
    setError(null);
    try {
      onSaved(await chooseSearchedPolicy(claim.id, memberId, source));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (manual) return <ManualPolicyForm claim={claim} onSaved={onSaved} onCancel={() => setManual(false)} />;

  return (
    <>
      <div className="panel-head">
        <h2>Find the policy</h2>
        {onCancel && <button className="btn btn-small" onClick={onCancel}>Cancel</button>}
      </div>
      <form className="search-row" onSubmit={onSearch}>
        <div className="segmented" role="radiogroup" aria-label="Search by">
          <button type="button" role="radio" aria-checked={type === 'MOBILE'} className={type === 'MOBILE' ? 'on' : ''} onClick={() => { setType('MOBILE'); setValue(claim.patient.mobile ?? ''); }}>Mobile</button>
          <button type="button" role="radio" aria-checked={type === 'MEMBER_ID'} className={type === 'MEMBER_ID' ? 'on' : ''} onClick={() => { setType('MEMBER_ID'); setValue(''); }}>Member ID</button>
        </div>
        <input aria-label={type === 'MOBILE' ? 'Mobile number' : 'Member ID'} value={value} onChange={(e) => setValue(e.target.value)} placeholder={type === 'MOBILE' ? '10-digit mobile' : 'e.g. B-77302'} required />
        <button className="btn btn-primary" disabled={busy}><Icon name="search" size={16} /> {busy ? 'Searching…' : 'Search'}</button>
      </form>
      {error && <p className="alert alert-block" role="alert">{error}</p>}

      {results && results.length === 0 && (
        <div className="alert alert-warn">
          <b>No policy found</b> for {value}. Ask the patient for the policy card and enter it by hand.
        </div>
      )}
      {results && results.length > 1 && <p className="sub">{results.length} policies share this number. Choose the one for <b>{claim.patient.name}</b>.</p>}
      {results && results.length > 0 && (
        <ul className="results">
          {results.map((r) => (
            <li key={r.memberId} className="result">
              <div>
                <b>{r.holderName ?? 'Name not known'}</b>
                <div className="sub">{r.insurer ?? 'Insurer not known'}{r.tpa ? ` · via ${r.tpa}` : ''} · <span className="mono">{r.memberId}</span></div>
                {r.productName && <div className="sub">{r.productName}</div>}
                <div className="sub">
                  {r.inForce === true ? <b className="ok-text">In force (checked live)</b> : r.inForce === false ? <b className="bad-text">Not in force</b> : <>Valid until {dateText(r.validUntil) ?? UNKNOWN}</>}
                  {' · '}Cover left {rupees(r.coverLeft) ?? UNKNOWN}
                </div>
              </div>
              <button className="btn btn-primary btn-small" disabled={busy || !r.memberId} onClick={() => r.memberId && choose(r.memberId, r.source === 'EKA' ? 'EKA' : 'FAKE')}>Use this</button>
            </li>
          ))}
        </ul>
      )}
      <p className="manual-link">
        <button className="link" onClick={() => setManual(true)}>Enter the policy by hand</button>
      </p>
    </>
  );
}

const num = (v: FormDataEntryValue | null) => (String(v ?? '').trim() === '' ? null : Number(v));
const txt = (v: FormDataEntryValue | null) => String(v ?? '').trim() || null;

function ManualPolicyForm({ claim, onSaved, onCancel }: { claim: ClaimDetail; onSaved: (c: ClaimDetail) => void; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const p: ManualPolicy = {
      insurer: txt(f.get('insurer')), tpa: txt(f.get('tpa')), memberId: txt(f.get('memberId')), holderName: txt(f.get('holderName')),
      validFrom: txt(f.get('validFrom')), validUntil: txt(f.get('validUntil')),
      coverLeft: num(f.get('coverLeft')), roomRentLimit: num(f.get('roomRentLimit')), coPayPercent: num(f.get('coPayPercent')),
    };
    setBusy(true);
    setError(null);
    try {
      onSaved(await saveManualPolicy(claim.id, p));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <div className="panel-head">
        <h2>Enter the policy by hand</h2>
        <button className="btn btn-small" onClick={onCancel}>Back to search</button>
      </div>
      <p className="sub">Copy from the policy card. Leave a box empty if it is not on the card; it will show as "{UNKNOWN}".</p>
      <form className="form" onSubmit={onSubmit}>
        <fieldset>
          <label>Insurer *<input name="insurer" required /></label>
          <label>TPA<input name="tpa" placeholder="Leave empty if none" /></label>
          <label>Policy holder *<input name="holderName" required defaultValue={claim.patient.name} /></label>
          <label>Member ID<input name="memberId" /></label>
          <label>Valid from<input name="validFrom" type="date" /></label>
          <label>Valid until<input name="validUntil" type="date" /></label>
          <label>Cover left (₹)<input name="coverLeft" type="number" min={0} step={1} /></label>
          <label>Room rent limit a day (₹)<input name="roomRentLimit" type="number" min={0} step={1} /></label>
          <label>Co-pay (%)<input name="coPayPercent" type="number" min={0} max={100} step={1} /></label>
        </fieldset>
        {error && <p className="alert alert-block" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save policy'}</button>
        </div>
      </form>
    </>
  );
}
