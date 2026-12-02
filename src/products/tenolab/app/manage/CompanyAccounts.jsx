import React, { useCallback, useEffect, useMemo, useState } from "react";
import { apiDelete, apiGet, apiPost, apiPut } from "../../../../api.js";
import { downloadExcel } from "./AccountIssue.jsx";
import "./companyAccounts.css";

/* アカウントの一覧（管理者のみ。2026-11-27、2026-12-02 アカウント管理へ広げた。モック leafit-account-manage.html）
   #/manage/companies/{id}/accounts … その企業だけ（companyId あり）
   #/manage/accounts               … すべての企業（companyId なし。companies＝企業の名前と契約期間。企業の列・企業で絞る）
   仮パスワードを出し直す（この画面に一度だけ出す）・止める／再開する・完全に消す（ログインの仕組みからも消すので、
   同じメールアドレスでもう一度登録できる。研修の記録がある人は消せず、止めるを出す）。
   「消した」＝前の「消す」でログインだけ止めた人（メールアドレスが残っている）。ここから完全に消せる。
   発行はアカウント発行の画面（AccountIssue.jsx）。API は /admin/users（GET ?deleted=1・PUT status・POST temp-password・DELETE ?hard=1） */
const ROLE = { trainee: "受講生", client: "企業担当者", instructor: "講師", manager: "管理者", admin: "管理者" };
const PLAN = { standard: "スタンダード", premium: "Premium" };
const SORTS = [["new", "発行が新しい順"], ["old", "発行が古い順"], ["name", "名前順"], ["id", "ログインID順"]];
// 探すとき：全角半角・カタカナひらがなをそろえる
const norm = s => String(s || "").normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
const day = s => (s ? String(s).slice(0, 10).replace(/-/g, "/") : "—");
const stateOf = u => (u.deleted ? "gone" : u.disabled ? "off" : u.placeholder ? "first" : "on");
const STATE = { on: ["使用中", "done"], first: ["はじめてのログイン前", ""], off: ["止めている", "warn"], gone: ["消した", "gone"] };
const SEG = ["all", "on", "first", "off", "gone"];
const roleOf = u => (u.deleted ? u.previousRole : u.role);

export default function CompanyAccounts({ companyId = "", companyName = "", period = {}, companies = [], go }) {
  const all = !companyId;
  const coById = useMemo(() => new Map((companies || []).map(c => [c.companyId, c])), [companies]);
  const coName = id => coById.get(id)?.name || "";
  const [list, setList] = useState({ state: "loading", users: [] });
  const [q, setQ] = useState("");
  const [co, setCo] = useState("");
  const [seg, setSeg] = useState("all");
  const [sort, setSort] = useState("new");
  const [busy, setBusy] = useState("");          // `${userId}:${kind}`
  const [shown, setShown] = useState({});        // userId → 仮パスワード（この画面だけ）
  const [del, setDel] = useState(null);          // { u, busy, err } 完全に消す確認中
  const [msg, setMsg] = useState({ kind: "", text: "" });

  const load = useCallback(async () => {
    setList(x => ({ ...x, state: x.users.length ? "reloading" : "loading" }));
    try {
      const got = await apiGet("/admin/users?deleted=1");
      const users = (Array.isArray(got) ? got : []).filter(u => (all ? !!u.company && roleOf(u) !== "admin" : u.company === companyId));
      setList({ state: "ok", users });
    } catch (e) {
      setList({ state: "error", users: [] });
    }
  }, [companyId, all]);
  useEffect(() => { load(); }, [load]);

  const base = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean);
    const hit = u => words.every(w => norm(`${u.name} ${u.email} ${ROLE[roleOf(u)] || ""} ${all ? coName(u.company) : ""}`).includes(w));
    return list.users.filter(u => (!co || u.company === co) && hit(u));
  }, [list.users, q, co, all, coById]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => {
    const at = u => String(u.issuedAt || u.createdAt || "");
    const by = {
      new: (a, b) => at(b).localeCompare(at(a)), old: (a, b) => at(a).localeCompare(at(b)),
      name: (a, b) => String(a.name || "").localeCompare(String(b.name || ""), "ja"), id: (a, b) => String(a.email || "").localeCompare(String(b.email || "")),
    };
    return base.filter(u => seg === "all" || stateOf(u) === seg).sort(by[sort] || by.new);
  }, [base, seg, sort]);
  const count = k => (k === "all" ? base.length : base.filter(u => stateOf(u) === k).length);
  const coOptions = useMemo(() => {
    if (!all) return [];
    const ids = [...new Set(list.users.map(u => u.company))];
    return ids.map(id => [id, coName(id) || id]).sort((a, b) => a[1].localeCompare(b[1], "ja"));
  }, [all, list.users, coById]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(u, kind, fn, okText) {
    if (busy) return;
    setBusy(`${u.userId}:${kind}`); setMsg({ kind: "", text: "" });
    try { await fn(); if (okText) setMsg({ kind: "ok", text: okText }); }
    catch (e) { setMsg({ kind: "ng", text: e?.errorMessage || "うまくいきませんでした。もう一度お試しください。" }); }
    finally { setBusy(""); }
  }
  const reissue = u => act(u, "pw", async () => {
    const r = await apiPost(`/admin/users/${encodeURIComponent(u.userId)}/temp-password`, {});
    setShown(s => ({ ...s, [u.userId]: r?.password || "" }));
  }, `${u.name || u.email} の仮パスワードを出し直しました。本人に伝えてください（この画面を離れると見られません）。`);
  const toggle = u => act(u, "st", async () => {
    await apiPut(`/admin/users/${encodeURIComponent(u.userId)}/status`, { disabled: !u.disabled });
    await load();
  }, u.disabled ? `${u.name || u.email} を使えるようにしました。` : `${u.name || u.email} のログインを止めました（記録は残ります）。`);
  async function hardDelete() {
    if (!del || del.busy) return;
    const u = del.u;
    setDel(d => ({ ...d, busy: true, err: "" })); setMsg({ kind: "", text: "" });
    try {
      await apiDelete(`/admin/users/${encodeURIComponent(u.userId)}?hard=1`);
      setDel(null);
      setMsg({ kind: "ok", text: `消しました。${u.email} はもう一度登録できます。` });
      await load();
    } catch (e) {
      setDel(d => ({ ...d, busy: false, err: e?.errorMessage || "消せませんでした。もう一度お試しください。", blocked: e?.status === 409 }));
    }
  }
  async function stopInstead() {
    const u = del?.u; if (!u) return;
    setDel(null);
    await toggle(u);
  }
  useEffect(() => {
    if (!del) return undefined;
    const onKey = e => { if (e.key === "Escape" && !del.busy) setDel(null); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [del]);

  // 選んだ人の仮パスワードを発行して、お客さま向け Excel を出す（2026-11-30）。使用中の人は今のパスワードが使えなくなる
  const [picked, setPicked] = useState(() => new Set());
  const [xl, setXl] = useState({ step: "", done: 0 }); // step: "" | "confirm" | "run"
  const pickable = u => stateOf(u) !== "off" && stateOf(u) !== "gone";
  const pick = (id, on) => setPicked(s => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const chosen = list.users.filter(u => picked.has(u.userId) && pickable(u));
  const chosenCos = [...new Set(chosen.map(u => u.company))];
  const multiCo = all && chosenCos.length > 1;
  const visiblePickable = rows.filter(pickable);
  const allOn = visiblePickable.length > 0 && visiblePickable.every(u => picked.has(u.userId));
  const activeChosen = chosen.filter(u => stateOf(u) === "on").length;
  async function issueExcel() {
    if (!chosen.length || xl.step === "run" || multiCo) return;
    const c = all ? coById.get(chosenCos[0]) : null;
    const company = all ? c?.name || chosenCos[0] : companyName || companyId;
    const start = all ? c?.contract?.startDate || "" : period.start;
    const end = all ? c?.contract?.endDate || "" : period.end;
    setXl({ step: "run", done: 0 }); setMsg({ kind: "", text: "" });
    const out = [], failed = [];
    for (const u of chosen) {
      try {
        const r = await apiPost(`/admin/users/${encodeURIComponent(u.userId)}/temp-password`, {});
        if (!r?.password) throw new Error("no password");
        out.push({ name: u.name || "", loginId: u.email, password: r.password, seatPlan: u.seat?.plan || "" });
        setShown(s => ({ ...s, [u.userId]: r.password }));
      } catch (e) { failed.push(u.name || u.email); }
      setXl(x => ({ ...x, done: x.done + 1 }));
    }
    if (out.length) {
      try { await downloadExcel({ company, start, end, rows: out }); }
      catch (e) { failed.push("Excel"); }
    }
    setXl({ step: "", done: 0 });
    setPicked(new Set());
    setMsg(failed.length
      ? { kind: "ng", text: `${out.length} 件を発行しました。うまくいかなかったもの：${failed.join("、")}` }
      : { kind: "ok", text: `${out.length} 件の仮パスワードを発行し、Excel を出しました。` });
  }
  const copy = t => { try { navigator.clipboard?.writeText(t); } catch (e) { /* 写せなくても画面に出ている */ } };
  const issueHref = all ? "#/manage/accounts/new" : `#/manage/accounts/${encodeURIComponent(companyId)}`;
  const cols = all ? 8 : 7;

  if (list.state === "loading") return <p className="muted">読み込んでいます…</p>;
  if (list.state === "error") return <div className="card flat" style={{ padding: 16 }} role="alert">アカウントを読み込めませんでした。 <button type="button" className="btn ghost sm" onClick={load}>もう一度</button></div>;

  return (
    <section className="card cac">
      <div className="cac-hd">
        <input id="cac-q" className="cac-q" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="名前・ログインID・メールアドレスで探す" aria-label="名前・ログインID・メールアドレスで探す" />
        {all && <select id="cac-co" className="cac-sort" value={co} onChange={e => setCo(e.target.value)} aria-label="企業"><option value="">すべての企業</option>{coOptions.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>}
        <span className="sp" />
        <select id="cac-sort" className="cac-sort" value={sort} onChange={e => setSort(e.target.value)} aria-label="並べ替え">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {!all && <button type="button" className="btn sm" onClick={() => go(issueHref)}>アカウントを発行</button>}
      </div>
      {list.users.length > 0 && (
        <div className="cac-seg" role="group" aria-label="状態">
          {SEG.filter(k => k === "all" || count(k) > 0 || seg === k).map(k => (
            <button key={k} type="button" aria-pressed={seg === k} onClick={() => setSeg(k)}>{k === "all" ? "すべて" : STATE[k][0]}<b>{count(k)}</b></button>
          ))}
        </div>
      )}
      {chosen.length > 0 && (
        <div className="cac-xl" role="region" aria-label="選んだアカウント">
          {xl.step === "confirm" ? <>
            <span className="cac-xl-t"><span><b>{chosen.length} 件</b>の仮パスワードを発行して Excel を出します</span>{activeChosen > 0 && <span className="chip warn">使用中 {activeChosen} 件は今のパスワードが使えなくなります</span>}</span>
            <span className="sp" />
            <button type="button" className="btn ghost sm" onClick={() => setXl({ step: "", done: 0 })}>やめる</button>
            <button type="button" className="btn sm" onClick={issueExcel}>発行する</button>
          </> : <>
            <span className="cac-xl-t"><span><b>{chosen.length} 件</b>選択中</span>{xl.step === "run" && <span className="muted"> ・ {xl.done} / {chosen.length}</span>}{multiCo && <span className="chip warn">Excel は 1 社ずつ</span>}</span>
            <span className="sp" />
            <button type="button" className="btn ghost sm" disabled={xl.step === "run"} onClick={() => setPicked(new Set())}>選ぶのをやめる</button>
            <button type="button" className="btn sm" disabled={xl.step === "run" || !!busy || multiCo} onClick={() => setXl({ step: "confirm", done: 0 })}>{xl.step === "run" ? "発行しています…" : "仮パスワードを発行して Excel"}</button>
          </>}
        </div>
      )}
      {msg.text && <div className={`verdict ${msg.kind}`} role={msg.kind === "ng" ? "alert" : "status"}>{msg.text}</div>}
      {!list.users.length ? (
        <div className="cac-empty"><p>まだアカウントがありません。</p><button type="button" className="btn" onClick={() => go(issueHref)}>アカウントを発行する</button></div>
      ) : !rows.length ? <p className="muted" style={{ padding: "12px 4px" }}>当てはまるアカウントはありません。</p> : (
        <div className="tblwrap">
          <table className={`mtbl cac-tbl ${all ? "wide" : ""}`}>
            <thead><tr><th className="cac-ck"><input type="checkbox" id="cac-all" aria-label="表示中をすべて選ぶ" checked={allOn} disabled={!visiblePickable.length || xl.step === "run"} onChange={e => setPicked(s => { const n = new Set(s); visiblePickable.forEach(u => (e.target.checked ? n.add(u.userId) : n.delete(u.userId))); return n; })} /></th><th>名前</th><th>ログインID・メールアドレス</th>{all && <th>企業</th>}<th>種類</th><th>状態</th><th>発行</th><th className="rt">操作</th></tr></thead>
            <tbody>{rows.map(u => {
              const s = stateOf(u), pw = shown[u.userId], role = roleOf(u);
              return (
                <React.Fragment key={u.userId}>
                  <tr className={`${s === "off" ? "is-off" : ""} ${s === "gone" ? "is-gone" : ""} ${picked.has(u.userId) && pickable(u) ? "is-picked" : ""}`}>
                    <td className="cac-ck"><input type="checkbox" id={`cac-ck-${u.userId}`} aria-label={`${u.name || u.email} を選ぶ`} checked={picked.has(u.userId) && pickable(u)} disabled={!pickable(u) || xl.step === "run"} onChange={e => pick(u.userId, e.target.checked)} /></td>
                    <td><b>{u.name || "—"}</b></td>
                    <td className="mono">{u.email}</td>
                    {all && <td className="cac-co">{coName(u.company) || <span className="muted">—</span>}</td>}
                    <td>{ROLE[role] || role || "—"}{u.seat?.plan ? <small className="muted"> ・ {PLAN[u.seat.plan] || u.seat.plan}</small> : null}</td>
                    <td><span className={`chip ${STATE[s][1]}`}>{STATE[s][0]}</span></td>
                    <td className="num">{day(u.issuedAt || u.createdAt)}</td>
                    <td className="rt">
                      <span className="cac-act">
                        {s !== "gone" && <>
                          <button type="button" className="btn ghost sm" disabled={!!busy || s === "off"} onClick={() => reissue(u)}>{busy === `${u.userId}:pw` ? "出しています…" : "仮パスワードを出し直す"}</button>
                          <button type="button" className="btn ghost sm" disabled={!!busy} onClick={() => toggle(u)}>{busy === `${u.userId}:st` ? "…" : u.disabled ? "再開する" : "止める"}</button>
                        </>}
                        <button type="button" className="btn ghost sm cac-del" disabled={!!busy} onClick={() => setDel({ u, busy: false, err: "" })}>{s === "gone" ? "完全に消す" : "消す"}</button>
                      </span>
                    </td>
                  </tr>
                  {pw && (
                    <tr className="cac-sub"><td colSpan={cols}>
                      <span className="cac-pw">仮パスワード <code>{pw}</code><button type="button" className="btn ghost sm" onClick={() => copy(pw)}>写す</button>
                        <small className="muted">本人に伝えてください。次のログインで新しいパスワードを決めます。この画面を離れると見られません。</small></span>
                    </td></tr>
                  )}
                </React.Fragment>
              );
            })}</tbody>
          </table>
        </div>
      )}
      {del && (
        <div className="co-del-dlg" onClick={e => { if (e.target === e.currentTarget && !del.busy) setDel(null); }}>
          <div className="card cac-dlg" role="dialog" aria-modal="true" aria-labelledby="cac-dlg-h">
            <h2 id="cac-dlg-h">{del.u.name || del.u.email} を完全に消しますか？</h2>
            <div className="cac-who"><b>{del.u.name || "—"}</b><span className="mono">{del.u.email}</span>{coName(del.u.company) && <span className="muted">{coName(del.u.company)}</span>}</div>
            {del.blocked ? <div className="cac-stop" role="alert">{del.err}</div> : <>
              <div className="cac-flow">
                <div><span className="x" aria-hidden="true">×</span>ログイン・学習の記録</div>
                <div><span className="o" aria-hidden="true">○</span>このメールアドレスでもう一度登録</div>
              </div>
              {del.err && <div className="verdict ng" role="alert">{del.err}</div>}
            </>}
            <div className="cac-dlg-row">
              <button type="button" className="btn ghost" disabled={del.busy} onClick={() => setDel(null)} autoFocus={!!del.blocked}>やめる</button>
              {del.blocked
                ? (stateOf(del.u) === "on" || stateOf(del.u) === "first") && <button type="button" className="btn ghost" onClick={stopInstead}>止める</button>
                : <button type="button" className="btn danger" disabled={del.busy} onClick={hardDelete} autoFocus>{del.busy ? "消しています…" : "完全に消す"}</button>}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
