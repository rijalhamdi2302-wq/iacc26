import { AnimatePresence, motion } from "framer-motion";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatedNumber, BarRace } from "../components/BarRace";
import { Reveal } from "../components/Reveal";
import { Announce, Bismillah, Brand, LangToggle, Logo, Spinner } from "../components/shared";
import { useI18n } from "../lib/i18n";
import { api, ApiError } from "../lib/api";
import { formatClock, syncServerTime, useCountdown, useSocket } from "../lib/realtime";
import { staffToken, tokenRole } from "../lib/session";
import type { ModSnapshot, RevealPayload, StatePayload, TallyPayload } from "../lib/types";

interface PickRound {
  id: string;
  title: string;
  category: "azan" | "nasheed";
  status: string;
}

interface Tick {
  key: number;
  text: string;
  icon: string;
}

const MILESTONES = [10, 25, 50, 75, 100, 150, 200, 250, 300, 350, 400, 450, 500];

export default function Mod() {
  const nav = useNavigate();
  const { t, err, lang, setLang } = useI18n();
  const [tick, setTick] = useState<Tick | null>(null);
  const [announce, setAnnounce] = useState<{ key: string; tone: "open" | "closed" } | null>(null);
  const prevStatus = useRef<string | undefined>(undefined);
  const prevCounts = useRef<{ round: string; counts: Record<string, number>; total: number; joined: number } | null>(null);
  const token = staffToken.get();
  const role = tokenRole(token);

  const [snap, setSnap] = useState<ModSnapshot | null>(null);
  const [drafts, setDrafts] = useState<PickRound[]>([]);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [confirmReveal, setConfirmReveal] = useState(false);
  const [showReveal, setShowReveal] = useState(false);
  const [replayKey, setReplayKey] = useState(0);
  const [barVisible, setBarVisible] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const snapRef = useRef<ModSnapshot | null>(null);
  snapRef.current = snap;

  useEffect(() => {
    if (!token || (role !== "mod" && role !== "admin")) nav("/login?next=/mod", { replace: true });
  }, [token, role, nav]);

  const logout = useCallback(() => {
    staffToken.clear();
    nav("/login?next=/mod", { replace: true });
  }, [nav]);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const s = await api<ModSnapshot>("/api/mod/round", { token });
      if (s.round) syncServerTime(s.round.serverTime);
      setSnap(s);
      if (!s.round) {
        const r = await api<{ rounds: PickRound[] }>("/api/mod/rounds", { token });
        setDrafts(r.rounds.filter((x) => x.status === "draft"));
      }
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return logout();
      setToast(err(e, "mod.loadFail"));
    }
  }, [token, logout, err]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 20_000); // safety net if a socket event is missed
    return () => clearInterval(id);
  }, [load]);

  const { connected } = useSocket(token, {
    "round:state": (p: StatePayload) => {
      syncServerTime(p.serverTime);
      const cur = snapRef.current?.round;
      if (!cur || cur.id !== p.roundId || cur.status !== p.status) void load();
      setSnap((prev) =>
        prev?.round && prev.round.id === p.roundId
          ? { ...prev, round: { ...prev.round, status: p.status, closesAt: p.closesAt } }
          : prev,
      );
    },
    tally: (p: TallyPayload) => setSnap((prev) => (prev ? { ...prev, counts: p.counts, total: p.total, joined: p.joined } : prev)),
    reveal: (p: RevealPayload) => {
      setSnap((prev) => (prev ? { ...prev, reveal: p } : prev));
      setReplayKey((k) => k + 1);
      setShowReveal(true);
    },
  });

  const round = snap?.round ?? null;
  const status = round?.status;
  const left = useCountdown(round?.closesAt, status === "open");

  /* ------------------------------ actions ------------------------------ */

  const act = useCallback(
    async (path: string, body?: unknown) => {
      if (!token || busy) return;
      setBusy(true);
      try {
        await api(path, { method: "POST", token, body: body ?? {} });
        await load();
      } catch (e) {
        setToast(err(e, "mod.actionFail"));
        await load();
      } finally {
        setBusy(false);
      }
    },
    [token, busy, load],
  );

  const roundId = round?.id;
  const doOpen = () => roundId && status === "lobby" && void act(`/api/mod/rounds/${roundId}/open`);
  const doClose = () => roundId && status === "open" && void act(`/api/mod/rounds/${roundId}/close`);
  const doExtend = () => roundId && status === "open" && void act(`/api/mod/rounds/${roundId}/extend`, { seconds: 300 });
  const doRotate = () => roundId && status === "lobby" && void act(`/api/mod/rounds/${roundId}/rotate-code`);
  const doReveal = () => {
    setConfirmReveal(false);
    if (roundId && status === "closed") {
      setShowReveal(true);
      void act(`/api/mod/rounds/${roundId}/reveal`);
    }
  };
  const doReplay = () => {
    if (roundId && status === "revealed") void act(`/api/mod/rounds/${roundId}/replay`);
  };

  /* ------------------- hotkeys + auto-hiding control bar ------------------- */

  const wake = useCallback(() => {
    setBarVisible(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setBarVisible(false), 3000);
  }, []);

  useEffect(() => {
    wake();
    const onKey = (e: KeyboardEvent) => {
      wake();
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (confirmReveal) {
        if (e.key === "Enter") doReveal();
        if (e.key === "Escape") setConfirmReveal(false);
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "o") doOpen();
      else if (k === "c") doClose();
      else if (k === "r" && status === "closed") setConfirmReveal(true);
      else if (k === "p") doReplay();
      else if (k === "l") setLang(lang === "ms" ? "en" : "ms");
      else if (e.key === "Escape") setShowReveal(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousemove", wake);
    window.addEventListener("touchstart", wake);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousemove", wake);
      window.removeEventListener("touchstart", wake);
      clearTimeout(hideTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wake, status, roundId, confirmReveal, busy, lang]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  /* ---------- announcements: phase changes and live vote ticker ---------- */

  useEffect(() => {
    const was = prevStatus.current;
    prevStatus.current = status;
    if (was === undefined || was === status) return;
    if (status === "open") setAnnounce({ key: `open:${Date.now()}`, tone: "open" });
    else if (status === "closed" && was === "open") setAnnounce({ key: `closed:${Date.now()}`, tone: "closed" });
  }, [status]);

  const pushTick = useCallback((text: string, icon: string) => setTick({ key: Date.now() + Math.random(), text, icon }), []);

  useEffect(() => {
    if (!snap?.round) {
      prevCounts.current = null;
      return;
    }
    const cur = { round: snap.round.id, counts: snap.counts ?? {}, total: snap.total ?? 0, joined: snap.joined ?? 0 };
    const before = prevCounts.current;
    prevCounts.current = cur;
    if (!before || before.round !== cur.round) return; // first snapshot of a round: no announcement

    if (cur.total > before.total) {
      const gains = (snap.candidates ?? [])
        .map((c) => ({ name: c.name, n: (cur.counts[c.id] ?? 0) - (before.counts[c.id] ?? 0) }))
        .filter((g) => g.n > 0)
        .sort((a, b) => b.n - a.n);
      const crossed = MILESTONES.filter((m) => before.total < m && cur.total >= m).pop();
      if (crossed) pushTick(t("mod.milestone", { n: crossed }), "🎉");
      else if (gains.length === 1) pushTick(t("mod.newVotes", { n: gains[0]!.n, name: gains[0]!.name }), "✨");
      else if (gains.length > 1) pushTick(t("mod.newVotes", { n: cur.total - before.total, name: gains[0]!.name + " +" }), "✨");
    } else if (cur.joined > before.joined && snap.round.status === "lobby") {
      pushTick(t("mod.joinedNew", { n: cur.joined - before.joined }), "🌿");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap?.total, snap?.joined, snap?.counts]);

  useEffect(() => {
    if (!tick) return;
    const id = setTimeout(() => setTick(null), 4200);
    return () => clearTimeout(id);
  }, [tick]);

  /* ------------------------------- render ------------------------------- */

  if (!token) return null;
  if (!snap) {
    return (
      <div className="mod">
        <div className="center-msg">
          <Spinner />
        </div>
      </div>
    );
  }

  const joinUrl = snap.joinCode ? `${window.location.origin}/join?c=${snap.joinCode}` : "";
  const candidates = snap.candidates ?? [];
  const counts = snap.counts ?? {};

  const idleText =
    status === "lobby"
      ? t("mod.lobbyTicker")
      : status === "open"
        ? t("mod.openTicker")
        : status === "closed"
          ? t("mod.closedTicker")
          : status === "revealed"
            ? t("mod.revealedTicker")
            : "";
  const tickerIcon = status === "closed" ? "🌙" : status === "revealed" ? "🏆" : status === "open" ? "🗳️" : "🕌";

  return (
    <div className="mod" onMouseMove={wake}>
      <Announce
        trigger={announce?.key ?? null}
        tone={announce?.tone ?? "open"}
        title={announce?.tone === "closed" ? t("mod.announceClosed") : t("mod.announceOpen")}
        sub={announce?.tone === "closed" ? t("mod.announceClosedSub") : t("mod.announceOpenSub")}
      />

      <header className="mod-head">
        <div className="mod-head-left">
          {round ? (
            <>
              <Logo className="logo-mod" />
              <div className="mod-titles">
                <div className="mod-title">{round.title}</div>
                <div className="mod-sub">
                  {t(round.category === "azan" ? "cat.azan" : "cat.nasheed")} · {t("mod.live")}
                </div>
              </div>
            </>
          ) : (
            <Brand />
          )}
        </div>

        {status === "open" && left !== null && <div className={`big-timer ${left <= 30 ? "low" : ""}`}>{formatClock(left)}</div>}

        <div className="mod-head-right">
          {(status === "open" || status === "closed" || status === "revealed") && (
            <div className="total-box">
              <div className="lbl2">{t("mod.total")}</div>
              <div className="num">
                <AnimatedNumber value={snap.total ?? 0} />
              </div>
            </div>
          )}
          <div style={{ textAlign: "right" }}>
            <div className={`status-badge ${status ?? ""}`}>
              <span className="dot" />
              {status ? t(`status.${status}`) : t("status.none")}
            </div>
            <div className={`conn ${connected ? "" : "bad"}`}>{connected ? `${t("mod.connLive")} ●` : t("mod.connLost")}</div>
          </div>
        </div>
      </header>

      <div className="ticker-row">
        <AnimatePresence mode="wait">
          {toast ? (
            <motion.div key="toast" className="ticker err" initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              ⚠️ {toast}
            </motion.div>
          ) : tick ? (
            <motion.div
              key={tick.key}
              className="ticker hot"
              initial={{ opacity: 0, x: 80, scale: 0.9 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: -80 }}
              transition={{ type: "spring", stiffness: 260, damping: 20 }}
            >
              <motion.span animate={{ rotate: [0, 18, -18, 0], scale: [1, 1.3, 1] }} transition={{ duration: 0.9 }}>
                {tick.icon}
              </motion.span>{" "}
              {tick.text}
            </motion.div>
          ) : idleText ? (
            <motion.div key={`idle-${status}`} className="ticker" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {tickerIcon} {idleText}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      <div className="mod-body">
        {!round && (
          <div className="center-msg">
            <h2>{t("mod.noRound")}</h2>
            {drafts.length > 0 ? (
              <>
                <p className="mod-sub">{t("mod.pickRound")}</p>
                <div className="round-pick">
                  {drafts.map((d) => (
                    <button key={d.id} className="btn btn-gold" disabled={busy} onClick={() => void act(`/api/mod/rounds/${d.id}/lobby`)}>
                      {t("mod.openLobby", { title: d.title })}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="mod-sub">{t("mod.createFirst")}</p>
            )}
          </div>
        )}

        {status === "lobby" && (
          <div className="lobby-wrap">
            <div className="qr-stage">
              <motion.div className="qr-ring" animate={{ rotate: 360 }} transition={{ duration: 40, repeat: Infinity, ease: "linear" }} />
              <motion.div
                className="qr-box"
                aria-label={t("mod.scanMe")}
                animate={{ scale: [1, 1.025, 1] }}
                transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
              >
                <QRCodeSVG value={joinUrl} size={512} level="M" marginSize={0} />
              </motion.div>
              <motion.div className="scan-me" animate={{ y: [0, -8, 0] }} transition={{ duration: 1.2, repeat: Infinity }}>
                ⬆ {t("mod.scanMe")} ⬆
              </motion.div>
            </div>
            <div className="lobby-info">
              <Bismillah />
              <div className="step">{t("mod.steps")}</div>
              <div className="mod-sub">{t("mod.code")}</div>
              <div className="code-big">{snap.joinCode}</div>
              <div className="url-line">{joinUrl.replace(/^https?:\/\//, "")}</div>
              <div className="joined">
                <motion.span
                  className="num"
                  key={snap.joined ?? 0}
                  initial={{ scale: 1.35 }}
                  animate={{ scale: 1 }}
                  transition={{ type: "spring", stiffness: 300, damping: 14 }}
                >
                  <AnimatedNumber value={snap.joined ?? 0} />
                </motion.span>
                <span className="txt">{t("mod.joined")}</span>
              </div>
            </div>
          </div>
        )}

        {(status === "open" || status === "closed" || status === "revealed") && <BarRace candidates={candidates} counts={counts} />}
      </div>

      {status === "revealed" && snap.reveal && showReveal && (
        <Reveal reveal={snap.reveal} replayKey={replayKey} onClose={() => setShowReveal(false)} />
      )}

      {confirmReveal && (
        <div className="modal-back" role="dialog" aria-modal="true">
          <div className="modal">
            <h3>{t("mod.confirmTitle")}</h3>
            <p className="muted">{t("mod.confirmSub")}</p>
            <div className="row">
              <button className="btn" onClick={() => setConfirmReveal(false)}>
                {t("mod.cancelEsc")}
              </button>
              <button className="btn btn-gold" onClick={doReveal}>
                {t("mod.confirmYes")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reserved row at the bottom: the controls fade in and out here, they never cover the candidates. */}
      <div className="dock">
        <div className={`ctrl ${barVisible || busy ? "" : "hide"}`} role="toolbar" aria-label={t("mod.toolbar")}>
          {round && status === "lobby" && (
            <>
              <button className="btn btn-gold" disabled={busy} onClick={doOpen}>
                ▶ {t("mod.start")} <kbd>O</kbd>
              </button>
              <button className="btn" disabled={busy} onClick={doRotate}>
                ↻ {t("mod.rotate")}
              </button>
            </>
          )}
          {round && status === "open" && (
            <>
              <button className="btn btn-danger" disabled={busy} onClick={doClose}>
                ■ {t("mod.close")} <kbd>C</kbd>
              </button>
              <button className="btn" disabled={busy} onClick={doExtend}>
                {t("mod.extend")}
              </button>
            </>
          )}
          {round && status === "closed" && (
            <button className="btn btn-gold" disabled={busy} onClick={() => setConfirmReveal(true)}>
              🏆 {t("mod.reveal")} <kbd>R</kbd>
            </button>
          )}
          {round && status === "revealed" && (
            <>
              <button className="btn btn-gold" disabled={busy} onClick={doReplay}>
                ↺ {t("mod.replay")} <kbd>P</kbd>
              </button>
              <button className="btn" onClick={() => setShowReveal((v) => !v)}>
                {showReveal ? t("mod.seeResults") : t("mod.seeAnim")}
              </button>
            </>
          )}
          <LangToggle className="lang-dock" />
          <button className="btn btn-ghost" onClick={logout} title={t("mod.logout")} aria-label={t("mod.logout")}>
            ⎋
          </button>
        </div>
      </div>
    </div>
  );
}
