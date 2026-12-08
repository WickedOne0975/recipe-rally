// Pro state: whether this device owns the $30 lifetime Pro purchase.
//
// Pro is stored in localStorage so the app works offline, and re-checked
// against Google Play on every native launch (billing.ts). On the web there
// is no in-app purchase — Pro there is the Founding Member $30 lifetime
// paid via Cash App, handled outside the app — so this file is only the
// local flag; the web "Preview the Pro view" toggle is a separate preview.
const PRO_KEY = "reciperally.pro";

/** Read the cached Pro flag. Safe on web and native. */
export function loadPro(): boolean {
  try {
    return localStorage.getItem(PRO_KEY) === "1";
  } catch {
    return false;
  }
}

/** Persist the Pro flag. Safe on web and native. */
export function savePro(value: boolean): void {
  try {
    localStorage.setItem(PRO_KEY, value ? "1" : "0");
  } catch {
    // Private browsing / storage blocked: Pro just won't persist.
  }
}
