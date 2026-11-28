import { Ban, ChevronsUp, ExternalLink, Footprints, Hand, LucideIcon, MapPin, Repeat, Shield } from "lucide-react";
import { LEAGUE_FACTS, LEAGUE_PAGE, QUICK, RULES_SOURCE, RULE_GROUPS, VENUE_MAP } from "./rules";

const QUICK_ICONS: Record<(typeof QUICK)[number]["icon"], LucideIcon> = {
  head: ChevronsUp, header: Ban, feet: Footprints, bowl: Hand, backpass: Repeat, boots: Shield,
};

export function Rules() {
  return (
    <div className="page rules">
      <div className="page-head">
        <div>
          <h2>Rules</h2>
          <p className="muted">How the Euston Thursday 6's are played: FA laws, with PlayFootball's small-sided exceptions.</p>
        </div>
      </div>

      <section className="quick-rules" aria-label="The ones that come up every week">
        {QUICK.map((q) => {
          const Icon = QUICK_ICONS[q.icon];
          return (
            <div key={q.title} className="quick-rule">
              <span className="quick-icon"><Icon size={18} strokeWidth={2.25} /></span>
              <strong>{q.title}</strong>
              <span>{q.text}</span>
            </div>
          );
        })}
      </section>

      <section className="cards-explainer" aria-label="Cards">
        <div className="card-chip blue"><i />Blue</div>
        <div className="card-chip yellow"><i />Yellow</div>
        <p>
          Two of either in one match is a <strong>red</strong>: off, and a ban of at least a week.
          Three of either over the season is also a one-week ban. Subs coming on without a stoppage get a blue or a yellow.
        </p>
      </section>

      <div className="rules-layout">
        <nav className="rules-toc" aria-label="Sections">
          {RULE_GROUPS.map((g) => <a key={g.id} href={`#rules-${g.id}`}>{g.title}</a>)}
          <a href="#rules-league">The league</a>
        </nav>

        <div className="rules-body">
          {RULE_GROUPS.map((g) => (
            <section key={g.id} id={`rules-${g.id}`} className="rule-group">
              <h3>{g.title}</h3>
              <ol>
                {g.rules.map((r) => (
                  <li key={r.n} className="rule">
                    <span className="rule-n">{r.n}</span>
                    <div>
                      <strong>{r.title}</strong>
                      <p>{r.text}{r.venue && <span className="venue-mark" title="Also covered by the venue rules posted at Euston">*</span>}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ))}

          <section id="rules-league" className="rule-group">
            <h3>The league</h3>
            <dl className="facts-list">
              {LEAGUE_FACTS.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}
            </dl>
          </section>

          <p className="rules-source">
            * Also covered by the venue rules posted at Euston, which PlayFootball sends on written request.
            Rules from <a href={RULES_SOURCE} target="_blank" rel="noreferrer">PlayFootball's Playing Rules<ExternalLink size={13} /></a>;
            league details from the <a href={LEAGUE_PAGE} target="_blank" rel="noreferrer">Players' Lounge<ExternalLink size={13} /></a>.{" "}
            <a href={VENUE_MAP} target="_blank" rel="noreferrer"><MapPin size={13} />Directions</a>
          </p>
        </div>
      </div>
    </div>
  );
}
