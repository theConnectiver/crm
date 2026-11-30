import { expect, test } from "@playwright/test";
import { expectedStalwartHost, fixtureGet } from "./support.ts";

// Egress: the image may only reach the internal Stalwart address. The fixture
// is that address and logs the Host header of every request it receives. After
// the other specs have used every module, a request to any other name would
// show here (a public Stalwart, say, reached by a configuration slip), and
// the check below fails. This file runs last, on purpose.
//
// A call to a host that is not Stalwart cannot reach the fixture; the egress
// guard stops it inside the image (server/test/egress.test.ts), and the CI job
// also scans the image's log for such an attempt.

type Entry = { method: string; path: string; host: string; backend: string };

test("every request the image made to Stalwart used the internal address", async () => {
  const { requests } = await fixtureGet<{ requests: Entry[] }>(
    "/__fixture/log",
  );
  expect(requests.length).toBeGreaterThan(20);
  const hosts = [...new Set(requests.map((r) => r.host))];
  expect(hosts).toEqual([expectedStalwartHost]);
});

test("the suite exercised every channel to Stalwart, so the check above saw them all", async () => {
  const { requests } = await fixtureGet<{ requests: Entry[] }>(
    "/__fixture/log",
  );
  const seen = new Set(requests.map((r) => r.backend));
  // sign-in, administration, mail and calendar (JMAP and CalDAV).
  for (const backend of ["auth", "admin", "mail", "calendar"]) {
    expect(seen, backend).toContain(backend);
  }
  expect(requests.some((r) => r.path.startsWith("/dav/"))).toBe(true);
  // Nothing the image asked for was unknown to Stalwart.
  expect(requests.filter((r) => r.backend === "none")).toEqual([]);
});
