'use client';

import {
  Button,
  Description,
  FieldError,
  InputGroup,
  Label,
  TextField,
} from '@heroui/react';
import { useState, type ReactElement } from 'react';

export interface PasswordFieldProps {
  label: string;
  /** `current-password` when logging in, `new-password` when choosing one (so password managers behave). */
  autoComplete: 'current-password' | 'new-password';
  description?: string;
  minLength?: number;
}

/** A password input with a Show/Hide button. */
export function PasswordField({
  label,
  autoComplete,
  description,
  minLength,
}: PasswordFieldProps): ReactElement {
  const [isVisible, setIsVisible] = useState(false);

  return (
    <TextField
      fullWidth
      isRequired
      name="password"
      {...(minLength === undefined ? {} : { minLength })}
    >
      <Label>{label}</Label>
      <InputGroup>
        <InputGroup.Input
          autoComplete={autoComplete}
          type={isVisible ? 'text' : 'password'}
        />
        <InputGroup.Suffix>
          <Button
            aria-label={isVisible ? 'Hide password' : 'Show password'}
            size="sm"
            variant="ghost"
            onPress={() => {
              setIsVisible((visible) => !visible);
            }}
          >
            {isVisible ? 'Hide' : 'Show'}
          </Button>
        </InputGroup.Suffix>
      </InputGroup>
      {description === undefined ? null : (
        <Description>{description}</Description>
      )}
      <FieldError />
    </TextField>
  );
}
