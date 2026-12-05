"use client"

import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"
// Served from 'self': the CSP blocks the unnonced <style> Sonner would inject.
import "sonner/dist/styles.css"
import { MAX_UNDO_TOASTS } from "@/components/atomic-crm/misc/undoableDelete"

import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"

// The app is French only: the label sonner ships in English is replaced here.
const CLOSE_BUTTON_LABEL = "Fermer la notification"

// visibleToasts caps ALL toasts, undo or not. With one slot more than the
// undo toasts allowed at once, a full stack of undo toasts plus one other
// toast still fits, so no Annuler button is pushed out while that holds; more
// non-undo toasts than the spare slot can still hide the oldest toast.
const MAX_VISIBLE_TOASTS = MAX_UNDO_TOASTS + 1

const Toaster = ({ toastOptions, ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      // Stacked toasts stay fully laid out, never collapsed behind the newest
      // one, so the Annuler button of an older toast is always clickable.
      expand
      visibleToasts={MAX_VISIBLE_TOASTS}
      // On phones, sit above the 56 px tab bar (and its safe area) that the
      // Layout defines as --tab-bar-height; desktop keeps Sonner's default.
      // Sonner's 356 px default overflows a 360 px phone with 16 px gutters.
      className="toaster group max-md:!bottom-[calc(var(--tab-bar-height,0px)+1rem)] max-md:[--width:calc(100vw-2rem)]!"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--toast-bg)",
          "--normal-text": "var(--toast-fg)",
          "--normal-border": "var(--elevated-border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        closeButtonAriaLabel: CLOSE_BUTTON_LABEL,
        ...toastOptions,
        classNames: {
          toast: "cn-toast max-md:!pr-12 [box-shadow:var(--shadow-menu)]!",
          // 44 px touch target inside the toast on phones; the default 20 px
          // corner badge stays from md up.
          closeButton:
            "max-md:!top-1/2 max-md:!right-0 max-md:!left-auto max-md:!size-11 max-md:![transform:none] max-md:!-mt-[22px] max-md:!rounded-md max-md:!border-0 max-md:!bg-transparent !text-toast-foreground",
          ...toastOptions?.classNames,
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
