import { useEffect, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Alert, Avatar, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, InputAdornment, LinearProgress, Paper, TextField, Tooltip } from "@mui/material";
import { ArrowUpRight, Bookmark, Clapperboard, FolderOpen, Pencil, Search, Trash2 } from "lucide-react";
import SiteHeader from "../components/SiteHeader";
import { accountApi, planApi, type Account, type SavedPlan } from "../services/api";
import type { MotionDraft } from "../types/motion-draft";
import "./profilePage.css";

export default function ProfilePage({ draft, setDraft }: { draft: MotionDraft; setDraft: Dispatch<SetStateAction<MotionDraft>> }) {
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<SavedPlan | null>(null);
  const navigate = useNavigate();
  const [user, setUser] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [plans, setPlans] = useState<SavedPlan[]>([]);
  const [nickname, setNickname] = useState("");
  const [draftTitle, setDraftTitle] = useState(draft.title || "Untitled motion");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    accountApi.me().then(async (account) => {
      if (!account.user) return { account, library: { plans: [] as SavedPlan[] } };
      return { account, library: await planApi.list() };
    })
      .then(({ account, library }) => {
        if (!active) return;
        if (!account.user) { navigate("/login", { replace: true }); return; }
        setUser(account.user);
        setNickname(account.user.nickname || account.user.email.split("@")[0]);
        setPlans(library.plans);
      })
      .catch((cause: Error) => { if (active) setError(cause.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [navigate]);

  async function saveNickname(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await accountApi.updateProfile(nickname.trim());
      setUser(result.user); setNickname(result.user.nickname); setNotice("Nickname updated.");
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }

  async function saveDraft() {
    if (!draft.plan || !draftTitle.trim()) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await planApi.create(draftTitle.trim(), draft.plan);
      setPlans((current) => [result.plan, ...current]);
      setDraft((current) => ({ ...current, title: result.plan.title }));
      setNotice("Motion plan saved to your library.");
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }

  async function renamePlan(item: SavedPlan) {
    if (!editingTitle.trim()) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await planApi.update(item.id, editingTitle.trim(), item.plan);
      setPlans((current) => current.map((plan) => plan.id === item.id ? result.plan : plan));
      setEditingId(null); setNotice("Plan renamed.");
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }

  async function deletePlan(item: SavedPlan) {
    setDeleting(null);
    setBusy(true); setError(null); setNotice(null);
    try {
      await planApi.delete(item.id);
      setPlans((current) => current.filter((plan) => plan.id !== item.id));
      setNotice("Plan deleted.");
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }

  function openPlan(item: SavedPlan) {
    setDraft((current) => ({ plan: item.plan, title: item.title, revision: current.revision + 1 }));
    navigate("/MMD");
  }

  const matches = plans.filter(item => item.title.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <SiteHeader user={user} />
    <main className="page-shell">
      <div className="page-heading">
        <div className="eyebrow">Your workspace</div>
        <h1>My profile</h1>
      </div>
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {notice && <Alert severity="success" role="status" onClose={() => setNotice(null)}>{notice}</Alert>}
      {loading ? <LinearProgress/> : user && <div className="profile-grid">
        <Paper component="aside" variant="outlined" className="profile-account">
          <Avatar sx={{ width: 70, height: 70, bgcolor: "primary.main", color: "primary.contrastText", fontSize: 30, margin: "auto" }}>{(user.nickname || user.email).slice(0,1).toUpperCase()}</Avatar>
          <h2>{user.nickname || user.email.split("@")[0]}</h2>
          <p>{user.email}</p>
          <form onSubmit={saveNickname}>
            <TextField id="nickname" label="Nickname" value={nickname} onChange={e => setNickname(e.target.value)} slotProps={{htmlInput:{maxLength:40}}} required/>
            <Button variant="outlined" type="submit" fullWidth disabled={busy || !nickname.trim() || nickname.trim() === user.nickname}>Save changes</Button>
          </form>
          <p>Member since {new Date(user.createdAt).toLocaleDateString(undefined, { month: "long", year: "numeric" })}</p>
        </Paper>
        <div className="plan-column">
          {draft.plan && <Paper component="section" variant="outlined" className="profile-draft">
            <div className="row between">
              <h2 className="row"><Clapperboard size={18}/>Current draft</h2>
              <Link className="row" to="/MMD">Open studio <ArrowUpRight size={15}/></Link>
            </div>
            <form className="row" onSubmit={e => {e.preventDefault();void saveDraft();}}>
              <TextField slotProps={{ htmlInput: { "aria-label":"Current draft name", maxLength:120 } }} value={draftTitle} onChange={e => setDraftTitle(e.target.value)}/>
              <Button type="submit" startIcon={<Bookmark size={16}/>} variant="contained" disabled={busy || !draftTitle.trim()}>Save plan</Button>
            </form>
          </Paper>}
          <Paper variant="outlined" component="section" className="saved-plans">
            <div className="row between saved-heading">
              <h2 className="row">Saved motions <span>{plans.length}</span></h2>
              {!!plans.length && <TextField placeholder="Search saved motions" type="search" value={query} onChange={e => setQuery(e.target.value)}
                slotProps={{htmlInput:{"aria-label":"Search saved motions"},input:{startAdornment:<InputAdornment position="start"><Search size={16}/></InputAdornment>}}}/>}
            </div>
            {plans.length === 0 ? <div className="empty">
              <FolderOpen size={36}/>
              <h3>No saved motions yet</h3>
              <p>Save a draft here to replay it whenever you sign in.</p>
              <Link to="/library">Browse starters</Link>
            </div> : !matches.length ? <div className="empty">No matches. <Button onClick={() => setQuery("")}>Clear search</Button></div> :
            matches.map(item => <article key={item.id} className="saved-plan row between">
              {editingId === item.id ? <form className="row" onSubmit={e => {e.preventDefault();void renamePlan(item);}}>
                <TextField autoFocus slotProps={{htmlInput:{"aria-label":"Plan name",maxLength:120}}} value={editingTitle} onChange={e => setEditingTitle(e.target.value)}/>
                <Button type="submit" disabled={busy || !editingTitle.trim()}>Save</Button>
                <Button color="inherit" onClick={() => setEditingId(null)}>Cancel</Button>
              </form> : <>
                <div><h3>{item.title}</h3><p>Updated {new Date(item.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</p></div>
                <div className="row">
                  <Button variant="outlined" onClick={() => openPlan(item)}>Open</Button>
                  <Tooltip title="Rename"><IconButton onClick={() => {setEditingId(item.id);setEditingTitle(item.title);}} disabled={busy} aria-label={"Rename " + item.title}><Pencil size={16}/></IconButton></Tooltip>
                  <Tooltip title="Delete"><IconButton onClick={() => setDeleting(item)} disabled={busy} aria-label={"Delete " + item.title}><Trash2 size={16}/></IconButton></Tooltip>
                </div>
              </>}
            </article>)}
          </Paper>
        </div>
      </div>}
      <Dialog open={!!deleting} onClose={() => setDeleting(null)} aria-labelledby="delete-title">
        <DialogTitle id="delete-title">Delete saved motion?</DialogTitle>
        <DialogContent sx={{overflowWrap:"anywhere"}}>“{deleting?.title}” will be permanently removed from your library.</DialogContent>
        <DialogActions>
          <Button autoFocus onClick={() => setDeleting(null)}>Cancel</Button>
          <Button color="error" onClick={() => deleting && void deletePlan(deleting)}>Delete</Button>
        </DialogActions>
      </Dialog>
    </main>
  </>;
}
