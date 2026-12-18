import { createECDH, type ECDH } from "node:crypto";
import { describe, expect, it } from "vitest";
import { padPrivateKey, vapidPair } from "./helpers.ts";

// Keeps generating until the scalar has a zero leading byte (about 1 in 256).
function shortScalarEcdh(): ECDH {
  for (;;) {
    const ecdh = createECDH("prime256v1");
    ecdh.generateKeys();
    if (ecdh.getPrivateKey().length === 31) return ecdh;
  }
}

describe("vapidPair", () => {
  it("returns a 32-byte private key when the scalar has a leading zero byte", () => {
    const ecdh = shortScalarEcdh();
    ecdh.getPrivateKey(); // 31 bytes
    const pair = vapidPair({
      generateKeys: () => Buffer.alloc(0),
      getPublicKey: () => ecdh.getPublicKey(),
      getPrivateKey: () => ecdh.getPrivateKey(),
    } as unknown as ECDH);

    expect(Buffer.from(pair.VAPID_PRIVATE_KEY, "base64url")).toHaveLength(32);
  });

  it("left-pads a short scalar with zero bytes", () => {
    const padded = padPrivateKey(Buffer.from([1, 2, 3]));

    expect(padded).toHaveLength(32);
    expect(padded.subarray(29)).toEqual(Buffer.from([1, 2, 3]));
    expect(padded.subarray(0, 29).every((b) => b === 0)).toBe(true);
  });
});
