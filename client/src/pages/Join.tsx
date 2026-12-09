import { Turnstile } from "@marsidev/react-turnstile";
import { motion } from "framer-motion";
import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { profile, voterToken } from "../lib/session";
import { Banner, Bismillah, Spinner, TopBar } from "../components/shared";

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITEKEY;

const field = {
  hidden: { opacity: 0, y: 18 },
  show: (i: number) => ({ opacity: 1, y: 0, transition: { delay: 0.25 + i * 0.09, type: "spring" as const, stiffness: 260, damping: 22 } }),
};

export default function Join() {
  const nav = useNavigate();
  const { t, err } = useI18n();
  const [params] = useSearchParams();
  const saved = profile.get();
  const [code, setCode] = useState((params.get("c") ?? "").toUpperCase());
  const [fullName, setFullName] = useState(saved.fullName);
  const [studentId, setStudentId] = useState(saved.studentId);
  const [faculty, setFaculty] = useState(saved.faculty);
  const [captcha, setCaptcha] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needCaptcha = Boolean(SITE_KEY);
  const canSubmit =
    !busy && code.length >= 4 && fullName.trim().length >= 2 && studentId.trim().length >= 3 && faculty.trim().length >= 2 && (!needCaptcha || captcha);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ token: string }>("/api/voter/register", {
        method: "POST",
        body: {
          joinCode: code,
          fullName: fullName.trim(),
          studentId: studentId.trim(),
          faculty: faculty.trim(),
          turnstileToken: captcha || undefined,
        },
      });
      voterToken.set(res.token);
      profile.set({ fullName: fullName.trim(), studentId: studentId.trim(), faculty: faculty.trim() });
      nav("/vote", { replace: true });
    } catch (e2) {
      setError(err(e2));
      setCaptcha("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <TopBar />
      <Bismillah />
      <motion.form
        className="card arch-card stack"
        onSubmit={submit}
        noValidate
        initial={{ opacity: 0, y: 40, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 180, damping: 20 }}
      >
        <motion.div custom={-2} variants={field} initial="hidden" animate="show">
          <h1 className="title">{t("join.title")}</h1>
          <p className="sub">{t("join.sub")}</p>
        </motion.div>

        <div>
          <motion.div custom={0} variants={field} initial="hidden" animate="show">
            <label className="lbl" htmlFor="code">
              {t("join.code")}
            </label>
            <input
              id="code"
              className="field"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              maxLength={12}
              placeholder={t("join.codePh")}
              inputMode="text"
            />
          </motion.div>

          <motion.div custom={1} variants={field} initial="hidden" animate="show">
            <label className="lbl" htmlFor="name">
              {t("join.name")}
            </label>
            <input
              id="name"
              className="field"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              autoComplete="name"
              maxLength={60}
              placeholder={t("join.namePh")}
            />
          </motion.div>

          <motion.div custom={2} variants={field} initial="hidden" animate="show">
            <label className="lbl" htmlFor="sid">
              {t("join.sid")}
            </label>
            <input
              id="sid"
              className="field"
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              autoCapitalize="characters"
              autoComplete="off"
              maxLength={24}
              placeholder={t("join.sidPh")}
            />
          </motion.div>

          <motion.div custom={3} variants={field} initial="hidden" animate="show">
            <label className="lbl" htmlFor="fac">
              {t("join.faculty")}
            </label>
            <input
              id="fac"
              className="field"
              value={faculty}
              onChange={(e) => setFaculty(e.target.value)}
              autoComplete="organization"
              maxLength={80}
              placeholder={t("join.facultyPh")}
            />
          </motion.div>
        </div>

        {needCaptcha && (
          <Turnstile
            siteKey={SITE_KEY!}
            options={{ theme: "light", size: "flexible" }}
            onSuccess={setCaptcha}
            onExpire={() => setCaptcha("")}
            onError={() => setCaptcha("")}
          />
        )}

        {error && <Banner>{error}</Banner>}

        <motion.div custom={4} variants={field} initial="hidden" animate="show">
          <button className={`btn btn-gold btn-block ${canSubmit ? "glow" : ""}`} type="submit" disabled={!canSubmit}>
            {busy ? <Spinner /> : <>{t("join.submit")} <span className="nudge">➜</span></>}
          </button>
        </motion.div>
      </motion.form>
      <p className="muted center" style={{ fontSize: "0.85rem" }}>
        {t("join.privacy")}
      </p>
    </main>
  );
}
