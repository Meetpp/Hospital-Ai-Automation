import { useState } from 'react';
import { draftFinal, startFinal, type ClaimDetail, type FinalFacts } from '../../api/client';
import { CheckList } from '../../components/CheckList';
import { Icon } from '../../components/Icon';
import { dateText, dateTime, rupees, UNKNOWN } from '../../format';
import { PapersStep } from './PapersStep';
import { DraftEditor } from './PaStep';

type Props = { claim: ClaimDetail; onChange: (c: ClaimDetail) => void; onReload: () => Promise<unknown> };

function V({ v }: { v: string | number | null }) {
  return v === null || v === '' ? <span className="unknown">Not on the papers</span> : <>{v}</>;
}

function FinalForm({ f, to }: { f: FinalFacts; to: ClaimDetail['payer'] }) {
  return (
    <dl className="policy-grid">
      <div><dt>Admitted</dt><dd><V v={dateText(f.admissionDate)} /></dd></div>
      <div><dt>Discharged</dt><dd><V v={dateText(f.dischargeDate)} /></dd></div>
      <div><dt>Final diagnosis</dt><dd><V v={f.diagnosis} /></dd></div>
      <div><dt>Procedure</dt><dd><V v={f.procedure} /></dd></div>
      <div><dt>Bill</dt><dd><V v={rupees(f.billTotal)} />{f.billNo ? <span className="sub"> · no. {f.billNo}</span> : null}</dd></div>
      <div><dt>Approved</dt><dd><V v={rupees(f.approvedAmount)} />{f.insurerRef ? <span className="sub"> · ref {f.insurerRef}</span> : null}</dd></div>
      <div className="span-2"><dt>Send to</dt><dd>{to ? <>{to.name} <span className="sub">· {to.address ?? 'no address'}</span></> : <V v={null} />}</dd></div>
    </dl>
  );
}

export function FinalStep({ claim, onChange, onReload }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const final = claim.messages.filter((m) => m.kind === 'FINAL_CLAIM');
  const draft = final.find((m) => m.status === 'DRAFT');
  const sent = final.find((m) => m.status === 'SENT' || m.status === 'SUBMITTED');
  const outOfDate = !draft && final[0]?.status === 'OUT_OF_DATE';
  const blocked = claim.finalChecks.some((c) => c.level === 'BLOCK') || claim.documents.some((d) => d.status !== 'CONFIRMED');
  const overApproved = claim.finalChecks.some((c) => c.code === 'BILL_TOTAL' && c.level === 'WARNING');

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

  if (claim.status === 'PA_APPROVED') {
    return (
      <>
        <div className="panel-head"><h2>Final claim</h2></div>
        <p>When the patient is ready to go home, start the final claim. You will upload the final bill and the discharge summary, check what the AI read, then send the claim to {claim.payer?.name ?? 'the insurer'}.</p>
        {error && <p className="alert alert-block" role="alert">{error}</p>}
        <div className="actions">
          <button className="btn btn-primary" onClick={() => run(() => startFinal(claim.id))} disabled={busy}><Icon name="file" size={16} /> {busy ? 'Starting…' : 'Start the final claim'}</button>
        </div>
      </>
    );
  }

  if (!claim.status.startsWith('FINAL_') && !sent) {
    return (
      <>
        <div className="panel-head"><h2>Final claim</h2></div>
        <p className="alert alert-muted">{claim.status === 'CLOSED' ? 'This claim is closed.' : 'The final claim comes after cashless is approved, when the patient is going home.'}</p>
      </>
    );
  }

  if (sent) {
    return (
      <>
        <div className="panel-head">
          <h2>Final claim</h2>
          <span className="pill pill-ok"><Icon name="check" size={14} /> {sent.status === 'SUBMITTED' ? 'Submitted' : 'Sent'} {sent.sentAt ? dateTime(sent.sentAt) : ''}</span>
        </div>
        {claim.emailTestMode && sent.status === 'SENT' && <p className="alert alert-warn"><b>Test only: no email was sent.</b> The email is saved here.</p>}
        <p className="sub">Claimed {rupees(claim.claimedAmount) ?? UNKNOWN}.{claim.status === 'FINAL_SENT' ? ' Next: wait for the insurer to pay.' : ''}</p>
        <div className="sent-mail">
          <div className="sent-subject">{sent.subject}</div>
          <pre>{sent.body}</pre>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="panel-head">
        <h2>Final claim</h2>
        {draft && <button className="btn btn-small" onClick={() => run(() => draftFinal(claim.id))} disabled={busy}>{busy ? 'Writing…' : 'Write again'}</button>}
      </div>
      <PapersStep claim={claim} onReload={onReload} mode="final" />
      {claim.finalFacts && <FinalForm f={claim.finalFacts} to={claim.payer} />}
      <CheckList checks={claim.finalChecks} title="Checks before the final claim" />
      {overApproved && claim.status === 'FINAL_PREPARING' && (
        <p className="sub">To ask the insurer for more before the final claim, use <b>Ask for more</b> on the Insurer reply step.</p>
      )}
      {outOfDate && <p className="alert alert-warn">A paper changed, so the old draft is out of date. Write the email again.</p>}
      {error && <p className="alert alert-block" role="alert">{error}</p>}
      {draft ? (
        <DraftEditor key={draft.id} claim={claim} msg={draft} onChange={onChange} paperLinks={false} />
      ) : (
        <div className="confirm-box">
          {blocked && <p className="alert alert-block">Fix the red checks first. Then the AI can write the final claim.</p>}
          <div className="actions">
            <button className="btn btn-primary" disabled={blocked || busy} onClick={() => run(() => draftFinal(claim.id))}>
              <Icon name="send" size={16} /> {busy ? 'The AI is writing…' : 'Write the final claim email'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
