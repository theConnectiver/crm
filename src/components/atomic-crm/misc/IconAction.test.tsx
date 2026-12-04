import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { vi } from "vitest";
import { MemoryRouter } from "react-router";
import { IconAction, IconActionLink } from "./IconAction";

const fire = (target: HTMLElement, type: string) =>
  target.dispatchEvent(
    type === "click"
      ? new MouseEvent("click", { bubbles: true, cancelable: true })
      : new PointerEvent(type, { pointerType: "touch", bubbles: true }),
  );
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(() => {
  vi.useRealTimers();
});

describe("IconAction", () => {
  it("is a button named by its label, with no visible text", async () => {
    const screen = await render(
      <IconAction action="archive" label="Archiver" onClick={() => {}} />,
    );
    const button = screen.getByRole("button", { name: "Archiver" });
    await expect.element(button).toBeVisible();
    expect(button.element().textContent).toBe("");
    await expect.element(button).not.toHaveAttribute("title");
  });

  it("shows the name as a tooltip on hover", async () => {
    const screen = await render(
      <IconAction action="markUnread" label="Marquer non lu" />,
    );
    await screen.getByRole("button", { name: "Marquer non lu" }).hover();
    await expect.element(page.getByText("Marquer non lu")).toBeVisible();
  });

  it("shows the name as a tooltip on keyboard focus", async () => {
    await render(<IconAction action="junk" label="Pourriel" />);
    await userEvent.tab();
    await expect.element(page.getByText("Pourriel")).toBeVisible();
  });

  it("runs its action on click and stays off while disabled", async () => {
    const onClick = vi.fn();
    const screen = await render(
      <>
        <IconAction
          action="flag"
          label="Ajouter une étoile"
          onClick={onClick}
        />
        <IconAction
          action="unflag"
          label="Retirer l'étoile"
          disabled
          onClick={onClick}
        />
      </>,
    );
    await screen.getByRole("button", { name: "Ajouter une étoile" }).click();
    expect(onClick).toHaveBeenCalledTimes(1);
    await expect
      .element(screen.getByRole("button", { name: "Retirer l'étoile" }))
      .toBeDisabled();
  });

  it("reports the on state of a toggle to assistive technology", async () => {
    const screen = await render(
      <IconAction action="flag" label="Suivre" aria-pressed filled />,
    );
    await expect
      .element(screen.getByRole("button", { name: "Suivre" }))
      .toHaveAttribute("aria-pressed", "true");
  });

  it("shows the name on a long press on a touch screen, without running the action", async () => {
    const onClick = vi.fn();
    const screen = await render(
      <IconAction action="trash" label="Supprimer" onClick={onClick} />,
    );
    const button = screen
      .getByRole("button", { name: "Supprimer" })
      .element() as HTMLElement;
    const touch = (type: string) =>
      button.dispatchEvent(
        new PointerEvent(type, { pointerType: "touch", bubbles: true }),
      );
    touch("pointerdown");
    // The hold is a timer (450 ms): wait it out, the press is still down.
    await new Promise((resolve) => setTimeout(resolve, 600));
    await expect.element(page.getByText("Supprimer")).toBeVisible();
    touch("pointerup");
    button.click();
    expect(onClick).not.toHaveBeenCalled();
  });

  it("runs the action on a short tap on a touch screen", async () => {
    const onClick = vi.fn();
    const screen = await render(
      <IconAction action="trash" label="Supprimer" onClick={onClick} />,
    );
    const button = screen
      .getByRole("button", { name: "Supprimer" })
      .element() as HTMLElement;
    button.dispatchEvent(
      new PointerEvent("pointerdown", { pointerType: "touch", bubbles: true }),
    );
    button.dispatchEvent(
      new PointerEvent("pointerup", { pointerType: "touch", bubbles: true }),
    );
    button.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("swallows the click that ends a long press, but not the next short tap", async () => {
    const onClick = vi.fn();
    const screen = await render(
      <IconAction action="trash" label="Supprimer" onClick={onClick} />,
    );
    const button = screen
      .getByRole("button", { name: "Supprimer" })
      .element() as HTMLElement;
    fire(button, "pointerdown");
    await wait(600);
    fire(button, "pointerup");
    fire(button, "click");
    expect(onClick).not.toHaveBeenCalled();
    await wait(200);
    fire(button, "pointerdown");
    fire(button, "pointerup");
    fire(button, "click");
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("runs the next short tap when a long press ended with no click", async () => {
    const onClick = vi.fn();
    const screen = await render(
      <IconAction action="trash" label="Supprimer" onClick={onClick} />,
    );
    const button = screen
      .getByRole("button", { name: "Supprimer" })
      .element() as HTMLElement;
    fire(button, "pointerdown");
    await wait(600);
    fire(button, "pointerup");
    await wait(200);
    fire(button, "pointerdown");
    fire(button, "pointerup");
    fire(button, "click");
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("runs the next short tap when the finger slid off after a long press", async () => {
    const onClick = vi.fn();
    const screen = await render(
      <IconAction action="trash" label="Supprimer" onClick={onClick} />,
    );
    const button = screen
      .getByRole("button", { name: "Supprimer" })
      .element() as HTMLElement;
    fire(button, "pointerdown");
    await wait(600);
    fire(button, "pointerleave");
    await wait(200);
    fire(button, "pointerdown");
    fire(button, "pointerup");
    fire(button, "click");
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("IconActionLink", () => {
  it("shows the name on a long press without following the link, and follows it on a short tap", async () => {
    const onClick = vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault(),
    );
    const screen = await render(
      <MemoryRouter>
        <IconActionLink
          action="download"
          label="Télécharger"
          href="#file"
          onClick={onClick}
        />
      </MemoryRouter>,
    );
    const link = screen
      .getByRole("link", { name: "Télécharger" })
      .element() as HTMLElement;
    fire(link, "pointerdown");
    await wait(600);
    await expect.element(page.getByText("Télécharger")).toBeVisible();
    fire(link, "pointerup");
    fire(link, "click");
    expect(onClick).not.toHaveBeenCalled();
    await wait(200);
    fire(link, "pointerdown");
    fire(link, "pointerup");
    fire(link, "click");
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("IconAction targets and names (UX-IconActions-2)", () => {
  it("carries an aria-label equal to its label, on the button and on the link", async () => {
    const screen = await render(
      <MemoryRouter>
        <IconAction action="cancel" label="Annuler" />
        <IconActionLink action="backToRecord" label="Retour" to="/deals/1" />
      </MemoryRouter>,
    );
    await expect
      .element(screen.getByRole("button", { name: "Annuler" }))
      .toHaveAttribute("aria-label", "Annuler");
    await expect
      .element(screen.getByRole("link", { name: "Retour" }))
      .toHaveAttribute("aria-label", "Retour");
  });

  it("shows the name of a link on keyboard focus", async () => {
    await render(
      <MemoryRouter>
        <IconActionLink action="backToRecord" label="Retour" to="/deals/1" />
      </MemoryRouter>,
    );
    await userEvent.tab();
    await expect.element(page.getByText("Retour")).toBeVisible();
  });

  it("is 44 px square below 768 px and smaller above", async () => {
    const screen = await render(
      <IconAction action="confirm" label="Valider" />,
    );
    const size = () =>
      screen
        .getByRole("button", { name: "Valider" })
        .element()
        .getBoundingClientRect();
    await page.viewport(390, 800);
    await vi.waitFor(() => {
      expect(size().width).toBeGreaterThanOrEqual(44);
      expect(size().height).toBeGreaterThanOrEqual(44);
    });
    await page.viewport(1280, 800);
    await vi.waitFor(() => {
      expect(size().width).toBeLessThan(44);
    });
  });

  it("keeps one tooltip open at a time when two are held on a touch screen", async () => {
    const screen = await render(
      <>
        <IconAction action="trash" label="Supprimer" />
        <IconAction action="archive" label="Archiver" />
      </>,
    );
    const first = screen
      .getByRole("button", { name: "Supprimer" })
      .element() as HTMLElement;
    const second = screen
      .getByRole("button", { name: "Archiver" })
      .element() as HTMLElement;
    fire(first, "pointerdown");
    await wait(600);
    await expect.element(page.getByText("Supprimer")).toBeVisible();
    fire(second, "pointerdown");
    await wait(600);
    await expect.element(page.getByText("Archiver")).toBeVisible();
    await vi.waitFor(() =>
      expect(
        document.querySelectorAll('[data-slot="tooltip-content"]'),
      ).toHaveLength(1),
    );
    fire(first, "pointerup");
    fire(second, "pointerup");
  });

  it("draws the destructive tone red on hover and on keyboard focus, neutral at rest", async () => {
    const screen = await render(
      <>
        <IconAction action="trash" label="Supprimer" tone="destructive" />
        <IconAction action="archive" label="Archiver" />
      </>,
    );
    const colour = (name: string) =>
      getComputedStyle(
        screen.getByRole("button", { name }).element() as HTMLElement,
      ).color;
    const neutral = colour("Archiver");
    await vi.waitFor(() => expect(colour("Supprimer")).toBe(neutral));
    const probe = document.createElement("span");
    probe.style.color = "var(--destructive)";
    document.body.append(probe);
    const red = getComputedStyle(probe).color;
    probe.remove();
    expect(red).not.toBe(neutral);
    await screen.getByRole("button", { name: "Supprimer" }).hover();
    await vi.waitFor(() => expect(colour("Supprimer")).toBe(red));
    await screen.getByRole("button", { name: "Archiver" }).hover();
    await vi.waitFor(() => expect(colour("Supprimer")).toBe(neutral));
    await userEvent.tab();
    await vi.waitFor(() => expect(colour("Supprimer")).toBe(red));
  });
});
