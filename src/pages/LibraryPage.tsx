import { useState } from "react";
import { Button, ButtonBase, InputAdornment, TextField } from "@mui/material";
import { ArrowUpRight, Search } from "lucide-react";
import SiteHeader from "../components/SiteHeader";
import { categories, starters, type Starter } from "../starters";
import "./libraryPage.css";

export function StarterCard({ clip, onOpen }: { clip: Starter; onOpen: (clip: Starter) => void }) {
  return <ButtonBase className="clip" onClick={() => onOpen(clip)} aria-label={"Open " + clip.name}>
    <span className="clip-art" style={{ background: "radial-gradient(ellipse at 55% 65%, " + clip.color + "b0, " + clip.color + "40)" }}>
      <img src={"/previews/" + clip.type + ".webp"} alt=""/>
      <span>{clip.plan.duration.toFixed(1)}s</span>
    </span>
    <span className="clip-title">{clip.name}<ArrowUpRight size={18}/></span>
  </ButtonBase>;
}

export default function LibraryPage({ onOpen }: { onOpen: (clip: Starter) => void }) {
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const matches = starters.filter(clip => (category === "All" || clip.category === category)
    && (clip.name + " " + clip.category + " " + clip.type).toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <SiteHeader/>
    <main className="page-shell">
      <div className="page-heading">
        <div className="eyebrow">Starter collection</div>
        <h1>Motion library</h1>
        <p>Open a motion to play and edit it in Studio. All starters run locally.</p>
      </div>
      <div className="library-filters row between">
        <div className="row">{["All", ...categories].map(c =>
          <Button key={c} aria-pressed={c === category} variant={c === category ? "contained" : "text"} color={c === category ? "primary" : "inherit"} onClick={() => setCategory(c)}>{c}</Button>)}</div>
        <TextField type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search motions"
          slotProps={{ htmlInput: { "aria-label": "Search motions" }, input: { startAdornment: <InputAdornment position="start"><Search size={17}/></InputAdornment> } }}/>
      </div>
      <div className="collection">{matches.map(clip => <StarterCard clip={clip} key={clip.type} onOpen={onOpen}/>)}</div>
      {!matches.length && <div className="empty">No matching motions. <Button onClick={() => {setCategory("All");setQuery("");}}>Clear filters</Button></div>}
    </main>
  </>;
}
