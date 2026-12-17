import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Button, IconButton, Tooltip } from "@mui/material";
import { AlignLeft, Copy, Check, FileUp, RotateCcw, Trash2 } from "lucide-react";

interface Props {
  value: string;
  change: (next: string) => void;
  load: (file: File) => void;
  submit: () => void;
  restore?: () => void;
  report: (error: string) => void;
  disabled: boolean;
}

export function shortcut(event: KeyboardEvent, submit: () => void) {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
    event.preventDefault();
    submit();
  }
}

// Render the editable text natively. A synchronized, read-only layer colors small plans.
function highlight(value: string) {
  const parts = value.split(/("(?:[^"\\]|\\.)*"\s*:?|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/g);
  return parts.map((token, i) => i % 2 === 0 ? token :
    <span key={i} className={token.endsWith(":") ? "property" : token.startsWith('"') ? "string" : "number"}>{token}</span>);
}

export default function JsonEditor({ value, change, load, submit, restore, report, disabled }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const mirror = useRef<HTMLPreElement>(null);
  const lines = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState(false);
  const small = value.length < 32000;
  const content = useMemo(() => small && highlight(value), [small, value]);

  function format() {
    try { change(JSON.stringify(JSON.parse(value), null, 2)); }
    catch { report("Fix the JSON syntax before formatting."); }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1700);
    } catch { report("Clipboard unavailable. Select the text to copy it."); }
  }

  return <>
    <div className="row between editor-label">
      <label htmlFor="motion-json">Motion JSON</label>
      <Button size="small" disabled={disabled} startIcon={<FileUp size={16}/>} onClick={() => fileInput.current?.click()}>Load JSON file</Button>
      <input ref={fileInput} type="file" hidden accept=".json,application/json" aria-label="Motion JSON file" disabled={disabled}
        onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) load(file);
        }}/>
    </div>
    <div className={"json-editor" + (dragging ? " dragging" : "")}
      onDragOver={e => {e.preventDefault(); setDragging(true);}}
      onDragLeave={() => setDragging(false)}
      onDrop={e => {
        e.preventDefault();
        setDragging(false);
        const file = e.dataTransfer.files[0];
        if (file && !disabled) load(file);
      }}>
      <div className="source">
        {small && <div className="lines" ref={lines} aria-hidden="true">{value.split("\n").map((_, i) => i + 1).join("\n")}</div>}
        <div className="editor-body">
          {small && <pre aria-hidden="true" ref={mirror}>{content}{"\n"}</pre>}
          <textarea id="motion-json" className={small ? "highlighted" : ""} value={value}
            onChange={event => change(event.target.value)} onKeyDown={e => shortcut(e, submit)}
            spellCheck={false} autoCapitalize="off" wrap="off" placeholder="Paste JSON or drop a file"
            onScroll={e => {
              if (mirror.current) {
                mirror.current.scrollTop = e.currentTarget.scrollTop;
                mirror.current.scrollLeft = e.currentTarget.scrollLeft;
              }
              if (lines.current) lines.current.scrollTop = e.currentTarget.scrollTop;
            }}/>
        </div>
      </div>
      <div className="editor-tools row between">
        <span>Drop JSON here</span>
        <div>
          {restore && <Tooltip title="Replace editor with current plan"><IconButton size="small" onClick={restore} aria-label="Load current plan"><RotateCcw size={15}/></IconButton></Tooltip>}
          <Tooltip title="Format JSON"><IconButton size="small" onClick={format} aria-label="Format JSON"><AlignLeft size={16}/></IconButton></Tooltip>
          <Tooltip title={copied ? "Copied" : "Copy JSON"}><IconButton size="small" onClick={copy} aria-label="Copy JSON">{copied ? <Check size={16}/> : <Copy size={16}/>}</IconButton></Tooltip>
          <Tooltip title="Clear editor"><IconButton size="small" onClick={() => change("")} aria-label="Clear editor"><Trash2 size={15}/></IconButton></Tooltip>
        </div>
      </div>
    </div>
  </>;
}
