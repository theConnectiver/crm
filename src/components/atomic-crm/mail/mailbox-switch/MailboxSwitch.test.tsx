import { useState } from "react";
import { I18nContextProvider } from "ra-core";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { testI18nProvider } from "../../providers/commons/i18nProvider";
import { MailboxSwitch } from "./MailboxSwitch";

const alice = { accountId: "acc-alice", email: "alice@example.test" };
const bob = { accountId: "acc-bob", email: "bob@example.test" };

const Harness = ({ accounts }: { accounts: (typeof alice)[] }) => {
  const [value, setValue] = useState(alice.accountId);
  return (
    <I18nContextProvider value={testI18nProvider}>
      <MailboxSwitch accounts={accounts} value={value} onChange={setValue} />
      <p>Open: {value}</p>
    </I18nContextProvider>
  );
};

describe("mailbox switcher", () => {
  it("switches to another mailbox with one pick, no confirmation", async () => {
    const screen = await render(<Harness accounts={[alice, bob]} />);
    await expect.element(screen.getByText("Open: acc-alice")).toBeVisible();

    await page.getByRole("combobox", { name: "Mailbox" }).click();
    await page.getByRole("option", { name: "bob@example.test" }).click();

    await expect.element(screen.getByText("Open: acc-bob")).toBeVisible();
  });

  it("shows nothing to a user who has only their own mailbox", async () => {
    const screen = await render(<Harness accounts={[alice]} />);

    await expect.element(screen.getByText("Open: acc-alice")).toBeVisible();
    await expect.element(screen.getByRole("combobox")).not.toBeInTheDocument();
  });
});
