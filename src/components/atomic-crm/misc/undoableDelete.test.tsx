import { render } from "vitest-browser-react";
import { CoreAdminContext } from "ra-core";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { vi } from "vitest";
import { i18nProvider } from "../providers/commons/i18nProvider";
import { UNDO_DELAY_MS, useUndoableDelete } from "./undoableDelete";

const Rows = ({
  run,
  delayMs,
  flushOnLeave,
}: {
  run: (id: number) => Promise<unknown>;
  delayMs?: number;
  flushOnLeave?: boolean;
}) => {
  const { undoableDelete, isHidden } = useUndoableDelete({ flushOnLeave });
  return (
    <ul>
      <button
        onClick={() => {
          const o = { id: 1, message: "Double", run: () => run(1), delayMs };
          undoableDelete(o);
          undoableDelete(o);
        }}
      >
        Double
      </button>
      {[1, 2, 3].map((id) =>
        isHidden(id) ? null : (
          <li key={id}>
            <span>Ligne {id}</span>
            <button
              onClick={() =>
                undoableDelete({
                  id,
                  message: `Entreprise ${id} supprimée`,
                  run: () => run(id),
                  delayMs,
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

const UndoProbe = ({
  run,
  onUndo,
}: {
  run: () => Promise<unknown>;
  onUndo: () => void;
}) => {
  const { undoableDelete } = useUndoableDelete();
  return (
    <button
      onClick={() =>
        undoableDelete({ id: 7, message: "Sonde supprimée", run, onUndo })
      }
    >
      Supprimer sonde
    </button>
  );
};

const setup = async (
  run: (id: number) => Promise<unknown>,
  delayMs?: number,
  flushOnLeave?: boolean,
) =>
  await render(
    <>
      <CoreAdminContext dataProvider={{} as never} i18nProvider={i18nProvider}>
        <Toaster />
        <Rows run={run} delayMs={delayMs} flushOnLeave={flushOnLeave} />
      </CoreAdminContext>
    </>,
  );

const undoButtons = () => {
  return [
    ...document.body.querySelectorAll<HTMLElement>('[role="status"] button'),
  ].filter((button) => button.textContent === "Annuler");
};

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
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
    vi.useFakeTimers();
  });
  afterEach(async () => {
    toast.dismiss();
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();
  });

  it("hides the row at once and names the item with an Annuler action", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    await setup(run);
    await press("Supprimer 1");
    expect(has("Ligne 1")).toBe(false);
    expect(has("Entreprise 1 supprimée")).toBe(true);
    expect(undoButtons().length).toBe(1);
    expect(run).not.toHaveBeenCalled();
  });

  it("announces the pending deletion as a status toast with a visible Annuler button", async () => {
    // Arrange
    const run = vi.fn().mockResolvedValue(undefined);
    const screen = await setup(run);

    // Act
    await press("Supprimer 1");

    // Assert
    const notice = screen.getByRole("status");
    expect(notice.element()).toBeTruthy();
    expect(screen.getByText("Entreprise 1 supprimée").element()).toBeTruthy();
    const undo = notice.getByRole("button", { name: "Annuler" }).element();
    expect(undo.textContent).toBe("Annuler");
    expect(undo.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  });

  it("removes the status toast after the 6 s window and commits the delete", async () => {
    // Arrange
    const run = vi.fn().mockResolvedValue(undefined);
    const screen = await setup(run);
    await press("Supprimer 1");
    expect(screen.getByRole("status").query()).not.toBeNull();

    // Act
    await wait(UNDO_DELAY_MS + 1000);

    // Assert
    expect(run).toHaveBeenCalledWith(1);
    expect(has("Ligne 1")).toBe(false);
    expect(screen.getByRole("status").query()).toBeNull();
  });

  it("restores the row and sends nothing when Annuler is pressed", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    await setup(run);
    await press("Supprimer 1");
    undoButtons()[0].click();
    await wait(0);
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
    undoButtons()[0].click();
    await wait(0);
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

  it("keeps the DELETE for the end of the delay when the page is left with flushOnLeave off", async () => {
    // Arrange
    const run = vi.fn().mockResolvedValue(undefined);
    const { unmount } = await setup(run, undefined, false);
    await press("Supprimer 1");

    // Act
    unmount();

    // Assert: nothing sent at once, sent when the delay ends
    expect(run).not.toHaveBeenCalled();
    await wait(6100);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("calls onUndo and sends nothing when Annuler is pressed", async () => {
    // Arrange
    const run = vi.fn().mockResolvedValue(undefined);
    const onUndo = vi.fn();
    await render(
      <CoreAdminContext dataProvider={{} as never} i18nProvider={i18nProvider}>
        <Toaster />
        <UndoProbe run={run} onUndo={onUndo} />
      </CoreAdminContext>,
    );
    await press("Supprimer sonde");

    // Act
    undoButtons()[0].click();
    await wait(0);
    await wait(7000);

    // Assert
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    ["6 s default", undefined, 6000],
    ["10 s long", 10000, 10000],
    ["custom", 3000, 3000],
  ])("sends the DELETE only after the %s delay", async (_n, delay, ms) => {
    const run = vi.fn().mockResolvedValue(undefined);
    await setup(run, delay);
    await press("Supprimer 1");
    await wait(ms - 100);
    expect(run).not.toHaveBeenCalled();
    await wait(200);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("commits the oldest delete when a third toast stacks", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    await setup(run);
    await press("Supprimer 1");
    await press("Supprimer 2");
    expect(run).not.toHaveBeenCalled();
    await press("Supprimer 3");
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(1);
    await wait(1000);
    expect(undoButtons().length).toBe(2);
  });

  it("ignores a repeated delete of the same id: one toast, one DELETE", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    await setup(run);
    await press("Double");
    expect(undoButtons().length).toBe(1);
    await wait(7000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("is never a dialog, sits bottom-centre under the safe area, with a 44 px Annuler", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    await setup(run);
    await press("Supprimer 1");
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    const toastEl = document.body.querySelector<HTMLElement>(
      "[data-sonner-toast]",
    );
    expect(toastEl?.getAttribute("data-x-position")).toBe("center");
    expect(toastEl?.getAttribute("data-y-position")).toBe("bottom");
    expect(toastEl?.style.marginBottom).toContain("safe-area-inset-bottom");
    const rect = undoButtons()[0].getBoundingClientRect();
    expect(rect.width).toBeGreaterThanOrEqual(44);
    expect(rect.height).toBeGreaterThanOrEqual(44);
  });
});
