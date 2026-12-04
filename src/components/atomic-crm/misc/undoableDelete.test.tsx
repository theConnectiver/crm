import { render } from "vitest-browser-react";
import { CoreAdminContext } from "ra-core";
import { Toaster } from "@/components/ui/sonner";
import { vi } from "vitest";
import { useUndoableDelete } from "./undoableDelete";

const Rows = ({ run }: { run: (id: number) => Promise<unknown> }) => {
  const { undoableDelete, isHidden } = useUndoableDelete();
  return (
    <ul>
      {[1, 2].map((id) =>
        isHidden(id) ? null : (
          <li key={id}>
            <span>Ligne {id}</span>
            <button
              onClick={() =>
                undoableDelete({
                  id,
                  message: `Entreprise ${id} supprimée`,
                  run: () => run(id),
                })
              }
            >
              Supprimer {id}
            </button>
          </li>
        ),
      )}
    </ul>
  );
};

const setup = async (run: (id: number) => Promise<unknown>) =>
  await render(
    <CoreAdminContext dataProvider={{} as never}>
      <Toaster />
      <Rows run={run} />
    </CoreAdminContext>,
  );

const byText = (text: string) =>
  [...document.body.querySelectorAll<HTMLElement>("*")].filter(
    (el) => el.children.length === 0 && el.textContent?.trim() === text,
  );
const has = (text: string) => byText(text).length > 0;
const press = async (text: string, index = 0) => {
  byText(text)[index].dispatchEvent(
    new MouseEvent("click", { bubbles: true, cancelable: true }),
  );
  await vi.advanceTimersByTimeAsync(0);
};
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("useUndoableDelete", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("hides the row at once and names the item with an Annuler action", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    await setup(run);
    await press("Supprimer 1");
    expect(has("Ligne 1")).toBe(false);
    expect(has("Entreprise 1 supprimée")).toBe(true);
    expect(has("Annuler")).toBe(true);
    expect(run).not.toHaveBeenCalled();
  });

  it("restores the row and sends nothing when Annuler is pressed", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    await setup(run);
    await press("Supprimer 1");
    await press("Annuler");
    await wait(20000);
    expect(has("Ligne 1")).toBe(true);
    expect(run).not.toHaveBeenCalled();
  });

  it("sends exactly one DELETE when the toast expires", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    await setup(run);
    await press("Supprimer 1");
    await wait(20000);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(1);
    expect(has("Ligne 1")).toBe(false);
  });

  it("restores the row and shows an error toast when the DELETE fails", async () => {
    const run = vi.fn().mockRejectedValue(new Error("boom"));
    await setup(run);
    await press("Supprimer 1");
    await wait(7000);
    expect(has("Ligne 1")).toBe(true);
    expect(has("La suppression a échoué")).toBe(true);
  });

  it("handles two deletes independently", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    await setup(run);
    await press("Supprimer 1");
    await press("Supprimer 2");
    await press("Annuler");
    await wait(20000);
    expect(run).toHaveBeenCalledTimes(1);
    const deleted = run.mock.calls[0][0];
    expect(has(`Ligne ${deleted}`)).toBe(false);
    expect(has(`Ligne ${3 - deleted}`)).toBe(true);
  });

  it("flushes the pending DELETE when the page is left", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const { unmount } = await setup(run);
    await press("Supprimer 1");
    unmount();
    expect(run).toHaveBeenCalledTimes(1);
  });
});
