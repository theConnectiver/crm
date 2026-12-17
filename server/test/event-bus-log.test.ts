import { describe, expect, it } from "vitest";
import { createEventBus, type EventClient } from "../src/hub/eventBus.ts";

describe("event bus publish", () => {
  it("logs a warning for a failing client and still reaches the others", () => {
    const warnings: string[] = [];
    const bus = createEventBus(undefined, { warn: (m) => warnings.push(m) });
    const sent: string[] = [];
    const broken: EventClient = {
      send: () => {
        throw new Error("socket closed");
      },
      close: () => {},
    };
    const healthy: EventClient = { send: (f) => sent.push(f), close: () => {} };
    bus.add(1, broken);
    bus.add(1, healthy);

    bus.publish(1, "frame");

    expect(sent).toEqual(["frame"]);
    expect(warnings).toEqual([expect.stringContaining("socket closed")]);
  });
});
