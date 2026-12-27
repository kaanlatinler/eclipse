import { type ReactNode, useState } from 'react';
import type { SelfUser } from '@eclipse/shared';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../components/button.js';
import { EclipseMark } from '../components/eclipse-mark.js';
import { Loadable } from '../components/loadable.js';
import { PrivacyChoices, useSaveSettings } from '../social/preferences.js';
import { settingsQuery } from '../social/queries.js';
import { OwnPicture, ProfileForm } from './own-profile.js';

/** The first minute of a new account: who the person is, and who may reach them. */
export function Onboarding({ self }: { self: SelfUser }) {
  const [step, setStep] = useState<'profile' | 'privacy'>('profile');
  const settings = useQuery(settingsQuery);
  const save = useSaveSettings();
  const finish = () => {
    save.mutate({ onboarded: true });
  };
  return (
    <main className="h-screen overflow-y-auto">
      <div className="mx-auto w-120 py-14">
        <EclipseMark
          phase={step === 'profile' ? 'apart' : 'approaching'}
          className="mb-8 h-16 w-26"
        />
        {step === 'profile' ? (
          <Step title="How others see you" text="All of this can stay empty, or change later.">
            <OwnPicture self={self} />
            <ProfileForm
              self={self}
              submit="Continue"
              onSaved={() => {
                setStep('privacy');
              }}
            />
          </Step>
        ) : (
          <Step
            title="Who can reach you"
            text="Everybody you block is always kept out, whatever you choose here."
          >
            <Loadable query={settings} what="your settings">
              {(current) => <PrivacyChoices settings={current} onChange={save.mutate} />}
            </Loadable>
            <div className="mt-6 flex gap-3">
              <Button onClick={finish}>Start using Eclipse</Button>
              <Button
                variant="quiet"
                onClick={() => {
                  setStep('profile');
                }}
              >
                Back
              </Button>
            </div>
          </Step>
        )}
        {save.error && (
          <p role="alert" className="text-flare mt-4">
            Your choice was not saved. {save.error.message}
          </p>
        )}
        {step === 'profile' && (
          <Button variant="link" className="mt-8" onClick={finish}>
            Skip this
          </Button>
        )}
      </div>
    </main>
  );
}

function Step({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="text-muted mt-2 mb-8 text-base">{text}</p>
      {children}
    </section>
  );
}
