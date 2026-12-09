import { CoreAdminContext, memoryStore } from "ra-core";
import { render } from "vitest-browser-react";
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { AssistantPanel } from "./AssistantPanel";
import type { AssistantApi, AssistantConfig } from "./assistantApi";

const savedConfig: AssistantConfig = {
  endpointUrl: "http://model.local/v1",
  keySet: true,
  allowedScopes: [],
  enabled: true,
  updatedAt: 1,
};

const apiFailingWith = (error: string | null): AssistantApi => ({
  get: async () => savedConfig,
  save: async () => savedConfig,
  test: async () => ({ ok: false, error }),
});

const renderPanel = (api: AssistantApi) =>
  render(
    <CoreAdminContext i18nProvider={i18nProvider} store={memoryStore()}>
      <AssistantPanel api={api} />
    </CoreAdminContext>,
  );

const runConnectionTest = async () => {
  const button = page.getByRole("button", { name: "Tester la connexion" });
  await expect.element(button).toBeEnabled();
  await button.click();
};

afterEach(() => {
  document.body.innerHTML = "";
});

test.each([
  [
    "no endpoint",
    "No endpoint is set.",
    "Aucune adresse de modèle n'est enregistrée. Renseignez-la, puis enregistrez vos modifications.",
  ],
  [
    "no readable key",
    "No readable key is stored. Enter it again.",
    "La clé enregistrée ne peut pas être lue. Saisissez-la à nouveau.",
  ],
  [
    "HTTP error status",
    "The model answered HTTP 503.",
    "Le modèle a répondu avec le code HTTP 503. Vérifiez l'adresse et la clé.",
  ],
  [
    "timeout",
    "The model did not answer in time.",
    "Le modèle n'a pas répondu à temps. Vérifiez qu'il fonctionne.",
  ],
  [
    "unreachable host",
    "The model could not be reached.",
    "Le modèle est injoignable. Vérifiez l'adresse et votre réseau.",
  ],
])(
  "shows the French text for a known error: %s",
  async (_label, serverError, expectedText) => {
    renderPanel(apiFailingWith(serverError));
    await runConnectionTest();
    await expect
      .element(page.getByText(`La connexion a échoué : ${expectedText}`))
      .toBeVisible();
    await expect
      .element(page.getByText(serverError, { exact: false }))
      .not.toBeInTheDocument();
  },
);

test("falls back to the generic French message for an unknown server error", async () => {
  renderPanel(apiFailingWith("Something unexpected happened."));
  await runConnectionTest();
  await expect
    .element(
      page.getByText("La connexion a échoué : La demande a échoué. Réessayez."),
    )
    .toBeVisible();
  await expect
    .element(page.getByText("Something unexpected happened.", { exact: false }))
    .not.toBeInTheDocument();
});

test("falls back to the generic French message when the test returns no error text", async () => {
  renderPanel(apiFailingWith(null));
  await runConnectionTest();
  await expect
    .element(
      page.getByText("La connexion a échoué : La demande a échoué. Réessayez."),
    )
    .toBeVisible();
});
