import * as React from "react"
import { I18nContextProvider } from "ra-core"
import { afterEach, beforeEach, vi } from "vitest"
import { render } from "vitest-browser-react"
import { commands, page, userEvent } from "vitest/browser"

import { i18nProvider } from "@/components/atomic-crm/providers/commons/i18nProvider"
import {
  DateTimeField,
  formatDateTimeFr,
  partsToInstant,
  wallTimeExists,
} from "@/components/ui/date-time-field"

// 4 Dec 2026 14:30 in Paris (UTC+1)
const VALUE = "2026-12-04T13:30:00.000Z"
const NOW = () => Date.parse("2026-12-04T10:00:00.000Z")

function Harness({
  initial = VALUE,
  initialAllDay = false,
}: {
  initial?: string | null
  initialAllDay?: boolean
}) {
  const [value, setValue] = React.useState<string | null>(initial)
  const [allDay, setAllDay] = React.useState(initialAllDay)
  return (
    <I18nContextProvider value={i18nProvider}>
      <DateTimeField
        value={value}
        onChange={setValue}
        allDay={allDay}
        onAllDayChange={setAllDay}
        now={NOW}
        aria-label="Échéance"
      />
      <output data-testid="out">{value ?? ""}</output>
    </I18nContextProvider>
  )
}

const out = () =>
  (document.querySelector('[data-testid="out"]') as HTMLElement).textContent

const openField = () => page.getByRole("button", { name: "Échéance" }).click()
const chip = (group: string, label: string) =>
  page
    .getByRole("group", { name: group })
    .getByRole("button", { name: label, exact: true })

let restoreLocale: (() => void) | null = null
/** Makes the browser default locale en-US, like a US visitor's device. */
function forceDefaultLocaleEnUs() {
  const language = vi.spyOn(navigator, "language", "get")
  language.mockReturnValue("en-US")
  const languages = vi.spyOn(navigator, "languages", "get")
  languages.mockReturnValue(["en-US"])
  const Original = Intl.DateTimeFormat
  Intl.DateTimeFormat = new Proxy(Original, {
    construct(target, args: ConstructorParameters<typeof Original>) {
      return Reflect.construct(target, [args[0] ?? "en-US", args[1]])
    },
  })
  restoreLocale = () => {
    Intl.DateTimeFormat = Original
    language.mockRestore()
    languages.mockRestore()
  }
}

beforeEach(async () => {
  await i18nProvider.changeLocale("fr")
})

afterEach(async () => {
  restoreLocale?.()
  restoreLocale = null
  await page.viewport(1280, 800)
  await commands.setTimezone("Europe/Paris")
})

for (const tz of ["Europe/Paris", "America/Los_Angeles"]) {
  it(`shows "4 déc. 2026, 14:30" in 24 h French with an en-US browser locale (${tz})`, async () => {
    await commands.setTimezone(tz)
    forceDefaultLocaleEnUs()
    // Control: a format that relies on the default locale is now English.
    expect(
      new Intl.DateTimeFormat(undefined, { timeZone: "UTC" }).format(0)
    ).toBe("1/1/1970")
    await render(<Harness />)
    await expect
      .element(page.getByRole("button", { name: "Échéance" }))
      .toHaveTextContent("4 déc. 2026, 14:30")
  })
}

it("formats an all-day value without time", () => {
  expect(formatDateTimeFr("2026-12-04", true)).toBe("4 déc. 2026")
})

it("reads its labels and weekday names from the French catalogue", async () => {
  await render(<Harness />)
  await openField()
  await expect
    .element(page.getByRole("button", { name: "Demain" }))
    .toBeVisible()
  await expect.element(page.getByText("lun.")).toBeVisible()
})

it("reads its labels and weekday names from the English catalogue", async () => {
  await i18nProvider.changeLocale("en")
  await render(<Harness />)
  await page.getByRole("button", { name: "Échéance" }).click()
  await expect
    .element(page.getByRole("button", { name: "Tomorrow" }))
    .toBeVisible()
  await expect.element(page.getByText("Mon", { exact: true })).toBeVisible()
})

it("names the popover panel as a dialog and exposes the pressed states", async () => {
  await render(<Harness />)
  await openField()
  await expect
    .element(page.getByRole("dialog", { name: "Choisir une date" }))
    .toBeVisible()
  await expect
    .element(chip("Heure", "14"))
    .toHaveAttribute("aria-pressed", "true")
  await expect
    .element(chip("Heure", "15"))
    .toHaveAttribute("aria-pressed", "false")
  await expect
    .element(page.getByRole("button", { name: "Aujourd'hui" }))
    .toHaveAttribute("aria-pressed", "true")
  await expect
    .element(page.getByRole("switch", { name: "Toute la journée" }))
    .toHaveAttribute("aria-checked", "false")
})

it("sets the value from the quick chips, keeping the time", async () => {
  await render(<Harness />)
  await openField()
  await page.getByRole("button", { name: "Demain" }).click()
  expect(out()).toBe("2026-12-05T13:30:00.000Z")
  await page.getByRole("button", { name: "Semaine prochaine" }).click()
  expect(out()).toBe("2026-12-11T13:30:00.000Z")
  await page.getByRole("button", { name: "Aujourd'hui" }).click()
  expect(out()).toBe("2026-12-04T13:30:00.000Z")
})

it("round-trips the picked day, hour and minute as an ISO instant", async () => {
  await render(<Harness />)
  await openField()
  await page.getByRole("button", { name: /^samedi 12 décembre 2026/ }).click()
  await chip("Heure", "18").click()
  expect(out()).toBe("2026-12-12T17:30:00.000Z")
  await chip("Minute", "45").click()
  expect(out()).toBe("2026-12-12T17:45:00.000Z")
  expect(Number.isNaN(Date.parse(out()!))).toBe(false)
})

it("offers 24 hour chips and the 12 five-minute chips plus the off-grid current minute", async () => {
  await render(<Harness initial="2026-12-04T13:32:00.000Z" />)
  await openField()
  const hours = page.getByRole("group", { name: "Heure" })
  const minutes = page.getByRole("group", { name: "Minute" })
  expect(hours.getByRole("button").elements()).toHaveLength(24)
  const labels = minutes
    .getByRole("button")
    .elements()
    .map((b) => b.textContent)
  expect(labels).toEqual([
    "00",
    "05",
    "10",
    "15",
    "20",
    "25",
    "30",
    "32",
    "35",
    "40",
    "45",
    "50",
    "55",
  ])
  await expect
    .element(chip("Minute", "32"))
    .toHaveAttribute("aria-pressed", "true")
})

it("navigates between months with the icon buttons", async () => {
  await render(<Harness />)
  await openField()
  await expect.element(page.getByText("décembre 2026")).toBeVisible()
  await page.getByRole("button", { name: "Mois suivant" }).click()
  await expect.element(page.getByText("janvier 2027")).toBeVisible()
  await page.getByRole("button", { name: "Mois précédent" }).click()
  await page.getByRole("button", { name: "Mois précédent" }).click()
  await expect.element(page.getByText("novembre 2026")).toBeVisible()
  await page.getByRole("button", { name: /^lundi 30 novembre 2026/ }).click()
  expect(out()).toBe("2026-11-30T13:30:00.000Z")
})

it("clears the value with the icon button", async () => {
  await render(<Harness />)
  await openField()
  await page.getByRole("button", { name: "Effacer la date" }).click()
  expect(out()).toBe("")
  await expect
    .element(page.getByRole("button", { name: "Échéance" }))
    .toHaveTextContent("Choisir une date")
})

it("hides the time and emits a date-only value when all-day is on", async () => {
  await render(<Harness />)
  await openField()
  await expect.element(page.getByRole("group", { name: "Heure" })).toBeVisible()
  await page.getByRole("switch").click()
  expect(out()).toBe("2026-12-04")
  expect(
    document.querySelector('[role="group"][aria-label="Heure"]')
  ).toBeNull()
})

it("restores the previous time when all-day is turned off again", async () => {
  await render(<Harness />)
  await openField()
  await page.getByRole("switch").click()
  expect(out()).toBe("2026-12-04")
  await page.getByRole("switch").click()
  expect(out()).toBe(VALUE)
})

it("falls back to 09:00 Paris when there is no previous time", async () => {
  await render(<Harness initial="2026-12-04" initialAllDay />)
  await openField()
  await page.getByRole("switch").click()
  expect(out()).toBe("2026-12-04T08:00:00.000Z")
})

it("never renders a native datetime-local input or select", async () => {
  await render(<Harness />)
  await openField()
  expect(document.querySelector("input[type=datetime-local]")).toBeNull()
  expect(document.querySelector("select")).toBeNull()
})

describe("daylight saving, Europe/Paris", () => {
  it("disables the nonexistent hour on the spring-forward day 2027-03-28", async () => {
    await render(<Harness initial="2027-03-27T10:00:00.000Z" />)
    await openField()
    await page.getByRole("button", { name: /^dimanche 28 mars 2027/ }).click()
    // 11:00 CET on the 27th is kept on the 28th, now CEST (UTC+2).
    expect(out()).toBe("2027-03-28T09:00:00.000Z")
    await expect.element(chip("Heure", "02")).toBeDisabled()
    await expect.element(chip("Heure", "01")).toBeEnabled()
    await expect.element(chip("Heure", "03")).toBeEnabled()
    await chip("Heure", "03").click()
    expect(out()).toBe("2027-03-28T01:00:00.000Z")
  })

  it("moves a time that lands in the gap forward instead of producing an invalid instant", async () => {
    await render(<Harness initial="2027-03-27T01:30:00.000Z" />) // 02:30 CET
    await openField()
    await page.getByRole("button", { name: /^dimanche 28 mars 2027/ }).click()
    expect(out()).toBe("2027-03-28T01:30:00.000Z") // 03:30 CEST
  })

  it("resolves the ambiguous hour of the fall-back day 2026-10-25 to its first occurrence", async () => {
    await render(<Harness initial="2026-10-24T00:30:00.000Z" />) // 02:30 CEST
    await openField()
    await page
      .getByRole("button", { name: /^dimanche 25 octobre 2026/ })
      .click()
    expect(out()).toBe("2026-10-25T00:30:00.000Z") // 02:30 CEST, not CET
    await expect.element(chip("Heure", "02")).toBeEnabled()
  })

  it("round-trips wall times across both changes", () => {
    const tz = "Europe/Paris"
    const day = { y: 2026, m: 10, d: 25, min: 30 }
    expect(partsToInstant({ ...day, h: 1 }, tz)).toBe(
      Date.parse("2026-10-24T23:30:00Z")
    )
    expect(partsToInstant({ ...day, h: 2 }, tz)).toBe(
      Date.parse("2026-10-25T00:30:00Z")
    )
    expect(partsToInstant({ ...day, h: 3 }, tz)).toBe(
      Date.parse("2026-10-25T02:30:00Z")
    )
    const spring = { y: 2027, m: 3, d: 28, min: 30 }
    expect(wallTimeExists({ ...spring, h: 2 }, tz)).toBe(false)
    expect(wallTimeExists({ ...spring, h: 3 }, tz)).toBe(true)
    expect(partsToInstant({ ...spring, h: 1 }, tz)).toBe(
      Date.parse("2027-03-28T00:30:00Z")
    )
    expect(partsToInstant({ ...spring, h: 3 }, tz)).toBe(
      Date.parse("2027-03-28T01:30:00Z")
    )
    expect(wallTimeExists({ y: 2026, m: 12, d: 4, h: 14, min: 30 }, tz)).toBe(
      true
    )
  })
})

describe("keyboard", () => {
  it("moves between hour chips with arrows and selects with Enter and Space", async () => {
    await render(<Harness />)
    await openField()
    // One Tab stop per grid: from the calendar's stop, Tab lands on the hours.
    const day = document.querySelector(
      '[role="group"][aria-label="Calendrier"] button[tabindex="0"]'
    ) as HTMLElement
    day.focus()
    await userEvent.tab()
    const active = () => document.activeElement?.textContent
    expect(active()).toBe("14")
    await userEvent.keyboard("{ArrowRight}")
    expect(active()).toBe("15")
    expect(out()).toBe(VALUE) // moving does not select
    await userEvent.keyboard("{ArrowDown}")
    expect(active()).toBe("21")
    await userEvent.keyboard("{Enter}")
    expect(out()).toBe("2026-12-04T20:30:00.000Z")
    await userEvent.keyboard("{ArrowLeft}")
    expect(active()).toBe("20")
    await userEvent.keyboard(" ")
    expect(out()).toBe("2026-12-04T19:30:00.000Z")
    await userEvent.keyboard("{Home}")
    expect(active()).toBe("00")
  })

  it("skips the disabled hour when moving across the spring-forward gap", async () => {
    await render(<Harness initial="2027-03-28T00:30:00.000Z" />) // 01:30 CET
    await openField()
    const hour1 = chip("Heure", "01").element() as HTMLElement
    hour1.focus()
    await userEvent.keyboard("{ArrowRight}")
    expect(document.activeElement?.textContent).toBe("03")
  })

  it("moves by week in the calendar grid", async () => {
    await render(<Harness />)
    await openField()
    const day = page.getByRole("button", { name: /^vendredi 4 décembre/ })
    ;(day.element() as HTMLElement).focus()
    await userEvent.keyboard("{ArrowDown}")
    expect(document.activeElement?.textContent).toBe("11")
    await userEvent.keyboard("{Enter}")
    expect(out()).toBe("2026-12-11T13:30:00.000Z")
  })
})

for (const width of [360, 390, 430]) {
  it(`opens a bottom sheet whose every chip and cell is at least 44 px at ${width} px`, async () => {
    await page.viewport(width, 800)
    await render(<Harness />)
    await openField()
    await expect
      .element(page.getByRole("button", { name: "Valider" }))
      .toBeVisible()
    expect(document.querySelector('[data-slot="drawer-popup"]')).not.toBeNull()
    const targets = [
      ...document.querySelectorAll(
        '[data-slot="date-time-field-panel"] button, [data-slot="drawer-popup"] button'
      ),
    ]
    // 3 quick + clear + 2 months + 30 days + 24 hours + 12 minutes + switch + done
    expect(targets.length).toBeGreaterThanOrEqual(70)
    const small = targets
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.height < 44 - 0.5 || r.width < 44 - 0.5)
      .map(({ el }) => el.getAttribute("aria-label") ?? el.textContent)
    expect(small).toEqual([])
    // Nothing overflows the viewport horizontally.
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
  })
}
