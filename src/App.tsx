import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  REPORT_REASONS,
  TESTER_TITLES,
  type Plan,
  type Post,
  type Profile,
  type RecipeCard,
  type ShoppingData,
  type Tester,
} from "./api";
import { downscalePhoto } from "./lib/photos";
import { hideBannerAd, initAds, removeBannerAd, showBannerAd } from "./lib/ads";
import { logAppEvent, logScreen } from "./lib/analytics";
import { initBilling, ownsPro, purchasePro, restorePro, PRO_PRICE_LABEL } from "./lib/billing";
import { isNative } from "./lib/native";
import { loadPro, savePro } from "./lib/pro";
import { isConfigured, supabase } from "./supabase";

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
      <div className="mx-auto max-w-md text-center">
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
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
    );
  }

  return (
    <div className="mx-auto max-w-md">
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
        <img src="/logo.webp" alt="Recipe Rally" className="mx-auto h-16 w-16 rounded-2xl object-cover" />
        <h1 className="font-display mt-3 text-2xl font-bold">Set a new password</h1>
        <p className="mt-1 text-sm text-[var(--dim)]">
          You came here from the reset email — pick a new password for your Recipe Rally account.
        </p>
        <form className="mt-4 space-y-3" onSubmit={submit}>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">New password</span>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                aria-label="New password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                minLength={6}
                required
                className={`${inputCls} pr-16`}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-sm font-medium text-[var(--accent)]"
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Confirm new password</span>
            <div className="relative">
              <input
                type={showConfirm ? "text" : "password"}
                aria-label="Confirm new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Type your new password again"
                minLength={6}
                required
                className={`${inputCls} pr-16`}
              />
              <button
                type="button"
                aria-label={showConfirm ? "Hide password" : "Show password"}
                onClick={() => setShowConfirm(!showConfirm)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-sm font-medium text-[var(--accent)]"
              >
                {showConfirm ? "Hide" : "Show"}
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
  );
}

function AuthView({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"in" | "up">("in");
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
    <div className="mx-auto max-w-md">
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
        <img src="/logo.webp" alt="Recipe Rally" className="h-16 w-16 rounded-2xl object-cover" />
        <h1 className="font-display mt-3 text-2xl font-bold">
          {mode === "in" ? "Welcome back, cook" : "Join Recipe Rally"}
        </h1>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {mode === "in"
            ? "Sign in to add recipes, plan meals and keep your shopping lists."
            : "Free to join. Your recipes, planner and lists are yours — sign in with your email."}
        </p>
        {forgot ? (
          <div className="mt-4 space-y-3">
            <p className="text-sm leading-relaxed text-[var(--dim)]">
              Enter the email you signed up with and we&apos;ll send you a link to set a new password.
            </p>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Email</span>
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
              <span className="mb-1 block text-sm font-medium">Display name</span>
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
            <span className="mb-1 block text-sm font-medium">Email</span>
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
            <span className="mb-1 block text-sm font-medium">Password</span>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                aria-label="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                minLength={6}
                required
                className={`${inputCls} pr-16`}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-sm font-medium text-[var(--accent)]"
              >
                {showPassword ? "Hide" : "Show"}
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
            >
              Forgot password?
            </button>
          )}
          {mode === "up" && (
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Confirm password</span>
              <div className="relative">
                <input
                  type={showConfirm ? "text" : "password"}
                  aria-label="Confirm password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Type your password again"
                  minLength={6}
                  required
                  className={`${inputCls} pr-16`}
                />
                <button
                  type="button"
                  aria-label={showConfirm ? "Hide password" : "Show password"}
                  onClick={() => setShowConfirm(!showConfirm)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-sm font-medium text-[var(--accent)]"
                >
                  {showConfirm ? "Hide" : "Show"}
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
      <p className="mt-3 text-center text-sm text-[var(--dim)]">
        You can still browse recipes without signing in — an account is only needed to add, plan and save.
      </p>
    </div>
  );
}

type View =
  | { kind: "discover" }
  | { kind: "recipe"; id: number }
  | { kind: "planner" }
  | { kind: "shopping" }
  | { kind: "feed" }
  | { kind: "testers" }
  | { kind: "profile" }
  | { kind: "form"; id: number | null }
  | { kind: "print"; mode: "week" | "month"; from: string; to: string }
  | { kind: "auth" };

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
      <span className="mb-1 block text-sm font-medium">{label}</span>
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

const inputCls =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)]";
const btnPrimary =
  "inline-flex min-h-10 items-center justify-center rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const btnGhost =
  "inline-flex min-h-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-medium text-[var(--text)]";

// ---------- recipe card ----------
function TesterTitleChip({ title }: { title: string | null }) {
  if (!title) return null;
  return (
    <span className="ml-1 inline-block rounded-full border border-amber-500/60 bg-amber-100 px-2 py-0.5 align-middle text-[11px] font-bold whitespace-nowrap text-amber-800">
      {title}
    </span>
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

function RecipeCardView({ recipe, onOpen }: { recipe: RecipeCard; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="block w-full overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] text-left shadow-sm"
      aria-label={`Open recipe ${recipe.title}`}
    >
      {recipe.image_url ? (
        <img src={recipe.image_url} alt={recipe.title} className="h-44 w-full object-cover" loading="lazy" />
      ) : (
        <div className="flex h-44 w-full items-center justify-center bg-[var(--space-surface-alt)] text-4xl" aria-hidden>
          🍽️
        </div>
      )}
      <div className="p-3">
        <h3 className="font-display text-lg leading-snug font-semibold">{recipe.title}</h3>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          {recipe.category}
          {recipe.area ? ` · ${recipe.area}` : ""}
          {recipe.time_minutes ? ` · ${recipe.time_minutes} min` : ""}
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
          <span className="text-xs text-[var(--dim)]">
            by {recipe.author_name}
            <TesterTitleChip title={recipe.author_title} />
          </span>
        </div>
      </div>
    </button>
  );
}

// ---------- discover ----------
function Discover({
  go,
  adsOff,
  signedIn,
}: {
  go: (v: View) => void;
  adsOff: boolean;
  signedIn: boolean;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [diets, setDiets] = useState<("keto" | "gluten-free")[]>([]);
  const recipes = useQuery({
    queryKey: ["recipes", query, category, diets],
    queryFn: () => api.listRecipes({ query, category, diets }),
  });
  const toggleDiet = (d: "keto" | "gluten-free") =>
    setDiets((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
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
      <section className="mb-5 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] p-4">
        <h2 className="font-display text-lg font-semibold">Help test Recipe Rally</h2>
        <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
          The Android app launches January 1st — try it first and tell us what to fix.
        </p>
        <button type="button" className={`${btnPrimary} mt-3`} onClick={() => go({ kind: "testers" })}>
          Become a tester
        </button>
      </section>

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

      <div className="flex gap-2">
        <input
          aria-label="Search recipes"
          placeholder="Search recipes, ingredients, cuisines…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={inputCls}
        />
        <button type="button" className={btnPrimary} onClick={() => go(signedIn ? { kind: "form", id: null } : { kind: "auth" })}>
          + Add recipe
        </button>
      </div>

      {recipes.data && recipes.data.categories.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filter by category">
          {["All", ...recipes.data.categories].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              aria-pressed={category === c}
              className={`rounded-full px-3 py-1.5 text-sm font-medium ${
                category === c
                  ? "bg-[var(--accent)] text-white"
                  : "border border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Filter by diet">
        {(["keto", "gluten-free"] as const).map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => toggleDiet(d)}
            aria-pressed={diets.includes(d)}
            className={`rounded-full px-3 py-1.5 text-sm font-medium ${
              diets.includes(d)
                ? "bg-[var(--accent)] text-white"
                : "border border-[var(--border)] bg-[var(--surface)]"
            }`}
          >
            {d === "keto" ? "Keto" : "Gluten-free"}
          </button>
        ))}
        <span className="text-xs text-[var(--dim)]">
          Tags come from the ingredients listed — a starting point, not a medical guarantee.
        </span>
      </div>

      {/* On the web this is the ad slot (a placeholder until AdMob is live).
          On native Android the real AdMob banner is pinned to the bottom of
          the screen by the app shell, so this box is hidden there. */}
      {!isNative && !adsOff && (
        <div
          className="mt-4 rounded-[var(--radius)] border border-dashed border-[var(--border)] p-3 text-center text-sm text-[var(--dim)]"
          aria-label="Advertisement placeholder"
        >
          Ad · Free plan — cooking-related ads appear here. Pro removes them.
        </div>
      )}

      {recipes.isPending && <p className="mt-6 text-[var(--dim)]">Loading recipes…</p>}
      {recipes.error && <p className="mt-6 text-[var(--accent)]">Couldn't load recipes. Pull to retry.</p>}
      {recipes.data && recipes.data.recipes.length === 0 && (
        <div className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5 text-center">
          <p className="font-display text-lg font-semibold">The cookbook is still empty</p>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Load the starter library of community recipes from TheMealDB, or add your own first recipe.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button type="button" className={btnPrimary} disabled={seed.isPending} onClick={() => (signedIn ? seed.mutate() : go({ kind: "auth" }))}>
              {seed.isPending ? "Loading library…" : "Load community recipes"}
            </button>
            <button type="button" className={btnGhost} onClick={() => go(signedIn ? { kind: "form", id: null } : { kind: "auth" })}>
              Add your own recipe
            </button>
          </div>
          {seedError && <p className="mt-2 text-sm text-[var(--accent)]">{seedError}</p>}
        </div>
      )}
      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {recipes.data?.recipes.map((r) => (
          <RecipeCardView key={r.id} recipe={r} onOpen={() => go({ kind: "recipe", id: r.id })} />
        ))}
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

  const recipe = detail.data?.recipe;
  useEffect(() => {
    if (recipe && servings === null) setServings(recipe.servings);
  }, [recipe, servings]);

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

  if (detail.isPending) return <p className="text-[var(--dim)]">Loading recipe…</p>;
  if (detail.error || !recipe) return <p className="text-[var(--accent)]">That recipe couldn't be loaded.</p>;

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
      {recipe.image_url && (
        <img src={recipe.image_url} alt={recipe.title} className="h-64 w-full rounded-[var(--radius)] object-cover sm:h-80" />
      )}
      <h1 className="font-display mt-4 text-3xl font-bold">{recipe.title}</h1>
      <p className="mt-1 text-[var(--dim)]">
        {recipe.category}
        {recipe.area ? ` · ${recipe.area}` : ""} · by {recipe.author_name}
        <TesterTitleChip title={recipe.author_title} />
        {recipe.time_minutes ? ` · ${recipe.time_minutes} min` : ""}
      </p>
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
      {recipe.description && <p className="mt-3 leading-relaxed">{recipe.description}</p>}
      {recipe.source_url && (
        <p className="mt-2 text-sm text-[var(--dim)]">
          Source:{" "}
          <a href={recipe.source_url} target="_blank" rel="noreferrer" className="text-[var(--accent)] underline">
            {recipe.source === "wikibooks" ? "Wikibooks Cookbook" : recipe.source === "themealdb" ? "TheMealDB" : recipe.source}
          </a>
        </p>
      )}

      {recipe.mine && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={btnGhost} onClick={() => go({ kind: "form", id: recipe.id })}>
            Edit recipe
          </button>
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
              <h3 className="font-display text-lg font-semibold">Report this recipe</h3>
              <label className="mt-2 block">
                <span className="mb-1 block text-sm font-medium">What's wrong?</span>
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
                <span className="mb-1 block text-sm font-medium">What is wrong? (optional)</span>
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
                <button type="button" className={btnGhost} onClick={() => setShowReport(false)}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              className={btnGhost}
              onClick={() => (signedIn ? setShowReport(true) : go({ kind: "auth" }))}
            >
              Report this recipe
            </button>
          )}
        </div>
      )}

      <section className="mt-6 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-semibold">Ingredients</h2>
          <div className="flex items-center gap-2" aria-label="Adjust servings">
            <button
              type="button"
              aria-label="Fewer servings"
              className="h-9 w-9 rounded-full border border-[var(--border)] text-lg"
              onClick={() => setServings(Math.max(1, shownServings - 1))}
            >
              −
            </button>
            <span className="min-w-20 text-center text-sm font-medium">{shownServings} servings</span>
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
            <li key={i} className="flex gap-2 border-b border-[var(--border)] pb-1.5 last:border-0">
              <span className="min-w-24 font-medium">{scaleMeasure(ing.measure, factor)}</span>
              <span>{ing.name}</span>
            </li>
          ))}
        </ul>
      </section>

      {perServing && totals && (
        <section className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="font-display text-xl font-semibold">Nutrition per serving</h2>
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
        <h2 className="font-display text-xl font-semibold">Method</h2>
        <div className="mt-2 space-y-3 leading-relaxed">
          {recipe.instructions
            .split(/\r?\n+/)
            .filter((p) => p.trim())
            .map((p, i) => (
              <p key={i}>{p.trim()}</p>
            ))}
        </div>
      </section>

      {signedIn ? (
        <section className="mt-4 rounded-[var(--radius)] border border-[var(--accent2)] bg-[var(--surface)] p-4">
          <h2 className="font-display text-xl font-semibold">Add to your meal plan</h2>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Day</span>
            <input type="date" aria-label="Plan day" value={planDate} onChange={(e) => setPlanDate(e.target.value)} className={inputCls} />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Meal</span>
            <select aria-label="Plan meal" value={planMeal} onChange={(e) => setPlanMeal(e.target.value)} className={inputCls}>
              {["Breakfast", "Lunch", "Dinner", "Dessert", "Snack"].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <button type="button" className={btnPrimary} disabled={addPlan.isPending} onClick={() => addPlan.mutate()}>
            Add to plan
          </button>
        </div>
        {planAdded && <p className="mt-2 text-sm text-[var(--accent2)]">Added — its ingredients are on your shopping list for that week.</p>}
        </section>
      ) : (
        <section className="mt-4 rounded-[var(--radius)] border border-[var(--accent2)] bg-[var(--surface)] p-4">
          <h2 className="font-display text-xl font-semibold">Add to your meal plan</h2>
          <p className="mt-2 text-sm text-[var(--dim)]">Sign in to plan this meal and have its ingredients land on your shopping list.</p>
          <button type="button" className={`${btnPrimary} mt-3`} onClick={() => go({ kind: "auth" })}>
            Sign in — it's free
          </button>
        </section>
      )}

      <section className="mt-6">
        <h2 className="font-display text-xl font-semibold">Cooks' reviews</h2>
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
          <h3 className="font-display text-lg font-semibold">I made this</h3>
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
          <button type="submit" className={`${btnPrimary} mt-3`} disabled={rating === 0 || addReview.isPending}>
            Post review
          </button>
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
    </article>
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold">Meal planner</h1>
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
        <button type="button" className="text-sm font-medium text-[var(--accent)]" onClick={() => setAnchor(todayStr())}>
          Today
        </button>
      </div>

      <div className={`mt-4 grid gap-3 ${mode === "week" ? "md:grid-cols-2 xl:grid-cols-3" : "sm:grid-cols-2 lg:grid-cols-3"}`}>
        {days.map((day) => {
          const entries = [...(byDay.get(day) ?? [])].sort((a, b) => mealRank(a.meal_label) - mealRank(b.meal_label));
          const isToday = day === todayStr();
          return (
            <section
              key={day}
              className={`rounded-[var(--radius)] border bg-[var(--surface)] p-3 ${isToday ? "border-[var(--accent)]" : "border-[var(--border)]"}`}
            >
              <h2 className="font-display text-base font-semibold">
                {prettyDate(day)}
                {isToday && <span className="ml-2 rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs font-medium text-white">Today</span>}
              </h2>
              {entries.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">Nothing planned.</p>}
              <ul className="mt-2 space-y-2">
                {entries.map((p) => (
                  <li key={p.id} className="flex items-center gap-2">
                    {p.image_url && <img src={p.image_url} alt="" className="h-9 w-9 rounded-md object-cover" />}
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => go({ kind: "recipe", id: p.recipe_id })}>
                      <span className="block text-xs font-semibold tracking-wide text-[var(--accent2)] uppercase">{p.meal_label}</span>
                      <span className="block truncate text-sm font-medium">{p.recipe_title}</span>
                    </button>
                    <span className="text-xs text-[var(--dim)]">×{p.servings}</span>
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
                    <span className="mb-1 block text-sm font-medium">Meal</span>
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
                    <span className="mb-1 block text-sm font-medium">Recipe</span>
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
                    <span className="mb-1 block text-sm font-medium">Servings</span>
                    <input min={1} max={50} type="number" aria-label="Planned servings" value={servings} onChange={(e) => setServings(Number(e.target.value))} className={inputCls} />
                  </label>
                  <div className="flex gap-2">
                    <button type="submit" className={btnPrimary} disabled={recipeId === 0 || addPlan.isPending}>
                      Add
                    </button>
                    <button type="button" className={btnGhost} onClick={() => setAddFor(null)}>
                      Cancel
                    </button>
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
              <p className="text-sm text-[var(--dim)]">Nothing planned.</p>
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
      <h1 className="font-display text-2xl font-bold">Shopping list</h1>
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
              <span className="mb-1 block text-sm font-medium">From</span>
              <input type="date" aria-label="Shop from date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">To</span>
              <input type="date" aria-label="Shop to date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className={inputCls} />
            </label>
          </>
        )}
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Shopping at</span>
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

      {list.isPending && <p className="mt-4 text-[var(--dim)]">Building your list…</p>}
      {data && data.item_count === 0 && (
        <div className="mt-6 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5 text-center">
          <p className="font-display text-lg font-semibold">Nothing to buy yet</p>
          <p className="mt-1 text-sm text-[var(--dim)]">Plan some meals for these days and their ingredients land here automatically — or add an item below.</p>
        </div>
      )}
      {data && data.item_count > 0 && (
        <p className="mt-4 font-display text-lg font-semibold">
          {data.item_count} items · estimated total ${data.total_est.toFixed(2)}
        </p>
      )}
      {data?.sections.map((section) => (
        <section key={section.section} className="mt-4">
          <h2 className="font-display text-base font-semibold text-[var(--accent2)]">{section.section}</h2>
          <ul className="mt-2 divide-y divide-[var(--border)] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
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
          <button type="submit" className={btnPrimary} disabled={addCustom.isPending}>
            Add
          </button>
        </div>
        {newItemError && <p className="mt-1 text-sm text-[var(--accent)]">{newItemError}</p>}
      </form>
    </div>
  );
}

// ---------- feed ----------
function Feed({ go, signedIn }: { go: (v: View) => void; signedIn: boolean }) {
  const queryClient = useQueryClient();
  const posts = useQuery({ queryKey: ["posts"], queryFn: () => api.listPosts({ limit: 50 }) });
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
    },
  });
  const remove = useMutation({
    mutationFn: (pid: number) => api.deletePost({ id: pid }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["posts"] }),
  });

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="font-display text-2xl font-bold">Community table</h1>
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
            <span className="mb-1 block text-sm font-medium">About a recipe (optional)</span>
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
        {posts.data?.posts.length === 0 && (
          <p className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">
            No posts yet. Share your first cook, a photo from tonight's dinner, or a question.
          </p>
        )}
        {posts.data?.posts.map((p: Post) => (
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
                <button type="button" className="text-sm text-[var(--dim)]" onClick={() => remove.mutate(p.id)}>
                  Delete
                </button>
              )}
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
  if (profile.isPending) return <p className="text-[var(--dim)]">Loading your profile…</p>;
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
                <span className="mb-1 block text-sm font-medium">Display name</span>
                <input maxLength={80} aria-label="Display name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
                {nameError && <span className="mt-1 block text-sm text-[var(--accent)]">{nameError}</span>}
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Location</span>
                <input maxLength={80} aria-label="Location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Yakima, WA" className={inputCls} />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Bio</span>
                <textarea maxLength={500} aria-label="Bio" rows={3} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Tell other cooks about yourself…" className={inputCls} />
              </label>
              <PhotoPicker label="Profile photo" photo={avatar} onChange={setAvatar} />
              <PhotoPicker label="Cover photo (wallpaper)" photo={cover} onChange={setCover} />
              <button type="submit" className={btnPrimary} disabled={save.isPending}>
                Save profile
              </button>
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

      <h2 className="font-display mt-6 text-xl font-semibold">My recipes</h2>
      {mine.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">
          You haven't added a recipe yet.{" "}
          <button type="button" className="font-medium text-[var(--accent)]" onClick={() => go({ kind: "form", id: null })}>
            Add your first one
          </button>
          .
        </p>
      ) : (
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {mine.map((r) => (
            <RecipeCardView key={r.id} recipe={r} onOpen={() => go({ kind: "recipe", id: r.id })} />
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

// ---------- recipe form ----------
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
  const [timeMinutes, setTimeMinutes] = useState("");
  const [ingredients, setIngredients] = useState<{ name: string; measure: string }[]>([{ name: "", measure: "" }]);
  const [instructions, setInstructions] = useState("");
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
      setTimeMinutes(r.time_minutes ? String(r.time_minutes) : "");
      setIngredients(r.ingredients.length > 0 ? r.ingredients : [{ name: "", measure: "" }]);
      setInstructions(r.instructions);
      setFilled(true);
    }
  }, [id, existing.data, filled]);

  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        category,
        area: area.trim(),
        servings,
        time_minutes: timeMinutes ? Number(timeMinutes) : null,
        ingredients: ingredients.filter((i) => i.name.trim()),
        instructions: instructions.trim(),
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

  const valid = title.trim() && instructions.trim() && ingredients.some((i) => i.name.trim());

  if (!signedIn) return <AuthView onDone={() => go({ kind: "form", id })} />;

  return (
    <form
      className="mx-auto max-w-2xl space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) {
          setFormError("A recipe needs a title, at least one named ingredient, and the method before it can be saved.");
          return;
        }
        setFormError("");
        setSaveError("");
        save.mutate();
      }}
    >
      <h1 className="font-display text-2xl font-bold">{id !== null ? "Edit recipe" : "Add a recipe"}</h1>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Title</span>
        <input maxLength={120} aria-label="Recipe title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Grandma's chicken soup" className={inputCls} />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Short description</span>
        <input maxLength={600} aria-label="Recipe description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="One line about the dish" className={inputCls} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Category</span>
          <select aria-label="Recipe category" value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
            {["Beef", "Chicken", "Pork", "Seafood", "Pasta", "Vegetarian", "Vegan", "Dessert", "Breakfast", "Side", "Starter", "Miscellaneous"].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Cuisine / area</span>
          <input maxLength={60} aria-label="Recipe cuisine" value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. Mexican" className={inputCls} />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Servings</span>
          <input min={1} max={50} type="number" aria-label="Recipe servings" value={servings} onChange={(e) => setServings(Number(e.target.value))} className={inputCls} />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Time (minutes, optional)</span>
          <input min={0} max={1440} type="number" aria-label="Recipe time in minutes" value={timeMinutes} onChange={(e) => setTimeMinutes(e.target.value)} className={inputCls} />
        </label>
      </div>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">Ingredients</legend>
        <div className="space-y-2">
          {ingredients.map((ing, i) => (
            <div key={i} className="flex gap-2">
              <input
                aria-label={`Ingredient ${i + 1} amount`}
                placeholder="Amount — 2 cups"
                value={ing.measure}
                onChange={(e) => setIngredients(ingredients.map((x, j) => (j === i ? { ...x, measure: e.target.value } : x)))}
                className={`${inputCls} w-2/5`}
              />
              <input
                
                aria-label={`Ingredient ${i + 1} name`}
                placeholder="Ingredient name"
                value={ing.name}
                onChange={(e) => setIngredients(ingredients.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                className={inputCls}
              />
              <button
                type="button"
                aria-label={`Remove ingredient ${i + 1}`}
                className="px-2 text-[var(--dim)]"
                onClick={() => setIngredients(ingredients.filter((_, j) => j !== i))}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
        <button type="button" className="mt-2 text-sm font-medium text-[var(--accent)]" onClick={() => setIngredients([...ingredients, { name: "", measure: "" }])}>
          + Add ingredient
        </button>
      </fieldset>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Method</span>
        <textarea  aria-label="Recipe method" rows={8} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Step by step — one step per line works well." className={inputCls} />
      </label>
      <PhotoPicker label="Photo of the dish" photo={photo} onChange={setPhoto} />
      {id !== null && existing.data?.recipe.image_url && !photo && (
        <img src={existing.data.recipe.image_url} alt="Current recipe photo" className="h-36 w-full rounded-lg object-cover" />
      )}
      {formError && <p className="text-sm text-[var(--accent)]">{formError}</p>}
      {saveError && <p className="text-sm text-[var(--accent)]">{saveError}</p>}
      <div className="flex gap-2">
        <button type="submit" className={btnPrimary} disabled={save.isPending}>
          {id !== null ? "Save changes" : "Publish recipe"}
        </button>
        <button type="button" className={btnGhost} onClick={() => (id !== null ? go({ kind: "recipe", id }) : go({ kind: "discover" }))}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// ---------- app shell ----------
const TABS: { kind: View["kind"]; label: string }[] = [
  { kind: "discover", label: "Discover" },
  { kind: "planner", label: "Planner" },
  { kind: "shopping", label: "Shopping" },
  { kind: "feed", label: "Community" },
  { kind: "profile", label: "Profile" },
  { kind: "testers", label: "Testers" },
];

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
  const [view, setView] = useState<View>({ kind: "discover" });
  const [proPreview, setProPreview] = useState(false);
  // Real Pro ownership (native purchase). On the web this stays false and
  // the preview toggle above is the only way to see the ad-free view.
  const [pro, setPro] = useState<boolean>(() => loadPro());
  const session = useSession();
  const go = (v: View) => {
    setView(v);
    window.scrollTo({ top: 0 });
  };
  const activeTab = TABS.some((t) => t.kind === view.kind) ? view.kind : "discover";
  const adsOff = pro || proPreview;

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
      <nav className="no-print sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--bg)]/95 pt-safe backdrop-blur" aria-label="Main">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-1 gap-y-1 px-3 py-2">
          <span className="font-display mr-2 shrink-0 text-lg font-bold whitespace-nowrap">
            Recipe <span className="text-[var(--accent)]">Rally</span>
          </span>
          {TABS.map((t) => (
            <button
              key={t.kind}
              type="button"
              aria-current={activeTab === t.kind ? "page" : undefined}
              onClick={() => go({ kind: t.kind } as View)}
              className={`rounded-full px-3 py-2 text-sm font-semibold whitespace-nowrap sm:px-4 ${
                activeTab === t.kind ? "bg-[var(--accent)] text-white" : "text-[var(--dim)]"
              }`}
            >
              {t.label}
            </button>
          ))}
          <span className="ml-auto">
            {session.ready &&
              (session.signedIn ? (
                <button
                  type="button"
                  className="rounded-full px-3 py-2 text-sm font-semibold text-[var(--dim)]"
                  onClick={async () => {
                    await supabase.auth.signOut();
                    go({ kind: "discover" });
                  }}
                >
                  Sign out
                </button>
              ) : (
                <button
                  type="button"
                  className="rounded-full bg-[var(--accent)] px-3 py-2 text-sm font-semibold text-white"
                  onClick={() => go({ kind: "auth" })}
                >
                  Sign in
                </button>
              ))}
          </span>
        </div>
      </nav>
      <main className="mx-auto max-w-5xl px-4 pt-4 pb-10">
        {view.kind === "discover" && <Discover go={go} adsOff={adsOff} signedIn={session.signedIn} />}
        {view.kind === "recipe" && <RecipeDetail key={view.id} id={view.id} go={go} signedIn={session.signedIn} />}
        {view.kind === "planner" && <Planner go={go} signedIn={session.signedIn} />}
        {view.kind === "shopping" && <Shopping signedIn={session.signedIn} />}
        {view.kind === "feed" && <Feed go={go} signedIn={session.signedIn} />}
        {view.kind === "testers" && <Testers signedIn={session.signedIn} go={go} />}
        {view.kind === "profile" && <ProfileView go={go} pro={pro} setPro={setPro} proPreview={proPreview} setProPreview={setProPreview} signedIn={session.signedIn} />}
        {view.kind === "form" && <RecipeForm id={view.id} go={go} signedIn={session.signedIn} />}
        {view.kind === "print" && <PrintView mode={view.mode} from={view.from} to={view.to} go={go} />}
        {view.kind === "auth" && <AuthView onDone={() => go({ kind: "discover" })} />}
      </main>
    </div>
  );
}
