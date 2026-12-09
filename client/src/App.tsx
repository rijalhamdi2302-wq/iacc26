import { lazy, Suspense } from "react";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { Garden } from "./components/Garden";
import { Bismillah, Spinner, TopBar } from "./components/shared";
import { I18nProvider, useI18n } from "./lib/i18n";
import Join from "./pages/Join";
import Login from "./pages/Login";
import Vote from "./pages/Vote";

// Projector + admin code (framer-motion, QR, confetti) is split out so phones never download it.
const Mod = lazy(() => import("./pages/Mod"));
const Admin = lazy(() => import("./pages/Admin"));

function Home() {
  const { t } = useI18n();
  return (
    <main className="page">
      <TopBar />
      <Bismillah />
      <section className="card arch-card center stack">
        <h1 className="title">{t("home.title")}</h1>
        <p className="sub">{t("home.sub")}</p>
        <Link className="btn btn-gold btn-block glow" to="/join">
          {t("home.join")}
        </Link>
      </section>
    </main>
  );
}

function NotFound() {
  const { t } = useI18n();
  return (
    <main className="page">
      <TopBar />
      <section className="card center stack">
        <h1 className="title">{t("nf.title")}</h1>
        <Link className="btn btn-block" to="/">
          {t("nf.home")}
        </Link>
      </section>
    </main>
  );
}

const Loading = () => (
  <div className="page" style={{ alignItems: "center", justifyContent: "center" }}>
    <Spinner />
  </div>
);

export default function App() {
  return (
    <I18nProvider>
    <BrowserRouter>
      <Garden />
      <div className="app-layer">
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/join" element={<Join />} />
          <Route path="/vote" element={<Vote />} />
          <Route path="/login" element={<Login />} />
          <Route path="/mod" element={<Mod />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
      </div>
    </BrowserRouter>
    </I18nProvider>
  );
}
