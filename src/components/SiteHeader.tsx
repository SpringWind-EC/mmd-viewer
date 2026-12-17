import { useEffect, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { Alert, Button, Dialog, DialogContent, DialogTitle, IconButton, Snackbar } from "@mui/material";
import { BookOpen, Box, CircleUserRound, CodeXml, LayoutGrid, LogOut, Menu, X } from "lucide-react";
import { accountApi, type Account } from "../services/api";
import "./siteHeader.css";

export default function SiteHeader({ user }: { user?: Account | null }) {
  const [account, setAccount] = useState<Account | null>(user ?? null);
  const [dialog, setDialog] = useState<"guide" | "menu" | null>(null);
  const [error, setError] = useState("");
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (user !== undefined) { setAccount(user); return; }
    let active = true;
    accountApi.me().then(({ user }) => { if (active) setAccount(user); }).catch(() => { if (active) setAccount(null); });
    return () => { active = false; };
  }, [user, location.pathname]);

  async function signOut() {
    try {
      await accountApi.logout();
      setAccount(null);
      navigate("/login", { replace: true });
    } catch (cause) { setError((cause as Error).message); }
  }

  const links = <>
    <NavLink to="/MMD"><Box size={17}/>Studio</NavLink>
    <NavLink to="/library"><LayoutGrid size={17}/>Library</NavLink>
    {import.meta.env.DEV && <NavLink to="/dev"><CodeXml size={17}/>Dev lab</NavLink>}
    <button onClick={() => setDialog("guide")}><BookOpen size={17}/>Guide</button>
  </>;
  const actions = account ? <>
    <Button component={Link} to="/profile" color="inherit" startIcon={<CircleUserRound size={18}/>}>My profile</Button>
    <Button color="inherit" onClick={signOut} startIcon={<LogOut size={16}/>}>Sign out</Button>
  </> : <>
    <Button component={Link} to="/login" color="inherit">Sign in</Button>
    <Button component={Link} to="/signup" variant="contained">Create account</Button>
  </>;

  return <header className="site-header">
    <Link className="site-brand" to="/MMD"><img src="/favicon.svg" alt=""/>Motion Studio</Link>
    <nav className="site-nav" aria-label="Main navigation">{links}</nav>
    <div className="account-actions">{actions}</div>
    <div className="mobile-nav"><IconButton aria-label="Open menu" onClick={() => setDialog("menu")}><Menu/></IconButton></div>
    <Dialog open={!!dialog} onClose={() => setDialog(null)} fullWidth maxWidth="sm" aria-labelledby="nav-title">
      <DialogTitle id="nav-title" className="row between">{dialog === "menu" ? "Motion Studio" : "Studio guide"}
        <IconButton aria-label="Close" onClick={() => setDialog(null)}><X size={20}/></IconButton>
      </DialogTitle>
      <DialogContent>
        {dialog === "menu" ? <div className="menu-links" onClick={event => {
          if ((event.target as HTMLElement).closest("a")) setDialog(null);
        }}>{links}{actions}</div> :
        <div className="guide">
          <h3>Try a motion</h3>
          <p>Choose a starter in the composer or open the <Link to="/library" onClick={() => setDialog(null)}>motion library</Link>. Use Builder to adjust duration and intensity, then apply your changes. Drag the timeline to a pose or turn on repeat to study a transition.</p>
          <h3>Inspect the stage</h3>
          <p>Drag to orbit, scroll or pinch to zoom, and right-drag or use two fingers to pan. Reset view brings the model back to center. Press Space to play or pause and Esc to leave focus view.</p>
          <h3>Make it your own</h3>
          <p>Manual JSON runs locally. Edit a starter’s duration or action, then apply it with Ctrl or ⌘ + Enter. Drop a JSON file to play a plan, sequence, keyframes or converted VMD data.</p>
          <h3>Describe movement with AI</h3>
          <p>Sign in and describe the gesture, side and timing. Generate a plan to save it later. Say “from that pose” to continue a held plan. Raw motion produces direct keyframes. Each request uses OpenAI credits.</p>
          <h3>Keep your work</h3>
          <p>Save a plan in My profile or download the current animation as VMD. Raw clips can only be downloaded. Unsaved work is lost on refresh.</p>
        </div>}
      </DialogContent>
    </Dialog>
    <Snackbar open={!!error} onClose={() => setError("")}><Alert severity="error">{error}</Alert></Snackbar>
  </header>;
}
