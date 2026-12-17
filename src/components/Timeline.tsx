import { useEffect, useState } from "react";
import { Button, IconButton, MenuItem, Select, Tooltip } from "@mui/material";
import { Bookmark, Download, Pause, Play, Repeat, SkipBack, SkipForward } from "lucide-react";
import { Link } from "react-router-dom";

export interface Transport {
  time: number;
  duration: number;
  playing: boolean;
  speed: number;
  loop: boolean;
}

function stamp(seconds: number) {
  const total = Math.round(seconds * 100);
  return [Math.floor(total / 6000), Math.floor(total / 100) % 60, total % 100]
    .map(n => String(n).padStart(2, "0")).join(":").replace(/:(\d\d)$/, ".$1");
}

export default function Timeline({ transport, title, download, savable, focus }: {
  transport: Transport; title: string; download: () => void; savable: boolean; focus: boolean;
}) {
  const [state, setState] = useState({ ...transport });
  const { duration, time, playing, speed, loop } = state;
  const seek = (t: number) => { transport.playing = false; transport.time = t; };
  function toggle() {
    if (!transport.duration) return;
    if (transport.time >= transport.duration) transport.time = 0;
    transport.playing = !transport.playing;
  }

  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (e.code === "Space" && e.target === document.body && !e.repeat && !document.querySelector('[role="dialog"]')) {
        e.preventDefault();
        toggle();
      }
    }
    window.addEventListener("keydown", keydown);
    // The render loop owns the clock. Only the timeline needs to refresh during playback.
    const timer = window.setInterval(() => {
      setState(prev => prev.time === transport.time && prev.duration === transport.duration &&
        prev.playing === transport.playing && prev.speed === transport.speed && prev.loop === transport.loop ? prev : { ...transport });
    }, 32);
    return () => { window.clearInterval(timer); window.removeEventListener("keydown", keydown); };
  }, [transport]);

  return <section className="timeline" aria-label="Playback" hidden={focus}>
    <div className="row between track-heading">
      <div className="track-name"><div className="eyebrow">Current motion</div><h2 title={title}>{title || "No motion loaded"}</h2></div>
      <div className="row">
        {savable && <Tooltip title="Save this plan in My profile"><Button component={Link} to="/profile" className="save-draft" color="inherit" startIcon={<Bookmark size={16}/>}>Save</Button></Tooltip>}
        <Button variant="outlined" startIcon={<Download size={16}/>} disabled={!duration} onClick={download}>Download VMD</Button>
      </div>
    </div>
    <div className="ruler">
      <div className="ticks" />
      <input aria-label="Motion timeline" type="range" min={0} max={duration || 1} value={time} step="any" disabled={!duration}
        aria-valuetext={stamp(time)} onChange={e => seek(Number(e.target.value))}
        style={{background: "linear-gradient(to right,var(--accent) " + (duration ? time / duration * 100 : 0) + "%,#3b3b4c 0)"}}/>
    </div>
    <div className="transport">
      <div className="time"><b>{stamp(time)}</b> <span>/</span> {stamp(duration)}</div>
      <div className="row playback">
        <Tooltip title="Go to start"><IconButton disabled={!duration} aria-label="Go to start" onClick={() => seek(0)}><SkipBack fill="currentColor" size={17}/></IconButton></Tooltip>
        <IconButton disabled={!duration} aria-label={playing ? "Pause" : "Play"} className="play-toggle" onClick={toggle}>
          {playing ? <Pause fill="currentColor" size={18}/> : <Play fill="currentColor" size={18}/>}
        </IconButton>
        <Tooltip title="Go to end"><IconButton disabled={!duration} aria-label="Go to end" onClick={() => seek(duration)}><SkipForward fill="currentColor" size={17}/></IconButton></Tooltip>
      </div>
      <div className="row speed">
        <Tooltip title="Repeat"><IconButton aria-label="Repeat" aria-pressed={loop} onClick={() => {transport.loop = !loop;}}><Repeat size={17}/></IconButton></Tooltip>
        <Select size="small" value={speed} inputProps={{ "aria-label": "Playback speed" }} onChange={e => { transport.speed = Number(e.target.value); }}>
          {[0.25,0.5,0.75,1,1.5,2].map(rate => <MenuItem key={rate} value={rate}>{rate}×</MenuItem>)}
        </Select>
      </div>
    </div>
  </section>;
}
