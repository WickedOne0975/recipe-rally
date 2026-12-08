// Google Play Billing for the $30 lifetime Pro purchase.
//
// Product: "pro_lifetime" — a one-time (non-consumable) product that must
// exist in Play Console before it can be bought (see the setup guide).
// Until the product exists, every call here fails gracefully and the app
// behaves as the free version. Nothing here creates a Play Console product.
//
// Flow: initBilling() checks the product exists in Play; ownsPro() checks
// Google Play for an existing purchase (run on every native launch, and
// after "Restore purchase"); purchasePro() opens the Play purchase sheet.
// All native-only; every function is a safe no-op on the web.
import { isNative } from "./native";

export const PRO_PRODUCT_ID = "pro_lifetime";
export const PRO_PRICE_LABEL = "$30";

export type PurchaseOutcome = "purchased" | "cancelled" | "error" | "unavailable";

/** True once initBilling() has confirmed the product exists in Play. */
let billingReady = false;

export function isBillingReady(): boolean {
  return billingReady;
}

/**
 * Check the Play store for the pro_lifetime product. Returns true when the
 * product exists and can be bought. Native only; false on the web.
 */
export async function initBilling(): Promise<boolean> {
  if (!isNative) return false;
  try {
    const { NativePurchases } = await import("@capgo/native-purchases");
    const { products } = await NativePurchases.getProducts({
      productIdentifiers: [PRO_PRODUCT_ID],
    });
    billingReady = products.some((p) => p.identifier === PRO_PRODUCT_ID);
    if (!billingReady) {
      console.warn("[billing] pro_lifetime not found in Play — create it in Play Console (see setup guide).");
    }
    return billingReady;
  } catch (err) {
    // Expected until the Play Console product exists and the app is
    // installed from Play: the billing client cannot reach the product.
    console.warn("[billing] init failed (expected until pro_lifetime exists in Play Console):", err);
    return false;
  }
}

/**
 * Check Google Play for an existing pro_lifetime purchase (including one
 * bought on another device with the same Google account). Native only.
 * A purchase counts only when Play reports it completed (purchaseState "1").
 */
export async function ownsPro(): Promise<boolean> {
  if (!isNative) return false;
  try {
    const { NativePurchases } = await import("@capgo/native-purchases");
    const { purchases } = await NativePurchases.getPurchases();
    return purchases.some(
      (t) => t.productIdentifier === PRO_PRODUCT_ID && t.purchaseState === "1",
    );
  } catch (err) {
    console.warn("[billing] ownsPro check failed:", err);
    return false;
  }
}

/**
 * Re-query Play for past purchases (the "Restore purchase" button).
 * Returns true when a completed pro_lifetime purchase is found.
 */
export async function restorePro(): Promise<boolean> {
  if (!isNative) return false;
  try {
    const { NativePurchases } = await import("@capgo/native-purchases");
    await NativePurchases.restorePurchases();
    return await ownsPro();
  } catch (err) {
    console.warn("[billing] restore failed:", err);
    return false;
  }
}

/**
 * Open the Google Play purchase sheet for Pro ($30, one-time, lifetime).
 * Returns "purchased" only when Play reports a completed purchase.
 * "cancelled" means the user backed out of the sheet — not an error.
 */
export async function purchasePro(): Promise<PurchaseOutcome> {
  if (!isNative) return "unavailable";
  try {
    const { NativePurchases } = await import("@capgo/native-purchases");
    const tx = await NativePurchases.purchaseProduct({
      productIdentifier: PRO_PRODUCT_ID,
      autoAcknowledgePurchases: true,
    });
    if (tx.productIdentifier === PRO_PRODUCT_ID && tx.purchaseState === "1") {
      return "purchased";
    }
    return "error";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Play reports a backed-out sheet as an error with a cancel code.
    if (/cancel/i.test(message)) return "cancelled";
    console.warn("[billing] purchase failed:", err);
    return "error";
  }
}
