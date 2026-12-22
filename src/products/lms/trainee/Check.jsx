import React, { useEffect, useMemo, useState } from "react";
import { apiGet, apiPut } from "../../../api.js";
import { getActiveCourseId, setActiveCourseId } from "../../../utils/common/courseContext.js";
import { todayStr } from "../../training/useTraining.js";
import { Btn, Card, Chip } from "../parts/ui.jsx";
import { arr, errText } from "../staff/common.js";
import { CK, CkBar, CkLegend, ckCount, mdOf, unitWhen } from "../parts/check.jsx";

/* チェックシート（受講生・2026-12-22 モック lms-checksheet.html 第2案）。
   単元ごとに「できる・だいたい・まだ」で自分を振り返る。前の日に付けた分は「これまで」に残る */

export default function TraineeCheck({ say }) {
  const today = todayStr();
  const [st, setSt] = useState({ state: "loading" });
  const [key, setKey] = useState(0);
  const [open, setOpen] = useState("");
  useEffect(() => {
    let alive = true;
    setSt({ state: "loading" });
    apiGet("/me/courses").then(async list => {
      const cs = arr(list), c = cs.find(x => x.courseId === getActiveCourseId()) || cs[0];
      if (!c) { if (alive) setSt({ state: "none" }); return; }
      setActiveCourseId(c.courseId);
      const d = await apiGet(`/checksheet?courseId=${encodeURIComponent(c.courseId)}`);
      if (alive) setSt({ state: "ready", courseId: c.courseId, units: arr(d?.units), mine: d?.mine || {}, hist: d?.hist || {} });
    }).catch(() => { if (alive) setSt({ state: "error" }); });
    return () => { alive = false; };
  }, [key]);

  if (st.state === "loading") return <div className="soon card">読み込み中</div>;
  if (st.state === "error") return <Card><div className="empty"><b>チェックシートを確認できません</b><Btn kind="ghost sm" onClick={() => setKey(k => k + 1)}>再読み込み</Btn></div></Card>;
  if (st.state === "none") return <Card><div className="empty"><b>チェックシート</b><Chip>コースなし</Chip></div></Card>;
  const units = st.units.filter(u => u.items.length);
  const cur = units.find(u => u.id === open);
  if (cur) return <UnitCheck key={cur.id} unit={cur} no={st.units.indexOf(cur) + 1} courseId={st.courseId} mine={st.mine[cur.id]} hist={arr(st.hist[cur.id])} say={say} onBack={() => setOpen("")} onSaved={(mine, hist) => setSt(s => ({ ...s, mine, hist }))} />;
  return <UnitList units={st.units} mine={st.mine} today={today} onOpen={setOpen} />;
}

function UnitList({ units, mine, today, onOpen }) {
  const withItems = units.filter(u => u.items.length);
  const all = withItems.reduce((a, u) => { const c = ckCount(mine[u.id]?.sc, u.items); return { 1: a[1] + c[1], 2: a[2] + c[2], 3: a[3] + c[3], n: a.n + c.n }; }, { 1: 0, 2: 0, 3: 0, n: 0 });
  const weak = withItems.flatMap(u => u.items.filter(it => mine[u.id]?.sc?.[it.id] === 1).map(it => ({ u: u.title, t: it.t, id: `${u.id}:${it.id}` })));
  return (
    <div className="st">
      <div className="head"><div><div className="eyebrow">研修</div><h1 className="h1">チェックシート</h1></div><span className="r"><CkLegend /></span></div>
      {!withItems.length ? <Card><div className="empty"><b>まだ項目がありません</b><Chip>講師が用意します</Chip></div></Card> : (
        <div className="ck-top">
          <div className="ck-units">
            {units.map((u, i) => {
              const w = unitWhen(u, today), c = ckCount(mine[u.id]?.sc, u.items), can = u.items.length > 0 && (w !== "soon" || c.n > 0);
              return (
                <button key={u.id} type="button" className={`ck-un${w === "now" ? " now" : ""}`} disabled={!can} onClick={() => onOpen(u.id)}>
                  <span className="no num">{i + 1}</span>
                  <span><b>{u.title}</b><small>{u.items.length ? `${u.items.length} 項目` : "項目なし"}{w === "now" ? " ・ 学習中" : ""}</small></span>
                  <span className="bw">{c.n ? <CkBar c={c} /> : <Chip>{!u.items.length ? "項目なし" : w === "soon" ? "まだ先" : "振り返る"}</Chip>}</span>
                  <span className="go" aria-hidden="true">›</span>
                </button>
              );
            })}
          </div>
          <aside className="ck-side">
            <Card className="pad"><div className="eyebrow">できる</div><div className="row ck-bigrow"><span className="ck-big num">{all[3]}</span><span className="num ck-of">/ {all.n} 項目</span></div>{all.n > 0 && <CkBar c={all} />}</Card>
            <Card className="pad">
              <div className="ck-hd"><h2 className="h3">まだの項目</h2>{weak.length > 0 && <Chip tone="bad">{weak.length}</Chip>}</div>
              {weak.length ? <div className="ck-weak">{weak.map(x => <div key={x.id}><i className="ck-dot d1" /><span>{x.t}<small>{x.u}</small></span></div>)}</div> : <Chip>なし</Chip>}
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
}

function UnitCheck({ unit, no, courseId, mine, hist, say, onBack, onSaved }) {
  const [sc, setSc] = useState(() => ({ ...(mine?.sc || {}) }));
  const [memo, setMemo] = useState(mine?.memo || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const last = hist[hist.length - 1];
  const dirty = JSON.stringify(sc) !== JSON.stringify(mine?.sc || {}) || memo !== (mine?.memo || "");
  const rows = useMemo(() => [...hist, ...(mine?.at ? [{ at: mine.at, sc: mine.sc }] : [])].slice(-8), [hist, mine]);
  const save = async () => {
    setBusy(true); setErr("");
    try { const r = await apiPut("/checksheet/me", { courseId, unitId: unit.id, sc, memo }); onSaved(r.mine || {}, r.hist || {}); say?.("保存しました"); }
    catch (e) { setErr(errText(e, "保存できませんでした")); }
    finally { setBusy(false); }
  };
  return (
    <div className="st">
      <div className="cm-crumb"><button type="button" onClick={onBack}>チェックシート</button><span aria-hidden="true">›</span><span>{unit.title}</span></div>
      <div className="head"><div><div className="eyebrow">単元 {no}</div><h1 className="h1">{unit.title}</h1></div><span className="r"><CkLegend /></span></div>
      <div className="ck-top">
        <Card className="pad">
          {unit.items.map(it => {
            const v = sc[it.id] || 0, w = last?.sc?.[it.id];
            return (
              <div key={it.id} className="ck-it">
                <span><b>{it.t}</b>{w && w !== v && <small>前回 {CK[w]}</small>}</span>
                <span className="ck-pick" role="group" aria-label={it.t}>
                  {[3, 2, 1].map(n => <button key={n} type="button" className={`p${n}`} aria-pressed={v === n} onClick={() => setSc(s => ({ ...s, [it.id]: n }))}><i className={`ck-dot d${n}`} />{CK[n]}</button>)}
                </span>
              </div>
            );
          })}
          <label className="field ck-memo">わからないところ・聞きたいこと<textarea rows={3} maxLength={1000} value={memo} onChange={e => setMemo(e.target.value)} /></label>
          {err && <div className="lms-err" role="alert">{err}</div>}
          <div className="ck-foot"><small>講師にも見えます</small><Btn disabled={busy || !dirty} onClick={save}>{busy ? "保存しています" : "保存"}</Btn></div>
        </Card>
        <aside className="ck-side">
          <Card className="pad">
            <div className="ck-hd"><h2 className="h3">これまで</h2></div>
            {rows.length ? <div className="ck-hist">{rows.map((h, i) => { const c = ckCount(h.sc, unit.items); return <div key={`${h.at}${i}`}><span className="num">{mdOf(h.at)}</span><CkBar c={c} /><span className="num">{c[3]}/{unit.items.length}</span></div>; })}</div> : <Chip>まだ</Chip>}
          </Card>
        </aside>
      </div>
    </div>
  );
}
