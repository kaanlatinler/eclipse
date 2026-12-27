import { Button } from '../components/button.js';

/** Instead of a part of the app that could not be drawn. */
export function PartFailure({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="grid h-full place-items-center p-10">
      <div className="w-100">
        <h1 className="text-3xl font-semibold tracking-tight">This page didn’t work</h1>
        <p className="text-muted mt-2 text-base leading-relaxed">
          Something in Eclipse went wrong while showing it. The rest still works, and nothing you
          sent is lost.
        </p>
        <Button className="mt-6" onClick={onRetry}>
          Show it again
        </Button>
      </div>
    </div>
  );
}

/** Instead of the whole app. */
export function AppFailure() {
  return (
    <main role="alert" className="grid h-screen place-items-center p-10">
      <div className="w-100">
        <h1 className="text-3xl font-semibold tracking-tight">Eclipse ran into a problem</h1>
        <p className="text-muted mt-2 text-base leading-relaxed">
          The window could not be drawn. Loading it again usually helps. You stay signed in.
        </p>
        <Button
          className="mt-6"
          onClick={() => {
            window.location.reload();
          }}
        >
          Load again
        </Button>
      </div>
    </main>
  );
}
