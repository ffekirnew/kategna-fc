import { ExternalLink, Pencil, Play, Plus, X } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { Resource, ResourceData, TOPICS, Topic, api } from "./api";
import { ConfirmButton, Empty, PageHead } from "./ui";

// The video id in any of YouTube's link shapes, or null for other links.
export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^(www|m)\./, "");
    if (host === "youtu.be") return u.pathname.slice(1, 12) || null;
    if (host !== "youtube.com") return null;
    if (u.searchParams.get("v")) return u.searchParams.get("v")!.slice(0, 11);
    const m = u.pathname.match(/^\/(shorts|embed|live)\/([\w-]{11})/);
    return m ? m[2] : null;
  } catch {
    return null;
  }
}

const topicLabel = (t: Topic) => TOPICS.find((x) => x.id === t)?.label ?? t;

export function Resources({ resources, isCoach, onChanged, onError }: {
  resources: Resource[];
  isCoach: boolean;
  onChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const [topic, setTopic] = useState<Topic | null>(null);
  const [playing, setPlaying] = useState<Resource | null>(null);
  // a resource id, "new", or nothing
  const [editing, setEditing] = useState<number | "new" | null>(null);

  const used = TOPICS.filter((t) => resources.some((r) => r.data.topic === t.id));
  const shown = resources.filter((r) => !topic || r.data.topic === topic);

  return (
    <div className="page">
      <PageHead title="Resources" subtitle="Videos to learn from: pressing, defending, set pieces and more."
        action={isCoach && <button className="btn primary" onClick={() => setEditing("new")}><Plus size={16} />Add</button>} />

      {used.length > 1 && (
        <div className="chips topic-filter" role="radiogroup" aria-label="Topic">
          <button className={`chip ${topic === null ? "on" : ""}`} onClick={() => setTopic(null)}>All</button>
          {used.map((t) => (
            <button key={t.id} className={`chip ${topic === t.id ? "on" : ""}`} onClick={() => setTopic(t.id)}>{t.label}</button>
          ))}
        </div>
      )}

      {resources.length === 0 ? (
        <Empty>{isCoach ? "No videos yet. Paste a YouTube link with Add video." : "Your coach hasn't added any videos yet."}</Empty>
      ) : (
        <div className="videos">
          {shown.map((r) => {
            const id = youtubeId(r.data.url);
            return (
              <article key={r.id} className="video">
                <button className="thumb" onClick={() => (id ? setPlaying(r) : window.open(r.data.url, "_blank"))} aria-label={`Play ${r.name}`}>
                  {id ? <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" loading="lazy" /> : <span className="thumb-link"><ExternalLink size={28} /></span>}
                  <span className="play"><Play size={22} fill="currentColor" /></span>
                </button>
                <div className="video-body">
                  <span className="video-topic">{topicLabel(r.data.topic)}</span>
                  <h3>{r.name}</h3>
                  {r.data.note && <p className="muted">{r.data.note}</p>}
                </div>
                {isCoach && (
                  <button className="btn icon ghost video-edit" onClick={() => setEditing(r.id)} aria-label={`Edit ${r.name}`}><Pencil size={15} /></button>
                )}
              </article>
            );
          })}
        </div>
      )}

      {playing && <Player resource={playing} onClose={() => setPlaying(null)} />}
      {editing !== null && (
        <ResourceForm
          resource={editing === "new" ? null : resources.find((r) => r.id === editing)!}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); onChanged(); }}
          onError={onError}
        />
      )}
    </div>
  );
}

function Player({ resource, onClose }: { resource: Resource; onClose: () => void }) {
  const id = youtubeId(resource.data.url)!;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet player" role="dialog" aria-label={resource.name}>
        <div className="sheet-head">
          <h3>{resource.name}</h3>
          <button className="btn icon ghost" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="frame">
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`}
            title={resource.name}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        </div>
        {resource.data.note && <p className="muted">{resource.data.note}</p>}
        <a className="btn ghost small" href={resource.data.url} target="_blank" rel="noreferrer"><ExternalLink size={14} />Open in YouTube</a>
      </div>
    </div>
  );
}

function ResourceForm({ resource, onClose, onSaved, onError }: {
  resource: Resource | null;
  onClose: () => void;
  onSaved: () => void;
  onError: (e: unknown) => void;
}) {
  const [title, setTitle] = useState(resource?.name ?? "");
  const [data, setData] = useState<ResourceData>(resource?.data ?? { url: "", topic: "pressing", note: "" });
  const [looking, setLooking] = useState(false);

  // Fill the title from YouTube when a link is pasted and the title is still empty.
  const lookUp = (url: string) => {
    if (title.trim() || !youtubeId(url)) return;
    setLooking(true);
    api.videoInfo(url).then((v) => setTitle((t) => t || v.title)).catch(() => {}).finally(() => setLooking(false));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    (resource ? api.update("resource", resource.id, title, data) : api.create("resource", title, data)).then(onSaved).catch(onError);
  };

  return (
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="sheet" onSubmit={submit} role="dialog" aria-label={resource ? "Edit video" : "Add a video"}>
        <div className="sheet-head">
          <h3>{resource ? "Edit video" : "Add a video"}</h3>
          <button type="button" className="btn icon ghost" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <label className="field">YouTube link
          <input type="url" inputMode="url" value={data.url} required placeholder="https://youtu.be/…" autoFocus={!resource}
            onChange={(e) => setData({ ...data, url: e.target.value })} onBlur={(e) => lookUp(e.target.value)}
            onPaste={(e) => lookUp(e.clipboardData.getData("text"))} />
        </label>
        <label className="field">Title {looking && <span className="muted">· looking it up…</span>}
          <input value={title} required maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="field">Topic
          <div className="chips">
            {TOPICS.map((t) => (
              <button type="button" key={t.id} className={`chip ${data.topic === t.id ? "on" : ""}`} onClick={() => setData({ ...data, topic: t.id })}>{t.label}</button>
            ))}
          </div>
        </div>
        <label className="field">Why watch it <span className="muted">(optional)</span>
          <textarea rows={2} maxLength={500} value={data.note} placeholder="e.g. Watch from 2:10: when to press the keeper"
            onChange={(e) => setData({ ...data, note: e.target.value })} />
        </label>
        <div className="row end">
          <button className="btn primary">{resource ? "Save" : "Add video"}</button>
        </div>
        {resource && (
          <div className="danger-zone">
            <ConfirmButton label="Delete this video" confirm="Tap again to delete" onConfirm={() => api.remove("resource", resource.id).then(onSaved).catch(onError)} />
          </div>
        )}
      </form>
    </div>
  );
}
