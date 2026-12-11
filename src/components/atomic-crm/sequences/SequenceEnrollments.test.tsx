import { render } from "vitest-browser-react";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import { i18nProvider as frenchProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";
import { SequenceEnrollments } from "./SequenceEnrollments";
import type { Enrollment, Sequence, SequencesApi } from "./sequencesApi";

const seq: Sequence = { id: 4, name: "Relance Camille Martin", steps: [] };
const active: Enrollment = {
  id: 11,
  sequenceId: 4,
  sequenceName: "Relance Camille Martin",
  contactId: 1,
  dealId: null,
  status: "active",
  startedAt: Date.UTC(2026, 11, 1),
  nextStepAt: Date.UTC(2026, 11, 4),
};
const apiWith = (enrollments: Enrollment[]) =>
  ({
    list: vi.fn(async () => [seq]),
    enrollments: vi.fn(async () => enrollments),
    enroll: vi.fn(async () => active),
    unenroll: vi.fn(async () => undefined),
  }) as unknown as SequencesApi;
const view = (api: SequencesApi, target = { contactId: 1 }) =>
  render(
    <StoryWrapper i18nProvider={frenchProvider}>
      <SequenceEnrollments target={target} api={api} />
    </StoryWrapper>,
  );

describe("SequenceEnrollments", () => {
  it("shows the active enrollment with its next step date", async () => {
    const screen = await view(apiWith([active]));
    await expect
      .element(
        screen.getByText("Relance Camille Martin", { exact: true }).first(),
      )
      .toBeVisible();
    await expect
      .element(screen.getByText(/prochaine étape le 4 décembre 2026/))
      .toBeVisible();
  });

  it("enrolls the contact in the chosen sequence", async () => {
    const api = apiWith([]);
    const screen = await view(api);
    await expect
      .element(screen.getByText("Aucune séquence en cours."))
      .toBeVisible();
    await screen.getByRole("combobox", { name: "Séquence" }).selectOptions("4");
    await screen
      .getByRole("button", { name: "Inscrire à la séquence" })
      .click();
    await vi.waitFor(() =>
      expect(api.enroll).toHaveBeenCalledWith(4, { contactId: 1 }),
    );
  });

  it("enrolls a deal through its deal id", async () => {
    const api = apiWith([]);
    const screen = await view(api, { dealId: 3 } as never);
    await screen.getByRole("combobox", { name: "Séquence" }).selectOptions("4");
    await screen
      .getByRole("button", { name: "Inscrire à la séquence" })
      .click();
    await vi.waitFor(() =>
      expect(api.enroll).toHaveBeenCalledWith(4, { dealId: 3 }),
    );
  });

  it("unenrolls from the stop action", async () => {
    const api = apiWith([active]);
    const screen = await view(api);
    await screen.getByRole("button", { name: "Arrêter la séquence" }).click();
    await vi.waitFor(() => expect(api.unenroll).toHaveBeenCalledWith(11));
  });
});
