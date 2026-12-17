import { render } from "vitest-browser-react"
import { page, userEvent } from "vitest/browser"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/atomic-crm/misc/EmptyState"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupInput } from "@/components/ui/input-group"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Checkbox } from "@/components/ui/checkbox"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Switch } from "@/components/ui/switch"
import { Toaster } from "@/components/ui/sonner"
import { toast } from "sonner"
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
  "--brand",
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
    // The primary follows the single brand accent (amendment 2026-12-07)
    expect(light["--pr"]).toBe("#5d55d6")
    expect(light["--brand"]).toBe("#5d55d6")
    expect(light["--ring"]).toBe("#5d55d6")
  })

  it("defines every token in dark mode with its own value", async () => {
    const screen = await render(<div className="dark" data-testid="dark" />)
    const root = screen.container.querySelector(".dark")!
    const light = tokensOf(document.documentElement)

    const dark = tokensOf(root)

    for (const name of TOKENS) {
      expect(dark[name], name).not.toBe("")
    }
    expect(dark["--bg"]).toBe("#13131a")
    expect(dark["--pr"]).toBe("#9e99f1")
    expect(dark["--brand"]).toBe("#9e99f1")
    // the surface, text and border tokens must differ from light mode
    for (const name of ["--bg", "--fg", "--bd", "--sub", "--brand"]) {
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

  it("carries the standalone input outline on its field, none on the inner input", async () => {
    const screen = await render(<Input aria-label="Nom" />)
    const field = screen.container.querySelector<HTMLElement>(
      '[data-slot="input-field"]'
    )!
    const input = screen.container.querySelector<HTMLElement>("input")!

    await userEvent.click(input)

    const fieldStyle = getComputedStyle(field)
    expect(document.activeElement).toBe(input)
    expect(fieldStyle.outlineWidth).toBe("2px")
    expect(fieldStyle.outlineStyle).toBe("solid")
    const inputStyle = getComputedStyle(input)
    expect(
      inputStyle.outlineStyle === "none" || inputStyle.outlineWidth === "0px"
    ).toBe(true)
    expect(visibleShadow(inputStyle)).toBe("")
    expect(visibleShadow(fieldStyle)).toBe("")
  })

  it("sends className to the input and fieldClassName to the surface", async () => {
    const screen = await render(
      <Input aria-label="Nom" className="pr-8" fieldClassName="max-w-xs" />
    )
    const field = screen.container.querySelector<HTMLElement>(
      '[data-slot="input-field"]'
    )!
    const input = screen.container.querySelector<HTMLElement>("input")!

    expect(input.classList.contains("pr-8")).toBe(true)
    expect(field.classList.contains("pr-8")).toBe(false)
    expect(field.classList.contains("max-w-xs")).toBe(true)
    expect(getComputedStyle(input).paddingRight).toBe("32px")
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
  it("renders buttons, inputs, field groups at 40 px and selects at 36 px", async () => {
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
      '[data-slot="input-field"]',
      '[data-slot="input-group"]',
      '[data-slot="select-trigger"]',
    ].map(
      (selector) => root.querySelector(selector)!.getBoundingClientRect().height
    )

    expect(heights).toEqual([40, 40, 40, 36])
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
          ["button", "input-field", "input-group", "select-trigger"].includes(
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

  it("gives checkboxes, radios and switches a 44 px touch box below 768 px without a bigger drawing", async () => {
    await page.viewport(390, 844)
    const screen = await render(
      <div>
        <Checkbox aria-label="Case" />
        <Switch aria-label="Interrupteur" />
        <Switch size="sm" aria-label="Petit interrupteur" />
        <RadioGroup>
          <RadioGroupItem value="a" aria-label="Choix" />
        </RadioGroup>
      </div>
    )
    for (const slot of ["checkbox", "switch", "radio-group-item"]) {
      for (const el of Array.from(
        screen.container.querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`)
      )) {
        const rect = el.getBoundingClientRect()
        expect(rect.width, slot).toBeGreaterThanOrEqual(44)
        expect(rect.height, slot).toBeGreaterThanOrEqual(44)
      }
    }
    const box = getComputedStyle(
      screen.container.querySelector('[data-slot="checkbox"]')!,
      "::before"
    )
    expect(box.width).toBe("20px")
    expect(box.height).toBe("20px")
    await page.viewport(1440, 900)
  })

  it("keeps checkboxes, radios and switches at their drawn size from md up", async () => {
    const screen = await render(
      <div>
        <Checkbox aria-label="Case" />
        <Switch aria-label="Interrupteur" />
        <RadioGroup>
          <RadioGroupItem value="a" aria-label="Choix" />
        </RadioGroup>
      </div>
    )
    const size = (slot: string) => {
      const r = screen.container
        .querySelector(`[data-slot="${slot}"]`)!
        .getBoundingClientRect()
      return [Math.round(r.width), Math.round(r.height)]
    }
    expect(size("checkbox")).toEqual([20, 20])
    expect(size("switch")).toEqual([32, 18])
    expect(size("radio-group-item")).toEqual([16, 16])
  })

  it("labels the toast close button in French and makes it a 44 px target on phones", async () => {
    await page.viewport(390, 844)
    await render(<Toaster closeButton position="bottom-center" />)
    toast("Contact enregistré", { duration: Infinity })

    const close = page.getByLabelText("Fermer la notification")
    await expect.element(close).toBeInTheDocument()
    const rect = close.element().getBoundingClientRect()
    expect(rect.width).toBeGreaterThanOrEqual(44)
    expect(rect.height).toBeGreaterThanOrEqual(44)
    expect(getComputedStyle(close.element()).transform).toBe("none")
    // Centred in its 44 px target, flush right, clear of the message text.
    const toastEl = close.element().closest<HTMLElement>("[data-sonner-toast]")!
    const toastRect = toastEl.getBoundingClientRect()
    expect(rect.right).toBeLessThanOrEqual(toastRect.right + 0.5)
    expect(
      Math.abs(
        rect.top + rect.height / 2 - (toastRect.top + toastRect.height / 2)
      )
    ).toBeLessThanOrEqual(1)
    const text = toastEl.querySelector<HTMLElement>("[data-title]")!
    expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(
      rect.left + 0.5
    )
    toast.dismiss()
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
    const active = screen.container.querySelector<HTMLElement>('[role="tab"]')!
    const line = screen.container.querySelector<HTMLElement>(
      '[data-slot="tabs-indicator"]'
    )!

    expect(active.getBoundingClientRect().height).toBe(44)
    expect(line.getBoundingClientRect().height).toBe(2)
    expect(line.getBoundingClientRect().width).toBeCloseTo(
      active.getBoundingClientRect().width,
      0
    )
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

  it("centres one sentence without a frame", async () => {
    const screen = await render(<EmptyState>Aucun résultat.</EmptyState>)

    const root = screen.container.querySelector<HTMLElement>(
      '[data-slot="empty-state"]'
    )!
    const style = getComputedStyle(root)
    expect(style.textAlign).toBe("center")
    expect(style.borderTopWidth).toBe("0px")
    expect(visibleShadow(style)).toBe("")
    const message = screen.getByText("Aucun résultat.").element()
    expect(parseFloat(getComputedStyle(message).fontSize)).toBeGreaterThanOrEqual(
      12
    )
    await expect.element(screen.getByText("Aucun résultat.")).toBeVisible()
  })
})
