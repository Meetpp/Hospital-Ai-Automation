import { useEffect, useState } from 'react';

/** Tiny hash router: #/  #/claims/new  #/claims/:id */
export function useRoute() {
  const [hash, setHash] = useState(() => window.location.hash || '#/');
  useEffect(() => {
    const onChange = () => {
      setHash(window.location.hash || '#/');
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash.slice(1);
}

export const go = (path: string) => {
  window.location.hash = path;
};
