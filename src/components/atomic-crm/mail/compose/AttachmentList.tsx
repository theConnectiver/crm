import { useTranslate } from "ra-core";
import { useRef, useState } from "react";
import { IconAction } from "../../misc/IconAction";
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

/** The attachments already added (and those still uploading) as removable chips. */
export const AttachmentChips = ({
  files,
  uploading,
  onRemove,
}: {
  files: AttachmentRef[];
  /** Names of the files being uploaded. */
  uploading: string[];
  onRemove: (blobId: string) => void;
}) => {
  const translate = useTranslate();
  if (files.length === 0 && uploading.length === 0) return null;
  return (
    <ul
      aria-label={translate("crm.mail_compose.attachments.label")}
      className="flex flex-wrap gap-1.5 text-sm"
    >
      {files.map((file) => (
        <li
          key={file.blobId}
          className="inline-flex max-w-full items-center gap-1 rounded-full border bg-muted py-0.5 pr-0.5 pl-3"
        >
          <span className="min-w-0 break-all">
            {file.name}{" "}
            <span className="text-muted-foreground">
              ({formatSize(translate, file.size)})
            </span>
          </span>
          <IconAction
            action="removeAttachment"
            label={translate("crm.mail_compose.attachments.remove", {
              name: file.name,
            })}
            className={`${paneControlFocus} shrink-0 text-muted-foreground`}
            onClick={() => onRemove(file.blobId)}
          />
        </li>
      ))}
      {uploading.map((name) => (
        <li
          key={`up-${name}`}
          className="inline-flex max-w-full items-center rounded-full border px-3 py-1.5 break-all text-muted-foreground"
        >
          {translate("crm.mail_compose.attachments.uploading", { name })}
        </li>
      ))}
    </ul>
  );
};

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
  const [over, setOver] = useState(false);
  const hasFiles = (event: React.DragEvent) =>
    [...event.dataTransfer.types].includes("Files");
  return (
    <div
      data-testid="attachment-drop"
      data-over={over || undefined}
      className="flex flex-col gap-1.5 px-3 py-1 data-over:bg-muted"
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setOver(false);
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setOver(false);
        onPick([...event.dataTransfer.files]);
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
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
        <IconAction
          action="attach"
          label={translate("crm.mail_compose.attachments.add")}
          className={paneControlFocus}
          onClick={() => input.current?.click()}
        />
        <span className="min-w-0 text-sm text-muted-foreground">
          {translate("crm.mail_compose.attachments.drop")}
        </span>
      </div>
      <AttachmentChips
        files={files}
        uploading={uploading}
        onRemove={onRemove}
      />
    </div>
  );
};
