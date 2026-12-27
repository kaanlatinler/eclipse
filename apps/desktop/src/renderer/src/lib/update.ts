import { queryClient } from './query-client.js';

/** Whether a new version is on its way. The main process says when that changes. */
export const updateQuery = {
  queryKey: ['update'],
  queryFn: () => window.eclipse.getUpdateState(),
  staleTime: Infinity,
};

window.eclipse.onUpdateChanged(() => {
  void queryClient.invalidateQueries({ queryKey: updateQuery.queryKey });
});
