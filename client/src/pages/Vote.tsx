import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { formatClock, syncServerTime, useCountdown, useSocket } from "../lib/realtime";
import { voterToken } from "../lib/session";
import type { CandidateDTO, MeResponse, StatePayload } from "../lib/types";
import { Intro } from "../components/Intro";
import { Announce, Avatar, Banner, Spinner, TopBar } from "../components/shared";

// The cutscene plays once per round per phone (also covers a refresh in the middle of voting).
const introKey = (roundId: string) => `av_intro_${roundId}`;
function introSeen(roundId: string): boolean {
  try {
    return sessionStorage.getItem(introKey(roundId)) === "1";
  } catch {
    return false;
  }
}
function markIntroSeen(roundId: string) {
  try {
    sessionStorage.setItem(introKey(roundId), "1");
  } catch {
    /* storage blocked: intro may replay after a refresh, harmless */
  }
}

async function celebrate() {
  try {
    const { default: confetti } = await import("canvas-confetti");
    const colors = ["#0f7a5a", "#f2d98d", "#ffffff", "#7fd2a8", "#f28fb8"];
    confetti({ particleCount: 120, spread: 90, origin: { y: 0.65 }, colors });
    setTimeout(() => confetti({ particleCount: 70, angle: 60, spread: 60, origin: { x: 0, y: 0.8 }, colors }), 250);
    setTimeout(() => confetti({ particleCount: 70, angle: 120, spread: 60, origin: { x: 1, y: 0.8 }, colors }), 250);
  } catch {
    /* decoration only */
  }
}

export default function Vote() {
  const nav = useNavigate();
  const { t, err } = useI18n();
  const [announce, setAnnounce] = useState<{ key: string; tone: "open" | "closed" } | null>(null);
  const [introTick, setIntroTick] = useState(0);
  const token = useRef(voterToken.get()).current;

  const [me, setMe] = useState<MeResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [picked, setPicked] = useState<CandidateDTO | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const mounted = useRef(true);
  // Latest values for socket callbacks (state updaters may run later, so never derive side effects inside them).
  const meRef = useRef<MeResponse | null>(null);
  meRef.current = me;
  const pickedRef = useRef<CandidateDTO | null>(null);
  pickedRef.current = picked;

  useEffect(() => {
    mounted.current = true;
    if (!token) nav("/join", { replace: true });
    return () => {
      mounted.current = false;
    };
  }, [token, nav]);

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const data = await api<MeResponse>("/api/voter/me", { token });
      if (!mounted.current) return;
      syncServerTime(data.round.serverTime);
      setMe(data);
      setLoadError(null);
    } catch (e) {
      if (!mounted.current) return;
      if (e instanceof ApiError && e.status === 401) {
        voterToken.clear();
        nav("/join", { replace: true });
        return;
      }
      // Rate limited or temporarily unreachable: keep the last known screen, just report it.
      setLoadError(err(e, "err.NETWORK"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, nav, err]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const { connected } = useSocket(token, {
    "round:state": (p: StatePayload) => {
      syncServerTime(p.serverTime);
      const prev = meRef.current;
      const sameRound = prev !== null && prev.round.id === p.roundId;
      const becameOpen = sameRound && p.status === "open" && prev.round.status !== "open";
      if (sameRound && p.status === "closed" && prev.round.status === "open") setAnnounce({ key: `closed:${Date.now()}`, tone: "closed" });
      if (sameRound) {
        setMe((m) => (m && m.round.id === p.roundId ? { ...m, round: { ...m.round, status: p.status, closesAt: p.closesAt } } : m));
      }
      if (p.status === "closed" || p.status === "revealed") {
        // Lock the form instantly, even if the confirm sheet is open.
        if (pickedRef.current) setNotice(t("vote.justClosed"));
        setPicked(null);
      }
      // Re-sync a moment later (random delay spreads ~450 phones over a second).
      if (becameOpen || p.status === "closed" || !sameRound) setTimeout(() => void refresh(), Math.random() * 700);
    },
  });

  // Safety net: poll faster when the socket is down, slowly when it is up.
  useEffect(() => {
    const base = connected ? 25_000 : 5_000;
    let timer: ReturnType<typeof setTimeout>;
    const loop = () => {
      timer = setTimeout(() => {
        void refresh().finally(loop);
      }, base + Math.random() * base * 0.4);
    };
    loop();
    return () => clearTimeout(timer);
  }, [connected, refresh]);

  const status = me?.round.status;
  const isOpen = status === "open";
  const left = useCountdown(me?.round.closesAt, isOpen);

  async function confirmVote() {
    if (!picked || !token || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await api<{ candidateName: string }>("/api/vote", { method: "POST", token, body: { candidateId: picked.id } });
      setMe((m) => (m ? { ...m, hasVoted: true, votedCandidateName: res.candidateName } : m));
      setPicked(null);
      void celebrate();
    } catch (e) {
      const apiErr = e instanceof ApiError ? e : new ApiError("NETWORK", 0, "network");
      if (apiErr.code === "ALREADY_VOTED" || apiErr.code === "ROUND_NOT_OPEN") {
        setPicked(null);
        setNotice(err(apiErr));
        await refresh();
      } else {
        setSubmitError(err(apiErr));
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (!token) return null;

  if (!me) {
    return (
      <main className="page">
        <TopBar />
        <div className="card center stack" style={{ alignItems: "center" }}>
          {loadError ? (
            <>
              <Banner>{loadError}</Banner>
              <button className="btn btn-gold" onClick={() => void refresh()}>
                {t("vote.loadRetry")}
              </button>
            </>
          ) : (
            <Spinner />
          )}
        </div>
      </main>
    );
  }

  const round = me.round;
  const closed = status === "closed" || status === "revealed";
  void introTick; // re-render trigger after the intro is marked as seen
  const showIntro = isOpen && !me.hasVoted && !introSeen(round.id);

  return (
    <main className="page">
      <TopBar />

      <Announce
        trigger={announce?.key ?? null}
        tone="closed"
        title={t("vote.announceClosed")}
        sub={t("vote.announceClosedSub")}
      />

      <AnimatePresence>
        {showIntro && (
          <Intro
            key={`intro-${round.id}`}
            onDone={() => {
              markIntroSeen(round.id);
              setIntroTick((n) => n + 1);
            }}
          />
        )}
      </AnimatePresence>

      <motion.header className="card arch-card" initial={{ opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div>
            <span className="chip">{t(round.category === "azan" ? "cat.azan" : "cat.nasheed")}</span>
            <h1 className="title" style={{ marginTop: 10 }}>
              {round.title}
            </h1>
          </div>
          {isOpen && left !== null && (
            <div className="center">
              <div className={`timer ${left <= 30 ? "low" : ""}`} aria-live="off">
                {formatClock(left)}
              </div>
              <div className="muted" style={{ fontSize: "0.75rem" }}>
                {t("vote.timeLeft")}
              </div>
            </div>
          )}
        </div>
      </motion.header>

      {notice && <Banner kind="">{notice}</Banner>}
      {loadError && !closed && (
        <Banner>
          {loadError} — {t("vote.retrying")}
        </Banner>
      )}

      {(status === "lobby" || status === "draft") && (
        <motion.section
          className="card center stack"
          style={{ alignItems: "center" }}
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
        >
          <motion.div className="wait-moon" animate={{ rotate: [-6, 6, -6], y: [0, -6, 0] }} transition={{ duration: 4, repeat: Infinity }}>
            🌙
          </motion.div>
          <h2 className="title" style={{ fontSize: "1.4rem" }}>
            {t("vote.waitTitle")}
          </h2>
          <div className="dots" aria-hidden="true">
            {t("vote.waitDots")}
            <span>.</span>
            <span>.</span>
            <span>.</span>
          </div>
          <p className="sub">{t("vote.waitSub")}</p>
          {me.candidates.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center", marginTop: 6 }}>
              {me.candidates.map((c, i) => (
                <motion.div
                  key={c.id}
                  initial={{ opacity: 0, scale: 0.5 }}
                  animate={{ opacity: 1, scale: 1, y: [0, -5, 0] }}
                  transition={{ delay: i * 0.08, y: { repeat: Infinity, duration: 2.4, delay: i * 0.25 } }}
                >
                  <Avatar name={c.name} url={c.photoUrl} className="mini" />
                </motion.div>
              ))}
            </div>
          )}
          <p className="muted" style={{ fontSize: "0.8rem" }}>
            <span className={`conn-dot ${connected ? "ok" : ""}`} /> {connected ? t("vote.connected") : t("vote.reconnecting")}
          </p>
        </motion.section>
      )}

      {isOpen && !me.hasVoted && !showIntro && (
        <section className="stack">
          <motion.p
            className="sub vote-intro"
            style={{ marginTop: 0 }}
            animate={{ scale: [1, 1.03, 1] }}
            transition={{ duration: 2.2, repeat: Infinity }}
          >
            {t("vote.intro")}
          </motion.p>
          <div className="cand-grid">
            {me.candidates.map((c, i) => (
              <motion.button
                key={c.id}
                type="button"
                className="cand"
                onClick={() => setPicked(c)}
                aria-label={t("vote.pick", { name: c.name })}
                initial={{ opacity: 0, y: 40, scale: 0.85 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ delay: i * 0.07, type: "spring", stiffness: 220, damping: 18 }}
                whileTap={{ scale: 0.95 }}
                style={{ ["--d" as string]: `${(i % 6) * 0.7}s` }}
              >
                <span className="pickme">{t("vote.pickMe")}</span>
                <Avatar name={c.name} url={c.photoUrl} />
                <span className="nm">{c.name}</span>
                {c.subtitle && <span className="sb">{c.subtitle}</span>}
                <span className="tap-hint">
                  <span className="finger">👆</span> {t("vote.tapHere")}
                </span>
              </motion.button>
            ))}
          </div>
        </section>
      )}

      {me.hasVoted && (
        <motion.section
          className="card center stack"
          style={{ alignItems: "center" }}
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ type: "spring", stiffness: 200, damping: 16 }}
        >
          <div className="bigcheck" aria-hidden="true">
            <svg viewBox="0 0 52 52" width="56" height="56">
              <motion.path
                d="M12 27 L22 37 L41 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="5"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.6, delay: 0.2 }}
              />
            </svg>
          </div>
          <h2 className="title">{t("vote.recorded")}</h2>
          <p className="sub">
            {t("vote.youVoted")} <strong style={{ color: "var(--green-dark)" }}>{me.votedCandidateName}</strong>.
          </p>
          <p className="muted">{closed ? t("vote.thanksClosed") : t("vote.thanksWait")}</p>
          <div className="floaty-stars" aria-hidden="true">
            <span>✦</span>
            <span>✧</span>
            <span>✦</span>
          </div>
        </motion.section>
      )}

      {closed && !me.hasVoted && (
        <section className="card center stack" style={{ alignItems: "center" }}>
          <h2 className="title">{t("vote.closedTitle")}</h2>
          <p className="sub">{t("vote.closedMissed")}</p>
        </section>
      )}

      {closed && (
        <p className="center muted" style={{ fontSize: "0.9rem" }}>
          {t("vote.another")} <Link to="/join">{t("vote.anotherLink")}</Link>
        </p>
      )}

      <AnimatePresence>
        {picked && isOpen && (
          <motion.div
            className="backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Sahkan undi"
            onClick={() => !submitting && setPicked(null)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.div
              className="sheet"
              onClick={(e) => e.stopPropagation()}
              initial={{ y: 400 }}
              animate={{ y: 0 }}
              exit={{ y: 400 }}
              transition={{ type: "spring", stiffness: 280, damping: 28 }}
            >
              <div className="who">
                <Avatar name={picked.name} url={picked.photoUrl} />
                <div>
                  <div className="muted" style={{ fontSize: "0.85rem" }}>
                    {t("vote.sure")}
                  </div>
                  <div className="name">{picked.name}</div>
                  {picked.subtitle && <div className="muted">{picked.subtitle}</div>}
                </div>
              </div>
              <p className="muted" style={{ fontSize: "0.9rem" }}>
                {t("vote.final")}
              </p>
              {submitError && <Banner>{submitError}</Banner>}
              <button className="btn btn-gold btn-block glow" onClick={() => void confirmVote()} disabled={submitting}>
                {submitting ? <Spinner /> : submitError ? t("vote.retry") : t("vote.send")}
              </button>
              <button className="btn btn-ghost btn-block" onClick={() => setPicked(null)} disabled={submitting}>
                {t("vote.cancel")}
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
