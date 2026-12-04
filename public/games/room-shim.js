/*
 * window.claude.use('room') for The Big Button.
 *
 * Dusk Duel was written against a "room" service that only exists inside Claude's artifact viewer. This
 * file provides the same small API (peers / presence / onPeers / join / leave) on top of plain same-origin
 * HTTP — POST /api/room/sync — so online duels work anywhere the site loads, including through web proxies
 * (no WebRTC, no WebSockets).
 *
 * Every presence() call only records the change locally; a timer flushes the merged changes and, in the same
 * request, receives everyone else's presence. Lobby rooms sync about once a second, match rooms ten times
 * a second.
 */
(function () {
  'use strict';
  var API = '/api/room/sync';

  function uid() {
    try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* fall through */ }
    var s = '';
    for (var i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
    return s.slice(0, 8) + '-' + s.slice(8, 12) + '-' + s.slice(12, 16) + '-' + s.slice(16, 20) + '-' + s.slice(20);
  }
  var ME = uid();
  var live = [];

  function Room(name, opts) {
    this.name = name;
    this.ttl = opts.ttl;
    this.every = opts.every;
    this.minGap = opts.minGap;
    this.mine = {};
    this.pending = {};
    this.others = [];
    this.cbs = [];
    this.closeCbs = [];
    this.inflight = false;
    this.last = 0;
    this.fails = 0;
    this.closed = false;
    this.kick = null;
    var self = this;
    this.timer = setInterval(function () { self.flush(); }, this.every);
    live.push(this);
  }

  Room.prototype.peers = function () {
    var out = [{ peer: ME, sameTab: true, kind: 'viewer', presence: Object.assign({}, this.mine) }];
    for (var i = 0; i < this.others.length; i++) {
      out.push({ peer: this.others[i].peer, sameTab: false, kind: 'viewer', presence: this.others[i].presence });
    }
    return out;
  };

  Room.prototype.onPeers = function (cb, onClose) {
    if (typeof cb === 'function') this.cbs.push(cb);
    if (typeof onClose === 'function') this.closeCbs.push(onClose);
  };

  Room.prototype.presence = function (patch) {
    if (this.closed) return Promise.reject(new Error('room closed'));
    if (patch && typeof patch === 'object') {
      Object.assign(this.mine, patch);
      Object.assign(this.pending, patch);
    }
    // send soon (but not faster than minGap) so state changes like "searching" don't wait a whole poll
    var self = this;
    if (!this.kick) {
      var wait = Math.max(0, this.minGap - (Date.now() - this.last));
      this.kick = setTimeout(function () { self.kick = null; self.flush(); }, wait);
    }
    return Promise.resolve();
  };

  Room.prototype.flush = function () {
    if (this.closed || this.inflight) return Promise.resolve();
    var self = this;
    var patch = this.pending;
    this.pending = {};
    this.inflight = true;
    this.last = Date.now();
    return fetch(API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      cache: 'no-store',
      keepalive: false,
      body: JSON.stringify({ room: this.name, peer: ME, patch: patch, ttl: this.ttl })
    }).then(function (res) {
      if (!res.ok) throw new Error('sync ' + res.status);
      return res.json();
    }).then(function (data) {
      self.inflight = false;
      self.fails = 0;
      if (self.closed) return;
      self.others = Array.isArray(data.peers) ? data.peers : [];
      for (var i = 0; i < self.cbs.length; i++) { try { self.cbs[i](); } catch (e) { /* ignore */ } }
    }).catch(function (err) {
      self.inflight = false;
      // put the changes back so they go out with the next attempt (newer values win)
      self.pending = Object.assign({}, patch, self.pending);
      self.fails++;
      if (self.fails >= 8) self.close(true);
      if (self.fails === 1 && self.onFirstFail) self.onFirstFail(err);
    });
  };

  Room.prototype.close = function (notify) {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    if (this.kick) clearTimeout(this.kick);
    var i = live.indexOf(this);
    if (i >= 0) live.splice(i, 1);
    if (notify) for (var k = 0; k < this.closeCbs.length; k++) { try { this.closeCbs[k](); } catch (e) { /* ignore */ } }
  };

  Room.prototype.leave = function () {
    if (this.closed) return Promise.resolve();
    this.close(false);
    try {
      return fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, keepalive: true, body: JSON.stringify({ room: this.name, peer: ME, leave: true }) }).then(function () {}, function () {});
    } catch (e) { return Promise.resolve(); }
  };

  // match rooms: join the named sub-room, resolved once the server has seen us
  Room.prototype.join = function (name) {
    var sub = new Room(String(name), { ttl: 5, every: 100, minGap: 80 });
    return new Promise(function (resolve, reject) {
      sub.onFirstFail = function (err) { sub.close(false); reject(err); };
      sub.flush().then(function () {
        if (sub.closed) return;
        if (sub.fails > 0) { reject(new Error('join failed')); return; }
        resolve(sub);
      });
    });
  };

  // tell the server we're gone when the page closes
  function bye() {
    for (var i = 0; i < live.length; i++) {
      try {
        var blob = new Blob([JSON.stringify({ room: live[i].name, peer: ME, leave: true })], { type: 'text/plain' });
        navigator.sendBeacon(API, blob);
      } catch (e) { /* ignore */ }
    }
  }
  window.addEventListener('pagehide', bye);

  // generic rooms for other games (Among C): joinRoom(name, {ttl, every, minGap}) -> Promise<Room>
  window.claude = window.claude || {};
  window.claude.joinRoom = function (name, opts) {
    opts = opts || {};
    var sub = new Room(String(name), { ttl: opts.ttl || 5, every: opts.every || 100, minGap: opts.minGap || 80 });
    return new Promise(function (resolve, reject) {
      sub.onFirstFail = function (err) { sub.close(false); reject(err); };
      sub.flush().then(function () {
        if (sub.closed) return;
        if (sub.fails > 0) { reject(new Error('join failed')); return; }
        resolve(sub);
      });
    });
  };

  var lobby = null;
  window.claude = window.claude || {};
  if (!window.claude.use) {
    window.claude.use = function (name) {
      if (name !== 'room') return Promise.resolve(null);
      if (!lobby || lobby.closed) lobby = new Room('dusk-duel-lobby', { ttl: 10, every: 1000, minGap: 250 });
      return Promise.resolve(lobby);
    };
  }
})();
