import { useRef, useState, type FormEvent } from 'react';
import {
  addReplyFile, addReplyText, closeClaim, confirmReply, draftFollowUp,
  type ClaimDetail, type FollowUpInput, type ReplyDecision, type ReplyItem,
} from '../../api/client';
import { DraftEditor } from './PaStep';
import { CheckList } from '../../components/CheckList';
import { Icon } from '../../components/Icon';
import { dateTime, rupees } from '../../format';

const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';
const MAX = 10 * 1024 * 1024;
export const DECISION_LABEL: Record<ReplyDecision, string> = { APPROVED: 'Approved', QUERY: 'Question asked', DENIED: 'Denied' };

type Props = { claim: ClaimDetail; onChange: (c: ClaimDetail) => void };

export function ReplyStep({ claim, onChange }: Props) {
  const waiting = claim.status === 'PA_SENT';
  const pending = waiting ? [...claim.replies].reverse().find((r) => r.status === 'NEEDS_CHECK' || r.status === 'FAILED') : undefined;
  const confirmed = claim.replies.filter((r) => r.status === 'CONFIRMED');
  const [addAnother, setAddAnother] = useState(false);

  if (!waiting && claim.replies.length === 0) {
    return (
      <>
        <div className="panel-head"><h2>Insurer reply</h2></div>
        <p className="alert alert-muted">Send the PA request first. When the insurer answers, add their reply here.</p>
      </>
    );
  }

  return (
    <>
      <div className="panel-head">
        <h2>Insurer reply</h2>
        {waiting && <span className="sub">Waiting for the insurer</span>}
      </div>

      {confirmed.length > 0 && <Outcome claim={claim} reply={confirmed[confirmed.length - 1]} onChange={onChange} />}
      {['PA_QUERY', 'PA_APPROVED', 'FINAL_PREPARING'].includes(claim.status) && <FollowUp claim={claim} onChange={onChange} />}
      <SentFollowUps claim={claim} />

      {waiting && (pending && !addAnother ? (
        <>
          <ReplyReview key={`${pending.id}-${pending.status}`} claim={claim} reply={pending} onChange={onChange} />
          <button type="button" className="link small" onClick={() => setAddAnother(true)}>Wrong reply? Add a different one</button>
        </>
      ) : (
        <AddReply claim={claim} onChange={(c) => { setAddAnother(false); onChange(c); }} />
      ))}
    </>
  );
}

function AddReply({ claim, onChange }: Props) {
  const [mode, setMode] = useState<'UPLOAD' | 'PASTE'>('UPLOAD');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function run(fn: () => Promise<ClaimDetail>) {
    setBusy(true);
    setError(null);
    try {
      onChange(await fn());
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX) return setError('The file is bigger than 10 MB. Paste the text instead.');
    if (file.type && !ACCEPT.split(',').includes(file.type)) return setError(`"${file.name}" is not a JPG, PNG, WebP or PDF file. Paste the text instead.`);
    run(() => addReplyFile(claim.id, file));
  }

  const onPaste = (e: FormEvent) => {
    e.preventDefault();
    run(() => addReplyText(claim.id, text));
  };

  return (
    <div className="uploader">
      <p className="sub">Add the insurer's answer: upload the letter, or paste the email text. The AI reads it; you check it before anything changes.</p>
      <div className="segmented" role="radiogroup" aria-label="How to add the reply">
        <button type="button" role="radio" aria-checked={mode === 'UPLOAD'} className={mode === 'UPLOAD' ? 'on' : ''} onClick={() => setMode('UPLOAD')}>Upload letter</button>
        <button type="button" role="radio" aria-checked={mode === 'PASTE'} className={mode === 'PASTE' ? 'on' : ''} onClick={() => setMode('PASTE')}>Paste email</button>
      </div>
      {mode === 'UPLOAD' ? (
        <div className={`drop${busy ? ' drop-busy' : ''}`}>
          <Icon name="inbox" size={28} />
          <p><b>{busy ? 'Uploading and reading the reply…' : "The insurer's letter"}</b></p>
          {!busy && <button type="button" className="btn btn-primary btn-small" onClick={() => input.current?.click()}>Choose file or take photo</button>}
          <p className="sub">JPG, PNG, WebP or PDF · up to 10 MB</p>
          <input ref={input} type="file" accept={ACCEPT} hidden onChange={(e) => onFile(e.target.files?.[0])} />
        </div>
      ) : (
        <form className="form" onSubmit={onPaste}>
          <label>The insurer's email
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} maxLength={20000} placeholder="Paste the whole reply here" required />
          </label>
          <div className="actions">
            <button className="btn btn-primary" disabled={busy || text.trim().length < 10}>{busy ? 'Reading…' : 'Read the reply'}</button>
          </div>
        </form>
      )}
      {error && <p className="alert alert-block" role="alert">{error}</p>}
    </div>
  );
}

function ReplyReview({ claim, reply, onChange }: { claim: ClaimDetail; reply: ReplyItem; onChange: (c: ClaimDetail) => void }) {
  const ai = reply.extracted;
  const [decision, setDecision] = useState<ReplyDecision | null>(ai?.decision ?? null);
  const [amount, setAmount] = useState(ai?.approvedAmount?.toString() ?? '');
  const [ref, setRef] = useState(ai?.referenceNo ?? '');
  const [questions, setQuestions] = useState((ai?.questions ?? []).join('\n'));
  const [reason, setReason] = useState(ai?.denialReason ?? '');
  const [matchOk, setMatchOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const matchBlock = claim.replyChecks.find((c) => c.code === 'REPLY_MATCH')?.level === 'BLOCK';
  const decisionChecks = claim.replyChecks.filter((c) => c.code !== 'REPLY_MATCH' || matchBlock);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!decision) return setError('Choose what the insurer decided.');
    setBusy(true);
    setError(null);
    try {
      onChange(await confirmReply(reply.id, {
        decision,
        approvedAmount: amount.trim() === '' ? null : Number(amount),
        referenceNo: ref.trim() || null,
        questions: questions.split('\n').map((q) => q.trim()).filter(Boolean),
        denialReason: reason.trim() || null,
        matchConfirmed: matchBlock && matchOk,
      }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="review">
      <div className="review-file">
        {reply.source === 'PASTE' ? (
          <pre className="reply-text">{reply.text}</pre>
        ) : reply.mimeType?.startsWith('image/') ? (
          <a href={reply.fileUrl!} target="_blank" rel="noreferrer" title="Open full size"><img src={reply.fileUrl!} alt="The insurer's reply as uploaded" /></a>
        ) : (
          <div className="pdf-box"><span className="pdf">PDF</span><a className="btn btn-small" href={reply.fileUrl!} target="_blank" rel="noreferrer">Open the PDF</a></div>
        )}
        <span className="sub">Added {dateTime(reply.createdAt)}</span>
      </div>

      <form className="review-form" onSubmit={onSubmit}>
        {reply.status === 'FAILED' ? (
          <p className="alert alert-warn">{reply.readError ?? 'The AI could not read this reply.'} Fill in what the insurer decided.</p>
        ) : (
          <p className="sub">The AI filled these from the reply. Check them against the reply, correct anything wrong, then confirm. The claim changes only when you confirm.</p>
        )}

        <div className="field">
          <span className="field-label">What did the insurer decide?</span>
          <div className="segmented" role="radiogroup" aria-label="Decision">
            {(Object.keys(DECISION_LABEL) as ReplyDecision[]).map((d) => (
              <button key={d} type="button" role="radio" aria-checked={decision === d} className={decision === d ? 'on' : ''} onClick={() => setDecision(d)}>{DECISION_LABEL[d]}</button>
            ))}
          </div>
        </div>

        <div className="fields">
          {decision === 'APPROVED' && (
            <label className="field">
              <span className="field-label">Approved amount (₹)</span>
              <input type="number" min={0} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Not in the reply" required />
            </label>
          )}
          <label className="field">
            <span className="field-label">Insurer's reference number</span>
            <input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={100} placeholder="Not in the reply" />
          </label>
        </div>
        {decision === 'QUERY' && (
          <label>What the insurer asked <span className="sub">· one question per line</span>
            <textarea value={questions} onChange={(e) => setQuestions(e.target.value)} rows={5} required />
          </label>
        )}
        {decision === 'DENIED' && (
          <label>Reason for the denial
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={1000} placeholder="Not in the reply" />
          </label>
        )}

        {matchBlock && (
          <label className="tick">
            <input type="checkbox" checked={matchOk} onChange={(e) => setMatchOk(e.target.checked)} />
            <span>
              {ai?.patientName || ai?.memberId
                ? <>The reply names <b>{ai.patientName ?? 'no name'}</b>{ai.memberId ? ` (${ai.memberId})` : ''}, not <b>{claim.patient.name}</b>. </>
                : <>No patient name was read from the reply. </>}
              I checked: this reply is about {claim.patient.name}.
            </span>
          </label>
        )}
        <CheckList checks={decisionChecks} title="What the AI read" />
        {error && <p className="alert alert-block" role="alert">{error}</p>}
        <div className="actions">
          <button className="btn btn-primary" disabled={busy}><Icon name="check" size={16} /> {busy ? 'Saving…' : 'Confirm reply'}</button>
        </div>
      </form>
    </div>
  );
}

function Outcome({ claim, reply, onChange }: { claim: ClaimDetail; reply: ReplyItem; onChange: (c: ClaimDetail) => void }) {
  const r = reply.confirmed!;
  const [reason, setReason] = useState('Cashless denied; patient informed');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      onChange(await closeClaim(claim.id, reason));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className={`outcome outcome-${r.decision.toLowerCase()}`}>
      <div className="outcome-head">
        <span className={`badge badge-pa_${r.decision === 'APPROVED' ? 'approved' : r.decision === 'QUERY' ? 'query' : 'denied'}`}><span className="dot" aria-hidden="true" />{DECISION_LABEL[r.decision]}</span>
        {r.decision === 'APPROVED' && <b className="outcome-amount">{rupees(r.approvedAmount)}</b>}
        <span className="sub">{r.referenceNo ? `Ref ${r.referenceNo} · ` : ''}confirmed {dateTime(reply.createdAt)}</span>
      </div>
      {r.decision === 'APPROVED' && claim.status === 'PA_APPROVED' && (
        <p>Cashless is approved. Admit the patient. When they are going home, start the <b>Final claim</b>.
          {claim.expectedCost !== null && r.approvedAmount !== null && r.approvedAmount < claim.expectedCost && (
            <> The approval is {rupees(claim.expectedCost - r.approvedAmount)} less than the expected cost: tell the patient they may pay the difference, or ask the insurer for more.</>
          )}
        </p>
      )}
      {r.decision === 'QUERY' && (
        <>
          <p>The insurer asked:</p>
          <ol className="questions">{r.questions.map((q, i) => <li key={i}>{q}</li>)}</ol>
        </>
      )}
      {r.decision === 'DENIED' && (
        <>
          <p><b>Reason:</b> {r.denialReason ?? 'No reason given. Ask the insurer for it.'}</p>
          {claim.status === 'PA_DENIED' && (
            <form className="close-form" onSubmit={close}>
              <p className="sub">Tell the patient cashless was denied. They can pay and claim the money back from the insurer later. Then close this claim.</p>
              <label>Why is the claim closed?
                <input value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={300} required />
              </label>
              {error && <p className="alert alert-block" role="alert">{error}</p>}
              <div className="actions"><button className="btn btn-danger" disabled={busy}>Close claim</button></div>
            </form>
          )}
        </>
      )}
    </div>
  );
}

/** B2: answer the insurer's question (PA_QUERY), or ask for a higher amount (PA_APPROVED). */
function FollowUp({ claim, onChange }: Props) {
  const kind = claim.status === 'PA_QUERY' ? 'QUERY_ANSWER' : 'ENHANCEMENT';
  const mine = claim.messages.filter((m) => m.kind === kind);
  const draft = mine.find((m) => m.status === 'DRAFT');
  const outOfDate = !draft && mine[0]?.status === 'OUT_OF_DATE';
  const [open, setOpen] = useState(kind === 'QUERY_ANSWER' && !draft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function write(input: FollowUpInput) {
    setBusy(true);
    setError(null);
    try {
      onChange(await draftFollowUp(claim.id, input));
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const papersHint = <p className="sub">Need to send a paper too? Add it on the <b>Papers</b> step and confirm it first. Only new papers are attached.</p>;

  return (
    <div className="follow-up">
      <div className="panel-head">
        <h3>{kind === 'QUERY_ANSWER' ? "Answer the insurer's question" : 'Ask for a higher amount'}</h3>
        {draft && !open && <button className="btn btn-small" onClick={() => setOpen(true)}>Write again</button>}
        {!draft && !open && kind === 'ENHANCEMENT' && (
          <button className="btn btn-small" onClick={() => setOpen(true)}><Icon name="plus" size={14} /> Ask for more</button>
        )}
      </div>
      {!open && !draft && kind === 'ENHANCEMENT' && <p className="sub">If the treatment will cost more than approved (a longer stay, a complication), ask the insurer to raise the amount.</p>}
      {outOfDate && !open && <p className="alert alert-warn">A paper changed, so the old draft is out of date. Write it again.</p>}
      {open && (kind === 'QUERY_ANSWER'
        ? <AnswerForm claim={claim} busy={busy} onWrite={write} onCancel={draft ? () => setOpen(false) : undefined} hint={papersHint} />
        : <EnhanceForm claim={claim} busy={busy} onWrite={write} onCancel={() => setOpen(false)} hint={papersHint} />)}
      {error && <p className="alert alert-block" role="alert">{error}</p>}
      {draft && !open && <DraftEditor key={draft.id} claim={claim} msg={draft} onChange={onChange} paperLinks={false} />}
    </div>
  );
}

type FormProps = { claim: ClaimDetail; busy: boolean; onWrite: (i: FollowUpInput) => void; onCancel?: () => void; hint: React.ReactNode };

function AnswerForm({ claim, busy, onWrite, onCancel, hint }: FormProps) {
  const query = [...claim.replies].reverse().find((r) => r.status === 'CONFIRMED' && r.decision === 'QUERY');
  const questions = query?.confirmed?.questions ?? [];
  const [answers, setAnswers] = useState<string[]>(() => questions.map(() => ''));
  const missing = answers.some((a) => !a.trim());

  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); onWrite({ kind: 'QUERY_ANSWER', answers }); }}>
      <p className="sub">Write a short, true answer to each question. The AI turns them into a polite email; you check it before it is sent.</p>
      {questions.map((q, i) => (
        <label key={i}>
          <span className="q-label">{i + 1}. {q}</span>
          <textarea value={answers[i]} onChange={(e) => setAnswers((a) => a.map((x, j) => (j === i ? e.target.value : x)))} rows={2} maxLength={1000} required />
        </label>
      ))}
      {hint}
      <div className="actions">
        {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
        <button className="btn btn-primary" disabled={busy || missing}><Icon name="send" size={16} /> {busy ? 'The AI is writing…' : 'Write the answer email'}</button>
      </div>
    </form>
  );
}

function EnhanceForm({ claim, busy, onWrite, onCancel, hint }: FormProps) {
  const [cost, setCost] = useState('');
  const [days, setDays] = useState('');
  const [reason, setReason] = useState('');
  const n = Number(cost);
  const tooLow = cost !== '' && claim.approvedAmount !== null && n <= claim.approvedAmount;

  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); onWrite({ kind: 'ENHANCEMENT', newExpectedCost: n, extraDays: days ? Number(days) : null, reason }); }}>
      <div className="fields">
        <label className="field">
          <span className="field-label">New total expected cost (₹)</span>
          <input type="number" min={1} step={1} value={cost} onChange={(e) => setCost(e.target.value)} required aria-invalid={tooLow || undefined} />
          <span className="sub">Approved now: {rupees(claim.approvedAmount) ?? 'not known'}{cost && !tooLow && claim.approvedAmount !== null ? ` · asking for ${rupees(n - claim.approvedAmount)} more` : ''}</span>
        </label>
        <label className="field">
          <span className="field-label">Extra days in hospital</span>
          <input type="number" min={1} max={90} step={1} value={days} onChange={(e) => setDays(e.target.value)} placeholder="None" />
        </label>
      </div>
      {tooLow && <p className="alert alert-block">The new total must be more than the approved {rupees(claim.approvedAmount)}.</p>}
      <label>Why is more needed?
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} minLength={10} maxLength={1000} placeholder="For example: complication after surgery, 2 more days in hospital" required />
      </label>
      {hint}
      <div className="actions">
        {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
        <button className="btn btn-primary" disabled={busy || tooLow || reason.trim().length < 10}><Icon name="send" size={16} /> {busy ? 'The AI is writing…' : 'Write the request email'}</button>
      </div>
    </form>
  );
}

const FOLLOW_UP_LABEL = { QUERY_ANSWER: 'Answer to question', ENHANCEMENT: 'Request for more' } as const;

function SentFollowUps({ claim }: { claim: ClaimDetail }) {
  const sent = claim.messages.filter((m) => m.kind !== 'PA_REQUEST' && (m.status === 'SENT' || m.status === 'SUBMITTED'));
  if (sent.length === 0) return null;
  return (
    <div className="sent-list">
      <h3>Emails sent after the PA request</h3>
      {sent.map((m) => (
        <details key={m.id} className="sent-mail">
          <summary>
            <b>{FOLLOW_UP_LABEL[m.kind as keyof typeof FOLLOW_UP_LABEL]}</b>
            {m.requestedAmount !== null && <> · {rupees(m.requestedAmount)}</>}
            <span className="sub"> · {m.status === 'SUBMITTED' ? 'submitted' : 'sent'} {m.sentAt ? dateTime(m.sentAt) : ''}</span>
          </summary>
          <div className="sent-subject">{m.subject}</div>
          <pre>{m.body}</pre>
        </details>
      ))}
    </div>
  );
}
