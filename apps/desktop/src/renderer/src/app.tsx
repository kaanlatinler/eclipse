import { useQuery } from '@tanstack/react-query';
import type { AppInfo } from '../../shared/ipc.js';
import { selfQuery } from './lib/api.js';
import { AccountScreen } from './screens/account-screen.js';
import { AuthScreen } from './screens/auth-screen.js';
import { ConnectionScreen } from './screens/connection-screen.js';

const RETRY_MS = 5_000;

export function App({ info }: { info: AppInfo }) {
  const self = useQuery({
    ...selfQuery,
    refetchInterval: (query) => (query.state.status === 'error' ? RETRY_MS : false),
  });
  if (self.data === undefined) {
    return (
      <ConnectionScreen
        host={new URL(info.apiUrl).host}
        version={info.version}
        failed={self.isError}
        onRetry={() => void self.refetch()}
      />
    );
  }
  if (self.data === null) return <AuthScreen />;
  return <AccountScreen self={self.data} staysSignedIn={info.staysSignedIn} />;
}
