import { useRef, useState, type DragEvent } from 'react';
import { uploadDocument, type ClaimDetail, type DocStatus, type DocType } from '../../api/client';
import { Icon } from '../../components/Icon';
import { dateTime } from '../../format';
import { CheckList } from '../../components/CheckList';
import { PaperReview } from './PaperReview';

export const DOC_LABEL: Record<DocType, string> = {
  POLICY_CARD: 'Policy card',
  PHOTO_ID: 'Photo ID',
  DOCTOR_NOTE: "Doctor's note",
  TEST_REPORT: 'Test report',
  FINAL_BILL: 'Final bill',
  DISCHARGE_SUMMARY: 'Discharge summary',
  OTHER: 'Other paper',
};
const MODES = {
  pa: { needed: ['POLICY_CARD', 'PHOTO_ID', 'DOCTOR_NOTE', 'TEST_REPORT'] as DocType[], types: ['POLICY_CARD', 'PHOTO_ID', 'DOCTOR_NOTE', 'TEST_REPORT', 'OTHER'] as DocType[] },
  final: { needed: ['FINAL_BILL', 'DISCHARGE_SUMMARY'] as DocType[], types: ['FINAL_BILL', 'DISCHARGE_SUMMARY'] as DocType[] },
};
const STATUS: Record<DocStatus, { label: string; cls: string }> = {
  UPLOADED: { label: 'Uploaded', cls: 'badge-policy_check' },
  READING: { label: 'AI is reading', cls: 'badge-pa_preparing' },
  NEEDS_CHECK: { label: 'Needs your check', cls: 'badge-pa_ready' },
  CONFIRMED: { label: 'Confirmed', cls: 'badge-pa_sent' },
  FAILED: { label: 'Could not read', cls: 'badge-failed' },
};
const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';
const MAX = 10 * 1024 * 1024;

type Props = { claim: ClaimDetail; onReload: () => Promise<unknown>; mode?: 'pa' | 'final' };

/** Upload papers and check what the AI read. "pa" mode: the papers for the PA request. "final" mode: the final bill and discharge summary. */
export function PapersStep({ claim, onReload, mode = 'pa' }: Props) {
  const { needed: NEEDED, types } = MODES[mode];
  const docs = claim.documents.filter((d) => types.includes(d.type) || (mode === 'pa' && !MODES.final.types.includes(d.type)));
  const [type, setType] = useState<DocType>(() => NEEDED.find((t) => !claim.documents.some((d) => d.type === t)) ?? types[types.length - 1]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const firstToCheck = docs.find((d) => d.status !== 'CONFIRMED')?.id ?? null;
  const [openId, setOpenId] = useState<string | null>(firstToCheck);

  const canUpload = mode === 'final' ? ['FINAL_PREPARING', 'FINAL_READY'].includes(claim.status) : ['PA_PREPARING', 'PA_READY', 'PA_QUERY', 'PA_APPROVED'].includes(claim.status);
  const have = (t: DocType) => claim.documents.some((d) => d.type === t);
  const done = (t: DocType) => claim.documents.some((d) => d.type === t && d.status === 'CONFIRMED');

  async function send(file: File | undefined) {
    if (!file) return;
    setError(null);
    // Quick check here for fast feedback; the server checks the real file type again.
    if (file.size > MAX) return setError('The file is bigger than 10 MB. Take a smaller photo or scan and try again.');
    if (file.type && !ACCEPT.split(',').includes(file.type)) return setError(`"${file.name}" is not a JPG, PNG, WebP or PDF file.`);
    setBusy(true);
    try {
      const doc = await uploadDocument(claim.id, file, type);
      await onReload();
      setOpenId(doc.id);
      const next = NEEDED.find((t) => t !== type && !have(t));
      if (next) setType(next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    if (canUpload && !busy) send(e.dataTransfer.files[0]);
  };

  return (
    <>
      <div className="panel-head">
        {mode === 'pa' ? <h2>Papers</h2> : <h3>Final papers</h3>}
        <span className="sub">{NEEDED.filter(done).length} of {NEEDED.length} needed papers confirmed</span>
      </div>

      <ul className="needed">
        {NEEDED.map((t) => (
          <li key={t} className={done(t) ? 'have' : have(t) ? 'pending' : ''} title={done(t) ? 'Confirmed' : have(t) ? 'Uploaded, needs your check' : 'Not uploaded yet'}>
            <span className="needed-icon">{done(t) ? <Icon name="check" size={13} /> : have(t) ? <Icon name="alert" size={11} /> : null}</span>
            {DOC_LABEL[t]}
          </li>
        ))}
      </ul>

      {!canUpload ? (
        mode === 'final' ? null : <p className="alert alert-muted">{claim.status === 'POLICY_CHECK' ? 'Confirm the policy first. Then you can upload papers here.' : 'Papers cannot be added to this claim any more.'}</p>
      ) : (
        <div className="uploader">
          <label className="type-pick">
            This paper is a
            <select value={type} onChange={(e) => setType(e.target.value as DocType)}>
              {types.map((t) => <option key={t} value={t}>{DOC_LABEL[t]}</option>)}
            </select>
          </label>
          <div
            className={`drop${drag ? ' drop-on' : ''}${busy ? ' drop-busy' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={onDrop}
          >
            <Icon name="file" size={28} />
            <p><b>{busy ? 'Uploading and reading the paper…' : 'Drop the file here, or'}</b></p>
            {!busy && (
              <button type="button" className="btn btn-primary btn-small" onClick={() => input.current?.click()}>Choose file or take photo</button>
            )}
            <p className="sub">JPG, PNG, WebP or PDF · up to 10 MB</p>
            <input ref={input} type="file" accept={ACCEPT} hidden onChange={(e) => send(e.target.files?.[0])} />
          </div>
        </div>
      )}
      {error && <p className="alert alert-block" role="alert">{error}</p>}

      {docs.length === 0 ? (
        canUpload && <p className="state">No papers yet.</p>
      ) : (
        <ul className="papers">
          {docs.map((d) => {
            const open = openId === d.id;
            const action = open ? 'Close' : d.status === 'CONFIRMED' ? 'View' : d.status === 'NEEDS_CHECK' ? 'Check details' : 'Type details';
            return (
              <li key={d.id} className={`paper${open ? ' paper-open' : ''}${d.status !== 'CONFIRMED' ? ' paper-todo' : ''}`}>
                <div className="paper-row">
                  <a className="thumb" href={d.fileUrl} target="_blank" rel="noreferrer" aria-label={`Open ${DOC_LABEL[d.type]}`}>
                    {d.mimeType.startsWith('image/') ? <img src={d.fileUrl} alt="" loading="lazy" /> : <span className="pdf">PDF</span>}
                  </a>
                  <div className="paper-info">
                    <b>{DOC_LABEL[d.type]}</b>
                    <span className="sub">{dateTime(d.createdAt)}{d.unclearFields.length > 0 ? ` · ${d.unclearFields.length} hard to read` : ''}</span>
                    <span className={`badge ${STATUS[d.status].cls}`}><span className="dot" aria-hidden="true" />{STATUS[d.status].label}</span>
                  </div>
                  <button className={`btn btn-small${!open && d.status !== 'CONFIRMED' ? ' btn-primary' : ''}`} onClick={() => setOpenId(open ? null : d.id)} aria-expanded={open}>
                    {action}
                  </button>
                </div>
                {open && (
                  <PaperReview
                    key={`${d.id}-${d.status}`}
                    doc={d}
                    patientName={claim.patient.name}
                    editable={canUpload}
                    onSaved={async () => {
                      await onReload();
                      setOpenId(null);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {mode === 'pa' && docs.length > 0 && <CheckList checks={claim.paperChecks} title="Before the PA request" />}
    </>
  );
}
