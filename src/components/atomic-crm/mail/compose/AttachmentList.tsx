import { Paperclip, X } from "lucide-react";
import { useTranslate } from "ra-core";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { paneControlFocus } from "../paneFocus";
import type { AttachmentRef } from "./composeApi";

/** A size in the catalogue's units: megabytes from 1 MB, kilobytes below. */
const formatSize = (
  translate: (key: string, params: { size: string }) => string,
  bytes: number,
): string =>
  bytes >= 1024 * 1024
    ? translate("crm.mail_compose.attachments.size_mb", {
        size: (bytes / (1024 * 1024)).toFixed(1),
      })
    : translate("crm.mail_compose.attachments.size_kb", {
        size: String(Math.max(1, Math.round(bytes / 1024))),
      });

/** Attachments of the message: a button to pick files and the list of those added. */
export const AttachmentList = ({
  files,
  uploading,
  onPick,
  onRemove,
}: {
  files: AttachmentRef[];
  /** Names of the files being uploaded. */
  uploading: string[];
  onPick: (files: File[]) => void;
  onRemove: (blobId: string) => void;
}) => {
  const translate = useTranslate();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-1.5 px-3 py-1">
      <div>
        <input
          ref={input}
          type="file"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          data-testid="attachment-input"
          onChange={(event) => {
            onPick([...(event.target.files ?? [])]);
            event.target.value = "";
          }}
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={paneControlFocus}
          onClick={() => input.current?.click()}
        >
          <Paperclip aria-hidden="true" />
          {translate("crm.mail_compose.attachments.add")}
        </Button>
      </div>
      {(files.length > 0 || uploading.length > 0) && (
        <ul
          aria-label={translate("crm.mail_compose.attachments.label")}
          className="flex flex-col gap-1 text-sm"
        >
          {files.map((file) => (
            <li key={file.blobId} className="flex items-center gap-2">
              <span>
                {file.name}{" "}
                <span className="text-muted-foreground">
                  ({formatSize(translate, file.size)})
                </span>
              </span>
              <button
                type="button"
                className="rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:bg-muted"
                aria-label={translate("crm.mail_compose.attachments.remove", {
                  name: file.name,
                })}
                onClick={() => onRemove(file.blobId)}
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
          {uploading.map((name) => (
            <li key={`up-${name}`} className="text-muted-foreground">
              {translate("crm.mail_compose.attachments.uploading", { name })}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
