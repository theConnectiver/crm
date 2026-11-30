import { useTranslate } from "ra-core";
import { useId, useState } from "react";
import type { MailApi, Mailbox } from "../mailbox-switch/mailApi";

const buttonClass =
  "px-2 py-1 text-sm rounded hover:bg-muted disabled:opacity-50 outline-none focus-visible:underline";

const messageOf = (error: unknown): string =>
  error instanceof Error && error.message ? error.message : String(error);

/**
 * Folder management of the open mailbox: create, rename, subscribe, delete.
 * Each action runs at once. A refusal (for example Stalwart refusing to delete
 * a folder that still holds messages) is shown as it comes.
 */
export const FolderAdmin = ({
  api,
  accountId,
  folder,
  onChanged,
  onDeleted,
}: {
  api: MailApi;
  accountId: string;
  /** The folder open in the tree, if any. */
  folder: Mailbox | undefined;
  onChanged: () => void;
  onDeleted: () => void;
}) => {
  const translate = useTranslate();
  const newId = useId();
  const renameId = useId();
  const [newName, setNewName] = useState("");
  const [renameDraft, setRenameDraft] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
      onChanged();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const renameValue =
    renameDraft && renameDraft.id === folder?.id
      ? renameDraft.name
      : (folder?.name ?? "");

  return (
    <section
      aria-label={translate("crm.mail.folder_admin.label")}
      className="flex flex-col gap-3 p-3 border-t"
    >
      <form
        className="flex flex-col gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          const name = newName.trim();
          if (!name) return;
          void run(async () => {
            await api.createFolder(accountId, { name, parentId: null });
            setNewName("");
          });
        }}
      >
        <label htmlFor={newId} className="text-sm font-medium">
          {translate("crm.mail.folder_admin.new")}
        </label>
        <div className="flex gap-1">
          <input
            id={newId}
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            className="min-w-0 grow bg-transparent text-sm outline-none"
          />
          <button
            type="submit"
            disabled={busy || newName.trim() === ""}
            className={buttonClass}
          >
            {translate("crm.mail.folder_admin.create")}
          </button>
        </div>
      </form>

      {folder ? (
        <>
          <form
            className="flex flex-col gap-1"
            onSubmit={(event) => {
              event.preventDefault();
              const name = renameValue.trim();
              if (!name || name === folder.name) return;
              void run(() => api.updateFolder(accountId, folder.id, { name }));
            }}
          >
            <label htmlFor={renameId} className="text-sm font-medium">
              {translate("crm.mail.folder_admin.rename", { name: folder.name })}
            </label>
            <div className="flex gap-1">
              <input
                id={renameId}
                value={renameValue}
                onChange={(event) =>
                  setRenameDraft({ id: folder.id, name: event.target.value })
                }
                className="min-w-0 grow bg-transparent text-sm outline-none"
              />
              <button type="submit" disabled={busy} className={buttonClass}>
                {translate("crm.mail.folder_admin.rename_button")}
              </button>
            </div>
          </form>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={folder.isSubscribed}
              disabled={busy}
              onChange={(event) =>
                void run(() =>
                  api.updateFolder(accountId, folder.id, {
                    isSubscribed: event.target.checked,
                  }),
                )
              }
            />
            {translate("crm.mail.folder_admin.subscribed")}
          </label>
          <button
            type="button"
            disabled={busy}
            className={`${buttonClass} self-start`}
            onClick={() =>
              void run(async () => {
                await api.deleteFolder(accountId, folder.id);
                onDeleted();
              })
            }
          >
            {translate("crm.mail.folder_admin.delete", { name: folder.name })}
          </button>
        </>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
};
