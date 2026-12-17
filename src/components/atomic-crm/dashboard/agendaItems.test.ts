import { describe, expect, it } from "vitest";

import type { Appointment } from "../calendar/editor/appointmentsApi";
import type { Task } from "../types";
import {
  companyAddress,
  directionsUrl,
  firstPhone,
  resolveAddress,
  sortAgenda,
  telUrl,
  type AgendaItem,
} from "./agendaItems";
import { todayAgendaItems } from "./useTodayAgenda";

const item = (overrides: Partial<AgendaItem> = {}): AgendaItem => ({
  key: "event:1",
  kind: "event",
  title: "Visit",
  time: null,
  sortMs: 0,
  contactId: null,
  location: null,
  ...overrides,
});

describe("directionsUrl", () => {
  it("encodes the destination in the Google Maps directions URL", () => {
    expect(directionsUrl("12 rue de la Paix, Paris")).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=12%20rue%20de%20la%20Paix%2C%20Paris",
    );
  });
});

describe("companyAddress", () => {
  it("joins street, zip and city, and country", () => {
    expect(
      companyAddress({
        id: 1,
        name: "Acme",
        address: "12 rue de la Paix",
        zipcode: "75002",
        city: "Paris",
        country: "France",
      }),
    ).toBe("12 rue de la Paix, 75002 Paris, France");
  });

  it("returns null when only the country is known", () => {
    expect(
      companyAddress({ id: 1, name: "Acme", country: "France" }),
    ).toBeNull();
  });

  it("returns null without a company", () => {
    expect(companyAddress(undefined)).toBeNull();
  });
});

describe("resolveAddress", () => {
  const company = { id: 1, name: "Acme", city: "Lyon" };

  it("prefers the trimmed own location", () => {
    expect(
      resolveAddress(item({ location: "  5 avenue Foch " }), company),
    ).toBe("5 avenue Foch");
  });

  it("falls back to the company address", () => {
    expect(resolveAddress(item({ location: "  " }), company)).toBe("Lyon");
  });

  it("returns null when nothing is known", () => {
    expect(resolveAddress(item())).toBeNull();
  });
});

describe("phone helpers", () => {
  it("takes the first non-empty phone number", () => {
    expect(
      firstPhone({
        id: 1,
        first_name: "A",
        last_name: "B",
        phone_jsonb: [
          { number: " ", type: "Work" },
          { number: " 06 12 ", type: "Home" },
        ],
      }),
    ).toBe("06 12");
  });

  it("returns null without a phone", () => {
    expect(firstPhone(undefined)).toBeNull();
  });

  it("builds a tel URI keeping a leading plus", () => {
    expect(telUrl("+33 6 12-34")).toBe("tel:+33612" + "34");
    expect(telUrl("06 12 34")).toBe("tel:061234");
  });

  it("returns null when the number holds no digit", () => {
    expect(telUrl("n/a")).toBeNull();
    expect(telUrl("+")).toBeNull();
  });

  it("maps an extension to ;ext= for x, ext and poste", () => {
    expect(telUrl("01 23 45 67 89 x42")).toBe("tel:0123456789;ext=42");
    expect(telUrl("+33 1 23 45 67 89 ext. 7")).toBe("tel:+33123456789;ext=7");
    expect(telUrl("01 23 45 67 89 poste 123")).toBe("tel:0123456789;ext=123");
  });
});

describe("sortAgenda", () => {
  it("returns a new array ordered by time without mutating the input", () => {
    const input = [
      item({ key: "b", sortMs: 2 }),
      item({ key: "a", sortMs: 1 }),
    ];

    const result = sortAgenda(input);

    expect(result.map((entry) => entry.key)).toEqual(["a", "b"]);
    expect(input.map((entry) => entry.key)).toEqual(["b", "a"]);
  });
});

describe("todayAgendaItems", () => {
  const now = Date.parse("2026-12-17T10:00:00Z");
  const zone = "Europe/Paris";
  const appointment = (overrides: Partial<Appointment>) =>
    ({
      uid: "u",
      contactId: 1,
      title: "Event",
      start: "2026-12-17T08:30:00Z",
      end: "2026-12-17T09:30:00Z",
      location: null,
      status: "confirmed",
      ...overrides,
    }) as Appointment;
  const task = (overrides: Partial<Task>) =>
    ({
      id: 1,
      contact_id: 1,
      text: "Call back",
      due_date: "2026-12-17T12:00:00Z",
      done_date: null,
      ...overrides,
    }) as Task;

  it("keeps today's open items, events first, and drops the rest", () => {
    const result = todayAgendaItems(
      [
        appointment({ uid: "today" }),
        appointment({ uid: "cancelled", status: "cancelled" }),
        appointment({ uid: "tomorrow", start: "2026-12-18T08:30:00Z" }),
      ],
      [
        task({ id: 1 }),
        task({ id: 2, done_date: "2026-12-17T09:00:00Z" }),
        task({ id: 3, due_date: "2026-12-16T12:00:00Z" }),
      ],
      now,
      zone,
    );

    expect(result.map((entry) => entry.key)).toEqual(["event:today", "task:1"]);
    expect(result[0].time).toBe("09:30");
  });
});
