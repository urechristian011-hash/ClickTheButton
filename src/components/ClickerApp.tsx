"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Crown,
  Gift,
  LogOut,
  Mail,
  Search,
  Send,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
  Dices,
  Gamepad2,
  Paintbrush,
  Ticket,
  KeyRound,
  Newspaper,
  Swords,
  Scale,
  Trophy,
  MousePointerClick,
} from "lucide-react";
import AuthForm from "@/components/AuthForm";
import ChangePassword from "@/components/ChangePassword";
import CanvasPanel from "@/components/CanvasPanel";
import CasinoPanel from "@/components/CasinoPanel";
import GamesPanel from "@/components/GamesPanel";
import LotteryPanel from "@/components/LotteryPanel";
import FamePanel from "@/components/FamePanel";
import DevLogPanel from "@/components/DevLogPanel";
import { titleTick } from "@/lib/puzzle/client";
import CourtPanel from "@/components/CourtPanel";
import WorldCupPanel, { WorldCupBanner } from "@/components/WorldCupPanel";
import SendClicks from "@/components/SendClicks";
import PlaytestApply, { PlaytestButton } from "@/components/PlaytestApply";
import PlaytestAdmin from "@/components/PlaytestAdmin";
import { usePlaytest } from "@/components/playtest/usePlaytest";
import ClubLeaderboard from "@/components/ClubLeaderboard";
import ClubsPanel from "@/components/ClubsPanel";
import Leaderboard from "@/components/Leaderboard";
import MessagesPanel from "@/components/MessagesPanel";
import { createPollGate } from "@/lib/pollGate";
import { clickValue } from "@/lib/wall/rules";
import WorldCpsChart from "@/components/WorldCpsChart";
import {
  LEADERBOARD_PAGE_SIZE,
  getLevel,
  isAdminEmoji,
  type AdminLookupResult,
  type ClubSummary,
  type InboxMessage,
  type LeaderboardEntry,
  type LeaderboardPayload,
  type StoredPlayer,
  type YouEntry,
} from "@/lib/types";

const STORAGE_KEY = "big-button:player:v1";
const SOUND_KEY = "big-button:sound:v1";
const FLUSH_MS = 600;
const POLL_MS = 2500;
const MAX_BATCH = 100;
const BOARD_SIZE = LEADERBOARD_PAGE_SIZE;
const ANTI_CHEAT_CPS = 30;
const ANTI_CHEAT_BASE_PENALTY = 100;
const REWARD_PROGRAM_GOAL = 100;
const INBOX_POLL_MS = 4000;
const STABILITY_BAND_CPS = 4;
const STABILITY_DURATION_MS = 60 * 1000;
const STABILITY_MIN_CPS = 1;

const SIGNED_OUT_ELSEWHERE = "You were signed out: this account was opened on another device (or its password was changed). Only one device can be signed in at a time.";

const numberFormat = new Intl.NumberFormat("en-US");

type Pop = { id: number; x: number; y: number; value: number };
type Ripple = { id: number };

function readStoredPlayer(): StoredPlayer | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPlayer>;
    if (typeof parsed.id === "string" && typeof parsed.secret === "string" && parsed.name) {
      return {
        id: parsed.id,
        secret: parsed.secret,
        name: parsed.name,
        emoji: typeof parsed.emoji === "string" ? parsed.emoji : "🔥",
      };
    }
  } catch {
    // ignore malformed storage
  }
  return null;
}

export default function ClickerApp({ initial }: { initial: LeaderboardPayload }) {
  const [hydrated, setHydrated] = useState(false);
  const [player, setPlayer] = useState<StoredPlayer | null>(null);
  const [board, setBoard] = useState<LeaderboardPayload>(initial);
  const [myClicks, setMyClicks] = useState(0);
  const [pops, setPops] = useState<Pop[]>([]);
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const [cps, setCps] = useState(0);
  const [live, setLive] = useState(true);
  // leaderboard tabs: `userPage` is a tab the player picked, `autoPage` is the
  // tab their own rank landed on when they first loaded (frozen so the view
  // doesn't jump around as ranks shuffle)
  const [userPage, setUserPage] = useState<number | null>(null);
  const [autoPage, setAutoPage] = useState<number | null>(null);
  const [pageData, setPageData] = useState<{ page: number; entries: LeaderboardEntry[] } | null>(
    null,
  );
  const autoPageRef = useRef<number | null>(null);
  const pageRef = useRef(1);
  const [soundOn, setSoundOn] = useState(false);
  const [cheatWarning, setCheatWarning] = useState<string | null>(null);
  const [adminQuery, setAdminQuery] = useState("");
  const [adminResult, setAdminResult] = useState<AdminLookupResult | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminLoading, setAdminLoading] = useState(false);
  const [messageUsername, setMessageUsername] = useState("");
  const [messageBody, setMessageBody] = useState("");
  const [messageStatus, setMessageStatus] = useState<string | null>(null);
  const [messageSending, setMessageSending] = useState(false);
  const [inbox, setInbox] = useState<InboxMessage[]>([]);
  const [clubBoard, setClubBoard] = useState<{ clubs: ClubSummary[]; yourClub: ClubSummary | null }>({
    clubs: [],
    yourClub: null,
  });
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [sendTo, setSendTo] = useState("");
  const [section, setSection] = useState<"game" | "casino" | "games" | "canvas" | "lottery" | "fame" | "cup" | "court" | "devlog">("game");
  const [captchaOpen, setCaptchaOpen] = useState(false);
  const [captchaQuestion, setCaptchaQuestion] = useState<{
    a: number;
    b: number;
    op: "+" | "×";
    answer: number;
  } | null>(null);
  const [captchaInput, setCaptchaInput] = useState("");
  const [captchaError, setCaptchaError] = useState<string | null>(null);

  const pendingRef = useRef(0);
  // value of one click (1 + 0.001 per owned wall square) and its fractional carry
  const valueRef = useRef(1);
  const carryRef = useRef(0);
  const [clickVal, setClickVal] = useState(1);
  // Wall of Fame top-three bonus (+3 / +2 / +1 per click), added on top of the square bonus
  const fameBoostRef = useRef(0);
  const squaresRef = useRef(0);
  const refreshValue = useCallback(() => {
    const v = Math.round((clickValue(squaresRef.current) + fameBoostRef.current) * 1000) / 1000;
    valueRef.current = v;
    setClickVal(v);
  }, []);
  const applySquares = useCallback((squares: number, boost?: number) => {
    squaresRef.current = squares;
    if (typeof boost === "number") fameBoostRef.current = boost;
    refreshValue();
  }, [refreshValue]);
  const inflightRef = useRef(false);
  const playerRef = useRef<StoredPlayer | null>(null);
  const clickTimesRef = useRef<number[]>([]);
  const idRef = useRef(0);
  const audioRef = useRef<AudioContext | null>(null);
  const comboRef = useRef(0);
  const cpsRef = useRef(0);
  const cheatTimeoutRef = useRef<number | null>(null);
  const streakStartRef = useRef<number | null>(null);
  const streakMinRef = useRef(0);
  const streakMaxRef = useRef(0);
  const captchaOpenRef = useRef(false);
  const lastFlushRef = useRef<number>(0);
  // Time of the last authoritative balance from the canvas. Responses that were
  // requested before it describe an older balance and must not overwrite it.
  const syncAtRef = useRef(0);

  useEffect(() => {
    playerRef.current = player;
  }, [player]);

  const [signedOutNote, setSignedOutNote] = useState<string | null>(null);
  const [passwordOpen, setPasswordOpen] = useState(false);

  // `note` explains an involuntary sign-out; the log-out button passes a click event instead, which is ignored
  const forget = useCallback((note?: unknown) => {
    setSignedOutNote(typeof note === "string" ? note : null);
    setPasswordOpen(false);
    window.localStorage.removeItem(STORAGE_KEY);
    pendingRef.current = 0;
    setPlayer(null);
    setMyClicks(0);
    autoPageRef.current = null;
    setAutoPage(null);
    setUserPage(null);
    setPageData(null);
  }, []);

  const fetchPage = useCallback(async (page: number) => {
    try {
      const res = await fetch(`/api/leaderboard?page=${page}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as LeaderboardPayload;
      setPageData({ page: data.page, entries: data.entries });
    } catch {
      // the main board poll already surfaces offline state
    }
  }, []);

  const refresh = useCallback(
    async (playerId?: string | null) => {
      const startedAt = Date.now();
      try {
        const url = playerId
          ? `/api/leaderboard?playerId=${encodeURIComponent(playerId)}`
          : "/api/leaderboard";
        const secret = playerId ? playerRef.current?.secret : undefined;
        const res = await fetch(url, { cache: "no-store", headers: secret ? { "x-player-secret": secret } : undefined });
        if (!res.ok) {
          setLive(false);
          return;
        }
        const data = (await res.json()) as LeaderboardPayload;
        setBoard(data);
        setLive(true);
        if (playerId) {
          if (!data.you) {
            forget();
          } else if (data.sessionOk === false) {
            forget(SIGNED_OUT_ELSEWHERE); // somebody logged in on another device
          } else {
            const confirmed = data.you.clicks;
            if (typeof data.you.squares === "number") applySquares(data.you.squares, data.you.boost);
            if (startedAt >= syncAtRef.current) {
              // in click debt the server number is the truth (it can drop below what we showed); otherwise never go backwards
              const sum = confirmed + pendingRef.current;
              setMyClicks((prev) => (sum < 0 ? sum : Math.max(prev, sum)));
            }
            if (autoPageRef.current === null) {
              // first time we know their rank: open the tab their spot is on
              const landing = Math.max(1, Math.ceil(data.you.rank / BOARD_SIZE));
              autoPageRef.current = landing;
              setAutoPage(landing);
              if (landing !== 1) void fetchPage(landing);
            }
            if (data.you.emoji && data.you.emoji !== playerRef.current?.emoji) {
              setPlayer((prev) => {
                if (!prev) return prev;
                const updated = { ...prev, emoji: data.you!.emoji };
                try {
                  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
                } catch {
                  // storage unavailable — the in-memory value still updates
                }
                return updated;
              });
            }
          }
        }
      } catch {
        setLive(false);
      }
    },
    [forget, fetchPage, applySquares],
  );

  const refreshClubs = useCallback(async (playerId?: string | null) => {
    try {
      const url = playerId
        ? `/api/clubs?playerId=${encodeURIComponent(playerId)}`
        : "/api/clubs";
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        clubs: ClubSummary[];
        yourClub: ClubSummary | null;
      };
      setClubBoard({ clubs: data.clubs, yourClub: data.yourClub });
    } catch {
      // the player leaderboard poll already surfaces offline state
    }
  }, []);

  const flush = useCallback(async () => {
    const current = playerRef.current;
    if (!current || inflightRef.current || pendingRef.current < 1) return;

    const amount = Math.min(pendingRef.current, MAX_BATCH);
    pendingRef.current -= amount;
    inflightRef.current = true;

    const now = performance.now();
    const elapsedMs = lastFlushRef.current > 0 ? now - lastFlushRef.current : FLUSH_MS;
    lastFlushRef.current = now;
    const startedAt = Date.now();

    try {
      const res = await fetch("/api/clicks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          playerId: current.id,
          secret: current.secret,
          amount,
          cps: cpsRef.current,
          elapsedMs,
        }),
      });

      if (res.status === 401) {
        forget(SIGNED_OUT_ELSEWHERE);
        return;
      }
      if (!res.ok) {
        pendingRef.current += amount;
        setLive(false);
        return;
      }

      const data = (await res.json()) as { clicks: number; squares?: number; boost?: number };
      setLive(true);
      if (typeof data.squares === "number") applySquares(data.squares, data.boost);
      if (startedAt >= syncAtRef.current) {
        const sum = data.clicks + pendingRef.current;
        setMyClicks((prev) => (sum < 0 ? sum : Math.max(prev, sum)));
      }
    } catch {
      pendingRef.current += amount;
      setLive(false);
    } finally {
      inflightRef.current = false;
    }
  }, [forget, applySquares]);

  // hydrate identity from this browser
  useEffect(() => {
    setHydrated(true);
    setSoundOn(window.localStorage.getItem(SOUND_KEY) === "on");
    const stored = readStoredPlayer();
    if (stored) {
      setPlayer(stored);
      void refresh(stored.id);
      void refreshClubs(stored.id);
    } else {
      void refresh(null);
      void refreshClubs(null);
    }
  }, [refresh, refreshClubs]);

  // push queued clicks to the server
  useEffect(() => {
    const timer = window.setInterval(() => void flush(), FLUSH_MS);
    return () => window.clearInterval(timer);
  }, [flush]);

  // keep the board fresh (not while the tab is hidden, and slowly while nobody is touching it)
  useEffect(() => {
    const gate = createPollGate();
    const timer = window.setInterval(() => {
      if (gate()) {
        void refresh(playerRef.current?.id ?? null);
        void refreshClubs(playerRef.current?.id ?? null);
        if (pageRef.current !== 1) void fetchPage(pageRef.current);
      }
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh, refreshClubs, fetchPage]);

  // never lose clicks when the tab closes
  useEffect(() => {
    const drain = () => {
      const current = playerRef.current;
      if (!current || pendingRef.current < 1) return;
      const amount = Math.min(pendingRef.current, MAX_BATCH);
      pendingRef.current = 0;
      const now = performance.now();
      const elapsedMs = lastFlushRef.current > 0 ? now - lastFlushRef.current : FLUSH_MS;
      lastFlushRef.current = now;
      const body = JSON.stringify({
        playerId: current.id,
        secret: current.secret,
        amount,
        cps: cpsRef.current,
        elapsedMs,
      });
      if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        navigator.sendBeacon("/api/clicks", new Blob([body], { type: "text/plain" }));
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") drain();
    };
    window.addEventListener("pagehide", drain);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", drain);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // clicks-per-second readout
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = performance.now();
      clickTimesRef.current = clickTimesRef.current.filter((t) => now - t < 2000);
      const next = Math.round((clickTimesRef.current.length / 2) * 10) / 10;
      cpsRef.current = next;
      setCps((prev) => (prev === next ? prev : next));
      if (clickTimesRef.current.length === 0) comboRef.current = 0;
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  // anti-cheat guard: every second you're over the cps limit, lose (cps + 100) clicks
  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = cpsRef.current;
      if (current <= ANTI_CHEAT_CPS) return;

      const penalty = Math.round(current) + ANTI_CHEAT_BASE_PENALTY;
      pendingRef.current = Math.max(0, pendingRef.current - penalty);
      setMyClicks((prev) => Math.max(0, prev - penalty));

      setCheatWarning(
        `Anti-cheat triggered — clicking too fast (${current.toFixed(1)}/s). -${penalty} clicks.`,
      );
      if (cheatTimeoutRef.current) window.clearTimeout(cheatTimeoutRef.current);
      cheatTimeoutRef.current = window.setTimeout(() => setCheatWarning(null), 1500);
    }, 1000);
    return () => {
      window.clearInterval(timer);
      if (cheatTimeoutRef.current) window.clearTimeout(cheatTimeoutRef.current);
    };
  }, []);

  const generateCaptcha = useCallback(() => {
    const a = Math.floor(Math.random() * 8) + 2;
    const b = Math.floor(Math.random() * 8) + 2;
    const op: "+" | "×" = Math.random() < 0.5 ? "+" : "×";
    const answer = op === "+" ? a + b : a * b;
    setCaptchaQuestion({ a, b, op, answer });
    setCaptchaInput("");
    setCaptchaError(null);
  }, []);

  const openCaptcha = useCallback(() => {
    captchaOpenRef.current = true;
    setCaptchaOpen(true);
    generateCaptcha();
    // require a fresh, full stable streak after this is solved
    streakStartRef.current = null;
  }, [generateCaptcha]);

  const submitCaptcha = useCallback(() => {
    if (!captchaQuestion) return;
    const value = Number(captchaInput.trim());
    if (!Number.isFinite(value) || value !== captchaQuestion.answer) {
      setCaptchaError("Not quite — try again.");
      generateCaptcha();
      return;
    }
    captchaOpenRef.current = false;
    setCaptchaOpen(false);
    setCaptchaQuestion(null);
  }, [captchaQuestion, captchaInput, generateCaptcha]);

  // stability guard: a clicks/sec rate that barely varies for a long stretch
  // looks like an auto-clicker rather than a human, so ask for a quick
  // captcha to confirm there's a person here.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (captchaOpenRef.current) return;

      const current = cpsRef.current;
      if (current < STABILITY_MIN_CPS) {
        streakStartRef.current = null;
        return;
      }

      if (streakStartRef.current === null) {
        streakStartRef.current = performance.now();
        streakMinRef.current = current;
        streakMaxRef.current = current;
        return;
      }

      const nextMin = Math.min(streakMinRef.current, current);
      const nextMax = Math.max(streakMaxRef.current, current);

      if (nextMax - nextMin > STABILITY_BAND_CPS) {
        // the rate moved outside the band — start timing a new streak
        streakStartRef.current = performance.now();
        streakMinRef.current = current;
        streakMaxRef.current = current;
        return;
      }

      streakMinRef.current = nextMin;
      streakMaxRef.current = nextMax;

      if (performance.now() - streakStartRef.current >= STABILITY_DURATION_MS) {
        openCaptcha();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [openCaptcha]);

  const blip = useCallback(() => {
    if (!soundOn) return;
    try {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = audioRef.current ?? new Ctor();
      audioRef.current = ctx;
      if (ctx.state === "suspended") void ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const step = Math.min(comboRef.current, 16);
      osc.type = "triangle";
      osc.frequency.value = 340 + step * 28;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.09, ctx.currentTime + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.13);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.14);
    } catch {
      // audio is a nice-to-have
    }
  }, [soundOn]);

  const [buttonText, setButtonText] = useState<string | null>(null);
  const buttonTextTimer = useRef<number | null>(null);
  const showOnButton = useCallback((text: string) => {
    setButtonText(text);
    if (buttonTextTimer.current) window.clearTimeout(buttonTextTimer.current);
    buttonTextTimer.current = window.setTimeout(() => setButtonText(null), 10_000);
  }, []);

  const registerClick = useCallback(
    (clientX: number, clientY: number, el: HTMLElement) => {
      if (!playerRef.current || captchaOpenRef.current) return;

      pendingRef.current += 1;
      titleTick(playerRef.current, showOnButton);
      comboRef.current += 1;
      clickTimesRef.current.push(performance.now());
      carryRef.current += valueRef.current;
      const whole = Math.floor(carryRef.current + 1e-9);
      carryRef.current -= whole;
      setMyClicks((prev) => prev + whole);

      const rect = el.getBoundingClientRect();
      const x = clientX - rect.left + (Math.random() * 24 - 12);
      const y = clientY - rect.top;
      const id = ++idRef.current;

      setPops((prev) => [...prev.slice(-16), { id, x, y, value: Math.round(valueRef.current * 1000) / 1000 }]);
      setRipples((prev) => [...prev.slice(-4), { id }]);
      window.setTimeout(() => {
        setPops((prev) => prev.filter((pop) => pop.id !== id));
        setRipples((prev) => prev.filter((ripple) => ripple.id !== id));
      }, 900);

      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(6);
      }
      blip();

      if (pendingRef.current >= 20) void flush();
    },
    [blip, flush, showOnButton],
  );

  // The canvas spends clicks, so its balance is the truth: unlike the
  // clicker (which only ever counts up), this one may go down.
  const onBalanceSync = useCallback((balance: number) => {
    syncAtRef.current = Date.now();
    setMyClicks(balance + pendingRef.current);
  }, []);

  const handleJoined = useCallback(
    (joined: StoredPlayer, clicks: number) => {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(joined));
      setSignedOutNote(null);
      setPlayer(joined);
      playerRef.current = joined;
      setMyClicks(clicks);
      // land on the tab their own spot is on
      autoPageRef.current = null;
      setAutoPage(null);
      setUserPage(null);
      void refresh(joined.id);
    },
    [refresh],
  );

  const toggleSound = useCallback(() => {
    setSoundOn((prev) => {
      const next = !prev;
      window.localStorage.setItem(SOUND_KEY, next ? "on" : "off");
      return next;
    });
  }, []);

  const mergedEntries: LeaderboardEntry[] = useMemo(() => {
    const list: LeaderboardEntry[] = board.entries.map((entry) =>
      player && entry.id === player.id ? { ...entry, clicks: Math.max(entry.clicks, myClicks) } : entry,
    );

    if (player && !list.some((entry) => entry.id === player.id)) {
      const lowest = list.length > 0 ? list[list.length - 1].clicks : 0;
      if (list.length < BOARD_SIZE || myClicks > lowest) {
        list.push({
          id: player.id,
          name: player.name,
          emoji: player.emoji,
          clicks: myClicks,
          rank: 0,
        });
      }
    }

    return list
      .sort((a, b) => b.clicks - a.clicks)
      .slice(0, BOARD_SIZE)
      .map((entry, index) => ({ ...entry, rank: index + 1 }));
  }, [board.entries, myClicks, player]);

  const you: YouEntry | null = useMemo(() => {
    if (!player) return null;
    const inList = mergedEntries.find((entry) => entry.id === player.id);
    if (inList) return inList;
    return {
      id: player.id,
      name: player.name,
      emoji: player.emoji,
      clicks: myClicks,
      rank: board.you?.rank ?? Math.max(board.totalPlayers, 1),
    };
  }, [board.totalPlayers, board.you?.rank, mergedEntries, myClicks, player]);

  const totalPlayersShown = Math.max(board.totalPlayers, player ? 1 : 0);
  const totalPages = Math.max(1, Math.ceil(totalPlayersShown / BOARD_SIZE));
  const youPage =
    board.you && you ? Math.min(totalPages, Math.max(1, Math.ceil(you.rank / BOARD_SIZE))) : null;
  const effectivePage = Math.min(totalPages, Math.max(1, userPage ?? autoPage ?? 1));

  useEffect(() => {
    pageRef.current = effectivePage;
  }, [effectivePage]);

  const selectPage = useCallback(
    (page: number) => {
      setUserPage(page);
      if (page !== 1) void fetchPage(page);
    },
    [fetchPage],
  );

  const viewEntries: LeaderboardEntry[] | null = useMemo(() => {
    if (effectivePage === 1) return mergedEntries;
    if (!pageData || pageData.page !== effectivePage) return null;
    return pageData.entries.map((entry) =>
      player && entry.id === player.id
        ? { ...entry, clicks: Math.max(entry.clicks, myClicks) }
        : entry,
    );
  }, [effectivePage, mergedEntries, pageData, player, myClicks]);

  const isAdmin = useMemo(() => isAdminEmoji(player?.emoji), [player?.emoji]);
  const playtest = usePlaytest(player);
  const [applyOpen, setApplyOpen] = useState(false);
  const level = useMemo(() => getLevel(myClicks), [myClicks]);
  const levelProgressPct = level.next
    ? Math.min(
        100,
        Math.max(
          0,
          Math.round(
            ((myClicks - level.threshold) / (level.next.threshold - level.threshold)) * 100,
          ),
        ),
      )
    : 100;

  const adminSearch = useCallback(async () => {
    const current = playerRef.current;
    const username = adminQuery.trim();
    if (!current || !username) return;

    setAdminLoading(true);
    setAdminError(null);
    setAdminResult(null);

    try {
      const res = await fetch("/api/admin/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ playerId: current.id, secret: current.secret, username }),
      });
      const data = (await res.json()) as AdminLookupResult & { error?: string };
      if (!res.ok) {
        setAdminError(data.error ?? "Search failed.");
        return;
      }
      setAdminResult(data);
    } catch {
      setAdminError("Search failed — check your connection.");
    } finally {
      setAdminLoading(false);
    }
  }, [adminQuery]);

  const sendAdminMessage = useCallback(async () => {
    const current = playerRef.current;
    const username = messageUsername.trim();
    const message = messageBody.trim();
    if (!current || !username || !message) return;

    setMessageSending(true);
    setMessageStatus(null);

    try {
      const res = await fetch("/api/admin/message", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          playerId: current.id,
          secret: current.secret,
          username,
          message,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setMessageStatus(data.error ?? "Could not send that message.");
        return;
      }
      setMessageStatus(`Sent to ${username}.`);
      setMessageBody("");
    } catch {
      setMessageStatus("Could not send — check your connection.");
    } finally {
      setMessageSending(false);
    }
  }, [messageUsername, messageBody]);

  const dismissMessage = useCallback((id: string) => {
    setInbox((prev) => prev.filter((entry) => entry.id !== id));
    const current = playerRef.current;
    if (!current) return;
    void fetch("/api/messages/ack", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ playerId: current.id, secret: current.secret, ids: [id] }),
    }).catch(() => {
      // best-effort — worst case the message reappears on the next poll
    });
  }, []);

  // poll for admin messages while logged in
  useEffect(() => {
    if (!player) {
      setInbox([]);
      return;
    }

    let cancelled = false;

    const check = async () => {
      const current = playerRef.current;
      if (!current) return;
      try {
        const res = await fetch("/api/messages", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ playerId: current.id, secret: current.secret }),
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { messages?: InboxMessage[] };
        if (!cancelled && data.messages) {
          setInbox((prev) => {
            const seen = new Set(prev.map((entry) => entry.id));
            const fresh = data.messages!.filter((entry) => !seen.has(entry.id));
            return fresh.length > 0 ? [...prev, ...fresh] : prev;
          });
        }
      } catch {
        // offline or transient — try again on the next tick
      }
    };

    void check();
    const gate = createPollGate();
    const timer = window.setInterval(() => { if (gate()) void check(); }, INBOX_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [player]);

  const globalClicks = useMemo(() => {
    const confirmedMine = board.you?.clicks ?? myClicks;
    return board.totalClicks + Math.max(0, myClicks - confirmedMine);
  }, [board.totalClicks, board.you?.clicks, myClicks]);

  const leader = mergedEntries[0] ?? null;
  const gapToNext = useMemo(() => {
    if (!you || you.rank <= 1) return null;
    const ahead = mergedEntries.find((entry) => entry.rank === you.rank - 1);
    if (!ahead) return null;
    return Math.max(0, ahead.clicks - you.clicks) + 1;
  }, [mergedEntries, you]);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:py-12">
      {cheatWarning ? (
        <div
          role="alert"
          className="fixed left-1/2 top-4 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-rose-400/40 bg-rose-500/95 px-4 py-2.5 text-sm font-bold text-white shadow-[0_10px_30px_-8px_rgba(244,63,94,0.7)]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          {cheatWarning}
        </div>
      ) : null}

      {inbox.length > 0 ? (
        <div className="fixed bottom-4 right-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2">
          {inbox.map((entry) => (
            <div
              key={entry.id}
              role="status"
              className="rounded-2xl border border-indigo-400/30 bg-slate-900/95 p-3.5 shadow-[0_10px_30px_-8px_rgba(0,0,0,0.6)] backdrop-blur"
            >
              <div className="flex items-start gap-2">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-indigo-300">
                    Message from {entry.fromName}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-100">
                    {entry.body}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => dismissMessage(entry.id)}
                  className="shrink-0 rounded-full p-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
                  aria-label="Dismiss message"
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.35em] text-indigo-300">
            One button. Global glory.
          </p>
          <h1 className="shimmer-text mt-1 text-4xl font-black tracking-tight sm:text-5xl">
            THE BIG BUTTON
          </h1>
          <p className="mt-2 max-w-md text-sm text-slate-300">
            Every press is saved to a shared Postgres database. Climb the leaderboard, defend
            your rank.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {player ? (
            <button type="button" onClick={() => { setSendTo(""); setSendOpen(true); }} className="flex items-center gap-2 rounded-full border border-pink-300/30 bg-pink-400/10 px-4 py-2 text-sm font-bold text-pink-100 hover:bg-pink-400/20">
              <Gift className="h-3.5 w-3.5" aria-hidden />Send clicks
            </button>
          ) : null}
          {player ? <PlaytestButton status={playtest.status} isAdmin={isAdmin} onOpen={() => setApplyOpen(true)} /> : null}
          <button
            type="button"
            onClick={() => setMessagesOpen((prev) => !prev)}
            className="relative flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
            aria-pressed={messagesOpen}
          >
            <Mail className="h-3.5 w-3.5" aria-hidden />
            Messages
            {inbox.length > 0 ? (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                {inbox.length}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={toggleSound}
            className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
            aria-pressed={soundOn}
          >
            {soundOn ? (
              <Volume2 className="h-3.5 w-3.5" aria-hidden />
            ) : (
              <VolumeX className="h-3.5 w-3.5" aria-hidden />
            )}
            Sound
          </button>
          {player ? (
            <button
              type="button"
              onClick={() => setPasswordOpen(true)}
              title="Change password"
              className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
            >
              <KeyRound className="h-3.5 w-3.5 text-slate-400" aria-hidden />
              Password
            </button>
          ) : null}
          {player ? (
            <button
              type="button"
              onClick={forget}
              title="Log out"
              className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
            >
              {player.emoji} {player.name}
              <LogOut className="h-3.5 w-3.5 text-slate-400" aria-hidden />
            </button>
          ) : null}
        </div>
      </header>

      {player ? (
        <>
          <PlaytestApply player={player} status={playtest.status} open={applyOpen} onOpen={() => setApplyOpen(true)} onClose={() => setApplyOpen(false)} onSubmitted={() => void playtest.refresh()} />
          {sendOpen ? <SendClicks player={player} balance={myClicks} initialTo={sendTo} open onClose={() => setSendOpen(false)} onBalance={onBalanceSync} /> : null}
        </>
      ) : null}

      {messagesOpen ? (
        <div className="mt-6">
          <MessagesPanel player={player} isAdmin={isAdmin} canMessageAdmins={playtest.status === "approved"} />
        </div>
      ) : null}

      {player && myClicks < 0 ? (
        <div role="status" className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-400/50 bg-rose-500/15 px-4 py-3 text-sm text-rose-100">
          <span>🤡 You&apos;re <b className="tabular">{numberFormat.format(-myClicks)}</b> clicks in debt. Your clicks pay it down first, and you can&apos;t spend anything until you&apos;re back at zero.</span>
          <button type="button" onClick={() => setSection("lottery")} className="rounded-full border border-rose-300/50 bg-rose-500/30 px-4 py-1.5 text-xs font-black uppercase tracking-wide text-white hover:bg-rose-500/50">Do community service</button>
        </div>
      ) : null}

      {section !== "cup" ? <WorldCupBanner onOpen={() => setSection("cup")} /> : null}

      <nav className="mt-6 flex flex-wrap gap-2" aria-label="Sections">
        {([
          ["game", "The Button", MousePointerClick],
          ["casino", "Casino", Dices],
          ["games", "Games", Gamepad2],
          ["canvas", "Canvas", Paintbrush],
          ["lottery", "Lottery", Ticket],
          ["fame", "Wall of Fame", Trophy],
          ["cup", "World Cup", Swords],
          ["court", "Court", Scale],
          ["devlog", "Dev Log", Newspaper],
        ] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            aria-pressed={section === id}
            className={`flex items-center gap-2 rounded-full border px-5 py-2 text-sm font-bold transition ${
              section === id
                ? "border-indigo-300/60 bg-indigo-500/30 text-white"
                : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden />
            {label}
          </button>
        ))}
      </nav>

      {section === "games" ? (
        <div className="mt-6">
          <GamesPanel player={player} balance={myClicks} onBalance={onBalanceSync} access={playtest.access || isAdmin} status={playtest.status} onApply={() => setApplyOpen(true)} />
        </div>
      ) : section === "casino" ? (
        <div className="mt-6">
          <CasinoPanel player={player} balance={myClicks} onBalance={onBalanceSync} />
          <p className="mt-10 pb-4 text-center text-[11px] italic tracking-wide text-slate-600">for more details, try inspecting a little closer</p>
        </div>
      ) : section === "devlog" ? (
        <div className="mt-6">
          <DevLogPanel player={player} />
        </div>
      ) : section === "court" ? (
        <div className="mt-6">
          <CourtPanel player={player} isAdmin={isAdmin} balance={myClicks} onBalance={onBalanceSync} />
        </div>
      ) : section === "cup" ? (
        <div className="mt-6">
          <WorldCupPanel player={player} isAdmin={isAdmin} access={playtest.access || isAdmin} />
        </div>
      ) : section === "fame" ? (
        <div className="mt-6">
          <FamePanel player={player} isAdmin={isAdmin} />
        </div>
      ) : section === "lottery" ? (
        <div className="mt-6">
          <LotteryPanel player={player} balance={myClicks} onBalance={onBalanceSync} />
        </div>
      ) : section === "canvas" ? (
        <div className="mt-6">
          <CanvasPanel player={player} balance={myClicks} onBalance={onBalanceSync} onSquares={applySquares} />
        </div>
) : (
        <>
      <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-400/25 bg-gradient-to-r from-amber-500/15 via-fuchsia-500/10 to-indigo-500/15 px-4 py-3">
        <Gift className="h-5 w-5 shrink-0 text-amber-300" aria-hidden />
        <p className="text-sm font-semibold text-amber-100">
          A reward program kicks off once we hit {numberFormat.format(REWARD_PROGRAM_GOAL)}{" "}
          players
          <span className="ml-2 font-normal text-amber-200/80">
            ({numberFormat.format(Math.min(board.totalPlayers, REWARD_PROGRAM_GOAL))}/
            {numberFormat.format(REWARD_PROGRAM_GOAL)} so far)
          </span>
        </p>
      </div>

      {isAdmin && player ? <PlaytestAdmin player={player} /> : null}

      {isAdmin ? (
        <div className="mt-6 rounded-2xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-4">
          <div className="flex items-center gap-2 text-sm font-bold text-emerald-200">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden />
            Admin — player lookup
          </div>
          <form
            className="mt-3 flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void adminSearch();
            }}
          >
            <input
              type="text"
              value={adminQuery}
              onChange={(event) => setAdminQuery(event.target.value)}
              placeholder="Username to look up"
              className="min-w-[12rem] flex-1 rounded-full border border-white/10 bg-black/25 px-4 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400/50 focus:outline-none"
            />
            <button
              type="submit"
              disabled={adminLoading || !adminQuery.trim()}
              className="flex items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-2 text-xs font-bold uppercase tracking-wider text-emerald-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Search className="h-3.5 w-3.5" aria-hidden />
              {adminLoading ? "Searching…" : "Search"}
            </button>
          </form>

          {adminError ? <p className="mt-3 text-sm text-rose-300">{adminError}</p> : null}

          {adminResult ? (
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-white/10 bg-black/25 px-3 py-3">
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  {adminResult.emoji} {adminResult.name} — total clicks
                </p>
                <p className="tabular mt-1 text-xl font-black text-white">
                  {numberFormat.format(adminResult.totalClicks)}
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/25 px-3 py-3">
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  All-time avg clicks/sec
                </p>
                <p className="tabular mt-1 text-xl font-black text-white">
                  {adminResult.averageCps.toFixed(2)}
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/25 px-3 py-3">
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  All-time highest clicks/sec
                </p>
                <p className="tabular mt-1 text-xl font-black text-white">
                  {adminResult.highestCps.toFixed(1)}
                </p>
              </div>
            </div>
          ) : null}

          <div className="mt-5 border-t border-white/10 pt-4">
            <div className="flex items-center gap-2 text-sm font-bold text-emerald-200">
              <Send className="h-4 w-4 shrink-0" aria-hidden />
              Message a user
            </div>
            <form
              className="mt-3 flex flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void sendAdminMessage();
              }}
            >
              <input
                type="text"
                value={messageUsername}
                onChange={(event) => setMessageUsername(event.target.value)}
                placeholder="Username"
                className="rounded-full border border-white/10 bg-black/25 px-4 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400/50 focus:outline-none"
              />
              <textarea
                value={messageBody}
                onChange={(event) => setMessageBody(event.target.value)}
                placeholder="Message"
                rows={2}
                maxLength={500}
                className="resize-none rounded-2xl border border-white/10 bg-black/25 px-4 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400/50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={messageSending || !messageUsername.trim() || !messageBody.trim()}
                className="flex w-fit items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-2 text-xs font-bold uppercase tracking-wider text-emerald-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" aria-hidden />
                {messageSending ? "Sending…" : "Send"}
              </button>
            </form>
            {messageStatus ? <p className="mt-2 text-sm text-slate-300">{messageStatus}</p> : null}
          </div>
        </div>
      ) : null}

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
        <section className="relative flex flex-col items-center overflow-hidden rounded-3xl border border-white/10 bg-white/[0.04] px-4 py-10 backdrop-blur-xl">
          <WorldCpsChart className="mb-8 w-full max-w-md" />
          <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-slate-400">
            Total clicks worldwide
          </p>
          <p className="tabular mt-1 text-5xl font-black text-white sm:text-6xl">
            {numberFormat.format(globalClicks)}
          </p>

          <div className="relative mt-10 flex h-[19rem] w-[19rem] items-center justify-center sm:h-[23rem] sm:w-[23rem]">
            <div className="aura pointer-events-none absolute h-64 w-64 rounded-full bg-gradient-to-br from-indigo-500 via-fuchsia-500 to-rose-500 opacity-70 blur-3xl sm:h-80 sm:w-80" />
            {ripples.map((ripple) => (
              <span
                key={ripple.id}
                className="ring-out pointer-events-none absolute h-56 w-56 rounded-full border-4 border-white/50 sm:h-72 sm:w-72"
                aria-hidden
              />
            ))}

            <button
              type="button"
              disabled={(hydrated && !player) || captchaOpen}
              onPointerDown={(event) => {
                if (event.button !== 0 && event.pointerType === "mouse") return;
                registerClick(event.clientX, event.clientY, event.currentTarget);
              }}
              // Clicks count from real pointer presses and the Space bar.
              // Enter is blocked, and holding Space (key repeat) doesn't
              // auto-fire, so a held key can't farm clicks.
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  return;
                }
                if (event.key === " " || event.key === "Spacebar") {
                  event.preventDefault();
                  if (event.repeat) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  registerClick(
                    rect.left + rect.width / 2,
                    rect.top + rect.height / 2,
                    event.currentTarget,
                  );
                }
              }}
              onKeyUp={(event) => {
                if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
                  event.preventDefault();
                }
              }}
              onClick={(event) => {
                // pointer clicks are counted on pointerdown and Space on
                // keydown; the synthetic click event never counts
                event.preventDefault();
              }}
              onContextMenu={(event) => event.preventDefault()}
              className="group relative h-56 w-56 touch-manipulation select-none rounded-full transition-transform duration-75 will-change-transform active:scale-95 disabled:cursor-not-allowed sm:h-72 sm:w-72"
              aria-label="The big button"
            >
              <span className="absolute inset-0 rounded-full bg-gradient-to-b from-rose-400 via-rose-600 to-rose-800 shadow-[0_28px_60px_-12px_rgba(244,63,94,0.65),inset_0_-14px_28px_rgba(0,0,0,0.45),inset_0_10px_22px_rgba(255,255,255,0.35)]" />
              <span className="absolute inset-2 rounded-full border border-white/20" />
              <span className="pointer-events-none absolute left-1/2 top-6 h-16 w-36 -translate-x-1/2 rounded-[100%] bg-white/35 blur-md sm:top-8 sm:w-44" />
              <span className="relative z-10 flex h-full w-full flex-col items-center justify-center gap-1">
                {buttonText ? (
                  <span className="px-6 text-center text-2xl font-black tracking-[0.12em] text-white drop-shadow-[0_3px_6px_rgba(0,0,0,0.45)] sm:text-3xl">{buttonText}</span>
                ) : (
                  <span className="text-4xl font-black tracking-[0.2em] text-white drop-shadow-[0_3px_6px_rgba(0,0,0,0.45)] sm:text-5xl">
                    CLICK
                  </span>
                )}
                <span className="text-[11px] font-bold uppercase tracking-[0.3em] text-white/70">
                  {hydrated && !player ? "log in to play" : "go go go"}
                </span>
              </span>

              {pops.map((pop) => (
                <span
                  key={pop.id}
                  className="float-up pointer-events-none absolute z-20 text-2xl font-black text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)]"
                  style={{ left: pop.x, top: pop.y }}
                  aria-hidden
                >
                  +{pop.value}
                </span>
              ))}
            </button>
          </div>

          <div className="mt-6 grid w-full max-w-md grid-cols-3 gap-3">
            <Stat label="Your clicks" value={numberFormat.format(myClicks)} />
            <Stat label="Click value" value={`×${clickVal.toFixed(3)}`} />
            <Stat label="Your rank" value={you ? `#${you.rank}` : "—"} />
            <Stat label="Clicks / sec" value={cps.toFixed(1)} />
          </div>

          {player ? (
            <div className="mt-4 w-full max-w-md rounded-2xl border border-white/10 bg-black/25 px-4 py-3">
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-widest text-slate-400">
                <span>Level</span>
                <span className="text-white">{level.name}</span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-fuchsia-400 transition-[width]"
                  style={{ width: `${levelProgressPct}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-400">
                {level.next
                  ? `${numberFormat.format(Math.max(0, level.next.threshold - myClicks))} clicks to ${level.next.name}`
                  : "Max level reached."}
              </p>
            </div>
          ) : null}

          <p className="mt-5 flex h-5 items-center justify-center gap-1.5 text-center text-xs text-slate-400">
            {!player ? (
              "Sign up or log in to start scoring."
            ) : gapToNext ? (
              `${numberFormat.format(gapToNext)} more click${gapToNext === 1 ? "" : "s"} to pass #${you ? you.rank - 1 : ""}`
            ) : leader && you && leader.id === you.id ? (
              <>
                <Crown className="h-3.5 w-3.5 text-amber-300" aria-hidden />
                You are the reigning champion. Don&apos;t stop.
              </>
            ) : (
              "Hold the line."
            )}
          </p>

          {!live ? (
            <p className="mt-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs text-amber-200">
              Offline — clicks are queued and will sync automatically.
            </p>
          ) : null}
        </section>

        <div className="flex flex-col gap-6">
          <Leaderboard
            entries={viewEntries}
            you={you}
            topScore={leader?.clicks ?? 0}
            totalPlayers={totalPlayersShown}
            page={effectivePage}
            totalPages={totalPages}
            youPage={youPage}
            onPageChange={selectPage}
            live={live}
            onSend={player ? (name) => { setSendTo(name); setSendOpen(true); } : undefined}
          />
        </div>
      </div>

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-2">
        <ClubsPanel
          player={player}
          publicClubs={clubBoard.clubs}
          onChanged={() => void refreshClubs(playerRef.current?.id ?? null)}
        />
        <ClubLeaderboard clubs={clubBoard.clubs} yourClub={clubBoard.yourClub} live={live} />
      </div>

        </>
      )}

      <footer className="mt-10 text-center text-xs text-slate-500">
        Built with Next.js, Drizzle ORM and PostgreSQL · leaderboard refreshes every{" "}
        {POLL_MS / 1000}s
      </footer>

      {hydrated && !player ? <AuthForm onAuthed={handleJoined} notice={signedOutNote} /> : null}
      {player && passwordOpen ? (
        <ChangePassword
          player={player}
          onClose={() => setPasswordOpen(false)}
          onChanged={(secret) => {
            const updated = { ...player, secret };
            try {
              window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
            } catch {
              // storage unavailable: the in-memory secret still works for this visit
            }
            playerRef.current = updated;
            setPlayer(updated);
          }}
        />
      ) : null}

      {captchaOpen && captchaQuestion ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#05061a]/80 p-4 backdrop-blur-md">
          <form
            className="w-full max-w-xs rounded-3xl border border-white/10 bg-slate-900 p-6 text-center shadow-2xl"
            onSubmit={(event) => {
              event.preventDefault();
              submitCaptcha();
            }}
          >
            <Bot className="mx-auto h-8 w-8 text-indigo-300" aria-hidden />
            <h2 className="mt-3 text-lg font-black text-white">Quick check</h2>
            <p className="mt-1.5 text-sm text-slate-400">
              Your clicks/sec have been almost perfectly steady for a while — that can look like
              an auto-clicker. Solve this to keep going.
            </p>
            <p className="mt-4 text-2xl font-black text-white">
              {captchaQuestion.a} {captchaQuestion.op} {captchaQuestion.b} = ?
            </p>
            <input
              type="number"
              inputMode="numeric"
              autoFocus
              value={captchaInput}
              onChange={(event) => setCaptchaInput(event.target.value)}
              className="tabular mt-3 w-full rounded-full border border-white/10 bg-black/25 px-4 py-2.5 text-center text-lg font-bold text-white focus:border-indigo-400/50 focus:outline-none"
            />
            {captchaError ? <p className="mt-2 text-sm text-rose-300">{captchaError}</p> : null}
            <button
              type="submit"
              disabled={!captchaInput.trim()}
              className="mt-4 w-full rounded-full bg-indigo-500 px-4 py-2.5 text-sm font-bold uppercase tracking-wider text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Confirm
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-black/25 px-3 py-3 text-center">
      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{label}</p>
      <p className="tabular mt-1 text-xl font-black text-white">{value}</p>
    </div>
  );
}
