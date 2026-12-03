import { ChevronLeft } from "lucide-react";
import { ButtonHTMLAttributes, ReactNode, createContext, useEffect, useState } from "react";
import type { User } from "./api";

// The signed-in user, for the few places deep in a page that need to know who's looking.
export const MeContext = createContext<User | null>(null);

// A delete button that asks for a second tap instead of using the browser's confirm().
export function ConfirmButton({ label, confirm, onConfirm, ...rest }: {
  label: ReactNode; confirm: string; onConfirm: () => void;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick">) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button type="button" className={`btn ${armed ? "destructive" : "danger"}`} {...rest}
      onClick={() => (armed ? onConfirm() : setArmed(true))}>
      {armed ? confirm : label}
    </button>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function Segmented<T extends string>({ value, options, onChange }: {
  value: T; options: { id: T; label: ReactNode }[]; onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id}
          className={value === o.id ? "active" : ""} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// Every page's header. The top row holds the back link (if any) on the left and the page's
// one primary action on the right; the title sits under the back link, or shares the row
// with the action on a top-level page. Destructive actions never go here.
export function PageHead({ title, subtitle, back, action, extra }: {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: { label: string; onClick: () => void };
  action?: ReactNode;
  extra?: ReactNode;
}) {
  const heading = typeof title === "string" ? <h2>{title}</h2> : title;
  return (
    <div className={`page-head ${back ? "has-back" : ""}`}>
      {back ? (
        <>
          <div className="head-row">
            <button className="btn ghost back" onClick={back.onClick}><ChevronLeft size={16} />{back.label}</button>
            {action}
          </div>
          {heading}
        </>
      ) : (
        <div className="head-row">{heading}{action}</div>
      )}
      {subtitle && <p className="muted">{subtitle}</p>}
      {extra}
    </div>
  );
}
