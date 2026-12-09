import { animate, motion, useMotionValue, useTransform } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../lib/i18n";
import type { CandidateDTO } from "../lib/types";
import { Avatar } from "./shared";

export function AnimatedNumber({ value }: { value: number }) {
  const mv = useMotionValue(value);
  const text = useTransform(mv, (v) => Math.round(v).toString());
  useEffect(() => {
    const controls = animate(mv, value, { duration: 0.7, ease: "easeOut" });
    return () => controls.stop();
  }, [value, mv]);
  return <motion.span>{text}</motion.span>;
}

interface RowProps {
  candidate: CandidateDTO;
  count: number;
  max: number;
  rank: number;
  lead: boolean;
}

function RaceRow({ candidate, count, max, rank, lead }: RowProps) {
  const prev = useRef(count);
  const [bump, setBump] = useState<{ n: number; key: number } | null>(null);

  useEffect(() => {
    if (count > prev.current) {
      setBump({ n: count - prev.current, key: Date.now() });
      const t = setTimeout(() => setBump(null), 1400);
      prev.current = count;
      return () => clearTimeout(t);
    }
    prev.current = count;
  }, [count]);

  const pct = max > 0 ? (count / max) * 100 : 0;
  const isLead = lead && count > 0;

  return (
    <motion.div
      layout="position"
      className={`race-row ${isLead ? "lead" : ""} ${bump ? "flash" : ""}`}
      transition={{ type: "spring", stiffness: 220, damping: 28 }}
    >
      <div className="race-rank">
        {isLead ? (
          <motion.span className="crown" animate={{ y: [0, -4, 0], rotate: [-8, 8, -8] }} transition={{ duration: 2.2, repeat: Infinity }}>
            👑
          </motion.span>
        ) : (
          rank
        )}
      </div>
      <motion.div
        className="race-avatar"
        key={bump?.key ?? 0}
        animate={bump ? { scale: [1, 1.18, 0.96, 1], rotate: [0, -6, 4, 0] } : { scale: 1 }}
        transition={{ duration: 0.6 }}
      >
        <Avatar name={candidate.name} url={candidate.photoUrl} />
      </motion.div>
      <div className={`race-name ${candidate.name.length > 20 ? "long" : ""}`}>
        <span className="nm-text">{candidate.name}</span>
        {candidate.subtitle && <small>{candidate.subtitle}</small>}
      </div>
      <div className="race-track">
        <motion.div
          className="race-fill"
          initial={false}
          animate={{ width: `${Math.max(pct, count > 0 ? 2 : 0)}%` }}
          transition={{ type: "spring", stiffness: 120, damping: 20 }}
        />
      </div>
      <div className="race-count">
        <AnimatedNumber value={count} />
        {bump && (
          <motion.span
            key={bump.key}
            className="race-plus"
            initial={{ opacity: 1, y: 0, scale: 0.6 }}
            animate={{ opacity: 0, y: -26, scale: 1.4 }}
            transition={{ duration: 1.2, ease: "easeOut" }}
          >
            +{bump.n}
          </motion.span>
        )}
      </div>
    </motion.div>
  );
}

/**
 * Live bars. The grid is sized from the available height so every candidate is always visible in one
 * frame (no scrolling): one column up to 8 candidates, two columns beyond that.
 */
export function BarRace({ candidates, counts }: { candidates: CandidateDTO[]; counts: Record<string, number> }) {
  const { t } = useI18n();
  const sorted = useMemo(
    () =>
      [...candidates].sort(
        (a, b) => (counts[b.id] ?? 0) - (counts[a.id] ?? 0) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
      ),
    [candidates, counts],
  );
  const max = Math.max(1, ...sorted.map((c) => counts[c.id] ?? 0));

  // Standard competition ranking: ties share a rank.
  const ranks = useMemo(() => {
    const out = new Map<string, number>();
    let rank = 0;
    let prev = -1;
    sorted.forEach((c, i) => {
      const n = counts[c.id] ?? 0;
      if (n !== prev) {
        rank = i + 1;
        prev = n;
      }
      out.set(c.id, rank);
    });
    return out;
  }, [sorted, counts]);

  const n = sorted.length;
  const cols = n > 8 ? 2 : 1;
  const rows = Math.max(1, Math.ceil(n / cols));

  return (
    <div className="race" role="list" aria-label={t("mod.race")}>
      <div className={`race-grid ${cols === 2 ? "two" : ""} ${rows >= 6 ? "dense" : ""}`} style={{ ["--rows" as string]: rows, ["--cols" as string]: cols }}>
        {sorted.map((c) => (
          <RaceRow key={c.id} candidate={c} count={counts[c.id] ?? 0} max={max} rank={ranks.get(c.id) ?? 0} lead={ranks.get(c.id) === 1} />
        ))}
      </div>
    </div>
  );
}
