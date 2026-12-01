import { render } from "vitest-browser-react"
import { page, userEvent } from "vitest/browser"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupInput } from "@/components/ui/input-group"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

const TOKENS = [
  "--bg",
  "--fg",
  "--mu",
  "--bd",
  "--sub",
  "--sb",
  "--act",
  "--pr",
  "--prf",
  "--lk",
  "--ok",
  "--wn",
  "--er",
  "--ring",
  "--c1b",
  "--c1f",
  "--c2b",
  "--c2f",
  "--c3b",
  "--c3f",
  "--c4b",
  "--c4f",
  "--toast-bg",
  "--toast-fg",
]

// Tailwind resets its shadow layers to transparent zero-size shadows, which
// is "no shadow" for the eye: keep only what could actually be drawn.
function visibleShadow(style: CSSStyleDeclaration) {
  return style.boxShadow
    .replace(/rgba\(0, 0, 0, 0\) 0px 0px 0px 0px/g, "")
    .replace(/[,\s]/g, "")
    .replace(/^none$/, "")
}

function tokensOf(el: Element) {
  const style = getComputedStyle(el)
  return Object.fromEntries(
    TOKENS.map((name) => [name, style.getPropertyValue(name).trim()])
  )
}

describe("Atomail tokens", () => {
  it("defines every token in light mode", () => {
    const light = tokensOf(document.documentElement)

    for (const name of TOKENS) {
      expect(light[name], name).not.toBe("")
    }
    expect(light["--pr"]).toBe("#18181b")
    expect(light["--ring"]).toBe("#2563eb")
  })

  it("defines every token in dark mode with its own value", async () => {
    const screen = await render(<div className="dark" data-testid="dark" />)
    const root = screen.container.querySelector(".dark")!
    const light = tokensOf(document.documentElement)

    const dark = tokensOf(root)

    for (const name of TOKENS) {
      expect(dark[name], name).not.toBe("")
    }
    expect(dark["--bg"]).toBe("#09090b")
    expect(dark["--pr"]).toBe("#fafafa")
    // the surface, text and border tokens must differ from light mode
    for (const name of ["--bg", "--fg", "--bd", "--sub", "--pr"]) {
      expect(dark[name], name).not.toBe(light[name])
    }
  })

  it("uses Inter for the body text", () => {
    expect(getComputedStyle(document.body).fontFamily).toContain(
      "Inter Variable"
    )
  })
})

describe("focus is carried by the container", () => {
  it("draws the 2 px outline on the field wrapper and none on the inner input", async () => {
    const screen = await render(
      <InputGroup data-testid="wrapper">
        <InputGroupInput aria-label="Recherche" />
      </InputGroup>
    )
    const wrapper = screen.container.querySelector<HTMLElement>(
      '[data-slot="input-group"]'
    )!
    const input = screen.container.querySelector<HTMLElement>("input")!

    await userEvent.click(input)

    const wrapperStyle = getComputedStyle(wrapper)
    expect(document.activeElement).toBe(input)
    expect(wrapperStyle.outlineWidth).toBe("2px")
    expect(wrapperStyle.outlineStyle).toBe("solid")
    const inputStyle = getComputedStyle(input)
    expect(
      inputStyle.outlineStyle === "none" || inputStyle.outlineWidth === "0px"
    ).toBe(true)
    expect(visibleShadow(inputStyle)).toBe("")
  })

  it("draws a single outline, and no ring, on a standalone input", async () => {
    const screen = await render(<Input aria-label="Nom" />)
    const input = screen.container.querySelector<HTMLElement>("input")!

    await userEvent.click(input)

    const style = getComputedStyle(input)
    expect(style.outlineWidth).toBe("2px")
    expect(style.outlineStyle).toBe("solid")
    expect(visibleShadow(style)).toBe("")
  })

  it("draws no outline when the field is not focused", async () => {
    const screen = await render(
      <InputGroup>
        <InputGroupInput aria-label="Recherche" />
      </InputGroup>
    )
    const wrapper = screen.container.querySelector<HTMLElement>(
      '[data-slot="input-group"]'
    )!

    expect(getComputedStyle(wrapper).outlineWidth).toBe("0px")
  })
})

describe("primitives sizes", () => {
  it("renders buttons, inputs, selects and field groups at 40 px", async () => {
    const screen = await render(
      <div>
        <Button>Valider</Button>
        <Input aria-label="Nom" />
        <InputGroup>
          <InputGroupInput aria-label="Recherche" />
        </InputGroup>
        <Select>
          <SelectTrigger aria-label="Choix">
            <SelectValue />
          </SelectTrigger>
        </Select>
      </div>
    )
    const root = screen.container

    const heights = [
      '[data-slot="button"]',
      '[data-slot="input"]:not([data-slot="input-group-control"])',
      '[data-slot="input-group"]',
      '[data-slot="select-trigger"]',
    ].map(
      (selector) => root.querySelector(selector)!.getBoundingClientRect().height
    )

    expect(heights).toEqual([40, 40, 40, 40])
  })

  it("grows buttons, fields, selects and the dialog close to 44 px below 768 px", async () => {
    await page.viewport(390, 844)
    const screen = await render(
      <div>
        <Button>Valider</Button>
        <Button size="sm">Petit</Button>
        <Button size="icon-sm" aria-label="Icone" />
        <Input aria-label="Nom" />
        <InputGroup>
          <InputGroupInput aria-label="Recherche" />
        </InputGroup>
        <Select>
          <SelectTrigger aria-label="Choix">
            <SelectValue />
          </SelectTrigger>
        </Select>
        <Select>
          <SelectTrigger size="sm" aria-label="Petit choix">
            <SelectValue />
          </SelectTrigger>
        </Select>
        <Dialog open>
          <DialogContent>
            <DialogTitle>Titre</DialogTitle>
          </DialogContent>
        </Dialog>
      </div>
    )
    const boxes = [
      ...Array.from(screen.container.querySelectorAll("[data-slot]")).filter(
        (el) =>
          ["button", "input", "input-group", "select-trigger"].includes(
            el.getAttribute("data-slot")!
          )
      ),
      document.querySelector('[data-slot="dialog-close"]')!,
    ]
    expect(boxes).toHaveLength(8)
    for (const el of boxes) {
      // Layout size: the dialog is still zooming in when measured.
      const { offsetWidth: width, offsetHeight: height } = el as HTMLElement
      expect(height, el.getAttribute("data-slot")!).toBeGreaterThanOrEqual(44)
      if (el.getAttribute("data-slot") === "dialog-close") {
        expect(width).toBeGreaterThanOrEqual(44)
      }
    }
    await page.viewport(1440, 900)
  })

  it("renders tabs 44 px high with a 2 px line under the active tab", async () => {
    const screen = await render(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">Mois</TabsTrigger>
          <TabsTrigger value="b">Liste</TabsTrigger>
        </TabsList>
      </Tabs>
    )
    const [active, other] = Array.from(
      screen.container.querySelectorAll<HTMLElement>('[role="tab"]')
    )

    expect(active.getBoundingClientRect().height).toBe(44)
    const line = getComputedStyle(active, "::after")
    expect(line.height).toBe("2px")
    expect(line.opacity).toBe("1")
    expect(getComputedStyle(other, "::after").opacity).toBe("0")
  })
})

describe("badge and empty state", () => {
  it("renders ok, warning and error badges as pills", async () => {
    const screen = await render(
      <div>
        <Badge variant="ok">Actif</Badge>
        <Badge variant="warning">À traiter</Badge>
        <Badge variant="error">Erreur</Badge>
      </div>
    )

    for (const label of ["Actif", "À traiter", "Erreur"]) {
      const badge = screen.getByText(label).element()
      expect(getComputedStyle(badge).borderTopLeftRadius).not.toBe("0px")
      expect(getComputedStyle(badge).fontSize).toBe("12px")
    }
    expect(
      getComputedStyle(screen.getByText("Actif").element()).color
    ).not.toBe(getComputedStyle(screen.getByText("Erreur").element()).color)
  })

  it("centres a grey 13 px message without a frame", async () => {
    const screen = await render(<EmptyState>Aucun résultat.</EmptyState>)

    const root = screen.container.querySelector<HTMLElement>(
      '[data-slot="empty-state"]'
    )!
    const style = getComputedStyle(root)
    expect(style.textAlign).toBe("center")
    expect(style.fontSize).toBe("13px")
    expect(style.borderTopWidth).toBe("0px")
    expect(visibleShadow(style)).toBe("")
    await expect.element(screen.getByText("Aucun résultat.")).toBeVisible()
  })
})
