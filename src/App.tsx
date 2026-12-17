import { lazy, Suspense, useState } from "react";
import { LinearProgress } from "@mui/material";
import { Routes, Route, Navigate, useNavigate } from "react-router-dom";
import LibraryPage from "./pages/LibraryPage";
import { initialClip } from "./starters";
import AuthPage from "./pages/AuthPage";
import ProfilePage from "./pages/ProfilePage";
import type { MotionDraft } from "./types/motion-draft";

const MMDPage = lazy(() => import("./pages/MMDPage"));

export default function App() {
  const navigate = useNavigate();
  const [draft, setDraft] = useState<MotionDraft>({ plan: initialClip.plan, title: initialClip.name, revision: 0 });

  return (
    <Routes>
      <Route path="/" element={<Navigate to="/MMD" replace />} />
      <Route path="/MMD" element={<Suspense fallback={<LinearProgress/>}><MMDPage draft={draft} setDraft={setDraft} /></Suspense>} />
      {import.meta.env.DEV && <Route path="/dev" element={<Suspense fallback={<LinearProgress/>}><MMDPage lab draft={draft} setDraft={setDraft}/></Suspense>}/>}
      <Route path="/library" element={<LibraryPage onOpen={clip => {
        setDraft(current => ({ plan: clip.plan, title: clip.name, revision: current.revision + 1 }));
        navigate("/MMD");
      }}/>} />
      <Route path="/profile" element={<ProfilePage draft={draft} setDraft={setDraft} />} />
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/signup" element={<AuthPage mode="register" />} />
      <Route path="*" element={<Navigate to="/MMD" replace />} />
    </Routes>
  );
}
