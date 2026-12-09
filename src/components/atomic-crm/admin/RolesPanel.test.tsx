import { I18nContextProvider } from "ra-core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { testI18nProvider } from "../providers/commons/i18nProvider";
import { RolesPanel } from "./RolesPanel";
import { rolesApi } from "./rolesApi";

vi.mock("./rolesApi", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  rolesApi: {
    roles: vi.fn(),
    teams: vi.fn(),
    members: vi.fn(),
    createTeam: vi.fn(),
    createRole: vi.fn(),
    updateRole: vi.fn(),
    deleteRole: vi.fn(),
    deleteTeam: vi.fn(),
    assign: vi.fn(),
  },
}));

const renderPanel = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nContextProvider value={testI18nProvider}>
        <RolesPanel />
      </I18nContextProvider>
    </QueryClientProvider>,
  );

describe("RolesPanel", () => {
  beforeEach(() => {
    vi.mocked(rolesApi.roles).mockResolvedValue([
      {
        id: 1,
        name: "Standard",
        is_default: true,
        permissions: { "*": { read: "all", write: "all", delete: "all" } },
        members: 2,
      },
    ]);
    vi.mocked(rolesApi.teams).mockResolvedValue([]);
    vi.mocked(rolesApi.members).mockResolvedValue([
      {
        id: 2,
        email: "camille.martin@exemple.fr",
        role: "user",
        role_id: null,
        team_id: null,
      },
    ]);
    vi.mocked(rolesApi.createTeam).mockResolvedValue({
      id: 1,
      name: "Ventes",
      members: 0,
    });
  });

  it("shows the default role and the members, and creates a team", async () => {
    await renderPanel();
    await expect
      .element(page.getByRole("region", { name: "Standard" }))
      .toBeVisible();
    await expect
      .element(page.getByText("camille.martin@exemple.fr"))
      .toBeVisible();
    await page.getByLabelText("Team name").fill("Ventes");
    await page.getByRole("button", { name: "Add the team" }).click();
    await vi.waitFor(() =>
      expect(rolesApi.createTeam).toHaveBeenCalledWith({ name: "Ventes" }),
    );
  });
});
