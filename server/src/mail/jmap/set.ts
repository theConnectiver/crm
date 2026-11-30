// Turn a refused JMAP set into an HTTP error the screen can show as it is.
// Stalwart's own wording is kept (for example a folder that still holds
// messages): it names no secret, only the folder or the message.

import { HttpError } from "../../errors.ts";
import type { SetFailure } from "../../stalwart/errors.ts";

const STATUS: Record<string, number> = {
  notFound: 404,
  mailboxHasEmail: 409,
  mailboxHasChild: 409,
  alreadyExists: 409,
  invalidProperties: 400,
  forbidden: 403,
  overQuota: 413,
  tooLarge: 413,
};

const DEFAULT_MESSAGE: Record<string, string> = {
  notFound: "Not found.",
  mailboxHasEmail: "The folder still holds messages.",
  mailboxHasChild: "The folder still has sub-folders.",
  alreadyExists: "A folder with this name already exists.",
  invalidProperties: "Invalid value.",
};

/** The HTTP error for one refused object. */
export function failureToHttpError(failure: SetFailure): HttpError {
  const status = STATUS[failure.type] ?? 422;
  const message =
    failure.description ?? DEFAULT_MESSAGE[failure.type] ?? failure.type;
  return new HttpError(status, message);
}
