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

const click = async (element: HTMLElement | SVGElement) => {
  (element as HTMLElement).click();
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
    expect(screen.getByText("Affaire supprimée").element()).toBeTruthy();
    const undo = status.getByRole("button", { name: "Annuler" }).element();
    expect(undo.textContent).toBe("Annuler");
    expect(undo.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  });

  it("is announced once: one live region, and exactly one status element", async () => {
    // Arrange
    const screen = await setup();

    // Act
    await click(screen.getByRole("button", { name: "Supprimer" }).element());

    // Assert
    const liveRegions = [
      ...document.body.querySelectorAll<HTMLElement>(
        '[aria-live], [role="status"], [role="alert"], [role="log"]',
      ),
    ].filter((el) => {
      const live = el.getAttribute("aria-live");
      return live ? live !== "off" : el.getAttribute("role") !== null;
    });
    expect(liveRegions).toHaveLength(1);
    expect(liveRegions[0].tagName).toBe("SECTION");
    expect(screen.getByRole("status").elements()).toHaveLength(1);
  });

  it("hands control back and closes the toast when Annuler is pressed", async () => {
    // Arrange
    const screen = await setup();
    await click(screen.getByRole("button", { name: "Supprimer" }).element());

    // Act
    await click(screen.getByRole("button", { name: "Annuler" }).element());

    // Assert
    expect(screen.getByText("Annulations : 1").element()).toBeTruthy();
    // Sonner unmounts a dismissed toast over a few frames, not in one tick.
    for (let i = 0; i < 10; i++) await vi.advanceTimersByTimeAsync(300);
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
