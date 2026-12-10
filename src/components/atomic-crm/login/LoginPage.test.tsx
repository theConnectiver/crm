import { useEffect } from "react";
import { Authenticated, CoreAdminContext, useNotify } from "ra-core";
import { Route, Routes } from "react-router";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { i18nProvider } from "../providers/commons/i18nProvider";
import { createHttpAuthProvider } from "../providers/http/authProvider";
import { LoginPage } from "./LoginPage";

const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status });

const TOTP_LABEL = "Code de l'application d'authentification";

type Call = { url: string; init?: RequestInit };

/** `loggedIn` flips once the fake server accepts a POST /api/auth/login. */
const setup = (
  loginAnswer: (body: Record<string, string>) => Response,
  respond: (url: string) => Response = () => json(401),
  logoutAnswer: () => Response = () => new Response(null, { status: 204 }),
) => {
  const calls: Call[] = [];
  let loggedIn = false;
  const authProvider = createHttpAuthProvider({
    fetchImpl: async (input, init) => {
      const url = String(input);
      calls.push({ url, init });
      if (url === "/auth/logout") return logoutAnswer();
      if (url === "/api/auth/login") {
        const answer = loginAnswer(JSON.parse(String(init?.body)));
        loggedIn = answer.ok;
        return answer;
      }
      if (url === "/auth/session" && loggedIn) {
        return json(200, { email: "ada@example.com" });
      }
      return respond(url);
    },
  });
  return { authProvider, calls };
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

const fill = async (
  screen: Awaited<ReturnType<typeof renderApp>>,
  label: string,
  value: string,
) => screen.getByLabelText(label).fill(value);

const submitCredentials = async (
  screen: Awaited<ReturnType<typeof renderApp>>,
) => {
  await fill(screen, "Adresse e-mail", "ada@example.com");
  await fill(screen, "Mot de passe", "correct horse");
  await screen.getByRole("button", { name: "Se connecter" }).click();
};

describe("HTTP backend login page", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.location.hash = "#/";
  });

  it("shows the login page from / when there is no session, even if logout answers 401", async () => {
    const { authProvider, calls } = setup(
      () => json(200),
      () => json(401, { message: "No session." }),
      () => json(401, { message: "No session." }),
    );
    const screen = await renderApp(authProvider);

    await expect
      .element(screen.getByRole("button", { name: "Se connecter" }))
      .toBeVisible();
    expect(screen.getByText("Private page").elements()).toHaveLength(0);
    expect(calls.some((c) => c.url === "/auth/logout")).toBe(true);
  });

  it("logs in with e-mail and password and shows the private page", async () => {
    const { authProvider, calls } = setup(() => json(200));
    const screen = await renderApp(authProvider);

    await submitCredentials(screen);

    await expect.element(screen.getByText("Private page")).toBeVisible();
    const post = calls.find((c) => c.url === "/api/auth/login")!;
    expect(post.init).toMatchObject({
      method: "POST",
      credentials: "same-origin",
    });
    expect(JSON.parse(String(post.init!.body))).toEqual({
      email: "ada@example.com",
      password: "correct horse",
    });
  });

  it("shows a wrong-credentials message on 401 and keeps the form", async () => {
    const { authProvider } = setup(() =>
      json(401, { code: "invalid_credentials", message: "nope" }),
    );
    const screen = await renderApp(authProvider);

    await submitCredentials(screen);

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("E-mail, mot de passe ou code incorrect.");
    expect(screen.getByText("Private page").elements()).toHaveLength(0);
    expect(screen.getByLabelText(TOTP_LABEL).elements()).toHaveLength(0);
  });

  it("sends one request when the form is submitted repeatedly while one is in flight", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { authProvider, calls } = setup(() => json(200));
    const slow: typeof authProvider = {
      ...authProvider,
      login: async (params) => {
        await gate;
        return authProvider.login(params);
      },
    };
    const screen = await renderApp(slow);
    await fill(screen, "Adresse e-mail", "ada@example.com");
    await fill(screen, "Mot de passe", "correct horse");
    const button = screen.getByRole("button", { name: "Se connecter" });
    await button.click();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("{Enter}");
    await expect.element(button).toBeDisabled();
    release();

    await expect.element(screen.getByText("Private page")).toBeVisible();
    expect(calls.filter((c) => c.url === "/api/auth/login")).toHaveLength(1);
  });

  it("tells how long to wait when the server sends Retry-After", async () => {
    const { authProvider, calls } = setup(
      () =>
        new Response(JSON.stringify({ message: "x" }), {
          status: 429,
          headers: { "retry-after": "420" },
        }),
    );
    const screen = await renderApp(authProvider);

    await submitCredentials(screen);

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Trop de tentatives. Réessayez dans 7 minutes.");
    expect(calls.filter((c) => c.url === "/api/auth/login")).toHaveLength(1);
  });

  it("asks for the authenticator code only when the server requires it", async () => {
    const { authProvider, calls } = setup((body) =>
      body.totp
        ? json(200)
        : json(401, { code: "totp_required", message: "code" }),
    );
    const screen = await renderApp(authProvider);
    expect(screen.getByLabelText(TOTP_LABEL).elements()).toHaveLength(0);

    await submitCredentials(screen);

    const totp = screen.getByLabelText(TOTP_LABEL);
    await expect.element(totp).toBeVisible();
    // Asking for the code is not an error.
    await expect.element(screen.getByRole("alert")).toHaveTextContent("");
    await expect
      .element(screen.getByRole("status"))
      .toHaveTextContent(
        "Saisissez le code à 6 chiffres de votre application d'authentification.",
      );
    await expect.element(totp).toHaveFocus();
    await totp.fill("123456");
    await screen.getByRole("button", { name: "Se connecter" }).click();

    await expect.element(screen.getByText("Private page")).toBeVisible();
    const last = calls.filter((c) => c.url === "/api/auth/login").at(-1)!;
    expect(JSON.parse(String(last.init!.body))).toMatchObject({
      totp: "123456",
    });
  });

  it("puts the error state on the single container, not on each field", async () => {
    const { authProvider } = setup(() =>
      json(401, { code: "invalid_credentials", message: "nope" }),
    );
    const screen = await renderApp(authProvider);

    await submitCredentials(screen);
    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("E-mail, mot de passe ou code incorrect.");

    const surface = screen.getByTestId("login-surface").element();
    expect(getComputedStyle(surface).borderTopColor).not.toBe(
      getComputedStyle(document.body).borderTopColor,
    );
    for (const label of ["Adresse e-mail", "Mot de passe"]) {
      const input = screen.getByLabelText(label).element();
      expect(input).toHaveAttribute("aria-invalid", "true");
      expect(input).toHaveAttribute("aria-describedby", "login-error");
      const style = getComputedStyle(input);
      // No ring: every shadow layer has zero offset, blur and spread.
      expect(style.boxShadow).not.toMatch(/[1-9]\d*(\.\d+)?px/);
      expect(style.borderTopWidth).toBe("0px");
    }
  });

  it("clears a refused authenticator code", async () => {
    const { authProvider } = setup((body) =>
      body.totp
        ? json(401, { code: "invalid_credentials", message: "x" })
        : json(401, { code: "totp_required", message: "code" }),
    );
    const screen = await renderApp(authProvider);
    await submitCredentials(screen);
    await screen.getByLabelText(TOTP_LABEL).fill("123456");
    await screen.getByRole("button", { name: "Se connecter" }).click();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("E-mail, mot de passe ou code incorrect.");
    await expect.element(screen.getByLabelText(TOTP_LABEL)).toHaveValue("");
  });

  it.each([
    [429, "Trop de tentatives. Patientez quelques minutes avant de réessayer."],
    [503, "Le service de connexion est indisponible. Réessayez plus tard."],
  ])("explains a %i answer", async (status, text) => {
    const { authProvider } = setup(() => json(status, { message: "x" }));
    const screen = await renderApp(authProvider);

    await submitCredentials(screen);

    await expect.element(screen.getByRole("alert")).toHaveTextContent(text);
  });

  it("sends the visitor to the login form when the session check answers 401", async () => {
    const { authProvider, calls } = setup(() => json(401));
    const screen = await renderApp(authProvider);

    await expect
      .element(screen.getByRole("button", { name: "Se connecter" }))
      .toBeVisible();
    expect(calls[0]).toMatchObject({ url: "/auth/session" });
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
    const { authProvider, calls } = setup(() => json(200));
    const screen = await renderApp(authProvider);
    await submitCredentials(screen);
    await expect.element(screen.getByText("Private page")).toBeVisible();

    await expect(authProvider.logout({})).resolves.toBe("/login");

    const logout = calls.find((c) => c.url === "/auth/logout")!;
    expect(logout.init).toMatchObject({
      method: "POST",
      credentials: "same-origin",
    });
    expect(storedText()).not.toMatch(
      /token|session|cookie|password|secret|correct horse/i,
    );
  });

  it("carries the focus outline on the container, never on the native input", async () => {
    const { authProvider } = setup(() => json(200));
    const screen = await renderApp(authProvider);

    await expect.element(screen.getByLabelText("Adresse e-mail")).toBeVisible();
    await userEvent.click(screen.getByLabelText("Adresse e-mail").element());

    const input = screen.getByLabelText("Adresse e-mail").element();
    expect(document.activeElement).toBe(input);
    const surface = getComputedStyle(
      screen.getByTestId("login-surface").element(),
    );
    expect(surface.outlineStyle).toBe("solid");
    expect(surface.outlineWidth).toBe("2px");
    const field = getComputedStyle(input);
    expect(field.outlineStyle === "none" || field.outlineWidth === "0px").toBe(
      true,
    );
    // The cell around the input draws no outline of its own, and the input
    // sits in the surface without a second frame or extra padding.
    const cell = getComputedStyle(input.parentElement!);
    expect(cell.outlineStyle === "none" || cell.outlineWidth === "0px").toBe(
      true,
    );
    expect(input.closest('[data-slot="input-field"]')).toBeNull();
    expect(field.borderTopWidth).toBe("0px");
    expect(field.paddingLeft).toBe("12px");
  });

  it("shows the COSMO CRM brand and offers no sign-up or recovery link", async () => {
    const { authProvider } = setup(() => json(200));
    const screen = await renderApp(authProvider);

    await expect
      .element(screen.getByRole("heading", { name: "COSMO CRM", level: 1 }))
      .toBeVisible();
    expect(screen.getByRole("link").elements()).toHaveLength(0);
  });
});

const resolvedBrand = () => {
  const probe = document.createElement("span");
  probe.style.color = "var(--brand)";
  document.body.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
};

describe("login page polish", () => {
  afterEach(async () => {
    await page.viewport(1280, 800);
  });

  // Acceptance: the reveal icon toggles the field type and has a tooltip.
  it("reveals and hides the typed password with a named, tooltipped button", async () => {
    const { authProvider } = setup(() => json(200));
    const screen = await renderApp(authProvider);
    await fill(screen, "Mot de passe", "correct horse");
    const field = screen.getByLabelText("Mot de passe");
    await expect.element(field).toHaveAttribute("type", "password");

    await userEvent.hover(
      screen
        .getByRole("button", { name: "Afficher le mot de passe" })
        .element(),
    );
    await expect
      .element(screen.getByText("Afficher le mot de passe"))
      .toBeVisible();
    await screen
      .getByRole("button", { name: "Afficher le mot de passe" })
      .click();

    await expect.element(field).toHaveAttribute("type", "text");
    await expect.element(field).toHaveValue("correct horse");
    await screen
      .getByRole("button", { name: "Masquer le mot de passe" })
      .click();
    await expect.element(field).toHaveAttribute("type", "password");
  });

  // Acceptance: a wrong password shows an icon and the message is announced.
  it("shows an icon with the error, in a live region, only once login failed", async () => {
    const { authProvider } = setup(() =>
      json(401, { code: "invalid_credentials", message: "nope" }),
    );
    const screen = await renderApp(authProvider);
    const alert = screen.getByRole("alert");
    expect(alert.element().querySelector("svg")).toBeNull();

    await submitCredentials(screen);

    await expect
      .element(alert)
      .toHaveTextContent("E-mail, mot de passe ou code incorrect.");
    expect(alert.element().querySelector("svg")).not.toBeNull();
    expect(alert.element()).toHaveAttribute("aria-live", "assertive");
  });

  // Acceptance: the focus ring colour equals the app --brand.
  it("draws the focus outline of the form in the app brand colour", async () => {
    const { authProvider } = setup(() => json(200));
    const screen = await renderApp(authProvider);

    await userEvent.click(screen.getByLabelText("Adresse e-mail").element());

    const surface = screen.getByTestId("login-surface").element();
    expect(getComputedStyle(surface).outlineColor).toBe(resolvedBrand());
  });

  // Acceptance: at 360x640 the hero is at most 30 % of the height and the
  // submit button is visible without scrolling.
  it("keeps the hero under 30 % of the height and the button in view at 360 x 640", async () => {
    await page.viewport(360, 640);
    const { authProvider } = setup(() => json(200));
    const screen = await renderApp(authProvider);

    await expect
      .element(screen.getByRole("button", { name: "Se connecter" }))
      .toBeVisible();
    const hero = screen.getByTestId("login-brand").element();
    expect(hero.getBoundingClientRect().height).toBeLessThanOrEqual(640 * 0.3);
    const button = screen.getByRole("button", { name: "Se connecter" });
    expect(button.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
      640,
    );
    await expect
      .element(
        screen.getByText("Contacts, messages et agenda, au même endroit."),
      )
      .not.toBeVisible();
  });

  it("keeps the full hero with its tagline on a tall phone", async () => {
    await page.viewport(390, 844);
    const { authProvider } = setup(() => json(200));
    const screen = await renderApp(authProvider);

    await expect
      .element(
        screen.getByText("Contacts, messages et agenda, au même endroit."),
      )
      .toBeVisible();
  });

  // Follow-up: toasts must not cover the form on a phone.
  it("shows a toast above the form, never over the fields or the button, at 360 x 640", async () => {
    await page.viewport(360, 640);
    window.location.hash = "#/login";
    const Notify = () => {
      const notify = useNotify();
      useEffect(() => {
        notify("Session expirée", { type: "info" });
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return null;
    };
    const { authProvider } = setup(() => json(200));
    const screen = await render(
      <CoreAdminContext authProvider={authProvider} i18nProvider={i18nProvider}>
        <Routes>
          <Route
            path="/login"
            element={
              <>
                <LoginPage />
                <Notify />
              </>
            }
          />
        </Routes>
      </CoreAdminContext>,
    );

    await expect.element(screen.getByText("Session expirée")).toBeVisible();
    const surface = screen.getByTestId("login-surface").element();
    await vi.waitFor(() => {
      const toast = document.querySelector("[data-sonner-toast]")!;
      const box = toast.getBoundingClientRect();
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(
        surface.getBoundingClientRect().top,
      );
    });
  });
});
