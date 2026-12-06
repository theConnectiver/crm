import { useSyncExternalStore } from "react";
import type { Identifier } from "ra-core";

// Companies deleted from their record page: the page is already gone, so the
// list (a different component) must hide them until the DELETE is sent. A
// module-level store is the only state that survives the navigation.
let pending: ReadonlySet<Identifier> = new Set();
const listeners = new Set<() => void>();

const publish = (next: ReadonlySet<Identifier>) => {
  pending = next;
  listeners.forEach((listener) => listener());
};

export const markCompanyPending = (id: Identifier) =>
  publish(new Set(pending).add(id));

export const unmarkCompanyPending = (id: Identifier) => {
  const next = new Set(pending);
  next.delete(id);
  publish(next);
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Ids of the companies whose deletion can still be undone from the list. */
export const usePendingCompanyDeletes = () =>
  useSyncExternalStore(subscribe, () => pending);
