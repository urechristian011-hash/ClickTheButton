/** The Dev Log tab. Newest first. Add an entry at the top whenever something ships. */
export type DevLogKind = "new" | "fix" | "news";
export type DevLogEntry = { date: string | null /* null = shipped before the log started */; kind: DevLogKind; text: string; link?: { href: string; label: string } };

export const REPO_URL = "https://github.com/urechristian011-hash/ClickTheButton";

export const DEV_LOG: DevLogEntry[] = [
  { date: "2026-12-21", kind: "new", text: "Judge Button can now be powered by AI. If the AI is ever down, the original hand-written judge steps in so hearings never stall." },
  { date: "2026-12-17", kind: "new", text: "Judge Button can now order clicks to be paid. When an admin approves a case they set the most the judge may move. If the judge rules for you, the loser pays you back what was at stake plus a penalty that grows with the offence (cheating, harassment, deception, broken promises, threats and so on). Nobody ever pays more than half of what they have, and a ruling is applied only once." },
  { date: "2026-12-16", kind: "news", text: "The Big Button remembers the first click. It is not done counting. Reach a hundred, then look up." },
  { date: "2026-12-10", kind: "new", text: "Judge Button got a big brain upgrade (still hand-written rules, no AI). It now reads every sentence, picks out each claim and checks whether it was proven, admitted or answered, spots facts the two sides disagree on (a different day or amount) and sides with whoever backed theirs better, knows the game's own rules (being painted over or losing a bet isn't wrongdoing unless there was a promise, a trick or cheating), distrusts hedging, hearsay, proof-word stuffing and changing the subject, notices when you dodge its question, and writes a longer, structured ruling." },
  { date: "2026-12-09", kind: "new", text: "A much smarter Judge Button: it now catches spelling tricks and typos, understands \"not\" (no proof, not my fault), spots contradictions (\"Tuesday\" then \"Thursday\"), notices what both sides agree on, cross-examines you with the question that matters most, and writes a fuller ruling." },
  { date: "2026-12-09", kind: "new", text: "The Big Button Court is open (new Court tab). File a grievance against another player: an admin approves it and sets a court fee, both sides pay it, and Judge Button hears each side's arguments and rules. It rewards proof, specifics and clear reasoning, and marks you down for admitting fault, repeating yourself, flattery, threats and trying to give it orders. Rulings go on a public docket." },
  { date: "2026-12-08", kind: "news", text: "ANNOUNCEMENT: the Dusk Duel World Cup starts Thursday, December 17 at 4:30 PM Mountain Time. A single-elimination tournament opens in the new World Cup tab: sign up there before it starts." },
  { date: "2026-12-08", kind: "new", text: "World Cup seeding: your best Dusk Duel score against the bot before the start sets your seed. Higher scores get higher seeds and softer early opponents. Faster, cleaner wins score more." },
  { date: "2026-12-08", kind: "new", text: "Dusk Duel now has split screen: two players on one screen and one keyboard (P1 on A D W S + F G H, P2 on the arrow keys + , . /). It doesn't earn clicks or count toward seeds." },
  { date: "2026-12-08", kind: "new", text: "One device per account: logging in on a new device signs you out everywhere else, with a note explaining why." },
  { date: "2026-12-08", kind: "new", text: "You can now change your password: use the new Password button at the top. It signs your other devices out." },
  { date: "2026-12-06", kind: "new", text: "New message filter: inappropriate words are blocked in player names and club names, and starred out in gift notes, messages to the admins and Among C, Dusk Duel and Dustline Tanks chat and names. It still catches spaced-out letters, look-alike characters and small misspellings." },
  { date: "2026-12-06", kind: "fix", text: "Past messages were checked too: names and club names that broke the rules were replaced and the owners were told, and old gift notes and messages were cleaned up." },
  { date: "2026-12-03", kind: "new", text: "Both lotteries now cap you at 25 tickets per draw." },
  { date: "2026-12-03", kind: "fix", text: "Anyone who already held more than 25 tickets had the extra ones removed: lottery tickets were refunded in full, and Debt Lottery tickets were cancelled (the free clicks taken back, never into debt). Check your messages." },
  { date: "2026-12-03", kind: "news", text: "The Big Button now has a public repository, so you can see how it's built.", link: { href: REPO_URL, label: "View it on GitHub" } },
  { date: "2026-12-03", kind: "news", text: "We're working on a Minecraft server for the community. More news soon." },
  { date: "2026-12-03", kind: "new", text: "Canvas: when nobody buys a square for a while, the price falls (10% per hour after the first quiet hour). A purchase no longer snaps it back to full: it just stops falling for an hour and rises by the normal amount." },
  { date: "2026-12-02", kind: "new", text: "Community service for click debt is now just apologising to the Big Button, and it forgives 500 clicks." },
  { date: "2026-12-02", kind: "new", text: "Debt Lottery: you can take several tickets. More tickets means better odds of being the one who pays." },
  { date: "2026-12-02", kind: "new", text: "No more limits on sending clicks or on casino bets and buy-ins. Only your balance (and the small minimums) apply." },
  { date: "2026-12-02", kind: "new", text: "Fret Rush: harder difficulties and faster speeds now score more points, and the multiplier is shown in the settings." },
  { date: "2026-12-02", kind: "fix", text: "Fixed gifts of more than about 2.1 billion clicks failing. Balances and gift records are now 64-bit." },
  { date: null, kind: "new", text: "Wall of Fame: the top three Fret Rush players and casino winners get a click boost (+3, +2, +1 per click)." },
  { date: null, kind: "new", text: "The Debt Lottery: take 100 clicks, risk paying everyone's share back, and work off any debt with chores." },
  { date: null, kind: "new", text: "Among C can be played online with friends." },
  { date: null, kind: "fix", text: "Pages that are open in a background tab now stop polling the server, so they use less data." },
  { date: null, kind: "fix", text: "Ads have been removed." },
];
