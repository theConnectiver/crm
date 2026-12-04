import { renderHook } from "vitest-browser-react";
import { describe, expect, it, vi } from "vitest";
import type { ComposeBody } from "./composeApi";
import { useDraftAutosave } from "./useDraftAutosave";

const baseline: ComposeBody = {
  identityId: "id1",
  to: [{ name: "Bob", email: "bob@example.test" }],
  cc: [],
  bcc: [],
  subject: "Re: Bonjour",
  html: "<p><br></p><blockquote>Hello</blockquote>",
  attachments: [],
};

const setup = async (body: ComposeBody) => {
  const save = vi.fn(async (_body: ComposeBody) => ({ id: "draft-1" }));
  const hook = await renderHook(
    (props?: { body: ComposeBody }) =>
      useDraftAutosave({
        body: props?.body ?? body,
        baseline,
        initialDraftId: undefined,
        save,
        delayMs: 20,
      }),
    { initialProps: { body } },
  );
  return { save, hook };
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("useDraftAutosave", () => {
  it("saves nothing while the user has not edited anything", async () => {
    const { save, hook } = await setup(baseline);
    await wait(80);
    await hook.result.current.flush();
    expect(save).not.toHaveBeenCalled();
  });

  it("saves nothing when an untouched reply is closed, even if the body was normalised", async () => {
    const { save, hook } = await setup({ ...baseline, html: "<p></p>" });
    await hook.result.current.flush();
    expect(save).not.toHaveBeenCalled();
  });

  it("saves the draft after the user edits the message", async () => {
    const { save, hook } = await setup(baseline);
    hook.result.current.touch();
    await hook.rerender({ body: { ...baseline, subject: "Re: Salut" } });
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]![0].subject).toBe("Re: Salut");
  });
});
