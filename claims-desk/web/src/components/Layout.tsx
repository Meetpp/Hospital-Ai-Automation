import type { ReactNode } from 'react';

export function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="test-banner" role="alert">
        Test version: do not enter real patient details
      </div>
      <header className="top-bar">
        <a className="brand" href="#/">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18"><path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z" fill="currentColor" /></svg>
          </span>
          <span>
            Claims Desk
            <small>Insurance pre-authorisation</small>
          </span>
        </a>
        <span className="user" title="There is no login yet">
          <span className="avatar" aria-hidden="true">TS</span>
          <span className="user-name">Test staff</span>
        </span>
      </header>
      <main className="page">{children}</main>
    </>
  );
}
