import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { buildContact, StoryWrapper } from "@/test/StoryWrapper";
import CallResultHost from "./CallResultCard";

const setup = async () => {
  const create = vi.fn(async (_resource: string, { data }: any) => ({
    data: { id: 99, ...data },
  }));
  const screen = await render(
    <StoryWrapper
      dataProvider={{ create }}
      data={{
        contacts: [
          buildContact({ id: 1, first_name: "Ada", last_name: "Lovelace" }),
        ],
      }}
      layoutChildren={
        <>
          <CallResultHost />
          <a href="tel:0102030405" data-call="1">
            Call Ada
          </a>
        </>
      }
    >
      <div />
    </StoryWrapper>,
  );
  await screen.getByRole("link", { name: "Call Ada" }).click();
  return { screen, create };
};

const saved = (create: ReturnType<typeof vi.fn>, resource: string) =>
  create.mock.calls
    .filter(([name]) => name === resource)
    .map(([, p]) => p.data);

describe("CallResultCard", () => {
  it.each([["Answered"], ["No answer"], ["Voicemail"], ["Wrong number"]])(
    "saves a note on the contact for the %s outcome",
    async (label) => {
      const { screen, create } = await setup();
      await screen.getByRole("radio", { name: label, exact: true }).click();
      await screen
        .getByRole("textbox", { name: /short note/i })
        .fill("Asked for a quote");
      await screen.getByRole("button", { name: "Save" }).click();

      await expect.poll(() => saved(create, "contact_notes").length).toBe(1);
      expect(saved(create, "contact_notes")[0]).toMatchObject({
        contact_id: 1,
        text: `${label}\nAsked for a quote`,
      });
      expect(saved(create, "tasks")).toHaveLength(0);
      await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
    },
  );

  it("creates a follow-up call task when a date is set", async () => {
    const { screen, create } = await setup();
    await screen.getByRole("radio", { name: "No answer" }).click();
    await screen.getByLabelText(/follow-up call/i).fill("2030-05-04");
    await screen.getByRole("button", { name: "Save" }).click();

    await expect.poll(() => saved(create, "tasks").length).toBe(1);
    expect(saved(create, "tasks")[0]).toMatchObject({
      contact_id: 1,
      type: "call",
    });
    expect(saved(create, "tasks")[0].due_date).toContain("2030-05-0");
  });

  it("creates nothing when dismissed", async () => {
    const { screen, create } = await setup();
    await screen.getByRole("radio", { name: "Voicemail" }).click();
    await screen.getByRole("button", { name: "Dismiss" }).click();

    await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

  it("cannot be saved before an outcome is picked", async () => {
    const { screen } = await setup();
    await expect
      .element(screen.getByRole("button", { name: "Save" }))
      .toBeDisabled();
  });
});
