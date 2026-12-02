import { Link } from "react-router";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { ACTION_ICONS, type ActionKey } from "./actionIcons";

const LONG_PRESS_MS = 450;
const TOUCH_TIP_MS = 2000;

/**
 * Long press on a touch screen shows the name; a hover or the keyboard focus
 * does the same on a computer (the tooltip itself handles those two).
 */
const useTouchTip = () => {
  const [open, setOpen] = useState(false);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hide = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shown = useRef(false);
  const clear = () => {
    if (press.current) clearTimeout(press.current);
    press.current = null;
  };
  useEffect(
    () => () => {
      clear();
      if (hide.current) clearTimeout(hide.current);
    },
    [],
  );
  return {
    open,
    onOpenChange: setOpen,
    /** True once, right after a long press: the click that follows is dropped. */
    consumed: () => {
      const was = shown.current;
      shown.current = false;
      return was;
    },
    handlers: {
      onPointerDown: (event: { pointerType: string }) => {
        if (event.pointerType !== "touch") return;
        clear();
        press.current = setTimeout(() => {
          shown.current = true;
          setOpen(true);
          hide.current = setTimeout(() => setOpen(false), TOUCH_TIP_MS);
        }, LONG_PRESS_MS);
      },
      onPointerUp: clear,
      onPointerCancel: clear,
      onPointerMove: clear,
      onContextMenu: (event: { preventDefault: () => void }) => {
        if (press.current || shown.current) event.preventDefault();
      },
    },
  };
};

type Props = Omit<ComponentProps<typeof Button>, "children" | "aria-label"> & {
  /** The registry key: the icon comes from `actionIcons.ts`, never from the screen. */
  action: ActionKey;
  /** The name of the action: tooltip text and accessible name. */
  label: string;
  /** `danger` draws the destructive colour (delete). */
  tone?: "normal" | "danger";
  /** Draws the icon solid: the on state of a toggle (a flagged star). */
  filled?: boolean;
};

/**
 * One action = one button = one icon. The name is the tooltip (hover, keyboard
 * focus, long press on a touch screen) and the accessible name. 44 px square
 * below 768 px (the `icon-sm` size grows by itself).
 */
export const IconAction = ({
  action,
  label,
  tone = "normal",
  filled = false,
  className,
  onClick,
  type = "button",
  variant = "ghost",
  size = "icon-sm",
  ...rest
}: Props) => {
  const Icon = ACTION_ICONS[action];
  const tip = useTouchTip();
  return (
    <Tooltip open={tip.open} onOpenChange={tip.onOpenChange}>
      <TooltipTrigger
        render={
          <Button
            type={type}
            variant={variant}
            size={size}
            aria-label={label}
            data-action={action}
            className={cn(tone === "danger" && "text-destructive", className)}
            onClick={(event) => {
              if (tip.consumed()) {
                event.preventDefault();
                return;
              }
              onClick?.(event);
            }}
            {...tip.handlers}
            {...rest}
          />
        }
      >
        <Icon aria-hidden="true" className={filled ? "fill-current" : ""} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
};

/**
 * The same, for a choice among folders: a native `select` drawn as an icon
 * button (the system picker opens on a phone). The name is its accessible
 * label and its tooltip.
 */
export const IconSelect = ({
  action,
  label,
  className,
  children,
  ...rest
}: Omit<ComponentProps<"select">, "aria-label"> & {
  action: ActionKey;
  label: string;
}) => {
  const Icon = ACTION_ICONS[action];
  const tip = useTouchTip();
  return (
    <Tooltip open={tip.open} onOpenChange={tip.onOpenChange}>
      <span className="relative inline-flex size-8 shrink-0 items-center justify-center rounded-md text-foreground hover:bg-muted has-[:disabled]:opacity-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-ring max-md:size-11">
        <Icon aria-hidden="true" className="pointer-events-none size-4" />
        <TooltipTrigger
          render={
            <select
              aria-label={label}
              data-action={action}
              className={cn(
                "absolute inset-0 size-full cursor-pointer appearance-none opacity-0 outline-none disabled:cursor-default",
                className,
              )}
              {...tip.handlers}
              {...rest}
            />
          }
        >
          {children}
        </TooltipTrigger>
      </span>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
};

/** The same, for an action that is a link (a download): same icon, same name. */
export const IconActionLink = ({
  action,
  label,
  className,
  to,
  variant = "ghost",
  ...rest
}: Omit<ComponentProps<"a">, "children" | "aria-label"> & {
  action: ActionKey;
  label: string;
  /** An address inside the app: the link is then a router link. */
  to?: string;
  variant?: "ghost" | "default" | "outline";
}) => {
  const Icon = ACTION_ICONS[action];
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          to ? (
            <Link
              to={to}
              aria-label={label}
              data-action={action}
              className={cn(
                buttonVariants({ variant, size: "icon-sm" }),
                className,
              )}
              {...rest}
            />
          ) : (
            <a
              aria-label={label}
              data-action={action}
              className={cn(
                buttonVariants({ variant, size: "icon-sm" }),
                className,
              )}
              {...rest}
            />
          )
        }
      >
        <Icon aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
};

/** The trigger of a menu, drawn as an icon button with the tooltip. Put it inside `DropdownMenu`. */
export const IconMenuTrigger = ({
  action,
  label,
  className,
}: {
  action: ActionKey;
  label: string;
  className?: string;
}) => {
  const Icon = ACTION_ICONS[action];
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <DropdownMenuTrigger
            aria-label={label}
            data-action={action}
            className={cn(
              buttonVariants({ variant: "ghost", size: "icon-sm" }),
              className,
            )}
          />
        }
      >
        <Icon aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
};
