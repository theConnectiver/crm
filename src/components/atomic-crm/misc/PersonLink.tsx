/* eslint-disable react-refresh/only-export-components */
import { useQuery } from "@tanstack/react-query";
import { useDataProvider, type DataProvider } from "ra-core";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";

import { cn } from "@/lib/utils";
import { findContactIdByEmail } from "../contactsModule/contactLookup";
import { IconActionLink } from "./IconAction";

const STALE_MS = 5 * 60 * 1000;

/** The hub of a contact, remembering the address it was opened from (the back icon returns there). */
export const personHubPath = (contactId: number, from: string): string =>
  `/contacts/${contactId}/show?from=${encodeURIComponent(from)}`;

/**
 * The hub address of the contact that holds `email`, or null while the lookup
 * runs, when no contact holds it, and when the lookup fails: never link to a
 * card that cannot be ruled in. The key sits under `contacts-module`, so adding
 * the sender to the contacts (which invalidates that prefix) turns the text
 * into a link without a reload.
 */
const usePersonHubPath = (email: string | null | undefined): string | null => {
  const dataProvider = useDataProvider<DataProvider>();
  const { pathname, search } = useLocation();
  const address = (email ?? "").trim().toLowerCase();
  const lookup = useQuery({
    queryKey: ["contacts-module", "person-link", address],
    queryFn: () => findContactIdByEmail(dataProvider, address),
    enabled: address !== "",
    staleTime: STALE_MS,
    retry: false,
  });
  return lookup.data == null
    ? null
    : personHubPath(lookup.data, `${pathname}${search}`);
};

/**
 * Wraps a person (an avatar, a name) in a link to their hub when a contact
 * holds `email`; otherwise renders the same content in a plain span. `className`
 * applies to both, `linkClassName` only to the link. `label` is the accessible
 * name of the link when its content is not text (an avatar).
 */
export const PersonLink = ({
  email,
  label,
  className,
  linkClassName,
  children,
}: {
  email: string | null | undefined;
  label?: string;
  className?: string;
  linkClassName?: string;
  children: ReactNode;
}) => {
  const to = usePersonHubPath(email);
  if (to == null) return <span className={className}>{children}</span>;
  return (
    <Link to={to} aria-label={label} className={cn(className, linkClassName)}>
      {children}
    </Link>
  );
};

/**
 * The "open the profile" icon: drawn only when a contact holds `email`. For an
 * unknown address it draws nothing, the create-contact icon takes its place.
 */
export const OpenPersonAction = ({
  email,
  label,
  className,
}: {
  email: string | null | undefined;
  /** Tooltip and accessible name, already translated. */
  label: string;
  className?: string;
}) => {
  const to = usePersonHubPath(email);
  if (to == null) return null;
  return (
    <IconActionLink
      action="openHub"
      label={label}
      to={to}
      className={className}
    />
  );
};
