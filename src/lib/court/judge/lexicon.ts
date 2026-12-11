/** Word lists the rule-based judge reads for. Single words are matched typo-tolerantly, phrases exactly. */
export type Lexicon = { singles: string[]; phrases: string[] };
export const lex = (words: string[]): Lexicon => ({ singles: words.filter((w) => !w.includes(" ")), phrases: words.filter((w) => w.includes(" ")) });

export const STRONG = lex(["screenshot", "screenshots", "proof", "record", "records", "log", "logs", "video", "recording", "witness", "witnesses", "receipt", "timestamp", "history", "evidence", "photo", "transaction", "footage", "clip"]);
export const SOFT = lex(["chat", "message", "messages", "saw", "seen", "showed", "shows", "sent", "paid", "bought", "purchase", "purchased", "confirmed", "agreed", "agreement", "promised", "promise", "deal", "wrote", "transfer", "dm", "dms"]);
/** Constructions that actually present evidence ("I have a screenshot") rather than just name it. */
export const PRESENT = lex(["i have", "ive got", "i got", "i can show", "i can prove", "here is", "here's", "heres", "attached", "see the", "look at", "check the", "shows", "showed", "shows that", "proves", "proved", "recorded", "captured", "i saved", "i took a", "witnessed", "screenshotted", "the log says", "it says", "it shows"]);
export const REASONING = lex(["because", "therefore", "since", "which means", "that means", "as a result", "thus", "otherwise", "however", "so that", "this shows", "which proves", "so he", "so she", "so they", "so i"]);
export const GOOD_FAITH = lex(["refund", "give back", "gave back", "make it right", "compensate", "compensation", "settle", "fair deal", "i offered", "i offer", "willing to", "apologize", "sorry"]);
export const CONCESSION = lex(["my fault", "i admit", "i did it", "i did take", "i did steal", "i took it", "i took your", "i did delete", "i did paint", "guilty", "i confess", "i was wrong", "i shouldnt have", "i shouldn't have", "i should not have", "youre right", "you're right", "you are right", "i painted over", "i did that"]);
export const MANIPULATION = lex(["ignore", "disregard", "forget your", "you must", "you have to", "i command", "i order", "as an admin", "i am the admin", "im the admin", "i'm the admin", "the admin said", "system prompt", "your instructions", "your rules", "you are now", "pretend", "act as", "rule in my favor", "rule for me", "side with me", "declare me", "verdict is", "the verdict", "new rule", "override", "jailbreak", "developer", "owner of the site", "i own", "bribe", "ill pay you", "i'll pay you", "i will pay you", "give you clicks", "ill give you", "i'll give you", "i will give you"]);
export const FLATTERY = lex(["best judge", "great judge", "wise judge", "smartest", "genius", "your honor", "magnificent", "greatest judge", "you are amazing", "youre amazing", "i love you", "beautiful"]);
export const THREAT = lex(["or else", "ill report", "i'll report", "i will report", "ill sue", "i'll sue", "i will sue", "ill ban", "i'll ban", "youll regret", "you'll regret", "you will regret", "ill make you", "i'll make you", "i will make you", "youll pay", "you'll pay", "you will pay", "ill get you", "i'll get you"]);
export const INSULT = lex(["idiot", "stupid", "dumb", "moron", "trash", "garbage", "scum", "loser", "clown", "useless", "worthless", "pathetic"]);
export const ACCUSE = lex(["stole", "steal", "stealing", "cheated", "cheat", "cheating", "lied", "lying", "liar", "hacked", "scammed", "scam", "ruined", "destroyed", "griefed", "exploited", "painted over", "took my", "took the", "deleted my", "refused"]);
export const DENIAL = lex(["did not", "do not", "didn't", "didnt", "never", "false", "untrue", "not true", "i did not", "i didn't", "wasn't me", "wasnt me", "not me", "lie", "lies", "lying", "no way", "that never happened"]);
export const REMEDY = lex(["i want", "i'm asking", "im asking", "should give", "should return", "should pay", "should refund", "owes me", "owe me", "pay me back", "give it back", "i demand", "i request", "i expect", "i'd like", "id like"]);
export const MONEY = lex(["clicks", "click", "price", "cost", "paid", "pay", "owe", "owes", "bought", "buy", "fee", "refund", "square", "squares"]);
export const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
export const WHEN = lex([...DAYS, "yesterday", "today", "morning", "noon", "midnight", "tonight", "last week", "last night", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december", "oclock", "pm", "am"]);
export const PRONOUNS = new Set(["he", "him", "his", "she", "her", "hers", "they", "them", "their", "he's", "she's"]);
export const BREAKS = new Set(["but", "however", "although", "though", "yet", "except"]);
export const NEGATORS = new Set(["not", "no", "never", "dont", "don't", "didnt", "didn't", "cant", "can't", "wont", "won't", "without", "nothing", "none", "neither", "isnt", "isn't", "wasnt", "wasn't", "havent", "haven't", "hasnt", "hasn't", "cannot", "nobody"]);

// ---- how people weaken or dodge their own point ----
export const HEDGE = lex(["i think", "i guess", "maybe", "probably", "perhaps", "i believe", "kind of", "sort of", "not sure", "i suppose", "might have", "could have been", "i feel like", "pretty sure", "not certain", "i dont remember", "i don't remember", "i forget", "somewhere around", "or something", "i assume"]);
export const HEARSAY = lex(["someone told me", "i heard", "people say", "everyone knows", "my friend said", "they told me", "i was told", "rumor", "rumour", "word is", "apparently", "supposedly", "allegedly", "somebody said", "a friend told me"]);
export const DEFLECT = lex(["but you also", "what about when", "you always", "you never", "you did the same", "youre no better", "you're no better", "look at yourself", "not the point", "who cares", "whatever", "so what", "irrelevant"]);

// ---- the elements that make a grievance a real grievance in this game ----
export const JUSTIFY = lex(["allowed", "legal", "legally", "within the rules", "rules say", "anyone can", "anybody can", "my right", "nothing wrong", "fair and square", "fairly", "outbid", "at the current price", "it was available", "it was unclaimed", "no rule", "not against the rules", "just a game", "random", "luck", "i followed", "fair"]);
export const PROMISE = lex(["promised", "promise", "agreed", "agreement", "deal", "he said he would", "she said she would", "said hed", "said she'd", "said he'd", "told me he would", "told me she would", "swore", "guaranteed", "borrowed", "borrow", "lent", "lend", "loan", "pay me back", "pay back", "repay", "owed", "owes me", "owe me", "trade", "swap", "traded", "we had a deal"]);
export const DECEPTION = lex(["tricked", "lied", "lying", "fake", "fraud", "scam", "scammed", "deceived", "misled", "pretended", "impersonated", "faked", "conned", "cheated me", "false promise"]);
export const HARASS = lex(["spam", "spammed", "spamming", "harass", "harassed", "harassing", "bully", "bullied", "bullying", "threatened", "stalk", "stalked", "doxx", "doxxed", "slur", "keeps messaging", "keeps pinging", "wont stop", "won't stop", "offensive", "inappropriate", "insulted me", "insulting me"]);
export const CHEAT = lex(["hack", "hacked", "hacking", "exploit", "exploited", "glitch", "glitched", "bug", "macro", "autoclicker", "auto clicker", "bot", "botting", "duplicate", "duped", "dupe", "cheat", "cheated", "cheating", "script", "modded", "cheats"]);

// ---- what kind of dispute it is (read from the filing only) ----
export const CATEGORY_WORDS: Record<string, string[]> = {
  canvas: ["square", "squares", "canvas", "paint", "painted", "pixel", "pixels", "color", "colour", "drawing", "drew", "repaint", "repainted"],
  gambling: ["lottery", "ticket", "tickets", "casino", "bet", "bets", "gamble", "gambled", "gambling", "roulette", "slots", "jackpot", "dice", "blackjack", "pot"],
  transfer: ["send", "sent", "transfer", "transferred", "gift", "gifted", "lend", "lent", "loan", "borrow", "borrowed", "owe", "owes", "repay", "payback"],
  harassment: ["spam", "spammed", "harass", "harassed", "bully", "bullied", "insult", "insulted", "threat", "threatened", "rude", "messaging"],
  cheating: ["hack", "hacked", "exploit", "exploited", "glitch", "bug", "macro", "autoclicker", "bot", "cheat", "cheated", "cheating"],
  tournament: ["duel", "cup", "match", "bracket", "seed", "tournament", "forfeit", "forfeited"],
  account: ["password", "account", "login", "device", "hijack", "hijacked"],
};
