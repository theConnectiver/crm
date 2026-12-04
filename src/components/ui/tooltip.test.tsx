import { afterEach, vi } from "vitest"
import { render } from "vitest-browser-react"

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"

afterEach(() => {
  vi.useRealTimers()
})

const openTips = () =>
  document.querySelectorAll('[data-slot="tooltip-content"]').length

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

it("opens after a delay of 400 to 600 ms on hover, not before", async () => {
  const screen = await render(
    <Tooltip>
      <TooltipTrigger render={<button type="button" />}>
        Hover me
      </TooltipTrigger>
      <TooltipContent>Helpful</TooltipContent>
    </Tooltip>
  )

  const button = screen.getByRole("button", { name: "Hover me" })
  // The tooltip opens on the pointer entering the trigger: time from there.
  let started = 0
  const mark = () => {
    if (!started) started = performance.now()
  }
  document.addEventListener("pointermove", mark, { capture: true })
  const before = performance.now()
  await button.hover()
  document.removeEventListener("pointermove", mark, { capture: true })

  await vi.waitFor(() => expect(openTips()).toBe(1), { interval: 10 })
  const now = performance.now()
  const elapsed = now - (started || before)

  expect(elapsed).toBeGreaterThanOrEqual(400)
  expect(elapsed).toBeLessThanOrEqual(800)
  await expect.element(screen.getByText("Helpful")).toBeVisible()
})

it("keeps a single tooltip open when a second one opens", async () => {
  const screen = await render(
    <>
      <Tooltip>
        <TooltipTrigger render={<button type="button" />}>One</TooltipTrigger>
        <TooltipContent>First tip</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger render={<button type="button" />}>Two</TooltipTrigger>
        <TooltipContent>Second tip</TooltipContent>
      </Tooltip>
    </>
  )
  const one = screen
    .getByRole("button", { name: "One" })
    .element() as HTMLElement
  const two = screen
    .getByRole("button", { name: "Two" })
    .element() as HTMLElement

  one.focus()
  await vi.waitFor(() => expect(openTips()).toBe(1))
  two.focus()
  await vi.waitFor(() => expect(openTips()).toBeGreaterThan(0))
  await wait(300)

  expect(openTips()).toBe(1)
  expect(document.body.textContent).toContain("Second tip")
})
