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

it("stays closed until the 400 ms hover delay has elapsed, then opens by 600 ms", async () => {
  // Arrange
  const screen = await render(
    <Tooltip>
      <TooltipTrigger render={<button type="button" />}>
        Hover me
      </TooltipTrigger>
      <TooltipContent>Helpful</TooltipContent>
    </Tooltip>
  )
  const button = screen.getByRole("button", { name: "Hover me" })
  // Fake clock: the open delay is driven by timers, never by wall-clock time.
  vi.useFakeTimers()

  // Act
  await button.hover()

  // Assert
  vi.advanceTimersByTime(399)
  expect(openTips()).toBe(0)
  vi.advanceTimersByTime(201)
  expect(openTips()).toBe(1)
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
