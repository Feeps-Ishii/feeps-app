import React, { useEffect, useMemo, useRef, useState } from "react";
import { apiGet, apiPut } from "../../../api.js";
import { Btn, Card, Chip, ListTool, matchName } from "../parts/ui.jsx";
import { arr, errText, saveXlsx, useRoster, useStaffCourse } from "./common.js";
import { CK, CkBar, CkLegend, ckCount, mdOf } from "../parts/check.jsx";

/* チェックシート（講師・管理者・企業担当者・2026-12-22 モック lms-checksheet.html 第2案）。
   みんな：受講生 × 単元、「まだ」が多い項目、聞きたいこと（講師だけ）。名前でひとり。
   項目を作る：講師・管理者だけ（単元ごと。学習目標から入れる・Excel から取り込む） */

const WEAK = 0.4; // 「まだ」が 4 割以上

export default function StaffCheck({ role, say }) {
  const ro = role === "client";
  const sc = useStaffCourse();
  const courseId = sc.course?.courseId || "";
  const { list: roster, reload } = useRoster(courseId);
  const [st, setSt] = useState({ state: "loading" });
  const [key, setKey] = useState(0);
  const [tab, setTab] = useState("all");
  const [one, setOne] = useState("");
  useEffect(() => {
    if (!courseId) return undefined;
    let alive = true;
    setSt({ state: "loading" }); setOne("");
    apiGet(`/checksheet?courseId=${encodeURIComponent(courseId)}`).then(d => { if (alive) setSt({ state: "ready", d }); }).catch(() => { if (alive) setSt({ state: "error" }); });
    return () => { alive = false; };
  }, [courseId, key]);
  if (sc.state === "loading") return <div className="soon card">読み込み中</div>;
  if (sc.state === "error") return <Card><div className="empty"><b>コースを確認できません</b><Btn kind="ghost sm" onClick={sc.reload}>再読み込み</Btn></div></Card>;
  if (!sc.course) return <Card><div className="empty"><b>チェックシート</b><Chip>コースなし</Chip></div></Card>;
  if (st.state === "error" || roster === null) return <Card><div className="empty"><b>チェックシートを確認できません</b><Btn kind="ghost sm" onClick={() => { reload(); setKey(k => k + 1); }}>再読み込み</Btn></div></Card>;
  if (st.state === "loading" || roster === undefined) return <div className="soon card">読み込み中</div>;
  const d = st.d, canEdit = !ro && d.canEdit;
  const units = arr(d.units).filter(u => u.items.length);
  const people = roster;
  if (one) {
    const i = people.findIndex(p => p.id === one);
    if (i >= 0) return <OnePerson person={people[i]} units={units} ans={d.answers[one]} ro={ro} onBack={() => setOne("")} onStep={n => setOne(people[(i + n + people.length) % people.length].id)} />;
  }
  return (
    <div className="st">
      <div className="head"><div><div className="eyebrow eb-c">{sc.course.name}</div><h1 className="h1">チェックシート</h1></div>
        {canEdit && <span className="r"><span className="seg"><button type="button" aria-pressed={tab === "all"} onClick={() => setTab("all")}>みんな</button><button type="button" aria-pressed={tab === "cfg"} onClick={() => setTab("cfg")}>項目を作る</button></span></span>}
      </div>
      {tab === "cfg" && canEdit
        ? <ItemEditor key={d.updatedAt} courseId={courseId} course={sc.course} initial={d} say={say} onSaved={nd => setSt({ state: "ready", d: { ...d, ...nd } })} />
        : <Everyone units={units} people={people} answers={d.answers} ro={ro} course={sc.course} canEdit={canEdit} onOne={setOne} onCfg={() => setTab("cfg")} />}
    </div>
  );
}

function Everyone({ units, people, answers, ro, course, canEdit, onOne, onCfg }) {
  const [q, setQ] = useState(""); const [sort, setSort] = useState("kana"); const [ftab, setFtab] = useState("all");
  const rows = useMemo(() => people.map(p => {
    const a = answers[p.id]?.units || {};
    const per = units.map(u => (a[u.id]?.at ? ckCount(a[u.id].sc, u.items) : null));
    const tot = per.reduce((s, c) => (c ? { 1: s[1] + c[1], 2: s[2] + c[2], 3: s[3] + c[3], n: s.n + c.n } : s), { 1: 0, 2: 0, 3: 0, n: 0 });
    return { ...p, per, tot, rate: tot.n ? tot[3] / tot.n : null };
  }), [people, answers, units]);
  if (!units.length) return <Card><div className="empty"><b>まだ項目がありません</b>{canEdit ? <Btn kind="sm" onClick={onCfg}>項目を作る</Btn> : <Chip>講師が用意します</Chip>}</div></Card>;
  const did = rows.filter(r => r.tot.n);
  const allTot = did.reduce((s, r) => ({ 3: s[3] + r.tot[3], n: s.n + r.tot.n }), { 3: 0, n: 0 });
  const weak = units.flatMap(u => u.items.map(it => {
    const vs = people.map(p => answers[p.id]?.units?.[u.id]?.sc?.[it.id]).filter(v => v >= 1);
    return { u: u.title, t: it.t, id: `${u.id}:${it.id}`, n: vs.filter(v => v === 1).length, of: vs.length };
  })).filter(w => w.of > 0 && w.n > 0).sort((a, b) => b.n / b.of - a.n / a.of || b.n - a.n);
  const memos = ro ? [] : people.flatMap(p => units.map(u => { const x = answers[p.id]?.units?.[u.id]; return x?.memo ? { id: `${p.id}:${u.id}`, pid: p.id, name: p.name, u: u.title, memo: x.memo, at: x.at } : null; }).filter(Boolean)).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const low = r => r.rate != null && r.rate < 0.5;
  const nameKey = r => r.kana || r.name;
  const by = { kana: (a, b) => nameKey(a).localeCompare(nameKey(b), "ja"), low: (a, b) => (a.rate ?? 2) - (b.rate ?? 2), high: (a, b) => (b.rate ?? -1) - (a.rate ?? -1) }[sort];
  const list = rows.filter(r => (ftab === "all" || (ftab === "none" ? !r.tot.n : low(r))) && matchName(r.name, r.kana, q)).sort(by);
  const xlsx = () => saveXlsx(`チェックシート_${course.name}`, "チェックシート", [
    ["受講生", ...units.flatMap(u => u.items.map(it => `${u.title} ／ ${it.t}`))],
    ...rows.map(r => [r.name, ...units.flatMap(u => u.items.map(it => CK[answers[r.id]?.units?.[u.id]?.sc?.[it.id]] || ""))]),
  ]);
  return (
    <>
      <div className="ck-kp">
        <div className="card ck-k"><small>できる</small><b className="num">{allTot.n ? Math.round((allTot[3] / allTot.n) * 100) : "—"}<em>%</em></b><span>振り返った項目のうち</span></div>
        <div className="card ck-k"><small>振り返った人</small><b className="num">{did.length}<em> / {people.length}</em></b><span>どこかの単元を</span></div>
        <div className="card ck-k"><small>「まだ」が多い項目</small><b className="num">{weak.filter(w => w.n / w.of >= WEAK).length}</b><span>4 割以上が「まだ」</span></div>
      </div>
      <ListTool tabs={[["all", "すべて", rows.length], ["low", "できるが半分より少ない", rows.filter(low).length, "bad"], ["none", "まだ振り返っていない", rows.filter(r => !r.tot.n).length, "warn"]]} tab={ftab} onTab={setFtab} q={q} onQ={setQ}
        sorts={[["kana", "名前順"], ["low", "できるの少ない順"], ["high", "できるの多い順"]]} sort={sort} onSort={setSort} />
      <div className="ck-two">
        <Card className=""><div className="scroll"><table className="tbl ck-tbl"><thead><tr><th className="ck-sticky">受講生</th>{units.map((u, i) => <th key={u.id} className="c">{i + 1}. {u.title}</th>)}</tr></thead><tbody>
          {list.map(r => (
            <tr key={r.id}><td className="ck-sticky"><button type="button" className="ck-nm" onClick={() => onOne(r.id)}>{r.name}</button></td>
              {r.per.map((c, i) => <td key={units[i].id} className="c">{c ? <span className="ck-cell"><CkBar c={c} /><small className="num">{c[3]} / {units[i].items.length}</small></span> : <span className="ck-none">—</span>}</td>)}
            </tr>
          ))}
          {!list.length && <tr><td colSpan={units.length + 1}><Chip>該当なし</Chip></td></tr>}
        </tbody></table></div></Card>
        <div className="ck-side">
          <Card className="pad"><div className="ck-hd"><h2 className="h3">「まだ」が多い項目</h2><span className="r"><Btn kind="ghost sm" onClick={xlsx}>Excel で受け取る</Btn></span></div>
            {weak.length ? weak.slice(0, 8).map(w => <div key={w.id} className="ck-wi"><span>{w.t}<small>{w.u}</small></span><CkBar c={{ 1: w.n, 2: 0, 3: w.of - w.n }} /><span className="num">{w.n}人</span></div>) : <Chip>なし</Chip>}
          </Card>
          {!ro && <Card className="pad"><div className="ck-hd"><h2 className="h3">聞きたいこと</h2>{memos.length > 0 && <Chip>{memos.length}</Chip>}</div>
            {memos.length ? <div className="ck-vm">{memos.slice(0, 12).map(m => <button key={m.id} type="button" onClick={() => onOne(m.pid)}><small>{m.name} ・ {m.u} ・ {mdOf(m.at)}</small>{m.memo}</button>)}</div> : <Chip>なし</Chip>}
          </Card>}
        </div>
      </div>
    </>
  );
}

function OnePerson({ person, units, ans, ro, onBack, onStep }) {
  const a = ans?.units || {}, hist = ans?.hist || {};
  const did = units.filter(u => a[u.id]?.at);
  const tot = did.reduce((s, u) => { const c = ckCount(a[u.id].sc, u.items); return { 3: s[3] + c[3], n: s.n + c.n }; }, { 3: 0, n: 0 });
  const prevOf = u => arr(hist[u.id]).slice(-1)[0]?.sc || null;
  const up = did.reduce((s, u) => { const p = prevOf(u); return s + (p ? u.items.filter(it => (a[u.id].sc[it.id] || 0) > (p[it.id] || 0) && p[it.id]).length : 0); }, 0);
  const weak = did.flatMap(u => u.items.filter(it => a[u.id].sc[it.id] === 1).map(it => it.t));
  const memos = ro ? [] : did.filter(u => a[u.id].memo).map(u => ({ u: u.title, memo: a[u.id].memo, at: a[u.id].at }));
  return (
    <div className="st">
      <div className="cm-crumb"><button type="button" onClick={onBack}>チェックシート</button><span aria-hidden="true">›</span><span>{person.name}</span></div>
      <div className="head"><div><div className="eyebrow">チェックシート</div><h1 className="h1">{person.name}</h1></div>
        <span className="r"><span className="ck-pn"><button type="button" aria-label="前の人" onClick={() => onStep(-1)}>‹</button><button type="button" aria-label="次の人" onClick={() => onStep(1)}>›</button></span><CkLegend /></span></div>
      <div className="ck-kp">
        <div className="card ck-k"><small>できる</small><b className="num">{tot[3]}<em> / {tot.n}</em></b><span>振り返った項目</span></div>
        <div className="card ck-k"><small>前回から上がった</small><b className="num">{up}<em> 項目</em></b><span>前の振り返りと比べて</span></div>
        <div className="card ck-k"><small>まだ</small><b className="num">{weak.length}<em> 項目</em></b><span className="ck-ell">{weak.slice(0, 2).join("・") || "なし"}</span></div>
      </div>
      <div className="ck-top">
        <div className="ck-units">
          {units.map((u, i) => {
            const x = a[u.id], p = prevOf(u), c = x?.at ? ckCount(x.sc, u.items) : null;
            return (
              <Card key={u.id} className="pad">
                <div className="ck-hd"><Chip>単元 {i + 1}</Chip><h2 className="h3">{u.title}</h2><span className="r ck-hb">{c ? <CkBar c={c} /> : <Chip>まだ振り返っていない</Chip>}</span></div>
                {c && <div className="ck-oi">{u.items.map(it => { const v = x.sc[it.id], w = p?.[it.id]; return <div key={it.id}><i className={`ck-dot d${v || 0}`} /><span>{it.t}</span>{v && w && v !== w ? <small className={v > w ? "up" : "dn"}>{CK[w]} → {CK[v]}</small> : <small>{CK[v] || "—"}</small>}</div>; })}<small className="ck-at">{mdOf(x.at)}</small></div>}
              </Card>
            );
          })}
        </div>
        <aside className="ck-side">
          {!ro && <Card className="pad"><div className="ck-hd"><h2 className="h3">聞きたいこと</h2></div>{memos.length ? <div className="ck-vm">{memos.map(m => <div key={m.u}><small>{m.u} ・ {mdOf(m.at)}</small>{m.memo}</div>)}</div> : <Chip>なし</Chip>}</Card>}
          <Card className="pad"><div className="ck-hd"><h2 className="h3">これまで</h2></div>
            {did.length ? <div className="ck-hist">{did.flatMap(u => [...arr(hist[u.id]), { at: a[u.id].at, sc: a[u.id].sc }].map((h, j) => ({ u, h, j }))).sort((x, y) => String(x.h.at).localeCompare(String(y.h.at))).slice(-10).map(({ u, h, j }) => { const c = ckCount(h.sc, u.items); return <div key={`${u.id}${j}`}><span className="num">{mdOf(h.at)}</span><span className="ck-hu"><small>{u.title}</small><CkBar c={c} /></span><span className="num">{c[3]}/{u.items.length}</span></div>; })}</div> : <Chip>まだ</Chip>}
          </Card>
        </aside>
      </div>
    </div>
  );
}

let seq = 0;
const nid = () => `c${Date.now().toString(36)}${(seq++).toString(36)}`;
const norm = s => String(s ?? "").normalize("NFKC").replace(/\s+/g, "").toLowerCase();

function ItemEditor({ courseId, course, initial, say, onSaved }) {
  const allUnits = arr(initial.units);
  const [items, setItems] = useState(() => Object.fromEntries(allUnits.map(u => [u.id, u.items.map(x => ({ ...x }))])));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const file = useRef(null);
  const base = useMemo(() => JSON.stringify(Object.fromEntries(allUnits.map(u => [u.id, u.items]))), [allUnits]);
  const dirty = JSON.stringify(items) !== base;
  const set = (uid, list) => setItems(m => ({ ...m, [uid]: list }));
  const fromGoals = only => setItems(m => { const n = { ...m }; allUnits.forEach(u => { if ((!only || !arr(n[u.id]).length) && u.goals?.length) n[u.id] = [...arr(only ? [] : n[u.id]), ...u.goals.map(t => ({ id: nid(), t }))]; }); return n; });
  const emptyWithGoals = allUnits.filter(u => !arr(items[u.id]).length && u.goals?.length).length;
  const save = async () => {
    setBusy(true); setErr("");
    try {
      const clean = Object.fromEntries(Object.entries(items).map(([k, l]) => [k, arr(l).filter(x => x.t.trim()).map(x => ({ id: x.id, t: x.t.trim() }))]));
      const r = await apiPut("/checksheet/items", { courseId, items: clean, expectedUpdatedAt: initial.updatedAt || "" });
      onSaved({ units: arr(r.units), updatedAt: r.updatedAt || "" }); say?.("項目を保存しました");
    } catch (e) { setErr(e?.status === 409 || e?.code === "stale_update" ? "ほかの人が先に修正しました。読み直してください" : errText(e, "保存できませんでした")); }
    finally { setBusy(false); }
  };
  const template = () => saveXlsx("チェックシート_ひな形", "項目", [["単元", "項目"], ...allUnits.flatMap(u => (arr(items[u.id]).length ? items[u.id].map(x => [u.title, x.t]) : [[u.title, ""]]))]);
  const read = async f => {
    setErr("");
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" });
      const add = {}; let miss = 0;
      rows.slice(1).forEach(r => {
        const u = allUnits.find(x => norm(x.title) === norm(r[0])), t = String(r[1] || "").trim();
        if (!t) return;
        if (!u) { miss += 1; return; }
        (add[u.id] = add[u.id] || []).push(t);
      });
      if (!Object.keys(add).length) { setErr("取り込める行がありませんでした（1 列目に単元名、2 列目に項目）"); return; }
      setItems(m => { const n = { ...m }; Object.entries(add).forEach(([uid, ts]) => { const have = new Set(arr(n[uid]).map(x => norm(x.t))); n[uid] = [...arr(n[uid]), ...ts.filter(t => !have.has(norm(t))).map(t => ({ id: nid(), t }))]; }); return n; });
      say?.(miss ? `取り込みました（単元が見つからない ${miss} 行は飛ばしました）` : "取り込みました");
    } catch { setErr("Excel を読めませんでした"); }
  };
  if (!allUnits.length) return <Card><div className="empty"><b>カリキュラムに単元がありません</b><Chip>先にカリキュラムを作ってください</Chip></div></Card>;
  return (
    <>
      <div className="ck-bar">
        {emptyWithGoals > 0 && <Btn kind="ghost sm" onClick={() => fromGoals(true)}>学習目標から入れる（{emptyWithGoals} 単元）</Btn>}
        <Btn kind="ghost sm" onClick={() => file.current?.click()}>Excel から取り込む</Btn><Btn kind="ghost sm" onClick={template}>ひな形</Btn>
        <input ref={file} type="file" accept=".xlsx,.xls" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) read(f); }} />
        <span className="r"><Btn disabled={busy || !dirty} onClick={save}>{busy ? "保存しています" : "保存"}</Btn></span>
      </div>
      {err && <div className="lms-err" role="alert">{err}</div>}
      <div className="ck-ul">
        {allUnits.map((u, i) => {
          const list = arr(items[u.id]);
          return (
            <Card key={u.id} className="pad ck-ue">
              <div className="ck-hd"><Chip>単元 {i + 1}</Chip><h2 className="h3">{u.title}</h2><span className="r"><Chip>{list.length} 項目</Chip></span></div>
              {list.map((x, j) => (
                <div key={x.id} className="ck-er">
                  <span className="num">{j + 1}</span>
                  <input type="text" id={`ck-${u.id}-${x.id}`} maxLength={80} value={x.t} placeholder="例：フォームを作れる" aria-label={`${u.title} の項目 ${j + 1}`} onChange={e => set(u.id, list.map(y => (y.id === x.id ? { ...y, t: e.target.value } : y)))} />
                  <button type="button" aria-label="消す" onClick={() => set(u.id, list.filter(y => y.id !== x.id))}>×</button>
                </div>
              ))}
              <span className="row"><button type="button" className="ck-add" onClick={() => set(u.id, [...list, { id: nid(), t: "" }])}>＋ 項目を足す</button>{!list.length && u.goals?.length > 0 && <button type="button" className="ck-add" onClick={() => set(u.id, u.goals.map(t => ({ id: nid(), t })))}>学習目標から入れる</button>}</span>
            </Card>
          );
        })}
      </div>
      <p className="ck-note">{course.name} ・ 受講生が付けた振り返りは、項目を消すとその項目の分だけ出なくなります</p>
    </>
  );
}
