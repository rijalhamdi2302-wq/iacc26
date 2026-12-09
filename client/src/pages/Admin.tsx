import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Avatar, Banner, Brand, categoryLabel, Spinner, statusLabel } from "../components/shared";
import { api, ApiError, downloadFile } from "../lib/api";
import { staffToken, tokenRole } from "../lib/session";
import type { AdminCandidate, AdminRound, Category } from "../lib/types";

/** Resize in the browser so uploads stay small (the server only accepts up to 1 MB). */
async function shrinkImage(file: File, max = 800): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const toBlob = (type: string, q: number) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, q));
  for (const q of [0.85, 0.7, 0.55, 0.4]) {
    let blob = await toBlob("image/webp", q);
    if (!blob || blob.type !== "image/webp") blob = await toBlob("image/jpeg", q); // Safari cannot encode webp
    if (blob && blob.size <= 900 * 1024) return blob;
  }
  throw new Error("Gambar terlalu besar walaupun selepas dikecilkan");
}

interface ConfirmState {
  word: "RESET" | "PURGE";
  round: AdminRound;
}

export default function Admin() {
  const nav = useNavigate();
  const token = staffToken.get();
  const role = tokenRole(token);

  const [rounds, setRounds] = useState<AdminRound[]>([]);
  const [selId, setSelId] = useState<string | null>(null);
  const [cands, setCands] = useState<AdminCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ kind: "err" | "ok"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<Category>("azan");
  const [minutes, setMinutes] = useState(30);
  const [newName, setNewName] = useState("");
  const [newSub, setNewSub] = useState("");
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [typed, setTyped] = useState("");

  const fileRef = useRef<HTMLInputElement>(null);
  const uploadFor = useRef<string | null>(null);

  useEffect(() => {
    if (!token || role !== "admin") nav("/login?next=/admin", { replace: true });
  }, [token, role, nav]);

  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) {
        staffToken.clear();
        nav("/login?next=/admin", { replace: true });
        return;
      }
      setMsg({ kind: "err", text: e instanceof Error ? e.message : "Sesuatu tidak kena" });
    },
    [nav],
  );

  const loadRounds = useCallback(async () => {
    if (!token) return;
    try {
      const r = await api<{ rounds: AdminRound[] }>("/api/admin/rounds", { token });
      setRounds(r.rounds);
    } catch (e) {
      fail(e);
    } finally {
      setLoading(false);
    }
  }, [token, fail]);

  const loadCands = useCallback(
    async (id: string) => {
      if (!token) return;
      try {
        const r = await api<{ candidates: AdminCandidate[] }>(`/api/admin/rounds/${id}/candidates`, { token });
        setCands(r.candidates);
      } catch (e) {
        fail(e);
      }
    },
    [token, fail],
  );

  useEffect(() => {
    void loadRounds();
  }, [loadRounds]);
  useEffect(() => {
    if (selId) void loadCands(selId);
    else setCands([]);
  }, [selId, loadCands]);

  const sel = rounds.find((r) => r.id === selId) ?? null;
  const editable = sel?.status === "draft" || sel?.status === "lobby";

  async function run<T>(fn: () => Promise<T>, okText?: string): Promise<T | undefined> {
    setBusy(true);
    setMsg(null);
    try {
      const out = await fn();
      if (okText) setMsg({ kind: "ok", text: okText });
      return out;
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function createRound(e: FormEvent) {
    e.preventDefault();
    const r = await run(
      () => api<{ round: AdminRound }>("/api/admin/rounds", { method: "POST", token, body: { title, category, durationSeconds: minutes * 60 } }),
      "Pusingan dicipta",
    );
    if (r) {
      setTitle("");
      await loadRounds();
      setSelId(r.round.id);
    }
  }

  async function addCandidate(e: FormEvent) {
    e.preventDefault();
    if (!sel) return;
    const ok = await run(() =>
      api(`/api/admin/rounds/${sel.id}/candidates`, { method: "POST", token, body: { name: newName, subtitle: newSub || null } }),
    );
    if (ok) {
      setNewName("");
      setNewSub("");
      await Promise.all([loadCands(sel.id), loadRounds()]);
    }
  }

  async function rename(c: AdminCandidate, name: string, subtitle: string) {
    if (name.trim() === c.name && (subtitle.trim() || null) === c.subtitle) return;
    if (!name.trim()) return void loadCands(c.roundId);
    await run(() => api(`/api/admin/candidates/${c.id}`, { method: "PATCH", token, body: { name, subtitle: subtitle.trim() || null } }));
    await loadCands(c.roundId);
  }

  async function remove(c: AdminCandidate) {
    if (!window.confirm(`Padam calon "${c.name}"?`)) return;
    await run(() => api(`/api/admin/candidates/${c.id}`, { method: "DELETE", token }));
    await Promise.all([loadCands(c.roundId), loadRounds()]);
  }

  async function move(index: number, dir: -1 | 1) {
    if (!sel) return;
    const next = [...cands];
    const j = index + dir;
    if (j < 0 || j >= next.length) return;
    [next[index], next[j]] = [next[j]!, next[index]!];
    setCands(next);
    await run(() => api(`/api/admin/rounds/${sel.id}/candidates/order`, { method: "PUT", token, body: { ids: next.map((c) => c.id) } }));
    await loadCands(sel.id);
  }

  async function onFile(file: File | undefined) {
    const id = uploadFor.current;
    if (!file || !id || !sel) return;
    await run(async () => {
      const blob = await shrinkImage(file);
      const form = new FormData();
      form.append("file", blob, `photo.${blob.type === "image/webp" ? "webp" : "jpg"}`);
      await api(`/api/admin/candidates/${id}/photo`, { method: "POST", token, form });
    }, "Gambar dimuat naik");
    if (fileRef.current) fileRef.current.value = "";
    await loadCands(sel.id);
  }

  async function lobby(r: AdminRound) {
    await run(() => api(`/api/mod/rounds/${r.id}/lobby`, { method: "POST", token, body: {} }), "Pusingan dibuka ke lobi. Buka halaman Moderator.");
    await loadRounds();
  }

  async function removeRound(r: AdminRound) {
    if (!window.confirm(`Padam pusingan "${r.title}" beserta calon?`)) return;
    await run(() => api(`/api/admin/rounds/${r.id}`, { method: "DELETE", token }), "Pusingan dipadam");
    setSelId(null);
    await loadRounds();
  }

  async function doConfirmed() {
    if (!confirm || typed !== confirm.word) return;
    const { word, round } = confirm;
    setConfirm(null);
    setTyped("");
    await run(
      () => api(`/api/admin/rounds/${round.id}/${word.toLowerCase()}`, { method: "POST", token, body: { confirm: word } }),
      word === "RESET" ? "Pusingan direset ke lobi" : "Data penonton dipadam",
    );
    await loadRounds();
  }

  async function exportCsv(type: "results" | "voters" | "audit") {
    if (!sel || !token) return;
    const q = type === "audit" ? "?type=audit&confirm=audit" : `?type=${type}`;
    await run(() => downloadFile(`/api/admin/rounds/${sel.id}/export${q}`, token, `${sel.title}-${type}.csv`));
  }

  if (!token) return null;

  return (
    <main className="admin">
      <div className="admin-top">
        <Brand />
        <div className="row-actions">
          <Link className="btn btn-sm" to="/mod" target="_blank">
            Buka skrin Moderator
          </Link>
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => {
              staffToken.clear();
              nav("/login?next=/admin", { replace: true });
            }}
          >
            Log keluar
          </button>
        </div>
      </div>

      {msg && <Banner kind={msg.kind}>{msg.text}</Banner>}

      <div className="grid2">
        <section className="card stack">
          <h2 className="title" style={{ fontSize: "1.2rem" }}>
            Pusingan
          </h2>
          <form onSubmit={createRound}>
            <label className="lbl" htmlFor="t">
              Tajuk pusingan baharu
            </label>
            <input id="t" className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="cth. Azan — Malam 1" maxLength={100} />
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <select className="field" value={category} onChange={(e) => setCategory(e.target.value as Category)} aria-label="Kategori">
                <option value="azan">Azan</option>
                <option value="nasheed">Nasheed</option>
              </select>
              <input
                className="field"
                type="number"
                min={1}
                max={240}
                value={minutes}
                onChange={(e) => setMinutes(Math.max(1, Number(e.target.value) || 1))}
                aria-label="Tempoh (minit)"
                style={{ maxWidth: 110 }}
              />
            </div>
            <p className="muted" style={{ fontSize: "0.8rem", marginTop: 6 }}>
              Tempoh dalam minit
            </p>
            <button className="btn btn-gold btn-block" style={{ marginTop: 10 }} disabled={busy || title.trim().length < 2}>
              Cipta pusingan
            </button>
          </form>

          {loading ? (
            <Spinner />
          ) : (
            <div className="list">
              {rounds.length === 0 && <p className="muted">Belum ada pusingan.</p>}
              {rounds.map((r) => (
                <button key={r.id} className={`item ${r.id === selId ? "active" : ""}`} onClick={() => setSelId(r.id)}>
                  <div className="grow">
                    <div style={{ fontWeight: 800 }}>{r.title}</div>
                    <div className="muted" style={{ fontSize: "0.8rem" }}>
                      {categoryLabel(r.category)} · {r.candidateCount} calon
                    </div>
                  </div>
                  <span className={`tag ${r.status}`}>{statusLabel[r.status]}</span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="card stack">
          {!sel ? (
            <p className="muted">Pilih atau cipta pusingan di sebelah kiri.</p>
          ) : (
            <>
              <div className="admin-top">
                <div>
                  <h2 className="title" style={{ fontSize: "1.3rem" }}>
                    {sel.title}
                  </h2>
                  <p className="muted">
                    {categoryLabel(sel.category)} · {Math.round(sel.durationSeconds / 60)} min · <span className={`tag ${sel.status}`}>{statusLabel[sel.status]}</span>
                  </p>
                </div>
                <div className="row-actions">
                  {sel.status === "draft" && (
                    <button className="btn btn-gold btn-sm" disabled={busy || cands.length < 2} onClick={() => void lobby(sel)}>
                      Buka ke lobi
                    </button>
                  )}
                  {(sel.status === "draft" || sel.status === "revealed") && (
                    <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => void removeRound(sel)}>
                      Padam
                    </button>
                  )}
                </div>
              </div>

              {editable && (
                <form onSubmit={addCandidate} className="stack">
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <input
                      className="field"
                      style={{ flex: "2 1 180px" }}
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder={sel.category === "azan" ? "Nama peserta" : "Nama kumpulan"}
                      maxLength={80}
                      aria-label="Nama calon"
                    />
                    <input
                      className="field"
                      style={{ flex: "1 1 140px" }}
                      value={newSub}
                      onChange={(e) => setNewSub(e.target.value)}
                      placeholder="Keterangan (pilihan)"
                      maxLength={120}
                      aria-label="Keterangan"
                    />
                    <button className="btn btn-gold" disabled={busy || !newName.trim()}>
                      Tambah
                    </button>
                  </div>
                </form>
              )}
              {!editable && <Banner kind="">Calon dikunci selepas undian dibuka.</Banner>}

              <div className="list">
                {cands.map((c, i) => (
                  <CandidateRow
                    key={`${c.id}-${c.name}-${c.subtitle}-${c.photoUrl}`}
                    c={c}
                    index={i}
                    last={i === cands.length - 1}
                    editable={Boolean(editable)}
                    busy={busy}
                    onMove={move}
                    onRename={rename}
                    onRemove={remove}
                    onPhoto={() => {
                      uploadFor.current = c.id;
                      fileRef.current?.click();
                    }}
                  />
                ))}
              </div>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void onFile(e.target.files?.[0])} />

              <div className="row-actions" style={{ marginTop: 6 }}>
                <button className="btn btn-sm" disabled={busy} onClick={() => void exportCsv("results")}>
                  Eksport keputusan (CSV)
                </button>
                <button className="btn btn-sm" disabled={busy} onClick={() => void exportCsv("voters")}>
                  Eksport senarai penonton
                </button>
                <button className="btn btn-sm" disabled={busy} onClick={() => void exportCsv("audit")} title="Memaparkan siapa mengundi siapa">
                  Eksport audit penuh
                </button>
                {sel.status !== "draft" && (
                  <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => setConfirm({ word: "RESET", round: sel })}>
                    Reset (latihan)
                  </button>
                )}
                {(sel.status === "closed" || sel.status === "revealed") && (
                  <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => setConfirm({ word: "PURGE", round: sel })}>
                    Padam data penonton
                  </button>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {confirm && (
        <div className="modal-back" role="dialog" aria-modal="true">
          <div className="modal">
            <h3>{confirm.word === "RESET" ? "Reset pusingan?" : "Padam data penonton?"}</h3>
            <p className="muted">
              {confirm.word === "RESET"
                ? "Semua undi dan pendaftaran dipadam dan pusingan kembali ke lobi dengan kod baharu. Gunakan untuk latihan sahaja."
                : "Semua nama, ID dan undi penonton dipadam selama-lamanya. Eksport CSV dahulu jika perlu."}
            </p>
            <input
              className="field"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={`Taip ${confirm.word} untuk sahkan`}
              autoFocus
              aria-label="Sahkan"
            />
            <div className="row">
              <button
                className="btn"
                onClick={() => {
                  setConfirm(null);
                  setTyped("");
                }}
              >
                Batal
              </button>
              <button className="btn btn-danger" disabled={typed !== confirm.word} onClick={() => void doConfirmed()}>
                Teruskan
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

interface RowProps {
  c: AdminCandidate;
  index: number;
  last: boolean;
  editable: boolean;
  busy: boolean;
  onMove: (i: number, d: -1 | 1) => void;
  onRename: (c: AdminCandidate, name: string, sub: string) => void;
  onRemove: (c: AdminCandidate) => void;
  onPhoto: () => void;
}

function CandidateRow({ c, index, last, editable, busy, onMove, onRename, onRemove, onPhoto }: RowProps) {
  const [name, setName] = useState(c.name);
  const [sub, setSub] = useState(c.subtitle ?? "");
  return (
    <div className="item" style={{ cursor: "default" }}>
      <Avatar name={c.name} url={c.photoUrl} />
      <div className="grow stack" style={{ gap: 6 }}>
        <input
          className="field"
          style={{ minHeight: 38, padding: "6px 10px" }}
          value={name}
          disabled={!editable}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => onRename(c, name, sub)}
          aria-label="Nama"
        />
        <input
          className="field"
          style={{ minHeight: 34, padding: "4px 10px", fontSize: "0.85rem" }}
          value={sub}
          disabled={!editable}
          placeholder="Keterangan"
          onChange={(e) => setSub(e.target.value)}
          onBlur={() => onRename(c, name, sub)}
          aria-label="Keterangan"
        />
      </div>
      {editable && (
        <div className="row-actions" style={{ flexDirection: "column" }}>
          <button className="btn btn-sm" disabled={busy || index === 0} onClick={() => onMove(index, -1)} aria-label="Naik">
            ↑
          </button>
          <button className="btn btn-sm" disabled={busy || last} onClick={() => onMove(index, 1)} aria-label="Turun">
            ↓
          </button>
        </div>
      )}
      {editable && (
        <div className="row-actions" style={{ flexDirection: "column" }}>
          <button className="btn btn-sm" disabled={busy} onClick={onPhoto}>
            Gambar
          </button>
          <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => onRemove(c)}>
            Padam
          </button>
        </div>
      )}
    </div>
  );
}
