import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { accountApi } from "../services/api";
import SiteHeader from "../components/SiteHeader";
import "./authPage.css";

interface Props {
  mode: "login" | "register";
}

export default function AuthPage({ mode }: Props) {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPassword("");
    setConfirmPassword("");
    setError(null);
  }, [mode]);

  useEffect(() => {
    let active = true;
    accountApi.me()
      .then(({ user }) => { if (active && user) navigate("/profile", { replace: true }); })
      .catch(() => { /* The form can still report an API error on submit. */ })
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, [navigate]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (mode === "register" && password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "register") await accountApi.register(email.trim(), password);
      else await accountApi.login(email.trim(), password);
      navigate("/profile", { replace: true });
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <SiteHeader />
      <div className="auth-main">
        <aside className="auth-showcase" aria-hidden="true">
          <span className="auth-showcase-label">THE ART OF MOVEMENT</span>
          <div className="auth-orbit"><span className="auth-orbit-center">✳</span><span className="auth-orbit-dot auth-orbit-dot-one" /><span className="auth-orbit-dot auth-orbit-dot-two" /></div>
          <h2>Every great motion<br />starts with an idea.</h2>
          <p>Shape, save, and revisit your motion plans in one creative space.</p>
          <div className="auth-showcase-index">01 — CREATE &nbsp;&nbsp; 02 — REFINE &nbsp;&nbsp; 03 — MOVE</div>
        </aside>
        <section className="auth-panel" aria-labelledby="auth-title">
          <span className="auth-kicker">YOUR STUDIO STARTS HERE</span>
          <h1 id="auth-title">{mode === "register" ? "Create account" : "Sign in"}</h1>
          <p className="auth-subtitle">{mode === "register" ? "Create your space to save and manage every motion." : "Welcome back. Your motions are waiting for you."}</p>
          <nav className="auth-tabs" aria-label="Account pages">
            <Link to="/login" aria-current={mode === "login" ? "page" : undefined}>Sign in</Link>
            <Link to="/signup" aria-current={mode === "register" ? "page" : undefined}>Create account</Link>
          </nav>
          {checking ? <p className="auth-status">Checking account...</p> : (
            <form onSubmit={handleSubmit} className="auth-form">
              {error && <p className="auth-error" role="alert">{error}</p>}
              <label htmlFor="auth-email">Email</label>
              <input id="auth-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
              <label htmlFor="auth-password">Password</label>
              <input id="auth-password" type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} required minLength={12} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} />
              {mode === "register" && (
                <>
                  <p className="auth-hint">Use at least 12 characters.</p>
                  <label htmlFor="auth-confirm">Confirm password</label>
                  <input id="auth-confirm" type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
                </>
              )}
              <button type="submit" disabled={busy}>{busy ? "Please wait..." : mode === "register" ? "Create account" : "Sign in"}</button>
            </form>
          )}
          <p className="auth-footnote">{mode === "register" ? "Already have an account?" : "New to Motion Studio?"} <Link to={mode === "register" ? "/login" : "/signup"}>{mode === "register" ? "Sign in" : "Create an account"}</Link></p>
        </section>
      </div>
    </main>
  );
}
