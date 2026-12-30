import { useEffect, useState } from 'react';
import { listClaims, type ClaimListItem, type ClaimStatus } from '../api/client';
import { StatusBadge } from '../components/StatusBadge';
import { Icon } from '../components/Icon';
import { dateText } from '../format';

const STATS: { label: string; statuses: ClaimStatus[] }[] = [
  { label: 'Policy check', statuses: ['POLICY_CHECK'] },
  { label: 'Preparing PA', statuses: ['PA_PREPARING', 'PA_READY'] },
  { label: 'Waiting for insurer', statuses: ['PA_SENT'] },
  { label: 'Needs action', statuses: ['PA_QUERY', 'PA_DENIED'] },
  { label: 'Approved', statuses: ['PA_APPROVED'] },
  { label: 'Final claim', statuses: ['FINAL_PREPARING', 'FINAL_READY', 'FINAL_SENT'] },
  { label: 'Paid short', statuses: ['PAID_SHORT'] },
  { label: 'Settled', statuses: ['SETTLED'] },
  { label: 'Closed', statuses: ['CLOSED'] },
];

export function ClaimsListPage() {
  const [claims, setClaims] = useState<ClaimListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listClaims().then(setClaims).catch((e: Error) => setError(e.message));
  }, []);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Claims</h1>
          <p className="sub">Every patient's cashless request, and what to do next.</p>
        </div>
        <div className="head-actions">
          <a className="btn" href="#/money">Missing money</a>
          <a className="btn btn-primary" href="#/claims/new"><Icon name="plus" /> New claim</a>
        </div>
      </div>

      {claims && claims.length > 0 && (
        <div className="stats">
          {STATS.map((s) => (
            <div key={s.label} className="stat">
              <span className="stat-num">{claims.filter((c) => s.statuses.includes(c.status)).length}</span>
              <span className="stat-label">{s.label}</span>
            </div>
          ))}
        </div>
      )}

      <section className="card card-flush">
        {error && <p className="state state-error" role="alert">{error}</p>}
        {!error && !claims && <p className="state">Loading claims…</p>}
        {claims && claims.length === 0 && (
          <div className="state empty">
            <Icon name="file" size={32} />
            <p><b>No claims yet</b></p>
            <p className="sub">Press "New claim" when a patient needs cashless treatment.</p>
          </div>
        )}
        {claims && claims.length > 0 && (
          <table className="list">
            <thead>
              <tr><th>Patient</th><th>Insurer</th><th>Status</th><th>Next step</th><th aria-label="Open" /></tr>
            </thead>
            <tbody>
              {claims.map((c) => (
                <tr key={c.id} onClick={() => (window.location.hash = `/claims/${c.id}`)}>
                  <td data-label="Patient">
                    <a className="row-link" href={`#/claims/${c.id}`}>{c.patientName}</a>
                    <div className="sub">{c.treatment ?? 'Treatment not entered'} · {dateText(c.createdAt)}</div>
                  </td>
                  <td data-label="Insurer">{c.insurer ?? <span className="sub">Not found yet</span>}</td>
                  <td data-label="Status"><StatusBadge status={c.status} /></td>
                  <td data-label="Next step">{c.nextStep}</td>
                  <td className="chev"><Icon name="chevron" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
