import { Layout } from './components/Layout';
import { ClaimsListPage } from './pages/ClaimsListPage';
import { NewClaimPage } from './pages/NewClaimPage';
import { ClaimPage } from './pages/ClaimPage';
import { useRoute } from './router';

export function App() {
  const route = useRoute();
  const claimId = route.match(/^\/claims\/([\w-]+)$/)?.[1];
  let page = <ClaimsListPage />;
  if (route === '/claims/new') page = <NewClaimPage />;
  else if (claimId) page = <ClaimPage key={claimId} id={claimId} />;
  return <Layout>{page}</Layout>;
}
