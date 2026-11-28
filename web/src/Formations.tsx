import { Plus } from "lucide-react";
import { useState } from "react";
import { Formation, FormationData, api, clone } from "./api";
import { Pitch } from "./Pitch";
import { ConfirmButton } from "./ui";

export function Formations({ formations, isCoach, onChanged, onError }: {
  formations: Formation[];
  isCoach: boolean;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  // an id, "new", or nothing open
  const [editing, setEditing] = useState<number | "new" | null>(null);

  if (editing !== null) {
    const base = editing === "new" ? null : formations.find((f) => f.id === editing)!;
    const template = base ?? formations.find((f) => f.name === "2-2-1") ?? formations[0];
    return (
      <FormationEditor
        key={String(editing)}
        id={base?.id ?? null}
        name={base?.name ?? ""}
        data={clone(template.data)}
        onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); onChanged(); }}
        onError={onError}
      />
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Formations</h2>
          <p className="muted">A keeper and five outfield players. Lineups and tactics start from one of these.</p>
        </div>
        {isCoach && <button className="btn primary" onClick={() => setEditing("new")}><Plus size={16} />New formation</button>}
      </div>
      <div className="grid">
        {formations.map((f) => (
          <article key={f.id} className={`card formation ${isCoach ? "clickable" : ""}`}
            onClick={isCoach ? () => setEditing(f.id) : undefined}>
            <Pitch small tokens={f.data.slots.map((s, i) => ({ ...s, keeper: i === 0 }))} />
            <h3>{f.name}</h3>
            {f.data.description && <p className="muted">{f.data.description}</p>}
          </article>
        ))}
      </div>
    </div>
  );
}

function FormationEditor({ id, name: initialName, data: initial, onClose, onSaved, onError }: {
  id: number | null;
  name: string;
  data: FormationData;
  onClose: () => void;
  onSaved: () => void;
  onError: (e: unknown) => void;
}) {
  const [name, setName] = useState(initialName);
  const [data, setData] = useState(initial);
  const [selected, setSelected] = useState<number | null>(null);

  const save = () =>
    (id === null ? api.create("formation", name, data) : api.update("formation", id, name, data)).then(onSaved).catch(onError);
  const remove = () => api.remove("formation", id!).then(onSaved).catch(onError);
  const setSlot = (i: number, patch: Partial<FormationData["slots"][number]>) =>
    setData({ ...data, slots: data.slots.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  return (
    <div className="page editor">
      <div className="page-head">
        <h2>{id === null ? "New formation" : `Edit ${initialName}`}</h2>
        <div className="row">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!name.trim()} onClick={save}>Save</button>
        </div>
      </div>
      <div className="split">
        <div className="pitch-wrap">
          <Pitch
            editable
            tokens={data.slots.map((s, i) => ({ ...s, keeper: i === 0 }))}
            selected={selected}
            onSelect={setSelected}
            onMove={(i, p) => setSlot(i, p)}
          />
          <p className="hint">Drag players to place them.</p>
        </div>
        <div className="side">
          <label className="field">Name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. 2-1-2" />
          </label>
          <label className="field">When to use it
            <textarea rows={3} value={data.description} onChange={(e) => setData({ ...data, description: e.target.value })} />
          </label>
          <div className="field">Position labels
            <div className="labels">
              {data.slots.map((s, i) => (
                <input key={i} value={s.label} maxLength={8} className={selected === i ? "selected" : ""}
                  onFocus={() => setSelected(i)} onChange={(e) => setSlot(i, { label: e.target.value })} />
              ))}
            </div>
          </div>
          {id !== null && <ConfirmButton label="Delete formation" confirm="Tap again to delete" onConfirm={remove} />}
        </div>
      </div>
    </div>
  );
}
