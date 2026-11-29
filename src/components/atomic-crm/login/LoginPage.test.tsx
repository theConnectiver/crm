import { Authenticated, CoreAdminContext } from "ra-core";
import { Route, Routes } from "react-router";
import { render } from "vitest-browser-react";
import { i18nProvider } from "../providers/commons/i18nProvider";
import { createHttpAuthProvider } from "../providers/http/authProvider";
import { LoginPage } from "./LoginPage";

const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status });

const setup = (respond: (url: string, init?: RequestInit) => Response) => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const navigate = vi.fn();
  const authProvider = createHttpAuthProvider({
    fetchImpl: async (input, init) => {
      calls.push({ url: String(input), init });
      // The server answers logout 204 whether or not a session exists.
      return String(input) === "/auth/logout"
        ? new Response(null, { status: 204 })
        : respond(String(input), init);
    },
    navigate,
  });
  return { authProvider, calls, navigate };
};

const renderApp = (authProvider: ReturnType<typeof setup>["authProvider"]) =>
  render(
    <CoreAdminContext authProvider={authProvider} i18nProvider={i18nProvider}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/"
          element={
            <Authenticated>
              <div>Private page</div>
            </Authenticated>
          }
        />
      </Routes>
    </CoreAdminContext>,
  );

const storedText = () =>
  JSON.stringify([
    ...Object.entries(localStorage),
    ...Object.entries(sessionStorage),
  ]);

describe("HTTP backend login", () => {
  beforeEach(() => {
    sessionStorage.clear();
    window.location.hash = "#/";
  });

  it("sends the browser to /auth/login from a single button", async () => {
    const { authProvider, navigate } = setup(() => json(401));
    const screen = await renderApp(authProvider);

    const button = screen.getByRole("button", {
      name: "Sign in with Stalwart",
    });
    await expect.element(button).toBeVisible();
    expect(screen.getByRole("textbox").elements()).toHaveLength(0);
    await button.click();

    expect(navigate).toHaveBeenCalledExactlyOnceWith("/auth/login");
  });

  it("shows the private page when the session is live", async () => {
    const { authProvider, calls } = setup(() =>
      json(200, { email: "admin@cosmohpi.com" }),
    );
    const screen = await renderApp(authProvider);

    await expect.element(screen.getByText("Private page")).toBeVisible();
    expect(calls[0]).toMatchObject({ url: "/auth/session" });
    expect(calls[0]!.init).toMatchObject({ credentials: "same-origin" });
  });

  it("sends the visitor back to login on a 401 session check", async () => {
    const { authProvider } = setup(() => json(401));
    const screen = await renderApp(authProvider);

    await expect
      .element(screen.getByRole("button", { name: "Sign in with Stalwart" }))
      .toBeVisible();
    expect(screen.getByText("Private page").elements()).toHaveLength(0);
  });

  it("returns to login when a data call answers 401", async () => {
    const { authProvider } = setup(() => json(401));
    await expect(
      authProvider.checkError({ status: 401 }),
    ).rejects.toMatchObject({ redirectTo: "/login" });
    await expect(
      authProvider.checkError({ status: 403 }),
    ).resolves.toBeUndefined();
  });

  it("logs out with a same-origin POST and keeps no credential in storage", async () => {
    const { authProvider, calls, navigate } = setup(() => json(401));
    const screen = await renderApp(authProvider);
    await screen.getByRole("button", { name: "Sign in with Stalwart" }).click();
    expect(navigate).toHaveBeenCalled();

    await expect(authProvider.logout({})).resolves.toBe("/login");

    const logout = calls.find((c) => c.url === "/auth/logout")!;
    expect(logout.init).toMatchObject({
      method: "POST",
      credentials: "same-origin",
    });
    expect(storedText()).not.toMatch(/token|session|cookie|password|secret/i);
  });

  it("shows the failure in an alert and re-enables the button", async () => {
    const authProvider = {
      ...setup(() => json(401)).authProvider,
      login: async () => {
        throw new Error("Server unreachable");
      },
    };
    const screen = await renderApp(authProvider);
    const button = screen.getByRole("button", {
      name: "Sign in with Stalwart",
    });
    await button.click();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Server unreachable");
    await expect.element(button).toBeEnabled();
  });

  it("re-enables the button when the page is shown again after the redirect", async () => {
    const { authProvider } = setup(() => json(401));
    const screen = await renderApp(authProvider);
    const button = screen.getByRole("button", {
      name: "Sign in with Stalwart",
    });
    await button.click();
    await expect.element(button).toBeDisabled();

    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    );

    await expect.element(button).toBeEnabled();
  });
});
