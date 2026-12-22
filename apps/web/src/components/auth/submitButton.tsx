import { Button, Spinner } from '@heroui/react';
import type { ReactElement } from 'react';

export interface SubmitButtonProps {
  isPending: boolean;
  label: string;
  pendingLabel: string;
}

/** Full-width submit button. While pending it shows a spinner and cannot be pressed again. */
export function SubmitButton({
  isPending,
  label,
  pendingLabel,
}: SubmitButtonProps): ReactElement {
  return (
    <Button fullWidth isPending={isPending} type="submit">
      {({ isPending: pending }) => (
        <>
          {pending ? <Spinner color="current" size="sm" /> : null}
          {pending ? pendingLabel : label}
        </>
      )}
    </Button>
  );
}
