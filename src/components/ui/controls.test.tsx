import { cdp, page } from "vitest/browser"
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
import { Chip, Segmented, SegmentedItem } from "@/components/ui/segmented"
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

  it.each([360, 390, 430])(
    "Select trigger is 44 px high at %i px and 36 px on desktop",
    async (w) => {
      const screen = await render(<Demo />)
      const trigger = screen.getByRole("combobox").element() as HTMLElement
      expect(trigger.getBoundingClientRect().height).toBe(36)
      await page.viewport(w, 800)
      await frame()
      expect(trigger.getBoundingClientRect().height).toBe(44)
    }
  )

  it.each([360, 390, 430])(
    "SegmentedItem and Chip are at least 44 px high at %i px",
    async (w) => {
      await page.viewport(w, 800)
      const screen = await render(
        <div>
          <Segmented defaultValue="a">
            <SegmentedItem value="a">iPhone</SegmentedItem>
            <SegmentedItem value="b">Android</SegmentedItem>
          </Segmented>
          <Chip>Filtre</Chip>
        </div>
      )
      await frame()
      for (const el of [
        screen.getByRole("radio", { name: "iPhone" }).element(),
        screen.getByRole("button", { name: "Filtre" }).element(),
      ]) {
        expect(el.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
      }
    }
  )

  it("Chip toggles aria-pressed and is 44 px on a phone, 32 px on desktop", async () => {
    function C() {
      const [on, setOn] = useState(false)
      return (
        <Chip selected={on} onClick={() => setOn(!on)}>
          Filtre
        </Chip>
      )
    }
    const screen = await render(<C />)
    const chip = screen.getByRole("button", { name: "Filtre" })
    const el = chip.element() as HTMLElement
    expect(el.getAttribute("aria-pressed")).toBe("false")
    expect(el.getBoundingClientRect().height).toBe(32)
    await chip.click()
    expect(el.getAttribute("aria-pressed")).toBe("true")
    await page.viewport(390, 800)
    await frame()
    expect(el.getBoundingClientRect().height).toBe(44)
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

  it.each([360, 390, 430])("SwitchRow is 56 px high at %i px", async (w) => {
    await page.viewport(w, 800)
    const screen = await render(<SwitchRow label="Notifications" />)
    await frame()
    const row = screen.container.querySelector(
      '[data-slot="switch-row"]'
    ) as HTMLElement
    expect(row.getBoundingClientRect().height).toBe(56)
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

  const names = ["Un", "Deux", "Trois", "Quatre", "Cinq", "Six", "Sept"]
  const sevenTabs = (defaultValue = "Un") => (
    <Tabs defaultValue={defaultValue}>
      <TabsList>
        {names.map((n) => (
          <TabsTrigger key={n} value={n}>
            {n} onglet
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )
  const listOf = (c: HTMLElement) =>
    c.querySelector('[data-slot="tabs-list"]') as HTMLElement

  it.each([360, 390, 430])(
    "Tabs with 7 triggers at %i px scroll, first and last stay reachable",
    async (w) => {
      await page.viewport(w, 800)
      const screen = await render(sevenTabs())
      const list = listOf(screen.container)
      expect(list.scrollWidth).toBeGreaterThan(list.clientWidth)
      const inView = (name: string) => {
        const t = screen.getByRole("tab", { name }).element()
        const lr = list.getBoundingClientRect()
        const tr = t.getBoundingClientRect()
        return tr.left >= lr.left - 1 && tr.right <= lr.right + 1
      }
      expect(inView("Un onglet")).toBe(true)
      await screen.getByRole("tab", { name: "Sept onglet" }).click()
      await frame()
      await frame()
      expect(inView("Sept onglet")).toBe(true)
      expect(list.scrollLeft).toBeGreaterThan(0)
      await screen.getByRole("tab", { name: "Un onglet" }).click()
      await frame()
      await frame()
      expect(inView("Un onglet")).toBe(true)
      expect(list.scrollLeft).toBe(0)
    }
  )

  it("Tabs indicator moves to the new active tab and its full 2 px is visible", async () => {
    await page.viewport(1280, 800)
    const screen = await render(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">Alpha</TabsTrigger>
          <TabsTrigger value="b">Beta</TabsTrigger>
        </TabsList>
      </Tabs>
    )
    const ind = screen.container.querySelector(
      '[data-slot="tabs-indicator"]'
    ) as HTMLElement
    await frame()
    const before = ind.getBoundingClientRect()
    await screen.getByRole("tab", { name: "Beta" }).click()
    await new Promise((r) => setTimeout(r, 400))
    const after = ind.getBoundingClientRect()
    expect(after.left).toBeGreaterThan(before.left)
    expect(after.height).toBe(2)
    // the list clips at its padding box (overflow is not visible), so the
    // whole 2 px must sit inside it, above the list's bottom border
    const list = listOf(screen.container)
    expect(getComputedStyle(list).overflowY).not.toBe("visible")
    const clipBottom =
      list.getBoundingClientRect().top + list.clientTop + list.clientHeight
    expect(after.bottom).toBeLessThanOrEqual(clipBottom + 0.01)
    expect(after.top).toBeGreaterThanOrEqual(list.getBoundingClientRect().top)
  })

  it("Tabs indicator transition is instant under prefers-reduced-motion and animated otherwise", async () => {
    const screen = await render(sevenTabs())
    const ind = screen.container.querySelector(
      '[data-slot="tabs-indicator"]'
    ) as HTMLElement
    expect(
      parseFloat(getComputedStyle(ind).transitionDuration)
    ).toBeGreaterThan(0)
    const session = cdp()
    await session.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    })
    try {
      expect(parseFloat(getComputedStyle(ind).transitionDuration)).toBeLessThan(
        0.001
      )
    } finally {
      await session.send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: "" }],
      })
    }
  })
})
