import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EgressBlockedError, createEgressFetch } from "../src/net/egress.ts";

const servers: http.Server[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((s) => new Promise((r) => s.close(r))),
  );
});

async function listen(handler: http.RequestListener) {
  const hits: string[] = [];
  const server = http.createServer((req, res) => {
    hits.push(
      `${req.method} ${req.url} auth=${req.headers.authorization ?? ""}`,
    );
    handler(req, res);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return { port: (server.address() as AddressInfo).port, hits };
}

describe("egress guard", () => {
  it("throws before calling fetch for a host outside the allowlist", async () => {
    const fetchImpl = vi.fn();
    const guarded = createEgressFetch({
      allowedHosts: ["mail.cosmohpi.com"],
      fetchImpl,
    });
    await expect(guarded("https://evil.example/steal")).rejects.toBeInstanceOf(
      EgressBlockedError,
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("refuses non-http schemes and look-alike hosts", async () => {
    const fetchImpl = vi.fn();
    const guarded = createEgressFetch({
      allowedHosts: ["mail.cosmohpi.com"],
      fetchImpl,
    });
    await expect(guarded("file:///etc/passwd")).rejects.toThrow(
      EgressBlockedError,
    );
    await expect(
      guarded("https://mail.cosmohpi.com.evil.example/"),
    ).rejects.toThrow(EgressBlockedError);
    await expect(
      guarded("https://evil.example@mail.cosmohpi.com.evil.example/"),
    ).rejects.toThrow(EgressBlockedError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("opens no connection to a blocked host (real socket)", async () => {
    const target = await listen((_q, res) => res.end("hit"));
    const guarded = createEgressFetch({ allowedHosts: ["mail.cosmohpi.com"] });
    await expect(guarded(`http://127.0.0.1:${target.port}/`)).rejects.toThrow(
      EgressBlockedError,
    );
    expect(target.hits).toEqual([]);
  });

  it("serves a request to an allowed host", async () => {
    const target = await listen((_q, res) => res.end("ok"));
    const guarded = createEgressFetch({ allowedHosts: ["127.0.0.1"] });
    const response = await guarded(`http://127.0.0.1:${target.port}/x`);
    expect(await response.text()).toBe("ok");
    expect(target.hits).toEqual(["GET /x auth="]);
  });

  it("refuses a redirect to a foreign host without contacting it", async () => {
    const foreign = await listen((_q, res) => res.end("foreign"));
    const origin = await listen((_q, res) => {
      res.writeHead(302, {
        location: `http://localhost:${foreign.port}/landing`,
      });
      res.end();
    });
    const guarded = createEgressFetch({ allowedHosts: ["127.0.0.1"] });
    await expect(
      guarded(`http://127.0.0.1:${origin.port}/`, {
        headers: { authorization: "Bearer t" },
      }),
    ).rejects.toThrow(EgressBlockedError);
    expect(origin.hits).toHaveLength(1);
    expect(foreign.hits).toEqual([]);
  });

  it("ignores redirect: follow from the caller so hops stay checked", async () => {
    const foreign = await listen((_q, res) => res.end("foreign"));
    const origin = await listen((_q, res) => {
      res.writeHead(307, { location: `http://localhost:${foreign.port}/` });
      res.end();
    });
    const guarded = createEgressFetch({ allowedHosts: ["127.0.0.1"] });
    await expect(
      guarded(`http://127.0.0.1:${origin.port}/`, { redirect: "follow" }),
    ).rejects.toThrow(EgressBlockedError);
    expect(foreign.hits).toEqual([]);
  });

  it("follows a redirect between allowed hosts and drops credentials on a host change", async () => {
    const second = await listen((_q, res) => res.end("second"));
    const first = await listen((_q, res) => {
      res.writeHead(302, { location: `http://localhost:${second.port}/next` });
      res.end();
    });
    const guarded = createEgressFetch({
      allowedHosts: ["127.0.0.1", "localhost"],
    });
    const response = await guarded(`http://127.0.0.1:${first.port}/`, {
      headers: { authorization: "Bearer t" },
    });
    expect(await response.text()).toBe("second");
    expect(first.hits[0]).toContain("auth=Bearer t");
    expect(second.hits).toEqual(["GET /next auth="]);
  });

  it("stops after too many redirects", async () => {
    const origin = await listen((_q, res) => {
      res.writeHead(302, { location: `http://127.0.0.1:${origin.port}/loop` });
      res.end();
    });
    const guarded = createEgressFetch({
      allowedHosts: ["127.0.0.1"],
      maxRedirects: 3,
    });
    await expect(guarded(`http://127.0.0.1:${origin.port}/`)).rejects.toThrow(
      /too many redirects/,
    );
    expect(origin.hits).toHaveLength(4);
  });
});
