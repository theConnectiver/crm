import { describe, expect, it } from "vitest";

import { PALETTE_ACTIONS, paletteActions } from "./paletteActions";

describe("paletteActions", () => {
  it("offers the creation shortcuts on their create routes", () => {
    expect(
      PALETTE_ACTIONS.map(({ id, to }) => [id, to]),
    ).toEqual([
      ["new_contact", "/contacts/create"],
      ["new_deal", "/deals/create"],
      ["new_task", "/tasks/create"],
      ["write_mail", "/mail?compose=new"],
    ]);
  });

  it("filters on the translated label, ignoring accents and case", () => {
    const labelOf = (key: string) =>
      ({
        "crm.shell.new_contact": "Nouveau contact",
        "crm.shell.new_deal": "Nouvelle affaire",
        "crm.shell.new_task": "Nouvelle tâche",
        "crm.shell.write_mail": "Écrire un mail",
      })[key] ?? key;

    expect(paletteActions("ECRIRE", labelOf).map(({ id }) => id)).toEqual([
      "write_mail",
    ]);
    expect(paletteActions("nouvelle tache", labelOf).map(({ id }) => id)).toEqual([
      "new_task",
    ]);
    expect(paletteActions("", labelOf)).toHaveLength(4);
  });
});
