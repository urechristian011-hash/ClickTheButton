/*
 * Message filter: finds and masks inappropriate words, even when they are disguised.
 *
 * It copes with: spaces or punctuation between letters ("f u c k", "f.u.c.k"), stretched letters ("fuuuck"),
 * look-alike characters ("sh1t", "$hit", "@ss", fullwidth, accents, Cyrillic/Greek twins, zero-width characters),
 * masked letters ("f*ck", "sh**"), swapped, dropped or phonetically changed letters ("fcuk", "fuk", "phuck",
 * "biatch") and a few longer words with one typo ("fukcing"). Ordinary words that merely contain a bad word
 * ("class", "Scunthorpe", "cockpit") are left alone.
 *
 * Plain JavaScript with no dependencies: the server imports it and the browser games load the same file
 * (public/games/moderation.js is a copy, kept in sync by scripts/sync-moderation.mjs and checked by a test).
 * The word lists below are stored ROT13-encoded so this file is not itself full of slurs.
 *
 *   Moderation.check(text)   -> { flagged, matches: [{ start, end }] }   (indexes into Array.from(text))
 *   Moderation.clean(text)   -> text with every match replaced by asterisks
 *   Moderation.isClean(text) -> boolean
 */
(function (root) {
  'use strict';

  // Bump when the lists or rules change: past messages are scrubbed again once per version.
  var VERSION = 2;

  function rot13(s) { return s.replace(/[a-z]/g, function (c) { return String.fromCharCode((c.charCodeAt(0) - 97 + 13) % 26 + 97); }); }
  function words(s) { return rot13(s).split(' '); }
  function set(list) { var o = Object.create(null); for (var i = 0; i < list.length; i++) o[list[i]] = true; return o; }

  // stems matched anywhere inside a word / whole words only / multi-word phrases / words that get one-typo matching
  var STRONG = words('shpx fuvg ovgpu phag avttre avttn snttbg ergneq juber fyhg onfgneq nffubyr qhzonff wnpxnff nffung nffjvcr qvpxurnq pbpxfhpx zbgureshpx jnaxre oybjwbo unaqwbo crqbcuvy cnrqbcuvy phzfubg wrexbss wnpxbss genaal jrgonpx znfgheong rwnphyng qvpxjnq fuvgurnq shpxsnpr');
  var WEAK = words('nff nffrf nefr nefrf qvpx qvpxf pbpx pbpxf gvg gvgf gvggl gvggvrf chffl chffvrf phz phzf phzzrq phzzvat cravf cravfrf frk frkgvat cbea cbeab cbeabf ahqr ahqrf ubeal qvyqb qvyqbf obare nany encr encrq encrf encvat encvfg encvfgf jnax jnaxf jnaxrq jnaxvat snt sntf snttl qlxr qlxrf puvax puvaxf fcvp fcvpf tbbx tbbxf xvxr xvxrf pbba pbbaf avtn avtnf avtnu avtun avttnu avtthu avtthuf gjng gjngf gjnggrq cnxv cnxvf ornare ornaref gubg gubgf xlf zvys wvmm snc snccvat pyvg pyvgbevf betnfz obyybpxf oryyraq fynt');
  var PHRASES = words('xvyylbhefrys xvyyhefrys xvyylnfrys xvyylbfrys xvyylrefrys unatlbhefrys unathefrys arpxlbhefrys hanyvirlbhefrys');
  var FUZZY = words('shpxvat ohyyfuvg nffubyr onfgneq zbgureshpxre');
  // ordinary words that must never be flagged (they contain or sit next to a bad word)
  var COMMON = set('who re we are you your me my he she it its is as a an at be by do go if in no of on or so to up us the and for but not can all any was were had has have how why what when where that this with from they them then than will would could should there their here your you ve ll'.split(' '));
  var ALLOW = set('scunthorpe matsushita shittim dastard dastards sniggerer niggardliness niggardness mishit mishits shiitake shiitakes shitake shitakes retardant retardants retarding snigger sniggers sniggered sniggering niggard niggardly niggards slutsky slutsk wankel assassin assassins assassinate cocktail cockpit peacock hancock dickens dickinson analysis analyst analytic classic class glass grass bass mass pass assume assist assess essex sussex middlesex titan titanic title tithe annal annals rapping rapped rapper rappers ares rase unde shiite shiites shiitic cushite cushites cushitic washita brushite marshite swanker twanker bustard bustards'.split(' '));

  // ---------- normalising characters ----------
  var HOMO = {
    'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x', 'і': 'i', 'ѕ': 's',
    'ј': 'j', 'к': 'k', 'м': 'm', 'т': 't', 'н': 'h', 'в': 'b', 'ԁ': 'd', 'ӏ': 'l', 'ґ': 'r',
    'α': 'a', 'β': 'b', 'ε': 'e', 'ι': 'i', 'κ': 'k', 'ν': 'v', 'ο': 'o', 'ρ': 'p', 'τ': 't',
    'υ': 'u', 'χ': 'x', 'ω': 'w', 'η': 'n', 'ı': 'i', 'ɑ': 'a', 'ø': 'o', 'đ': 'd', 'ł': 'l',
    'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ð': 'd', 'þ': 'p', 'ɡ': 'g', 'ɢ': 'g', 'ℓ': 'l'
  };
  var DIGIT = { '0': 'o', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b' };
  var SYMBOL = { '@': 'a', '$': 's', '§': 's', '€': 'e', '¢': 'c' };
  var INWORD = { '!': 'i', '¡': 'i', '|': 'i', '+': 't', '(': 'c', '<': 'c' };
  var WILD = { '*': 1, '#': 1, '%': 1, '^': 1, '~': 1 };
  var INVISIBLE = /[­͏؜᠎​-‏‪-‮⁠-⁤﻿'’‘ʼ`´]/;

  function alnumLike(ch) {
    if (!ch) return false;
    var c = ch.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
    return /[a-z0-9]/.test(c) || HOMO[ch] !== undefined || HOMO[c] !== undefined || SYMBOL[ch] !== undefined;
  }

  // variant 0 reads "1" and "|" as i; variant 1 reads them as l and also z as s ("niggaz", "azz")
  function prepare(text, variant) {
    var cps = Array.from(text);
    var n = cps.length;
    var tokens = [];
    var cur = null;
    var letterAt = {};
    function brk() { cur = null; }
    function nextSolid(i, dir) { for (var k = i + dir; k >= 0 && k < n; k += dir) { if (INVISIBLE.test(cps[k])) continue; if (WILD[cps[k]]) continue; return cps[k]; } return ''; }
    function immediate(i, dir) { for (var k = i + dir; k >= 0 && k < n; k += dir) { if (INVISIBLE.test(cps[k])) continue; return cps[k]; } return ''; }
    for (var i = 0; i < n; i++) {
      var cp = cps[i];
      if (INVISIBLE.test(cp)) continue; // does not split a word, adds no letters
      var out = null;
      var low = cp.toLowerCase();
      if (HOMO[cp] !== undefined) out = HOMO[cp];
      else if (HOMO[low] !== undefined) out = HOMO[low];
      else if (/[a-z]/.test(low)) out = low;
      else if (/[0-9]/.test(cp)) {
        out = cp === '1' ? (variant ? 'l' : 'i') : (DIGIT[cp] || null);
      } else if (SYMBOL[cp]) {
        if (alnumLike(immediate(i, -1)) || alnumLike(immediate(i, 1))) out = SYMBOL[cp];
      } else if (INWORD[cp]) {
        if (alnumLike(immediate(i, -1)) && alnumLike(immediate(i, 1))) out = cp === '|' && variant ? 'l' : INWORD[cp];
      } else if (WILD[cp]) {
        if (alnumLike(nextSolid(i, -1)) || alnumLike(nextSolid(i, 1))) out = '?';
      } else {
        var d = cp.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
        if (d !== cp.toLowerCase() || d.length > 1) {
          // accented, fullwidth, ligature...: keep only if it decomposes to plain letters
          var plain = '';
          for (var q = 0; q < d.length; q++) {
            var dc = d.charAt(q);
            if (/[a-z]/.test(dc)) plain += dc; else if (HOMO[dc] !== undefined) plain += HOMO[dc]; else if (/[0-9]/.test(dc)) plain += (dc === '1' ? (variant ? 'l' : 'i') : (DIGIT[dc] || '')); else { plain = ''; break; }
          }
          if (plain) out = plain;
        }
      }
      if (out && variant && out === 'z') out = 's';
      if (variant && out && out.length === 1 && out === 'z') out = 's';
      if (out === null || out === '') { brk(); continue; }
      if (variant) out = out.replace(/z/g, 's');
      if (!cur) { cur = { s: '', first: i, last: i }; tokens.push(cur); }
      cur.s += out; cur.last = i;
      letterAt[i] = true;
    }
    for (var t = 0; t < tokens.length; t++) tokens[t].runs = runsOf(tokens[t].s);
    return { cps: cps, tokens: tokens, letterAt: letterAt };
  }

  // ---------- runs: "fuuuck" -> f,u(3),c,k ----------
  function runsOf(s) {
    var r = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (r.length && r[r.length - 1][0] === c) r[r.length - 1][1]++; else r.push([c, 1]);
    }
    return r;
  }
  function keyOf(runs) { var k = ''; for (var i = 0; i < runs.length; i++) k += runs[i][0]; return k; }
  // token runs equal word runs, every run at least as long as the word's ("asss" is "ass", "as" is not)
  function equalRuns(tr, wr) {
    if (tr.length !== wr.length) return false;
    for (var i = 0; i < tr.length; i++) if (tr[i][0] !== wr[i][0] || tr[i][1] < wr[i][1]) return false;
    return true;
  }
  function containsRuns(tr, wr) {
    for (var o = 0; o + wr.length <= tr.length; o++) {
      var ok = true;
      for (var k = 0; k < wr.length; k++) if (tr[o + k][0] !== wr[k][0] || tr[o + k][1] < wr[k][1]) { ok = false; break; }
      if (ok) return true;
    }
    return false;
  }

  // ---------- building the dictionary with spelling variants ----------
  var RULES = [['ck', 'k'], ['ck', 'c'], ['c', 'k'], ['k', 'c'], ['ph', 'f'], ['f', 'ph'], ['er', 'a'], ['er', 'ah'], ['er', 'uh'], ['ing', 'in'], ['u', 'v'], ['i', 'y']];
  var VOWEL_DROP = set(['fuck', 'shit', 'dick', 'bitch', 'bastard', 'asshole', 'whore']);
  function replaceAll(s, a, b) { return s.split(a).join(b); }
  function variantsOf(w, spelling) {
    var out = {}; out[w] = true;
    if (spelling) {
      for (var round = 0; round < 2; round++) {
        var cur = Object.keys(out);
        for (var i = 0; i < cur.length; i++) {
          var s = cur[i];
          for (var r = 0; r < RULES.length; r++) {
            var a = RULES[r][0], b = RULES[r][1];
            if (s.indexOf(a) < 0) continue;
            out[replaceAll(s, a, b)] = true;
            for (var at = s.indexOf(a); at >= 0; at = s.indexOf(a, at + 1)) out[s.slice(0, at) + b + s.slice(at + a.length)] = true;
          }
        }
      }
      if (VOWEL_DROP[w]) {
        for (var v = 1; v < w.length; v++) if ('aeiou'.indexOf(w.charAt(v)) >= 0) out[w.slice(0, v) + w.slice(v + 1)] = true;
        out[w.charAt(0) + w.slice(1).replace(/[aeiou]/g, '')] = true;
      }
    }
    // swapped neighbouring letters of the word itself (not of its spelling variants, which would match innocent words)
    if (spelling || w.length > 4) for (var p = 0; p + 1 < w.length; p++) if (w.charAt(p) !== w.charAt(p + 1)) out[w.slice(0, p) + w.charAt(p + 1) + w.charAt(p) + w.slice(p + 2)] = true;
    return Object.keys(out);
  }

  var exactMap = Object.create(null); // collapsed word -> [runs]
  var substr = Object.create(null);   // first letter -> [{ runs, len }]
  var stemList = [];                   // canonical stems for wildcard matching
  var wordList = [];                   // canonical whole words for wildcard matching
  function addExact(w) {
    if (ALLOW[w] || w.length < 3) return;
    var r = runsOf(w), k = keyOf(r);
    (exactMap[k] || (exactMap[k] = [])).push(r);
  }
  function addSubstr(w) {
    var r = runsOf(w);
    (substr[w.charAt(0)] || (substr[w.charAt(0)] = [])).push({ runs: r });
  }
  // is b just a on a with two neighbouring letters swapped?
  function isSwap(a, b) {
    if (a.length !== b.length) return false;
    var d = [];
    for (var i = 0; i < a.length; i++) if (a.charAt(i) !== b.charAt(i)) d.push(i);
    return d.length === 2 && d[1] === d[0] + 1 && a.charAt(d[0]) === b.charAt(d[1]) && a.charAt(d[1]) === b.charAt(d[0]);
  }
  (function build() {
    var i, j, vs;
    for (i = 0; i < STRONG.length; i++) {
      var st = STRONG[i];
      stemList.push(st);
      vs = variantsOf(st, true);
      for (j = 0; j < vs.length; j++) { if (vs[j] === st || (vs[j].length >= 5 && !isSwap(st, vs[j]))) addSubstr(vs[j]); else addExact(vs[j]); }
    }
    for (i = 0; i < WEAK.length; i++) {
      wordList.push(WEAK[i]);
      vs = variantsOf(WEAK[i], false);
      for (j = 0; j < vs.length; j++) addExact(vs[j]);
    }
  })();
  // a few spellings that the letter rules above do not reach
  var EXTRA_EXACT = words('ovngpu ovbgpu orbgpu olgpu olngpu');
  for (var ee = 0; ee < EXTRA_EXACT.length; ee++) addExact(EXTRA_EXACT[ee]);
  // one dropped letter of the long stems ("batard", "asshle", "motherfucer"): whole words only, and never the short stems,
  // where a dropped letter would spell an innocent word
  (function dropped() {
    for (var i = 0; i < STRONG.length; i++) {
      var st = STRONG[i];
      if (st.length < 7) continue;
      for (var p = 1; p < st.length; p++) addExact(st.slice(0, p) + st.slice(p + 1));
    }
  })();
  // swapped letters of short stems that are safe as substrings too ("fcuking")
  var EXTRA_SUBSTR = ['fcuk', 'fukc', 'ufck'];
  for (var xs = 0; xs < EXTRA_SUBSTR.length; xs++) addSubstr(EXTRA_SUBSTR[xs]);

  // ---------- matching one token ----------
  function dl1(a, b) { // Damerau-Levenshtein distance <= 1
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    var i = 0;
    while (i < la && i < lb && a.charAt(i) === b.charAt(i)) i++;
    if (i === la && i === lb) return true;
    if (la === lb) {
      if (a.slice(i + 1) === b.slice(i + 1)) return true;
      return i + 1 < la && a.charAt(i) === b.charAt(i + 1) && a.charAt(i + 1) === b.charAt(i) && a.slice(i + 2) === b.slice(i + 2);
    }
    return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  }
  var FUZZY_ALLOW = set(['ducking', 'tucking', 'bucking', 'sucking', 'mucking', 'lucking', 'bustard', 'bustards']);

  function wildMatch(tok, word, minFixed) {
    if (tok.length !== word.length) return false;
    var fixed = 0;
    for (var i = 0; i < tok.length; i++) {
      var c = tok.charAt(i);
      if (c === '?') continue;
      if (c !== word.charAt(i)) return false;
      fixed++;
    }
    return fixed >= minFixed;
  }
  function wildToken(s) {
    var i, w;
    for (i = 0; i < wordList.length; i++) { w = wordList[i]; if (wildMatch(s, w, w.length === 3 ? 1 : Math.max(2, Math.ceil(w.length / 3)))) return true; }
    for (i = 0; i < stemList.length; i++) {
      w = stemList[i];
      for (var o = 0; o + w.length <= s.length; o++) if (wildMatch(s.substr(o, w.length), w, Math.max(2, Math.ceil(w.length / 2)))) return true;
    }
    return false;
  }

  function matchToken(t, anchored) {
    var s = t.s;
    if (ALLOW[s]) return false;
    if (s.indexOf('?') >= 0) return wildToken(s);
    var list = exactMap[keyOf(t.runs)];
    if (list) for (var i = 0; i < list.length; i++) if (equalRuns(t.runs, list[i])) return true;
    var tr = t.runs;
    for (var o = 0; o < tr.length; o++) {
      if (anchored && o > 0) break; // pieces joined from "f u c k": the bad word must start at the first piece
      var cand = substr[tr[o][0]];
      if (!cand) continue;
      for (var k = 0; k < cand.length; k++) {
        var wr = cand[k].runs;
        if (o + wr.length > tr.length) continue;
        var ok = true;
        for (var q = 0; q < wr.length; q++) if (tr[o + q][0] !== wr[q][0] || tr[o + q][1] < wr[q][1]) { ok = false; break; }
        if (ok) return true;
      }
    }
    if (s.length >= 6 && !FUZZY_ALLOW[s]) {
      for (var f = 0; f < FUZZY.length; f++) if (FUZZY[f] !== s && dl1(s, FUZZY[f])) return true;
    }
    return false;
  }

  // ---------- phrases ----------
  var phraseRuns = PHRASES.map(function (p) { return runsOf(p); });
  function phraseAt(tokens, i) {
    var joined = '';
    for (var j = i; j < tokens.length && j < i + 5; j++) {
      joined += tokens[j].s;
      if (joined.length > 22) break;
      var jr = runsOf(joined);
      for (var p = 0; p < phraseRuns.length; p++) if (equalRuns(jr, phraseRuns[p])) return j;
    }
    return -1;
  }

  // ---------- one pass over the tokens ----------
  function scan(prep, found) {
    var tokens = prep.tokens, i, j;
    for (i = 0; i < tokens.length; i++) if (matchToken(tokens[i])) found.push([tokens[i].first, tokens[i].last]);
    // letters split up by spaces or punctuation: "f u c k", "fu ck", "s h it", "f uck"
    for (i = 0; i < tokens.length; i++) {
      if (tokens[i].s.length > 2 && !(tokens[i].s.length <= 4 && i + 1 < tokens.length)) continue;
      var joined = '', allShort = true, bestExact = -1;
      for (j = i; j < tokens.length && j < i + 10; j++) {
        var len = tokens[j].s.length;
        joined += tokens[j].s;
        if (len > 2) allShort = false;
        if (j === i) { if (len > 4) break; continue; }
        var ok = false;
        if (allShort) ok = true; // every piece is one or two letters
        else if (j === i + 1 && joined.length >= 4 && (tokens[i].s.length === 1 || tokens[j].s.length === 1) && tokens[i].s.length <= 4 && tokens[j].s.length <= 4) ok = true; // "f uck", "shi t"
        else break;
        if (ok && joined.length <= 24) {
          var jt = { s: joined, runs: runsOf(joined) };
          if (j === i + 1 && !allShort) { if (exactOnly(jt)) found.push([tokens[i].first, tokens[j].last]); }
          else if (exactOnly(jt)) { bestExact = j; } // the longest run that spells a whole bad word
          else if (bestExact < 0 && matchToken(jt, true)) { found.push([tokens[i].first, tokens[j].last]); break; } // ...or one that starts with it ("f u c k e r")
        }
      }
      if (bestExact >= 0) found.push([tokens[i].first, tokens[bestExact].last]);
    }
    // a word broken in two by a space or punctuation: "fa ggot", "nigge r", "bi tch". Both halves being everyday words
    // ("who re") is not enough to call it a disguise.
    for (i = 0; i + 1 < tokens.length; i++) {
      var pa = tokens[i].s, pb = tokens[i + 1].s, pj = pa + pb;
      if (pj.length < 4 || pj.length > 16 || (pa.length > 1 && pb.length > 1 && (pj.length < 5 || (COMMON[pa] && COMMON[pb])))) continue;
      if (pa.indexOf('?') >= 0 || pb.indexOf('?') >= 0) continue;
      if (exactOnly({ s: pj, runs: runsOf(pj) })) found.push([tokens[i].first, tokens[i + 1].last]);
    }
    for (i = 0; i < tokens.length; i++) {
      var e = phraseAt(tokens, i);
      if (e >= 0) found.push([tokens[i].first, tokens[e].last]);
    }
  }
  function exactOnly(t) {
    if (ALLOW[t.s]) return false;
    var list = exactMap[keyOf(t.runs)];
    if (list) for (var i = 0; i < list.length; i++) if (equalRuns(t.runs, list[i])) return true;
    for (var k = 0; k < stemList.length; k++) if (equalRuns(t.runs, runsOf(stemList[k]))) return true;
    return false;
  }

  function check(text) {
    if (typeof text !== 'string' || !text) return { flagged: false, matches: [] };
    var found = [];
    var a = prepare(text, 0), b = prepare(text, 1);
    scan(a, found);
    scan(b, found);
    found.sort(function (x, y) { return x[0] - y[0] || y[1] - x[1]; });
    var merged = [];
    for (var i = 0; i < found.length; i++) {
      var last = merged[merged.length - 1];
      if (last && found[i][0] <= last.end) { if (found[i][1] > last.end) last.end = found[i][1]; }
      else merged.push({ start: found[i][0], end: found[i][1] });
    }
    return { flagged: merged.length > 0, matches: merged, _cps: a.cps, _letters: a.letterAt };
  }

  function clean(text) {
    var r = check(text);
    if (!r.flagged) return typeof text === 'string' ? text : '';
    var out = [];
    var cps = r._cps;
    for (var i = 0; i < cps.length; i++) out.push(cps[i]);
    for (var m = 0; m < r.matches.length; m++) {
      for (var k = r.matches[m].start; k <= r.matches[m].end; k++) {
        var ch = cps[k];
        if (/[​-‏⁠-⁤﻿­]/.test(ch)) out[k] = '';
        else if (!/\s/.test(ch) && !/^[.,;:\-_\/\\'’]$/.test(ch)) out[k] = '*';
      }
    }
    return out.join('');
  }

  function isClean(text) { return !check(text).flagged; }

  var api = { VERSION: VERSION, check: function (t) { var r = check(t); return { flagged: r.flagged, matches: r.matches }; }, clean: clean, isClean: isClean };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Moderation = api;
})(typeof window !== 'undefined' ? window : globalThis);
