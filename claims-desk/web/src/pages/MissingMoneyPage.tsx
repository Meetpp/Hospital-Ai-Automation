import { useEffect, useState } from 'react';
import { getMissingMoney } from '../api/client';
import { Icon } from '../components/Icon';
import { rupees } from '../format';

type Data = Awaited<ReturnType<typeof getMissingMoney>>;

export function MissingMoneyPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getMissingMoney().then(setData).catch((e: Error) => setError(e.message));
  }, []);

  return (
    <>
      <a className="back" href="#/"><Icon name="back" size={16} /> All claims</a>
      <div className="page-head">
        <div>
          <h1>Missing money</h1>
          <p className="sub">Claims paid short, and final claims with no payment {data ? `after ${data.dueDays} days` : 'for a long time'}.</p>
        </div>
      </div>
      {data && (
        <div className="stats">
          <div className="stat"><span className="stat-num">{rupees(data.totalMissing)}</span><span className="stat-label">Missing in total</span></div>
          <div className="stat"><span className="stat-num">{data.rows.length}</span><span className="stat-label">Claims to follow up</span></div>
          <div className="stat"><span className="stat-num">{data.waitingCount}</span><span className="stat-label">Final claims waiting for payment</span></div>
        </div>
      )}
      <section className="card card-flush">
        {error && <p className="state state-error" role="alert">{error}</p>}
        {!error && !data && <p className="state">Loading…</p>}
        {data && data.rows.length === 0 && (
          <div className="state empty">
            <Icon name="check" size={32} />
            <p><b>Nothing is missing</b></p>
            <p className="sub">Every final claim is paid, or still within {data.dueDays} days.</p>
          </div>
        )}
        {data && data.rows.length > 0 && (
          <table className="list">
            <thead><tr><th>Patient</th><th>Insurer</th><th>Why</th><th>Claimed</th><th>Paid</th><th>Missing</th></tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.claimId} onClick={() => (window.location.hash = `/claims/${r.claimId}`)}>
                  <td><a className="row-link" href={`#/claims/${r.claimId}`}>{r.patientName}</a>{r.insurerRef && <div className="sub">Ref {r.insurerRef}</div>}</td>
                  <td>{r.insurer ?? '—'}</td>
                  <td>{r.reason === 'PAID_SHORT' ? <span className="badge badge-paid_short"><span className="dot" aria-hidden="true" />Paid short</span> : <span className="badge badge-pa_query"><span className="dot" aria-hidden="true" />No payment for {r.daysWaiting} days</span>}</td>
                  <td>{rupees(r.claimed)}</td>
                  <td>{rupees(r.paid)}</td>
                  <td><b>{rupees(r.missing)}</b>{r.disputed > 0 && <div className="sub">{rupees(r.disputed)} disputed</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
