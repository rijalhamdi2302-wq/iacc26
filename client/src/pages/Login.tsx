import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Banner, Spinner, TopBar } from "../components/shared";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { staffToken } from "../lib/session";

export default function Login() {
  const nav = useNavigate();
  const { t, err: errText } = useI18n();
  const [params] = useSearchParams();
  const next = params.get("next");
  const [role, setRole] = useState<"mod" | "admin">(next === "/admin" ? "admin" : "mod");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ token: string }>("/api/auth/login", { method: "POST", body: { role, password } });
      staffToken.set(res.token);
      nav(next && next.startsWith("/") ? next : role === "admin" ? "/admin" : "/mod", { replace: true });
    } catch (err) {
      setError(errText(err, "login.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <TopBar />
      <form className="card arch-card stack" onSubmit={submit}>
        <h1 className="title">{t("login.title")}</h1>
        <div className="tabs" role="tablist">
          <button type="button" className={`btn ${role === "mod" ? "on" : ""}`} onClick={() => setRole("mod")}>
            Moderator
          </button>
          <button type="button" className={`btn ${role === "admin" ? "on" : ""}`} onClick={() => setRole("admin")}>
            Admin
          </button>
        </div>
        <div>
          <label className="lbl" htmlFor="pw">
            {t("login.password")}
          </label>
          <input
            id="pw"
            className="field"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            autoFocus
          />
        </div>
        {error && <Banner>{error}</Banner>}
        <button className="btn btn-gold btn-block" type="submit" disabled={busy || !password}>
          {busy ? <Spinner /> : t("login.submit")}
        </button>
      </form>
    </main>
  );
}
