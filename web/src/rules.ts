// The league's playing rules, from PlayFootball's "Playing Rules" (PlayFootballPlayingRules.pdf),
// grouped by topic. `n` is the rule's number in that document; `text` keeps its wording.
// Rules marked * in the original also depend on the venue rules posted at Euston.

export const RULES_SOURCE = "https://playfootball-public-assets.s3.eu-west-2.amazonaws.com/PlayFootballPlayingRules.pdf";
export const LEAGUE_PAGE = "https://www.playfootball.net/venues/euston/players-lounge/3955/16827/192";

export interface Rule { n: number; title: string; text: string; venue?: boolean }
export interface RuleGroup { id: string; title: string; rules: Rule[] }

// The six that come up every week, for the quick-reference strip.
export const QUICK = [
  { icon: "head", title: "Below head height", text: "Over head height is a free kick against whoever touched it last." },
  { icon: "header", title: "No headers", text: "Heading the ball is a free kick against you." },
  { icon: "feet", title: "Stay on your feet", text: "No slide tackles or sliding blocks." },
  { icon: "bowl", title: "Keeper rolls it out", text: "Underarm only, and the keeper can't leave the area." },
  { icon: "backpass", title: "One back-pass", text: "After a keeper's pass, someone else touches it before it goes back." },
  { icon: "boots", title: "Shin pads, no blades", text: "No shin pads, no game. No blades or metal studs." },
] as const;

export const RULE_GROUPS: RuleGroup[] = [
  {
    id: "basics",
    title: "The basics",
    rules: [
      { n: 1, title: "FA laws, with exceptions", text: "The rules will be as of FA football (see www.thefa.com/football-rules-governance/lawsandrules, as amended from time to time) with the following exceptions." },
      { n: 2, title: "Kick-off", text: "The referee will designate a team to kick-off; from kick-off the ball cannot be played forwards. After a goal has been scored the game will be restarted in a similar manner by the defending team." },
      { n: 3, title: "Free kicks are direct", text: "All free kicks are direct.", venue: true },
      { n: 4, title: "Three yards", text: "All players must retire three (3) yards from the ball.", venue: true },
    ],
  },
  {
    id: "ball",
    title: "The ball",
    rules: [
      { n: 5, title: "Head height", text: "The ball cannot be played over head height; a free kick will be awarded against the team that the ball touched last. However if the ball rebounds off the goalkeeper, the goalpost, cross bar or the boards and goes over head height it will NOT be considered a breach of the rules and the game should continue. Over head is at the discretion of the referee.", venue: true },
      { n: 6, title: "No heading", text: "A free kick will be awarded against any player who heads the ball.", venue: true },
    ],
  },
  {
    id: "keeper",
    title: "Keepers and the area",
    rules: [
      { n: 7, title: "Keeper stays in the area", text: "A penalty kick will be awarded if the goalkeeper leaves his penalty area." },
      { n: 8, title: "Outfield players stay out", text: "Outfield players are not allowed to play the ball or gain an advantage by entering the goal area. Breach of the rule by a defender will result in a penalty being awarded and if an attacking player breaches the rule then the ball will be returned to the goalkeeper." },
      { n: 9, title: "Underarm only", text: "The goalkeeper may only return the ball into play using an underarm bowling fashion. A free kick 3 yards from the edge of the penalty area will be awarded if the ball is returned in any other fashion." },
      { n: 11, title: "Back-passes", text: "The ball may be passed back to the goalkeeper. However if a player receives the ball from the goalkeeper at least one other player must touch the ball before it can be returned to the goalkeeper. If the ball goes directly back to the goalkeeper then a free kick 3 yards from the edge of the penalty area will be awarded." },
      { n: 12, title: "One keeper change", text: "You may only change goalkeepers once during a match unless an injury occurs." },
    ],
  },
  {
    id: "play",
    title: "Tackling and subs",
    rules: [
      { n: 10, title: "No sliding", text: "Players must remain on their feet at all times and slide tackles or blocks are not allowed." },
      { n: 13, title: "Subs at a stoppage", text: "Substitutes may not enter the field of play unless there is a stoppage for a free kick or goal and the referee notified. Breach of this rule will result in a Blue or Yellow card given to the offending player.", venue: true },
    ],
  },
  {
    id: "kit",
    title: "Kit",
    rules: [
      { n: 14, title: "Shin guards", text: "Shin guards must be worn at all times during league matches, the referee will not allow any player on the pitch without them." },
      { n: 15, title: "No blades or metal studs", text: "Blades or metal studded boots may not be worn at any time at PlayFootball. Any player wearing blades or boots will be asked to leave the field of play by the referee. A ban will result for any player in continuous breach of this rule." },
    ],
  },
  {
    id: "discipline",
    title: "Discipline",
    rules: [
      { n: 16, title: "No swearing", text: "Please be aware that we will continue to discipline players who swear during League games. PlayFootball will not tolerate foul and abusive language. Team captains are encouraged to convey this message to their players and supporters." },
      { n: 17, title: "Three cards, one-week ban", text: "Yellow and Blue cards will be recorded and a minimum 1 week ban will be given for those accumulating 3 Yellow or 3 Blue cards.", venue: true },
      { n: 18, title: "Two in a match is a red", text: "Any player receiving 2 Yellow or 2 Blue cards during a match will automatically receive a Red card and be sent OFF the field unable to return." },
      { n: 19, title: "Red means off", text: "A player receiving a Red card is dismissed from the game and will be sent off the field unable to return." },
      { n: 20, title: "Sent off, banned", text: "Any player sent off at PlayFootball will receive a minimum 1 week ban dealt with internally by PlayFootball. The referee will inform the regional FA of incidents he/she deems necessary relating to the FA's recommended punishments for misconduct for small sided football." },
      { n: 21, title: "Reported to the FA", text: "PlayFootball also reserves the right to report offenders to the regional FA or seek to prosecute." },
      { n: 22, title: "Both teams down two", text: "If both teams simultaneously lose two or more players through misconduct the game shall be abandoned and the matter will be referred to the PlayFootball management for adjudication." },
    ],
  },
];

// From the venue's league page and PlayFootball's FAQs.
export const LEAGUE_FACTS = [
  { label: "Format", value: "6-a-side, 45 minutes" },
  { label: "Where", value: "Somers Town Community Sports Centre, 134 Chalton St, London NW1 1RX" },
  { label: "Pitch", value: "3G, floodlit, with changing rooms" },
  { label: "Points", value: "3 for a win, 1 for a draw" },
  { label: "Level on points", value: "Goal difference, then goals scored, then head-to-head" },
  { label: "Match fee", value: "£80 a week, charged to the captain 48 hours before kick-off" },
  { label: "Champions", value: "A £50 Forza voucher" },
  { label: "Age", value: "Players 16+, team managers 18+" },
];
export const VENUE_MAP = "https://maps.app.goo.gl/2CXL8hY7CbNnYDZv8";
