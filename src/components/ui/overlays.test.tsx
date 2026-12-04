import { afterEach } from "vitest"
import { render } from "vitest-browser-react"
import { page } from "vitest/browser"

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"

afterEach(() => {
  document.documentElement.classList.remove("dark")
})

const edge = () => {
  const style = getComputedStyle(
    document.querySelector('[data-slot="popover-content"]') as HTMLElement
  )
  return {
    width: Number.parseFloat(style.borderTopWidth),
    kind: style.borderTopStyle,
    shadow: style.boxShadow,
  }
}

for (const theme of ["light", "dark"] as const) {
  it(`draws an open popover with a 1 px edge and a shadow in ${theme} mode`, async () => {
    document.documentElement.classList.toggle("dark", theme === "dark")
    await render(
      <Popover defaultOpen>
        <PopoverTrigger>Ouvrir</PopoverTrigger>
        <PopoverContent>Contenu</PopoverContent>
      </Popover>
    )
    await expect.element(page.getByText("Contenu")).toBeVisible()

    expect(edge().width).toBe(1)
    expect(edge().kind).toBe("solid")
    expect(edge().shadow).not.toBe("none")
  })
}
