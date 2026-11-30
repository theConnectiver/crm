import { describe, expect, it, vi } from "vitest";
import {
  DNS_EGRESS,
  DnsEgressBlockedError,
  guardDnsResolver,
  createDnsResolver,
} from "../src/net/dnsEgress.ts";

const stub = () => ({
  resolveTxt: vi.fn(async () => [["v=spf1 -all"]]),
  resolveMx: vi.fn(async () => [{ exchange: "mx.example.test", priority: 10 }]),
});

describe("DNS egress (administration DNS check)", () => {
  it("declares system resolver, MX and TXT only, a 3 s timeout and one try", () => {
    expect(DNS_EGRESS).toEqual({
      timeoutMs: 3000,
      tries: 1,
      recordTypes: ["MX", "TXT"],
    });
    // The wrapper exposes no other lookup.
    expect(Object.keys(createDnsResolver(stub())).sort()).toEqual([
      "resolveMx",
      "resolveTxt",
    ]);
  });

  it("lets the managed domain and its subdomains through", async () => {
    const impl = stub();
    const guarded = guardDnsResolver(impl, "cosmohpi.com");

    await guarded.resolveTxt("cosmohpi.com.");
    await guarded.resolveTxt("_dmarc.Cosmohpi.com");
    await guarded.resolveMx("cosmohpi.com");

    expect(impl.resolveTxt).toHaveBeenCalledTimes(2);
    expect(impl.resolveMx).toHaveBeenCalledTimes(1);
  });

  it("refuses any other name before a query is made", () => {
    const impl = stub();
    const guarded = guardDnsResolver(impl, "cosmohpi.com");

    for (const name of [
      "evil.example",
      "cosmohpi.com.evil.example",
      "notcosmohpi.com",
      "",
    ]) {
      expect(() => guarded.resolveTxt(name), name).toThrow(
        DnsEgressBlockedError,
      );
      expect(() => guarded.resolveMx(name), name).toThrow(
        DnsEgressBlockedError,
      );
    }
    expect(impl.resolveTxt).not.toHaveBeenCalled();
    expect(impl.resolveMx).not.toHaveBeenCalled();
  });
});
