import { SaveButton } from "@/components/admin/form";
import { Button } from "@/components/ui/button";
import { DrawerTitle } from "@/components/ui/drawer";
import {
  EditBase,
  Form,
  useEditContext,
  useRedirect,
  useResourceContext,
  useTranslate,
  type EditBaseProps,
  type FormProps,
} from "ra-core";
import {
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useFormState } from "react-hook-form";
import { FormDrawer } from "./FormDrawer";

export interface EditSheetProps extends EditBaseProps {
  /**
   * The children elements that will be rendered inside the sheet as form inputs
   */
  children: ReactNode;

  /**
   * Controls whether the sheet is open
   */
  open: boolean;

  /**
   * Callback fired when the sheet open state changes
   */
  onOpenChange: (open: boolean) => void;

  /**
   * The title displayed in the sheet header
   */
  title?: ReactNode;

  /**
   * Default values for the form
   */
  defaultValues?: FormProps["defaultValues"];

  /**
   * Optional actions to render in the sheet header, next to the title
   */
  headerActions?: ReactNode;
}

/**
 * A side sheet that contains an edit form with externally controlled open state.
 *
 * The sheet asks for confirmation before discarding unsaved changes, stays open
 * when the save fails, and gives the focus back to the element that opened it.
 *
 * @example
 * ```tsx
 * const [open, setOpen] = useState(false);
 *
 * return (
 *   <>
 *     <Button onClick={() => setOpen(true)}>Edit Contact</Button>
 *     <EditSheet
 *       resource="contacts"
 *       id={contactId}
 *       title="Edit Contact"
 *       open={open}
 *       onOpenChange={setOpen}
 *     >
 *       <TextInput source="first_name" />
 *       <TextInput source="last_name" />
 *       <TextInput source="email" />
 *     </EditSheet>
 *   </>
 * );
 * ```
 */
export const EditSheet = ({
  children,
  open,
  onOpenChange,
  title,
  redirect: redirectTo = "show",
  mutationOptions,
  mutationMode = "optimistic",
  defaultValues,
  headerActions,
  ...editBaseProps
}: EditSheetProps) => {
  const resource = useResourceContext(editBaseProps);
  const redirect = useRedirect();
  const translate = useTranslate();
  const [isDirty, setIsDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Read the trigger during the first render, before the drawer traps the focus.
  // Rows mount the sheet when it opens, so this is the row's edit button.
  const returnFocusRef = useRef<HTMLElement | null>(
    typeof document === "undefined" ? null : activeElement(),
  );

  // Reset transient state for each opening.
  useEffect(() => {
    if (!open) return;
    setSaveError(null);
    setConfirmDiscard(false);
  }, [open]);

  // A row may unmount the sheet when it closes: give the focus back first.
  useEffect(() => {
    return () => {
      const target = returnFocusRef.current;
      if (!target?.isConnected) return;
      requestAnimationFrame(() => {
        if (target.isConnected) target.focus();
      });
    };
  }, []);

  const closeSheet = () => {
    setConfirmDiscard(false);
    onOpenChange(false);
  };

  const requestClose = () => {
    if (confirmDiscard) {
      setConfirmDiscard(false);
      return;
    }
    if (isDirty) {
      setConfirmDiscard(true);
      return;
    }
    closeSheet();
  };

  const handleSuccess = (...args: any[]) => {
    mutationOptions?.onSuccess?.(...args);
    setSaveError(null);
    setConfirmDiscard(false);
    if (redirectTo !== false) {
      const [data] = args;
      redirect(redirectTo, resource, data?.id, data);
    }
    onOpenChange(false);
  };

  const handleError = (...args: any[]) => {
    const [error] = args;
    setSaveError(errorMessage(error) ?? translate("crm.edit_sheet.save_error"));
    mutationOptions?.onError?.(...args);
  };

  const enhancedMutationOptions = {
    ...mutationOptions,
    onSuccess: handleSuccess,
    onError: handleError,
  };

  return (
    <FormDrawer
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          onOpenChange(true);
        } else {
          requestClose();
        }
      }}
    >
      <EditBase
        {...editBaseProps}
        redirect={redirectTo}
        mutationOptions={enhancedMutationOptions}
        mutationMode={mutationMode}
      >
        <Form
          defaultValues={defaultValues}
          className="min-h-0 flex-1 flex flex-col"
        >
          <EditSheetDirtyTracker onChange={setIsDirty} />

          <div className="box-content h-14 shrink-0 flex items-center pl-4 pr-13 border-b">
            <DrawerTitle className="min-w-0 flex-1 truncate">
              <EditSheetTitle title={title} />
            </DrawerTitle>
            {headerActions && <div className="shrink-0">{headerActions}</div>}
          </div>

          {/* pb-4! overrides the bottom padding Base UI's VirtualKeyboardProvider
              adds to the focused field's scroller: measured while the drawer slides
              in, it grows the scroller and pushes the footer under the keyboard.
              FormDrawer already keeps the whole form above the keyboard.
              FIXME: remove once Base UI fixes https://github.com/mui/base-ui/issues/6025 */}
          <div className="flex-1 overflow-y-auto flex flex-col gap-3 p-4 pb-4!">
            {saveError ? (
              <p
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
              >
                {saveError}
              </p>
            ) : null}
            {confirmDiscard ? (
              <DiscardChangesConfirmation
                onCancel={() => setConfirmDiscard(false)}
                onDiscard={closeSheet}
              />
            ) : null}
            {children}
          </div>

          <div className="mt-auto border-t flex flex-row w-full gap-4 p-4">
            <SaveButton className="flex-1 h-12" />
          </div>
        </Form>
      </EditBase>
    </FormDrawer>
  );
};

/** Keeps the sheet aware of the form's dirty state without re-rendering the form. */
const EditSheetDirtyTracker = ({
  onChange,
}: {
  onChange: (isDirty: boolean) => void;
}) => {
  const { isDirty } = useFormState();
  useEffect(() => {
    onChange(isDirty);
  }, [isDirty, onChange]);
  return null;
};

const DiscardChangesConfirmation = ({
  onCancel,
  onDiscard,
}: {
  onCancel: () => void;
  onDiscard: () => void;
}) => {
  const translate = useTranslate();
  const titleId = useId();
  const messageId = useId();

  return (
    <div
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={messageId}
      className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3"
    >
      <p id={titleId} className="text-sm font-semibold text-foreground">
        {translate("crm.edit_sheet.unsaved_title")}
      </p>
      <p id={messageId} className="text-sm text-muted-foreground">
        {translate("crm.edit_sheet.unsaved_message")}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onCancel} autoFocus>
          {translate("crm.edit_sheet.cancel")}
        </Button>
        <Button variant="destructive" onClick={onDiscard}>
          {translate("crm.edit_sheet.discard")}
        </Button>
      </div>
    </div>
  );
};

const activeElement = (): HTMLElement | null => {
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : null;
};

const errorMessage = (error: unknown): string | null => {
  if (typeof error === "string" && error.length > 0) return error;
  if (error instanceof Error && error.message.length > 0) return error.message;
  if (
    error != null &&
    typeof error === "object" &&
    "message" in error &&
    typeof error.message === "string" &&
    error.message.length > 0
  ) {
    return error.message;
  }
  return null;
};

const EditSheetTitle = ({ title }: { title?: ReactNode | string | false }) => {
  const { defaultTitle } = useEditContext();

  if (title === false) {
    return null;
  }

  const resolvedTitle = title === undefined ? defaultTitle : title;
  if (resolvedTitle == null) {
    return null;
  }

  return typeof resolvedTitle === "string" ? (
    <span className="text-xl font-semibold">{resolvedTitle}</span>
  ) : (
    resolvedTitle
  );
};
