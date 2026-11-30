import http from "node:http";
import type { AddressInfo } from "node:net";

// Fake of `POST /api/auth` as observed on Stalwart 1.2.1 (spike V1, A.2):
// answers `{ type }` with 200 for every credential outcome. It never talks to
// a real server.

export type FakeAccount = {
  password: string;
  /** The current TOTP code; set for an account with a second factor. */
  totp?: string;
  /** Success type to answer once the credentials are right. */
  success?: "authenticated" | "redirect" | "consentRequired";
};

export type AuthRequest = { body: Record<string, unknown> };

export async function startFakeAuthServer(
  accounts: Record<string, FakeAccount>,
) {
  const requests: AuthRequest[] = [];
  // Fault injection: forces the next answers (status and raw body).
  const forced: { status: number; body: string }[] = [];
  let override: string | undefined;

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const send = (status: number, body: string) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(body);
      };
      const fault = forced.shift();
      // Status 0: cut the connection after the request arrived; -1: never answer.
      if (fault?.status === 0) return req.socket.destroy();
      if (fault?.status === -1) return;
      if (fault) return send(fault.status, fault.body);
      if (req.method !== "POST" || req.url !== "/api/auth") {
        return send(404, "{}");
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<
        string,
        unknown
      >;
      requests.push({ body });
      const type = (t: string) => send(200, JSON.stringify({ type: t }));
      if (override) return type(override);
      const account = accounts[String(body.accountName)];
      if (!account || account.password !== body.accountSecret) {
        return type("failure");
      }
      if (account.totp !== undefined) {
        if (body.mfaToken === undefined) return type("mfaRequired");
        if (body.mfaToken !== account.totp) return type("failure");
      }
      return type(account.success ?? "consentRequired");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    /** The next request gets this status and raw body (0: connection cut, -1: no answer). */
    force: (status: number, body = "{}") => forced.push({ status, body }),
    /** Every request gets this `type`, whatever the credentials. */
    answerAlways: (type: string | undefined) => {
      override = type;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
export type FakeAuthServer = Awaited<ReturnType<typeof startFakeAuthServer>>;
