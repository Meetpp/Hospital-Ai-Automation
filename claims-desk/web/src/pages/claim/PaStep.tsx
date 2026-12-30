import { useState } from 'react';
import { draftPa, editMessage, sendMessage, type ClaimDetail, type MessageItem } from '../../api/client';
import { CheckList } from '../../components/CheckList';
import { Icon } from '../../components/Icon';
import { dateText, dateTime, rupees, UNKNOWN } from '../../format';
import { DOC_LABEL } from './PapersStep';

type Props = { claim: ClaimDetail; onChange: (c: ClaimDetail) => void };

function V({ v }: { v: string | number | null }) {
  return v === null || v === '' ? <span className="unknown">{UNKNOWN}</span> : <>{v}</>;
}

function PaForm({ f, to }: { f: ClaimDetail['paFacts']; to: ClaimDetail['payer'] }) {
  return (
    <dl className="policy-grid">
      <div><dt>Patient</dt><dd>{f.patientName}{f.age !== null ? `, ${f.age} yrs` : ''}</dd></div>
      <div><dt>Member ID</dt><dd className="mono"><V v={f.memberId} /></dd></div>
      <div><dt>Insurer</dt><dd><V v={f.insurer} /></dd></div>
      <div><dt>TPA</dt><dd>{f.tpa ?? 'None'}</dd></div>
      <div><dt>Illness</dt><dd><V v={f.illness} />{f.illnessSince ? <span className="sub"> · since {dateText(f.illnessSince)}</span> : null}</dd></div>
      <div><dt>Treatment</dt><dd><V v={f.treatment} /></dd></div>
      <div><dt>Doctor</dt><dd><V v={f.doctorName} /></dd></div>
      <div><dt>Tests</dt><dd>{f.tests.length ? f.tests.map((t, i) => <div key={i}>{t.name ?? '?'}{t.date ? <span className="sub"> · {dateText(t.date)}</span> : null}</div>) : <V v={null} />}</dd></div>
      <div><dt>Room</dt><dd><V v={f.roomType} />{f.roomRentPerDay !== null ? ` · ${rupees(f.roomRentPerDay)}/day` : ''}</dd></div>
      <div><dt>Stay and cost</dt><dd>{f.expectedDays !== null ? `${f.expectedDays} days` : <V v={null} />} · <V v={rupees(f.expectedCost)} /></dd></div>
      <div className="span-2"><dt>Send to</dt><dd>{to ? <>{to.name} <span className="sub">· {to.sendBy === 'EMAIL' ? 'by email' : 'on their website'} · {to.address ?? 'no address'}</span></> : <V v={null} />}</dd></div>
    </dl>
  );
}

export function PaStep({ claim, onChange }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const allChecks = [...claim.checks, ...claim.paperChecks];
  const blocked = allChecks.some((c) => c.level === 'BLOCK');
  const pa = claim.messages.filter((m) => m.kind === 'PA_REQUEST');
  const draft = pa.find((m) => m.status === 'DRAFT');
  const sent = pa.find((m) => m.status === 'SENT' || m.status === 'SUBMITTED');
  const outOfDate = !draft && !sent && pa.some((m) => m.status === 'OUT_OF_DATE');

  async function write() {
    setBusy(true);
    setError(null);
    try {
      onChange(await draftPa(claim.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (claim.status === 'POLICY_CHECK' || claim.status === 'CLOSED') {
    return (
      <>
        <h2>PA request</h2>
        <p className="alert alert-muted">{claim.status === 'CLOSED' ? 'This claim is closed.' : 'Confirm the policy and the papers first.'}</p>
      </>
    );
  }

  if (sent) return <SentView claim={claim} msg={sent} />;

  return (
    <>
      <div className="panel-head">
        <h2>PA request</h2>
        {draft && <button className="btn btn-small" onClick={write} disabled={busy}>{busy ? 'Writing…' : 'Write again'}</button>}
      </div>
      <PaForm f={claim.paFacts} to={claim.payer} />
      <CheckList checks={allChecks} title="Checks before sending" />
      {outOfDate && <p className="alert alert-warn">A paper changed, so the old draft is out of date. Write the email again.</p>}
      {error && <p className="alert alert-block" role="alert">{error}</p>}

      {draft ? (
        <DraftEditor key={draft.id} claim={claim} msg={draft} onChange={onChange} />
      ) : (
        <div className="confirm-box">
          {blocked && <p className="alert alert-block">Fix the red checks first. Then the AI can write the email.</p>}
          <div className="actions">
            <button className="btn btn-primary" disabled={blocked || busy} onClick={write}>
              <Icon name="send" size={16} /> {busy ? 'The AI is writing…' : 'Write the PA email'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function DraftEditor({ claim, msg, onChange, paperLinks = true }: Props & { msg: MessageItem; paperLinks?: boolean }) {
  const [subject, setSubject] = useState(msg.subject);
  const [body, setBody] = useState(msg.body);
  const [saved, setSaved] = useState({ subject: msg.subject, body: msg.body });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // One key for this draft: any number of clicks sends it at most once.
  const [key] = useState(() => crypto.randomUUID());
  const dirty = subject !== saved.subject || body !== saved.body;
  const byWebsite = claim.payer?.sendBy === 'WEBSITE';

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const m = await editMessage(msg.id, subject, body);
      setSaved({ subject: m.subject, body: m.body });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function approve() {
    setBusy(true);
    setError(null);
    try {
      if (dirty) {
        const m = await editMessage(msg.id, subject, body);
        setSaved({ subject: m.subject, body: m.body });
      }
      onChange(await sendMessage(msg.id, key));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(`${subject}\n\n${body}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="draft">
      <h3>Email draft <span className="sub">· written by AI, check before sending</span></h3>
      {msg.missing.length > 0 && (
        <p className="alert alert-warn"><b>The AI says these facts are missing:</b> {msg.missing.join(', ')}. Add them to the email or the claim if you can.</p>
      )}
      <label>To<input value={msg.toAddress ?? ''} disabled /></label>
      <label>Subject<input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} /></label>
      <label>Email<textarea value={body} onChange={(e) => setBody(e.target.value)} rows={16} maxLength={5000} /></label>
      {paperLinks && <div className="attached">
        <span className="sub">Attached papers:</span>
        {claim.documents.filter((d) => d.status === 'CONFIRMED').map((d) => (
          <a key={d.id} className="chip" href={d.fileUrl} target="_blank" rel="noreferrer"><Icon name="file" size={14} /> {DOC_LABEL[d.type]}</a>
        ))}
      </div>}
      {error && <p className="alert alert-block" role="alert">{error}</p>}
      {byWebsite ? (
        <>
          <p className="alert alert-muted">{claim.payer?.name} takes requests on their website. Copy the details, submit them at <a href={claim.payer?.address ?? '#'} target="_blank" rel="noreferrer">{claim.payer?.address}</a>, then mark it as submitted here.</p>
          <div className="actions">
            {dirty && <button className="btn" onClick={save} disabled={busy}>Save changes</button>}
            <button className="btn" onClick={copy}>{copied ? 'Copied' : 'Copy details'}</button>
            <button className="btn btn-primary" onClick={approve} disabled={busy}><Icon name="check" size={16} /> {busy ? 'Saving…' : 'Mark as submitted'}</button>
          </div>
        </>
      ) : (
        <div className="actions">
          {dirty && <button className="btn" onClick={save} disabled={busy}>Save changes</button>}
          <button className="btn btn-primary" onClick={approve} disabled={busy}><Icon name="send" size={16} /> {busy ? 'Sending…' : 'Approve and send'}</button>
        </div>
      )}
    </div>
  );
}

function SentView({ claim, msg }: { claim: ClaimDetail; msg: MessageItem }) {
  const website = msg.status === 'SUBMITTED';
  return (
    <>
      <div className="panel-head">
        <h2>PA request</h2>
        <span className="pill pill-ok"><Icon name="check" size={14} /> {website ? 'Submitted' : 'Sent'} {msg.sentAt ? dateTime(msg.sentAt) : ''}</span>
      </div>
      {claim.emailTestMode && !website && <p className="alert alert-warn"><b>Test only: no email was sent.</b> The email is saved here.</p>}
      <p className="sub">{website ? `Submitted on ${msg.toAddress}` : `Sent to ${msg.toAddress}`}.{claim.status === 'PA_SENT' ? " Next: wait for the insurer's reply." : ''}</p>
      <div className="sent-mail">
        <div className="sent-subject">{msg.subject}</div>
        <pre>{msg.body}</pre>
      </div>
    </>
  );
}
