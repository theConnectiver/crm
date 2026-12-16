import { useState } from "react";
import { render } from "vitest-browser-react";
import { vi } from "vitest";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { notifyUndoable } from "./notifyUndoable";

const Harness = ({ delayMs = 6000 }: { delayMs?: number }) => {
  const [undos, setUndos] = useState(0);
  return (
    <>
      <button
        onClick={() =>
          notifyUndoable({
            message: "Affaire supprimée",
            undoLabel: "Annuler",
            delayMs,
            onUndo: () => setUndos((count) => count + 1),
          })
        }
      >
        Supprimer
      </button>
      <p>Annulations : {undos}</p>
    </>
  );
};

const setup = async (delayMs?: number) =>
  await render(
    <>
      <Toaster />
      <Harness delayMs={delayMs} />
    </>,
  );

const click = async (element: HTMLElement) => {
  element.click();
  await vi.advanceTimersByTimeAsync(0);
};

describe("notifyUndoable", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(async () => {
    toast.dismiss();
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();
  });

  it("shows a status toast with the message and a visible Annuler button", async () => {
    // Arrange
    const screen = await setup();

    // Act
    await click(screen.getByRole("button", { name: "Supprimer" }).element());

    // Assert
    const status = screen.getByRole("status");
    expect(status.element()).toBeTruthy();
    expect(status.element().getAttribute("aria-live")).toBe("polite");
    expect(status.element().getAttribute("aria-atomic")).toBe("true");
    expect(screen.getByText("Affaire supprimée").element()).toBeTruthy();
    const undo = status.getByRole("button", { name: "Annuler" }).element();
    expect(undo.textContent).toBe("Annuler");
    expect(undo.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  });

  it("hands control back and closes the toast when Annuler is pressed", async () => {
    // Arrange
    const screen = await setup();
    await click(screen.getByRole("button", { name: "Supprimer" }).element());

    // Act
    await click(screen.getByRole("button", { name: "Annuler" }).element());

    // Assert
    expect(screen.getByText("Annulations : 1").element()).toBeTruthy();
    await vi.advanceTimersByTimeAsync(1000);
    expect(screen.getByRole("status").query()).toBeNull();
  });

  it("keeps the toast for the delay, then closes it without an undo", async () => {
    // Arrange
    const screen = await setup();
    await click(screen.getByRole("button", { name: "Supprimer" }).element());

    // Act
    await vi.advanceTimersByTimeAsync(5900);

    // Assert
    expect(screen.getByRole("status").query()).not.toBeNull();
    expect(screen.getByText("Annulations : 0").element()).toBeTruthy();
    await vi.advanceTimersByTimeAsync(1000);
    expect(screen.getByRole("status").query()).toBeNull();
    expect(screen.getByText("Annulations : 0").element()).toBeTruthy();
  });

  it("honours a custom delay", async () => {
    // Arrange
    const screen = await setup(3000);
    await click(screen.getByRole("button", { name: "Supprimer" }).element());

    // Act
    await vi.advanceTimersByTimeAsync(2900);
    expect(screen.getByRole("status").query()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(1100);

    // Assert
    expect(screen.getByRole("status").query()).toBeNull();
  });
});
