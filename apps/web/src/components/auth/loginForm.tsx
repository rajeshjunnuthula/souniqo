'use client';

import {
  Alert,
  Button,
  FieldError,
  Form,
  Input,
  InputGroup,
  Label,
  Spinner,
  TextField,
} from '@heroui/react';
import { useState, type SyntheticEvent } from 'react';

type FormStatus = 'idle' | 'pending' | 'wrongCredentials';

// PLACEHOLDER: pretends to call the API (and always fails) so every state can be
// seen. Slices 2b and 2d replace it with the real login request.
const fakeRequestMs = 900;

export function LoginForm() {
  const [status, setStatus] = useState<FormStatus>('idle');
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus('pending');
    setTimeout(() => setStatus('wrongCredentials'), fakeRequestMs);
  }

  // HeroUI's Alert has no ARIA role by default; role="alert" makes screen readers announce it.
  return (
    <Form className="auth-form" onSubmit={handleSubmit}>
      {status === 'wrongCredentials' && (
        <Alert role="alert" status="danger">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>Email or password is incorrect.</Alert.Title>
          </Alert.Content>
        </Alert>
      )}

      <TextField fullWidth isRequired name="email" type="email">
        <Label>Email</Label>
        <Input autoComplete="email" placeholder="you@example.com" />
        <FieldError />
      </TextField>

      <TextField fullWidth isRequired name="password">
        <Label>Password</Label>
        <InputGroup>
          <InputGroup.Input
            autoComplete="current-password"
            type={isPasswordVisible ? 'text' : 'password'}
          />
          <InputGroup.Suffix>
            <Button
              aria-label={isPasswordVisible ? 'Hide password' : 'Show password'}
              size="sm"
              variant="ghost"
              onPress={() => setIsPasswordVisible((visible) => !visible)}
            >
              {isPasswordVisible ? 'Hide' : 'Show'}
            </Button>
          </InputGroup.Suffix>
        </InputGroup>
        <FieldError />
      </TextField>

      <Button fullWidth isPending={status === 'pending'} type="submit">
        {({ isPending }) => (
          <>
            {isPending ? <Spinner color="current" size="sm" /> : null}
            {isPending ? 'Logging in…' : 'Log in'}
          </>
        )}
      </Button>
    </Form>
  );
}
