import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { accountApi, type Account } from "../services/api";
import "./siteHeader.css";

export default function SiteHeader({ user: providedUser, overlay = false }: { user?: Account | null; overlay?: boolean }) {
  const [account, setAccount] = useState<Account | null>(providedUser ?? null);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (providedUser !== undefined) { setAccount(providedUser); return; }
    let active = true;
    accountApi.me().then(({ user }) => { if (active) setAccount(user); }).catch(() => { if (active) setAccount(null); });
    return () => { active = false; };
  }, [providedUser, location.pathname]);

  async function signOut() {
    try {
      await accountApi.logout();
      setAccount(null);
      navigate("/login", { replace: true });
    } catch { /* The current page can report an API error on its next request. */ }
  }

  return <header className={`site-header${overlay ? " site-header-overlay" : ""}`}>
    <Link className="site-brand" to="/MMD"><span className="site-brand-symbol" aria-hidden="true"><i /><i /><i /></span><span>motion<span>studio</span></span></Link>
    <nav className="site-nav" aria-label="Main navigation">
      <Link to="/MMD" className={location.pathname === "/MMD" ? "is-active" : ""}>Studio</Link>
      {account ? <>
        <Link to="/profile" className={location.pathname === "/profile" ? "is-active" : ""}>My profile</Link>
        <button type="button" onClick={signOut}>Sign out</button>
      </> : <>
        <Link to="/login" className={location.pathname === "/login" ? "is-active" : ""}>Sign in</Link>
        <Link to="/signup" className="site-nav-cta">Create account <span aria-hidden="true">↗</span></Link>
      </>}
    </nav>
  </header>;
}
