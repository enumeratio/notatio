// Prerendered placeholders mark themselves hydrated once Vue has hydrated them (the verbatim
// ones at build time, as Vue never hydrates those). Custom elements are defined only after that:
// Vue's hydration removes the children an already-upgraded element rendered beside its placeholder,
// and `data-allow-mismatch` only silences the warning.

import { type AsyncComponentLoader, defineAsyncComponent } from "vue";

let loading = 0;
let waiters: (() => void)[] = [];

/**
 * `defineAsyncComponent` that counts its chunk until Vue has hydrated the component. The root
 * mounts (and runs `onMounted`) while a prerendered page's async components are still loading, so
 * code that edits the page's DOM waits on `asyncHydrated`: an edit to a node Vue has yet to
 * hydrate (a class added, say) reads as a hydration mismatch.
 */
export function lazy(loader: AsyncComponentLoader) {
  return defineAsyncComponent(async () => {
    loading++;
    try {
      return await loader();
    } finally {
      // A task later: Vue hydrates the component in the microtasks that follow the load.
      setTimeout(() => {
        loading--;
        if (loading > 0) return;
        const ready = waiters;
        waiters = [];
        for (const wake of ready) wake();
      });
    }
  });
}

/** Resolves once every component made by `lazy` that has started loading is hydrated or mounted. */
export function asyncHydrated(): Promise<void> {
  return loading === 0 ? Promise.resolve() : new Promise((resolve) => waiters.push(resolve));
}

export const HYDRATED_ATTRIBUTE = "data-hydrated";
export const HYDRATED_EVENT = "notatio:hydrated";
/** The placeholders Vue hasn't hydrated yet. */
export const PENDING_SELECTOR = `span.notatio-prerendered:not([${HYDRATED_ATTRIBUTE}])`;

const pending = (): number => document.querySelectorAll(PENDING_SELECTOR).length;

/** Resolves once no placeholder is left to hydrate, or after `timeout` ms if some never do. */
export function hydrated(timeout = 5000): Promise<void> {
  if (pending() === 0) return Promise.resolve();
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      document.removeEventListener(HYDRATED_EVENT, check);
      resolve();
    };
    const check = (): void => {
      if (pending() === 0) done();
    };
    const timer = setTimeout(() => {
      console.warn(
        `${pending()} prerendered placeholder(s) still not hydrated after ${timeout} ms; defining elements anyway`,
      );
      done();
    }, timeout);
    document.addEventListener(HYDRATED_EVENT, check);
  });
}
