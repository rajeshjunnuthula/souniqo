'use client';

import { FieldError, Form, Input, Label, TextField } from '@heroui/react';
import { passwordMinLength, type RegisterRequest } from '@souniqo/contracts';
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

export interface RegisterFormViewProps {
  state: SubmitState;
  onSubmit: (input: RegisterRequest) => void;
}

/** The sign-up form as pure presentation: everything it shows comes from `state`. */
export function RegisterFormView({
  state,
  onSubmit,
}: RegisterFormViewProps): ReactElement {
  function handleSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (state.status === 'pending') {
      return;
    }
    const data = new FormData(event.currentTarget);
    onSubmit({
      displayName: readText(data, 'displayName'),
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
      <TextField fullWidth isRequired name="displayName">
        <Label>Name</Label>
        <Input autoComplete="name" placeholder="How should we call you?" />
        <FieldError />
      </TextField>
      <TextField fullWidth isRequired name="email" type="email">
        <Label>Email</Label>
        <Input autoComplete="email" placeholder="you@example.com" />
        <FieldError />
      </TextField>
      <PasswordField
        autoComplete="new-password"
        description={`At least ${passwordMinLength} characters.`}
        label="Password"
        minLength={passwordMinLength}
      />
      <SubmitButton
        isPending={state.status === 'pending'}
        label="Create account"
        pendingLabel="Creating your account…"
      />
    </Form>
  );
}

/** Connects the form to the account system and sends the new user home. */
export function RegisterForm(): ReactElement {
  const { register } = useAuth();
  const router = useRouter();
  const [state, setState] = useState<SubmitState>(idleState);

  async function submit(input: RegisterRequest): Promise<void> {
    setState(pendingState);
    try {
      await register(input);
      router.replace(routes.home);
    } catch (error: unknown) {
      setState({ status: 'failed', failure: toFormFailure(error) });
    }
  }

  return (
    <RegisterFormView
      state={state}
      onSubmit={(input) => {
        void submit(input);
      }}
    />
  );
}
