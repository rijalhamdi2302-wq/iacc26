import confetti from "canvas-confetti";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../lib/i18n";
import type { RankingEntry, RevealPayload } from "../lib/types";
import { Avatar } from "./shared";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

type Phase = "intro" | "steps" | "drum" | "winner";

function fireConfetti(stop: () => boolean) {
  const colors = ["#f2d98d", "#d6b25e", "#0f7a5a", "#7fd2a8", "#f28fb8", "#ffffff"];
  const end = Date.now() + 5000;
  const frame = () => {
    if (stop() || Date.now() > end) return;
    confetti({ particleCount: 6, angle: 60, spread: 70, origin: { x: 0, y: 0.75 }, colors });
    confetti({ particleCount: 6, angle: 120, spread: 70, origin: { x: 1, y: 0.75 }, colors });
    requestAnimationFrame(frame);
  };
  confetti({ particleCount: 160, spread: 120, origin: { y: 0.5 }, colors });
  frame();
}

function Card({ e, winner }: { e: RankingEntry; winner?: boolean }) {
  const { t } = useI18n();
  return (
    <motion.div
      className={`rv-card ${winner ? "winner" : ""}`}
      initial={{ opacity: 0, y: 60, scale: 0.8 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -40, scale: 0.9 }}
      transition={{ type: "spring", stiffness: 160, damping: 18 }}
    >
      <Avatar name={e.name} url={e.photoUrl} />
      <div className="rk">{winner ? `🏆 ${t("rv.winner")}` : t("rv.place", { n: e.rank })}</div>
      <div className="nm">{e.name}</div>
      <div className="ct">{t("rv.votes", { n: e.count })}</div>
    </motion.div>
  );
}

/**
 * Winner reveal. Groups entries by rank (ties share a group) and shows them from the
 * lowest rank up to rank 1, then a drum-roll and the winner(s).
 */
export function Reveal({ reveal, replayKey, onClose }: { reveal: RevealPayload; replayKey: number; onClose: () => void }) {
  const { t } = useI18n();
  // Same content must not restart the animation, even if the object identity changes.
  const sig = reveal.ranking.map((r) => `${r.candidateId}:${r.count}:${r.rank}`).join("|");
  const groups = useMemo(() => {
    const byRank = new Map<number, RankingEntry[]>();
    for (const e of reveal.ranking) byRank.set(e.rank, [...(byRank.get(e.rank) ?? []), e]);
    return [...byRank.entries()].sort((a, b) => b[0] - a[0]).map(([rank, entries]) => ({ rank, entries }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  const [phase, setPhase] = useState<Phase>("intro");
  const [shown, setShown] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setPhase("intro");
      setShown(0);
      if (reveal.totalVotes === 0) return;
      await sleep(1400);
      for (let i = 0; i < groups.length - 1; i++) {
        if (cancelled) return;
        setPhase("steps");
        setShown(i + 1);
        await sleep(groups[i]!.rank <= 3 ? 2400 : 900);
      }
      if (cancelled) return;
      setPhase("drum");
      await sleep(3000);
      if (cancelled) return;
      setPhase("winner");
      fireConfetti(() => cancelled);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, replayKey, reveal.totalVotes]);

  const current = shown > 0 ? groups[shown - 1] : undefined;
  const earlier = groups.slice(0, Math.max(0, shown - 1)).flatMap((g) => g.entries);
  const winners = groups[groups.length - 1]?.entries ?? [];
  const runnersUp = groups.slice(0, -1).reverse().flatMap((g) => g.entries).filter((e) => e.rank <= 3);

  return (
    <div className="reveal" role="dialog" aria-label={t("rv.dialog")}>
      <div className={`reveal-rays ${phase === "winner" ? "on" : ""}`} aria-hidden="true" />
      <div className="reveal-sparkles" aria-hidden="true">
        {Array.from({ length: 14 }, (_, i) => (
          <span key={i} style={{ left: `${(i * 7.3 + 3) % 100}%`, animationDelay: `${-(i * 0.9) % 9}s`, animationDuration: `${7 + (i % 5)}s` }}>
            {i % 3 === 0 ? "✦" : i % 3 === 1 ? "✧" : "🌙"}
          </span>
        ))}
      </div>
      <AnimatePresence mode="wait">
        {reveal.totalVotes === 0 && (
          <motion.h2 key="none" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {t("rv.none")}
          </motion.h2>
        )}

        {reveal.totalVotes > 0 && phase === "intro" && (
          <motion.h2 key="intro" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
            {t("rv.intro")}
          </motion.h2>
        )}

        {phase === "steps" && current && (
          <motion.div key={`step-${current.rank}`} className="reveal-stack" exit={{ opacity: 0 }}>
            {current.entries.map((e) => (
              <Card key={e.candidateId} e={e} />
            ))}
          </motion.div>
        )}

        {phase === "drum" && (
          <motion.div
            key="drum"
            className="drum"
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: [0.4, 1, 0.4], scale: [0.96, 1.04, 0.96] }}
            transition={{ duration: 1.2, repeat: Infinity }}
          >
            {t("rv.drum")}
          </motion.div>
        )}

        {phase === "winner" && (
          <motion.div key="winner" style={{ display: "contents" }}>
            <motion.h2 initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }}>
              {winners.length > 1 ? t("rv.tie") : t("rv.congrats")}
            </motion.h2>
            <div className="reveal-stack">
              {winners.map((e) => (
                <Card key={e.candidateId} e={e} winner />
              ))}
            </div>
            {runnersUp.length > 0 && (
              <div className="rv-others">
                {runnersUp.map((e) => (
                  <span key={e.candidateId} className="rv-pill">
                    #{e.rank} {e.name} · {e.count}
                  </span>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {phase === "steps" && earlier.length > 0 && (
        <div className="rv-others">
          {earlier.map((e) => (
            <span key={e.candidateId} className="rv-pill">
              #{e.rank} {e.name} · {e.count}
            </span>
          ))}
        </div>
      )}

      <button className="btn btn-ghost btn-sm" style={{ position: "absolute", top: 16, right: 16, opacity: 0.6 }} onClick={onClose}>
        {t("rv.close")}
      </button>
    </div>
  );
}
