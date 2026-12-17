import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { accountApi } from "../services/api";
import { Alert, Button, CircularProgress, IconButton, InputAdornment, TextField } from "@mui/material";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import SiteHeader from "../components/SiteHeader";
import "./authPage.css";

interface Props {
  mode: "login" | "register";
}

export default function AuthPage({ mode }: Props) {
  const [visible, setVisible] = useState(false);
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setVisible(false);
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

  const register = mode === "register";
  const title = register ? "Create account" : "Sign in";
  return <>
    <SiteHeader/>
    <main className="auth-main">
      <aside className="auth-art" aria-hidden="true">
        <div className="auth-ring"/>
        <img src="/previews/left_jab.webp" alt=""/>
        <div>
          <span className="eyebrow">Motion Studio</span>
          <h2>Your motion library,<br/>ready for the next take.</h2>
        </div>
      </aside>
      <section className="auth-panel" aria-labelledby="auth-title">
        <h1 id="auth-title">{title}</h1>
        <p>{register ? "Keep your motion plans in a private library and create with AI." : "Welcome back. Pick up where you left off."}</p>
        {checking ? <CircularProgress size={24}/> : <form onSubmit={handleSubmit} className="auth-form">
          {error && <Alert severity="error">{error}</Alert>}
          <TextField id="auth-email" label="Email" type="email" autoComplete="email" required size="medium" slotProps={{htmlInput:{maxLength:254}}} value={email} onChange={e => setEmail(e.target.value)} />
          <TextField id="auth-password" label="Password" type={visible ? "text" : "password"}
            autoComplete={register ? "new-password" : "current-password"} required size="medium"
            helperText={register ? "Use at least 12 characters." : undefined}
            slotProps={{htmlInput:{minLength:12,maxLength:128},input:{endAdornment:
              <InputAdornment position="end"><IconButton aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={19}/> : <Eye size={19}/>}</IconButton></InputAdornment>}}}
            value={password} onChange={e => setPassword(e.target.value)} />
          {register && <TextField id="auth-confirm" label="Confirm password" type={visible ? "text" : "password"} size="medium"
            autoComplete="new-password" required slotProps={{htmlInput:{minLength:12,maxLength:128}}} value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} />}
          <Button type="submit" variant="contained" disabled={busy} endIcon={<ArrowRight size={18}/>}>{busy ? "Please wait…" : title}</Button>
        </form>}
        <p className="auth-footnote">{register ? "Already have an account?" : "New to Motion Studio?"} <Link to={register ? "/login" : "/signup"}>{register ? "Sign in" : "Create account"}</Link></p>
      </section>
    </main>
  </>;
}
