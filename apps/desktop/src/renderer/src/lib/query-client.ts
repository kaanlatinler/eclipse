import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  // `navigator.onLine` is wrong on machines with virtual adapters, so requests are always tried.
  defaultOptions: {
    queries: { retry: false, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
});
