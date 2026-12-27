import { type ReactNode, useState } from 'react';
import {
  type Credentials,
  credentialsSchema,
  emailOnlySchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '@eclipse/shared';
import { Button } from '../components/button.js';
import { EclipseMark, type Phase } from '../components/eclipse-mark.js';
import { Field } from '../components/field.js';
import { Form } from '../components/form.js';
import { ApiError, publicApi, setSelf, unwrap } from '../lib/api.js';
import { type Errors, useForm } from '../lib/use-form.js';

type Step =
  | { name: 'sign-in'; email?: string; notice?: string }
  | { name: 'register' }
  | { name: 'verify'; credentials?: Credentials }
  | { name: 'forgot'; email?: string }
  | { name: 'reset'; email: string };

/** The disc closes in as the person gets nearer to being inside. */
const PHASES: Record<Step['name'], Phase> = {
  'sign-in': 'apart',
  register: 'apart',
  forgot: 'apart',
  verify: 'approaching',
  reset: 'approaching',
};

async function signIn(credentials: Credentials): Promise<void> {
  setSelf(unwrap(await window.eclipse.signIn(credentials)));
}

const post = (path: string, body: object) => publicApi({ method: 'POST', path, body });

export function AuthScreen() {
  const [step, setStep] = useState<Step>({ name: 'sign-in' });
  return (
    <main className="grid h-screen grid-cols-[minmax(0,1fr)_minmax(26rem,1fr)] overflow-hidden">
      <div className="flex items-center justify-end">
        <EclipseMark phase={PHASES[step.name]} className="h-auto w-[min(130%,60rem)] shrink-0" />
      </div>
      <div className="flex items-center overflow-y-auto pl-6">
        <div className="w-90 py-10">
          {step.name === 'sign-in' && <SignIn step={step} go={setStep} />}
          {step.name === 'register' && <Register go={setStep} />}
          {step.name === 'verify' && <Verify credentials={step.credentials} go={setStep} />}
          {step.name === 'forgot' && <Forgot email={step.email} go={setStep} />}
          {step.name === 'reset' && <Reset email={step.email} go={setStep} />}
        </div>
      </div>
    </main>
  );
}

type Go = (step: Step) => void;

function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mb-7">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      {children && <p className="text-muted mt-2 text-base leading-relaxed">{children}</p>}
    </header>
  );
}

function SignIn({ step, go }: { step: Extract<Step, { name: 'sign-in' }>; go: Go }) {
  const form = useForm(credentialsSchema, signIn);
  return (
    <>
      <Heading title="Sign in to Eclipse">{step.notice}</Heading>
      <Form
        form={form}
        submit="Sign in"
        actions={
          <Button
            variant="link"
            onClick={() => {
              go({ name: 'forgot' });
            }}
          >
            Forgot password
          </Button>
        }
      >
        <CredentialFields email={step.email} errors={form.errors} />
      </Form>
      <p className="text-muted mt-8">
        New here?{' '}
        <Button
          variant="link"
          onClick={() => {
            go({ name: 'register' });
          }}
        >
          Create an account
        </Button>
      </p>
      <p className="text-muted mt-2">
        Have a code?{' '}
        <Button
          variant="link"
          onClick={() => {
            go({ name: 'verify' });
          }}
        >
          Verify your email
        </Button>
      </p>
    </>
  );
}

function Register({ go }: { go: Go }) {
  const form = useForm(registerSchema, async (values) => {
    await post('/auth/register', values);
    go({ name: 'verify', credentials: { email: values.email, password: values.password } });
  });
  return (
    <>
      <Heading title="Create an account" />
      <Form form={form} submit="Create account" actions={<BackToSignIn go={go} />}>
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          autoFocus
          error={form.errors['email']}
        />
        <Field
          label="Username"
          name="username"
          autoComplete="off"
          hint="Letters a to z, numbers, dots and underscores. Friends find you by it."
          error={form.errors['username']}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          hint="At least 10 characters."
          error={form.errors['password']}
        />
      </Form>
    </>
  );
}

function Verify({ credentials, go }: { credentials: Credentials | undefined; go: Go }) {
  const form = useForm(
    verifyEmailSchema,
    async (values) => {
      await post('/auth/email/verify', values);
      try {
        await signIn(values);
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        const notice = 'Your email is verified. Sign in to continue.';
        go({ name: 'sign-in', email: values.email, notice });
      }
    },
    credentials,
  );
  return (
    <>
      {credentials ? (
        <Heading title="Check your email">
          If <Strong>{credentials.email}</Strong> is new to Eclipse, a code is on its way there.
        </Heading>
      ) : (
        <Heading title="Verify your email">
          Use the email and password you registered with, and the newest code we sent.
        </Heading>
      )}
      <Form form={form} submit="Verify email" actions={<BackToSignIn go={go} />}>
        {!credentials && <CredentialFields errors={form.errors} />}
        <CodeField autoFocus={credentials !== undefined} error={form.errors['code']} />
      </Form>
      {credentials && <Resend path="/auth/email/resend" email={credentials.email} />}
    </>
  );
}

function CredentialFields({ email, errors }: { email?: string | undefined; errors: Errors }) {
  return (
    <>
      <Field
        label="Email"
        name="email"
        type="email"
        autoComplete="username"
        autoFocus
        defaultValue={email}
        error={errors['email']}
      />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        error={errors['password']}
      />
    </>
  );
}

function Forgot({ email, go }: { email: string | undefined; go: Go }) {
  const form = useForm(emailOnlySchema, async (values) => {
    await post('/auth/password/forgot', values);
    go({ name: 'reset', email: values.email });
  });
  return (
    <>
      <Heading title="Reset your password">
        Enter your account’s email. We’ll send a code that lets you choose a new password.
      </Heading>
      <Form form={form} submit="Send code" actions={<BackToSignIn go={go} />}>
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="username"
          autoFocus
          defaultValue={email}
          error={form.errors['email']}
        />
      </Form>
    </>
  );
}

function Reset({ email, go }: { email: string; go: Go }) {
  const form = useForm(
    resetPasswordSchema,
    async (values) => {
      await post('/auth/password/reset', values);
      go({
        name: 'sign-in',
        email,
        notice: 'Your password is changed, and every device is signed out. Sign in again.',
      });
    },
    { email },
  );
  return (
    <>
      <Heading title="Choose a new password">
        If <Strong>{email}</Strong> has an account, a code is on its way there.
      </Heading>
      <Form form={form} submit="Change password" actions={<BackToSignIn go={go} />}>
        <CodeField error={form.errors['code']} />
        <Field
          label="New password"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          hint="At least 10 characters."
          error={form.errors['newPassword']}
        />
      </Form>
      <Resend path="/auth/password/forgot" email={email} />
    </>
  );
}

function Strong({ children }: { children: ReactNode }) {
  return <strong className="text-moonlight font-medium break-words">{children}</strong>;
}

export function CodeField({
  error,
  autoFocus = true,
}: {
  error?: string | undefined;
  autoFocus?: boolean;
}) {
  return (
    <Field
      label="Code"
      name="code"
      placeholder="XXXXX-XXXXX"
      autoComplete="one-time-code"
      autoFocus={autoFocus}
      className="tracking-widest uppercase placeholder:text-line"
      error={error}
    />
  );
}

function BackToSignIn({ go }: { go: Go }) {
  return (
    <Button
      variant="link"
      onClick={() => {
        go({ name: 'sign-in' });
      }}
    >
      Back to sign in
    </Button>
  );
}

function Resend({ path, email }: { path: string; email: string }) {
  const [state, setState] = useState<string | null>(null);
  const resend = async () => {
    try {
      await post(path, { email });
      setState('Sent again. Only the newest code works.');
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setState(error.message);
    }
  };
  return (
    <p className="text-muted mt-8" aria-live="polite">
      {state ?? (
        <>
          Nothing there?{' '}
          <Button variant="link" onClick={() => void resend()}>
            Send another code
          </Button>
        </>
      )}
    </p>
  );
}
