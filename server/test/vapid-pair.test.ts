import { createECDH, type ECDH } from "node:crypto";
import { describe, expect, it } from "vitest";
import { padPrivateKey, vapidPair } from "./helpers.ts";

describe("vapidPair", () => {
  it("returns a 32-byte private key when the scalar has a leading zero byte", () => {
    const scalar = Buffer.alloc(31, 7);
    const publicKey = createECDH("prime256v1").generateKeys();
    const pair = vapidPair({
      generateKeys: () => Buffer.alloc(0),
      getPublicKey: () => publicKey,
      getPrivateKey: () => scalar,
    } as unknown as ECDH);
    const decoded = Buffer.from(pair.VAPID_PRIVATE_KEY, "base64url");

    expect(decoded).toHaveLength(32);
    expect(decoded[0]).toBe(0);
    expect(decoded.subarray(1)).toEqual(scalar);
  });

  it("left-pads a short scalar with zero bytes", () => {
    const padded = padPrivateKey(Buffer.from([1, 2, 3]));

    expect(padded).toHaveLength(32);
    expect(padded.subarray(29)).toEqual(Buffer.from([1, 2, 3]));
    expect(padded.subarray(0, 29).every((b) => b === 0)).toBe(true);
  });
});
