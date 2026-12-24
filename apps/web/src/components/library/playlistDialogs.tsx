'use client';

import {
  AlertDialog,
  Button,
  FieldError,
  Form,
  Input,
  Label,
  Modal,
  TextField,
} from '@heroui/react';
import { playlistNameMaxLength, playlistNameSchema } from '@souniqo/contracts';
import {
  useEffect,
  useState,
  type ReactElement,
  type SyntheticEvent,
} from 'react';

export interface PlaylistNameDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  heading: string;
  confirmLabel: string;
  initialName?: string;
  /** Does the work. Resolves to a problem to show, or nothing when it worked (the dialog then closes). */
  onSubmit: (name: string) => Promise<string | undefined>;
}

/** Asks for a playlist name: used to create a playlist and to rename one. */
export function PlaylistNameDialog({
  isOpen,
  onOpenChange,
  heading,
  confirmLabel,
  initialName = '',
  onSubmit,
}: PlaylistNameDialogProps): ReactElement {
  const [name, setName] = useState(initialName);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [isPending, setIsPending] = useState(false);

  // Every time the dialog opens it starts fresh.
  useEffect(() => {
    if (isOpen) {
      setName(initialName);
      setProblem(undefined);
      setIsPending(false);
    }
  }, [isOpen, initialName]);

  async function handleSubmit(
    event: SyntheticEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    if (isPending) {
      return;
    }
    const checked = playlistNameSchema.safeParse(name);
    if (!checked.success) {
      setProblem(checked.error.issues[0]?.message ?? 'Check the name.');
      return;
    }
    setIsPending(true);
    const failure = await onSubmit(checked.data);
    setIsPending(false);
    if (failure === undefined) {
      onOpenChange(false);
    } else {
      setProblem(failure);
    }
  }

  const used = Array.from(name).length;
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Backdrop>
        <Modal.Container size="sm">
          <Modal.Dialog aria-label={heading}>
            <Form
              className="dialog-form"
              onSubmit={(event) => {
                void handleSubmit(event);
              }}
            >
              <Modal.Header>
                <Modal.Heading>{heading}</Modal.Heading>
              </Modal.Header>
              <Modal.Body>
                <TextField
                  autoFocus
                  fullWidth
                  isInvalid={problem !== undefined}
                  name="name"
                  value={name}
                  onChange={(value) => {
                    setName(value);
                    setProblem(undefined);
                  }}
                >
                  <Label>Name</Label>
                  <Input
                    autoComplete="off"
                    placeholder="My playlist"
                    onFocus={(event) => {
                      // Renaming usually means replacing the name, so start with it selected.
                      event.currentTarget.select();
                    }}
                  />
                  <FieldError>{problem}</FieldError>
                </TextField>
                <p className="dialog-form__count" aria-live="polite">
                  {used} of {playlistNameMaxLength} characters
                </p>
              </Modal.Body>
              <Modal.Footer>
                <Button slot="close" variant="secondary">
                  Cancel
                </Button>
                <Button type="submit" variant="primary" isPending={isPending}>
                  {confirmLabel}
                </Button>
              </Modal.Footer>
            </Form>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

export interface DeletePlaylistDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  playlistName: string;
  songCount: number;
  onConfirm: () => void;
  isPending: boolean;
}

/** Always asks before deleting a playlist, and says the songs themselves are not deleted. */
export function DeletePlaylistDialog({
  isOpen,
  onOpenChange,
  playlistName,
  songCount,
  onConfirm,
  isPending,
}: DeletePlaylistDialogProps): ReactElement {
  return (
    <AlertDialog isOpen={isOpen} onOpenChange={onOpenChange}>
      <AlertDialog.Backdrop>
        <AlertDialog.Container size="sm">
          <AlertDialog.Dialog>
            <AlertDialog.Header>
              <AlertDialog.Heading>
                Delete “{playlistName}”?
              </AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p>
                The playlist is deleted for good.{' '}
                {songCount === 1 ? 'Its song stays' : 'Its songs stay'} in the
                catalog and in your likes and other playlists.
              </p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="secondary">
                Cancel
              </Button>
              <Button
                variant="primary"
                isPending={isPending}
                onPress={onConfirm}
              >
                Delete
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </AlertDialog>
  );
}
