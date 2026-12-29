import type { ClaimDetail } from '../../api/client';
import { dateTime } from '../../format';

export function HistoryStep({ history }: { history: ClaimDetail['history'] }) {
  return (
    <>
      <h2>History</h2>
      <p className="sub">Who did what, and when.</p>
      {history.length === 0 ? (
        <p className="state">Nothing yet.</p>
      ) : (
        <ol className="timeline">
          {history.map((h) => (
            <li key={h.id}>
              <span className="tl-dot" aria-hidden="true" />
              <div>
                <div>{h.action}</div>
                <div className="sub">{h.actor} · {dateTime(h.createdAt)}</div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
