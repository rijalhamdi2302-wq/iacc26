import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ApiError } from "./api";

export type Lang = "ms" | "en";

const ms = {
  "brand.name": "Live Voting IACC 26'",
  "lang.switch": "Tukar bahasa",
  "bismillah": "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ",

  "home.title": "Selamat datang",
  "home.sub": "Imbas kod QR di skrin untuk menyertai undian langsung, atau masukkan kod sertai anda.",
  "home.join": "Sertai undian",
  "nf.title": "Halaman tidak dijumpai",
  "nf.home": "Ke laman utama",

  "join.title": "Sertai Undian",
  "join.sub": "Isi maklumat anda untuk masuk ke bilik menunggu. Anda hanya boleh mengundi sekali.",
  "join.code": "Kod sertai",
  "join.codePh": "cth. K7M3PQ",
  "join.name": "Nama penuh",
  "join.namePh": "Nama seperti dalam kad pelajar",
  "join.sid": "No. matrik / ID pelajar",
  "join.sidPh": "cth. 2024123456",
  "join.faculty": "Fakulti",
  "join.facultyPh": "cth. Fakulti Kejuruteraan Mekanikal",
  "join.submit": "Masuk",
  "join.privacy": "Maklumat anda hanya digunakan untuk pengesahan undian dalam program ini.",
  "join.hint": "Imbas, isi, dan tunggu!",

  "vote.waitTitle": "Bilik menunggu",
  "vote.waitSub": "Anda sudah berdaftar. Undian akan dibuka sebentar lagi, skrin ini bertukar sendiri. Jangan tutup halaman ini.",
  "vote.waitDots": "Bersedia",
  "vote.connected": "Bersambung",
  "vote.reconnecting": "Menyambung semula…",
  "vote.timeLeft": "baki masa",
  "vote.intro": "Ketik calon pilihan anda. Anda akan diminta mengesahkan sebelum undi dihantar.",
  "vote.pickMe": "Undi saya!",
  "vote.tapHere": "Ketik di sini",
  "vote.pick": "Pilih {name}",
  "vote.sure": "Anda pasti mahu mengundi",
  "vote.final": "Undian tidak boleh diubah selepas dihantar.",
  "vote.send": "Ya, hantar undi saya",
  "vote.retry": "Cuba hantar lagi",
  "vote.cancel": "Batal",
  "vote.recorded": "Undi direkodkan",
  "vote.youVoted": "Anda mengundi",
  "vote.thanksClosed": "Undian telah ditutup. Terima kasih kerana menyertai!",
  "vote.thanksWait": "Terima kasih! Tunggu keputusan di skrin utama.",
  "vote.closedTitle": "Undian telah ditutup",
  "vote.closedMissed": "Anda tidak sempat mengundi dalam pusingan ini. Terima kasih kerana menyertai!",
  "vote.another": "Ada pusingan lain?",
  "vote.anotherLink": "Sertai dengan kod baharu",
  "vote.justClosed": "Undian baru sahaja ditutup.",
  "vote.retrying": "mencuba semula…",
  "vote.loadRetry": "Cuba lagi",
  "vote.loading": "Memuatkan",
  "vote.announceOpen": "Undian dibuka!",
  "vote.announceOpenSub": "Pilih calon pilihan anda sekarang",
  "vote.announceClosed": "Undian ditutup",
  "vote.announceClosedSub": "Terima kasih atas penyertaan anda",
  "intro.l1": "Selamat Datang ke",
  "intro.l2": "Ruang Undian",
  "intro.l3": "IACC 26'",
  "intro.sub": "Undian sudah dibuka. Pilih calon pilihan anda!",
  "intro.skip": "Langkau",

  "login.title": "Log masuk kakitangan",
  "login.password": "Kata laluan",
  "login.submit": "Masuk",
  "login.failed": "Log masuk gagal",

  "cat.azan": "Azan",
  "cat.nasheed": "Nasheed",
  "status.draft": "Draf",
  "status.lobby": "Lobi",
  "status.open": "Undian dibuka",
  "status.closed": "Undian ditutup",
  "status.revealed": "Selesai",
  "status.none": "Tiada pusingan",

  "mod.live": "Undian langsung",
  "mod.total": "Jumlah undi",
  "mod.connLive": "Langsung",
  "mod.connLost": "Terputus — menyambung semula…",
  "mod.noRound": "Tiada pusingan aktif",
  "mod.pickRound": "Pilih pusingan untuk dibuka ke lobi penonton",
  "mod.openLobby": "Buka lobi: {title}",
  "mod.createFirst": "Cipta pusingan dan calon di halaman Admin dahulu.",
  "mod.steps": "1. Imbas kod QR   2. Isi nama, ID & fakulti   3. Tunggu undian dibuka",
  "mod.scanMe": "Imbas saya!",
  "mod.code": "Kod sertai",
  "mod.joined": "penonton telah masuk",
  "mod.closedTicker": "Undian telah ditutup. Terima kasih kepada semua yang mengundi!",
  "mod.openTicker": "Undian sedang berlangsung — undi sekarang!",
  "mod.lobbyTicker": "Imbas kod QR dan sertai sekarang!",
  "mod.revealedTicker": "Tahniah kepada semua peserta!",
  "mod.newVotes": "{n} undi baharu untuk {name}",
  "mod.milestone": "{n} undi diterima!",
  "mod.joinedNew": "{n} penonton baharu masuk",
  "mod.start": "Mula undian",
  "mod.rotate": "Tukar kod",
  "mod.close": "Tutup undian",
  "mod.extend": "+5 min",
  "mod.reveal": "Paparkan pemenang",
  "mod.replay": "Main semula",
  "mod.seeResults": "Lihat keputusan",
  "mod.seeAnim": "Lihat animasi",
  "mod.logout": "Log keluar",
  "mod.toolbar": "Kawalan moderator",
  "mod.confirmTitle": "Paparkan pemenang sekarang?",
  "mod.confirmSub": "Animasi pemenang akan dimainkan di skrin utama.",
  "mod.cancelEsc": "Batal (Esc)",
  "mod.confirmYes": "Ya, paparkan (Enter)",
  "mod.loadFail": "Gagal memuatkan data",
  "mod.actionFail": "Tindakan gagal",
  "mod.announceOpen": "Undian dibuka!",
  "mod.announceOpenSub": "Imbas dan undi sekarang",
  "mod.announceClosed": "Undian ditutup",
  "mod.announceClosedSub": "Terima kasih kepada semua yang mengundi",
  "mod.race": "Keputusan undian langsung",

  "rv.none": "Tiada undian direkodkan",
  "rv.intro": "Keputusan undian",
  "rv.place": "Tempat ke-{n}",
  "rv.winner": "PEMENANG",
  "rv.votes": "{n} undi",
  "rv.drum": "Dan pemenangnya ialah…",
  "rv.tie": "Seri! Pemenang bersama",
  "rv.congrats": "Tahniah kepada pemenang",
  "rv.close": "Tutup (Esc)",
  "rv.dialog": "Pemenang",

  "err.NETWORK": "Tiada sambungan internet. Semak data mudah alih anda.",
  "err.INVALID_JOIN_CODE": "Kod sertai tidak sah",
  "err.REGISTRATION_CLOSED": "Pendaftaran belum dibuka, sudah ditutup atau sudah penuh",
  "err.TURNSTILE_FAILED": "Pengesahan keselamatan gagal. Cuba lagi.",
  "err.UNAUTHORIZED": "Sesi tamat. Sila log masuk semula.",
  "err.FORBIDDEN": "Akses ditolak",
  "err.ROUND_NOT_OPEN": "Undian tidak dibuka atau sudah ditutup",
  "err.ALREADY_VOTED": "Anda sudah mengundi",
  "err.ID_TAKEN": "ID ini telah didaftarkan dengan nama lain. Semak nama anda.",
  "err.RATE_LIMITED": "Terlalu banyak permintaan. Cuba sebentar lagi.",
  "err.INTERNAL": "Sesuatu tidak kena. Cuba lagi.",
  "err.SERVER_BUSY": "Pelayan sedang bersiap. Cuba lagi sebentar.",
  "err.generic": "Sesuatu tidak kena. Cuba lagi.",
  "err.serverBusy": "Pelayan sedang bersiap. Cuba lagi sebentar.",
  "val.codeShort": "Kod sertai terlalu pendek",
  "val.nameShort": "Nama terlalu pendek",
  "val.idShort": "ID terlalu pendek",
  "val.facultyShort": "Sila isi fakulti anda",
} as const;

type Key = keyof typeof ms;
type Dict = Record<Key, string>;

const en: Dict = {
  "brand.name": "Live Voting IACC 26'",
  "lang.switch": "Switch language",
  "bismillah": "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ",

  "home.title": "Welcome",
  "home.sub": "Scan the QR code on the screen to join the live vote, or enter your join code.",
  "home.join": "Join the vote",
  "nf.title": "Page not found",
  "nf.home": "Back to home",

  "join.title": "Join the Vote",
  "join.sub": "Fill in your details to enter the waiting room. You can only vote once.",
  "join.code": "Join code",
  "join.codePh": "e.g. K7M3PQ",
  "join.name": "Full name",
  "join.namePh": "Name as on your student card",
  "join.sid": "Matric no. / student ID",
  "join.sidPh": "e.g. 2024123456",
  "join.faculty": "Faculty",
  "join.facultyPh": "e.g. Faculty of Mechanical Engineering",
  "join.submit": "Enter",
  "join.privacy": "Your details are only used to verify votes in this programme.",
  "join.hint": "Scan, fill in, and wait!",

  "vote.waitTitle": "Waiting room",
  "vote.waitSub": "You are registered. Voting opens shortly and this screen changes by itself. Please keep this page open.",
  "vote.waitDots": "Get ready",
  "vote.connected": "Connected",
  "vote.reconnecting": "Reconnecting…",
  "vote.timeLeft": "time left",
  "vote.intro": "Tap your chosen candidate. You will be asked to confirm before your vote is sent.",
  "vote.pickMe": "Pick me!",
  "vote.tapHere": "Tap here",
  "vote.pick": "Choose {name}",
  "vote.sure": "Are you sure you want to vote for",
  "vote.final": "Your vote cannot be changed once sent.",
  "vote.send": "Yes, send my vote",
  "vote.retry": "Try sending again",
  "vote.cancel": "Cancel",
  "vote.recorded": "Vote recorded",
  "vote.youVoted": "You voted for",
  "vote.thanksClosed": "Voting is closed. Thank you for taking part!",
  "vote.thanksWait": "Thank you! Watch the main screen for the result.",
  "vote.closedTitle": "Voting is closed",
  "vote.closedMissed": "You did not get to vote in this round. Thank you for taking part!",
  "vote.another": "Another round?",
  "vote.anotherLink": "Join with a new code",
  "vote.justClosed": "Voting has just closed.",
  "vote.retrying": "retrying…",
  "vote.loadRetry": "Try again",
  "vote.loading": "Loading",
  "vote.announceOpen": "Voting is open!",
  "vote.announceOpenSub": "Choose your favourite now",
  "vote.announceClosed": "Voting is closed",
  "vote.announceClosedSub": "Thank you for taking part",
  "intro.l1": "Welcome to the",
  "intro.l2": "Voting Room of",
  "intro.l3": "IACC 26'",
  "intro.sub": "Voting is now open. Choose your favourite!",
  "intro.skip": "Skip",

  "login.title": "Staff login",
  "login.password": "Password",
  "login.submit": "Enter",
  "login.failed": "Login failed",

  "cat.azan": "Azan",
  "cat.nasheed": "Nasheed",
  "status.draft": "Draft",
  "status.lobby": "Lobby",
  "status.open": "Voting open",
  "status.closed": "Voting closed",
  "status.revealed": "Finished",
  "status.none": "No round",

  "mod.live": "Live voting",
  "mod.total": "Total votes",
  "mod.connLive": "Live",
  "mod.connLost": "Disconnected — reconnecting…",
  "mod.noRound": "No active round",
  "mod.pickRound": "Choose a round to open the audience lobby",
  "mod.openLobby": "Open lobby: {title}",
  "mod.createFirst": "Create a round and candidates on the Admin page first.",
  "mod.steps": "1. Scan the QR code   2. Enter name, ID & faculty   3. Wait for voting to open",
  "mod.scanMe": "Scan me!",
  "mod.code": "Join code",
  "mod.joined": "people have joined",
  "mod.closedTicker": "Voting is closed. Thank you to everyone who voted!",
  "mod.openTicker": "Voting is live — vote now!",
  "mod.lobbyTicker": "Scan the QR code and join now!",
  "mod.revealedTicker": "Congratulations to all participants!",
  "mod.newVotes": "{n} new vote(s) for {name}",
  "mod.milestone": "{n} votes received!",
  "mod.joinedNew": "{n} new people joined",
  "mod.start": "Start voting",
  "mod.rotate": "New code",
  "mod.close": "Close voting",
  "mod.extend": "+5 min",
  "mod.reveal": "Reveal winner",
  "mod.replay": "Replay",
  "mod.seeResults": "View results",
  "mod.seeAnim": "View animation",
  "mod.logout": "Log out",
  "mod.toolbar": "Moderator controls",
  "mod.confirmTitle": "Reveal the winner now?",
  "mod.confirmSub": "The winner animation will play on the main screen.",
  "mod.cancelEsc": "Cancel (Esc)",
  "mod.confirmYes": "Yes, reveal (Enter)",
  "mod.loadFail": "Failed to load data",
  "mod.actionFail": "Action failed",
  "mod.announceOpen": "Voting is open!",
  "mod.announceOpenSub": "Scan and vote now",
  "mod.announceClosed": "Voting is closed",
  "mod.announceClosedSub": "Thank you to everyone who voted",
  "mod.race": "Live voting results",

  "rv.none": "No votes were recorded",
  "rv.intro": "Voting results",
  "rv.place": "Place {n}",
  "rv.winner": "WINNER",
  "rv.votes": "{n} votes",
  "rv.drum": "And the winner is…",
  "rv.tie": "It's a tie! Joint winners",
  "rv.congrats": "Congratulations to the winner",
  "rv.close": "Close (Esc)",
  "rv.dialog": "Winner",

  "err.NETWORK": "No internet connection. Check your mobile data.",
  "err.INVALID_JOIN_CODE": "Invalid join code",
  "err.REGISTRATION_CLOSED": "Registration is not open yet, has closed, or is full",
  "err.TURNSTILE_FAILED": "Security check failed. Please try again.",
  "err.UNAUTHORIZED": "Session expired. Please log in again.",
  "err.FORBIDDEN": "Access denied",
  "err.ROUND_NOT_OPEN": "Voting is not open or has already closed",
  "err.ALREADY_VOTED": "You have already voted",
  "err.ID_TAKEN": "This ID is already registered under another name. Check your name.",
  "err.RATE_LIMITED": "Too many requests. Please try again shortly.",
  "err.INTERNAL": "Something went wrong. Please try again.",
  "err.SERVER_BUSY": "The server is warming up. Please try again in a moment.",
  "err.generic": "Something went wrong. Please try again.",
  "err.serverBusy": "The server is warming up. Please try again in a moment.",
  "val.codeShort": "Join code is too short",
  "val.nameShort": "Name is too short",
  "val.idShort": "ID is too short",
  "val.facultyShort": "Please enter your faculty",
};

const dicts: Record<Lang, Dict> = { ms: ms as unknown as Dict, en };

const STORAGE_KEY = "av_lang";
function readLang(): Lang {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === "ms" || v === "en") return v;
  } catch {
    /* storage unavailable */
  }
  return "ms";
}

type Vars = Record<string, string | number>;

interface Ctx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: Key, vars?: Vars) => string;
  /** Translate an API error by its code; falls back to the server's own message. */
  err: (e: unknown, fallback?: Key) => string;
}

const I18nContext = createContext<Ctx | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readLang);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === "ms" ? "ms" : "en";
  }, [lang]);

  const value = useMemo<Ctx>(() => {
    const t = (key: Key, vars?: Vars) => {
      let s = dicts[lang][key] ?? dicts.ms[key] ?? key;
      if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
      return s;
    };
    const err = (e: unknown, fallback: Key = "err.generic") => {
      if (e instanceof ApiError) {
        const k = `err.${e.code}` as Key;
        if (k in dicts.ms) return t(k);
        // VALIDATION and similar carry specific server detail (Malay); show it as is.
        if (lang === "ms" && e.message) return e.message;
        if (e.code === "VALIDATION") return e.message;
      }
      return t(fallback);
    };
    return { lang, setLang, t, err };
  }, [lang, setLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): Ctx {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside I18nProvider");
  return ctx;
}
