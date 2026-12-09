import { CoreAdminContext, memoryStore } from "ra-core";
import { render } from "vitest-browser-react";
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";

import { testI18nProvider } from "../providers/commons/i18nProvider";
import { AssistantPanel } from "./AssistantPanel";
import type { AssistantApi, AssistantConfig } from "./assistantApi";

const memoryApi = () => {
  let config: AssistantConfig = {
    endpointUrl: null,
    keySet: false,
    allowedScopes: [],
    enabled: false,
    updatedAt: 0,
  };
  const saved: unknown[] = [];
  const api: AssistantApi = {
    get: async () => config,
    save: async (input) => {
      saved.push(input);
      config = {
        endpointUrl: input.endpointUrl,
        keySet:
          input.apiKey !== undefined || (config.keySet && !input.clearKey),
        allowedScopes: input.allowedScopes,
        enabled: input.enabled,
        updatedAt: 1,
      };
      return config;
    },
  };
  return { api, saved };
};

afterEach(() => document.body.replaceChildren());

test("saves the connection, shows only that a key is set and offers no mail right", async () => {
  const { api, saved } = memoryApi();
  render(
    <CoreAdminContext i18nProvider={testI18nProvider} store={memoryStore()}>
      <AssistantPanel api={api} />
    </CoreAdminContext>,
  );

  await page.getByLabelText("Model address").fill("http://assistant.local/v1");
  await page.getByLabelText("Access key (never shown)").fill("sk-secret-123");
  await page.getByRole("checkbox", { name: "Contacts (read)" }).click();
  await page.getByRole("button", { name: "Save" }).click();

  await expect.element(page.getByText("Key stored: yes")).toBeVisible();
  expect(document.body.textContent).not.toContain("sk-secret-123");
  expect(saved).toHaveLength(1);
  expect(
    page.getByText(/mail/i, { exact: false }).elements().length,
  ).toBeGreaterThan(0);
  await expect
    .element(page.getByRole("checkbox", { name: /mail/i }))
    .not.toBeInTheDocument();
});
