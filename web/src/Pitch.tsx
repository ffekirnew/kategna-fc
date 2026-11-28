import { PointerEvent, useRef, useState } from "react";
import { Arrow, Point } from "./api";

// A 6-a-side pitch is roughly 40 x 25 m; the SVG is drawn in those proportions and
// everything else works in percentages.
const W = 64;
const H = 100;
const sx = (x: number) => (x / 100) * W;
const sy = (y: number) => (y / 100) * H;
const clamp = (v: number) => Math.min(98, Math.max(2, v));

export interface Token extends Point {
  label: string;
  name?: string;
  keeper?: boolean;
  empty?: boolean;
}

export type Tool = "move" | "run" | "pass" | "opponent";

export function Pitch({
  tokens, arrows = [], opponents = [], editable = false, tool = "move", animate = false, selected,
  onMove, onSelect, onAddArrow, onRemoveArrow, onMoveOpponent, onAddOpponent, onRemoveOpponent, small = false,
}: {
  tokens: Token[];
  arrows?: Arrow[];
  // the other team, as unlabelled pins
  opponents?: Point[];
  onMoveOpponent?: (i: number, p: Point) => void;
  onAddOpponent?: (p: Point) => void;
  onRemoveOpponent?: (i: number) => void;
  editable?: boolean;
  tool?: Tool;
  animate?: boolean;
  selected?: number | null;
  onMove?: (i: number, p: Point) => void;
  onSelect?: (i: number) => void;
  onAddArrow?: (a: Arrow) => void;
  onRemoveArrow?: (i: number) => void;
  small?: boolean;
}) {
  const svg = useRef<SVGSVGElement>(null);
  // our player i, or opponent i
  const [dragging, setDragging] = useState<{ them: boolean; i: number } | null>(null);
  const [draft, setDraft] = useState<Arrow | null>(null);

  // pointer position in pitch percentages
  const at = (e: PointerEvent): Point => {
    const pt = svg.current!.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return { x: clamp((p.x / W) * 100), y: clamp((p.y / H) * 100) };
  };

  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (!editable || tool === "move") return;
    if (tool === "opponent") return onAddOpponent?.(at(e));
    svg.current!.setPointerCapture(e.pointerId);
    const p = at(e);
    setDraft({ x1: p.x, y1: p.y, x2: p.x, y2: p.y, kind: tool });
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (dragging) (dragging.them ? onMoveOpponent : onMove)?.(dragging.i, at(e));
    else if (draft) setDraft({ ...draft, ...(({ x, y }) => ({ x2: x, y2: y }))(at(e)) });
  };
  const up = () => {
    if (draft && Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) > 4) onAddArrow?.(draft);
    setDraft(null);
    setDragging(null);
  };
  const grab = (i: number) => (e: PointerEvent) => {
    onSelect?.(i);
    if (!editable || tool !== "move") return;
    e.stopPropagation();
    svg.current!.setPointerCapture(e.pointerId);
    setDragging({ them: false, i });
  };
  // With the opponent tool a tap removes the pin; with the move tool it drags.
  const grabOpponent = (i: number) => (e: PointerEvent) => {
    if (!editable) return;
    if (tool === "opponent") {
      e.stopPropagation();
      return onRemoveOpponent?.(i);
    }
    if (tool !== "move") return;
    e.stopPropagation();
    svg.current!.setPointerCapture(e.pointerId);
    setDragging({ them: true, i });
  };

  const r = small ? 4.6 : 3.6;
  return (
    <svg
      ref={svg}
      className={`pitch ${editable ? `editable tool-${tool}` : ""} ${small ? "small" : ""}`}
      viewBox={`-2 -2 ${W + 4} ${H + 4}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <defs>
        <marker id="head-run" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" className="head-run" />
        </marker>
        <marker id="head-pass" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" className="head-pass" />
        </marker>
        <pattern id="stripes" width={W} height="12.5" patternUnits="userSpaceOnUse">
          <rect width={W} height="6.25" className="stripe" />
        </pattern>
      </defs>

      <rect x="-2" y="-2" width={W + 4} height={H + 4} rx="2" className="grass" />
      <rect x="0" y="0" width={W} height={H} fill="url(#stripes)" />
      <g className="lines">
        <rect x="0" y="0" width={W} height={H} />
        <line x1="0" y1={H / 2} x2={W} y2={H / 2} />
        <circle cx={W / 2} cy={H / 2} r="7" />
        <circle cx={W / 2} cy={H / 2} r="0.6" className="spot" />
        {/* small-sided games use a D-shaped area instead of a box */}
        <path d={`M ${W / 2 - 14} 0 A 14 14 0 0 0 ${W / 2 + 14} 0`} />
        <path d={`M ${W / 2 - 14} ${H} A 14 14 0 0 1 ${W / 2 + 14} ${H}`} />
        <rect x={W / 2 - 6} y="-1.6" width="12" height="1.6" className="goal" />
        <rect x={W / 2 - 6} y={H} width="12" height="1.6" className="goal" />
      </g>

      {[...arrows, ...(draft ? [draft] : [])].map((a, i) => (
        <line
          key={i}
          x1={sx(a.x1)} y1={sy(a.y1)} x2={sx(a.x2)} y2={sy(a.y2)}
          className={`arrow ${a.kind} ${i === arrows.length ? "draft" : ""} ${editable && onRemoveArrow ? "removable" : ""}`}
          markerEnd={`url(#head-${a.kind})`}
          onPointerDown={(e) => {
            if (!editable || !onRemoveArrow || i >= arrows.length) return;
            e.stopPropagation();
            onRemoveArrow(i);
          }}
        >
          {editable && onRemoveArrow && <title>Tap to remove</title>}
        </line>
      ))}

      {opponents.map((o, i) => (
        <g
          key={`o${i}`}
          className={`opponent ${editable && tool === "opponent" ? "removable" : ""}`}
          style={{
            transform: `translate(${sx(o.x)}px, ${sy(o.y)}px)`,
            transition: animate && dragging === null ? "transform 0.9s cubic-bezier(0.45, 0, 0.25, 1)" : "none",
          }}
          onPointerDown={grabOpponent(i)}
        >
          <circle r={r * 0.82} />
          <path d={`M${-r * 0.32} ${-r * 0.32} L${r * 0.32} ${r * 0.32} M${r * 0.32} ${-r * 0.32} L${-r * 0.32} ${r * 0.32}`} />
          {editable && tool === "opponent" && <title>Tap to remove</title>}
        </g>
      ))}

      {tokens.map((t, i) => (
        <g
          key={i}
          className={`token ${t.keeper ? "keeper" : ""} ${t.empty ? "empty" : ""} ${selected === i ? "selected" : ""}`}
          style={{
            transform: `translate(${sx(t.x)}px, ${sy(t.y)}px)`,
            transition: animate && dragging === null ? "transform 0.9s cubic-bezier(0.45, 0, 0.25, 1)" : "none",
          }}
          onPointerDown={grab(i)}
        >
          <circle r={r} />
          <text className="label" dy="0.35em" fontSize={small ? 3.4 : 2.6}>{t.label}</text>
          {t.name && <text className="name" y={r + 3.2} fontSize="2.7">{t.name}</text>}
        </g>
      ))}
    </svg>
  );
}
