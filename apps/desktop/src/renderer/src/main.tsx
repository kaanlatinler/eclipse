import { StrictMode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { ConnectionScreen } from './screens/connection-screen.js';
import './styles/app.css';

const root = document.getElementById('root');
if (!root) throw new Error('The page has no #root element');

const info = await window.eclipse.getAppInfo();
const queryClient = new QueryClient({
  // `navigator.onLine` is wrong on machines with virtual adapters, so requests are always tried.
  defaultOptions: { queries: { retry: false, networkMode: 'always' } },
});

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ConnectionScreen info={info} />
    </QueryClientProvider>
  </StrictMode>,
);
