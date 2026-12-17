import { lazy, Suspense, useEffect, useState } from "react";
import { LinearProgress } from "@mui/material";
import { Routes, Route, Navigate, useMatch, useNavigate } from "react-router-dom";
import LibraryPage from "./pages/LibraryPage";
import { initialClip } from "./starters";
import AuthPage from "./pages/AuthPage";
import ProfilePage from "./pages/ProfilePage";
import type { MotionDraft } from "./types/motion-draft";

const MMDPage = lazy(() => import("./pages/MMDPage"));

export default function App() {
  const navigate = useNavigate();
  const [draft, setDraft] = useState<MotionDraft>({ plan: initialClip.plan, title: initialClip.name, openId: 0 });
  const studio = useMatch("/MMD");
  const dev = useMatch("/dev");
  const lab = import.meta.env.DEV && !!dev;
  const active = !!studio || lab;
  const [visited, setVisited] = useState(false);
  useEffect(() => { if (active) setVisited(true); }, [active]);

  return (
    <>
      {/* Keep a single WebGL scene and editor alive, but only after the first viewer visit. */}
      {(active || visited) && <div hidden={!active}>
        <Suspense fallback={<LinearProgress/>}>
          <MMDPage active={active} lab={lab} draft={draft} setDraft={setDraft}/>
        </Suspense>
      </div>}
      {!active && <Routes>
        <Route path="/" element={<Navigate to="/MMD" replace />} />
        <Route path="/library" element={<LibraryPage onOpen={clip => {
          setDraft(current => ({ plan: clip.plan, title: clip.name, openId: current.openId + 1 }));
          navigate("/MMD");
        }}/>} />
        <Route path="/profile" element={<ProfilePage draft={draft} setDraft={setDraft} />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/signup" element={<AuthPage mode="register" />} />
        <Route path="*" element={<Navigate to="/MMD" replace />} />
      </Routes>}
    </>
  );
}
