import * as React from "react"
import { render } from "vitest-browser-react"
import { commands, page } from "vitest/browser"

import {
  DateTimeField,
  formatDateTimeFr,
} from "@/components/ui/date-time-field"

// 4 Dec 2026 14:30 in Paris (UTC+1)
const VALUE = "2026-12-04T13:30:00.000Z"
const NOW = () => Date.parse("2026-12-04T10:00:00.000Z")

function Harness({ initial = VALUE }: { initial?: string | null }) {
  const [value, setValue] = React.useState<string | null>(initial)
  const [allDay, setAllDay] = React.useState(false)
  return (
    <>
      <DateTimeField
        value={value}
        onChange={setValue}
        allDay={allDay}
        onAllDayChange={setAllDay}
        now={NOW}
        aria-label="Échéance"
      />
      <output data-testid="out">{value ?? ""}</output>
    </>
  )
}

const out = () =>
  (document.querySelector('[data-testid="out"]') as HTMLElement).textContent

afterEach(async () => {
  await page.viewport(1280, 800)
  await commands.setTimezone("Europe/Paris")
})

for (const tz of ["Europe/Paris", "America/Los_Angeles"]) {
  it(`shows "4 déc. 2026, 14:30" in 24 h French regardless of the device zone (${tz})`, async () => {
    await commands.setTimezone(tz)
    expect(navigator.language).toBeTruthy()
    await render(<Harness />)
    await expect
      .element(page.getByRole("button", { name: "Échéance" }))
      .toHaveTextContent("4 déc. 2026, 14:30")
  })
}

it("formats an all-day value without time", () => {
  expect(formatDateTimeFr("2026-12-04", true)).toBe("4 déc. 2026")
})

it("sets the value from the quick chips, keeping the time", async () => {
  await render(<Harness />)
  await page.getByRole("button", { name: "Échéance" }).click()
  await page.getByRole("button", { name: "Demain" }).click()
  expect(out()).toBe("2026-12-05T13:30:00.000Z")
  await page.getByRole("button", { name: "Semaine prochaine" }).click()
  expect(out()).toBe("2026-12-11T13:30:00.000Z")
  await page.getByRole("button", { name: "Aujourd'hui" }).click()
  expect(out()).toBe("2026-12-04T13:30:00.000Z")
})

it("round-trips the picked day and 24 h time as an ISO instant", async () => {
  await render(<Harness />)
  await page.getByRole("button", { name: "Échéance" }).click()
  await page.getByRole("button", { name: /^samedi 12 décembre 2026/ }).click()
  await page.getByLabelText("Heure").selectOptions("18")
  expect(out()).toBe("2026-12-12T17:30:00.000Z")
  expect(Number.isNaN(Date.parse(out()!))).toBe(false)
})

it("hides the time and emits a date-only value when all-day is on", async () => {
  await render(<Harness />)
  await page.getByRole("button", { name: "Échéance" }).click()
  await expect.element(page.getByLabelText("Heure")).toBeVisible()
  await page.getByRole("switch").click()
  expect(out()).toBe("2026-12-04")
  expect(document.querySelector('select[aria-label="Heure"]')).toBeNull()
})

it("never renders a native datetime-local input", async () => {
  await render(<Harness />)
  await page.getByRole("button", { name: "Échéance" }).click()
  expect(document.querySelector("input[type=datetime-local]")).toBeNull()
})

for (const width of [360, 390, 430]) {
  it(`opens a bottom sheet with 44 px targets at ${width} px`, async () => {
    await page.viewport(width, 800)
    await render(<Harness />)
    await page.getByRole("button", { name: "Échéance" }).click()
    await expect
      .element(page.getByRole("button", { name: "Valider" }))
      .toBeVisible()
    expect(document.querySelector('[data-slot="drawer-popup"]')).not.toBeNull()
    for (const el of [
      page.getByRole("button", { name: "Demain" }),
      page.getByRole("button", { name: /^samedi 12 décembre/ }),
      page.getByLabelText("Heure"),
    ]) {
      const r = el.element().getBoundingClientRect()
      expect(r.height).toBeGreaterThanOrEqual(44)
      expect(r.width).toBeGreaterThanOrEqual(36)
    }
    const sel = getComputedStyle(page.getByLabelText("Heure").element())
    expect(Number.parseFloat(sel.fontSize)).toBeGreaterThanOrEqual(16)
  })
}
