import { useState } from "react";
import type { AttachmentRef, ComposeApi, ComposeLimits } from "./composeApi";
import { issueOf, megabytes, type ComposeIssue } from "./composeErrors";

/**
 * Uploads the picked files one by one to the mailbox, after the same limit
 * checks everywhere a message can carry files (the composer and the hub).
 * `attachments` is what the message already holds; each uploaded file is
 * handed to `onUploaded`, each refusal to `onIssue` (null clears it).
 */
export function useAttachmentUpload({
  api,
  accountId,
  limits,
  attachments,
  onUploaded,
  onIssue,
}: {
  api: Pick<ComposeApi, "upload">;
  accountId: string;
  limits: ComposeLimits;
  attachments: AttachmentRef[];
  onUploaded: (ref: AttachmentRef) => void;
  onIssue: (issue: ComposeIssue | null) => void;
}) {
  /** Names of the files being uploaded. */
  const [uploading, setUploading] = useState<string[]>([]);

  const addFiles = async (picked: File[]) => {
    onIssue(null);
    for (const file of picked) {
      const total = attachments.reduce((sum, a) => sum + a.size, 0);
      if (file.size > limits.attachmentMaxBytes) {
        onIssue({
          key: "too_large",
          params: { max: megabytes(limits.attachmentMaxBytes) },
        });
        continue;
      }
      if (total + file.size > limits.attachmentMaxBytes) {
        onIssue({
          key: "total_too_large",
          params: { max: megabytes(limits.attachmentMaxBytes) },
        });
        continue;
      }
      if (attachments.length >= limits.maxAttachments) {
        onIssue({
          key: "too_many_attachments",
          params: { max: limits.maxAttachments },
        });
        continue;
      }
      setUploading((names) => [...names, file.name]);
      try {
        onUploaded(await api.upload(accountId, file));
      } catch (error) {
        onIssue(issueOf(error, limits));
      } finally {
        setUploading((names) => names.filter((n) => n !== file.name));
      }
    }
  };

  return { uploading, addFiles };
}
