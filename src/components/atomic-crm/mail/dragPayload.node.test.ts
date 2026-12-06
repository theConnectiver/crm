import { describe, expect, it } from "vitest";
import {
  MAIL_DRAG_TYPE,
  hasMailDrag,
  readMailDrag,
  writeMailDrag,
  type MailDragPayload,
} from "./dragPayload";

class FakeData {
  store = new Map<string, string>();
  effectAllowed: DataTransfer["effectAllowed"] = "uninitialized";
  get types() {
    return [...this.store.keys()];
  }
  setData(type: string, value: string) {
    this.store.set(type, value);
  }
  getData(type: string) {
    return this.store.get(type) ?? "";
  }
}

const payload: MailDragPayload = {
  v: 1,
  accountId: "acc",
  messages: [{ id: "m1", threadId: null, subject: "Point projet" }],
};

describe("mail drag payload", () => {
  it("reads back what was written and adds a plain-text fallback", () => {
    const data = new FakeData();

    writeMailDrag(data, payload);

    expect(hasMailDrag(data)).toBe(true);
    expect(readMailDrag(data)).toEqual(payload);
    expect(data.getData("text/plain")).toBe("Point projet");
    expect(data.effectAllowed).toBe("copyMove");
  });

  it("does not see a mail in a drag of something else", () => {
    const data = new FakeData();
    data.setData("text/plain", "hello");

    expect(hasMailDrag(data)).toBe(false);
    expect(readMailDrag(data)).toBeNull();
    expect(readMailDrag(null)).toBeNull();
  });

  it.each([
    ["not json", "{"],
    ["another version", JSON.stringify({ ...payload, v: 2 })],
    ["no account", JSON.stringify({ ...payload, accountId: "" })],
    ["no message", JSON.stringify({ ...payload, messages: [] })],
    [
      "a message without id",
      JSON.stringify({
        ...payload,
        messages: [{ id: "", threadId: null, subject: "" }],
      }),
    ],
    [
      "too many messages",
      JSON.stringify({
        ...payload,
        messages: Array.from({ length: 51 }, (_, i) => ({
          id: `m${i}`,
          threadId: null,
          subject: "",
        })),
      }),
    ],
  ])("returns null for %s", (_name, raw) => {
    const data = new FakeData();
    data.setData(MAIL_DRAG_TYPE, raw);

    expect(readMailDrag(data)).toBeNull();
  });
});
