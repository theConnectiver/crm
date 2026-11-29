// Error types of the JMAP client. Messages never contain headers, bodies or
// the service token: they carry only status codes and JMAP error types.

export class JmapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** 401 or 403 from Stalwart: the service token is missing, wrong or revoked. Never retried. */
export class JmapAuthError extends JmapError {
  readonly status: number;
  constructor(status: number) {
    super(`Stalwart refused the service token (HTTP ${status})`);
    this.status = status;
  }
}

/** The request exceeded its deadline. Never retried. */
export class JmapTimeoutError extends JmapError {
  readonly timeoutMs: number;
  constructor(timeoutMs: number) {
    super(`Stalwart did not answer within ${timeoutMs} ms`);
    this.timeoutMs = timeoutMs;
  }
}

/** Connection-level failure (DNS, reset, TLS). Never retried. */
export class JmapNetworkError extends JmapError {
  constructor(reason: string) {
    super(`Stalwart is unreachable: ${reason}`);
  }
}

/** Non-success HTTP status after the retry budget (5xx, 429) or at once (other 4xx). */
export class JmapHttpError extends JmapError {
  readonly status: number;
  constructor(status: number) {
    super(`Stalwart answered HTTP ${status}`);
    this.status = status;
  }
}

/**
 * A 5xx answered a request that creates objects. The create may or may not have
 * been applied, so it is not retried (a retry could add a duplicate card).
 */
export class JmapUncertainWriteError extends JmapHttpError {
  constructor(status: number) {
    super(status);
    this.message =
      `Stalwart answered HTTP ${status} to a create; it was not retried ` +
      "because the card may already exist. Check the address book before trying again.";
  }
}

/** Two writes in a row lost against concurrent changes on the card. */
export class JmapConflictError extends JmapError {
  constructor(id: string) {
    super(
      `Contact ${id} kept changing on Stalwart; the update was not applied. Try again.`,
    );
  }
}

/** The answer is not valid JMAP, or the server lacks a required capability. */
export class JmapProtocolError extends JmapError {}

/** Method-level error: the server answered `["error", {type, description}, id]`. */
export class JmapMethodError extends JmapError {
  readonly type: string;
  readonly description?: string;
  constructor(type: string, description?: string) {
    super(
      `JMAP method error: ${type}${description ? ` (${description})` : ""}`,
    );
    this.type = type;
    this.description = description;
  }
}

/** `/changes` cannot go on from the given state: do a full sync instead. */
export class JmapCannotCalculateChangesError extends JmapMethodError {
  constructor(description?: string) {
    super("cannotCalculateChanges", description);
  }
}

export type SetErrorKind =
  | "validation"
  | "not_found"
  | "forbidden"
  | "conflict"
  | "quota"
  | "too_large"
  | "unknown";

const SET_ERROR_KINDS: Record<string, SetErrorKind> = {
  invalidProperties: "validation",
  invalidPatch: "validation",
  notFound: "not_found",
  forbidden: "forbidden",
  stateMismatch: "conflict",
  willDestroy: "conflict",
  alreadyExists: "conflict",
  overQuota: "quota",
  tooLarge: "too_large",
};

export function mapSetErrorType(type: string): SetErrorKind {
  return SET_ERROR_KINDS[type] ?? "unknown";
}

/** One rejected create, update or destroy inside a `/set` answer. */
export type SetFailure = {
  /** Creation id for `notCreated`, object id otherwise. */
  id: string;
  type: string;
  kind: SetErrorKind;
  description?: string;
  properties?: string[];
};

/** Thrown by `throwOnSetFailures` when a `/set` answer contains failures. */
export class JmapSetError extends JmapError {
  readonly failures: SetFailure[];
  constructor(failures: SetFailure[]) {
    super(
      `JMAP set rejected ${failures.length} object(s): ` +
        failures
          .map(
            (f) =>
              `${f.id}: ${f.type}${f.properties ? ` [${f.properties.join(",")}]` : ""}`,
          )
          .join("; "),
    );
    this.failures = failures;
  }
}
