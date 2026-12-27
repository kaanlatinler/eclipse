import { StrictMode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { App } from './app.js';
import { ErrorBoundary } from './components/error-boundary.js';
import { TooltipProvider } from './components/tooltip.js';
import { queryClient } from './lib/query-client.js';
import { AppFailure } from './screens/failure.js';
import './styles/app.css';

const root = document.getElementById('root');
if (!root) throw new Error('The page has no #root element');

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary fallback={() => <AppFailure />}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={400}>
          <App info={await window.eclipse.getAppInfo()} />
        </TooltipProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
