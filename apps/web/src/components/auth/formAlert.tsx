import { Alert } from '@heroui/react';
import type { ReactElement } from 'react';

/** The banner above a form. Nothing is rendered without a message. */
export function FormAlert({
  message,
}: {
  message: string | undefined;
}): ReactElement | null {
  if (message === undefined) {
    return null;
  }
  return (
    // HeroUI's Alert has no ARIA role by default; role="alert" makes screen readers announce it.
    <Alert role="alert" status="danger">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{message}</Alert.Title>
      </Alert.Content>
    </Alert>
  );
}
