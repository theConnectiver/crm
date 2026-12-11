import { RecordContextProvider } from "ra-core";
import { render } from "vitest-browser-react";
import { vi } from "vitest";
import { buildContact, StoryWrapper } from "@/test/StoryWrapper";
import { i18nProvider as frenchProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";
import { InfoSection } from "./InfoSection";

const api = vi.hoisted(() => ({
  list: vi.fn(async () => [{ id: 4, name: "Relance Camille", steps: [] }]),
  enrollments: vi.fn(async () => []),
  enroll: vi.fn(async () => ({})),
  unenroll: vi.fn(async () => undefined),
}));
vi.mock("../../sequences/sequencesApi", async (original) => ({
  ...(await original<object>()),
  createSequencesApi: () => api,
}));

describe("InfoSection", () => {
  it("lets the user enroll the contact in a sequence from the contact page", async () => {
    const screen = await render(
      <StoryWrapper i18nProvider={frenchProvider}>
        <RecordContextProvider value={buildContact({ id: 1 })}>
          <InfoSection />
        </RecordContextProvider>
      </StoryWrapper>,
    );
    await screen
      .getByRole("combobox", { name: "Séquence", exact: true })
      .selectOptions("4");
    await screen
      .getByRole("button", { name: "Inscrire à la séquence" })
      .click();
    await vi.waitFor(() =>
      expect(api.enroll).toHaveBeenCalledWith(4, { contactId: 1 }),
    );
  });
});
