'use client';

import { FieldError, Form, Input, Label, TextField } from '@heroui/react';
import type { LoginRequest } from '@souniqo/contracts';
import { useRouter } from 'next/navigation';
import { useState, type ReactElement, type SyntheticEvent } from 'react';
import { toFormFailure } from '@/lib/auth/authErrors';
import { readText } from '@/lib/formData';
import { routes } from '@/lib/routes';
import { useAuth } from './authProvider';
import { FormAlert } from './formAlert';
import {
  alertOf,
  fieldErrorsOf,
  idleState,
  pendingState,
  type SubmitState,
} from './formState';
import { PasswordField } from './passwordField';
import { SubmitButton } from './submitButton';

export interface LoginFormViewProps {
  state: SubmitState;
  onSubmit: (input: LoginRequest) => void;
}

/** The login form as pure presentation: everything it shows comes from `state`. */
export function LoginFormView({
  state,
  onSubmit,
}: LoginFormViewProps): ReactElement {
  function handleSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (state.status === 'pending') {
      return; // Enter pressed again while the first attempt is still going
    }
    const data = new FormData(event.currentTarget);
    onSubmit({
      email: readText(data, 'email'),
      password: readText(data, 'password'),
    });
  }

  return (
    <Form
      className="auth-form"
      validationErrors={fieldErrorsOf(state)}
      onSubmit={handleSubmit}
    >
      <FormAlert message={alertOf(state)} />
      <TextField fullWidth isRequired name="email" type="email">
        <Label>Email</Label>
        <Input autoComplete="email" placeholder="you@example.com" />
        <FieldError />
      </TextField>
      <PasswordField autoComplete="current-password" label="Password" />
      <SubmitButton
        isPending={state.status === 'pending'}
        label="Log in"
        pendingLabel="Logging in…"
      />
    </Form>
  );
}

/** Connects the form to the account system and sends the user home after logging in. */
export function LoginForm(): ReactElement {
  const { login } = useAuth();
  const router = useRouter();
  const [state, setState] = useState<SubmitState>(idleState);

  async function submit(input: LoginRequest): Promise<void> {
    setState(pendingState);
    try {
      await login(input);
      router.replace(routes.home); // stays "pending" until the page changes
    } catch (error: unknown) {
      setState({ status: 'failed', failure: toFormFailure(error) });
    }
  }

  return (
    <LoginFormView
      state={state}
      onSubmit={(input) => {
        void submit(input);
      }}
    />
  );
}
