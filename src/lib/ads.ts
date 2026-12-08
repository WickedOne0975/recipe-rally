// AdMob banner ads for the free version of the Android app.
//
// PLACEMENT PLAN (see files/play-store-setup-guide.md for the full plan):
// - One adaptive banner, pinned to the bottom of the screen, shown on the
//   main tab screens (Discover, Planner, Shopping, Community, Profile).
// - Hidden on the sign-in form, the add/edit recipe form, and the print view.
// - Never shown to Pro owners. Pro removes ads entirely.
// - No interstitial, rewarded or app-open ads: the app is a cooking tool and
//   full-screen ads would interrupt people mid-recipe.
//
// Real AdMob IDs — set 2026-12-03. App "Recipe Rally" created in AdMob,
// banner ad unit "Main banner". Matches android/app/src/main/AndroidManifest.xml
// (the APPLICATION_ID meta-data). Publisher ID pub-3299165699232508.
export const ADMOB_APP_ID = "ca-app-pub-3299165699232508~5806699632";
export const ADMOB_BANNER_AD_UNIT_ID = "ca-app-pub-3299165699232508/3622108166";

import { isNative } from "./native";

let initialized = false;
let bannerVisible = false;

/** Initialise the AdMob SDK. Native only; no-op on the web. Safe to call twice. */
export async function initAds(): Promise<void> {
  if (!isNative || initialized) return;
  try {
    const { AdMob } = await import("@capacitor-community/admob");
    await AdMob.initialize();
    initialized = true;
  } catch (err) {
    // Expected until real AdMob IDs are set: the SDK refuses the
    // placeholder app ID. The app keeps working, just without ads.
    console.warn("[ads] AdMob init failed (expected until real AdMob IDs are set):", err);
  }
}

/**
 * Show the bottom banner. Native only; no-op on the web and when Pro is on.
 * Adds a class to <html> so the page content gets bottom padding and the
 * banner never covers the last row of content (see theme.css).
 */
export async function showBannerAd(): Promise<void> {
  if (!isNative || bannerVisible) return;
  try {
    const { AdMob, BannerAdSize, BannerAdPosition } = await import("@capacitor-community/admob");
    await AdMob.showBanner({
      adId: ADMOB_BANNER_AD_UNIT_ID,
      adSize: BannerAdSize.ADAPTIVE_BANNER,
      position: BannerAdPosition.BOTTOM_CENTER,
      margin: 0,
    });
    bannerVisible = true;
    document.documentElement.classList.add("ad-banner-visible");
  } catch (err) {
    console.warn("[ads] banner failed to show:", err);
  }
}

/** Hide the bottom banner (keeps it loaded so it can come back instantly). Native only. */
export async function hideBannerAd(): Promise<void> {
  if (!isNative || !bannerVisible) return;
  try {
    const { AdMob } = await import("@capacitor-community/admob");
    await AdMob.hideBanner();
    bannerVisible = false;
    document.documentElement.classList.remove("ad-banner-visible");
  } catch (err) {
    console.warn("[ads] banner failed to hide:", err);
  }
}

/** Fully remove the banner (used when the user becomes Pro). Native only. */
export async function removeBannerAd(): Promise<void> {
  if (!isNative) return;
  try {
    const { AdMob } = await import("@capacitor-community/admob");
    await AdMob.removeBanner();
    bannerVisible = false;
    document.documentElement.classList.remove("ad-banner-visible");
  } catch (err) {
    console.warn("[ads] banner failed to remove:", err);
  }
}
