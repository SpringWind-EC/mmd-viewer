import { useEffect, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { Link, useNavigate } from "react-router-dom";
import SiteHeader from "../components/SiteHeader";
import { accountApi, planApi, type Account, type SavedPlan } from "../services/api";
import type { MotionDraft } from "../types/motion-draft";
import "./profilePage.css";

export default function ProfilePage({ draft, setDraft }: { draft: MotionDraft; setDraft: Dispatch<SetStateAction<MotionDraft>> }) {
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
    if (!window.confirm(`Delete “${item.title}”? This cannot be undone.`)) return;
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

  return <main className="profile-page">
    <SiteHeader user={user} />
    <div className="profile-shell">
      <div className="profile-intro"><span className="profile-eyebrow">YOUR CREATIVE SPACE</span><h1>Welcome back, <em>{user?.nickname || "creator"}.</em></h1><p>Keep your motions organized and your ideas moving.</p></div>
      {error && <div className="profile-message profile-error" role="alert">{error}</div>}
      {notice && <div className="profile-message profile-notice" role="status">{notice}</div>}
      {loading ? <p className="profile-loading">Loading your studio...</p> : user && <div className="profile-grid">
        <section className="profile-card profile-account">
          <div className="profile-card-heading"><span className="profile-icon">✦</span><div><span className="profile-kicker">ACCOUNT</span><h2>Your profile</h2></div></div>
          <div className="profile-avatar" aria-hidden="true">{(user.nickname || user.email).slice(0, 1).toUpperCase()}</div>
          <p className="profile-account-name">{user.nickname || user.email.split("@")[0]}</p><p className="profile-account-email">{user.email}</p>
          <form className="profile-nickname-form" onSubmit={saveNickname}><label htmlFor="nickname">Nickname</label><div><input id="nickname" value={nickname} onChange={(event) => setNickname(event.target.value)} maxLength={40} required /><button disabled={busy || !nickname.trim() || nickname.trim() === user.nickname}>Save</button></div></form>
          <p className="profile-member">Member since {new Date(user.createdAt).toLocaleDateString(undefined, { month: "long", year: "numeric" })}</p>
        </section>
        <section className="profile-card profile-library">
          <div className="profile-library-top"><div className="profile-card-heading"><span className="profile-icon">▤</span><div><span className="profile-kicker">YOUR LIBRARY</span><h2>Motion plans <span className="profile-count">{plans.length}</span></h2></div></div><Link className="profile-studio-link" to="/MMD">Open studio <span aria-hidden="true">↗</span></Link></div>
          {draft.plan && <div className="profile-draft"><div><span className="profile-draft-dot" /> CURRENT DRAFT</div><p>Save the motion you’re working on.</p><div className="profile-draft-actions"><input aria-label="Current draft name" value={draftTitle} maxLength={120} onChange={(event) => setDraftTitle(event.target.value)} /><button type="button" onClick={saveDraft} disabled={busy || !draftTitle.trim()}>Save plan</button></div></div>}
          {plans.length === 0 ? <div className="profile-empty"><div className="profile-empty-art" aria-hidden="true">◌</div><h3>No saved motions yet</h3><p>Start in the studio, then save your favorite creations here.</p><Link to="/MMD">Create a motion <span aria-hidden="true">→</span></Link></div> : <div className="profile-plan-list">{plans.map((item, index) => <article className="profile-plan" key={item.id}><div className="profile-plan-number">{String(index + 1).padStart(2, "0")}</div><div className="profile-plan-info">{editingId === item.id ? <form onSubmit={(event) => { event.preventDefault(); void renamePlan(item); }} className="profile-rename"><input autoFocus aria-label="Plan name" maxLength={120} value={editingTitle} onChange={(event) => setEditingTitle(event.target.value)} /><button disabled={busy || !editingTitle.trim()}>Save</button><button type="button" onClick={() => setEditingId(null)}>Cancel</button></form> : <><h3>{item.title}</h3><p>Updated {new Date(item.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</p></>}</div><div className="profile-plan-actions"><button type="button" onClick={() => openPlan(item)}>Open</button><button type="button" onClick={() => { setEditingId(item.id); setEditingTitle(item.title); }} disabled={busy} aria-label={`Rename ${item.title}`}>Rename</button><button type="button" className="profile-delete" onClick={() => void deletePlan(item)} disabled={busy} aria-label={`Delete ${item.title}`}>Delete</button></div></article>)}</div>}
        </section>
      </div>}
    </div>
  </main>;
}
