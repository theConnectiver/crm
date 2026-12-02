import {
  DEFAULT_ADMIN_KEY,
  DEFAULT_PASSWORD,
  DEFAULT_SERVICE_TOKEN,
} from "./accounts.ts";
import { startStalwartFixture } from "./stalwart.ts";

// Entry point of the fixture container (and of the local run):
//   node e2e/multi-user/fixture/main.ts
// FIXTURE_HOST (default 0.0.0.0), FIXTURE_PORT (default 8080),
// E2E_ADMIN_KEY, E2E_PASSWORD and E2E_SERVICE_TOKEN (throwaway defaults from ./accounts.ts).

const fixture = await startStalwartFixture({
  host: process.env.FIXTURE_HOST ?? "0.0.0.0",
  port: Number(process.env.FIXTURE_PORT ?? 8080),
  key: process.env.E2E_ADMIN_KEY || DEFAULT_ADMIN_KEY,
  password: process.env.E2E_PASSWORD || DEFAULT_PASSWORD,
  serviceToken: process.env.E2E_SERVICE_TOKEN || DEFAULT_SERVICE_TOKEN,
});
process.stdout.write(`stalwart fixture listening on ${fixture.port}\n`);

const stop = () => void fixture.close().then(() => process.exit(0));
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
