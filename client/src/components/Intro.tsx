import { motion, useReducedMotion, type Variants } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../lib/i18n";
import { Logo, Star } from "./shared";

// Deterministic "gold dust" so renders are stable.
const DUST = Array.from({ length: 22 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  size: 3 + ((i * 7) % 6),
  delay: ((i * 13) % 50) / 10,
  dur: 4 + ((i * 5) % 40) / 10,
}));

const word: Variants = {
  hidden: { opacity: 0, y: 36, scale: 0.8, filter: "blur(12px)" },
  show: (i: number) => ({
    opacity: 1,
    y: 0,
    scale: 1,
    filter: "blur(0px)",
    transition: { delay: i * 0.38, type: "spring", stiffness: 140, damping: 16 },
  }),
};

const EASE = [0.65, 0, 0.35, 1] as const;

/**
 * Cinematic cutscene played on the audience phone when voting opens:
 * velvet theatre curtains hang closed under a pelmet, a spotlight sweeps, the curtains part, the welcome
 * message appears word by word, then the whole stage fades away to reveal the voting options.
 * `onDone` fires once (when the stage starts fading), also when the person taps Skip.
 */
export function Intro({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const reduce = useReducedMotion();
  const [phase, setPhase] = useState<0 | 1 | 2>(0); // 0 closed, 1 opening, 2 welcome
  const [skipVisible, setSkipVisible] = useState(false);
  const fired = useRef(false);
  // Keep the latest callback in a ref so parent re-renders (socket events, polling) never restart the timeline.
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const finish = useCallback(() => {
    if (fired.current) return;
    fired.current = true;
    doneRef.current();
  }, []);

  useEffect(() => {
    const T = reduce ? { open: 0, welcome: 0, end: 2200 } : { open: 1300, welcome: 2700, end: 7600 };
    const ids = [
      setTimeout(() => setPhase(1), T.open),
      setTimeout(() => setPhase(2), T.welcome),
      setTimeout(finish, T.end),
      setTimeout(() => setSkipVisible(true), 700),
    ];
    return () => ids.forEach(clearTimeout);
  }, [reduce, finish]);

  const opened = phase >= 1;

  return (
    <motion.div
      className="intro"
      role="dialog"
      aria-label={`${t("intro.l1")} ${t("intro.l2")} ${t("intro.l3")}`}
      initial={{ opacity: 1 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.04, transition: { duration: 0.9, ease: "easeInOut" } }}
    >
      {/* the stage behind the curtains */}
      <div className="intro-stage" aria-hidden="true">
        <div className="intro-pattern" />
        <motion.div className="intro-beam b1" animate={{ rotate: [-14, 10, -14], opacity: opened ? 0.55 : 0.22 }} transition={{ duration: 7, repeat: Infinity, ease: "easeInOut" }} />
        <motion.div className="intro-beam b2" animate={{ rotate: [14, -10, 14], opacity: opened ? 0.55 : 0.22 }} transition={{ duration: 8, repeat: Infinity, ease: "easeInOut" }} />
        <div className="intro-floor" />
        {DUST.map((d, i) => (
          <span key={i} className="dust" style={{ left: `${d.left}%`, width: d.size, height: d.size, animationDelay: `${d.delay}s`, animationDuration: `${d.dur}s` }} />
        ))}
      </div>

      {/* welcome message */}
      {phase >= 2 && (
        <div className="intro-welcome">
          <motion.div
            initial={{ scale: 0, rotate: -120, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: "spring", stiffness: 120, damping: 12 }}
            className="intro-logo"
          >
            <Logo />
          </motion.div>
          <motion.div className="intro-ornament" initial={{ scaleX: 0, opacity: 0 }} animate={{ scaleX: 1, opacity: 1 }} transition={{ delay: 0.15, duration: 0.8 }}>
            <i />
            <motion.span animate={{ rotate: 360 }} transition={{ duration: 8, repeat: Infinity, ease: "linear" }}>
              <Star />
            </motion.span>
            <i />
          </motion.div>
          <h2 className="intro-title">
            <motion.span className="w w1" custom={0} variants={word} initial="hidden" animate="show">
              {t("intro.l1")}
            </motion.span>
            <motion.span className="w w2" custom={1} variants={word} initial="hidden" animate="show">
              {t("intro.l2")}
            </motion.span>
            <motion.span className="w w3" custom={2} variants={word} initial="hidden" animate="show">
              {t("intro.l3")}
            </motion.span>
          </h2>
          <motion.p className="intro-sub" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.5, duration: 0.6 }}>
            {t("intro.sub")}
          </motion.p>
          <motion.div className="intro-lanterns" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.6 }} aria-hidden="true">
            <span style={{ animationDelay: "0s" }}>🏮</span>
            <span style={{ animationDelay: "0.5s" }}>🌙</span>
            <span style={{ animationDelay: "1s" }}>🏮</span>
          </motion.div>
        </div>
      )}

      {/* curtains */}
      {!reduce && (
        <>
          <motion.div
            className="curtain left"
            aria-hidden="true"
            initial={{ x: "-6%" }}
            animate={opened ? { x: "-104%", skewX: [0, 3, 0] } : { x: ["-6%", "-4%", "-6%"] }}
            transition={opened ? { duration: 2.6, ease: EASE } : { duration: 3, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.div
            className="curtain right"
            aria-hidden="true"
            initial={{ x: "6%" }}
            animate={opened ? { x: "104%", skewX: [0, -3, 0] } : { x: ["6%", "4%", "6%"] }}
            transition={opened ? { duration: 2.6, ease: EASE } : { duration: 3, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.div className="pelmet" aria-hidden="true" initial={{ y: "-100%" }} animate={{ y: 0 }} exit={{ y: "-130%", transition: { duration: 0.9 } }} transition={{ type: "spring", stiffness: 70, damping: 14 }}>
            <span className="pelmet-gold" />
          </motion.div>
          {/* before the show: title card on the closed curtains */}
          {!opened && (
            <motion.div className="intro-pre" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.35, duration: 0.7 }}>
              <motion.span animate={{ rotate: 360 }} transition={{ duration: 10, repeat: Infinity, ease: "linear" }}>
                <Star />
              </motion.span>
              <span className="intro-pre-text">{t("brand.name")}</span>
            </motion.div>
          )}
        </>
      )}

      <motion.button
        type="button"
        className="intro-skip"
        onClick={finish}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: skipVisible ? 1 : 0, y: skipVisible ? 0 : 12 }}
        style={{ pointerEvents: skipVisible ? "auto" : "none" }}
      >
        {t("intro.skip")} ⏭
      </motion.button>
    </motion.div>
  );
}
