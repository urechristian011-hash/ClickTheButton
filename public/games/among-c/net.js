/*
 * Among C online: deterministic lockstep over a presence relay.
 *
 * Every player runs the same WebAssembly simulation. Instead of sending positions, players send only their
 * INPUTS (held keys + one-off events like "kill", "vote", "chat"), each stamped with the simulation tick it
 * takes effect at (the current tick + a small input delay). A tick is executed only when every live human's
 * inputs for it have arrived, so all machines compute exactly the same game. A hash of the state is exchanged
 * every second so a divergence is noticed instead of silently showing different games.
 *
 * This file knows nothing about the network or the page: feed it other players' presence with incoming(), send
 * what outgoing() returns, and call pump() every frame. That keeps it testable in plain Node.
 */
(function (root) {
  'use strict';

  var EV_DROP = 5;
  var CHECK_EVERY = 60;

  function Lockstep(opt) {
    this.sim = opt.sim;                 // { step, apply_keys, apply_event, sim_hash }
    this.me = opt.slot;
    this.humans = opt.humans.slice().sort(function (a, b) { return a - b; });
    this.delay = opt.delay == null ? 20 : opt.delay;
    this.minDelay = this.delay;
    this.maxDelay = 42;
    this.now = opt.now || function () { return Date.now(); };
    this.stallMs = opt.stallMs || 4000;
    this.startStallMs = opt.startStallMs || 12000;
    this.localKeys = opt.localKeys || function () { return 0; };
    this.applyText = opt.applyText;     // (type, arg, text) -> sim.apply_event with a string
    this.onDesync = opt.onDesync || function () {};
    this.onDrop = opt.onDrop || function () {};
    this.onDropped = opt.onDropped || function () {};
    this.t = 0;                          // next tick to execute
    this.c = {};                         // commit: every tick < c[slot] is final for that slot
    this.h = {};                         // the other players' next tick (for pruning)
    this.entries = {};                   // slot -> { tick: [keys|null, events[]] }
    this.leaving = {};
    this.dropAt = {};                    // slot -> tick it becomes a bot
    this.decisions = {};                 // slot -> { t, fw }
    this.live = {};
    for (var i = 0; i < this.humans.length; i++) {
      var s = this.humans[i];
      this.live[s] = true;
      this.entries[s] = {};
      this.c[s] = this.delay;
      this.h[s] = 0;
    }
    this.lastKeys = 0;
    this.evq = [];
    this.stallSince = 0;
    this.hashes = {};                    // tick -> my hash
    this.theirHash = {};
    this.mismatch = false;
    this.version = 0;
    this.stalls = 0;
    this.dropped = false;
    this.leaveFlag = false;
  }

  Lockstep.prototype.queueEvent = function (type, arg, txt) {
    if (this.evq.length < 12) this.evq.push([type | 0, arg | 0, txt || '']);
  };

  Lockstep.prototype.isLive = function (slot, tick) {
    if (!this.live[slot]) return false;
    var d = this.dropAt[slot];
    return !(d !== undefined && tick >= d);
  };

  // stamp my input for tick t+delay (once per executed tick)
  Lockstep.prototype._stamp = function () {
    var target = this.t + this.delay;
    if (this.c[this.me] > target) return;
    var keys = this.localKeys() & 15;
    var rec = null;
    if (keys !== this.lastKeys || this.evq.length) {
      rec = [keys !== this.lastKeys ? keys : null, this.evq.splice(0, 6)];
      this.lastKeys = keys;
    }
    if (rec) this.entries[this.me][target] = rec;
    this.c[this.me] = target + 1;
    this.version++;
  };

  Lockstep.prototype._blockers = function () {
    var out = [];
    for (var i = 0; i < this.humans.length; i++) {
      var s = this.humans[i];
      if (s === this.me || !this.isLive(s, this.t)) continue;
      if (this.c[s] <= this.t) out.push(s);
    }
    return out;
  };

  Lockstep.prototype._decide = function (blockers) {
    // the lowest live human that is not itself blocking decides, so everyone agrees on where the dropout ends
    var decider = -1;
    for (var i = 0; i < this.humans.length; i++) {
      var s = this.humans[i];
      if (!this.isLive(s, this.t) || blockers.indexOf(s) >= 0) continue;
      decider = s; break;
    }
    if (decider !== this.me) return;
    var D0 = 0;
    for (var q = 0; q < this.humans.length; q++) if (this.humans[q] !== this.me && this.h[this.humans[q]] > D0) D0 = this.h[this.humans[q]];
    for (var b = 0; b < blockers.length; b++) {
      var v = blockers[b];
      if (this.decisions[v]) continue;
      this._adoptDecision(v, Math.max(this.c[v], D0), []);
    }
  };

  Lockstep.prototype._adoptDecision = function (v, D, fw) {
    if (this.decisions[v] || !this.live[v]) return;
    this.decisions[v] = { t: D, fw: fw || [] };
    for (var i = 0; fw && i < fw.length; i++) {
      var f = fw[i];
      if (f[0] >= this.t && !this.entries[v][f[0]]) this.entries[v][f[0]] = [f[1], f[2] || []];
    }
    if (this.c[v] < D) this.c[v] = D;
    this.dropAt[v] = D;
    this.version++;
    if (v === this.me) { this.dropped = true; this.onDropped(); }
  };

  // run as many ticks as are ready (up to max); returns how many ran
  Lockstep.prototype.pump = function (max) {
    var ran = 0;
    while (ran < max) {
      if (this.dropped) break;
      this._stamp();
      var blockers = this._blockers();
      if (blockers.length) {
        var nowMs = this.now();
        if (!this.stallSince) this.stallSince = nowMs;
        var limit = this.t === 0 ? this.startStallMs : this.stallMs;
        var anyLeft = false;
        for (var i = 0; i < blockers.length; i++) if (this.leaving[blockers[i]]) anyLeft = true;
        if (anyLeft) limit = Math.min(limit, 1200);
        if (nowMs - this.stallSince > limit) this._decide(blockers);
        break;
      }
      if (this.stallSince) {
        var waited = this.now() - this.stallSince;
        this.stallSince = 0;
        if (waited > 90 && this.delay < this.maxDelay) { this.delay = Math.min(this.maxDelay, this.delay + 3); this.stalls++; }
      }
      this._exec();
      ran++;
    }
    return ran;
  };

  Lockstep.prototype._exec = function () {
    var T = this.t, i, s;
    // dropouts become bots first
    for (i = 0; i < this.humans.length; i++) {
      s = this.humans[i];
      if (this.live[s] && this.dropAt[s] === T) {
        this.live[s] = false;
        this.sim.apply_event(s, EV_DROP, 0, 0);
        this.onDrop(s);
      }
    }
    for (i = 0; i < this.humans.length; i++) {
      s = this.humans[i];
      if (!this.live[s]) continue;
      var rec = this.entries[s][T];
      if (!rec) continue;
      if (rec[0] !== null && rec[0] !== undefined) this.sim.apply_keys(s, rec[0]);
      var ev = rec[1] || [];
      for (var j = 0; j < ev.length; j++) this.applyText(s, ev[j][0], ev[j][1], ev[j][2] || '');
    }
    this.sim.step();
    this.t = T + 1;
    if (this.t % CHECK_EVERY === 30) this._prune();
    if (this.t % CHECK_EVERY === 0) {
      var hh = this.sim.sim_hash() >>> 0;
      this.hashes[this.t] = hh;
      var old = this.t - CHECK_EVERY * 6;
      delete this.hashes[old];
      this.version++;
      this._compareHashes();
    }
  };

  Lockstep.prototype._prune = function () {
    var lim = this.t - 150;
    for (var s in this.entries) {
      var e = this.entries[s];
      for (var k in e) if (+k < lim) delete e[k];
    }
  };

  Lockstep.prototype._compareHashes = function () {
    if (this.mismatch) return;
    for (var p in this.theirHash) {
      var th = this.theirHash[p];
      for (var t in th) {
        if (this.hashes[t] !== undefined && this.hashes[t] !== th[t]) {
          this.mismatch = true;
          this.onDesync(+t, p);
          return;
        }
      }
    }
  };

  // what I publish: replace-style keys, so always the whole current value
  Lockstep.prototype.outgoing = function () {
    var minH = this.t, i, s;
    for (i = 0; i < this.humans.length; i++) {
      s = this.humans[i];
      if (s === this.me || !this.live[s]) continue;
      if (this.h[s] < minH) minH = this.h[s];
    }
    var mine = this.entries[this.me], inn = [];
    for (var k in mine) if (+k >= minH) inn.push([+k, mine[k][0], mine[k][1]]);
    var hs = {};
    for (var t in this.hashes) hs[t] = this.hashes[t];
    var d = {};
    for (var v in this.decisions) d[v] = this.decisions[v].t;
    var out = { c: this.c[this.me], h: this.t, in: inn, hs: hs };
    // relay what I know about players I'm waiting on, so a dropout's last inputs reach everyone
    var rc = {}, rl = {}, any = false;
    for (i = 0; i < this.humans.length; i++) {
      s = this.humans[i];
      if (s === this.me || !this.live[s] || this.dropAt[s] !== undefined || this.c[s] > this.t + 1) continue;
      any = true;
      rc[s] = this.c[s];
      var lst = [], ee = this.entries[s];
      for (var kk in ee) if (+kk >= minH) lst.push([+kk, ee[kk][0], ee[kk][1]]);
      rl[s] = lst.slice(-20);
    }
    if (any) { out.rc = rc; out.rl = rl; }
    if (Object.keys(d).length) out.d = d;
    if (this.leaveFlag) out.lv = 1;
    return out;
  };

  Lockstep.prototype.incoming = function (slot, p) {
    if (!p || slot === this.me || !this.live[slot] && this.dropAt[slot] === undefined) return;
    if (typeof p.c === 'number' && p.c > this.c[slot] && this.dropAt[slot] === undefined) this.c[slot] = p.c;
    if (typeof p.h === 'number') this.h[slot] = Math.max(this.h[slot], p.h);
    if (p.lv) this.leaving[slot] = true;
    if (Array.isArray(p.in) && this.dropAt[slot] === undefined) {
      var e = this.entries[slot];
      for (var i = 0; i < p.in.length; i++) {
        var r = p.in[i];
        if (r[0] >= this.t && !e[r[0]]) e[r[0]] = [r[1], r[2] || []];
      }
    }
    if (p.rc && typeof p.rc === 'object') {
      for (var rs in p.rc) {
        var sl = +rs;
        if (sl !== this.me && this.live[sl] && this.dropAt[sl] === undefined && typeof p.rc[rs] === 'number' && p.rc[rs] > this.c[sl]) this.c[sl] = p.rc[rs];
      }
    }
    if (p.rl && typeof p.rl === 'object') {
      for (var rk in p.rl) {
        var sl2 = +rk, lst = p.rl[rk], ent = this.entries[sl2];
        if (sl2 === this.me || !ent || !Array.isArray(lst) || this.dropAt[sl2] !== undefined) continue;
        for (var q = 0; q < lst.length; q++) if (lst[q][0] >= this.t && !ent[lst[q][0]]) ent[lst[q][0]] = [lst[q][1], lst[q][2] || []];
      }
    }
    if (p.hs && typeof p.hs === 'object') this.theirHash[slot] = p.hs;
    if (p.d && typeof p.d === 'object') {
      for (var v in p.d) {
        var dd = p.d[v];
        if (typeof dd === 'number') this._adoptDecision(+v, dd | 0, []);
      }
    }
    this._compareHashes();
  };

  Lockstep.prototype.leave = function () { this.leaveFlag = true; this.version++; };

  var api = { Lockstep: Lockstep, EV_DROP: EV_DROP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AmongNet = api;
})(typeof window !== 'undefined' ? window : globalThis);
