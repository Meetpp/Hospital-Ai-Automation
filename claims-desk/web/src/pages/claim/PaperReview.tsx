import { useMemo, useState, type FormEvent } from 'react';
import { confirmPaper, FIELD_KEYS, NUMBER_KEYS, type DocType, type DocumentItem, type FieldKey, type Fields } from '../../api/client';
import { Icon } from '../../components/Icon';
import { namesMatch } from '../../names';
import { DOC_LABEL } from './PapersStep';

export const FIELD_LABEL: Record<FieldKey, string> = {
  patientName: 'Patient name', age: 'Age', insurer: 'Insurer', tpa: 'TPA', memberId: 'Member ID', validUntil: 'Valid until',
  doctorName: 'Doctor', illness: 'Illness', illnessSince: 'Illness since', treatment: 'Treatment', testName: 'Test', testDate: 'Test date',
  admissionDate: 'Admitted on', dischargeDate: 'Discharged on', billNo: 'Bill number', billTotal: 'Bill total (₹)',
};
const FIELDS_BY_TYPE: Record<DocType, FieldKey[]> = {
  POLICY_CARD: ['patientName', 'insurer', 'tpa', 'memberId', 'validUntil'],
  PHOTO_ID: ['patientName', 'age'],
  DOCTOR_NOTE: ['patientName', 'age', 'doctorName', 'illness', 'illnessSince', 'treatment'],
  TEST_REPORT: ['patientName', 'testName', 'testDate'],
  FINAL_BILL: ['patientName', 'billNo', 'billTotal', 'admissionDate', 'dischargeDate'],
  DISCHARGE_SUMMARY: ['patientName', 'age', 'doctorName', 'illness', 'treatment', 'admissionDate', 'dischargeDate'],
  OTHER: [...FIELD_KEYS],
};
const DATE_KEYS: FieldKey[] = ['validUntil', 'illnessSince', 'testDate', 'admissionDate', 'dischargeDate'];
const empty = () => Object.fromEntries(FIELD_KEYS.map((k) => [k, null])) as Fields;

type Props = { doc: DocumentItem; patientName: string; editable: boolean; onSaved: () => Promise<unknown> };

export function PaperReview({ doc, patientName, editable, onSaved }: Props) {
  const ai = doc.extracted?.fields ?? null;
  const [type, setType] = useState<DocType>(doc.type);
  const [values, setValues] = useState<Fields>(() => ({ ...empty(), ...(doc.confirmed ?? ai ?? {}) }));
  const [checked, setChecked] = useState<FieldKey[]>([]);
  const [nameOk, setNameOk] = useState(doc.nameConfirmed);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const unclear = useMemo(() => new Set(doc.unclearFields as FieldKey[]), [doc.unclearFields]);
  const shown = showAll ? [...FIELD_KEYS] : FIELDS_BY_TYPE[type];
  const isFixed = (k: FieldKey) => checked.includes(k) || (ai !== null && values[k] !== ai[k]);
  const openUnclear = [...unclear].filter((k) => !isFixed(k));
  const nameDiffers = !namesMatch(values.patientName, patientName);

  const set = (k: FieldKey, raw: string) =>
    setValues((v) => ({ ...v, [k]: raw.trim() === '' ? null : NUMBER_KEYS.includes(k) ? Number(raw) : raw }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await confirmPaper(doc.id, { type, fields: values, checkedFields: checked, nameConfirmed: nameDiffers && nameOk });
      await onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="review">
      <div className="review-file">
        {doc.mimeType.startsWith('image/') ? (
          <a href={doc.fileUrl} target="_blank" rel="noreferrer" title="Open full size"><img src={doc.fileUrl} alt={`${DOC_LABEL[doc.type]} as uploaded`} /></a>
        ) : (
          <div className="pdf-box"><span className="pdf">PDF</span><a className="btn btn-small" href={doc.fileUrl} target="_blank" rel="noreferrer">Open the PDF</a></div>
        )}
      </div>

      <form className="review-form" onSubmit={onSubmit}>
        {doc.status === 'FAILED' && (
          <p className="alert alert-warn">{doc.readError ?? 'The AI could not read this paper.'} Type the details from the paper.</p>
        )}
        {doc.status === 'NEEDS_CHECK' && (
          <p className="sub">The AI filled these from the paper. Check each one against the paper, correct anything wrong, then confirm.</p>
        )}
        <label>Paper type
          <select value={type} onChange={(e) => setType(e.target.value as DocType)} disabled={!editable}>
            {(Object.keys(DOC_LABEL) as DocType[]).map((t) => <option key={t} value={t}>{DOC_LABEL[t]}</option>)}
          </select>
        </label>

        <div className="fields">
          {shown.map((k) => {
            const isUnclear = unclear.has(k) && !isFixed(k);
            const changed = ai !== null && values[k] !== ai[k];
            return (
              <div key={k} className={`field${isUnclear ? ' field-unclear' : ''}`}>
                <label>
                  <span className="field-label">
                    {FIELD_LABEL[k]}
                    {isUnclear && <span className="tag tag-bad">Hard to read</span>}
                    {changed && <span className="tag">Corrected</span>}
                  </span>
                  <input
                    value={values[k] ?? ''}
                    onChange={(e) => set(k, e.target.value)}
                    type={NUMBER_KEYS.includes(k) ? 'number' : DATE_KEYS.includes(k) ? 'date' : 'text'}
                    placeholder="Not on the paper"
                    disabled={!editable}
                    aria-invalid={isUnclear || undefined}
                  />
                </label>
                {unclear.has(k) && !changed && editable && (
                  <label className="tick-inline">
                    <input type="checkbox" checked={checked.includes(k)} onChange={(e) => setChecked((c) => (e.target.checked ? [...c, k] : c.filter((x) => x !== k)))} />
                    I checked this against the paper
                  </label>
                )}
              </div>
            );
          })}
        </div>
        {type !== 'OTHER' && (
          <button type="button" className="link small" onClick={() => setShowAll((s) => !s)}>{showAll ? 'Show fewer details' : 'Show all details'}</button>
        )}

        {nameDiffers && editable && (
          <label className="tick">
            <input type="checkbox" checked={nameOk} onChange={(e) => setNameOk(e.target.checked)} />
            <span>The name on this paper{values.patientName ? <> (<b>{values.patientName}</b>)</> : ''} differs from <b>{patientName}</b>. I checked: it is the same person.</span>
          </label>
        )}
        {openUnclear.length > 0 && editable && (
          <p className="alert alert-block">Red details are hard to read. Correct them, or tick that you checked them. Until then this paper stops the claim.</p>
        )}
        {error && <p className="alert alert-block" role="alert">{error}</p>}
        {editable && (
          <div className="actions">
            <button className="btn btn-primary" disabled={busy}>
              <Icon name="check" size={16} /> {busy ? 'Saving…' : doc.status === 'CONFIRMED' ? 'Save changes' : 'Confirm details'}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
