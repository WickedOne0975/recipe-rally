import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  BLOG_CATEGORIES,
  BLOG_REPORT_REASONS,
  REPORT_REASONS,
  TESTER_TITLES,
  type Group,
  type GroupListItem,
  type GroupMember,
  type GroupShare,
  type Plan,
  type Post,
  type Profile,
  type RecipeCard,
  type ShoppingData,
  type Tester,
  type BlogCategory,
  type BlogPost,
  type TranslatedPayload,
} from "./api";
import { downscalePhoto } from "./lib/photos";
import { hideBannerAd, initAds, removeBannerAd, showBannerAd } from "./lib/ads";
import { logAppEvent, logScreen } from "./lib/analytics";
import { initBilling, ownsPro, purchasePro, restorePro, PRO_PRICE_LABEL } from "./lib/billing";
import { isNative } from "./lib/native";
import { loadPro, savePro } from "./lib/pro";
import { PAGE_META, SITE_URL, recipeDescription, setPageMeta } from "./lib/meta";
import { isConfigured, supabase } from "./supabase";
import { LANGUAGES, isLang, t, useI18n, type Lang } from "./lib/i18n";

type Photo = { dataBase64: string; mimeType: string };

// ---------- auth ----------
// The prototype had no login — the cook was hard-coded as profile key "me".
// The port uses Supabase Auth (email + password); profiles.id is the Auth
// user id, so every cook has their own recipes, plans and shopping lists.
function useSession() {
  const [userId, setUserId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  // True while the cook arrived through a password-recovery email link:
  // the app must show a new-password form instead of the normal screens.
  const [recovery, setRecovery] = useState(false);
  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setUserId(data.session?.user.id ?? null);
      setReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      if (event === "SIGNED_OUT") setRecovery(false);
      setUserId(session?.user.id ?? null);
      setReady(true);
    });
    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, []);
  return { userId, signedIn: userId !== null, ready, recovery, clearRecovery: () => setRecovery(false) };
}

// New-password form shown after the cook clicks the link in a
// password-reset email. The recovery session is already signed in, so
// updateUser sets the new password directly.
function ResetPasswordView({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (password !== confirmPassword) {
      setError("Passwords don't match — check them and try again.");
      return;
    }
    setBusy(true);
    try {
      const { error: err } = await supabase.auth.updateUser({ password });
      if (err) throw err;
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't set the new password — try again.");
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="rr-auth-wrap text-center">
        <div className="rr-auth-card">
          <div className="rr-auth-band" aria-hidden />
          <div className="p-6">
          <img src="/logo.webp" alt="Recipe Rally" className="mx-auto h-16 w-16 rounded-2xl object-cover" />
          <h1 className="font-display mt-3 text-2xl font-bold">Password updated</h1>
          <p className="mt-2 leading-relaxed text-[var(--dim)]">
            Your new password is set and you're signed in. Keep cooking.
          </p>
          <button type="button" className={`${btnPrimary} mt-4 w-full`} onClick={onDone}>
            Start cooking
          </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rr-auth-wrap">
      <div className="rr-auth-card">
        <div className="rr-auth-band" aria-hidden />
        <div className="p-6">
        <img src="/logo.webp" alt="Recipe Rally" className="mx-auto h-16 w-16 rounded-2xl object-cover" />
        <h1 className="font-display mt-3 text-center text-2xl font-bold">Set a new password</h1>
        <p className="mt-1 text-sm text-[var(--dim)]">
          You came here from the reset email — pick a new password for your Recipe Rally account.
        </p>
        <form className="mt-4 space-y-3" onSubmit={submit}>
          <label className="block">
            <span className="rr-label">New password</span>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                aria-label="New password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                minLength={6}
                required
                className={`${inputCls} rr-input-password`}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword(!showPassword)}
                className="rr-password-toggle"
              >
                {showPassword ? t("Hide") : t("Show")}
              </button>
            </div>
          </label>
          <label className="block">
            <span className="rr-label">Confirm new password</span>
            <div className="relative">
              <input
                type={showConfirm ? "text" : "password"}
                aria-label="Confirm new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Type your new password again"
                minLength={6}
                required
                className={`${inputCls} rr-input-password`}
              />
              <button
                type="button"
                aria-label={showConfirm ? "Hide password" : "Show password"}
                onClick={() => setShowConfirm(!showConfirm)}
                className="rr-password-toggle"
              >
                {showConfirm ? t("Hide") : t("Show")}
              </button>
            </div>
          </label>
          {error && <p className="text-sm text-[var(--accent)]">{error}</p>}
          <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>
            {busy ? "Please wait…" : "Set new password"}
          </button>
        </form>
        </div>
      </div>
    </div>
  );
}

function AuthView({ onDone, initialMode = "in" }: { onDone: () => void; initialMode?: "in" | "up" }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"in" | "up">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [signedUpEmail, setSignedUpEmail] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const [resendError, setResendError] = useState("");
  const [busy, setBusy] = useState(false);
  // Forgot-password flow: the cook types their email, Supabase sends a
  // reset link to reciperally.com, and the app opens ResetPasswordView.
  const [forgot, setForgot] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [resetError, setResetError] = useState("");

  const sendReset = async () => {
    setResetError("");
    setBusy(true);
    try {
      const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: "https://reciperally.com/",
      });
      if (err) throw err;
      setResetSent(true);
    } catch (err) {
      setResetError(err instanceof Error ? err.message : "Couldn't send the reset email — try again.");
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setResendError("");
    setBusy(true);
    try {
      if (mode === "up") {
        if (password !== confirmPassword) {
          setError("Passwords don't match — check them and try again.");
          return;
        }
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { display_name: name.trim() || undefined } },
        });
        if (err) throw err;
        // With email confirmation on (Supabase default), there is no
        // session yet — the cook must click the link in their inbox.
        // Send them to the congratulations screen instead of leaving a
        // note on the form.
        if (!data.session) {
          setSignedUpEmail(email.trim());
        } else {
          await queryClient.invalidateQueries();
          onDone();
        }
      } else {
        const { error: err } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (err) throw err;
        await queryClient.invalidateQueries();
        onDone();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong signing in.");
    } finally {
      setBusy(false);
    }
  };

  // After a new account is created, the form is gone entirely — the cook
  // lands on a congratulations screen with the email instructions.
  if (signedUpEmail) {
    return (
      <div className="mx-auto max-w-md text-center">
        <h1 className="font-display text-4xl font-bold">Congratulations!</h1>
        <img
          src="/rally-celebration.png"
          alt="Rally celebrating your new account"
          className="mx-auto mt-4 w-full max-w-sm rounded-2xl"
        />
        <p className="font-display mt-4 text-2xl font-bold">on joining Recipe Rally</p>
        <p className="mt-3 leading-relaxed text-[var(--dim)]">
          We sent a confirmation email to{" "}
          <span className="font-medium text-[var(--text)]">{signedUpEmail}</span>. Check that inbox for the
          email from Recipe Rally and click the link inside it to verify your email — then come back here
          and sign in to start cooking.
        </p>
        <p className="mt-2 text-sm text-[var(--dim)]">
          Didn't see it? Check your spam or junk folder, or send it again.
        </p>
        {resent && <p className="mt-2 text-sm text-[var(--accent2)]">Email sent again — check your inbox.</p>}
        {resendError && <p className="mt-2 text-sm text-[var(--accent)]">{resendError}</p>}
        <button
          type="button"
          className={`${btnPrimary} mt-4 w-full`}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setResendError("");
            try {
              const { error: err } = await supabase.auth.resend({ type: "signup", email: signedUpEmail });
              if (err) throw err;
              setResent(true);
            } catch (err) {
              setResendError(err instanceof Error ? err.message : "Couldn't resend the email — try again.");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Please wait…" : "Resend the email"}
        </button>
        <button
          type="button"
          className="mt-3 w-full text-center text-sm font-medium text-[var(--accent)]"
          onClick={() => {
            setSignedUpEmail(null);
            setResent(false);
            setMode("in");
          }}
        >
          Back to sign in
        </button>
      </div>
    );
  }

  return (
    <div className="rr-auth-wrap">
      <div className="rr-auth-card">
        <div className="rr-auth-band" aria-hidden />
        <div className="p-6">
        <img src="/logo.webp" alt="Recipe Rally" className="mx-auto h-20 w-20 rounded-3xl object-cover shadow-sm" />
        <h1 className="font-display mt-3 text-center text-3xl font-bold">
          {mode === "in" ? t("Welcome back, cook") : t("Join Recipe Rally")}
        </h1>
        <p className="mt-1 text-center text-sm text-[var(--dim)]">
          {mode === "in"
            ? "Sign in to add recipes, plan meals and keep your shopping lists."
            : "Free to join. Your recipes, planner and lists are yours — sign in with your email."}
        </p>
        {!forgot && (
          <div className="rr-auth-tabs mt-5" role="tablist" aria-label="Sign in or join">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "in"}
              className={mode === "in" ? "rr-auth-tab-active" : ""}
              onClick={() => { setMode("in"); setConfirmPassword(""); setError(""); }}
            >{t("Sign in")}</button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "up"}
              className={mode === "up" ? "rr-auth-tab-active" : ""}
              onClick={() => { setMode("up"); setConfirmPassword(""); setError(""); }}
            >{t("Join free")}</button>
          </div>
        )}
        {forgot ? (
          <div className="mt-4 space-y-3">
            <p className="text-sm leading-relaxed text-[var(--dim)]">
              Enter the email you signed up with and we&apos;ll send you a link to set a new password.
            </p>
            <label className="block">
              <span className="rr-label">{t("Email")}</span>
              <input
                type="email"
                aria-label="Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
                className={inputCls}
              />
            </label>
            {resetSent && (
              <p className="text-sm text-[var(--accent2)]">
                Email sent — check your inbox for the reset link from Recipe Rally, then click it to pick a
                new password.
              </p>
            )}
            {resetError && <p className="text-sm text-[var(--accent)]">{resetError}</p>}
            <button
              type="button"
              className={`${btnPrimary} w-full`}
              disabled={busy || !email.trim()}
              onClick={sendReset}
            >
              {busy ? "Please wait…" : "Send reset email"}
            </button>
            <button
              type="button"
              className="w-full text-center text-sm font-medium text-[var(--accent)]"
              onClick={() => {
                setForgot(false);
                setResetSent(false);
                setResetError("");
              }}
            >
              Back to sign in
            </button>
          </div>
        ) : (
        <>
        <form className="mt-4 space-y-3" onSubmit={submit}>
          {mode === "up" && (
            <label className="block">
              <span className="rr-label">{t("Display name")}</span>
              <input
                aria-label="Display name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="What should other cooks call you?"
                maxLength={80}
                className={inputCls}
              />
            </label>
          )}
          <label className="block">
            <span className="rr-label">{t("Email")}</span>
            <input
              type="email"
              aria-label="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
              className={inputCls}
            />
          </label>
          <label className="block">
            <span className="rr-label">{t("Password")}</span>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                aria-label="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                minLength={6}
                required
                className={`${inputCls} rr-input-password`}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword(!showPassword)}
                className="rr-password-toggle"
              >
                {showPassword ? t("Hide") : t("Show")}
              </button>
            </div>
          </label>
          {mode === "in" && (
            <button
              type="button"
              className="text-sm font-medium text-[var(--accent)]"
              onClick={() => {
                setForgot(true);
                setError("");
              }}
            >{t("Forgot password?")}</button>
          )}
          {mode === "up" && (
            <label className="block">
              <span className="rr-label">{t("Confirm password")}</span>
              <div className="relative">
                <input
                  type={showConfirm ? "text" : "password"}
                  aria-label="Confirm password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Type your password again"
                  minLength={6}
                  required
                  className={`${inputCls} rr-input-password`}
                />
                <button
                  type="button"
                  aria-label={showConfirm ? "Hide password" : "Show password"}
                  onClick={() => setShowConfirm(!showConfirm)}
                  className="rr-password-toggle"
                >
                  {showConfirm ? t("Hide") : t("Show")}
                </button>
              </div>
            </label>
          )}
          {error && <p className="text-sm text-[var(--accent)]">{error}</p>}
          <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>
            {busy ? "Please wait…" : mode === "in" ? "Sign in" : "Create account"}
          </button>
        </form>
        <button
          type="button"
          className="mt-3 w-full text-center text-sm font-medium text-[var(--accent)]"
          onClick={() => {
            setMode(mode === "in" ? "up" : "in");
            setConfirmPassword("");
            setError("");
          }}
        >
          {mode === "in" ? "New here? Create a free account" : "Already have an account? Sign in"}
        </button>
        </>
        )}
        </div>
      </div>
      <p className="mt-3 text-center text-sm text-[var(--dim)]">
        You can still browse recipes without signing in — an account is only needed to add, plan and save.
      </p>
    </div>
  );
}

type View =
  | { kind: "home" }
  | { kind: "discover"; query?: string }
  | { kind: "recipe"; id: number }
  | { kind: "planner" }
  | { kind: "shopping" }
  | { kind: "feed" }
  | { kind: "groups" }
  | { kind: "group"; id: number }
  | { kind: "testers" }
  | { kind: "profile" }
  | { kind: "cook"; userId: string }
  | { kind: "blog" }
  | { kind: "blogPost"; slug: string }
  | { kind: "blogForm"; slug: string | null }
  | { kind: "form"; id: number | null }
  | { kind: "print"; mode: "week" | "month"; from: string; to: string }
  | { kind: "auth"; mode?: "in" | "up" };

// ---------- deep links (History-API routing) ----------
// Every tab and every recipe has its own real URL, e.g. /discover and
// /recipe/123. Vercel serves the prerendered static page for a known URL
// and falls back to index.html for the rest (see vercel.json); the app
// then opens the view that matches the address bar instead of always
// landing on Discover. In the Capacitor app the URL is https://localhost/
// and pushState works the same way; it is guarded so a non-http context
// (or a restricted WebView) never breaks in-app navigation.
function viewToPath(v: View): string {
  switch (v.kind) {
    case "home":
      return "/";
    case "discover":
      return v.query ? `/discover?q=${encodeURIComponent(v.query)}` : "/discover";
    case "recipe":
      return `/recipe/${v.id}`;
    case "planner":
      return "/planner";
    case "shopping":
      return "/shopping";
    case "feed":
      return "/community";
    case "groups":
      return "/groups";
    case "group":
      return `/group/${v.id}`;
    case "testers":
      return "/testers";
    case "profile":
      return "/profile";
    case "cook":
      return `/cook/${v.userId}`;
    case "blog":
      return "/blog";
    case "blogPost":
      return `/blog/${v.slug}`;
    case "blogForm":
      return v.slug === null ? "/blog/new" : `/blog/${v.slug}/edit`;
    case "form":
      return v.id === null ? "/recipe/new" : `/recipe/${v.id}/edit`;
    case "print":
      return `/print?mode=${v.mode}&from=${encodeURIComponent(v.from)}&to=${encodeURIComponent(v.to)}`;
    case "auth":
      return v.mode === "up" ? "/join" : "/signin";
  }
}

/** Parse an address-bar path back into a view. Returns null for unknown paths. */
function pathToView(pathname: string, search: string): View | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/" || path === "/index.html") return { kind: "home" };
  if (path === "/discover") {
    const q = new URLSearchParams(search).get("q");
    return q ? { kind: "discover", query: q } : { kind: "discover" };
  }
  if (path === "/planner") return { kind: "planner" };
  if (path === "/shopping") return { kind: "shopping" };
  if (path === "/community") return { kind: "feed" };
  if (path === "/groups") return { kind: "groups" };
  if (path === "/testers") return { kind: "testers" };
  if (path === "/profile") return { kind: "profile" };
  const cook = path.match(/^\/cook\/([0-9a-f-]{36})$/i);
  if (cook) return { kind: "cook", userId: cook[1] };
  if (path === "/blog") return { kind: "blog" };
  if (path === "/blog/new") return { kind: "blogForm", slug: null };
  const blogEdit = path.match(/^\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)\/edit$/);
  if (blogEdit) return { kind: "blogForm", slug: blogEdit[1] };
  const blogPost = path.match(/^\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)$/);
  if (blogPost) return { kind: "blogPost", slug: blogPost[1] };
  if (path === "/signin" || path === "/login") return { kind: "auth", mode: "in" };
  if (path === "/join" || path === "/register") return { kind: "auth", mode: "up" };
  if (path === "/recipe/new") return { kind: "form", id: null };
  const recipe = path.match(/^\/recipe\/(\d+)$/);
  if (recipe) return { kind: "recipe", id: Number(recipe[1]) };
  const edit = path.match(/^\/recipe\/(\d+)\/edit$/);
  if (edit) return { kind: "form", id: Number(edit[1]) };
  const group = path.match(/^\/group\/(\d+)$/);
  if (group) return { kind: "group", id: Number(group[1]) };
  if (path === "/print") {
    const q = new URLSearchParams(search);
    const mode = q.get("mode") === "month" ? "month" : "week";
    return { kind: "print", mode, from: q.get("from") ?? todayStr(), to: q.get("to") ?? todayStr() };
  }
  return null;
}

function pushPath(path: string): void {
  try {
    if (window.location.protocol.startsWith("http")) window.history.pushState(null, "", path);
  } catch {
    // Non-http context (or a restricted WebView): in-app navigation still works.
  }
}

// ---------- date helpers (local calendar days) ----------
function fmtDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function todayStr(): string {
  return fmtDate(new Date());
}
function parseDate(s: string): Date {
  const [y = 2026, m = 1, d = 1] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function addDays(s: string, n: number): string {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return fmtDate(d);
}
function mondayOf(s: string): string {
  const d = parseDate(s);
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - dow);
  return fmtDate(d);
}
function prettyDate(s: string): string {
  return parseDate(s).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}
function prettyDateLong(s: string): string {
  return parseDate(s).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

// ---------- measure scaling ----------
function parseQty(measure: string): { qty: number | null; unit: string; rest: string } {
  const m = measure.trim();
  const mixed = m.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)\s*(.*)$/);
  if (mixed) {
    const den = Number(mixed[3]);
    return { qty: Number(mixed[1]) + (den > 0 ? Number(mixed[2]) / den : 0), unit: "", rest: (mixed[4] ?? "").trim() };
  }
  const frac = m.match(/^(\d+)\s*\/\s*(\d+)\s*(.*)$/);
  if (frac) {
    const den = Number(frac[2]);
    return { qty: den > 0 ? Number(frac[1]) / den : null, unit: "", rest: (frac[3] ?? "").trim() };
  }
  const plain = m.match(/^([\d.]+)\s*(.*)$/);
  if (plain) return { qty: Number(plain[1]), unit: "", rest: (plain[2] ?? "").trim() };
  return { qty: null, unit: "", rest: m };
}
function fmtQty(n: number): string {
  const rounded = Math.round(n * 4) / 4;
  const whole = Math.floor(rounded);
  const frac = rounded - whole;
  const glyph = frac === 0.25 ? "¼" : frac === 0.5 ? "½" : frac === 0.75 ? "¾" : "";
  if (glyph) return whole > 0 ? `${whole}${glyph}` : glyph;
  const r2 = Math.round(n * 100) / 100;
  return String(r2);
}
function scaleMeasure(measure: string, factor: number): string {
  if (!measure) return "";
  const { qty, rest } = parseQty(measure);
  if (qty === null) return measure;
  return `${fmtQty(qty * factor)}${rest ? ` ${rest}` : ""}`;
}

// ---------- small components ----------
function Stars({ value, size = "text-base" }: { value: number; size?: string }) {
  const full = Math.round(value);
  return (
    <span className={`${size} leading-none text-[#d98a1f]`} aria-label={`${value} out of 5 stars`}>
      {"★".repeat(full)}
      <span className="text-[var(--border)]">{"★".repeat(Math.max(0, 5 - full))}</span>
    </span>
  );
}

function StarPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex gap-1" role="radiogroup" aria-label="Your star rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`Rate ${n} star${n > 1 ? "s" : ""}`}
          onClick={() => onChange(n)}
          className={`px-2 text-3xl leading-none ${n <= value ? "text-[#d98a1f]" : "text-[var(--border)]"}`}
        >
          ★
        </button>
      ))}
    </div>
  );
}

function PhotoPicker({
  label,
  photo,
  onChange,
}: {
  label: string;
  photo: Photo | null;
  onChange: (p: Photo | null) => void;
}) {
  const handle = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const result = await downscalePhoto(file);
    onChange(result);
  };
  return (
    <div>
      <span className="rr-label">{label}</span>
      <div className="flex items-center gap-3">
        <label className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium">
          {photo ? "Change photo" : "Add a photo"}
          <input type="file" accept="image/*" className="sr-only" aria-label={label} onChange={handle} />
        </label>
        {photo && (
          <>
            <img
              src={`data:${photo.mimeType};base64,${photo.dataBase64}`}
              alt="Selected upload preview"
              className="h-12 w-12 rounded-lg object-cover"
            />
            <button type="button" className="text-sm text-[var(--accent)]" onClick={() => onChange(null)}>
              Remove
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// Shared controls use the design-system classes in theme.css (Phase A).
const inputCls = "rr-input";
const btnPrimary = "rr-btn rr-btn-primary";
const btnGhost = "rr-btn rr-btn-ghost";

// ---------- recipe card ----------
function TesterTitleChip({ title }: { title: string | null }) {
  if (!title) return null;
  return (
    <span className="ml-1 inline-block rounded-full border border-amber-500/60 bg-amber-100 px-2 py-0.5 align-middle text-[11px] font-bold whitespace-nowrap text-amber-800">
      {title}
    </span>
  );
}

// Follow / unfollow a cook, with their follower count. Hidden entirely
// when the follows table is not set up yet (migration 0003).
function FollowButton({ userId, showCount = false }: { userId: string; showCount?: boolean }) {
  const queryClient = useQueryClient();
  const info = useQuery({
    queryKey: ["follow-info", userId],
    queryFn: () => api.getFollowInfo({ user_id: userId }),
  });
  const follow = useMutation({
    mutationFn: () => api.followUser({ user_id: userId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["follow-info", userId] });
      queryClient.invalidateQueries({ queryKey: ["posts"] });
      queryClient.invalidateQueries({ queryKey: ["feed-posts"] });
    },
  });
  const unfollow = useMutation({
    mutationFn: () => api.unfollowUser({ user_id: userId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["follow-info", userId] });
      queryClient.invalidateQueries({ queryKey: ["posts"] });
      queryClient.invalidateQueries({ queryKey: ["feed-posts"] });
    },
  });
  if (!info.data?.available) return null;
  const busy = follow.isPending || unfollow.isPending;
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        className={info.data.following ? btnGhost : btnPrimary}
        disabled={busy}
        onClick={() => (info.data.following ? unfollow.mutate() : follow.mutate())}
      >
        {info.data.following ? `${t("Following")} ✓` : t("Follow")}
      </button>
      {showCount && (
        <span className="text-sm text-[var(--dim)]">
          {info.data.followers} follower{info.data.followers === 1 ? "" : "s"}
        </span>
      )}
    </span>
  );
}


// Language picker (Phase F): header + profile. Choice persists on the
// device (localStorage) and on the profile when signed in (migration
// 0012); Arabic flips the layout to RTL via document.dir.
function LanguagePicker({ signedIn, compact = false }: { signedIn: boolean; compact?: boolean }) {
  const { lang, setLang } = useI18n();
  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    api.getLanguage().then((saved) => {
      if (!cancelled && isLang(saved) && saved !== lang) setLang(saved);
    }).catch(() => null);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn]);
  return (
    <label className="flex items-center gap-1.5" title={t("Language")}>
      <span aria-hidden className="text-base">🌍</span>
      <span className="sr-only">{t("Language")}</span>
      <select
        aria-label={t("Language")}
        value={lang}
        onChange={(e) => {
          const next = e.target.value as Lang;
          setLang(next);
          if (signedIn) void api.setLanguage({ language: next });
        }}
        className={`cursor-pointer rounded-full border border-[var(--border)] bg-[var(--surface)] py-1.5 pr-2 pl-2.5 text-sm font-medium shadow-sm ${compact ? "max-w-28" : ""}`}
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.native}
          </option>
        ))}
      </select>
    </label>
  );
}

// Translate button for recipe/blog CONTENT (Phase F). The server
// endpoint translates and caches; until the Google key is configured
// it answers "setup" and we show the friendly message.
function ContentTranslate({
  entityType,
  entityId,
  onTranslated,
}: {
  entityType: "recipe" | "blog";
  entityId: number;
  onTranslated: (payload: TranslatedPayload | null) => void;
}) {
  const { lang } = useI18n();
  const [busy, setBusy] = useState(false);
  const [showing, setShowing] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    setShowing(false);
    setNote("");
    onTranslated(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, entityId]);
  const run = async () => {
    if (showing) {
      setShowing(false);
      setNote("");
      onTranslated(null);
      return;
    }
    if (lang === "en") {
      setNote(t("Pick a language first") + " 🌍");
      return;
    }
    setBusy(true);
    setNote("");
    const result = await api.translateContent({ entity_type: entityType, entity_id: entityId, lang });
    setBusy(false);
    if (result.status === "ok") {
      setShowing(true);
      setNote(t("Translated with Google Translate"));
      onTranslated(result.payload);
    } else {
      setNote(result.status === "setup" ? t("Translation is being set up — check back soon.") : result.message);
    }
  };
  return (
    <>
      <button type="button" className={btnGhost} disabled={busy} onClick={run} aria-pressed={showing}>
        🌍 {busy ? t("Translating…") : showing ? t("Show original") : t("Translate")}
      </button>
      {note && <span className="text-sm text-[var(--dim)]">{note}</span>}
    </>
  );
}

// One tester row in the owner's Profile tester list: their email, and
// the three steps James tracks for each tester — on the Google Play
// list, emailed the opt-in link, opted in. A finished step shows as a
// done state and its button goes away, so the list only shows what is
// left to do.
function TesterRow({ t }: { t: Tester }) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState(t.email ?? "");
  const [copied, setCopied] = useState(false);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["testers"] });
  const setEmailMut = useMutation({
    mutationFn: () => api.setTesterEmail({ user_id: t.user_id, email }),
    onSuccess: invalidate,
  });
  const googleAddedMut = useMutation({
    mutationFn: () => api.markTesterGoogleAdded({ user_id: t.user_id }),
    onSuccess: invalidate,
  });
  const emailSentMut = useMutation({
    mutationFn: () => api.markTesterEmailSent({ user_id: t.user_id }),
    onSuccess: invalidate,
  });
  const optedInMut = useMutation({
    mutationFn: (opted_in: boolean) => api.markTesterOptedIn({ user_id: t.user_id, opted_in }),
    onSuccess: invalidate,
  });
  const revokeMut = useMutation({
    mutationFn: () => api.revokeTester({ user_id: t.user_id }),
    onSuccess: invalidate,
  });

  const emailChanged = email.trim() !== (t.email ?? "");
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString();
  const optinMailto = () => {
    const subject = "You're on the Recipe Rally test list — one tap to join";
    const body = [
      `Hi ${t.display_name},`,
      "",
      `You're on the Recipe Rally closed test list on Google Play. To join the test, tap this link while signed in to Google Play as ${t.email ?? ""}:`,
      "",
      TESTER_OPTIN_URL,
      "",
      "Then tap \"Become a tester\" and install the app. Once you're in, the Testers page on reciperally.com has the test build and tools.",
      "",
      "Thanks for helping test Recipe Rally before launch!",
      "",
      "— James",
    ].join("\n");
    return `mailto:${t.email ?? ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };
  const addToGoogle = async () => {
    if (t.email) {
      try {
        await navigator.clipboard.writeText(t.email);
        setCopied(true);
      } catch {
        // Clipboard unavailable — the email is shown in the row to copy by hand.
      }
    }
    window.open(PLAY_TESTERS_URL, "_blank", "noreferrer");
  };

  return (
    <li className="rounded-lg border border-[var(--border)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex-1 font-medium">
          {t.display_name}
          <TesterTitleChip title={t.title} />
        </span>
        <span className="text-xs text-[var(--dim)]">since {fmtDate(t.granted_at)}</span>
        <button type="button" className={btnGhost} disabled={revokeMut.isPending} onClick={() => revokeMut.mutate()}>
          Remove
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Tester email…"
          aria-label={`Email for ${t.display_name}`}
          className={`${inputCls} min-w-0 flex-1`}
        />
        <button
          type="button"
          className={btnGhost}
          disabled={!emailChanged || setEmailMut.isPending}
          onClick={() => setEmailMut.mutate()}
        >
          Save email
        </button>
      </div>
      {!t.email && (
        <p className="mt-1 text-xs text-[var(--dim)]">Add their email first — the Google and email buttons need it.</p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        {t.google_added_at ? (
          <span className="text-[var(--accent)]">✓ On Google list · {fmtDate(t.google_added_at)}</span>
        ) : (
          <>
            <button type="button" className={btnPrimary} disabled={!t.email} onClick={addToGoogle}>
              Add to Google
            </button>
            <button
              type="button"
              className={btnGhost}
              disabled={googleAddedMut.isPending}
              onClick={() => googleAddedMut.mutate()}
            >
              Mark added
            </button>
          </>
        )}
        {t.optin_email_sent_at ? (
          <span className="text-[var(--accent)]">✓ Email sent · {fmtDate(t.optin_email_sent_at)}</span>
        ) : (
          <>
            <a
              href={optinMailto()}
              className={t.email ? btnPrimary : `${btnPrimary} pointer-events-none opacity-50`}
              aria-disabled={!t.email}
            >
              Email opt-in link
            </a>
            <button
              type="button"
              className={btnGhost}
              disabled={emailSentMut.isPending}
              onClick={() => emailSentMut.mutate()}
            >
              Mark as sent
            </button>
          </>
        )}
        {t.opted_in_at ? (
          <button type="button" className={btnGhost} onClick={() => optedInMut.mutate(false)}>
            ✓ Opted in · {fmtDate(t.opted_in_at)} (undo)
          </button>
        ) : (
          <button
            type="button"
            className={btnGhost}
            disabled={optedInMut.isPending}
            onClick={() => optedInMut.mutate(true)}
          >
            Mark opted in
          </button>
        )}
      </div>
      {copied && <p className="mt-1 text-xs text-[var(--dim)]">Email copied — paste it into the Play Console list.</p>}
      {!t.google_added_at && (
        <p className="mt-1 text-xs text-[var(--dim)]">
          “Add to Google” opens Play Console and copies their email. Google only lets an app add whole Google
          Groups, so the list itself is a paste-and-save there — then tap “Mark added”.
        </p>
      )}
    </li>
  );
}

// Imported library recipes (owned by the community profile) are credited
// to Hempy, who imported them, with the original source named alongside —
// the Wikibooks recipes are CC BY-SA, so that source credit must stay.
// Real cooks' recipes keep showing their own name (see recipe.imported).
const IMPORTED_ADDED_BY = "Added by Hempy, Recipe Rally AI — under guidance of James Killion";

function sourceLabel(source: string): string {
  if (source === "wikibooks") return "Wikibooks Cookbook";
  if (source === "themealdb") return "TheMealDB";
  return source;
}

function RecipeCardView({ recipe, onOpen }: { recipe: RecipeCard; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="rr-recipe-card"
      aria-label={`Open recipe ${recipe.title}`}
    >
      {recipe.image_url ? (
        <img src={recipe.image_url} alt={recipe.title} className="rr-recipe-photo h-44 w-full object-cover" loading="lazy" />
      ) : (
        <div className="rr-recipe-placeholder" aria-hidden>
          <img src="/logo.webp" alt="" />
          <span>{recipe.category}</span>
        </div>
      )}
      <div className="p-3">
        <h3 className="font-display text-lg leading-snug font-semibold">{recipe.title}</h3>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          {recipe.category}
          {recipe.area ? ` · ${recipe.area}` : ""}
          {recipe.time_minutes ? ` · ${recipe.time_minutes} min` : ""}
          {recipe.difficulty ? ` · ${recipe.difficulty}` : ""}
          {recipe.status === "draft" ? " · Draft" : ""}
        </p>
        {(recipe.keto || recipe.gluten_free) && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {recipe.keto && (
              <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">Keto</span>
            )}
            {recipe.gluten_free && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Gluten-free</span>
            )}
          </div>
        )}
        <div className="mt-1.5 flex items-center justify-between">
          {recipe.avg_rating !== null ? (
            <span className="flex items-center gap-1.5">
              <Stars value={recipe.avg_rating} />
              <span className="text-sm text-[var(--dim)]">
                {recipe.avg_rating} ({recipe.review_count})
              </span>
            </span>
          ) : (
            <span className="text-sm text-[var(--dim)]">No ratings yet</span>
          )}
          {!recipe.imported && (
            <span className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
              <span className="rr-avatar h-6 w-6 text-[10px]">
                {recipe.author_avatar_url ? <img src={recipe.author_avatar_url} alt="" /> : recipe.author_name.slice(0, 1)}
              </span>
              by {recipe.author_name}
              <TesterTitleChip title={recipe.author_title} />
            </span>
          )}
        </div>
        {recipe.imported && (
          <p className="mt-1 text-xs leading-snug text-[var(--dim)]">
            {IMPORTED_ADDED_BY} · Source: {sourceLabel(recipe.source)}
          </p>
        )}
      </div>
    </button>
  );
}

// ---------- home (Phase B) ----------
// Social-recipe style front door: hero search, featured + latest recipe
// grids, featured chefs, community counts and a join call to action.
// Layout patterns only — original code and Rally imagery.
function Home({ go, signedIn }: { go: (v: View) => void; signedIn: boolean }) {
  const [query, setQuery] = useState("");
  const home = useQuery({ queryKey: ["home"], queryFn: () => api.homeData(), staleTime: 5 * 60 * 1000 });
  const blog = useQuery({ queryKey: ["blog-posts"], queryFn: () => api.listBlogPosts({ limit: 3 }), staleTime: 5 * 60 * 1000 });
  const counts = home.data?.counts;
  return (
    <div>
      <section className="rr-hero">
        <img src="/rally-celebration.png" alt="" className="rr-hero-img" aria-hidden />
        <div className="rr-hero-body">
          <p className="rr-eyebrow">{t("The social kitchen for home cooks")}</p>
          <h1 className="font-display text-4xl font-bold sm:text-5xl">
            Cook. Share. <span className="text-[var(--accent)]">Rally.</span>
          </h1>
          <p className="mt-3 max-w-xl leading-relaxed text-[var(--dim)]">
            Thousands of recipes from home cooks, menus you plan together, and
            shopping lists that build themselves. Free to join.
          </p>
          <form
            className="rr-hero-search"
            onSubmit={(e) => {
              e.preventDefault();
              go({ kind: "discover", query: query.trim() || undefined });
            }}
          >
            <input
              aria-label="Search recipes"
              placeholder={t("Search recipes, ingredients, cuisines…")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button type="submit" className={btnPrimary}>{t("Search")}</button>
          </form>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} onClick={() => go({ kind: "discover" })}>{t("Browse recipes")}</button>
            {!signedIn && (
              <button type="button" className={btnGhost} onClick={() => go({ kind: "auth", mode: "up" })}>{t("Join free")}</button>
            )}
            <button type="button" className={btnGhost} onClick={() => go({ kind: "testers" })}>
              Become a tester
            </button>
          </div>
          {counts && (
            <dl className="rr-hero-stats">
              <div><dt>{t("Recipes")}</dt><dd>{counts.recipes.toLocaleString()}</dd></div>
              <div><dt>{t("Cooks")}</dt><dd>{counts.cooks.toLocaleString()}</dd></div>
              <div><dt>{t("Categories")}</dt><dd>{counts.categories.toLocaleString()}</dd></div>
            </dl>
          )}
        </div>
      </section>

      {home.isPending && <p className="mt-6 text-[var(--dim)]">{t("Loading the kitchen…")}</p>}
      {home.error && <p className="mt-6 text-[var(--accent)]">{t("Couldn't load recipes. Pull to retry.")}</p>}

      {(home.data?.featured.length ?? 0) > 0 && (
        <section className="mt-8">
          <p className="rr-eyebrow">{t("Hand-picked from the cookbook")}</p>
          <h2 className="rr-section-title mb-4">{t("Featured recipes")}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {home.data?.featured.map((r) => (
              <RecipeCardView key={r.id} recipe={r} onOpen={() => go({ kind: "recipe", id: r.id })} />
            ))}
          </div>
        </section>
      )}

      {(home.data?.chefs.length ?? 0) > 0 && (
        <section className="mt-10">
          <p className="rr-eyebrow">{t("Cooks to follow")}</p>
          <h2 className="rr-section-title mb-4">{t("Featured chefs")}</h2>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {home.data?.chefs.map((c) => (
              <button key={c.id} type="button" onClick={() => go({ kind: "cook", userId: c.id })} className="rr-card flex w-36 shrink-0 flex-col items-center p-4 text-center">
                <span className="rr-avatar h-16 w-16 text-xl">
                  {c.avatar_url ? <img src={c.avatar_url} alt="" /> : c.name.slice(0, 1)}
                </span>
                <p className="mt-2 font-display font-semibold">{c.name}</p>
                <p className="text-xs text-[var(--dim)]">
                  {c.recipe_count} recipe{c.recipe_count === 1 ? "" : "s"}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      {(home.data?.latest.length ?? 0) > 0 && (
        <section className="mt-10">
          <p className="rr-eyebrow">{t("Fresh from the community")}</p>
          <h2 className="rr-section-title mb-4">{t("Latest recipes")}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {home.data?.latest.map((r) => (
              <RecipeCardView key={r.id} recipe={r} onOpen={() => go({ kind: "recipe", id: r.id })} />
            ))}
          </div>
          <div className="mt-6 text-center">
            <button type="button" className={btnPrimary} onClick={() => go({ kind: "discover" })}>
              See all recipes
            </button>
          </div>
        </section>
      )}

      {(blog.data?.posts.length ?? 0) > 0 && (
        <section className="mt-10">
          <p className="rr-eyebrow">{t("Stories from the kitchen")}</p>
          <h2 className="rr-section-title mb-4">{t("From the blog")}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {blog.data?.posts.map((p) => (
              <BlogCard key={p.id} post={p} go={go} />
            ))}
          </div>
          <div className="mt-6 text-center">
            <button type="button" className={btnGhost} onClick={() => go({ kind: "blog" })}>
              Read the blog
            </button>
          </div>
        </section>
      )}

      {!signedIn && (
        <section className="rr-card mt-10 p-6 text-center" style={{ borderTop: "4px solid var(--accent2)" }}>
          <h2 className="font-display text-2xl font-bold">{t("Join the Rally")}</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[var(--dim)]">
            Add your family recipes, plan the week's menus with your crew, and
            let the shopping list write itself.
          </p>
          <button type="button" className={`${btnPrimary} mt-4`} onClick={() => go({ kind: "auth", mode: "up" })}>
            Create my free account
          </button>
        </section>
      )}
    </div>
  );
}

// ---------- discover / recipes (Phase B) ----------
const PAGE_SIZE = 24;
function Discover({
  go,
  adsOff,
  signedIn,
  initialQuery = "",
}: {
  go: (v: View) => void;
  adsOff: boolean;
  signedIn: boolean;
  initialQuery?: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState("All");
  const [area, setArea] = useState("All");
  const [maxTime, setMaxTime] = useState(0);
  const [sort, setSort] = useState<"rated" | "newest" | "az" | "quickest">("rated");
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [diets, setDiets] = useState<("keto" | "gluten-free")[]>([]);
  const [includeIng, setIncludeIng] = useState("");
  const [excludeIng, setExcludeIng] = useState("");
  const recipes = useQuery({
    queryKey: ["recipes", query, category, diets, includeIng, excludeIng],
    queryFn: () =>
      api.listRecipes({ query, category, diets, includeIngredients: includeIng, excludeIngredients: excludeIng }),
  });
  const toggleDiet = (d: "keto" | "gluten-free") =>
    setDiets((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  useEffect(() => setVisible(PAGE_SIZE), [query, category, area, maxTime, sort, diets, includeIng, excludeIng]);
  const areas = useMemo(
    () => [...new Set((recipes.data?.recipes ?? []).map((r) => r.area).filter(Boolean))].sort(),
    [recipes.data],
  );
  const shown = useMemo(() => {
    const list = (recipes.data?.recipes ?? []).filter(
      (r) => (area === "All" || r.area === area) && (maxTime === 0 || (r.time_minutes !== null && r.time_minutes <= maxTime)),
    );
    const sorted = [...list];
    if (sort === "newest") sorted.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
    else if (sort === "az") sorted.sort((a, b) => a.title.localeCompare(b.title));
    else if (sort === "quickest")
      sorted.sort((a, b) => (a.time_minutes ?? 9999) - (b.time_minutes ?? 9999));
    else sorted.sort((a, b) => (b.avg_rating ?? 0) - (a.avg_rating ?? 0) || b.review_count - a.review_count || b.id - a.id);
    return sorted;
  }, [recipes.data, area, maxTime, sort]);
  const today = todayStr();
  const todaysPlans = useQuery({
    queryKey: ["plans", today, today],
    queryFn: () => api.listPlans({ from: today, to: today }),
  });
  const queryClient = useQueryClient();
  const [seedError, setSeedError] = useState("");
  const seed = useMutation({
    mutationFn: () => api.seedLibrary(),
    onSuccess: () => queryClient.invalidateQueries(),
    onError: (error) => setSeedError(error.message),
  });

  return (
    <div>
      {(todaysPlans.data?.plans.length ?? 0) > 0 && (
        <section className="mb-5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--space-surface-alt)] p-3">
          <h2 className="font-display text-base font-semibold">On today's menu</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {todaysPlans.data?.plans.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => go({ kind: "recipe", id: p.recipe_id })}
                className="rounded-full bg-[var(--surface)] px-3 py-1.5 text-sm font-medium shadow-sm"
              >
                {p.meal_label}: {p.recipe_title}
              </button>
            ))}
          </div>
        </section>
      )}

      <p className="rr-eyebrow">From the community cookbook</p>
      <h1 className="rr-section-title mb-4">{t("Recipes")}</h1>
      <div className="flex gap-2">
        <input
          aria-label="Search recipes"
          placeholder={t("Search recipes, ingredients, cuisines…")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={inputCls}
        />
        <button type="button" className={btnPrimary} onClick={() => go(signedIn ? { kind: "form", id: null } : { kind: "auth" })}>
          + Add recipe
        </button>
      </div>

      <div className="mt-4 grid gap-5 lg:grid-cols-[220px_1fr]">
        <aside className="rr-card h-fit p-4" aria-label="Recipe filters">
          <h2 className="font-display text-base font-semibold">Filter &amp; sort</h2>
          <label className="mt-3 block">
            <span className="rr-label">{t("Sort by")}</span>
            <select aria-label="Sort recipes" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className={inputCls}>
              <option value="rated">{t("Best rated")}</option>
              <option value="newest">{t("Newest")}</option>
              <option value="az">A–Z</option>
              <option value="quickest">{t("Quickest")}</option>
            </select>
          </label>
          <label className="mt-3 block">
            <span className="rr-label">{t("Cuisine")}</span>
            <select aria-label="Filter by cuisine" value={area} onChange={(e) => setArea(e.target.value)} className={inputCls}>
              <option value="All">{t("All")}</option>
              {areas.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <label className="mt-3 block">
            <span className="rr-label">{t("Max time")}</span>
            <select aria-label="Filter by max time" value={maxTime} onChange={(e) => setMaxTime(Number(e.target.value))} className={inputCls}>
              <option value={0}>{t("Any time")}</option>
              <option value={15}>15 min or less</option>
              <option value={30}>30 min or less</option>
              <option value={60}>1 hour or less</option>
            </select>
          </label>
          <div className="mt-4">
            <span className="rr-label">{t("Diet")}</span>
            <div className="mt-1.5 flex flex-wrap gap-2" role="group" aria-label="Filter by diet">
              {(["keto", "gluten-free"] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleDiet(d)}
                  aria-pressed={diets.includes(d)}
                  className={`rr-chip ${diets.includes(d) ? "rr-chip-active" : ""}`}
                >
                  {d === "keto" ? "Keto" : "Gluten-free"}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-[var(--dim)]">
              Tags come from the ingredients listed — a starting point, not a medical guarantee.
            </p>
          </div>
          <label className="mt-4 block">
            <span className="rr-label">{t("Must include ingredient")}</span>
            <input aria-label="Must include ingredient" placeholder="e.g. chicken, garlic" value={includeIng} onChange={(e) => setIncludeIng(e.target.value)} className={inputCls} />
          </label>
          <label className="mt-3 block">
            <span className="rr-label">{t("Leave out ingredient")}</span>
            <input aria-label="Leave out ingredient" placeholder="e.g. peanuts" value={excludeIng} onChange={(e) => setExcludeIng(e.target.value)} className={inputCls} />
          </label>
          <p className="mt-1.5 text-xs text-[var(--dim)]">Separate with commas. Handy for allergies and using up what's in the fridge.</p>
          {recipes.data && recipes.data.categories.length > 0 && (
            <div className="mt-4">
              <span className="rr-label">{t("Category")}</span>
              <div className="mt-1.5 flex flex-wrap gap-2" role="group" aria-label="Filter by category">
                {["All", ...recipes.data.categories].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCategory(c)}
                    aria-pressed={category === c}
                    className={`rr-chip ${category === c ? "rr-chip-active" : ""}`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>

        <div>
          {!isNative && !adsOff && (
            <div
              className="mb-4 rounded-[var(--radius)] border border-dashed border-[var(--border)] p-3 text-center text-sm text-[var(--dim)]"
              aria-label="Advertisement placeholder"
            >
              Ad · Free plan — cooking-related ads appear here. Pro removes them.
            </div>
          )}
          {recipes.isPending && <p className="mt-6 text-[var(--dim)]">{t("Loading recipes…")}</p>}
          {recipes.error && <p className="mt-6 text-[var(--accent)]">{t("Couldn't load recipes. Pull to retry.")}</p>}
          {recipes.data && shown.length === 0 && (
            <div className="mt-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5 text-center">
              <p className="font-display text-lg font-semibold">
                {recipes.data.recipes.length === 0 ? "The cookbook is still empty" : "No recipes match those filters"}
              </p>
              <p className="mt-1 text-sm text-[var(--dim)]">
                {recipes.data.recipes.length === 0
                  ? "Load the starter library of community recipes from TheMealDB, or add your own first recipe."
                  : "Try a different search, category or diet filter."}
              </p>
              {recipes.data.recipes.length === 0 && (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button type="button" className={btnPrimary} disabled={seed.isPending} onClick={() => (signedIn ? seed.mutate() : go({ kind: "auth" }))}>
                    {seed.isPending ? "Loading library…" : "Load community recipes"}
                  </button>
                  <button type="button" className={btnGhost} onClick={() => go(signedIn ? { kind: "form", id: null } : { kind: "auth" })}>
                    Add your own recipe
                  </button>
                </div>
              )}
              {seedError && <p className="mt-2 text-sm text-[var(--accent)]">{seedError}</p>}
            </div>
          )}
          {shown.length > 0 && (
            <p className="mb-3 text-sm text-[var(--dim)]" aria-live="polite">
              Showing {Math.min(visible, shown.length).toLocaleString()} of {shown.length.toLocaleString()} recipes
            </p>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {shown.slice(0, visible).map((r) => (
              <RecipeCardView key={r.id} recipe={r} onOpen={() => go({ kind: "recipe", id: r.id })} />
            ))}
          </div>
          {visible < shown.length && (
            <div className="mt-6 text-center">
              <button type="button" className={btnPrimary} onClick={() => setVisible((v) => v + PAGE_SIZE)}>{t("Show more recipes")}</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- recipe detail ----------
function RecipeDetail({ id, go, signedIn }: { id: number; go: (v: View) => void; signedIn: boolean }) {
  const queryClient = useQueryClient();
  const detail = useQuery({ queryKey: ["recipe", id], queryFn: () => api.getRecipe({ id }) });
  const [servings, setServings] = useState<number | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [reviewPhoto, setReviewPhoto] = useState<Photo | null>(null);
  const [planDate, setPlanDate] = useState(todayStr());
  const [planMeal, setPlanMeal] = useState("Dinner");
  const [planAdded, setPlanAdded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const [shareNote, setShareNote] = useState("");
  const [translated, setTranslated] = useState<TranslatedPayload | null>(null);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const accountFavs = useQuery({
    queryKey: ["favorite-ids"],
    queryFn: () => api.listFavoriteIds(),
    enabled: signedIn,
  });
  useEffect(() => {
    if (accountFavs.data?.account) {
      setFavorite(accountFavs.data.ids.includes(id));
      return;
    }
    try {
      const saved = JSON.parse(localStorage.getItem("rr-favorites") ?? "[]") as number[];
      setFavorite(saved.includes(id));
    } catch {
      setFavorite(false);
    }
  }, [id, accountFavs.data]);
  const toggleFavorite = () => {
    const next = !favorite;
    setFavorite(next);
    try {
      const saved = new Set(JSON.parse(localStorage.getItem("rr-favorites") ?? "[]") as number[]);
      if (next) saved.add(id);
      else saved.delete(id);
      localStorage.setItem("rr-favorites", JSON.stringify([...saved]));
    } catch {
      // device-local mirror is best-effort
    }
    if (signedIn) {
      api
        .setFavorite({ recipe_id: id, favorite: next })
        .then(() => queryClient.invalidateQueries({ queryKey: ["favorite-ids"] }))
        .catch(() => setFavorite(!next));
    }
  };
  const shareRecipe = async () => {
    const url = `${SITE_URL}/recipe/${id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: recipe?.title ?? "Recipe Rally", url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareNote("Link copied — paste it anywhere to share.");
    } catch {
      setShareNote(url);
    }
  };

  const recipe = detail.data?.recipe;
  const related = useQuery({
    queryKey: ["related", recipe?.category, id],
    queryFn: () => api.listRecipes({ query: "", category: recipe?.category ?? "All" }),
    enabled: Boolean(recipe),
    staleTime: 5 * 60 * 1000,
  });
  useEffect(() => {
    if (recipe && servings === null) setServings(recipe.servings);
  }, [recipe, servings]);

  // Deep-link meta: the recipe's own title, description and photo as the
  // page's Open Graph tags once it loads (the prerendered HTML already
  // carries them for a fresh load; this covers in-app navigation).
  useEffect(() => {
    if (!recipe) return;
    setPageMeta({
      title: `${recipe.title} | Recipe Rally`,
      description: recipeDescription(recipe),
      image: recipe.image_url ?? undefined,
      url: `${SITE_URL}/recipe/${id}`,
      type: "article",
    });
  }, [recipe, id]);

  // A missing recipe gets a "not found" title instead of keeping the
  // previous page's tags (or the homepage defaults).
  useEffect(() => {
    if (!detail.error) return;
    setPageMeta({
      title: "Recipe not found | Recipe Rally",
      description: "This recipe doesn't exist or was removed. Browse thousands of other recipes on Recipe Rally.",
      url: `${SITE_URL}/recipe/${id}`,
    });
  }, [detail.error, id]);

  const addReview = useMutation({
    mutationFn: () =>
      api.addReview({ recipe_id: id, rating, comment, ...(reviewPhoto ? { photo: reviewPhoto } : {}) }),
    onSuccess: () => {
      setRating(0);
      setComment("");
      setReviewPhoto(null);
      queryClient.invalidateQueries({ queryKey: ["recipe", id] });
      queryClient.invalidateQueries({ queryKey: ["recipes"] });
    },
  });
  const deleteReview = useMutation({
    mutationFn: (rid: number) => api.deleteReview({ id: rid }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["recipe", id] }),
  });
  const deleteRecipe = useMutation({
    mutationFn: () => api.deleteRecipe({ id }),
    onSuccess: () => {
      queryClient.invalidateQueries();
      go({ kind: "discover" });
    },
  });
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState("Wrong photo");
  const [reportNote, setReportNote] = useState("");
  const [reportSent, setReportSent] = useState(false);
  const addReport = useMutation({
    mutationFn: () => api.addReport({ recipe_id: id, reason: reportReason, note: reportNote }),
    onSuccess: () => {
      setShowReport(false);
      setReportReason("Wrong photo");
      setReportNote("");
      setReportSent(true);
    },
  });
  const addPlan = useMutation({
    mutationFn: () =>
      api.addPlan({ plan_date: planDate, meal_label: planMeal, recipe_id: id, servings: servings ?? recipe?.servings ?? 4 }),
    onSuccess: () => {
      setPlanAdded(true);
      queryClient.invalidateQueries({ queryKey: ["plans"] });
      queryClient.invalidateQueries({ queryKey: ["shopping"] });
    },
  });

  if (detail.isPending) return <p className="text-[var(--dim)]">{t("Loading recipe…")}</p>;
  if (detail.error || !recipe) {
    const isNotFound = detail.error instanceof Error && /not found/i.test(detail.error.message);
    if (isNotFound) {
      return (
        <main className="mx-auto max-w-5xl px-3 py-8">
          <h1 className="font-display text-2xl font-bold">{t("Recipe not found")}</h1>
          <p className="mt-2 text-[var(--dim)]">This recipe doesn&apos;t exist or was removed.</p>
          <p className="mt-4">
            <button
              type="button"
              onClick={() => go({ kind: "discover" })}
              className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
            >{t("Browse recipes")}</button>
          </p>
        </main>
      );
    }
    return <p className="text-[var(--accent)]">That recipe couldn&apos;t be loaded.</p>;
  }

  const shownServings = servings ?? recipe.servings;
  const factor = shownServings / recipe.servings;
  // recipe.nutrition is per serving: those values stay the same no matter how
  // many servings you scale to. Only the whole-recipe totals scale.
  const perServing = recipe.nutrition;
  const totals = recipe.nutrition
    ? {
        kcal: Math.round(recipe.nutrition.kcal * shownServings),
        protein_g: Math.round(recipe.nutrition.protein_g * shownServings * 10) / 10,
        carbs_g: Math.round(recipe.nutrition.carbs_g * shownServings * 10) / 10,
        fat_g: Math.round(recipe.nutrition.fat_g * shownServings * 10) / 10,
      }
    : null;

  return (
    <article>
      <button type="button" className="mb-3 text-sm font-medium text-[var(--accent)]" onClick={() => go({ kind: "discover" })}>
        ← All recipes
      </button>
      {recipe.image_url ? (
        <img src={recipe.image_url} alt={recipe.title} className="h-64 w-full rounded-[var(--radius)] object-cover shadow-[var(--shadow-md)] sm:h-96" />
      ) : (
        <div className="rr-recipe-placeholder rr-recipe-placeholder-lg" aria-hidden>
          <img src="/logo.webp" alt="" />
          <span>{recipe.category}</span>
        </div>
      )}
      <h1 className="font-display mt-4 text-3xl font-bold">{translated?.title || recipe.title}</h1>
      <p className="mt-1 text-[var(--dim)]">
        {recipe.category}
        {recipe.area ? ` · ${recipe.area}` : ""}
        {!recipe.imported && (
          <>
            {" "}
            · by {recipe.author_name}
            <TesterTitleChip title={recipe.author_title} />
          </>
        )}
        {recipe.time_minutes ? ` · ${recipe.time_minutes} min` : ""}
      </p>
      {recipe.imported && <p className="mt-0.5 text-sm text-[var(--dim)]">{IMPORTED_ADDED_BY}</p>}
      <div className="mt-3 flex flex-wrap gap-2" aria-label="Recipe facts">
        <span className="rr-chip">{recipe.category}</span>
        {recipe.area && <span className="rr-chip">{recipe.area}</span>}
        {recipe.prep_minutes ? <span className="rr-chip">{t("Prep")} {recipe.prep_minutes} min</span> : null}
        {recipe.cook_minutes ? <span className="rr-chip">{t("Cook")} {recipe.cook_minutes} min</span> : null}
        {!recipe.prep_minutes && !recipe.cook_minutes && recipe.time_minutes ? (
          <span className="rr-chip">⏱ {recipe.time_minutes} min</span>
        ) : null}
        {recipe.difficulty && <span className="rr-chip">{recipe.difficulty}</span>}
        {recipe.status === "draft" && <span className="rr-chip rr-chip-active">Draft — only you can see this</span>}
        <span className="rr-chip">🍽 {recipe.servings} {t("servings")}</span>
      </div>
      <div className="rr-card mt-4 flex flex-wrap items-center gap-3 p-4">
        <span className="rr-avatar h-14 w-14 text-lg">
          {recipe.imported ? (
            <img src="/logo.webp" alt="" />
          ) : recipe.author_avatar_url ? (
            <img src={recipe.author_avatar_url} alt="" />
          ) : (
            recipe.author_name.slice(0, 1)
          )}
        </span>
        <div className="min-w-40 flex-1">
          <p className="text-xs font-semibold tracking-wide text-[var(--dim)] uppercase">
            {recipe.imported ? "From the community cookbook" : "Recipe by"}
          </p>
          <p className="font-display text-lg font-semibold">
            {recipe.imported ? (
              "Hempy, Recipe Rally AI"
            ) : (
              <button type="button" className="hover:text-[var(--accent)]" onClick={() => go({ kind: "cook", userId: recipe.owner_key })}>
                {recipe.author_name}
              </button>
            )}
            {!recipe.imported && <TesterTitleChip title={recipe.author_title} />}
          </p>
          {recipe.imported && (
            <p className="text-xs text-[var(--dim)]">under guidance of James Killion · Source: {sourceLabel(recipe.source)}</p>
          )}
        </div>
        {!recipe.mine && !recipe.imported && signedIn && <FollowButton userId={recipe.owner_key} showCount />}
      </div>
      <div className="no-print mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className={favorite ? btnPrimary : btnGhost} aria-pressed={favorite} onClick={toggleFavorite}>
          {favorite ? `♥ ${t("Saved")}` : `♡ ${t("Save")}`}
        </button>
        <button type="button" className={btnGhost} onClick={() => window.print()}>{t("Print")}</button>
        <button type="button" className={btnGhost} onClick={shareRecipe}>{t("Share")}</button>
        <ContentTranslate entityType="recipe" entityId={recipe.id} onTranslated={setTranslated} />
        {shareNote && <span className="text-sm text-[var(--dim)]">{shareNote}</span>}
      </div>
      {(recipe.keto || recipe.gluten_free) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {recipe.keto && (
            <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">Keto</span>
          )}
          {recipe.gluten_free && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Gluten-free</span>
          )}
          <span className="text-xs text-[var(--dim)]">
            Tagged from the ingredients listed — check with your doctor before relying on it.
          </span>
        </div>
      )}
      <div className="mt-1 flex items-center gap-2">
        {recipe.avg_rating !== null ? (
          <>
            <Stars value={recipe.avg_rating} size="text-lg" />
            <span className="text-sm text-[var(--dim)]">
              {recipe.avg_rating} from {recipe.review_count} cook{recipe.review_count === 1 ? "" : "s"}
            </span>
          </>
        ) : (
          <span className="text-sm text-[var(--dim)]">Not rated yet — be the first to cook it.</span>
        )}
      </div>
      {(translated?.description || recipe.description) && (
        <p className="mt-3 leading-relaxed">{translated?.description || recipe.description}</p>
      )}
      {(recipe.source_url || recipe.imported) && (
        <p className="mt-2 text-sm text-[var(--dim)]">
          Source:{" "}
          {recipe.source_url ? (
            <a href={recipe.source_url} target="_blank" rel="noreferrer" className="text-[var(--accent)] underline">
              {sourceLabel(recipe.source)}
            </a>
          ) : (
            sourceLabel(recipe.source)
          )}
        </p>
      )}

      {recipe.mine && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={btnGhost} onClick={() => go({ kind: "form", id: recipe.id })}>{t("Edit recipe")}</button>
          <button
            type="button"
            className={btnGhost}
            onClick={() => (confirmDelete ? deleteRecipe.mutate() : setConfirmDelete(true))}
          >
            {confirmDelete ? "Tap again to confirm delete" : "Delete recipe"}
          </button>
        </div>
      )}

      {!recipe.mine && (
        <div className="mt-4">
          {reportSent ? (
            <p className="text-sm text-[var(--accent2)]">Thanks — we'll take a look.</p>
          ) : showReport ? (
            <form
              className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
              onSubmit={(e) => {
                e.preventDefault();
                addReport.mutate();
              }}
            >
              <h3 className="font-display text-lg font-semibold">{t("Report this recipe")}</h3>
              <label className="mt-2 block">
                <span className="rr-label">What's wrong?</span>
                <select
                  aria-label="Report reason"
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className={inputCls}
                >
                  {REPORT_REASONS.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </label>
              <label className="mt-2 block">
                <span className="rr-label">What is wrong? (optional)</span>
                <textarea
                  maxLength={1000}
                  aria-label="What is wrong?"
                  value={reportNote}
                  onChange={(e) => setReportNote(e.target.value)}
                  rows={3}
                  placeholder="Tell us what you spotted…"
                  className={inputCls}
                />
              </label>
              {addReport.isError && (
                <p className="mt-2 text-sm text-[var(--accent)]">Couldn't send the report — try again.</p>
              )}
              <div className="mt-3 flex gap-2">
                <button type="submit" className={btnPrimary} disabled={addReport.isPending}>
                  Submit report
                </button>
                <button type="button" className={btnGhost} onClick={() => setShowReport(false)}>{t("Cancel")}</button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              className={btnGhost}
              onClick={() => (signedIn ? setShowReport(true) : go({ kind: "auth" }))}
            >{t("Report this recipe")}</button>
          )}
        </div>
      )}

      <section className="mt-6 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-semibold">{t("Ingredients")}</h2>
          <div className="flex items-center gap-2" aria-label="Adjust servings">
            <button
              type="button"
              aria-label="Fewer servings"
              className="h-9 w-9 rounded-full border border-[var(--border)] text-lg"
              onClick={() => setServings(Math.max(1, shownServings - 1))}
            >
              −
            </button>
            <span className="min-w-20 text-center text-sm font-medium">{shownServings} {t("servings")}</span>
            <button
              type="button"
              aria-label="More servings"
              className="h-9 w-9 rounded-full border border-[var(--border)] text-lg"
              onClick={() => setServings(Math.min(50, shownServings + 1))}
            >
              +
            </button>
          </div>
        </div>
        <ul className="mt-3 space-y-1.5">
          {recipe.ingredients.map((ing, i) => (
            <li key={i} className="border-b border-[var(--border)] pb-1.5 last:border-0">
              <label className="flex cursor-pointer items-baseline gap-2.5">
                <input
                  type="checkbox"
                  className="h-4 w-4 shrink-0 translate-y-0.5 accent-[var(--accent2)]"
                  checked={checked.has(i)}
                  onChange={() =>
                    setChecked((prev) => {
                      const next = new Set(prev);
                      if (next.has(i)) next.delete(i);
                      else next.add(i);
                      return next;
                    })
                  }
                />
                <span className={`min-w-24 font-medium ${checked.has(i) ? "text-[var(--dim)] line-through" : ""}`}>
                  {scaleMeasure(ing.measure, factor)}
                </span>
                <span className={checked.has(i) ? "text-[var(--dim)] line-through" : ""}>
                  {translated?.ingredient_names?.[i] || ing.name}
                </span>
              </label>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-[var(--dim)]">Tap an ingredient to check it off as you cook.</p>
      </section>

      {perServing && totals && (
        <section className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="font-display text-xl font-semibold">{t("Nutrition per serving")}</h2>
          <p className="text-sm text-[var(--dim)]">
            Estimated from USDA FoodData Central reference values for {perServing.matched} of {perServing.total}{" "}
            ingredients. Per-serving values stay the same when you change the serving count — only the ingredient
            amounts and the whole-recipe total below scale.
          </p>
          <div className="mt-3 grid grid-cols-4 gap-2 text-center">
            {[
              [`${perServing.kcal}`, "Calories"],
              [`${perServing.protein_g}g`, "Protein"],
              [`${perServing.carbs_g}g`, "Carbs"],
              [`${perServing.fat_g}g`, "Fat"],
            ].map(([v, label]) => (
              <div key={label} className="rounded-lg bg-[var(--space-surface-alt)] px-2 py-3">
                <div className="font-display text-lg font-bold">{v}</div>
                <div className="text-xs text-[var(--dim)]">{label}</div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-sm text-[var(--dim)]">
            Whole recipe at {shownServings} servings: <strong className="text-[var(--text)]">{totals.kcal} cal</strong>{" "}
            · {totals.protein_g}g protein · {totals.carbs_g}g carbs · {totals.fat_g}g fat
          </p>
        </section>
      )}

      <section className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-display text-xl font-semibold">{t("Method")}</h2>
        <ol className="mt-3 space-y-3 leading-relaxed">
          {(translated?.instructions || recipe.instructions)
            .split(/\r?\n+/)
            .filter((p) => p.trim())
            .map((p, i) => (
              <li key={i} className="flex gap-3">
                <span className="rr-step-num" aria-hidden>{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="pt-0.5">{p.trim()}</p>
                  {recipe.step_photo_urls?.[i] && (
                    <img src={recipe.step_photo_urls[i] as string} alt={`Step ${i + 1}`} className="mt-2 h-44 w-full rounded-lg object-cover" loading="lazy" />
                  )}
                </div>
              </li>
            ))}
        </ol>
      </section>

      {signedIn ? (
        <section className="mt-4 rounded-[var(--radius)] border border-[var(--accent2)] bg-[var(--surface)] p-4">
          <h2 className="font-display text-xl font-semibold">{t("Add to your meal plan")}</h2>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="rr-label">{t("Day")}</span>
            <input type="date" aria-label="Plan day" value={planDate} onChange={(e) => setPlanDate(e.target.value)} className={inputCls} />
          </label>
          <label className="block">
            <span className="rr-label">{t("Meal")}</span>
            <select aria-label="Plan meal" value={planMeal} onChange={(e) => setPlanMeal(e.target.value)} className={inputCls}>
              {["Breakfast", "Lunch", "Dinner", "Dessert", "Snack"].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <button type="button" className={btnPrimary} disabled={addPlan.isPending} onClick={() => addPlan.mutate()}>{t("Add to plan")}</button>
        </div>
        {planAdded && <p className="mt-2 text-sm text-[var(--accent2)]">Added — its ingredients are on your shopping list for that week.</p>}
        </section>
      ) : (
        <section className="mt-4 rounded-[var(--radius)] border border-[var(--accent2)] bg-[var(--surface)] p-4">
          <h2 className="font-display text-xl font-semibold">{t("Add to your meal plan")}</h2>
          <p className="mt-2 text-sm text-[var(--dim)]">Sign in to plan this meal and have its ingredients land on your shopping list.</p>
          <button type="button" className={`${btnPrimary} mt-3`} onClick={() => go({ kind: "auth" })}>
            Sign in — it's free
          </button>
        </section>
      )}

      <section className="mt-6">
        <h2 className="font-display text-xl font-semibold">{t("Cooks' reviews")}</h2>
        <div className="mt-3 space-y-3">
          {detail.data.reviews.length === 0 && (
            <p className="text-sm text-[var(--dim)]">No one has posted a cook yet. Yours could be the first photo on this recipe.</p>
          )}
          {detail.data.reviews.map((r) => (
            <div key={r.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
              <div className="flex items-center justify-between">
                <span className="font-medium">
                  {r.author_name}
                  <TesterTitleChip title={r.author_title} />
                </span>
                <Stars value={r.rating} />
              </div>
              {r.comment && <p className="mt-1 leading-relaxed">{r.comment}</p>}
              {r.photo_url && <img src={r.photo_url} alt={`Photo of ${recipe.title} by ${r.author_name}`} className="mt-2 h-44 w-full rounded-lg object-cover" />}
              <div className="mt-1 flex items-center justify-between">
                <span className="text-xs text-[var(--dim)]">{new Date(r.created_at).toLocaleDateString()}</span>
                {r.mine && (
                  <button type="button" className="text-sm text-[var(--accent)]" onClick={() => deleteReview.mutate(r.id)}>
                    Delete my review
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {signedIn ? (
          <form
            className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (rating > 0) addReview.mutate();
            }}
          >
          <h3 className="font-display text-lg font-semibold">{t("I made this")}</h3>
          <div className="mt-2">
            <StarPicker value={rating} onChange={setRating} />
          </div>
          <label className="mt-2 block">
            <span className="sr-only">Your feedback</span>
            <textarea
              maxLength={1000}
              aria-label="Your feedback"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={3}
              placeholder="How did it turn out? Tweaks, timing, what you'd change…"
              className={inputCls}
            />
          </label>
          <div className="mt-3">
            <PhotoPicker label="Photo of your dish" photo={reviewPhoto} onChange={setReviewPhoto} />
          </div>
          <button type="submit" className={`${btnPrimary} mt-3`} disabled={rating === 0 || addReview.isPending}>{t("Post review")}</button>
          {rating === 0 && <span className="ml-2 text-sm text-[var(--dim)]">Pick a star rating first.</span>}
          </form>
        ) : (
          <p className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">
            Sign in to share your cook — a star rating, a note, and a photo of how it turned out.{" "}
            <button type="button" className="font-medium text-[var(--accent)]" onClick={() => go({ kind: "auth" })}>
              Sign in — it's free
            </button>
          </p>
        )}
      </section>

      {(related.data?.recipes.filter((r) => r.id !== id).length ?? 0) > 0 && (
        <section className="no-print mt-8">
          <p className="rr-eyebrow">More {recipe.category.toLowerCase()} ideas</p>
          <h2 className="rr-section-title mb-4">{t("Related recipes")}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {related.data?.recipes
              .filter((r) => r.id !== id)
              .slice(0, 3)
              .map((r) => (
                <RecipeCardView key={r.id} recipe={r} onOpen={() => go({ kind: "recipe", id: r.id })} />
              ))}
          </div>
        </section>
      )}
    </article>
  );
}

// ---------- share a menu with a group ----------
// Pick a group, how much of the menu to share (one meal, a day, a week,
// a month, or the whole menu), and whether the shopping list travels
// with it (on by default). The shared list is a snapshot: each item
// carries the recipe and meal it is for.
function ShareMenuDialog({
  from,
  plans,
  initialScope,
  initialPlanId,
  onClose,
  onShared,
}: {
  from: string;
  plans: Plan[];
  initialScope: "meal" | "day" | "week" | "month" | "all";
  initialPlanId?: number | null;
  onClose: () => void;
  onShared: (groupId: number) => void;
}) {
  const queryClient = useQueryClient();
  const [scope, setScope] = useState<"meal" | "day" | "week" | "month" | "all">(initialScope);
  const [groupId, setGroupId] = useState<number>(0);
  const [planId, setPlanId] = useState<number | null>(initialPlanId ?? null);
  const [dayDate, setDayDate] = useState(from);
  const [weekDate, setWeekDate] = useState(from);
  const [monthValue, setMonthValue] = useState(from.slice(0, 7));
  const [includeShopping, setIncludeShopping] = useState(true);
  const [error, setError] = useState("");
  const [shared, setShared] = useState<{ groupId: number; itemCount: number } | null>(null);
  const myGroups = useQuery({ queryKey: ["my-groups"], queryFn: () => api.listMyGroups() });
  const groups = myGroups.data?.groups ?? [];

  const share = useMutation({
    mutationFn: () => {
      let scopeStart: string | null = null;
      let scopeEnd: string | null = null;
      let sharePlanId: number | null = null;
      if (scope === "meal") {
        const plan = plans.find((p) => p.id === planId);
        if (!plan) throw new Error("Pick a planned meal to share.");
        scopeStart = plan.plan_date;
        scopeEnd = plan.plan_date;
        sharePlanId = plan.id;
      } else if (scope === "day") {
        scopeStart = dayDate;
        scopeEnd = dayDate;
      } else if (scope === "week") {
        scopeStart = mondayOf(weekDate);
        scopeEnd = addDays(scopeStart, 6);
      } else if (scope === "month") {
        const [y, m] = monthValue.split("-").map(Number);
        scopeStart = `${monthValue}-01`;
        scopeEnd = fmtDate(new Date(y, (m ?? 1), 0));
      }
      return api.shareMenuWithGroup({
        group_id: groupId,
        scope,
        scope_start: scopeStart,
        scope_end: scopeEnd,
        plan_id: sharePlanId,
        include_shopping: includeShopping,
      });
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["group-shares"] });
      queryClient.invalidateQueries({ queryKey: ["group-list"] });
      setShared({ groupId, itemCount: result.item_count });
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Couldn't share the menu."),
  });

  return (
    <div className="fixed inset-0 z-20 flex items-start justify-center overflow-y-auto bg-black/50 p-4" role="dialog" aria-label="Share menu with a group">
      <div className="mt-10 w-full max-w-lg rounded-[var(--radius)] bg-[var(--surface)] p-5 shadow-lg">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold">Share menu with a group</h2>
          <button type="button" aria-label="Close" className="px-2 text-[var(--dim)]" onClick={onClose}>
            ✕
          </button>
        </div>
        {shared ? (
          <div className="mt-4">
            <p className="leading-relaxed">
              Shared! {shared.itemCount > 0 ? `${shared.itemCount} shopping items went with it — the group can check them off as they're bought.` : "No shopping items went with it."}
            </p>
            <button type="button" className={`${btnPrimary} mt-4`} onClick={() => onShared(shared.groupId)}>
              Open the group
            </button>
          </div>
        ) : groups.length === 0 ? (
          <p className="mt-4 text-sm leading-relaxed text-[var(--dim)]">
            You're not in any groups yet — create or join one from the Groups tab first, then share a menu
            with it.
          </p>
        ) : (
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setError("");
              if (!groupId) {
                setError("Pick a group first.");
                return;
              }
              share.mutate();
            }}
          >
            <label className="block">
              <span className="rr-label">Group</span>
              <select aria-label="Group to share with" value={groupId} onChange={(e) => setGroupId(Number(e.target.value))} className={inputCls}>
                <option value={0}>Choose a group…</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="rr-label">How much of the menu?</span>
              <select aria-label="Share scope" value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} className={inputCls}>
                <option value="meal">One meal</option>
                <option value="day">One day</option>
                <option value="week">One week</option>
                <option value="month">One month</option>
                <option value="all">The whole menu</option>
              </select>
            </label>
            {scope === "meal" && (
              <label className="block">
                <span className="rr-label">Which meal?</span>
                <select aria-label="Meal to share" value={planId ?? 0} onChange={(e) => setPlanId(Number(e.target.value) || null)} className={inputCls}>
                  <option value={0}>Choose a planned meal…</option>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {prettyDate(p.plan_date)} · {p.meal_label}: {p.recipe_title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {scope === "day" && (
              <label className="block">
                <span className="rr-label">Which day?</span>
                <input type="date" aria-label="Day to share" value={dayDate} onChange={(e) => setDayDate(e.target.value)} className={inputCls} />
              </label>
            )}
            {scope === "week" && (
              <label className="block">
                <span className="rr-label">Which week? (pick any day in it)</span>
                <input type="date" aria-label="Week to share" value={weekDate} onChange={(e) => setWeekDate(e.target.value)} className={inputCls} />
              </label>
            )}
            {scope === "month" && (
              <label className="block">
                <span className="rr-label">Which month?</span>
                <input type="month" aria-label="Month to share" value={monthValue} onChange={(e) => setMonthValue(e.target.value)} className={inputCls} />
              </label>
            )}
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={includeShopping}
                onChange={(e) => setIncludeShopping(e.target.checked)}
                className="h-5 w-5 accent-[#5f7161]"
              />
              Include the shopping list (each item labelled with its recipe and meal)
            </label>
            {error && <p className="text-sm text-[var(--accent)]">{error}</p>}
            <div className="flex gap-2">
              <button type="submit" className={btnPrimary} disabled={share.isPending}>
                {share.isPending ? "Sharing…" : "Share menu"}
              </button>
              <button type="button" className={btnGhost} onClick={onClose}>{t("Cancel")}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

// ---------- planner ----------
const MEAL_PRESETS = ["Breakfast", "Lunch", "Dinner", "Dessert", "Snack"];

function Planner({ go, signedIn }: { go: (v: View) => void; signedIn: boolean }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"week" | "month">("week");
  const [anchor, setAnchor] = useState(todayStr());
  const from = mode === "week" ? mondayOf(anchor) : `${anchor.slice(0, 7)}-01`;
  const to =
    mode === "week"
      ? addDays(from, 6)
      : fmtDate(new Date(parseDate(from).getFullYear(), parseDate(from).getMonth() + 1, 0));
  const plans = useQuery({
    queryKey: ["plans", from, to],
    queryFn: () => api.listPlans({ from, to }),
  });
  const allRecipes = useQuery({
    queryKey: ["recipes", "", "All"],
    queryFn: () => api.listRecipes({ query: "", category: "All" }),
  });
  const [addFor, setAddFor] = useState<string | null>(null);
  const [mealLabel, setMealLabel] = useState("Dinner");
  const [customMeal, setCustomMeal] = useState("");
  const [recipeId, setRecipeId] = useState<number>(0);
  const [servings, setServings] = useState(4);
  // Share dialog: "range" shares the week/month on screen, a plan id
  // shares one planned meal.
  const [shareFor, setShareFor] = useState<"range" | number | null>(null);

  const addPlan = useMutation({
    mutationFn: () =>
      api.addPlan({
        plan_date: addFor ?? todayStr(),
        meal_label: mealLabel === "Custom" ? customMeal.trim() || "Custom meal" : mealLabel,
        recipe_id: recipeId,
        servings,
      }),
    onSuccess: () => {
      setAddFor(null);
      queryClient.invalidateQueries({ queryKey: ["plans"] });
      queryClient.invalidateQueries({ queryKey: ["shopping"] });
    },
  });
  const removePlan = useMutation({
    mutationFn: (pid: number) => api.removePlan({ id: pid }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["plans"] });
      queryClient.invalidateQueries({ queryKey: ["shopping"] });
    },
  });

  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const byDay = useMemo(() => {
    const map = new Map<string, Plan[]>();
    for (const p of plans.data?.plans ?? []) {
      const list = map.get(p.plan_date) ?? [];
      list.push(p);
      map.set(p.plan_date, list);
    }
    return map;
  }, [plans.data]);
  const mealRank = (label: string) => {
    const i = MEAL_PRESETS.indexOf(label);
    return i === -1 ? MEAL_PRESETS.length : i;
  };

  if (!signedIn) return <AuthView onDone={() => go({ kind: "planner" })} />;

  return (
    <div>
      <p className="rr-eyebrow">{t("Your week, planned")}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="rr-section-title">{t("Menu planner")}</h1>
        <div className="flex gap-2">
          <div className="flex rounded-lg border border-[var(--border)]" role="group" aria-label="Planner range">
            {(["week", "month"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={`px-3 py-2 text-sm font-medium capitalize ${mode === m ? "bg-[var(--accent)] text-white" : "bg-[var(--surface)]"}`}
              >
                {m}
              </button>
            ))}
          </div>
          <button type="button" className={btnGhost} onClick={() => go({ kind: "print", mode, from, to })}>
            Print view
          </button>
          <button type="button" className={btnGhost} onClick={() => setShareFor("range")}>
            Share with a group
          </button>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <button type="button" className={btnGhost} aria-label="Previous period" onClick={() => setAnchor(addDays(anchor, mode === "week" ? -7 : -28))}>
          ←
        </button>
        <span className="text-sm font-medium">
          {mode === "week" ? `${prettyDate(from)} – ${prettyDate(to)}` : parseDate(from).toLocaleDateString(undefined, { month: "long", year: "numeric" })}
        </span>
        <button type="button" className={btnGhost} aria-label="Next period" onClick={() => setAnchor(addDays(anchor, mode === "week" ? 7 : 28))}>
          →
        </button>
        <button type="button" className="text-sm font-medium text-[var(--accent)]" onClick={() => setAnchor(todayStr())}>{t("Today")}</button>
      </div>

      <div className={`mt-4 grid gap-3 ${mode === "week" ? "md:grid-cols-2 xl:grid-cols-3" : "sm:grid-cols-2 lg:grid-cols-3"}`}>
        {days.map((day) => {
          const entries = [...(byDay.get(day) ?? [])].sort((a, b) => mealRank(a.meal_label) - mealRank(b.meal_label));
          const isToday = day === todayStr();
          return (
            <section
              key={day}
              className={`rr-card p-3 ${isToday ? "outline-2 outline-[var(--accent)]" : ""}`}
            >
              <h2 className="font-display text-base font-semibold">
                {prettyDate(day)}
                {isToday && <span className="ml-2 rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs font-medium text-white">{t("Today")}</span>}
              </h2>
              {entries.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">{t("Nothing planned.")}</p>}
              <ul className="mt-2 space-y-2">
                {entries.map((p) => (
                  <li key={p.id} className="flex items-center gap-2">
                    {p.image_url && <img src={p.image_url} alt="" className="h-9 w-9 rounded-md object-cover" />}
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => go({ kind: "recipe", id: p.recipe_id })}>
                      <span className="block text-xs font-semibold tracking-wide text-[var(--accent2)] uppercase">{p.meal_label}</span>
                      <span className="block truncate text-sm font-medium">{p.recipe_title}</span>
                    </button>
                    <span className="text-xs text-[var(--dim)]">×{p.servings}</span>
                    <button type="button" aria-label={`Share ${p.recipe_title} with a group`} className="px-1 text-xs font-medium text-[var(--accent)]" onClick={() => setShareFor(p.id)}>{t("Share")}</button>
                    <button type="button" aria-label={`Remove ${p.recipe_title} from ${prettyDate(day)}`} className="px-2 text-[var(--dim)]" onClick={() => removePlan.mutate(p.id)}>
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
              {addFor === day ? (
                <form
                  className="mt-3 space-y-2 border-t border-[var(--border)] pt-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (recipeId > 0) addPlan.mutate();
                  }}
                >
                  <label className="block">
                    <span className="rr-label">{t("Meal")}</span>
                    <select aria-label="Meal slot" value={mealLabel} onChange={(e) => setMealLabel(e.target.value)} className={inputCls}>
                      {[...MEAL_PRESETS, "Custom"].map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                  </label>
                  {mealLabel === "Custom" && (
                    <input maxLength={40} aria-label="Custom meal name" placeholder="Name this meal — e.g. Meal prep, Game night" value={customMeal} onChange={(e) => setCustomMeal(e.target.value)} className={inputCls} />
                  )}
                  <label className="block">
                    <span className="rr-label">{t("Recipe")}</span>
                    <select
                      aria-label="Recipe to plan"
                      value={recipeId}
                      onChange={(e) => {
                        const rid = Number(e.target.value);
                        setRecipeId(rid);
                        const r = allRecipes.data?.recipes.find((x) => x.id === rid);
                        if (r) setServings(r.servings);
                      }}
                      className={inputCls}
                    >
                      <option value={0}>Choose a recipe…</option>
                      {allRecipes.data?.recipes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="rr-label">{t("Servings")}</span>
                    <input min={1} max={50} type="number" aria-label="Planned servings" value={servings} onChange={(e) => setServings(Number(e.target.value))} className={inputCls} />
                  </label>
                  <div className="flex gap-2">
                    <button type="submit" className={btnPrimary} disabled={recipeId === 0 || addPlan.isPending}>{t("Add")}</button>
                    <button type="button" className={btnGhost} onClick={() => setAddFor(null)}>{t("Cancel")}</button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  className="mt-3 w-full rounded-lg border border-dashed border-[var(--border)] py-2 text-sm font-medium text-[var(--accent)]"
                  onClick={() => {
                    setAddFor(day);
                    setRecipeId(0);
                  }}
                >
                  + Add a meal
                </button>
              )}
            </section>
          );
        })}
      </div>
      {shareFor !== null && (
        <ShareMenuDialog
          from={from}
          plans={plans.data?.plans ?? []}
          initialScope={shareFor === "range" ? mode : "meal"}
          initialPlanId={shareFor === "range" ? null : shareFor}
          onClose={() => setShareFor(null)}
          onShared={(groupId) => {
            setShareFor(null);
            go({ kind: "group", id: groupId });
          }}
        />
      )}
    </div>
  );
}

function PrintView({ mode, from, to, go }: { mode: "week" | "month"; from: string; to: string; go: (v: View) => void }) {
  const plans = useQuery({ queryKey: ["plans", from, to], queryFn: () => api.listPlans({ from, to }) });
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const byDay = new Map<string, Plan[]>();
  for (const p of plans.data?.plans ?? []) {
    const list = byDay.get(p.plan_date) ?? [];
    list.push(p);
    byDay.set(p.plan_date, list);
  }
  return (
    <div className="mx-auto max-w-2xl">
      <div className="no-print mb-4 flex items-center justify-between">
        <button type="button" className="text-sm font-medium text-[var(--accent)]" onClick={() => go({ kind: "planner" })}>
          ← Back to planner
        </button>
        <span className="text-sm text-[var(--dim)]">Print this page from your browser or device to take it to the kitchen.</span>
      </div>
      <h1 className="font-display text-2xl font-bold">
        Recipe Rally · {mode === "week" ? "Weekly" : "Monthly"} menu · {prettyDate(from)} – {prettyDate(to)}
      </h1>
      {days.map((day) => {
        const entries = byDay.get(day) ?? [];
        if (entries.length === 0 && mode === "month") return null;
        return (
          <section key={day} className="mt-4 border-b border-[var(--border)] pb-3">
            <h2 className="font-display text-lg font-semibold">{prettyDateLong(day)}</h2>
            {entries.length === 0 ? (
              <p className="text-sm text-[var(--dim)]">{t("Nothing planned.")}</p>
            ) : (
              <ul className="mt-1 space-y-1">
                {entries.map((p) => (
                  <li key={p.id} className="text-base">
                    <strong>{p.meal_label}:</strong> {p.recipe_title} <span className="text-[var(--dim)]">({p.servings} servings)</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

// ---------- shopping ----------
const STORES = ["Safeway", "Walmart", "Fred Meyer (Kroger)", "Another local store"];

function Shopping({ signedIn }: { signedIn: boolean }) {
  const queryClient = useQueryClient();
  const [range, setRange] = useState<"this" | "next" | "custom">("this");
  const [customFrom, setCustomFrom] = useState(todayStr());
  const [customTo, setCustomTo] = useState(addDays(todayStr(), 6));
  const [store, setStore] = useState(STORES[0] as string);
  const [newItem, setNewItem] = useState("");
  const [newItemError, setNewItemError] = useState("");
  const thisMonday = mondayOf(todayStr());
  const from = range === "this" ? thisMonday : range === "next" ? addDays(thisMonday, 7) : customFrom;
  const to = range === "this" ? addDays(thisMonday, 6) : range === "next" ? addDays(thisMonday, 13) : customTo;

  const list = useQuery({
    queryKey: ["shopping", from, to],
    queryFn: () => api.getShoppingList({ from, to }),
  });
  const toggle = useMutation({
    mutationFn: (args: { itemName: string; checked: boolean }) =>
      api.toggleShoppingItem({ range_start: from, item_name: args.itemName, checked: args.checked }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["shopping", from, to] }),
  });
  const addCustom = useMutation({
    mutationFn: () => api.addCustomShoppingItem({ range_start: from, name: newItem.trim() }),
    onSuccess: () => {
      setNewItem("");
      queryClient.invalidateQueries({ queryKey: ["shopping", from, to] });
    },
  });
  const removeCustom = useMutation({
    mutationFn: (cid: number) => api.removeCustomShoppingItem({ id: cid }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["shopping", from, to] }),
  });

  const data: ShoppingData | undefined = list.data;

  if (!signedIn) return <AuthView onDone={() => {}} />;

  return (
    <div>
      <p className="rr-eyebrow">{t("From your menu to the store")}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="rr-section-title">{t("Shopping list")}</h1>
        <div className="no-print flex gap-2">
          <button type="button" className={btnGhost} onClick={() => window.print()}>{t("Print list")}</button>
          <button
            type="button"
            className={btnGhost}
            onClick={async () => {
              const text = (data?.sections ?? [])
                .map((sec) => `${sec.section}\n${sec.items.map((i) => `- ${i.name}${i.detail ? ` (${i.detail})` : ""}`).join("\n")}`)
                .join("\n\n");
              try {
                if (navigator.share) await navigator.share({ title: "Recipe Rally shopping list", text });
                else await navigator.clipboard.writeText(text);
              } catch {
                // sharing cancelled
              }
            }}
          >{t("Share list")}</button>
        </div>
      </div>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Built automatically from the meals in your plan — plan more meals and the list grows with them.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <div className="flex rounded-lg border border-[var(--border)]" role="group" aria-label="Shopping range">
          {(
            [
              ["this", "This week"],
              ["next", "Next week"],
              ["custom", "Pick days"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={range === key}
              onClick={() => setRange(key)}
              className={`px-3 py-2 text-sm font-medium ${range === key ? "bg-[var(--accent2)] text-white" : "bg-[var(--surface)]"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {range === "custom" && (
          <>
            <label className="block">
              <span className="rr-label">From</span>
              <input type="date" aria-label="Shop from date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className={inputCls} />
            </label>
            <label className="block">
              <span className="rr-label">To</span>
              <input type="date" aria-label="Shop to date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className={inputCls} />
            </label>
          </>
        )}
        <label className="block">
          <span className="rr-label">Shopping at</span>
          <select aria-label="Store" value={store} onChange={(e) => setStore(e.target.value)} className={inputCls}>
            {STORES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>
      <p className="mt-2 text-sm text-[var(--dim)]">
        {prettyDate(from)} – {prettyDate(to)} at {store}. Prices are general estimates — {store} doesn't publish live
        prices to this app yet — and items are grouped by store section to walk the aisles in order.
      </p>

      {list.isPending && <p className="mt-4 text-[var(--dim)]">{t("Building your list…")}</p>}
      {data && data.item_count === 0 && (
        <div className="mt-6 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5 text-center">
          <p className="font-display text-lg font-semibold">{t("Nothing to buy yet")}</p>
          <p className="mt-1 text-sm text-[var(--dim)]">Plan some meals for these days and their ingredients land here automatically — or add an item below.</p>
        </div>
      )}
      {data && data.item_count > 0 && (
        <>
          <p className="mt-4 font-display text-lg font-semibold">
            {data.item_count} items · estimated total ${data.total_est.toFixed(2)}
          </p>
          <p className="text-sm text-[var(--dim)]" aria-live="polite">
            {data.sections.flatMap((s) => s.items).filter((i) => i.checked).length} of {data.item_count} in the cart
          </p>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--space-surface-alt)]" aria-hidden>
            <div
              className="h-full rounded-full bg-[var(--accent2)] transition-all"
              style={{
                width: `${Math.round((data.sections.flatMap((s) => s.items).filter((i) => i.checked).length / Math.max(1, data.item_count)) * 100)}%`,
              }}
            />
          </div>
        </>
      )}
      {data?.sections.map((section) => (
        <section key={section.section} className="mt-4">
          <h2 className="font-display text-base font-semibold text-[var(--accent2)]">{section.section}</h2>
          <ul className="rr-card mt-2 divide-y divide-[var(--border)]">
            {section.items.map((item) => (
              <li key={`${section.section}-${item.name}-${item.custom_id ?? "auto"}`} className="flex items-start gap-3 px-3 py-2.5">
                <input
                  type="checkbox"
                  aria-label={`Got ${item.name}`}
                  checked={item.checked}
                  onChange={(e) =>
                    toggle.mutate({
                      itemName: item.custom_id !== null ? `custom:${item.custom_id}` : item.name,
                      checked: e.target.checked,
                    })
                  }
                  className="mt-1 h-5 w-5 shrink-0 accent-[#5f7161]"
                />
                <div className="min-w-0 flex-1">
                  <span className={`font-medium ${item.checked ? "text-[var(--dim)] line-through" : ""}`}>{item.name}</span>
                  <span className="block truncate text-sm text-[var(--dim)]">{item.detail}</span>
                </div>
                <span className="text-sm text-[var(--dim)]">~${item.est_price.toFixed(2)}</span>
                {item.custom_id !== null && (
                  <button type="button" aria-label={`Remove ${item.name}`} className="px-1 text-[var(--dim)]" onClick={() => removeCustom.mutate(item.custom_id as number)}>
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}

      <form
        className="mt-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!newItem.trim()) {
            setNewItemError("Type the item you want to add first.");
            return;
          }
          setNewItemError("");
          addCustom.mutate();
        }}
      >
        <div className="flex gap-2">
          <input maxLength={80} aria-label="Add an item to the list" placeholder="Add an item — e.g. Paper towels" value={newItem} onChange={(e) => setNewItem(e.target.value)} className={inputCls} />
          <button type="submit" className={btnPrimary} disabled={addCustom.isPending}>{t("Add")}</button>
        </div>
        {newItemError && <p className="mt-1 text-sm text-[var(--accent)]">{newItemError}</p>}
      </form>
    </div>
  );
}

// ---------- feed ----------
// Home wall: "Following" shows posts from cooks you follow plus posts
// from the groups you're in; "Everyone" is the most recent of
// everything, so you can find new cooks and groups to follow.
function Feed({ go, signedIn }: { go: (v: View) => void; signedIn: boolean }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"following" | "everyone">(signedIn ? "following" : "everyone");
  const posts = useQuery({
    queryKey: ["feed-posts", mode],
    queryFn: () => api.listFeedPosts({ mode, limit: 50 }),
  });
  const allRecipes = useQuery({ queryKey: ["recipes", "", "All"], queryFn: () => api.listRecipes({ query: "", category: "All" }) });
  const [body, setBody] = useState("");
  const [bodyError, setBodyError] = useState("");
  const [recipeId, setRecipeId] = useState<number | null>(null);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const create = useMutation({
    mutationFn: () =>
      api.createPost({ body: body.trim(), recipe_id: recipeId, ...(photo ? { photo } : {}) }),
    onSuccess: () => {
      setBody("");
      setRecipeId(null);
      setPhoto(null);
      queryClient.invalidateQueries({ queryKey: ["posts"] });
      queryClient.invalidateQueries({ queryKey: ["feed-posts"] });
    },
  });
  const remove = useMutation({
    mutationFn: (pid: number) => api.deletePost({ id: pid }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["posts"] });
      queryClient.invalidateQueries({ queryKey: ["feed-posts"] });
    },
  });

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="font-display text-2xl font-bold">Community table</h1>
      <div className="mt-3 flex rounded-lg border border-[var(--border)]" role="group" aria-label="Feed filter">
        {(["following", "everyone"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={`flex-1 px-3 py-2 text-sm font-medium capitalize ${mode === m ? "bg-[var(--accent)] text-white" : "bg-[var(--surface)]"}`}
          >
            {m === "following" ? "Following" : "Everyone"}
          </button>
        ))}
      </div>
      <p className="mt-2 text-sm text-[var(--dim)]">
        {mode === "following"
          ? "Posts from cooks you follow and groups you're in — your home wall."
          : "The most recent of everything — browse here to find new cooks and groups to follow."}
      </p>
      {signedIn ? (
        <form
          className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!body.trim()) {
              setBodyError("Write something to share first.");
              return;
            }
            setBodyError("");
            create.mutate();
          }}
        >
        <label className="block">
          <span className="sr-only">Share something with the community</span>
          <textarea maxLength={1000} aria-label="New post" rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What are you cooking? A win, a flop, a question for other cooks…" className={inputCls} />
        </label>
        {bodyError && <p className="mt-1 text-sm text-[var(--accent)]">{bodyError}</p>}
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="rr-label">About a recipe (optional)</span>
            <select aria-label="Post recipe" value={recipeId ?? ""} onChange={(e) => setRecipeId(e.target.value ? Number(e.target.value) : null)} className={inputCls}>
              <option value="">No recipe</option>
              {allRecipes.data?.recipes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
          </label>
          <PhotoPicker label="Post photo" photo={photo} onChange={setPhoto} />
        </div>
        <button type="submit" className={`${btnPrimary} mt-3`} disabled={create.isPending}>
          Post
        </button>
        </form>
      ) : (
        <p className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">
          Pull up a chair — sign in to share what you're cooking with the community.{" "}
          <button type="button" className="font-medium text-[var(--accent)]" onClick={() => go({ kind: "auth" })}>
            Sign in — it's free
          </button>
        </p>
      )}

      <div className="mt-4 space-y-3">
        {posts.isPending && <p className="text-[var(--dim)]">Loading the table talk…</p>}
        {mode === "following" && posts.data && !posts.data.available && (
          <p className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">
            Following isn't set up yet — the database update still needs to run. Until then this wall shows
            the same posts as Everyone.
          </p>
        )}
        {posts.data?.posts.length === 0 && (
          <p className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">
            {mode === "following"
              ? "Nothing here yet — follow some cooks or join a group, and their posts will show up on this wall. Switch to Everyone to find people to follow."
              : "No posts yet. Share your first cook, a photo from tonight's dinner, or a question."}
          </p>
        )}
        {posts.data?.posts.map((p: Post) => (
          <article key={p.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-medium">
                <button type="button" className="hover:text-[var(--accent)]" onClick={() => go({ kind: "cook", userId: p.author_key })}>
                  {p.author_name}
                </button>
                <TesterTitleChip title={p.author_title} />
                {p.group_name && (
                  <span className="ml-2 rounded-full bg-[var(--space-surface-alt)] px-2 py-0.5 text-xs font-medium text-[var(--dim)]">
                    in {p.group_name}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-xs text-[var(--dim)]">{new Date(p.created_at).toLocaleDateString()}</span>
            </div>
            <p className="mt-1 leading-relaxed">{p.body}</p>
            {p.photo_url && <img src={p.photo_url} alt="Post photo" className="mt-2 h-56 w-full rounded-lg object-cover" />}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              {p.recipe_id !== null && p.recipe_title ? (
                <button type="button" className="text-sm font-medium text-[var(--accent)]" onClick={() => go({ kind: "recipe", id: p.recipe_id as number })}>
                  🍳 {p.recipe_title}
                </button>
              ) : (
                <span />
              )}
              <span className="flex items-center gap-2">
                {!p.mine && signedIn && <FollowButton userId={p.author_key} />}
                {p.mine && (
                  <button type="button" className="text-sm text-[var(--dim)]" onClick={() => remove.mutate(p.id)}>{t("Delete")}</button>
                )}
              </span>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

// ---------- profile ----------
function ProfileView({ go, pro, setPro, proPreview, setProPreview, signedIn }: { go: (v: View) => void; pro: boolean; setPro: (v: boolean) => void; proPreview: boolean; setProPreview: (v: boolean) => void; signedIn: boolean }) {
  const queryClient = useQueryClient();
  const profile = useQuery({ queryKey: ["profile"], queryFn: () => api.getProfile() });
  const myRecipes = useQuery({ queryKey: ["recipes", "", "All"], queryFn: () => api.listRecipes({ query: "", category: "All" }) });
  const [billingBusy, setBillingBusy] = useState(false);
  const [billingMsg, setBillingMsg] = useState("");
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState("");
  const [location, setLocation] = useState("");
  const [bio, setBio] = useState("");
  const [avatar, setAvatar] = useState<Photo | null>(null);
  const [cover, setCover] = useState<Photo | null>(null);
  const save = useMutation({
    mutationFn: () =>
      api.updateProfile({
        display_name: name,
        location,
        bio,
        ...(avatar ? { avatar } : {}),
        ...(cover ? { cover } : {}),
      }),
    onSuccess: () => {
      setEditing(false);
      setAvatar(null);
      setCover(null);
      queryClient.invalidateQueries({ queryKey: ["profile"] });
    },
  });
  // The review queue is owner-only: the session hook only carries the user
  // id, so fetch the signed-in email here to check it against the owner.
  const ownerEmail = useQuery({
    queryKey: ["session-email"],
    queryFn: async () => {
      const { data } = await supabase.auth.getUser();
      return data.user?.email ?? null;
    },
  });
  const isOwner = ownerEmail.data === "jdkillion0975@gmail.com";
  const reports = useQuery({
    queryKey: ["reports"],
    queryFn: () => api.listReports(),
    enabled: isOwner,
  });
  const setReportStatus = useMutation({
    mutationFn: (args: { id: number; status: "reviewed" | "resolved" }) => api.setReportStatus(args),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["reports"] }),
  });
  const testerRequests = useQuery({
    queryKey: ["tester-requests"],
    queryFn: () => api.listTesterRequests(),
    enabled: isOwner,
  });
  const testers = useQuery({
    queryKey: ["testers"],
    queryFn: () => api.listTesters(),
    enabled: isOwner,
  });
  const approveTester = useMutation({
    mutationFn: (args: { id: number; user_id: string }) => api.approveTesterRequest(args),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tester-requests"] });
      queryClient.invalidateQueries({ queryKey: ["testers"] });
    },
  });
  const declineTester = useMutation({
    mutationFn: (args: { id: number }) => api.declineTesterRequest(args),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["tester-requests"] }),
  });
  const testerStatus = useQuery({
    queryKey: ["tester-status"],
    queryFn: () => api.getMyTesterStatus(),
    enabled: signedIn,
  });
  const [profileTab, setProfileTab] = useState<"recipes" | "favorites" | "blog" | "activity" | "groups">("recipes");
  const myPosts = useQuery({
    queryKey: ["my-posts", profile.data?.key],
    queryFn: () => api.listUserPosts({ user_id: profile.data?.key as string }),
    enabled: signedIn && Boolean(profile.data?.key),
  });
  const myGroups = useQuery({
    queryKey: ["my-groups"],
    queryFn: () => api.listMyGroups(),
    enabled: signedIn,
  });
  const followCounts = useQuery({
    queryKey: ["my-follow-counts"],
    queryFn: () => api.getMyFollowCounts(),
    enabled: signedIn,
  });
  const [testerSearch, setTesterSearch] = useState("");
  const profileSearch = useQuery({
    queryKey: ["profile-search", testerSearch],
    queryFn: () => api.searchProfiles({ query: testerSearch }),
    enabled: isOwner && testerSearch.trim().length > 0,
  });
  const grantTester = useMutation({
    mutationFn: (args: { user_id: string }) => api.grantTester(args),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["testers"] });
      setTesterSearch("");
    },
  });
  const p: Profile | undefined = profile.data;
  if (!signedIn) return <AuthView onDone={() => go({ kind: "profile" })} />;
  if (profile.isPending) return <p className="text-[var(--dim)]">{t("Loading your profile…")}</p>;
  if (!p) return <p className="text-[var(--accent)]">Profile couldn't be loaded.</p>;
  const mine = (myRecipes.data?.recipes ?? []).filter((r) => r.mine);
  const joined = new Date(`${p.joined_date}T00:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const reportList = reports.data?.reports ?? [];

  // Native Android only: buy Pro through Google Play Billing, or restore a
  // purchase made on another device. On the web these buttons never render.
  const handleBuyPro = async () => {
    setBillingBusy(true);
    setBillingMsg("");
    const outcome = await purchasePro();
    if (outcome === "purchased") {
      savePro(true);
      setPro(true);
      await removeBannerAd();
      await logAppEvent("purchase_pro", { price_usd: 30 });
      setBillingMsg("Welcome to Pro — ads are off for good. Thank you!");
    } else if (outcome === "cancelled") {
      setBillingMsg("No worries — you can get Pro any time from here.");
    } else if (outcome === "unavailable") {
      setBillingMsg("In-app purchases aren't available in the browser — get Pro in the Android app.");
    } else {
      setBillingMsg("That didn't go through. Check the Play Store listing is set up, then try again.");
    }
    setBillingBusy(false);
  };
  const handleRestorePro = async () => {
    setBillingBusy(true);
    setBillingMsg("");
    const owned = await restorePro();
    if (owned) {
      savePro(true);
      setPro(true);
      await removeBannerAd();
      setBillingMsg("Pro restored — welcome back!");
    } else {
      setBillingMsg("No Pro purchase found on this Google account.");
    }
    setBillingBusy(false);
  };

  return (
    <div className="mx-auto max-w-3xl">
      {isOwner && (
        <section className="mb-6 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="font-display text-xl font-semibold">Tester requests</h2>
          {testerRequests.isPending ? (
            <p className="mt-2 text-sm text-[var(--dim)]">Loading requests…</p>
          ) : (testerRequests.data?.requests ?? []).length === 0 ? (
            <p className="mt-2 text-sm text-[var(--dim)]">No one waiting — nothing to approve.</p>
          ) : (
            <div className="mt-3 space-y-3">
              {(testerRequests.data?.requests ?? []).map((r) => (
                <div key={r.id} className="rounded-lg border border-[var(--border)] p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex-1 font-medium">{r.full_name || r.requester_name}</span>
                    <span className="text-xs text-[var(--dim)]">{new Date(r.created_at).toLocaleDateString()}</span>
                  </div>
                  <p className="mt-1 text-sm text-[var(--dim)]">
                    @{r.requester_name}
                    {r.email ? ` · ${r.email}` : ""}
                    {r.discord_username ? ` · Discord: ${r.discord_username}` : ""}
                  </p>
                  {r.reason && <p className="mt-1 text-sm leading-relaxed">{r.reason}</p>}
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      className={btnPrimary}
                      disabled={approveTester.isPending}
                      onClick={() => approveTester.mutate({ id: r.id, user_id: r.user_id })}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className={btnGhost}
                      disabled={declineTester.isPending}
                      onClick={() => declineTester.mutate({ id: r.id })}
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <h3 className="font-display mt-5 text-base font-semibold">Testers ({(testers.data?.testers ?? []).length})</h3>
          {testers.isPending ? (
            <p className="mt-2 text-sm text-[var(--dim)]">Loading testers…</p>
          ) : (testers.data?.testers ?? []).length === 0 ? (
            <p className="mt-2 text-sm text-[var(--dim)]">No testers yet.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {(testers.data?.testers ?? []).map((t) => (
                <TesterRow key={t.user_id} t={t} />
              ))}
            </ul>
          )}
          <h3 className="font-display mt-5 text-base font-semibold">Add a tester directly</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">Find a cook by username and make them a tester — no application needed.</p>
          <input
            value={testerSearch}
            onChange={(e) => setTesterSearch(e.target.value)}
            placeholder="Search by username…"
            className={`${inputCls} mt-2`}
            aria-label="Search cooks by username"
          />
          {profileSearch.data && profileSearch.data.profiles.length > 0 && (
            <ul className="mt-2 space-y-2">
              {profileSearch.data.profiles.map((p) => {
                const alreadyTester = (testers.data?.testers ?? []).some((x) => x.user_id === p.id);
                return (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] p-3"
                  >
                    <span className="flex-1 font-medium">{p.display_name}</span>
                    {alreadyTester ? (
                      <span className="text-sm text-[var(--accent)]">Already a tester ✓</span>
                    ) : (
                      <button
                        type="button"
                        className={btnPrimary}
                        disabled={grantTester.isPending}
                        onClick={() => grantTester.mutate({ user_id: p.id })}
                      >
                        Make tester
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
      {isOwner && (
        <section className="mb-6 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="font-display text-xl font-semibold">Reports to review</h2>
          {reports.isPending ? (
            <p className="mt-2 text-sm text-[var(--dim)]">Loading reports…</p>
          ) : reportList.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--dim)]">No reports — nothing to review.</p>
          ) : (
            <div className="mt-3 space-y-3">
              {reportList.map((r) => (
                <div key={r.id} className="rounded-lg border border-[var(--border)] p-3">
                  <button
                    type="button"
                    className="font-medium text-[var(--accent)]"
                    onClick={() => go({ kind: "recipe", id: r.recipe_id })}
                  >
                    {r.recipe_title}
                  </button>
                  <p className="mt-1 text-sm text-[var(--dim)]">
                    Reported by {r.reporter_name} · {r.reason} · {new Date(r.created_at).toLocaleDateString()}
                  </p>
                  {r.note && <p className="mt-1 text-sm leading-relaxed">{r.note}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-[var(--dim)]">Status: {r.status}</span>
                    {r.status === "open" && (
                      <>
                        <button
                          type="button"
                          className={btnGhost}
                          disabled={setReportStatus.isPending}
                          onClick={() => setReportStatus.mutate({ id: r.id, status: "reviewed" })}
                        >
                          Mark reviewed
                        </button>
                        <button
                          type="button"
                          className={btnGhost}
                          disabled={setReportStatus.isPending}
                          onClick={() => setReportStatus.mutate({ id: r.id, status: "resolved" })}
                        >
                          Resolve
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      <div className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
        <div className="h-36 bg-[var(--accent2)] sm:h-44">
          {p.cover_url && <img src={p.cover_url} alt="Profile cover" className="h-full w-full object-cover" />}
        </div>
        <div className="px-4 pb-4">
          <div className="-mt-10 flex items-end gap-3">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border-4 border-[var(--surface)] bg-[var(--space-surface-alt)] font-display text-2xl font-bold">
              {p.avatar_url ? <img src={p.avatar_url} alt={`${p.display_name} profile photo`} className="h-full w-full object-cover" /> : p.display_name.slice(0, 1)}
            </div>
            <div className="min-w-0 flex-1 pb-1">
              <h1 className="font-display truncate text-2xl font-bold">
                {p.display_name}
                <TesterTitleChip title={testerStatus.data?.title ?? null} />
              </h1>
              <p className="text-sm text-[var(--dim)]">
                Joined {joined}
                {p.location ? ` · ${p.location}` : ""}
              </p>
            </div>
            <button
              type="button"
              className={btnGhost}
              onClick={() => {
                setName(p.display_name);
                setLocation(p.location);
                setBio(p.bio);
                setEditing(!editing);
              }}
            >
              {editing ? "Close" : "Edit profile"}
            </button>
          </div>
          {p.bio && <p className="mt-3 leading-relaxed">{p.bio}</p>}
          <div className="mt-4 grid grid-cols-4 gap-2 text-center">
            {[
              [p.recipe_count, "Recipes added"],
              [p.review_count, "Cooks reviewed"],
              [p.planned_count, "Meals planned"],
              [p.post_count, "Posts"],
            ].map(([n, label]) => (
              <div key={label as string} className="rounded-lg bg-[var(--space-surface-alt)] px-1 py-2.5">
                <div className="font-display text-xl font-bold">{n}</div>
                <div className="text-xs text-[var(--dim)]">{label}</div>
              </div>
            ))}
          </div>
          {followCounts.data?.available && (
            <p className="mt-3 text-center text-sm text-[var(--dim)]">
              {followCounts.data.followers} follower{followCounts.data.followers === 1 ? "" : "s"} ·{" "}
              {followCounts.data.following} following
            </p>
          )}
          {editing && (
            <form
              className="mt-4 space-y-3 border-t border-[var(--border)] pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!name.trim()) {
                  setNameError("Your profile needs a display name.");
                  return;
                }
                setNameError("");
                save.mutate();
              }}
            >
              <label className="block">
                <span className="rr-label">{t("Display name")}</span>
                <input maxLength={80} aria-label="Display name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
                {nameError && <span className="mt-1 block text-sm text-[var(--accent)]">{nameError}</span>}
              </label>
              <label className="block">
                <span className="rr-label">{t("Location")}</span>
                <input maxLength={80} aria-label="Location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Yakima, WA" className={inputCls} />
              </label>
              <label className="block">
                <span className="rr-label">{t("Bio")}</span>
                <textarea maxLength={500} aria-label="Bio" rows={3} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Tell other cooks about yourself…" className={inputCls} />
              </label>
              <PhotoPicker label="Profile photo" photo={avatar} onChange={setAvatar} />
              <PhotoPicker label="Cover photo (wallpaper)" photo={cover} onChange={setCover} />
              <div className="block">
                <span className="rr-label">{t("Language")}</span>
                <LanguagePicker signedIn={signedIn} />
              </div>
              <button type="submit" className={btnPrimary} disabled={save.isPending}>{t("Save profile")}</button>
            </form>
          )}
        </div>
      </div>

      <section className="mt-6 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-display text-xl font-semibold">Achievements</h2>
        <div className="mt-3 flex flex-wrap gap-3">
          {(testerStatus.data?.isTester === true || isOwner) && (
            <div className="flex items-center gap-3 rounded-lg border border-amber-500/60 bg-amber-50 p-3">
              <img src="/logo.webp" alt="Recipe Rally Tester badge" className="h-12 w-12 shrink-0 rounded-full border-2 border-amber-500 object-cover" />
              <div>
                <p className="font-semibold">
                  Recipe Rally Tester
                  <TesterTitleChip title={testerStatus.data?.title ?? null} />
                </p>
                <p className="text-sm text-[var(--dim)]">Helped test the app before launch.</p>
              </div>
            </div>
          )}
          {(pro || proPreview) && (
            <div className="flex items-center gap-3 rounded-lg border border-amber-500/60 bg-amber-50 p-3">
              <img src="/logo.webp" alt="Founding Member badge" className="h-12 w-12 shrink-0 rounded-full border-2 border-amber-500 object-cover" />
              <div>
                <p className="font-semibold">Founding Member</p>
                <p className="text-sm text-[var(--dim)]">One of the first to back Recipe Rally Pro for life.</p>
              </div>
            </div>
          )}
          {testerStatus.data?.isTester !== true && !isOwner && !pro && !proPreview && (
            <p className="text-sm text-[var(--dim)]">
              No achievements yet.{" "}
              <button type="button" className="font-medium text-[var(--accent)]" onClick={() => go({ kind: "testers" })}>
                Become a tester
              </button>{" "}
              to earn your first badge.
            </p>
          )}
        </div>
      </section>

      <div className="rr-tabs mt-6" role="tablist" aria-label="Profile sections">
        {(
          [
            ["recipes", `${t("Recipes")} (${mine.length})`],
            ["favorites", t("Favorites")],
            ["blog", t("Blog posts")],
            ["activity", `${t("Activity")} (${p.post_count})`],
            ["groups", t("Groups")],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={profileTab === key}
            className={`rr-tab ${profileTab === key ? "rr-tab-active" : ""}`}
            onClick={() => setProfileTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {profileTab === "recipes" &&
        (mine.length === 0 ? (
          <p className="mt-4 text-sm text-[var(--dim)]">
            You haven't added a recipe yet.{" "}
            <button type="button" className="font-medium text-[var(--accent)]" onClick={() => go({ kind: "form", id: null })}>
              Add your first one
            </button>
            .
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {mine.map((r) => (
              <RecipeCardView key={r.id} recipe={r} onOpen={() => go({ kind: "recipe", id: r.id })} />
            ))}
          </div>
        ))}
      {profileTab === "favorites" && <FavoritesTab go={go} />}
      {profileTab === "blog" && <BlogTab userId={p.key} mine go={go} signedIn={signedIn} />}
      {profileTab === "activity" && (
        <div className="mt-4 space-y-3">
          {myPosts.isPending && <p className="text-[var(--dim)]">Loading your posts…</p>}
          {myPosts.data?.posts.length === 0 && (
            <p className="text-sm text-[var(--dim)]">
              No posts yet.{" "}
              <button type="button" className="font-medium text-[var(--accent)]" onClick={() => go({ kind: "feed" })}>
                Share what you're cooking
              </button>
              .
            </p>
          )}
          {myPosts.data?.posts.map((post) => (
            <article key={post.id} className="rr-card p-4">
              <p className="text-xs text-[var(--dim)]">
                {new Date(post.created_at).toLocaleDateString()}
                {post.group_name ? ` · in ${post.group_name}` : ""}
              </p>
              <p className="mt-1 leading-relaxed">{post.body}</p>
              {post.photo_url && <img src={post.photo_url} alt="Post photo" className="mt-2 h-56 w-full rounded-lg object-cover" />}
              {post.recipe_id !== null && post.recipe_title && (
                <button type="button" className="mt-2 text-sm font-medium text-[var(--accent)]" onClick={() => go({ kind: "recipe", id: post.recipe_id as number })}>
                  🍳 {post.recipe_title}
                </button>
              )}
            </article>
          ))}
        </div>
      )}
      {profileTab === "groups" && (
        <div className="mt-4 space-y-3">
          {myGroups.isPending && <p className="text-[var(--dim)]">Loading your groups…</p>}
          {myGroups.data?.groups.length === 0 && (
            <p className="text-sm text-[var(--dim)]">
              You're not in any groups yet.{" "}
              <button type="button" className="font-medium text-[var(--accent)]" onClick={() => go({ kind: "groups" })}>
                Find or start a group
              </button>
              .
            </p>
          )}
          {myGroups.data?.groups.map((g) => (
            <GroupCard key={g.id} group={g} go={go} />
          ))}
        </div>
      )}

      <section className="mt-6 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-display text-xl font-semibold">Free & Pro</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-[var(--border)] p-3">
            <h3 className="font-semibold">Free</h3>
            <p className="mt-1 text-sm text-[var(--dim)]">Every recipe, the planner, shopping lists, and the community table — supported by occasional ads.</p>
            <p className="mt-2 font-display text-lg font-bold">$0</p>
          </div>
          <div className="rounded-lg border border-[var(--accent)] p-3">
            <h3 className="font-semibold">Pro</h3>
            <p className="mt-1 text-sm text-[var(--dim)]">No ads or pop-ups, ever. One payment, yours for life.</p>
            <p className="mt-2 font-display text-lg font-bold">{PRO_PRICE_LABEL} one-time</p>
          </div>
        </div>
        {isNative ? (
          pro ? (
            <p className="mt-3 text-sm font-medium text-[var(--accent2)]">
              You're Pro — thank you! Ads are off for good.
            </p>
          ) : (
            <>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={btnPrimary} disabled={billingBusy} onClick={handleBuyPro}>
                  {billingBusy ? "Opening Google Play…" : `Get Pro — ${PRO_PRICE_LABEL} one-time`}
                </button>
                <button type="button" className={btnGhost} disabled={billingBusy} onClick={handleRestorePro}>
                  Restore purchase
                </button>
              </div>
              {billingMsg && <p className="mt-2 text-sm text-[var(--dim)]">{billingMsg}</p>}
            </>
          )
        ) : (
          <button type="button" className={`${btnGhost} mt-3`} aria-pressed={proPreview} onClick={() => setProPreview(!proPreview)}>
            {proPreview ? "Back to free view (ads on)" : "Preview the Pro view (ads off)"}
          </button>
        )}
      </section>
    </div>
  );
}


// Saved recipes: account favorites (migration 0011) merged with any
// device-local saves from before sign-in.
function FavoritesTab({ go }: { go: (v: View) => void }) {
  const all = useQuery({ queryKey: ["recipes", "", "All"], queryFn: () => api.listRecipes({ query: "", category: "All" }) });
  const account = useQuery({ queryKey: ["favorite-ids"], queryFn: () => api.listFavoriteIds() });
  const [localIds] = useState<number[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("rr-favorites") ?? "[]") as number[];
    } catch {
      return [];
    }
  });
  const ids = [...new Set([...(account.data?.ids ?? []), ...localIds])];
  const favs = (all.data?.recipes ?? []).filter((r) => ids.includes(r.id));
  if (all.isPending) return <p className="mt-4 text-[var(--dim)]">Loading favorites…</p>;
  if (favs.length === 0)
    return (
      <p className="mt-4 text-sm text-[var(--dim)]">
        No saved recipes yet — tap ♡ Save on any recipe and it lands here.{" "}
        <button type="button" className="font-medium text-[var(--accent)]" onClick={() => go({ kind: "discover" })}>{t("Browse recipes")}</button>
        .
      </p>
    );
  return (
    <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
      {favs.map((r) => (
        <RecipeCardView key={r.id} recipe={r} onOpen={() => go({ kind: "recipe", id: r.id })} />
      ))}
    </div>
  );
}

// Public cook profile (Phase C): cover, avatar, bio, follow counts,
// Follow button, and Recipes / Activity / Groups tabs.
function CookProfileView({ userId, go, signedIn }: { userId: string; go: (v: View) => void; signedIn: boolean }) {
  const [tab, setTab] = useState<"recipes" | "blog" | "activity" | "groups">("recipes");
  const data = useQuery({ queryKey: ["cook-profile", userId], queryFn: () => api.getPublicProfile({ user_id: userId }) });
  const allRecipes = useQuery({ queryKey: ["recipes", "", "All"], queryFn: () => api.listRecipes({ query: "", category: "All" }) });
  const posts = useQuery({ queryKey: ["cook-posts", userId], queryFn: () => api.listUserPosts({ user_id: userId }) });
  const groups = useQuery({ queryKey: ["cook-groups", userId], queryFn: () => api.listUserGroups({ user_id: userId }) });
  const followInfo = useQuery({ queryKey: ["follow-info", userId], queryFn: () => api.getFollowInfo({ user_id: userId }) });
  const p = data.data?.profile;
  useEffect(() => {
    if (p) {
      setPageMeta({
        title: `${p.display_name} | Recipe Rally`,
        description: p.bio || `${p.display_name} shares recipes on Recipe Rally. Follow along and cook together.`,
        url: `${SITE_URL}/cook/${userId}`,
        type: "article",
      });
    }
  }, [p, userId]);
  if (data.isPending) return <p className="text-[var(--dim)]">Loading cook…</p>;
  if (!p)
    return (
      <div className="rr-card mx-auto max-w-md p-6 text-center">
        <h1 className="font-display text-xl font-bold">Cook not found</h1>
        <p className="mt-2 text-sm text-[var(--dim)]">That profile doesn't exist (or the link is wrong).</p>
        <button type="button" className={`${btnPrimary} mt-4`} onClick={() => go({ kind: "discover" })}>{t("Browse recipes")}</button>
      </div>
    );
  const theirs = (allRecipes.data?.recipes ?? []).filter((r) => r.owner_key === userId);
  const joined = new Date(`${p.joined_date}T00:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  return (
    <div className="mx-auto max-w-3xl">
      <div className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-sm">
        <div className="h-36 bg-[var(--accent2)] sm:h-44">
          {p.cover_url && <img src={p.cover_url} alt="" className="h-full w-full object-cover" />}
        </div>
        <div className="px-4 pb-4">
          <div className="-mt-10 flex flex-wrap items-end gap-3">
            <span className="rr-avatar h-20 w-20 shrink-0 border-4 border-[var(--surface)] text-2xl">
              {p.avatar_url ? <img src={p.avatar_url} alt={`${p.display_name} profile photo`} /> : p.display_name.slice(0, 1)}
            </span>
            <div className="min-w-0 flex-1 pb-1">
              <h1 className="font-display truncate text-2xl font-bold">
                {p.display_name}
                <TesterTitleChip title={p.title} />
              </h1>
              <p className="text-sm text-[var(--dim)]">
                Joined {joined}
                {p.location ? ` · ${p.location}` : ""}
              </p>
            </div>
            {p.mine ? (
              <button type="button" className={btnGhost} onClick={() => go({ kind: "profile" })}>
                Edit my profile
              </button>
            ) : signedIn ? (
              <FollowButton userId={userId} />
            ) : (
              <button type="button" className={btnPrimary} onClick={() => go({ kind: "auth", mode: "up" })}>
                Join to follow
              </button>
            )}
          </div>
          {p.bio && <p className="mt-3 leading-relaxed">{p.bio}</p>}
          <div className="mt-4 grid grid-cols-4 gap-2 text-center">
            {[
              [p.recipe_count, "Recipes"],
              [followInfo.data?.followers ?? 0, "Followers"],
              [followInfo.data?.following_count ?? 0, "Following"],
              [p.post_count, "Posts"],
            ].map(([n, label]) => (
              <div key={label as string} className="rounded-lg bg-[var(--space-surface-alt)] px-1 py-2.5">
                <div className="font-display text-xl font-bold">{n}</div>
                <div className="text-xs text-[var(--dim)]">{label}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="rr-tabs mt-6" role="tablist" aria-label="Cook sections">
        {(
          [
            ["recipes", `${t("Recipes")} (${theirs.length})`],
            ["blog", t("Blog posts")],
            ["activity", `${t("Activity")} (${p.post_count})`],
            ["groups", t("Groups")],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`rr-tab ${tab === key ? "rr-tab-active" : ""}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "recipes" &&
        (theirs.length === 0 ? (
          <p className="mt-4 text-sm text-[var(--dim)]">{p.display_name} hasn't added a recipe yet.</p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {theirs.map((r) => (
              <RecipeCardView key={r.id} recipe={r} onOpen={() => go({ kind: "recipe", id: r.id })} />
            ))}
          </div>
        ))}
      {tab === "blog" && <BlogTab userId={userId} mine={p.mine} go={go} signedIn={signedIn} />}
      {tab === "activity" && (
        <div className="mt-4 space-y-3">
          {posts.isPending && <p className="text-[var(--dim)]">Loading posts…</p>}
          {posts.data?.posts.length === 0 && <p className="text-sm text-[var(--dim)]">No posts yet.</p>}
          {posts.data?.posts.map((post) => (
            <article key={post.id} className="rr-card p-4">
              <p className="text-xs text-[var(--dim)]">
                {new Date(post.created_at).toLocaleDateString()}
                {post.group_name ? ` · in ${post.group_name}` : ""}
              </p>
              <p className="mt-1 leading-relaxed">{post.body}</p>
              {post.photo_url && <img src={post.photo_url} alt="Post photo" className="mt-2 h-56 w-full rounded-lg object-cover" />}
              {post.recipe_id !== null && post.recipe_title && (
                <button type="button" className="mt-2 text-sm font-medium text-[var(--accent)]" onClick={() => go({ kind: "recipe", id: post.recipe_id as number })}>
                  🍳 {post.recipe_title}
                </button>
              )}
            </article>
          ))}
        </div>
      )}
      {tab === "groups" && (
        <div className="mt-4 space-y-3">
          {groups.isPending && <p className="text-[var(--dim)]">Loading groups…</p>}
          {groups.data?.groups.length === 0 && <p className="text-sm text-[var(--dim)]">No public groups to show.</p>}
          {groups.data?.groups.map((g) => (
            <GroupCard key={g.id} group={g} go={go} />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- recipe form ----------
// ---------- add / edit recipe (Phase E upload form) ----------
// SocialChef-style front-end submission: photo, category/cuisine,
// prep + cook times, servings, difficulty, diet tags, ingredient rows
// (amount / unit / name), step rows with optional photos, story text,
// draft or publish. Photo import later pre-fills this same form.
function RecipeForm({ id, go, signedIn }: { id: number | null; go: (v: View) => void; signedIn: boolean }) {
  const queryClient = useQueryClient();
  const existing = useQuery({
    queryKey: ["recipe", id],
    queryFn: () => api.getRecipe({ id: id as number }),
    enabled: id !== null,
  });
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("Miscellaneous");
  const [area, setArea] = useState("");
  const [servings, setServings] = useState(4);
  const [prepMinutes, setPrepMinutes] = useState("");
  const [cookMinutes, setCookMinutes] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [dietTags, setDietTags] = useState<string[]>([]);
  const [ingredients, setIngredients] = useState<{ amount: string; unit: string; name: string }[]>([
    { amount: "", unit: "", name: "" },
  ]);
  const [steps, setSteps] = useState<{ text: string; photo: Photo | null; keepUrl: string | null }[]>([
    { text: "", photo: null, keepUrl: null },
  ]);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [filled, setFilled] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (id !== null && existing.data && !filled) {
      const r = existing.data.recipe;
      setTitle(r.title);
      setDescription(r.description);
      setCategory(r.category);
      setArea(r.area);
      setServings(r.servings);
      setPrepMinutes(r.prep_minutes ? String(r.prep_minutes) : "");
      setCookMinutes(r.cook_minutes ? String(r.cook_minutes) : r.time_minutes ? String(r.time_minutes) : "");
      setDifficulty(r.difficulty ?? "");
      setDietTags(r.diet_tags ?? []);
      setIngredients(
        r.ingredients.length > 0
          ? r.ingredients.map((i) => {
              const m = i.measure.trim().match(/^([\d./\s½¼¾⅓⅔-]+)\s*(.*)$/);
              return m && /\d/.test(m[1])
                ? { amount: m[1].trim(), unit: m[2].trim(), name: i.name }
                : { amount: "", unit: i.measure.trim(), name: i.name };
            })
          : [{ amount: "", unit: "", name: "" }],
      );
      const lines = r.instructions.split(/\r?\n+/).filter((p) => p.trim());
      setSteps(
        lines.length > 0
          ? lines.map((text, i) => ({ text: text.trim(), photo: null, keepUrl: r.step_photo_urls?.[i] ?? null }))
          : [{ text: "", photo: null, keepUrl: null }],
      );
      setFilled(true);
    }
  }, [id, existing.data, filled]);

  const move = <T,>(list: T[], i: number, dir: -1 | 1): T[] => {
    const j = i + dir;
    if (j < 0 || j >= list.length) return list;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  };

  const save = useMutation({
    mutationFn: async (status: "draft" | "published") => {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        category,
        area: area.trim(),
        servings,
        time_minutes: null,
        prep_minutes: prepMinutes ? Number(prepMinutes) : null,
        cook_minutes: cookMinutes ? Number(cookMinutes) : null,
        difficulty: difficulty || null,
        diet_tags: dietTags,
        status,
        ingredients: ingredients
          .filter((i) => i.name.trim())
          .map((i) => ({ name: i.name.trim(), measure: [i.amount.trim(), i.unit.trim()].filter(Boolean).join(" ") })),
        instructions: steps.filter((s) => s.text.trim()).map((s) => s.text.trim()).join("\n"),
        step_photos: steps.filter((s) => s.text.trim()).map((s) => s.photo),
        keep_step_photo_paths: steps
          .filter((s) => s.text.trim())
          .map((s) => {
            if (!s.keepUrl) return null;
            const marker = "/photos/";
            const idx = s.keepUrl.indexOf(marker);
            return idx >= 0 ? decodeURIComponent(s.keepUrl.slice(idx + marker.length)) : null;
          }),
        ...(photo ? { photo } : {}),
      };
      return id !== null ? await api.updateRecipe({ id, ...payload }) : await api.createRecipe(payload);
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries();
      if (id !== null) go({ kind: "recipe", id });
      else if ("id" in result) go({ kind: "recipe", id: result.id });
      else go({ kind: "discover" });
    },
    onError: (error) => setSaveError(error.message),
  });

  const valid = title.trim() && steps.some((s) => s.text.trim()) && ingredients.some((i) => i.name.trim());
  const submit = (status: "draft" | "published") => {
    if (!valid) {
      setFormError("A recipe needs a title, at least one named ingredient, and at least one step before it can be saved.");
      return;
    }
    setFormError("");
    setSaveError("");
    save.mutate(status);
  };

  if (!signedIn) return <AuthView onDone={() => go({ kind: "form", id })} />;

  return (
    <form
      className="mx-auto max-w-3xl space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit("published");
      }}
    >
      <p className="rr-eyebrow">Share with the community</p>
      <h1 className="rr-section-title">{id !== null ? "Edit recipe" : "Upload a recipe"}</h1>
      <section className="rr-card space-y-4 p-4 sm:p-5" aria-label="Recipe basics">
        <label className="block">
          <span className="rr-label">Title</span>
          <input maxLength={120} aria-label="Recipe title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Grandma's chicken soup" className={inputCls} />
        </label>
        <label className="block">
          <span className="rr-label">Story / description</span>
          <textarea maxLength={600} rows={3} aria-label="Recipe description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Where this recipe comes from, who taught you, when you make it…" className={inputCls} />
        </label>
        <PhotoPicker label="Photo of the dish" photo={photo} onChange={setPhoto} />
        {id !== null && existing.data?.recipe.image_url && !photo && (
          <img src={existing.data.recipe.image_url} alt="Current recipe photo" className="h-44 w-full rounded-lg object-cover" />
        )}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="rr-label">{t("Category")}</span>
            <select aria-label="Recipe category" value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
              {["Beef", "Chicken", "Pork", "Seafood", "Pasta", "Vegetarian", "Vegan", "Dessert", "Breakfast", "Side", "Starter", "Miscellaneous"].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="rr-label">Cuisine / area</span>
            <input maxLength={60} aria-label="Recipe cuisine" value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. Mexican" className={inputCls} />
          </label>
          <label className="block">
            <span className="rr-label">Difficulty</span>
            <select aria-label="Recipe difficulty" value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className={inputCls}>
              <option value="">Not set</option>
              {["Easy", "Medium", "Hard"].map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="rr-label">Prep (minutes)</span>
            <input min={0} max={1440} type="number" aria-label="Prep time in minutes" value={prepMinutes} onChange={(e) => setPrepMinutes(e.target.value)} className={inputCls} />
          </label>
          <label className="block">
            <span className="rr-label">Cook (minutes)</span>
            <input min={0} max={1440} type="number" aria-label="Cook time in minutes" value={cookMinutes} onChange={(e) => setCookMinutes(e.target.value)} className={inputCls} />
          </label>
          <label className="block">
            <span className="rr-label">{t("Servings")}</span>
            <input min={1} max={50} type="number" aria-label="Recipe servings" value={servings} onChange={(e) => setServings(Number(e.target.value))} className={inputCls} />
          </label>
        </div>
        <div>
          <span className="rr-label">Diet tags</span>
          <div className="mt-1.5 flex flex-wrap gap-2" role="group" aria-label="Diet tags">
            {([
              ["keto", "Keto"],
              ["gluten-free", "Gluten-free"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={dietTags.includes(value)}
                className={`rr-chip ${dietTags.includes(value) ? "rr-chip-active" : ""}`}
                onClick={() => setDietTags((prev) => (prev.includes(value) ? prev.filter((x) => x !== value) : [...prev, value]))}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-[var(--dim)]">Only tag it if you're sure — cooks rely on these for their health.</p>
        </div>
      </section>

      <section className="rr-card p-4 sm:p-5" aria-label="Ingredients">
        <h2 className="font-display text-lg font-semibold">{t("Ingredients")}</h2>
        <div className="mt-3 space-y-2">
          {ingredients.map((ing, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <input aria-label={`Ingredient ${i + 1} amount`} placeholder="2" value={ing.amount} onChange={(e) => setIngredients(ingredients.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} className={`${inputCls} w-20`} />
              <input aria-label={`Ingredient ${i + 1} unit`} placeholder="cups" value={ing.unit} onChange={(e) => setIngredients(ingredients.map((x, j) => (j === i ? { ...x, unit: e.target.value } : x)))} className={`${inputCls} w-28`} />
              <input aria-label={`Ingredient ${i + 1} name`} placeholder="Ingredient name" value={ing.name} onChange={(e) => setIngredients(ingredients.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} className={`${inputCls} min-w-40 flex-1`} />
              <button type="button" aria-label={`Move ingredient ${i + 1} up`} className="px-1 text-[var(--dim)]" onClick={() => setIngredients(move(ingredients, i, -1))}>↑</button>
              <button type="button" aria-label={`Move ingredient ${i + 1} down`} className="px-1 text-[var(--dim)]" onClick={() => setIngredients(move(ingredients, i, 1))}>↓</button>
              <button type="button" aria-label={`Remove ingredient ${i + 1}`} className="px-1 text-[var(--dim)]" onClick={() => setIngredients(ingredients.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
        </div>
        <button type="button" className="mt-3 text-sm font-medium text-[var(--accent)]" onClick={() => setIngredients([...ingredients, { amount: "", unit: "", name: "" }])}>
          + Add ingredient
        </button>
      </section>

      <section className="rr-card p-4 sm:p-5" aria-label="Steps">
        <h2 className="font-display text-lg font-semibold">Steps</h2>
        <div className="mt-3 space-y-4">
          {steps.map((step, i) => (
            <div key={i} className="flex gap-3">
              <span className="rr-step-num mt-1" aria-hidden>{i + 1}</span>
              <div className="min-w-0 flex-1 space-y-2">
                <textarea aria-label={`Step ${i + 1}`} rows={2} value={step.text} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} placeholder="What happens in this step?" className={inputCls} />
                {step.keepUrl && !step.photo && <img src={step.keepUrl} alt={`Step ${i + 1} photo`} className="h-28 w-full rounded-lg object-cover" />}
                <PhotoPicker label={`Step ${i + 1} photo (optional)`} photo={step.photo} onChange={(p) => setSteps(steps.map((x, j) => (j === i ? { ...x, photo: p } : x)))} />
              </div>
              <div className="flex flex-col">
                <button type="button" aria-label={`Move step ${i + 1} up`} className="px-1 text-[var(--dim)]" onClick={() => setSteps(move(steps, i, -1))}>↑</button>
                <button type="button" aria-label={`Move step ${i + 1} down`} className="px-1 text-[var(--dim)]" onClick={() => setSteps(move(steps, i, 1))}>↓</button>
                <button type="button" aria-label={`Remove step ${i + 1}`} className="px-1 text-[var(--dim)]" onClick={() => setSteps(steps.filter((_, j) => j !== i))}>✕</button>
              </div>
            </div>
          ))}
        </div>
        <button type="button" className="mt-3 text-sm font-medium text-[var(--accent)]" onClick={() => setSteps([...steps, { text: "", photo: null, keepUrl: null }])}>
          + Add step
        </button>
      </section>

      {formError && <p className="text-sm text-[var(--accent)]">{formError}</p>}
      {saveError && <p className="text-sm text-[var(--accent)]">{saveError}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={btnPrimary} disabled={save.isPending}>
          {id !== null ? "Save & publish" : "Publish recipe"}
        </button>
        <button type="button" className={btnGhost} disabled={save.isPending} onClick={() => submit("draft")}>
          Save as draft
        </button>
        <button type="button" className={btnGhost} onClick={() => (id !== null ? go({ kind: "recipe", id }) : go({ kind: "discover" }))}>{t("Cancel")}</button>
      </div>
      <p className="text-xs text-[var(--dim)]">Drafts are private to you until you publish. Only share recipes that are yours to share.</p>
    </form>
  );
}

// ---------- groups ----------
function GroupCard({ group, go }: { group: Group; go: (v: View) => void }) {
  return (
    <button
      type="button"
      onClick={() => go({ kind: "group", id: group.id })}
      className="block w-full overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] text-left shadow-sm"
    >
      <div className="h-20 bg-[var(--accent2)]">
        {group.cover_url && <img src={group.cover_url} alt="" className="h-full w-full object-cover" />}
      </div>
      <div className="p-3">
        <div className="flex items-center gap-2">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--space-surface-alt)] font-display text-lg font-bold">
            {group.avatar_url ? (
              <img src={group.avatar_url} alt="" className="h-full w-full object-cover" />
            ) : (
              group.name.slice(0, 1)
            )}
          </div>
          <div className="min-w-0">
            <h3 className="font-display truncate text-lg leading-snug font-semibold">{group.name}</h3>
            <p className="text-xs text-[var(--dim)]">
              {group.privacy === "public" ? "Public" : "Private"} · {group.member_count} member
              {group.member_count === 1 ? "" : "s"}
              {group.my_role ? ` · You're ${group.my_role === "admin" ? "an admin" : "a member"}` : ""}
            </p>
          </div>
        </div>
        {group.bio && <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-[var(--dim)]">{group.bio}</p>}
      </div>
    </button>
  );
}

function GroupsView({ go, signedIn }: { go: (v: View) => void; signedIn: boolean }) {
  const queryClient = useQueryClient();
  const myGroups = useQuery({ queryKey: ["my-groups"], queryFn: () => api.listMyGroups(), enabled: signedIn });
  const publicGroups = useQuery({ queryKey: ["public-groups"], queryFn: () => api.listPublicGroups() });
  const [search, setSearch] = useState("");
  const found = useQuery({
    queryKey: ["group-search", search],
    queryFn: () => api.searchGroups({ query: search }),
    enabled: search.trim().length > 0,
  });
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [privacy, setPrivacy] = useState<"private" | "public">("private");
  const [inviteMode, setInviteMode] = useState<"all" | "admins">("admins");
  const [editMode, setEditMode] = useState<"all" | "admins">("all");
  const [avatar, setAvatar] = useState<Photo | null>(null);
  const [cover, setCover] = useState<Photo | null>(null);
  const [createError, setCreateError] = useState("");
  const create = useMutation({
    mutationFn: () =>
      api.createGroup({
        name: name.trim(),
        bio: bio.trim(),
        privacy,
        invite_mode: inviteMode,
        edit_mode: editMode,
        ...(avatar ? { avatar } : {}),
        ...(cover ? { cover } : {}),
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["my-groups"] });
      queryClient.invalidateQueries({ queryKey: ["public-groups"] });
      go({ kind: "group", id: result.id });
    },
    onError: (error) => setCreateError(error.message),
  });
  const available = (myGroups.data?.available ?? true) && (publicGroups.data?.available ?? true);

  if (!signedIn) return <AuthView onDone={() => go({ kind: "groups" })} />;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold">{t("Groups")}</h1>
        <button type="button" className={btnPrimary} disabled={!available} onClick={() => setShowCreate(!showCreate)}>
          {showCreate ? "Close" : "+ Create a group"}
        </button>
      </div>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Family, roommates, church potluck — a group shares menus and one shopping list, so nothing gets bought
        twice or missed.
      </p>
      {!available && (
        <p className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">
          Groups aren't set up yet — the database update still needs to run. Check back soon.
        </p>
      )}

      {showCreate && available && (
        <form
          className="mt-4 space-y-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
          onSubmit={(e) => {
            e.preventDefault();
            setCreateError("");
            create.mutate();
          }}
        >
          <h2 className="font-display text-xl font-semibold">Create a group</h2>
          <label className="block">
            <span className="rr-label">Group name</span>
            <input maxLength={80} aria-label="Group name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sunday dinner crew" className={inputCls} />
          </label>
          <label className="block">
            <span className="rr-label">About the group</span>
            <textarea maxLength={500} aria-label="Group bio" rows={3} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="What is this group for?" className={inputCls} />
          </label>
          <PhotoPicker label="Group profile photo" photo={avatar} onChange={setAvatar} />
          <PhotoPicker label="Group cover photo" photo={cover} onChange={setCover} />
          <label className="block">
            <span className="rr-label">Who can see and find this group?</span>
            <select aria-label="Group privacy" value={privacy} onChange={(e) => setPrivacy(e.target.value as "private" | "public")} className={inputCls}>
              <option value="private">Private — only members can see it</option>
              <option value="public">Public — listed, findable, member list visible</option>
            </select>
          </label>
          <label className="block">
            <span className="rr-label">Who can add members?</span>
            <select aria-label="Who can add members" value={inviteMode} onChange={(e) => setInviteMode(e.target.value as "all" | "admins")} className={inputCls}>
              <option value="admins">Only group admins</option>
              <option value="all">Any member</option>
            </select>
          </label>
          <label className="block">
            <span className="rr-label">Who can add items and change the shared menus and lists?</span>
            <select aria-label="Who can edit shared menus and lists" value={editMode} onChange={(e) => setEditMode(e.target.value as "all" | "admins")} className={inputCls}>
              <option value="all">All members</option>
              <option value="admins">Only group admins</option>
            </select>
          </label>
          {createError && <p className="text-sm text-[var(--accent)]">{createError}</p>}
          <button type="submit" className={btnPrimary} disabled={!name.trim() || create.isPending}>
            {create.isPending ? "Creating…" : "Create group"}
          </button>
        </form>
      )}

      <div className="mt-5">
        <input
          aria-label="Search public groups"
          placeholder="Search public groups…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={inputCls}
        />
      </div>

      {search.trim() ? (
        <section className="mt-4">
          <h2 className="font-display text-xl font-semibold">Search results</h2>
          {found.isPending && <p className="mt-2 text-sm text-[var(--dim)]">Searching…</p>}
          {found.data && found.data.groups.length === 0 && (
            <p className="mt-2 text-sm text-[var(--dim)]">No public groups match “{search}”.</p>
          )}
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {(found.data?.groups ?? []).map((g) => (
              <GroupCard key={g.id} group={g} go={go} />
            ))}
          </div>
        </section>
      ) : (
        <>
          <section className="mt-5">
            <h2 className="font-display text-xl font-semibold">My groups</h2>
            {myGroups.isPending && <p className="mt-2 text-sm text-[var(--dim)]">Loading your groups…</p>}
            {myGroups.data && myGroups.data.groups.length === 0 && (
              <p className="mt-2 text-sm text-[var(--dim)]">
                You're not in any groups yet — create one above, or join a public group below.
              </p>
            )}
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {(myGroups.data?.groups ?? []).map((g) => (
                <GroupCard key={g.id} group={g} go={go} />
              ))}
            </div>
          </section>
          <section className="mt-6">
            <h2 className="font-display text-xl font-semibold">Public groups</h2>
            {publicGroups.isPending && <p className="mt-2 text-sm text-[var(--dim)]">Loading public groups…</p>}
            {publicGroups.data && publicGroups.data.groups.length === 0 && (
              <p className="mt-2 text-sm text-[var(--dim)]">No public groups yet — yours could be the first.</p>
            )}
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {(publicGroups.data?.groups ?? []).map((g) => (
                <GroupCard key={g.id} group={g} go={go} />
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

// Shared shopping list for one group: items carry the recipe and meal
// they are for, and checking one off marks it bought for the whole
// group — showing who checked it.
function GroupListView({ group, myId }: { group: Group; myId: string | null }) {
  const queryClient = useQueryClient();
  const items = useQuery({
    queryKey: ["group-list", group.id],
    queryFn: () => api.listGroupListItems({ group_id: group.id }),
  });
  const [newItem, setNewItem] = useState("");
  const [newItemError, setNewItemError] = useState("");
  const canEdit = group.my_role !== null && (group.edit_mode === "all" || group.my_role === "admin");
  const isAdmin = group.my_role === "admin";
  const toggle = useMutation({
    mutationFn: (args: { id: number; checked: boolean }) => api.toggleGroupListItem(args),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["group-list", group.id] }),
  });
  const add = useMutation({
    mutationFn: () => api.addGroupListItem({ group_id: group.id, name: newItem.trim() }),
    onSuccess: () => {
      setNewItem("");
      queryClient.invalidateQueries({ queryKey: ["group-list", group.id] });
    },
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.removeGroupListItem({ id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["group-list", group.id] }),
  });
  const list = items.data?.items ?? [];
  const bySection = new Map<string, GroupListItem[]>();
  for (const item of list) {
    const arr = bySection.get(item.section) ?? [];
    arr.push(item);
    bySection.set(item.section, arr);
  }
  const checkedCount = list.filter((i) => i.checked_by !== null).length;

  return (
    <section className="mt-6 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <h2 className="font-display text-xl font-semibold">Shared shopping list</h2>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {list.length === 0
          ? "Nothing shared yet — share a menu with this group from the planner and its shopping list lands here."
          : `${checkedCount} of ${list.length} bought · checking an item marks it bought for the whole group.`}
      </p>
      {items.isPending && <p className="mt-2 text-sm text-[var(--dim)]">Loading the list…</p>}
      {[...bySection.entries()].map(([section, sectionItems]) => (
        <div key={section} className="mt-3">
          <h3 className="font-display text-base font-semibold text-[var(--accent2)]">{section}</h3>
          <ul className="mt-1 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
            {sectionItems.map((item) => (
              <li key={item.id} className="flex items-start gap-3 px-3 py-2.5">
                <input
                  type="checkbox"
                  aria-label={`Got ${item.name}`}
                  checked={item.checked_by !== null}
                  onChange={(e) => toggle.mutate({ id: item.id, checked: e.target.checked })}
                  className="mt-1 h-5 w-5 shrink-0 accent-[#5f7161]"
                />
                <div className="min-w-0 flex-1">
                  <span className={`font-medium ${item.checked_by !== null ? "text-[var(--dim)] line-through" : ""}`}>
                    {item.name}
                  </span>
                  <span className="block truncate text-sm text-[var(--dim)]">
                    {item.detail}
                    {item.recipe_title ? ` · for ${item.recipe_title}` : ""}
                    {item.meal_label ? ` (${item.meal_label}${item.plan_date ? ` · ${prettyDate(item.plan_date)}` : ""})` : ""}
                  </span>
                  {item.checked_by !== null && (
                    <span className="block text-xs text-[var(--accent2)]">
                      ✓ Bought by {item.checked_by_name ?? "someone"}
                      {item.checked_at ? ` · ${new Date(item.checked_at).toLocaleDateString()}` : ""}
                    </span>
                  )}
                </div>
                <span className="text-sm text-[var(--dim)]">~${item.est_price.toFixed(2)}</span>
                {(isAdmin || item.added_by === myId) && (
                  <button type="button" aria-label={`Remove ${item.name}`} className="px-1 text-[var(--dim)]" onClick={() => remove.mutate(item.id)}>
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {canEdit && (
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newItem.trim()) {
              setNewItemError("Type the item you want to add first.");
              return;
            }
            setNewItemError("");
            add.mutate();
          }}
        >
          <div className="flex gap-2">
            <input maxLength={80} aria-label="Add an item to the group list" placeholder="Add an item to the shared list…" value={newItem} onChange={(e) => setNewItem(e.target.value)} className={inputCls} />
            <button type="submit" className={btnPrimary} disabled={add.isPending}>{t("Add")}</button>
          </div>
          {newItemError && <p className="mt-1 text-sm text-[var(--accent)]">{newItemError}</p>}
        </form>
      )}
      {!canEdit && list.length > 0 && (
        <p className="mt-3 text-sm text-[var(--dim)]">Only group admins can add items to this list.</p>
      )}
    </section>
  );
}

function GroupView({ id, go, signedIn }: { id: number; go: (v: View) => void; signedIn: boolean }) {
  const queryClient = useQueryClient();
  const groupQ = useQuery({ queryKey: ["group", id], queryFn: () => api.getGroup({ id }) });
  const wall = useQuery({ queryKey: ["group-posts", id], queryFn: () => api.listGroupPosts({ group_id: id }) });
  const shares = useQuery({ queryKey: ["group-shares", id], queryFn: () => api.listGroupShares({ group_id: id }) });
  const myIdQ = useQuery({
    queryKey: ["session-user-id"],
    queryFn: async () => {
      const { data } = await supabase.auth.getUser();
      return data.user?.id ?? null;
    },
    enabled: signedIn,
  });
  const myId = myIdQ.data ?? null;
  const [body, setBody] = useState("");

  // Deep-link meta for the group page (see RecipeDetail for the same pattern).
  useEffect(() => {
    const g = groupQ.data?.group;
    if (!g) return;
    setPageMeta({
      title: `${g.name} | Recipe Rally`,
      description: g.bio?.trim()
        ? g.bio.trim().slice(0, 160)
        : `${g.name} — a cooking group on Recipe Rally.`,
      image: g.avatar_url ?? undefined,
      url: `${SITE_URL}/group/${id}`,
      type: "article",
    });
  }, [groupQ.data, id]);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [bodyError, setBodyError] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [addError, setAddError] = useState("");
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editPrivacy, setEditPrivacy] = useState<"private" | "public">("private");
  const [editInvite, setEditInvite] = useState<"all" | "admins">("admins");
  const [editMode, setEditMode] = useState<"all" | "admins">("all");
  const [editAvatar, setEditAvatar] = useState<Photo | null>(null);
  const [editCover, setEditCover] = useState<Photo | null>(null);

  const invalidateGroup = () => {
    queryClient.invalidateQueries({ queryKey: ["group", id] });
    queryClient.invalidateQueries({ queryKey: ["my-groups"] });
    queryClient.invalidateQueries({ queryKey: ["public-groups"] });
  };
  const createPost = useMutation({
    mutationFn: () => api.createPost({ body: body.trim(), group_id: id, ...(photo ? { photo } : {}) }),
    onSuccess: () => {
      setBody("");
      setPhoto(null);
      queryClient.invalidateQueries({ queryKey: ["group-posts", id] });
      queryClient.invalidateQueries({ queryKey: ["feed-posts"] });
    },
  });
  const deletePost = useMutation({
    mutationFn: (pid: number) => api.deletePost({ id: pid }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["group-posts", id] }),
  });
  const leave = useMutation({
    mutationFn: () => api.leaveGroup({ group_id: id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-groups"] });
      go({ kind: "groups" });
    },
  });
  const addMember = useMutation({
    mutationFn: (userId: string) => api.addGroupMember({ group_id: id, user_id: userId }),
    onSuccess: () => {
      setMemberSearch("");
      setAddError("");
      invalidateGroup();
    },
    onError: (error) => setAddError(error.message),
  });
  const removeMember = useMutation({
    mutationFn: (userId: string) => api.removeGroupMember({ group_id: id, user_id: userId }),
    onSuccess: invalidateGroup,
  });
  const setRole = useMutation({
    mutationFn: (args: { user_id: string; role: "admin" | "member" }) =>
      api.setGroupMemberRole({ group_id: id, user_id: args.user_id, role: args.role }),
    onSuccess: invalidateGroup,
  });
  const saveSettings = useMutation({
    mutationFn: () =>
      api.updateGroup({
        id,
        name: editName.trim(),
        bio: editBio.trim(),
        privacy: editPrivacy,
        invite_mode: editInvite,
        edit_mode: editMode,
        ...(editAvatar ? { avatar: editAvatar } : {}),
        ...(editCover ? { cover: editCover } : {}),
      }),
    onSuccess: () => {
      setEditing(false);
      setEditAvatar(null);
      setEditCover(null);
      invalidateGroup();
    },
  });
  const followed = useQuery({
    queryKey: ["followed-profiles"],
    queryFn: () => api.listFollowedProfiles(),
    enabled: signedIn,
  });
  const searchResults = useQuery({
    queryKey: ["profile-search", memberSearch],
    queryFn: () => api.searchProfiles({ query: memberSearch }),
    enabled: memberSearch.trim().length > 0,
  });

  if (!signedIn) return <AuthView onDone={() => go({ kind: "group", id })} />;
  if (groupQ.isPending) return <p className="text-[var(--dim)]">Loading the group…</p>;
  const data = groupQ.data;
  if (!data) {
    return (
      <div>
        <button type="button" className="mb-3 text-sm font-medium text-[var(--accent)]" onClick={() => go({ kind: "groups" })}>
          ← All groups
        </button>
        <p className="text-[var(--accent)]">
          That group couldn't be found — it may be private, or groups aren't set up yet.
        </p>
      </div>
    );
  }
  const { group, members } = data;
  const myRole = group.my_role;
  const isAdmin = myRole === "admin";
  const isCreator = group.created_by === myId;
  const canInvite = myRole !== null && (group.invite_mode === "all" || isAdmin);
  const memberIds = new Set(members.map((m) => m.user_id));
  // People I follow show first when adding members — the plan's
  // "follows make search easier" rule.
  const followedNotMembers = (followed.data?.profiles ?? []).filter((p) => !memberIds.has(p.id));
  const searchNotMembers = (searchResults.data?.profiles ?? []).filter((p) => !memberIds.has(p.id));
  const scopeLabel = (s: GroupShare) => {
    const range =
      s.scope_start && s.scope_end
        ? s.scope_start === s.scope_end
          ? prettyDate(s.scope_start)
          : `${prettyDate(s.scope_start)} – ${prettyDate(s.scope_end)}`
        : "";
    return `${s.scope === "all" ? "Whole menu" : s.scope[0].toUpperCase() + s.scope.slice(1)}${range ? ` · ${range}` : ""}`;
  };

  return (
    <div className="mx-auto max-w-3xl">
      <button type="button" className="mb-3 text-sm font-medium text-[var(--accent)]" onClick={() => go({ kind: "groups" })}>
        ← All groups
      </button>
      <div className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
        <div className="h-36 bg-[var(--accent2)] sm:h-44">
          {group.cover_url && <img src={group.cover_url} alt="Group cover" className="h-full w-full object-cover" />}
        </div>
        <div className="px-4 pb-4">
          <div className="-mt-10 flex items-end gap-3">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border-4 border-[var(--surface)] bg-[var(--space-surface-alt)] font-display text-2xl font-bold">
              {group.avatar_url ? (
                <img src={group.avatar_url} alt={`${group.name} group photo`} className="h-full w-full object-cover" />
              ) : (
                group.name.slice(0, 1)
              )}
            </div>
            <div className="min-w-0 flex-1 pb-1">
              <h1 className="font-display truncate text-2xl font-bold">{group.name}</h1>
              <p className="text-sm text-[var(--dim)]">
                {group.privacy === "public" ? "Public group" : "Private group"} · {members.length} member
                {members.length === 1 ? "" : "s"}
                {myRole ? ` · You're ${isAdmin ? "an admin" : "a member"}` : ""}
              </p>
            </div>
            {isAdmin && (
              <button
                type="button"
                className={btnGhost}
                onClick={() => {
                  setEditName(group.name);
                  setEditBio(group.bio);
                  setEditPrivacy(group.privacy);
                  setEditInvite(group.invite_mode);
                  setEditMode(group.edit_mode);
                  setEditing(!editing);
                }}
              >
                {editing ? "Close" : "Group settings"}
              </button>
            )}
            {myRole && !isCreator && (
              <button type="button" className={btnGhost} disabled={leave.isPending} onClick={() => leave.mutate()}>
                Leave group
              </button>
            )}
          </div>
          {group.bio && <p className="mt-3 leading-relaxed">{group.bio}</p>}
          {editing && isAdmin && (
            <form
              className="mt-4 space-y-3 border-t border-[var(--border)] pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                saveSettings.mutate();
              }}
            >
              <label className="block">
                <span className="rr-label">Group name</span>
                <input maxLength={80} aria-label="Group name" value={editName} onChange={(e) => setEditName(e.target.value)} className={inputCls} />
              </label>
              <label className="block">
                <span className="rr-label">About the group</span>
                <textarea maxLength={500} aria-label="Group bio" rows={3} value={editBio} onChange={(e) => setEditBio(e.target.value)} className={inputCls} />
              </label>
              <PhotoPicker label="Group profile photo" photo={editAvatar} onChange={setEditAvatar} />
              <PhotoPicker label="Group cover photo" photo={editCover} onChange={setEditCover} />
              <label className="block">
                <span className="rr-label">Who can see and find this group?</span>
                <select aria-label="Group privacy" value={editPrivacy} onChange={(e) => setEditPrivacy(e.target.value as "private" | "public")} className={inputCls}>
                  <option value="private">Private — only members can see it</option>
                  <option value="public">Public — listed, findable, member list visible</option>
                </select>
              </label>
              <label className="block">
                <span className="rr-label">Who can add members?</span>
                <select aria-label="Who can add members" value={editInvite} onChange={(e) => setEditInvite(e.target.value as "all" | "admins")} className={inputCls}>
                  <option value="admins">Only group admins</option>
                  <option value="all">Any member</option>
                </select>
              </label>
              <label className="block">
                <span className="rr-label">Who can add items and change the shared menus and lists?</span>
                <select aria-label="Who can edit shared menus and lists" value={editMode} onChange={(e) => setEditMode(e.target.value as "all" | "admins")} className={inputCls}>
                  <option value="all">All members</option>
                  <option value="admins">Only group admins</option>
                </select>
              </label>
              <button type="submit" className={btnPrimary} disabled={saveSettings.isPending || !editName.trim()}>
                Save settings
              </button>
            </form>
          )}
        </div>
      </div>

      <section className="mt-6 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-display text-xl font-semibold">Members ({members.length})</h2>
        <ul className="mt-3 space-y-2">
          {members.map((m: GroupMember) => (
            <li key={m.user_id} className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] p-3">
              <span className="flex-1 font-medium">
                {m.display_name}
                {m.user_id === group.created_by && <span className="ml-2 text-xs text-[var(--dim)]">Creator</span>}
                {m.role === "admin" && m.user_id !== group.created_by && (
                  <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Admin</span>
                )}
                {m.user_id === myId && <span className="ml-2 text-xs text-[var(--dim)]">(you)</span>}
              </span>
              {isAdmin && m.user_id !== myId && m.user_id !== group.created_by && (
                <>
                  {m.role === "admin" ? (
                    <button type="button" className={btnGhost} disabled={setRole.isPending} onClick={() => setRole.mutate({ user_id: m.user_id, role: "member" })}>
                      Remove admin
                    </button>
                  ) : (
                    <button type="button" className={btnGhost} disabled={setRole.isPending} onClick={() => setRole.mutate({ user_id: m.user_id, role: "admin" })}>
                      Make admin
                    </button>
                  )}
                  <button type="button" className={btnGhost} disabled={removeMember.isPending} onClick={() => removeMember.mutate(m.user_id)}>
                    Remove
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        {canInvite && (
          <div className="mt-4 border-t border-[var(--border)] pt-4">
            <h3 className="font-display text-base font-semibold">Add members</h3>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Search registered cooks by name — cooks you follow are listed first. (Email search isn't
              available: profiles don't store an email address.)
            </p>
            {followedNotMembers.length > 0 && (
              <>
                <p className="mt-3 text-sm font-medium">Cooks you follow</p>
                <ul className="mt-2 space-y-2">
                  {followedNotMembers.map((p) => (
                    <li key={p.id} className="flex items-center gap-2 rounded-lg border border-[var(--border)] p-3">
                      <span className="flex-1 font-medium">{p.display_name}</span>
                      <button type="button" className={btnPrimary} disabled={addMember.isPending} onClick={() => addMember.mutate(p.id)}>{t("Add")}</button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <input
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              placeholder="Search cooks by name…"
              className={`${inputCls} mt-3`}
              aria-label="Search cooks by name"
            />
            {searchNotMembers.length > 0 && (
              <ul className="mt-2 space-y-2">
                {searchNotMembers.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 rounded-lg border border-[var(--border)] p-3">
                    <span className="flex-1 font-medium">{p.display_name}</span>
                    <button type="button" className={btnPrimary} disabled={addMember.isPending} onClick={() => addMember.mutate(p.id)}>{t("Add")}</button>
                  </li>
                ))}
              </ul>
            )}
            {addError && <p className="mt-2 text-sm text-[var(--accent)]">{addError}</p>}
          </div>
        )}
        {!canInvite && myRole && (
          <p className="mt-3 text-sm text-[var(--dim)]">Only group admins can add members to this group.</p>
        )}
      </section>

      {myRole && (
        <section className="mt-6">
          <h2 className="font-display text-xl font-semibold">Group wall</h2>
          <form
            className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!body.trim()) {
                setBodyError("Write something to share first.");
                return;
              }
              setBodyError("");
              createPost.mutate();
            }}
          >
            <label className="block">
              <span className="sr-only">Share something with the group</span>
              <textarea maxLength={1000} aria-label="New group post" rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder={`Share something with ${group.name}…`} className={inputCls} />
            </label>
            {bodyError && <p className="mt-1 text-sm text-[var(--accent)]">{bodyError}</p>}
            <div className="mt-2">
              <PhotoPicker label="Post photo" photo={photo} onChange={setPhoto} />
            </div>
            <button type="submit" className={`${btnPrimary} mt-3`} disabled={createPost.isPending}>
              Post to group
            </button>
            <p className="mt-2 text-xs text-[var(--dim)]">
              Group posts also show up on every member's Following wall.
            </p>
          </form>
          <div className="mt-4 space-y-3">
            {wall.isPending && <p className="text-[var(--dim)]">Loading the wall…</p>}
            {wall.data?.posts.length === 0 && (
              <p className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">
                No posts in this group yet — be the first to share.
              </p>
            )}
            {wall.data?.posts.map((p: Post) => (
              <article key={p.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="flex items-baseline justify-between">
                  <span className="font-medium">
                    {p.author_name}
                    <TesterTitleChip title={p.author_title} />
                  </span>
                  <span className="text-xs text-[var(--dim)]">{new Date(p.created_at).toLocaleDateString()}</span>
                </div>
                <p className="mt-1 leading-relaxed">{p.body}</p>
                {p.photo_url && <img src={p.photo_url} alt="Post photo" className="mt-2 h-56 w-full rounded-lg object-cover" />}
                <div className="mt-2 flex items-center justify-between">
                  {p.recipe_id !== null && p.recipe_title ? (
                    <button type="button" className="text-sm font-medium text-[var(--accent)]" onClick={() => go({ kind: "recipe", id: p.recipe_id as number })}>
                      🍳 {p.recipe_title}
                    </button>
                  ) : (
                    <span />
                  )}
                  {p.mine && (
                    <button type="button" className="text-sm text-[var(--dim)]" onClick={() => deletePost.mutate(p.id)}>{t("Delete")}</button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {(shares.data?.shares ?? []).length > 0 && (
        <section className="mt-6 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="font-display text-xl font-semibold">Shared menus</h2>
          <ul className="mt-3 space-y-2">
            {(shares.data?.shares ?? []).map((s) => (
              <li key={s.id} className="rounded-lg border border-[var(--border)] p-3 text-sm">
                <span className="font-medium">{scopeLabel(s)}</span>
                <span className="block text-[var(--dim)]">
                  Shared by {s.sharer_name} · {new Date(s.created_at).toLocaleDateString()}
                  {s.include_shopping ? " · shopping list included" : " · no shopping list"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {myRole && <GroupListView group={group} myId={myId} />}
    </div>
  );
}


// ---------- blog (Phase D) ----------
// SocialChef-style blog in Rally branding: post grid + sidebar, single
// post with author card/comments/related, and a member editor. Body
// text uses a tiny safe formatter (headings, bold/italic, lists, links,
// quotes) rendered as React elements — never raw HTML.

function blogDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

// Inline formatting: **bold**, *italic*, [label](https://link).
function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*\n]+\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const token = m[0];
    const key = `${keyPrefix}-${i++}`;
    if (token.startsWith("**")) {
      parts.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("*")) {
      parts.push(<em key={key}>{token.slice(1, -1)}</em>);
    } else {
      const link = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
      if (link) {
        parts.push(
          <a key={key} href={link[2]} target="_blank" rel="noreferrer" className="font-medium text-[var(--accent)] underline">
            {link[1]}
          </a>,
        );
      } else {
        parts.push(token);
      }
    }
    last = m.index + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function BlogBody({ body }: { body: string }) {
  const blocks = body.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return (
    <div className="space-y-4 leading-relaxed">
      {blocks.map((block, bi) => {
        const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
        if (lines.length > 0 && lines.every((l) => l.startsWith("- "))) {
          return (
            <ul key={bi} className="list-disc space-y-1 pl-6">
              {lines.map((l, li) => (
                <li key={li}>{renderInline(l.slice(2), `b${bi}-${li}`)}</li>
              ))}
            </ul>
          );
        }
        if (block.startsWith("## ")) {
          return (
            <h2 key={bi} className="font-display pt-2 text-2xl font-bold">
              {renderInline(block.slice(3), `b${bi}`)}
            </h2>
          );
        }
        if (block.startsWith("### ")) {
          return (
            <h3 key={bi} className="font-display pt-1 text-xl font-semibold">
              {renderInline(block.slice(4), `b${bi}`)}
            </h3>
          );
        }
        if (lines.length > 0 && lines.every((l) => l.startsWith("> "))) {
          return (
            <blockquote key={bi} className="border-l-4 border-[var(--accent2)] bg-[var(--space-surface-alt)] px-4 py-3 italic">
              {renderInline(lines.map((l) => l.slice(2)).join(" "), `b${bi}`)}
            </blockquote>
          );
        }
        return <p key={bi}>{renderInline(lines.join(" "), `b${bi}`)}</p>;
      })}
    </div>
  );
}

function BlogAuthorLine({ post, go }: { post: BlogPost; go: (v: View) => void }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-sm text-[var(--dim)]">
      <span className="rr-avatar h-7 w-7 text-[11px]">
        {post.author_avatar_url ? <img src={post.author_avatar_url} alt="" /> : post.author_name.slice(0, 1)}
      </span>
      <button
        type="button"
        className="font-medium text-[var(--text)] hover:text-[var(--accent)]"
        onClick={(e) => {
          e.stopPropagation();
          go({ kind: "cook", userId: post.author_key });
        }}
      >
        {post.author_name}
      </button>
      <TesterTitleChip title={post.author_title} />
      <span>· {blogDate(post.created_at)}</span>
      {post.status === "draft" && (
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Draft</span>
      )}
    </span>
  );
}

function BlogCard({ post, go }: { post: BlogPost; go: (v: View) => void }) {
  return (
    <article className="rr-card overflow-hidden">
      <button
        type="button"
        className="block w-full cursor-pointer text-left"
        onClick={() => go({ kind: "blogPost", slug: post.slug })}
        aria-label={`Read blog post ${post.title}`}
      >
        {post.cover_url ? (
          <img src={post.cover_url} alt={post.title} className="h-44 w-full object-cover" loading="lazy" />
        ) : (
          <div className="rr-recipe-placeholder" aria-hidden>
            <img src="/logo.webp" alt="" />
            <span>{post.category}</span>
          </div>
        )}
        <div className="p-4">
          <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">
            {post.category}
          </span>
          <h3 className="font-display mt-2 text-xl leading-snug font-semibold">{post.title}</h3>
          {post.excerpt && <p className="mt-1 line-clamp-3 text-sm leading-relaxed text-[var(--dim)]">{post.excerpt}</p>}
        </div>
      </button>
      <div className="flex items-center justify-between px-4 pb-4">
        <BlogAuthorLine post={post} go={go} />
        <span className="text-xs whitespace-nowrap text-[var(--dim)]">
          💬 {post.comment_count}
        </span>
      </div>
    </article>
  );
}

function BlogView({ go, signedIn }: { go: (v: View) => void; signedIn: boolean }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("All");
  const blog = useQuery({ queryKey: ["blog-posts"], queryFn: () => api.listBlogPosts({ limit: 100 }) });
  const home = useQuery({ queryKey: ["home"], queryFn: () => api.homeData(), staleTime: 5 * 60 * 1000 });
  const posts = blog.data?.posts ?? [];
  const q = query.trim().toLowerCase();
  const visible = posts.filter(
    (p) =>
      (category === "All" || p.category === category) &&
      (!q ||
        p.title.toLowerCase().includes(q) ||
        p.excerpt.toLowerCase().includes(q) ||
        p.body.toLowerCase().includes(q) ||
        p.author_name.toLowerCase().includes(q)),
  );
  const categoryCounts = BLOG_CATEGORIES.map((c) => ({
    name: c,
    count: posts.filter((p) => p.category === c).length,
  })).filter((c) => c.count > 0);
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="rr-eyebrow">{t("Stories from the kitchen")}</p>
          <h1 className="rr-section-title">{t("The Recipe Rally Blog")}</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-[var(--dim)]">
            Kitchen stories, family recipes and tips from our cooks. Anyone can read — members can write.
          </p>
        </div>
        {signedIn ? (
          <button type="button" className={btnPrimary} onClick={() => go({ kind: "blogForm", slug: null })}>
            ✍️ Write a post
          </button>
        ) : (
          <button type="button" className={btnPrimary} onClick={() => go({ kind: "auth", mode: "up" })}>
            Join to write
          </button>
        )}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_280px]">
        <section aria-label="Blog posts">
          {blog.isPending && <p className="text-[var(--dim)]">{t("Loading the blog…")}</p>}
          {blog.error && <p className="text-[var(--accent)]">Couldn't load the blog. Pull to retry.</p>}
          {blog.data && posts.length === 0 && (
            <div className="rr-card p-8 text-center">
              <img src="/logo.webp" alt="" className="mx-auto h-16 w-16 rounded-2xl object-cover" />
              <h2 className="font-display mt-3 text-xl font-bold">{t("No blog posts yet — be the first")}</h2>
              <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[var(--dim)]">
                {blog.data.available
                  ? "Tell us about the recipe your family asks for, the kitchen disaster you survived, or the trick that changed your cooking."
                  : "The blog is almost ready — check back soon, or be ready with your first kitchen story."}
              </p>
              {signedIn && blog.data.available && (
                <button type="button" className={`${btnPrimary} mt-4`} onClick={() => go({ kind: "blogForm", slug: null })}>
                  Write the first post
                </button>
              )}
            </div>
          )}
          {posts.length > 0 && visible.length === 0 && (
            <p className="text-sm text-[var(--dim)]">No posts match that search yet — try another word or category.</p>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {visible.map((p) => (
              <BlogCard key={p.id} post={p} go={go} />
            ))}
          </div>
        </section>

        <aside className="space-y-4" aria-label="Blog sidebar">
          <div className="rr-card p-4">
            <h2 className="font-display text-lg font-semibold">{t("Search the blog")}</h2>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search posts or cooks…"
              aria-label="Search blog posts"
              className={`${inputCls} mt-2`}
            />
          </div>
          <div className="rr-card p-4">
            <h2 className="font-display text-lg font-semibold">{t("Categories")}</h2>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                className={`rr-chip ${category === "All" ? "rr-chip-active" : ""}`}
                onClick={() => setCategory("All")}
              >
                All ({posts.length})
              </button>
              {categoryCounts.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  className={`rr-chip ${category === c.name ? "rr-chip-active" : ""}`}
                  onClick={() => setCategory(c.name)}
                >
                  {c.name} ({c.count})
                </button>
              ))}
            </div>
          </div>
          {posts.length > 0 && (
            <div className="rr-card p-4">
              <h2 className="font-display text-lg font-semibold">{t("Recent posts")}</h2>
              <ul className="mt-2 space-y-2.5">
                {posts.slice(0, 5).map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="text-left text-sm leading-snug font-medium hover:text-[var(--accent)]"
                      onClick={() => go({ kind: "blogPost", slug: p.slug })}
                    >
                      {p.title}
                    </button>
                    <span className="block text-xs text-[var(--dim)]">
                      {p.author_name} · {blogDate(p.created_at)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {(home.data?.chefs.length ?? 0) > 0 && (
            <div className="rr-card p-4">
              <h2 className="font-display text-lg font-semibold">{t("Featured chefs")}</h2>
              <ul className="mt-2 space-y-2.5">
                {home.data?.chefs.slice(0, 5).map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      className="flex items-center gap-2 text-left"
                      onClick={() => go({ kind: "cook", userId: c.id })}
                    >
                      <span className="rr-avatar h-9 w-9 text-sm">
                        {c.avatar_url ? <img src={c.avatar_url} alt="" /> : c.name.slice(0, 1)}
                      </span>
                      <span>
                        <span className="block text-sm font-medium">{c.name}</span>
                        <span className="block text-xs text-[var(--dim)]">
                          {c.recipe_count} recipe{c.recipe_count === 1 ? "" : "s"}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function BlogPostView({ slug, go, signedIn }: { slug: string; go: (v: View) => void; signedIn: boolean }) {
  const queryClient = useQueryClient();
  const data = useQuery({ queryKey: ["blog-post", slug], queryFn: () => api.getBlogPost({ slug }) });
  const [comment, setComment] = useState("");
  const [commentError, setCommentError] = useState("");
  const [shareNote, setShareNote] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState<string>("Spam or advertising");
  const [reportNote, setReportNote] = useState("");
  const [reportSent, setReportSent] = useState(false);
  const post = data.data?.post;
  useEffect(() => {
    if (post) {
      setPageMeta({
        title: `${post.title} | Recipe Rally Blog`,
        description: post.excerpt || `${post.title} — a kitchen story on Recipe Rally.`,
        image: post.cover_url ?? undefined,
        url: `${SITE_URL}/blog/${post.slug}`,
        type: "article",
      });
    }
  }, [post]);
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["blog-post", slug] });
    queryClient.invalidateQueries({ queryKey: ["blog-posts"] });
  };
  const addComment = useMutation({
    mutationFn: () => api.addBlogComment({ post_id: post?.id as number, body: comment.trim() }),
    onSuccess: () => {
      setComment("");
      setCommentError("");
      invalidate();
    },
    onError: (e) => setCommentError(e.message),
  });
  const deleteComment = useMutation({
    mutationFn: (id: number) => api.deleteBlogComment({ id }),
    onSuccess: invalidate,
  });
  const deletePost = useMutation({
    mutationFn: () => api.deleteBlogPost({ id: post?.id as number }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["blog-posts"] });
      go({ kind: "blog" });
    },
  });
  const [translated, setTranslated] = useState<TranslatedPayload | null>(null);
  const report = useMutation({
    mutationFn: () =>
      api.reportBlogPost({ post_id: post?.id as number, reason: reportReason, note: reportNote.trim() }),
    onSuccess: () => {
      setShowReport(false);
      setReportSent(true);
    },
  });
  if (data.isPending) return <p className="text-[var(--dim)]">Loading post…</p>;
  if (!post) {
    return (
      <div className="rr-card mx-auto max-w-md p-6 text-center">
        <h1 className="font-display text-xl font-bold">{t("Post not found")}</h1>
        <p className="mt-2 text-sm text-[var(--dim)]">
          That blog post doesn't exist, is still a draft, or the link is wrong.
        </p>
        <button type="button" className={`${btnPrimary} mt-4`} onClick={() => go({ kind: "blog" })}>
          Back to the blog
        </button>
      </div>
    );
  }
  const sharePost = async () => {
    const url = `${SITE_URL}/blog/${post.slug}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: post.title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareNote("Link copied — paste it anywhere to share.");
    } catch {
      setShareNote(url);
    }
  };
  return (
    <article className="mx-auto max-w-3xl">
      <button type="button" className="text-sm font-medium text-[var(--accent)]" onClick={() => go({ kind: "blog" })}>
        ← Back to the blog
      </button>
      {post.cover_url && (
        <img src={post.cover_url} alt={post.title} className="mt-3 h-64 w-full rounded-[var(--radius)] object-cover sm:h-80" />
      )}
      <div className="rr-card mt-4 p-5 sm:p-7">
        <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">{post.category}</span>
        {post.status === "draft" && (
          <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
            Draft — only you can see this
          </span>
        )}
        <h1 className="font-display mt-3 text-3xl leading-tight font-bold sm:text-4xl">{translated?.title || post.title}</h1>
        {(translated?.excerpt || post.excerpt) && (
          <p className="mt-3 text-lg leading-relaxed text-[var(--dim)]">{translated?.excerpt || post.excerpt}</p>
        )}
        <div className="mt-4 border-y border-[var(--border)] py-3">
          <BlogAuthorLine post={post} go={go} />
        </div>
        <div className="mt-5">
          <BlogBody body={translated?.body || post.body} />
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-2">
          <button type="button" className={btnGhost} onClick={sharePost}>{t("Share")}</button>
          <ContentTranslate entityType="blog" entityId={post.id} onTranslated={setTranslated} />
          {post.mine && (
            <>
              <button type="button" className={btnGhost} onClick={() => go({ kind: "blogForm", slug: post.slug })}>
                Edit post
              </button>
              {confirmDelete ? (
                <>
                  <span className="text-sm text-[var(--dim)]">Delete this post for good?</span>
                  <button
                    type="button"
                    className={btnPrimary}
                    disabled={deletePost.isPending}
                    onClick={() => deletePost.mutate()}
                  >
                    Yes, delete
                  </button>
                  <button type="button" className={btnGhost} onClick={() => setConfirmDelete(false)}>
                    Keep it
                  </button>
                </>
              ) : (
                <button type="button" className={btnGhost} onClick={() => setConfirmDelete(true)}>{t("Delete")}</button>
              )}
            </>
          )}
          {!post.mine &&
            (reportSent ? (
              <span className="text-sm text-[var(--accent2)]">Thanks — James will take a look. ✓</span>
            ) : (
              <button
                type="button"
                className="text-sm text-[var(--dim)] hover:text-[var(--accent)]"
                onClick={() => (signedIn ? setShowReport(!showReport) : go({ kind: "auth" }))}
              >
                Report this post
              </button>
            ))}
          {shareNote && <span className="text-sm text-[var(--dim)]">{shareNote}</span>}
        </div>
        {showReport && (
          <form
            className="mt-4 space-y-3 rounded-lg border border-[var(--border)] p-4"
            onSubmit={(e) => {
              e.preventDefault();
              report.mutate();
            }}
          >
            <h2 className="font-display text-lg font-semibold">Report this post</h2>
            <label className="block">
              <span className="rr-label">Reason</span>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className={inputCls}
                aria-label="Report reason"
              >
                {BLOG_REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="rr-label">Anything else? (optional)</span>
              <textarea
                value={reportNote}
                onChange={(e) => setReportNote(e.target.value)}
                rows={2}
                maxLength={500}
                className={inputCls}
                aria-label="Report note"
              />
            </label>
            {report.isError && <p className="text-sm text-[var(--accent)]">{report.error.message}</p>}
            <div className="flex gap-2">
              <button type="submit" className={btnPrimary} disabled={report.isPending}>
                Send report
              </button>
              <button type="button" className={btnGhost} onClick={() => setShowReport(false)}>{t("Cancel")}</button>
            </div>
          </form>
        )}
      </div>

      <section className="rr-card mt-4 flex flex-wrap items-center gap-4 p-5" aria-label="About the author">
        <span className="rr-avatar h-16 w-16 text-xl">
          {post.author_avatar_url ? <img src={post.author_avatar_url} alt="" /> : post.author_name.slice(0, 1)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold tracking-wide text-[var(--dim)] uppercase">{t("Written by")}</p>
          <button
            type="button"
            className="font-display text-xl font-bold hover:text-[var(--accent)]"
            onClick={() => go({ kind: "cook", userId: post.author_key })}
          >
            {post.author_name}
            <TesterTitleChip title={post.author_title} />
          </button>
          {post.author_bio && <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">{post.author_bio}</p>}
        </div>
        {!post.mine &&
          (signedIn ? (
            <FollowButton userId={post.author_key} showCount />
          ) : (
            <button type="button" className={btnPrimary} onClick={() => go({ kind: "auth", mode: "up" })}>
              Join to follow
            </button>
          ))}
      </section>

      <section className="mt-8" aria-label="Comments">
        <h2 className="rr-section-title">Comments ({data.data?.comments.length ?? 0})</h2>
        <div className="mt-4 space-y-3">
          {(data.data?.comments ?? []).length === 0 && (
            <p className="text-sm text-[var(--dim)]">No comments yet — be the first to cheer this cook on.</p>
          )}
          {(data.data?.comments ?? []).map((c) => (
            <article key={c.id} className="rr-card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rr-avatar h-8 w-8 text-xs">
                  {c.author_avatar_url ? <img src={c.author_avatar_url} alt="" /> : c.author_name.slice(0, 1)}
                </span>
                <button
                  type="button"
                  className="font-medium hover:text-[var(--accent)]"
                  onClick={() => go({ kind: "cook", userId: c.author_key })}
                >
                  {c.author_name}
                </button>
                <TesterTitleChip title={c.author_title} />
                <span className="text-xs text-[var(--dim)]">{blogDate(c.created_at)}</span>
                {c.mine && (
                  <button
                    type="button"
                    className="ml-auto text-sm text-[var(--dim)] hover:text-[var(--accent)]"
                    disabled={deleteComment.isPending}
                    onClick={() => deleteComment.mutate(c.id)}
                  >{t("Delete")}</button>
                )}
              </div>
              <p className="mt-2 leading-relaxed whitespace-pre-wrap">{c.body}</p>
            </article>
          ))}
        </div>
        {signedIn ? (
          <form
            className="rr-card mt-4 p-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (comment.trim()) addComment.mutate();
            }}
          >
            <label className="block">
              <span className="rr-label">{t("Join the conversation")}</span>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                rows={3}
                maxLength={2000}
                placeholder="What did this story stir up for you?"
                className={inputCls}
                aria-label="Your comment"
              />
            </label>
            {commentError && <p className="mt-2 text-sm text-[var(--accent)]">{commentError}</p>}
            <button type="submit" className={`${btnPrimary} mt-3`} disabled={addComment.isPending || !comment.trim()}>
              Post comment
            </button>
          </form>
        ) : (
          <p className="mt-4 text-sm text-[var(--dim)]">
            <button type="button" className="font-medium text-[var(--accent)]" onClick={() => go({ kind: "auth", mode: "up" })}>{t("Join free")}</button>{" "}
            to comment and follow this cook.
          </p>
        )}
      </section>

      {(data.data?.related.length ?? 0) > 0 && (
        <section className="mt-10" aria-label="Related posts">
          <h2 className="rr-section-title">More {post.category.toLowerCase()}</h2>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            {data.data?.related.map((p) => (
              <BlogCard key={p.id} post={p} go={go} />
            ))}
          </div>
        </section>
      )}
    </article>
  );
}

function BlogFormView({ slug, go, signedIn }: { slug: string | null; go: (v: View) => void; signedIn: boolean }) {
  const queryClient = useQueryClient();
  const existing = useQuery({
    queryKey: ["blog-post", slug],
    queryFn: () => api.getBlogPost({ slug: slug as string }),
    enabled: slug !== null,
  });
  const [title, setTitle] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState<string>("Kitchen stories");
  const [cover, setCover] = useState<Photo | null>(null);
  const [removeCover, setRemoveCover] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  useEffect(() => {
    const p = existing.data?.post;
    if (p && !loaded) {
      setTitle(p.title);
      setExcerpt(p.excerpt);
      setBody(p.body);
      setCategory(p.category);
      setLoaded(true);
    }
  }, [existing.data, loaded]);
  const save = useMutation({
    mutationFn: (status: "draft" | "published") => {
      const args = {
        title: title.trim(),
        excerpt: excerpt.trim(),
        body: body.trim(),
        category: category as BlogCategory,
        status,
        ...(cover ? { cover } : {}),
      };
      return slug === null
        ? api.createBlogPost(args)
        : api.updateBlogPost({ id: existing.data?.post.id as number, ...args, keep_cover: !removeCover });
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["blog-posts"] });
      queryClient.invalidateQueries({ queryKey: ["blog-post", result.slug] });
      queryClient.invalidateQueries({ queryKey: ["user-blog-posts"] });
      go({ kind: "blogPost", slug: result.slug });
    },
    onError: (e) => setError(e.message),
  });
  if (!signedIn) return <AuthView onDone={() => go({ kind: "blogForm", slug })} />;
  if (slug !== null && existing.isPending) return <p className="text-[var(--dim)]">Loading your post…</p>;
  if (slug !== null && !existing.data?.post) {
    return (
      <div className="rr-card mx-auto max-w-md p-6 text-center">
        <h1 className="font-display text-xl font-bold">{t("Post not found")}</h1>
        <p className="mt-2 text-sm text-[var(--dim)]">That draft doesn't exist, or it isn't yours to edit.</p>
        <button type="button" className={`${btnPrimary} mt-4`} onClick={() => go({ kind: "blog" })}>
          Back to the blog
        </button>
      </div>
    );
  }
  const submit = (status: "draft" | "published") => {
    setError("");
    if (!title.trim()) {
      setError("Give your post a title first.");
      return;
    }
    if (status === "published" && !body.trim()) {
      setError("Write a little something first — a published post needs a body. Or save it as a draft.");
      return;
    }
    save.mutate(status);
  };
  const insertMarker = (before: string, after = "") => {
    setBody((b) => `${b}${b && !b.endsWith("\n") ? "\n\n" : ""}${before}${after}`);
  };
  return (
    <div className="mx-auto max-w-3xl">
      <p className="rr-eyebrow">Recipe Rally Blog</p>
      <h1 className="rr-section-title">{slug === null ? "Write a blog post" : "Edit your post"}</h1>
      <form
        className="rr-card mt-5 space-y-4 p-5 sm:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          submit("published");
        }}
      >
        <label className="block">
          <span className="rr-label">Title</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={160}
            placeholder="e.g. The taco soup that raised us"
            className={inputCls}
            aria-label="Post title"
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="rr-label">{t("Category")}</span>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls} aria-label="Category">
              {BLOG_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <div>
            <PhotoPicker label="Cover photo (optional)" photo={cover} onChange={setCover} />
            {slug !== null && existing.data?.post.cover_url && !cover && (
              <label className="mt-2 flex items-center gap-2 text-sm text-[var(--dim)]">
                <input type="checkbox" checked={removeCover} onChange={(e) => setRemoveCover(e.target.checked)} />
                Remove the current cover photo
              </label>
            )}
          </div>
        </div>
        <label className="block">
          <span className="rr-label">Short summary (shows on the blog page)</span>
          <textarea
            value={excerpt}
            onChange={(e) => setExcerpt(e.target.value)}
            rows={2}
            maxLength={300}
            placeholder="One or two sentences that make a cook want to read on…"
            className={inputCls}
            aria-label="Short summary"
          />
        </label>
        <div>
          <span className="rr-label">Your story</span>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {(
              [
                ["Heading", "## "],
                ["Bold", "**your words**"],
                ["Italic", "*your words*"],
                ["List item", "- "],
                ["Quote", "> "],
              ] as const
            ).map(([label, marker]) => (
              <button key={label} type="button" className="rr-chip" onClick={() => insertMarker(marker)}>
                {label}
              </button>
            ))}
            <button type="button" className="rr-chip" onClick={() => setShowPreview(!showPreview)}>
              {showPreview ? "Hide preview" : "Preview"}
            </button>
          </div>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={14}
            maxLength={30000}
            placeholder={"Tell it like you'd tell it at the table.\n\nLeave a blank line between paragraphs. Start a line with ## for a heading, - for a list, > for a quote."}
            className={inputCls}
            aria-label="Post body"
          />
          <p className="mt-1 text-xs text-[var(--dim)]">
            {body.length.toLocaleString()} / 30,000 characters. Drafts stay private until you publish.
          </p>
        </div>
        {showPreview && (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4">
            <p className="text-xs font-semibold tracking-wide text-[var(--dim)] uppercase">Preview</p>
            <h2 className="font-display mt-2 text-2xl font-bold">{title || "Your title"}</h2>
            <div className="mt-3">
              <BlogBody body={body || "Your story will appear here…"} />
            </div>
          </div>
        )}
        {error && <p className="text-sm text-[var(--accent)]">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={btnPrimary} disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Publish post"}
          </button>
          <button type="button" className={btnGhost} disabled={save.isPending} onClick={() => submit("draft")}>
            Save as draft
          </button>
          <button type="button" className={btnGhost} onClick={() => go({ kind: "blog" })}>{t("Cancel")}</button>
        </div>
      </form>
    </div>
  );
}

// Blog tab for profile pages: your own tab includes drafts + a write
// button; another cook's tab shows their published posts.
function BlogTab({ userId, mine, go, signedIn }: { userId: string; mine: boolean; go: (v: View) => void; signedIn: boolean }) {
  const posts = useQuery({
    queryKey: ["user-blog-posts", userId],
    queryFn: () => api.listUserBlogPosts({ user_id: userId }),
  });
  if (posts.isPending) return <p className="mt-4 text-[var(--dim)]">Loading blog posts…</p>;
  const list = posts.data?.posts ?? [];
  return (
    <div className="mt-4">
      {mine && signedIn && posts.data?.available && (
        <button type="button" className={`${btnPrimary} mb-4`} onClick={() => go({ kind: "blogForm", slug: null })}>
          ✍️ Write a blog post
        </button>
      )}
      {list.length === 0 ? (
        <p className="text-sm text-[var(--dim)]">
          {mine
            ? "No blog posts yet. Tell a kitchen story — the blog is yours too."
            : "No blog posts yet."}{" "}
          <button type="button" className="font-medium text-[var(--accent)]" onClick={() => go({ kind: "blog" })}>
            Visit the blog
          </button>
          .
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {list.map((p) => (
            <BlogCard key={p.id} post={p} go={go} />
          ))}
        </div>
      )}
    </div>
  );
}


// ---------- app shell: header, footer, mobile tab bar (Phase A) ----------
// Social-recipe style layout in Recipe Rally branding: white header with
// logo left and menu, sign-in/join or avatar menu right; dark footer with
// about, quick links and socials; bottom tab bar on phones (web only —
// the Android app keeps the top nav so nothing fights the AdMob banner).

type NavItem = { kind: View["kind"]; label: string };
const NAV_ITEMS: NavItem[] = [
  { kind: "home", label: "Home" },
  { kind: "discover", label: "Recipes" },
  { kind: "blog", label: "Blog" },
  { kind: "feed", label: "Community" },
  { kind: "groups", label: "Groups" },
  { kind: "planner", label: "Planner" },
  { kind: "shopping", label: "Shopping" },
];

const SOCIAL_LINKS = [
  { label: "Facebook", short: "f", href: "https://www.facebook.com/profile.php?id=61596595835381" },
  { label: "Instagram @recipe.rally", short: "IG", href: "https://www.instagram.com/recipe.rally/" },
  { label: "TikTok @wickedone262", short: "TT", href: "https://www.tiktok.com/@wickedone262" },
  { label: "YouTube @RecipeRallyApp", short: "YT", href: "https://www.youtube.com/@RecipeRallyApp" },
  { label: "Pinterest @reciperally", short: "P", href: "https://www.pinterest.com/reciperally/" },
];

function NavIcon({ kind }: { kind: View["kind"] }) {
  const paths: Record<string, string> = {
    discover: "M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1Z",
    feed: "M21 12a8 8 0 0 1-8 8H4l2.3-2.9A8 8 0 1 1 21 12Z",
    groups: "M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm13 8v-1a4 4 0 0 0-3-3.9M15.5 3.1a4 4 0 0 1 0 7.8",
    planner: "M5 5h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm0 5h15M8 3v4M16 3v4",
    shopping: "M3 4h2l2.4 12.2a1.5 1.5 0 0 0 1.5 1.2h8.9a1.5 1.5 0 0 0 1.5-1.2L21 8H6m3 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm9 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z",
    profile: "M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm-8 9a8 8 0 0 1 16 0",
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={paths[kind] ?? paths.discover} />
    </svg>
  );
}

function SiteHeader({
  view, go, signedIn, ready,
}: {
  view: View;
  go: (v: View) => void;
  signedIn: boolean;
  ready: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const profile = useQuery({
    queryKey: ["profile"],
    queryFn: () => api.getProfile(),
    enabled: signedIn,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  const name = profile.data?.display_name ?? "Cook";
  const isActive = (item: NavItem) =>
    view.kind === item.kind ||
    (item.kind === "groups" && view.kind === "group") ||
    (item.kind === "discover" && view.kind === "recipe") ||
    (item.kind === "blog" && (view.kind === "blogPost" || view.kind === "blogForm"));
  return (
    <header className="rr-header no-print sticky top-0 z-20 pt-safe">
      <div className="mx-auto flex max-w-6xl items-center gap-2 px-3 py-2 sm:px-4">
        <button
          type="button"
          onClick={() => go({ kind: "home" })}
          className="flex shrink-0 cursor-pointer items-center gap-2"
          aria-label="Recipe Rally home"
        >
          <img src="/logo.webp" alt="" className="h-11 w-11 rounded-2xl object-cover" />
          <span className="font-display text-xl leading-none font-bold whitespace-nowrap">Recipe <span className="text-[var(--accent)]">Rally</span>
            <span className="mt-0.5 block font-sans text-[10px] font-semibold tracking-[0.16em] text-[var(--accent2)] uppercase">{t("Cook · Share · Rally")}</span>
          </span>
        </button>
        <nav className="ml-3 hidden items-center lg:flex" aria-label="Main">
          {NAV_ITEMS.map((item) => (
            <button
              key={t(item.label)}
              type="button"
              aria-current={isActive(item) ? "page" : undefined}
              onClick={() => go({ kind: item.kind } as View)}
              className={`rr-nav-link ${isActive(item) ? "rr-nav-link-active" : ""}`}
            >
              {t(item.label)}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <LanguagePicker signedIn={signedIn} compact />
          {ready &&
            (signedIn ? (
              <div className="relative">
                <button
                  type="button"
                  className="flex cursor-pointer items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] py-1 pr-3 pl-1 shadow-sm"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen(!menuOpen)}
                >
                  <span className="rr-avatar h-9 w-9 text-sm">
                    {profile.data?.avatar_url ? (
                      <img src={profile.data.avatar_url} alt="" />
                    ) : (
                      name.slice(0, 1)
                    )}
                  </span>
                  <span className="hidden max-w-28 truncate text-sm font-semibold sm:block">{name}</span>
                  <span aria-hidden className="text-xs text-[var(--dim)]">▾</span>
                </button>
                {menuOpen && (
                  <div
                    role="menu"
                    className="rr-card absolute right-0 z-30 mt-2 w-52 p-1.5"
                    style={{ boxShadow: "var(--shadow-md)" }}
                  >
                    {(
                      [
                        { label: "My profile", view: { kind: "profile" } as View },
                        { label: "Add a recipe", view: { kind: "form", id: null } as View },
                        { label: "Write a blog post", view: { kind: "blogForm", slug: null } as View },
                        { label: "Meal planner", view: { kind: "planner" } as View },
                        { label: "Shopping list", view: { kind: "shopping" } as View },
                        { label: "Testers", view: { kind: "testers" } as View },
                      ]
                    ).map((entry) => (
                      <button
                        key={t(entry.label)}
                        type="button"
                        role="menuitem"
                        className="block w-full cursor-pointer rounded-lg px-3 py-2 text-left text-sm font-medium hover:bg-[var(--bg)]"
                        onClick={() => { setMenuOpen(false); go(entry.view); }}
                      >
                        {t(entry.label)}
                      </button>
                    ))}
                    <button
                      type="button"
                      role="menuitem"
                      className="block w-full cursor-pointer rounded-lg px-3 py-2 text-left text-sm font-medium text-[var(--accent)] hover:bg-[var(--bg)]"
                      onClick={async () => {
                        setMenuOpen(false);
                        await supabase.auth.signOut();
                        go({ kind: "home" });
                      }}
                    >{t("Sign out")}</button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <button
                  type="button"
                  className="rr-btn rr-btn-ghost"
                  onClick={() => go({ kind: "auth", mode: "in" })}
                >{t("Sign in")}</button>
                <button
                  type="button"
                  className="rr-btn rr-btn-primary"
                  onClick={() => go({ kind: "auth", mode: "up" })}
                >{t("Join free")}</button>
              </>
            ))}
        </div>
      </div>
      {/* Tablet / small screens: menu row under the logo bar. Phones use
          the bottom tab bar instead (web) or this row (Android app). */}
      <nav
        className={`${isNative ? "flex" : "hidden sm:flex"} mx-auto max-w-6xl items-center gap-0.5 overflow-x-auto px-3 pb-1.5 lg:hidden`}
        aria-label="Sections"
      >
        {NAV_ITEMS.map((item) => (
          <button
            key={t(item.label)}
            type="button"
            aria-current={isActive(item) ? "page" : undefined}
            onClick={() => go({ kind: item.kind } as View)}
            className={`rr-nav-link ${isActive(item) ? "rr-nav-link-active" : ""}`}
          >
            {t(item.label)}
          </button>
        ))}
        <button
          type="button"
          onClick={() => go({ kind: "profile" })}
          className={`rr-nav-link ${view.kind === "profile" ? "rr-nav-link-active" : ""}`}
        >{t("Profile")}</button>
      </nav>
    </header>
  );
}

function SiteFooter({ go }: { go: (v: View) => void }) {
  const year = new Date().getFullYear();
  const links: { label: string; view: View }[] = [
    { label: "Home", view: { kind: "home" } },
    { label: "Recipes", view: { kind: "discover" } },
    { label: "Blog", view: { kind: "blog" } },
    { label: "Community", view: { kind: "feed" } },
    { label: "Groups", view: { kind: "groups" } },
    { label: "Meal planner", view: { kind: "planner" } },
    { label: "Shopping list", view: { kind: "shopping" } },
    { label: "Testers", view: { kind: "testers" } },
  ];
  return (
    <footer className="rr-footer no-print">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-3">
        <div>
          <div className="flex items-center gap-2">
            <img src="/logo.webp" alt="" className="h-11 w-11 rounded-2xl object-cover" />
            <span className="font-display text-xl font-bold text-white">Recipe <span className="text-[#e88a6d]">Rally</span>
            </span>
          </div>
          <p className="mt-3 max-w-xs text-sm leading-relaxed text-[#cdbb9e]">
            The social kitchen for home cooks — share recipes, follow cooks you
            love, plan the week's menus and build shopping lists together.
            Free to join.
          </p>
          <div className="mt-4 flex gap-2">
            {SOCIAL_LINKS.map((s) => (
              <a
                key={s.label}
                href={s.href}
                target="_blank"
                rel="noreferrer"
                aria-label={s.label}
                title={s.label}
                className="rr-social-btn"
              >
                {s.short}
              </a>
            ))}
          </div>
        </div>
        <nav aria-label="Footer">
          <h3>{t("Quick links")}</h3>
          <ul className="space-y-2">
            {links.map((l) => (
              <li key={t(l.label)}>
                <button type="button" className="rr-footer-link" onClick={() => go(l.view)}>
                  {t(l.label)}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div>
          <h3>{t("Follow the Rally")}</h3>
          <ul className="space-y-2">
            {SOCIAL_LINKS.map((s) => (
              <li key={s.label}>
                <a href={s.href} target="_blank" rel="noreferrer">{s.label}</a>
              </li>
            ))}
            <li>
              <a href="/privacy-policy.html">{t("Privacy policy")}</a>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10">
        <p className="mx-auto max-w-6xl px-4 py-4 text-center text-xs text-[#a89372]">
          © {year} Recipe Rally · reciperally.com — made with love (and Rally) in Yakima, Washington.
        </p>
      </div>
    </footer>
  );
}

function MobileTabBar({ view, go }: { view: View; go: (v: View) => void }) {
  if (isNative) return null;
  const items: NavItem[] = [
    { kind: "home", label: "Home" },
    { kind: "feed", label: "Community" },
    { kind: "groups", label: "Groups" },
    { kind: "planner", label: "Planner" },
    { kind: "shopping", label: "Shopping" },
    { kind: "profile", label: "Profile" },
  ];
  return (
    <nav className="rr-bottom-nav no-print sm:hidden" aria-label="Main">
      {items.map((item) => {
        const active =
          view.kind === item.kind ||
          (item.kind === "groups" && view.kind === "group") ||
          (item.kind === "home" && view.kind === "recipe");
        return (
          <button
            key={t(item.label)}
            type="button"
            aria-current={active ? "page" : undefined}
            className={active ? "rr-bottom-active" : ""}
            onClick={() => go({ kind: item.kind } as View)}
          >
            <NavIcon kind={item.kind} />
            {t(item.label)}
          </button>
        );
      })}
    </nav>
  );
}

// ---------- app shell ----------
// Google Play closed-test opt-in link for the Android app.
const TESTER_OPTIN_URL = "https://play.google.com/apps/testing/com.reciperally.app";

// Play Console page for the closed-test tester list (same track as the
// opt-in link). "Add to Google" opens this — Google only lets an app add
// whole Google Groups to a test list, not individual emails, so the list
// itself is a paste-and-save in Play Console.
const PLAY_TESTERS_URL =
  "https://play.google.com/console/u/0/developers/8614278192129800411/app/4972209594888765617/tracks/4701047915371175875?tab=testers";

// Invite link for the testers' Discord server. Fill this in once the
// Recipe Rally Discord is made.
const DISCORD_REFERRAL_URL = "https://discord.gg/juTFY7GnA6";

function Testers({ signedIn, go }: { signedIn: boolean; go: (v: View) => void }) {
  const ownerEmail = useQuery({
    queryKey: ["session-email"],
    queryFn: async () => {
      const { data } = await supabase.auth.getUser();
      return data.user?.email ?? null;
    },
  });
  const isOwner = ownerEmail.data === "jdkillion0975@gmail.com";
  const status = useQuery({
    queryKey: ["tester-status"],
    queryFn: () => api.getMyTesterStatus(),
    enabled: signedIn,
  });
  const myProfile = useQuery({
    queryKey: ["profile"],
    queryFn: () => api.getProfile(),
    enabled: signedIn,
  });
  const queryClient = useQueryClient();
  const [requestError, setRequestError] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [discord, setDiscord] = useState("");
  const [reason, setReason] = useState("");
  const [title, setTitle] = useState("");
  useEffect(() => {
    if (myProfile.data && !fullName) setFullName(myProfile.data.display_name);
    if (ownerEmail.data && !email) setEmail(ownerEmail.data);
    if (status.data?.title && !title) setTitle(status.data.title);
  }, [myProfile.data, ownerEmail.data, status.data]);
  const requestAccess = useMutation({
    mutationFn: () =>
      api.requestTesterAccess({ full_name: fullName, email, discord_username: discord, reason }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["tester-status"] }),
    onError: (error) => setRequestError(error.message),
  });
  const saveTitle = useMutation({
    mutationFn: (t: string) => api.setMyTesterTitle({ title: t }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["tester-status"] }),
  });
  const hasAccess = isOwner || status.data?.isTester === true;
  const pending = status.data?.hasPendingRequest === true;

  return (
    <div>
      <div className="mx-auto max-w-2xl text-center">
        <img src="/logo.webp" alt="Recipe Rally" className="mx-auto h-20 w-20" />
        <h1 className="font-display mt-3 text-2xl font-bold">Become a Recipe Rally Tester</h1>
        <p className="mt-2 leading-relaxed text-[var(--dim)]">
          Recipe Rally is almost ready for the world — but first it needs real cooks to try it, break
          it, and tell us what to fix. Join the Android test and help shape the app before the full
          launch on January 1st.
        </p>
      </div>

      {!signedIn && (
        <div className="mx-auto mt-6 max-w-2xl text-center">
          <button type="button" className={btnPrimary} onClick={() => go({ kind: "auth" })}>
            Sign in to request tester access
          </button>
          <p className="mt-2 text-sm text-[var(--dim)]">Free account · Then ask James to make you a tester.</p>
        </div>
      )}

      {signedIn && status.isPending && (
        <p className="mx-auto mt-6 max-w-2xl text-center text-[var(--dim)]">Checking your tester status…</p>
      )}

      {signedIn && !status.isPending && hasAccess && (
        <>
          <div className="mx-auto mt-6 max-w-2xl text-center">
            <a href={TESTER_OPTIN_URL} target="_blank" rel="noreferrer" className={`${btnPrimary} inline-block px-6 py-3 text-base`}>
              Join the Android test
            </a>
            <p className="mt-2 text-sm text-[var(--dim)]">Free to join · Android only for now · Takes about a minute</p>
          </div>

          <section className="mx-auto mt-5 max-w-2xl rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
            <h2 className="font-display text-xl font-semibold">Your tester title</h2>
            <p className="mt-1 text-sm text-[var(--dim)]">Pick the title that shows with your username everywhere in the app.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <select
                value={title || "Beta Tester"}
                onChange={(e) => setTitle(e.target.value)}
                className={inputCls}
                aria-label="Tester title"
              >
                {TESTER_TITLES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={btnPrimary}
                disabled={saveTitle.isPending || title === status.data?.title}
                onClick={() => saveTitle.mutate(title || "Beta Tester")}
              >
                {saveTitle.isPending ? "Saving…" : "Save title"}
              </button>
            </div>
            {status.data?.title && (
              <p className="mt-2 text-sm">
                Your title: <TesterTitleChip title={status.data.title} />
              </p>
            )}
          </section>

          <section className="mx-auto mt-5 max-w-2xl rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
            <h2 className="font-display text-xl font-semibold">Tester downloads & tools</h2>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Everything testers need lives here — new test builds and tools will appear as they’re added.
            </p>
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] p-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">Android test build</p>
                  <p className="text-sm text-[var(--dim)]">Install the Recipe Rally test version from Google Play.</p>
                </div>
                <a href={TESTER_OPTIN_URL} target="_blank" rel="noreferrer" className={btnPrimary}>
                  Install test build
                </a>
              </div>
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] p-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">Testers’ Discord</p>
                  <p className="text-sm text-[var(--dim)]">Chat with the team, report bugs and swap feedback.</p>
                </div>
                {DISCORD_REFERRAL_URL ? (
                  <a href={DISCORD_REFERRAL_URL} target="_blank" rel="noreferrer" className={btnPrimary}>
                    Join the Discord
                  </a>
                ) : (
                  <button type="button" className={btnGhost} disabled>
                    Coming soon
                  </button>
                )}
              </div>
            </div>
          </section>

          <section className="mx-auto mt-8 max-w-2xl rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
            <h2 className="font-display text-xl font-semibold">How it works</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 leading-relaxed">
              <li>Tap “Join the Android test” above — it opens Google Play. Tap “Become a tester”, then install the app.</li>
              <li>Use it like a normal cook: add a recipe, plan your meals, build a shopping list.</li>
              <li>Found something broken or wrong? Tap “Report this recipe” on any recipe page, or email us at jdkillion0975@gmail.com.</li>
              <li>Stick to the free version while testing — please don’t buy Pro. If you’d like to help test the Pro upgrade, email us and we’ll arrange it so you’re never charged.</li>
            </ol>
          </section>

          <section className="mx-auto mt-5 max-w-2xl rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
            <h2 className="font-display text-xl font-semibold">What to try first</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 leading-relaxed">
              <li>Add one of your own recipes, with a photo if you like.</li>
              <li>Plan a week of meals and print the week view.</li>
              <li>Build a shopping list from your plan and check the cost estimate.</li>
              <li>Rate a recipe and leave a review with a photo of your dish.</li>
            </ul>
          </section>
        </>
      )}

      {signedIn && !status.isPending && !hasAccess && pending && (
        <p className="mx-auto mt-6 max-w-2xl text-center leading-relaxed">
          Request sent — James will approve you soon, and the test link will appear here.
        </p>
      )}

      {signedIn && !status.isPending && !hasAccess && !pending && (
        <form
          className="mx-auto mt-6 max-w-2xl rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5"
          onSubmit={(e) => {
            e.preventDefault();
            setRequestError("");
            requestAccess.mutate();
          }}
        >
          <h2 className="font-display text-xl font-semibold">Apply to become a tester</h2>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Tell us a little about yourself. James approves every tester — the test link shows up here once you’re in.
          </p>
          <label className="mt-4 block text-sm font-medium">
            Full name
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className={`${inputCls} mt-1`}
              placeholder="Your full name"
            />
          </label>
          <label className="mt-3 block text-sm font-medium">
            Email address used to register with Recipe Rally
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={`${inputCls} mt-1`}
              placeholder="you@example.com"
            />
          </label>
          <label className="mt-3 block text-sm font-medium">
            Discord username
            <input
              required
              value={discord}
              onChange={(e) => setDiscord(e.target.value)}
              className={`${inputCls} mt-1`}
              placeholder="yourname"
            />
          </label>
          <label className="mt-3 block text-sm font-medium">
            Why do you want to become a tester, and why would you be a good choice?
            <textarea
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={4}
              className={`${inputCls} mt-1`}
              placeholder="Tell us why…"
            />
          </label>
          <button type="submit" className={`${btnPrimary} mt-4`} disabled={requestAccess.isPending}>
            {requestAccess.isPending ? "Sending application…" : "Send application"}
          </button>
          {requestError && <p className="mt-2 text-sm text-[var(--accent)]">{requestError}</p>}
        </form>
      )}

      <p className="mx-auto mt-6 max-w-2xl text-center text-sm text-[var(--dim)]">
        Testers help Recipe Rally get ready for its full launch on January 1st, 2027. Thank you for
        cooking with us.
      </p>
    </div>
  );
}

export function App() {
  useI18n(); // re-render whole tree when language changes (Phase F)
  // Open the view the address bar points at (deep link), not always Discover.
  const [view, setView] = useState<View>(
    () => pathToView(window.location.pathname, window.location.search) ?? { kind: "home" },
  );
  const [proPreview, setProPreview] = useState(false);
  // Real Pro ownership (native purchase). On the web this stays false and
  // the preview toggle above is the only way to see the ad-free view.
  const [pro, setPro] = useState<boolean>(() => loadPro());
  const session = useSession();
  const go = (v: View) => {
    setView(v);
    pushPath(viewToPath(v));
    window.scrollTo({ top: 0 });
  };
  const adsOff = pro || proPreview;

  // Back/forward buttons and an unknown address: follow the address bar.
  useEffect(() => {
    if (pathToView(window.location.pathname, window.location.search) === null) {
      try {
        if (window.location.protocol.startsWith("http")) {
          window.history.replaceState(null, "", "/discover");
        }
      } catch {
        // Non-http context: leave the address alone.
      }
    }
    const onPop = () => {
      setView(pathToView(window.location.pathname, window.location.search) ?? { kind: "home" });
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Title + description + Open Graph tags for tab views. Recipe and group
  // pages set their own, richer meta once their data loads (see
  // RecipeDetail and GroupView), so they are skipped here — a parent effect
  // would otherwise overwrite the child's specific tags.
  useEffect(() => {
    if (view.kind === "recipe" || view.kind === "group" || view.kind === "cook" || view.kind === "blogPost") return;
    const base = PAGE_META[view.kind];
    if (!base) return;
    setPageMeta({ ...base, url: `${SITE_URL}${viewToPath(view).split("?")[0]}` });
  }, [view]);

  // Native Android only: initialise ads and billing once at launch, then
  // re-check Google Play for an existing Pro purchase. No-ops on the web.
  useEffect(() => {
    if (!isNative) return;
    void initAds();
    void initBilling().then(async (ready) => {
      if (ready) {
        const owned = await ownsPro();
        if (owned) {
          savePro(true);
          setPro(true);
        }
      }
    });
  }, []);

  // Native Android only: the bottom banner follows the screen and Pro state,
  // and each screen is logged to Firebase Analytics. No-ops on the web.
  useEffect(() => {
    if (!isNative) return;
    void logScreen(view.kind);
    const bannerScreens: View["kind"][] = ["discover", "planner", "shopping", "feed", "profile"];
    if (pro) {
      void removeBannerAd();
    } else if (adsOff || !bannerScreens.includes(view.kind)) {
      void hideBannerAd();
    } else {
      void showBannerAd();
    }
  }, [view, adsOff, pro]);

  // Supabase credentials come from .env — without them the app cannot load
  // or save anything. This screen only appears until deploy is finished.
  if (!isConfigured) {
    return (
      <div className="mx-auto max-w-md px-4 pt-16">
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
          <h1 className="font-display text-2xl font-bold">Recipe Rally isn't connected yet</h1>
          <p className="mt-2 leading-relaxed">
            This copy needs its Supabase keys before it can load or save anything. Add
            <code className="mx-1 rounded bg-[var(--space-surface-alt)] px-1 py-0.5 text-sm">VITE_SUPABASE_URL</code>
            and
            <code className="mx-1 rounded bg-[var(--space-surface-alt)] px-1 py-0.5 text-sm">VITE_SUPABASE_ANON_KEY</code>
            to the <code className="rounded bg-[var(--space-surface-alt)] px-1 py-0.5 text-sm">.env</code> file
            (see <code className="rounded bg-[var(--space-surface-alt)] px-1 py-0.5 text-sm">.env.example</code>) and
            rebuild, or set them in Vercel's environment variables.
          </p>
        </div>
      </div>
    );
  }

  // The cook clicked the link in a password-reset email: show the
  // new-password form instead of the normal screens.
  if (session.recovery) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
        <div aria-hidden className="safe-area-top" />
        <main className="mx-auto max-w-5xl px-4 pt-10 pb-10">
          <ResetPasswordView
            onDone={() => {
              session.clearRecovery();
              go({ kind: "discover" });
            }}
          />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <div aria-hidden className="safe-area-top" />
      <SiteHeader view={view} go={go} signedIn={session.signedIn} ready={session.ready} />
      <main className={`mx-auto max-w-6xl px-3 pt-5 sm:px-4 ${isNative ? "pb-10" : "pb-24 sm:pb-10"}`}>
        {view.kind === "home" && <Home go={go} signedIn={session.signedIn} />}
        {view.kind === "discover" && (
          <Discover key={view.query ?? ""} go={go} adsOff={adsOff} signedIn={session.signedIn} initialQuery={view.query ?? ""} />
        )}
        {view.kind === "recipe" && <RecipeDetail key={view.id} id={view.id} go={go} signedIn={session.signedIn} />}
        {view.kind === "planner" && <Planner go={go} signedIn={session.signedIn} />}
        {view.kind === "shopping" && <Shopping signedIn={session.signedIn} />}
        {view.kind === "feed" && <Feed go={go} signedIn={session.signedIn} />}
        {view.kind === "groups" && <GroupsView go={go} signedIn={session.signedIn} />}
        {view.kind === "group" && <GroupView key={view.id} id={view.id} go={go} signedIn={session.signedIn} />}
        {view.kind === "testers" && <Testers signedIn={session.signedIn} go={go} />}
        {view.kind === "cook" && <CookProfileView key={view.userId} userId={view.userId} go={go} signedIn={session.signedIn} />}
        {view.kind === "blog" && <BlogView go={go} signedIn={session.signedIn} />}
        {view.kind === "blogPost" && <BlogPostView key={view.slug} slug={view.slug} go={go} signedIn={session.signedIn} />}
        {view.kind === "blogForm" && <BlogFormView key={view.slug ?? "new"} slug={view.slug} go={go} signedIn={session.signedIn} />}
        {view.kind === "profile" && <ProfileView go={go} pro={pro} setPro={setPro} proPreview={proPreview} setProPreview={setProPreview} signedIn={session.signedIn} />}
        {view.kind === "form" && <RecipeForm id={view.id} go={go} signedIn={session.signedIn} />}
        {view.kind === "print" && <PrintView mode={view.mode} from={view.from} to={view.to} go={go} />}
        {view.kind === "auth" && (
          <AuthView key={view.mode ?? "in"} initialMode={view.mode ?? "in"} onDone={() => go({ kind: "feed" })} />
        )}
      </main>
      {view.kind !== "print" && <SiteFooter go={go} />}
      <MobileTabBar view={view} go={go} />
    </div>
  );
}
