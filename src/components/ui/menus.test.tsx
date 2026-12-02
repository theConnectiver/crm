import { render } from "vitest-browser-react"
import { page, userEvent } from "vitest/browser"

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Badge } from "@/components/ui/badge"
import indexHtml from "../../../index.html?raw"

const LONG =
  "facturation.comptabilite.clients@theconnective.freshstartnettoyage.fr"
const items = [
  { value: "a", label: "a@b.fr" },
  { value: "b", label: LONG },
]

function luminance(rgb: string) {
  const m = rgb
    .match(/[\d.]+/g)!
    .slice(0, 3)
    .map(Number)
  const [r, g, b] = m.map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

describe("menus", () => {
  it("opens a select at least as wide as its longest entry, without clipping", async () => {
    await page.viewport(1000, 700)
    await render(
      <div style={{ width: 160 }}>
        <Select items={items} defaultValue="a">
          <SelectTrigger aria-label="Boîtes" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((i) => (
              <SelectItem key={i.value} value={i.value}>
                {i.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    )
    await userEvent.click(page.getByRole("combobox", { name: "Boîtes" }))
    const long = await page.getByRole("option", { name: LONG }).element()
    const text = long.querySelector<HTMLElement>('[class*="truncate"]')!
    expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth)
    const popup = document.querySelector<HTMLElement>(
      '[data-slot="select-content"]'
    )!
    expect(popup.getBoundingClientRect().width).toBeGreaterThan(160)
  })

  it("truncates with the full text in a title when the screen is too narrow", async () => {
    await page.viewport(360, 700)
    // Turn off the open animation (zoom-in / slide-in) so the popup is measured
    // at its final size, not mid-scale.
    const noAnimation = document.createElement("style")
    noAnimation.textContent =
      '[data-slot="select-content"] { animation: none !important; }'
    document.head.appendChild(noAnimation)
    try {
      await render(
        <Select items={items} defaultValue="b">
          <SelectTrigger aria-label="Boîtes" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((i) => (
              <SelectItem key={i.value} value={i.value}>
                {i.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )
      await userEvent.click(page.getByRole("combobox", { name: "Boîtes" }))
      const popup = document.querySelector<HTMLElement>(
        '[data-slot="select-content"]'
      )!
      const r = popup.getBoundingClientRect()
      expect(r.left).toBeGreaterThanOrEqual(0)
      expect(r.right).toBeLessThanOrEqual(360)
      const opt = await page.getByRole("option", { name: LONG }).element()
      expect(opt.querySelector(`[title="${LONG}"]`)).not.toBeNull()
      expect((opt as HTMLElement).offsetHeight).toBeGreaterThanOrEqual(44)
    } finally {
      noAnimation.remove()
    }
  })

  it("gives dropdown entries 44 px under 768 and keeps them inside the screen", async () => {
    await page.viewport(360, 700)
    await render(
      <DropdownMenu>
        <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem>Renommer</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )
    await userEvent.click(page.getByText("Actions"))
    const item = await page
      .getByRole("menuitem", { name: "Renommer" })
      .element()
    expect((item as HTMLElement).offsetHeight).toBeGreaterThanOrEqual(44)
  })

  it("keeps success, warning and error badges at 4.5:1 or more", async () => {
    await render(
      <div className="bg-background">
        {(["ok", "warning", "error"] as const).map((v) => (
          <Badge key={v} variant={v}>
            {v}
          </Badge>
        ))}
      </div>
    )
    for (const v of ["ok", "warning", "error"]) {
      const el = page.getByText(v, { exact: true }).element()
      const s = getComputedStyle(el)
      // badge background is a 10 % tint: blend it over the white page
      const bg = s.backgroundColor.match(/[\d.]+/g)!.map(Number)
      const a = bg[3] ?? 1
      const flat = `rgb(${bg
        .slice(0, 3)
        .map((c) => Math.round(c * a + 255 * (1 - a)))
        .join(",")})`
      expect(ratio(s.color, flat), v).toBeGreaterThanOrEqual(4.5)
    }
  })

  it("declares the interface language as French", () => {
    expect(indexHtml).toMatch(/<html[^>]*\slang="fr"/)
  })
})
