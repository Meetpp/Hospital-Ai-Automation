import { useState, type FormEvent } from 'react';
import { createClaim } from '../api/client';
import { go } from '../router';
import { Icon } from '../components/Icon';

const toInt = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '').trim();
  return s === '' ? null : Number(s);
};
const toText = (v: FormDataEntryValue | null) => String(v ?? '').trim() || undefined;

export function NewClaimPage() {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setSaving(true);
    setError(null);
    try {
      const claim = await createClaim({
        patientName: String(f.get('patientName') ?? '').trim(),
        age: toInt(f.get('age')),
        mobile: String(f.get('mobile') ?? '').trim(),
        doctorName: toText(f.get('doctorName')),
        treatment: toText(f.get('treatment')),
        roomType: toText(f.get('roomType')),
        roomRentPerDay: toInt(f.get('roomRentPerDay')),
        expectedDays: toInt(f.get('expectedDays')),
        expectedCost: toInt(f.get('expectedCost')),
      });
      go(`/claims/${claim.id}`);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <>
      <a className="back" href="#/"><Icon name="back" size={16} /> All claims</a>
      <div className="page-head">
        <div>
          <h1>New claim</h1>
          <p className="sub">Fields marked * are needed. You can find the policy on the next screen.</p>
        </div>
      </div>
      <form className="card form" onSubmit={onSubmit}>
        <fieldset>
          <legend>Patient</legend>
          <label className="span-2">Patient name *<input name="patientName" required maxLength={120} autoComplete="off" /></label>
          <label>Age<input name="age" type="number" min={0} max={120} /></label>
          <label>Mobile *<input name="mobile" required inputMode="numeric" pattern="[6-9][0-9]{9}" title="10-digit mobile number" placeholder="10 digits" /></label>
        </fieldset>
        <fieldset>
          <legend>Treatment</legend>
          <label>Doctor<input name="doctorName" placeholder="e.g. Dr. Rao" /></label>
          <label>Treatment<input name="treatment" placeholder="e.g. Appendix surgery" /></label>
          <label>Room type<input name="roomType" placeholder="e.g. Single room" /></label>
          <label>Room rent a day (₹)<input name="roomRentPerDay" type="number" min={0} step={1} /></label>
          <label>Expected days<input name="expectedDays" type="number" min={1} max={365} /></label>
          <label>Expected cost (₹)<input name="expectedCost" type="number" min={0} step={1} /></label>
        </fieldset>
        {error && <p className="alert alert-block" role="alert">{error}</p>}
        <div className="actions">
          <a className="btn" href="#/">Cancel</a>
          <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Create claim'}</button>
        </div>
      </form>
    </>
  );
}
