import { ArrowUpRight, ChevronLeft, Copy, Hand, MoveUpRight, Pause, Play, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Formation, Frame, Tactic, TacticData, api, clone } from "./api";
import { Pitch, Tool } from "./Pitch";
import { ConfirmButton, Empty, Segmented } from "./ui";

type PhaseId = "attack" | "defence";
const PHASES: { id: PhaseId; label: string }[] = [
  { id: "attack", label: "In possession" },
  { id: "defence", label: "Out of possession" },
];
const STEP_MS = 1100;

// A new tactic starts from a formation: attack as drawn, defence a few metres deeper.
export function tacticFrom(f: Formation): TacticData {
  const attack = f.data.slots.map(({ x, y }) => ({ x, y }));
  const defence = attack.map(({ x, y }, i) => ({ x, y: i === 0 ? y : Math.min(90, y + 10) }));
  return {
    description: "",
    formation_id: f.id,
    labels: f.data.slots.map((s) => s.label),
    notes: Array(6).fill(""),
    attack: { frames: [{ positions: attack, arrows: [] }] },
    defence: { frames: [{ positions: defence, arrows: [] }] },
  };
}

export function Tactics({ tactics, formations, isCoach, openId, onOpen, onChanged, onError }: {
  tactics: Tactic[];
  formations: Formation[];
  isCoach: boolean;
  openId: number | "new" | null;
  onOpen: (id: number | "new" | null) => void;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const [formationId, setFormationId] = useState<number | null>(null);

  if (openId === "new") {
    const f = formations.find((x) => x.id === formationId);
    if (!f) {
      return (
        <div className="page">
          <div className="page-head">
            <div>
              <button className="btn ghost back" onClick={() => onOpen(null)}><ChevronLeft size={16} />Tactics</button>
              <h2>New tactic: pick a starting formation</h2>
            </div>
          </div>
          <div className="grid">
            {formations.map((fm) => (
              <article key={fm.id} className="card formation clickable" onClick={() => setFormationId(fm.id)}>
                <Pitch small tokens={fm.data.slots.map((s, i) => ({ ...s, keeper: i === 0 }))} />
                <h3>{fm.name}</h3>
              </article>
            ))}
          </div>
        </div>
      );
    }
    return (
      <Board key={`new-${f.id}`} id={null} name="" data={tacticFrom(f)} editable
        onClose={() => { setFormationId(null); onOpen(null); }}
        onSaved={(id) => { setFormationId(null); onChanged(); onOpen(id); }} onError={onError} />
    );
  }

  const open = tactics.find((t) => t.id === openId);
  if (open) {
    return (
      <Board key={open.id} id={open.id} name={open.name} data={clone(open.data)} editable={isCoach}
        onClose={() => onOpen(null)} onSaved={() => onChanged()} onDeleted={() => { onChanged(); onOpen(null); }} onError={onError} />
    );
  }

  const formationName = (id: number | null) => formations.find((f) => f.id === id)?.name;
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Tactics</h2>
          <p className="muted">Shapes with and without the ball, runs and passes, played step by step.</p>
        </div>
        {isCoach && <button className="btn primary" onClick={() => onOpen("new")}><Plus size={16} />New tactic</button>}
      </div>
      {tactics.length === 0 ? (
        <Empty>{isCoach ? "No tactics yet. Start one from a formation." : "No tactics yet."}</Empty>
      ) : (
        <div className="grid">
          {tactics.map((t) => (
            <article key={t.id} className="card formation clickable" onClick={() => onOpen(t.id)}>
              <Pitch small tokens={t.data.attack.frames[0].positions.map((p, i) => ({ ...p, label: t.data.labels[i], keeper: i === 0 }))}
                arrows={t.data.attack.frames[0].arrows} opponents={t.data.attack.frames[0].opponents} ball={t.data.attack.frames[0].ball} />
              <h3>{t.name}</h3>
              <p className="muted">
                {formationName(t.data.formation_id) ?? "Custom"} · {t.data.attack.frames.length + t.data.defence.frames.length} steps
              </p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function Board({ id, name: initialName, data: initial, editable, onClose, onSaved, onDeleted, onError }: {
  id: number | null;
  name: string;
  data: TacticData;
  editable: boolean;
  onClose: () => void;
  onSaved: (id: number) => void;
  onDeleted?: () => void;
  onError: (e: unknown) => void;
}) {
  const [name, setName] = useState(initialName);
  const [data, setData] = useState(initial);
  const [phase, setPhase] = useState<PhaseId>("attack");
  const [frame, setFrame] = useState(0);
  const [tool, setTool] = useState<Tool>("move");
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [dirty, setDirty] = useState(id === null);

  const frames = data[phase].frames;
  const current = frames[Math.min(frame, frames.length - 1)];

  // Playback steps through the frames; the tokens glide between them with a CSS transition.
  useEffect(() => {
    if (!playing) return;
    if (frame >= frames.length - 1) {
      const t = setTimeout(() => setPlaying(false), STEP_MS);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setFrame((f) => f + 1), STEP_MS);
    return () => clearTimeout(t);
  }, [playing, frame, frames.length]);

  const play = () => {
    if (playing) return setPlaying(false);
    setFrame(0);
    // let frame 0 render before the first step
    setTimeout(() => setPlaying(true), 50);
  };

  const change = (next: TacticData) => { setData(next); setDirty(true); };
  const setFrames = (fs: Frame[]) => change({ ...data, [phase]: { frames: fs } });
  const setCurrent = (f: Frame) => setFrames(frames.map((x, i) => (i === frame ? f : x)));

  const addFrame = () => {
    setFrames([...frames.slice(0, frame + 1), { positions: clone(current.positions), arrows: [], opponents: clone(current.opponents ?? []), ball: current.ball ? { ...current.ball } : null }, ...frames.slice(frame + 1)]);
    setFrame(frame + 1);
  };
  const removeFrame = () => {
    if (frames.length === 1) return;
    setFrames(frames.filter((_, i) => i !== frame));
    setFrame(Math.max(0, frame - 1));
  };

  const save = async () => {
    try {
      const saved = id === null ? await api.create("tactic", name, data) : await api.update("tactic", id, name, data);
      setDirty(false);
      onSaved(saved.id);
    } catch (e) {
      onError(e);
    }
  };

  return (
    <div className="page editor">
      <div className="page-head">
        <div>
          <button className="btn ghost back" onClick={onClose}><ChevronLeft size={16} />Tactics</button>
          {editable
            ? <input className="title-input" value={name} placeholder="Name this tactic, e.g. Kick-off routine" onChange={(e) => { setName(e.target.value); setDirty(true); }} />
            : <h2>{name}</h2>}
        </div>
        {editable && (
          <div className="row">
            {id !== null && onDeleted && (
              <ConfirmButton label={<><Trash2 size={15} />Delete</>} confirm="Tap again to delete"
                onConfirm={() => api.remove("tactic", id).then(onDeleted).catch(onError)} />
            )}
            <button className="btn primary" disabled={!name.trim() || !dirty} onClick={save}>{dirty ? "Save" : "Saved"}</button>
          </div>
        )}
      </div>

      <div className="split">
        <div className="pitch-wrap">
          <div className="toolbar">
            <Segmented value={phase} options={PHASES} onChange={(p) => { setPhase(p); setFrame(0); setPlaying(false); }} />
          </div>
          <Pitch
            editable={editable && !playing}
            tool={tool}
            animate
            selected={selected}
            onSelect={setSelected}
            tokens={current.positions.map((p, i) => ({ ...p, label: data.labels[i], keeper: i === 0 }))}
            arrows={current.arrows}
            onMove={(i, p) => setCurrent({ ...current, positions: current.positions.map((q, j) => (j === i ? p : q)) })}
            onAddArrow={(a) => setCurrent({ ...current, arrows: [...current.arrows, a] })}
            onRemoveArrow={(i) => setCurrent({ ...current, arrows: current.arrows.filter((_, j) => j !== i) })}
            opponents={current.opponents ?? []}
            onMoveOpponent={(i, p) => setCurrent({ ...current, opponents: (current.opponents ?? []).map((q, j) => (j === i ? p : q)) })}
            onAddOpponent={(p) => (current.opponents ?? []).length < 6 && setCurrent({ ...current, opponents: [...(current.opponents ?? []), p] })}
            onRemoveOpponent={(i) => setCurrent({ ...current, opponents: (current.opponents ?? []).filter((_, j) => j !== i) })}
            ball={current.ball}
            onBall={(p) => setCurrent({ ...current, ball: p })}
          />
          <div className="frames">
            <button className="btn icon" onClick={play} disabled={frames.length < 2} title={playing ? "Pause" : "Play the steps"}>
              {playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
            {frames.map((_, i) => (
              <button key={i} className={`step ${i === frame ? "active" : ""}`} onClick={() => { setPlaying(false); setFrame(i); }}>{i + 1}</button>
            ))}
            {editable && (
              <>
                <button className="btn icon" onClick={addFrame} title="Add a step after this one (copies it)"><Plus size={16} /></button>
                <button className="btn icon" onClick={removeFrame} disabled={frames.length === 1} title="Remove this step"><Trash2 size={15} /></button>
              </>
            )}
          </div>
          {editable && (
            <div className="toolbar">
              <Segmented value={tool} onChange={setTool} options={[
                { id: "move", label: <><Hand size={15} />Move</> },
                { id: "run", label: <><MoveUpRight size={15} />Run</> },
                { id: "pass", label: <><ArrowUpRight size={15} />Pass</> },
                { id: "opponent", label: <><span className="opp-swatch" />Opponent</> },
                { id: "ball", label: <><span className="ball-swatch" />Ball</> },
              ]} />
              <button className="btn ghost" disabled={current.arrows.length === 0} onClick={() => setCurrent({ ...current, arrows: [] })}>
                Clear arrows
              </button>
              <button className="btn ghost" title="Copy this phase's first step to the other phase"
                onClick={() => change({ ...data, [phase === "attack" ? "defence" : "attack"]: { frames: [clone(frames[0])] } })}>
                <Copy size={15} />Copy to {phase === "attack" ? "defence" : "attack"}
              </button>
            </div>
          )}
          <p className="hint">
            {editable
              ? tool === "move" ? "Drag players and opponents. Add a step to show what happens next, then press play."
                : tool === "opponent" ? `Tap the pitch to place an opponent (${(current.opponents ?? []).length} of 6). Tap one to remove it.`
                : tool === "ball" ? (current.ball ? "Tap anywhere to move the ball, or tap the ball to take it off." : "Tap where the ball is in this step.")
                : "Drag on the pitch to draw an arrow. Tap an arrow to remove it."
              : "Press play to watch the steps."}
          </p>
        </div>

        <div className="side">
          <div className="field">Plan
            {editable
              ? <textarea rows={3} value={data.description} placeholder="What this is for and when to use it"
                  onChange={(e) => change({ ...data, description: e.target.value })} />
              : <p className="prose">{data.description || <span className="muted">No description.</span>}</p>}
          </div>
          <div className="field">Instructions per position
            <ol className="notes">
              {data.labels.map((label, i) => (
                <li key={i} className={selected === i ? "selected" : ""} onClick={() => setSelected(i)}>
                  <span className={`badge ${i === 0 ? "keeper" : ""}`}>{label}</span>
                  {editable
                    ? <input value={data.notes[i]} placeholder="e.g. press their keeper"
                        onFocus={() => setSelected(i)}
                        onChange={(e) => change({ ...data, notes: data.notes.map((n, j) => (j === i ? e.target.value : n)) })} />
                    : <span className={data.notes[i] ? "" : "muted"}>{data.notes[i] || "—"}</span>}
                </li>
              ))}
            </ol>
          </div>
          <div className="legend">
            <span><i className="swatch run" />Run</span>
            <span><i className="swatch pass" />Pass</span>
          </div>
        </div>
      </div>
    </div>
  );
}
