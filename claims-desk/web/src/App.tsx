import { Layout } from './components/Layout';
import { ClaimsListPage } from './pages/ClaimsListPage';
import { NewClaimPage } from './pages/NewClaimPage';
import { ClaimPage } from './pages/ClaimPage';
import { useRoute } from './router';
import { MissingMoneyPage } from './pages/MissingMoneyPage';

export function App() {
  const route = useRoute();
  const claimId = route.match(/^\/claims\/([\w-]+)$/)?.[1];
  let page = <ClaimsListPage />;
  if (route === '/claims/new') page = <NewClaimPage />;
  else if (route === '/money') page = <MissingMoneyPage />;
  else if (claimId) page = <ClaimPage key={claimId} id={claimId} />;
  return <Layout>{page}</Layout>;
}
