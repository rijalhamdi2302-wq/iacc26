import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState, type ReactNode } from "react";
import { useI18n } from "../lib/i18n";

export function initials(name: string): string {
  const parts = name.replace(/[()]/g, "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

export function Avatar({ name, url, className = "" }: { name: string; url: string | null; className?: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className={`avatar ${className}`} aria-hidden="true">
      {url && !broken ? <img src={url} alt="" loading="eager" decoding="async" onError={() => setBroken(true)} /> : initials(name)}
    </div>
  );
}

export function Spinner() {
  const { t } = useI18n();
  return <span className="spinner" role="status" aria-label={t("vote.loading")} />;
}

export function Star() {
  return (
    <svg className="star" viewBox="0 0 64 64" aria-hidden="true">
      <path d="M32 4l7 20 21 8-21 8-7 20-7-20-21-8 21-8z" fill="currentColor" />
    </svg>
  );
}

/**
 * Organisation logo, top left. The file is `lpi.jpg`, placed next to the client/ and server/ folders. The dev
 * server serves it live from there and the build copies it to /lpi.jpg. A failed load is retried a few times
 * (covers "file added after the page opened" and a cold start); if it never loads the image just disappears.
 */
export function Logo({ className = "" }: { className?: string }) {
  const [tries, setTries] = useState(0);
  const [src, setSrc] = useState("/lpi.jpg");
  if (tries > 4) return null;
  return (
    <img
      className={`logo ${className}`}
      src={src}
      alt="Logo"
      decoding="async"
      onError={() => {
        const n = tries + 1;
        setTries(n);
        if (n <= 4) setTimeout(() => setSrc(`/lpi.jpg?r=${n}-${Date.now()}`), 2500 * n);
      }}
    />
  );
}

export function Brand() {
  const { t } = useI18n();
  return (
    <div className="brand">
      <Logo />
      <span className="brand-text">
        <Star /> {t("brand.name")}
      </span>
    </div>
  );
}

export function LangToggle({ className = "" }: { className?: string }) {
  const { lang, setLang, t } = useI18n();
  return (
    <div className={`lang ${className}`} role="group" aria-label={t("lang.switch")}>
      <button type="button" className={lang === "ms" ? "on" : ""} onClick={() => setLang("ms")} aria-pressed={lang === "ms"}>
        BM
      </button>
      <button type="button" className={lang === "en" ? "on" : ""} onClick={() => setLang("en")} aria-pressed={lang === "en"}>
        EN
      </button>
    </div>
  );
}

/** Logo + name on the left, language switch on the right. */
export function TopBar() {
  return (
    <div className="topbar">
      <Brand />
      <LangToggle />
    </div>
  );
}

export function Bismillah() {
  const { t } = useI18n();
  return (
    <div className="bismillah" lang="ar" dir="rtl">
      {t("bismillah")}
    </div>
  );
}

export function Banner({ kind = "err", children }: { kind?: "err" | "ok" | ""; children: ReactNode }) {
  return (
    <motion.div
      className={`banner ${kind}`}
      role={kind === "err" ? "alert" : "status"}
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 300, damping: 24 }}
    >
      {children}
    </motion.div>
  );
}

/**
 * Full-screen announcement ("Voting is open!"). Shows for a short time whenever `trigger` changes to a
 * non-null value, then fades itself out. Pointer events are off so it never blocks taps.
 */
export function Announce({
  trigger,
  title,
  sub,
  tone = "open",
  ms = 2600,
}: {
  trigger: string | null;
  title: string;
  sub?: string;
  tone?: "open" | "closed";
  ms?: number;
}) {
  const [show, setShow] = useState<string | null>(null);
  useEffect(() => {
    if (!trigger) return;
    setShow(trigger);
    const id = setTimeout(() => setShow(null), ms);
    return () => clearTimeout(id);
  }, [trigger, ms]);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key={show}
          className={`announce ${tone}`}
          role="status"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.5 } }}
        >
          <motion.div
            className="announce-card"
            initial={{ scale: 0.4, rotate: -6, opacity: 0 }}
            animate={{ scale: [0.4, 1.12, 1], rotate: [-6, 2, 0], opacity: 1 }}
            exit={{ scale: 1.2, opacity: 0 }}
            transition={{ duration: 0.7, ease: "easeOut" }}
          >
            <div className="announce-rays" />
            <motion.div
              className="announce-icon"
              animate={{ y: [0, -10, 0], rotate: [0, 6, -6, 0] }}
              transition={{ duration: 1.4, repeat: Infinity }}
            >
              {tone === "open" ? "🕌" : "🌙"}
            </motion.div>
            <div className="announce-title">{title}</div>
            {sub && <div className="announce-sub">{sub}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Static Malay labels, kept for the admin screen (staff only). */
export const categoryLabel = (c: "azan" | "nasheed") => (c === "azan" ? "Azan" : "Nasheed");
export const statusLabel: Record<string, string> = {
  draft: "Draf",
  lobby: "Lobi",
  open: "Undian dibuka",
  closed: "Undian ditutup",
  revealed: "Selesai",
};
