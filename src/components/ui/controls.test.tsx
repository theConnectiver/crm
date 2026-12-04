import { page } from "vitest/browser"
import { render } from "vitest-browser-react"
import { useState } from "react"

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { SwitchRow } from "@/components/ui/switch-row"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)))

function Demo() {
  return (
    <Select
      defaultValue="a"
      items={[
        { value: "a", label: "Un" },
        { value: "b", label: "Deux" },
      ]}
    >
      <SelectTrigger aria-label="Choix">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="a">Un</SelectItem>
        <SelectItem value="b">Deux</SelectItem>
      </SelectContent>
    </Select>
  )
}

describe("controls kit", () => {
  afterEach(async () => {
    await page.viewport(1280, 800)
  })

  it("Select opens a listbox and a click picks an option, with no native select", async () => {
    const screen = await render(<Demo />)
    expect(document.querySelector("select")).toBeNull()
    await screen.getByRole("combobox").click()
    await expect.element(screen.getByRole("listbox")).toBeVisible()
    await screen.getByRole("option", { name: "Deux" }).click()
    await expect.element(screen.getByRole("combobox")).toHaveTextContent("Deux")
  })

  it("Select trigger is 44 px high under 768 px and 36 px above", async () => {
    const screen = await render(<Demo />)
    const trigger = screen.getByRole("combobox").element() as HTMLElement
    expect(trigger.getBoundingClientRect().height).toBe(36)
    await page.viewport(390, 800)
    await frame()
    expect(trigger.getBoundingClientRect().height).toBe(44)
  })

  it("SwitchRow exposes role=switch and toggles on a tap of the label", async () => {
    const screen = await render(
      <SwitchRow label="Notifications" description="Par e-mail" />
    )
    const sw = screen.getByRole("switch")
    await expect.element(sw).not.toBeChecked()
    await screen.getByText("Notifications").click()
    await expect.element(sw).toBeChecked()
  })

  it("Segmented is a radio group with a visible selected state", async () => {
    function S() {
      const [v, setV] = useState("a")
      return (
        <Segmented value={v} onValueChange={(x) => setV(x as string)}>
          <SegmentedItem value="a">iPhone</SegmentedItem>
          <SegmentedItem value="b">Android</SegmentedItem>
        </Segmented>
      )
    }
    const screen = await render(<S />)
    await expect.element(screen.getByRole("radiogroup")).toBeVisible()
    const android = screen.getByRole("radio", { name: "Android" })
    await android.click()
    await expect.element(android).toBeChecked()
    const bg = (el: Element) => getComputedStyle(el).backgroundColor
    const a = android.element()
    const i = screen.getByRole("radio", { name: "iPhone" }).element()
    expect(bg(a)).not.toBe(bg(i))
  })

  it("Tabs with 7 triggers at 390 px scroll so the active one is visible and the underline slides unless reduced motion", async () => {
    await page.viewport(390, 800)
    const names = ["Un", "Deux", "Trois", "Quatre", "Cinq", "Six", "Sept"]
    const screen = await render(
      <Tabs defaultValue="Un">
        <TabsList>
          {names.map((n) => (
            <TabsTrigger key={n} value={n}>
              {n} onglet
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    )
    const list = screen.container.querySelector(
      '[data-slot="tabs-list"]'
    ) as HTMLElement
    expect(list.scrollWidth).toBeGreaterThan(list.clientWidth)
    await screen.getByRole("tab", { name: "Sept onglet" }).click()
    await frame()
    await frame()
    const tab = screen.getByRole("tab", { name: "Sept onglet" }).element()
    const lr = list.getBoundingClientRect()
    const tr = tab.getBoundingClientRect()
    expect(tr.left).toBeGreaterThanOrEqual(lr.left - 1)
    expect(tr.right).toBeLessThanOrEqual(lr.right + 1)
    const ind = list.querySelector(
      '[data-slot="tabs-indicator"]'
    ) as HTMLElement
    const dur = getComputedStyle(ind).transitionDuration
    expect(parseFloat(dur)).toBeGreaterThan(0)
    expect(ind.className).toContain("motion-reduce:transition-none")
  })
})
