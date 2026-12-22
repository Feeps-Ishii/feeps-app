import React, { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { apiDelete, apiGet, apiPost, apiPut } from "../../../api.js";
import { setActiveCourseId } from "../../../utils/common/courseContext.js";
import { todayStr } from "../../training/useTraining.js";
import { Btn, Card, Chip, ListTool, Modal, matchName } from "../parts/ui.jsx";
import { arr, errText, md, useRoster } from "../staff/common.js";
import { normalizeCurriculumSections } from "../../training/TrainingComponents.jsx";
import StaffPeople from "../staff/People.jsx";
import StaffCheck from "../staff/Check.jsx";
import CompanyPick, { courseCos, cosLabel } from "../parts/CompanyPick.jsx";
import InstructorCurriculum from "../instructor/Curriculum.jsx";
import InstructorPractice from "../instructor/Practice.jsx";
import InstructorSetting from "../instructor/Setting.jsx";
import StaffTests from "../staff/Tests.jsx";
import { madeBox } from "./Companies.jsx";
import CourseCreate from "./CourseCreate.jsx";
import { COL, dayOf, setupOf, stateOf } from "./Home.jsx";

const RosterImport = lazy(() => import("../../console/RosterImport.jsx"));

/* 管理者のコース一覧とコースの管理（モック courseA・cadmS2）：状態で絞る・探す・並べ替え。押すと準備の一覧、設定、名簿、講師に渡す。
   企業のひも付けは companyIds（複数・2026-12-22。companyId は 1 社目）。作るのは名前と期間だけで、中身はカリキュラムの画面から */

// コースの中身の数（概要の札と左のメニュー）。null は取れなかった
function useCourseCounts(courseId) {
  const [n, setN] = useState({ units: undefined, tests: undefined, testsOpen: undefined, prac: undefined, pracOpen: undefined });
  useEffect(() => {
    let alive = true;
    const id = encodeURIComponent(courseId);
    const put = patch => { if (alive) setN(s => ({ ...s, ...patch })); };
    apiGet(`/courses/${id}/curriculum`).then(d => put({ units: normalizeCurriculumSections(d).length })).catch(() => put({ units: null }));
    apiGet(`/tests?courseId=${id}`).then(l => { const t = arr(l).filter(x => x.status !== "archived"); put({ tests: t.length, testsOpen: t.filter(x => x.status === "published").length }); }).catch(() => put({ tests: null }));
    apiGet(`/practice?courseId=${id}`).then(r => { const t = arr(r?.items); put({ prac: t.length, pracOpen: t.filter(x => x.status === "published").length }); }).catch(() => put({ prac: null }));
    return () => { alive = false; };
  }, [courseId]);
  return n;
}

const cnt = v => (v === undefined ? "…" : v === null ? "—" : v);

// 管理者のコースの管理（モック lms-course-manage.html 案B）：コースの頭＋左のメニュー（概要・カリキュラム・テスト・練習問題・チェックシート・受講生・設定）
function Manage({ c, i, companies, users, go, say, onBack, onCopy, reload, initialRoster, rosterOpen, warn }) {
  const today = todayStr();
  const [view, setView] = useState("top");
  const [cfgTab, setCfgTab] = useState("base");
  const [menu, setMenu] = useState(false);
  const [roster, setRoster] = useState(!!initialRoster || !!rosterOpen);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [del, setDel] = useState(false);
  const n = useCourseCounts(c.courseId);
  const { list: people } = useRoster(c.courseId);
  const su = setupOf(c), done = su.filter(x => x[1]).length, st0 = stateOf(c, today), dd = st0 === "研修中" ? dayOf(c, today) : null;
  const live = st0 === "研修中" || st0 === "終わった";
  const cos = courseCos(c), coNames = cos.map(id => companies.find(x => x.companyId === id)?.name).filter(Boolean), co = coNames.length > 0;
  const nameOf = id => users.find(u => u.userId === id)?.name || "名前未設定";
  const update = async patch => {
    setBusy(true); setErr("");
    try { await apiPut(`/courses/${encodeURIComponent(c.courseId)}`, { name: c.name, type: c.kind || "shinjin", memo: c.memo || "", ...patch }); await reload(); return true; }
    catch (e) { setErr(errText(e, "保存できませんでした")); return false; } finally { setBusy(false); }
  };
  const open = (k, sub) => { if (sub) setCfgTab(sub); setView(k); setMenu(false); window.scrollTo?.(0, 0); };
  const inner = k => { if (k === "test" || k === "prac" || k === "cur") open(k); else if (k === "doc") go("cdoc"); else go(k); };
  const miss = su.length - done;
  const nav = [["top", "概要", miss > 0 && !live ? <span className="cm-al num">{miss}</span> : null], ["cur", "カリキュラム", cnt(n.units)], ["test", "テスト", cnt(n.tests)], ["prac", "練習問題", cnt(n.prac)], ["chk", "チェックシート", null], ["ppl", "受講生", c.traineeCount ?? "—"], ["cfg", "設定", null]];

  const head = (
    <>
      <div className="cm-crumb"><button type="button" onClick={onBack}>コース一覧</button><span aria-hidden="true">›</span><span>{c.name}</span></div>
      <section className="card cm-head" aria-label="コース">
        <span className="cm-av" style={{ "--cc": COL[i % COL.length] }} aria-hidden="true">{c.name.slice(0, 1)}</span>
        <div className="cm-ht">
          <h1>{c.name}</h1>
          <div className="cm-meta">
            <Chip tone={st0 === "研修中" ? "ok" : st0 === "下書き" ? "warn" : st0 === "これから" ? "blue" : ""}>{st0}</Chip>
            <span>{coNames.join(" ・ ") || "企業 未定"}</span><i aria-hidden="true">|</i>
            <span className="num">{c.startDate ? `${md(c.startDate)}〜${md(c.endDate)}` : "期間 未定"}</span>
            {dd && <><i aria-hidden="true">|</i><span className="cm-day"><span className="num">Day {dd[0]} / {dd[1]}</span><span className="bar10"><i style={{ "--w": `${Math.round(dd[0] / dd[1] * 100)}%` }} /></span></span></>}
          </div>
        </div>
        <div className="cm-acts">
          <Btn kind="ghost sm" onClick={onBack}>コース一覧へ</Btn>
          <Btn kind="ghost sm" className="btn ghost sm cm-dots" aria-label="ほかの操作" aria-expanded={menu} onClick={() => setMenu(m => !m)}>⋯</Btn>
          {menu && <div className="cm-menu" role="menu">
            <button type="button" role="menuitem" onClick={() => { setMenu(false); onCopy(); }}>コピーして新しいコースを作る</button>
            <button type="button" role="menuitem" className="del" onClick={() => { setMenu(false); setDel(true); }}>コースを消す</button>
          </div>}
        </div>
      </section>
    </>
  );

  const prep = live ? (
    <Card className="pad cm-pdone">
      <span className="cm-st ok" aria-hidden="true">✓</span><b>準備</b><span className="num">{done} / {su.length}</span>
      <span className="cm-pl">{su.map(([t, ok]) => <span key={t}>{t} <b>{!ok ? "まだ" : t === "講師" ? arr(c.instructorIds).map(nameOf).join("・") : t === "受講生" ? `${c.traineeCount} 人` : t === "研修の期間" ? `${md(c.startDate)}〜${md(c.endDate)}` : c.standardClockIn}</b></span>)}</span>
    </Card>
  ) : (
    <Card className="pad">
      <div className="head"><h2 className="h2">準備</h2><span className="cs-n num">{done} / {su.length}</span><span className="cm-steps" aria-hidden="true">{su.map(([t, ok]) => <i key={t} className={ok ? "on" : ""} />)}</span></div>
      <div className="cm-prep">
        <div className="cm-pr"><span className={`cm-st ${co ? "ok" : "warn"}`} aria-hidden="true">{co ? "✓" : "!"}</span><span className="k">企業</span><span className="v"><CompanyPick companies={companies} value={cos} onChange={ids => { if (!busy) update({ companyIds: ids }); }} /></span><span /></div>
        {su.map(([t, ok]) => {
          const v = t === "講師" ? arr(c.instructorIds).map(nameOf).join("・") : t === "受講生" ? `${c.traineeCount ?? "?"} 人` : t === "研修の期間" ? `${md(c.startDate)}〜${md(c.endDate)}` : c.standardClockIn;
          const go1 = t === "受講生" ? () => setRoster(true) : () => open("cfg", t === "講師" ? "who" : "base");
          return <div key={t} className="cm-pr"><span className={`cm-st ${ok ? "ok" : t === "講師" ? "bad" : "warn"}`} aria-hidden="true">{ok ? "✓" : "!"}</span><span className="k">{t}</span><span className={`v${ok ? "" : " none"}`}>{ok ? v : "まだ"}</span><Btn kind={ok ? "ghost sm" : "sm"} onClick={go1}>{ok ? "変える" : t === "受講生" ? "名簿で登録" : "決める"}</Btn></div>;
        })}
      </div>
      <div className="cm-hand">{c.handedAt ? <Chip tone="ok">講師に渡しました</Chip> : <>{miss > 0 && <small>あと {miss} 件</small>}<Btn kind="sm" disabled={busy || miss > 0} onClick={async () => { if (await update({ handedAt: new Date().toISOString() })) say?.("講師に渡しました"); }}>講師に渡す</Btn></>}</div>
    </Card>
  );

  const tile = (cls, k, t, v, unit, sub) => (
    <button type="button" className={`cm-tile ${cls}`} onClick={() => open(k)}>
      <span className="t">{t}<span aria-hidden="true">›</span></span>
      <span className="big num">{cnt(v)}<small>{unit}</small></span>
      <span className="s">{v === null ? <Chip tone="bad">確認できません</Chip> : sub}</span>
    </button>
  );
  const tiles = (
    <div className="cm-tiles">
      {tile("c-cur", "cur", "カリキュラム", n.units, "単元", dd ? `Day ${dd[0]}` : "")}
      {tile("c-tst", "test", "テスト", n.tests, "件", n.testsOpen != null ? `公開 ${n.testsOpen}` : "")}
      {tile("c-rep", "prac", "練習問題", n.prac, "件", n.pracOpen != null ? `公開 ${n.pracOpen}` : "")}
    </div>
  );
  const row = (name, sub, key) => <div key={key} className="cm-pp"><span className="cm-pa" aria-hidden="true">{name.slice(0, 1)}</span><span><b>{name}</b>{sub && <small>{sub}</small>}</span></div>;
  const staff = (
    <Card className="pad">
      <div className="head"><h2 className="h2">担当</h2><span className="r"><Btn kind="ghost sm" onClick={() => open("cfg", "who")}>変える</Btn></span></div>
      <div className="cm-role">講師</div>
      {arr(c.instructorIds).length ? arr(c.instructorIds).map(id => row(nameOf(id), "", id)) : <div className="cm-empty">まだ<Btn kind="sm" onClick={() => open("cfg", "who")}>決める</Btn></div>}
      <div className="cm-role">コース担当者</div>
      {arr(c.managerIds).length ? arr(c.managerIds).map(id => row(nameOf(id), "", id)) : <div className="cm-none">なし</div>}
    </Card>
  );
  const trainees = (
    <Card className="pad">
      <div className="head"><h2 className="h2">受講生</h2><span className="cs-n num">{people ? people.length : c.traineeCount ?? "—"} 人</span><span className="r">{people?.length > 0 && <Btn kind="ghost sm" onClick={() => setRoster(true)}>名簿で足す</Btn>}</span></div>
      {people === undefined ? <div className="soon">読み込み中</div> : people === null ? <Chip tone="bad">確認できません</Chip> : people.length ? <>
        {people.slice(0, 5).map(p => row(p.name, p.kana, p.id))}
        <div className="cm-more">{people.length > 5 && <small>ほか {people.length - 5} 人</small>}<Btn kind="ghost sm" onClick={() => open("ppl")}>全員を見る</Btn></div>
      </> : <div className="cm-empty">まだ<Btn kind="sm" onClick={() => setRoster(true)}>名簿で登録</Btn></div>}
    </Card>
  );

  const body = {
    top: live ? <>{tiles}<div className="cm-two">{staff}{trainees}</div>{prep}</> : <>{prep}{tiles}<div className="cm-two">{staff}{trainees}</div></>,
    cur: <InstructorCurriculum key={c.courseId} role="instructor" go={inner} say={say} />,
    test: <StaffTests key={c.courseId} role="instructor" go={inner} say={say} />,
    prac: <InstructorPractice key={c.courseId} say={say} />,
    chk: <StaffCheck key={c.courseId} role="admin" say={say} />,
    ppl: <StaffPeople key={c.courseId} role="admin" go={go} say={say} />,
    cfg: <>
      <InstructorSetting key={`${c.courseId}-${cfgTab}`} role="admin" initialTab={cfgTab} say={say} />
      <div className="cm-danger"><b>コースを消す</b><Btn kind="sm" onClick={() => setDel(true)}>消す</Btn></div>
    </>,
  }[view];

  return (
    <div className="st cm" onClick={e => { if (menu && !e.target.closest(".cm-acts")) setMenu(false); }}>
      {head}
      {(warn || []).map(w => <div key={w} className="lms-err" role="alert">{w}</div>)}
      {err && <div className="lms-err" role="alert">{err}</div>}
      <div className="cm-side">
        <nav className="card cm-nav" aria-label="コースの中">
          {nav.map(([k, t, b]) => <button key={k} type="button" aria-current={view === k} onClick={() => { open(k); if (k === "top") reload(); }}><span>{t}</span>{b != null && (typeof b === "object" ? b : <span className="cm-n num">{b}</span>)}</button>)}
        </nav>
        <div className="st cm-main">{body}</div>
      </div>
      {roster && <Suspense fallback={null}><div className="lms-legacy"><RosterImport course={{ ...c, id: c.courseId }} initialRows={initialRoster} onClose={() => setRoster(false)} onDone={() => { setRoster(false); reload(); }} /></div></Suspense>}
      {del && <Modal title="コースを消す" width={420} onClose={() => setDel(false)} footer={<><Btn kind="ghost" onClick={() => setDel(false)}>やめる</Btn><Btn disabled={busy} onClick={async () => { setBusy(true); try { await apiDelete(`/courses/${encodeURIComponent(c.courseId)}`); say?.("コースを消しました"); setDel(false); onBack(); reload(); } catch (e) { setErr(errText(e, "消せませんでした")); setDel(false); } finally { setBusy(false); } }}>消す</Btn></>}><b>{c.name}</b></Modal>}
    </div>
  );
}

export default function AdminCourses({ go, say }) {
  const today = todayStr();
  const [st, setSt] = useState({ state: "loading", courses: [] });
  const [companies, setCompanies] = useState([]);
  const [open, setOpen] = useState(() => { try { const v = sessionStorage.getItem("lms.courseOpen"); sessionStorage.removeItem("lms.courseOpen"); return v || ""; } catch { return ""; } });
  const [creating, setCreating] = useState(false);
  const [made, setMade] = useState(() => { const v = madeBox.v; madeBox.v = null; return v; });
  const [sel, setSel] = useState(""); const [copyFrom, setCopyFrom] = useState(""); const [rosterOpen, setRosterOpen] = useState(false); const [users, setUsers] = useState([]);
  const [tab, setTab] = useState(() => { try { const v = sessionStorage.getItem("lms.courseTab"); sessionStorage.removeItem("lms.courseTab"); return v || "all"; } catch { return "all"; } }); const [q, setQ] = useState(""); const [sort, setSort] = useState("issue");
  const load = useCallback(() => apiGet("/admin/course-overview").then(r => setSt({ state: "ready", courses: arr(r?.courses) })).catch(() => setSt({ state: "error", courses: [] })), []);
  useEffect(() => { load(); apiGet("/companies").then(l => setCompanies(arr(l))).catch(() => setCompanies([])); apiGet("/admin/users").then(l => setUsers(arr(l))).catch(() => setUsers([])); }, [load]);
  if (st.state === "loading") return <div className="soon card">読み込み中</div>;
  if (st.state === "error") return <Card><div className="empty"><b>コースを確認できません</b><Btn kind="ghost sm" onClick={load}>再読み込み</Btn></div></Card>;
  const cur = st.courses.find(c => c.courseId === open);
  if (cur) return <Manage key={cur.courseId} initialRoster={made?.roster} rosterOpen={rosterOpen} warn={made?.warn} c={cur} i={st.courses.indexOf(cur)} companies={companies} users={users} go={go} say={say} onBack={() => { setOpen(""); setRosterOpen(false); }} onCopy={() => { setCopyFrom(cur.courseId); setOpen(""); setRosterOpen(false); setCreating(true); }} reload={load} />;
  const coName = c => courseCos(c).map(id => companies.find(x => x.companyId === id)?.name || "").join(" ");
  const kinds = ["研修中", "これから", "下書き", "終わった"];
  const issues = c => setupOf(c).filter(x => !x[1]).length;
  const rows = st.courses.map((c, i) => ({ c, i, s: stateOf(c, today) }));
  const by = { issue: (a, b) => issues(b.c) - issues(a.c), start: (a, b) => String(a.c.startDate || "9").localeCompare(String(b.c.startDate || "9")), ppl: (a, b) => (b.c.traineeCount || 0) - (a.c.traineeCount || 0), name: (a, b) => a.c.name.localeCompare(b.c.name, "ja") }[sort];
  const list = rows.filter(r => (tab === "all" ? r.s !== "終わった" : r.s === tab) && (matchName(r.c.name, "", q) || coName(r.c).includes(q.trim()))).sort(by);
  const pick = (c, withRoster) => { setActiveCourseId(c.courseId); setRosterOpen(!!withRoster); setOpen(c.courseId); };
  const nameOf = id => users.find(u => u.userId === id)?.name || "";
  const names = ids => arr(ids).map(nameOf).filter(Boolean).join("・");
  const sc = st.courses.find(c => c.courseId === sel);
  return (
    <div className="st">
      <div className="head"><div><div className="eyebrow">{st.courses.length} コース</div><h1 className="h1">コース一覧</h1></div><span className="r"><Btn kind="ghost sm" disabled={!sc} onClick={() => { setCopyFrom(sc.courseId); setCreating(true); setSel(""); }}>{sc ? `「${sc.name}」をコピーして作る` : "コピーして作る"}</Btn><Btn kind="sm" onClick={() => { setCopyFrom(""); setCreating(true); }}>コースを作る</Btn></span></div>
      <ListTool tabs={[["all", "今のコース", rows.filter(r => r.s !== "終わった").length], ...kinds.map(k => [k, k, rows.filter(r => r.s === k).length])]} tab={tab} onTab={setTab} q={q} onQ={setQ} placeholder="コース・企業で探す" sorts={[["issue", "気になるところの多い順"], ["start", "始まりの早い順"], ["ppl", "受講生の多い順"], ["name", "名前順"]]} sort={sort} onSort={setSort} />
      <Card className=""><div className="scroll"><table className="tbl"><thead><tr><th><span className="lms-sr">コピー元のコースを選ぶ</span></th><th>コース</th><th>期間</th><th>受講生</th><th>講師</th><th>コース担当者</th><th>状態</th></tr></thead><tbody>
        {list.map(({ c, i, s }) => {
          const dd = s === "研修中" ? dayOf(c, today) : null, n = issues(c), on = sel === c.courseId, over = s === "終わった";
          return (
            <tr key={c.courseId} className={`crow${over ? " stopped" : ""}${on ? " pinr" : ""}`} onClick={e => { if (!e.target.closest("button, a, input, select, label")) pick(c); }}>
              <td><button type="button" className={`pinc${on ? " on" : ""}`} aria-pressed={on} aria-label={`${c.name} をコピー元に選ぶ`} onClick={() => setSel(on ? "" : c.courseId)}>{on ? "✓" : ""}</button></td>
              <td><span className="ua-n"><span className="co-av cc-av" style={{ "--cc": COL[i % COL.length] }}>{c.name.slice(0, 1)}</span><span><b className="adcn">{c.name}</b>{n > 0 && !over && <span className={`act-al${arr(c.instructorIds).length ? " warn" : ""} sm`}> !<b>{n}</b></span>}<small className="adsm">{cosLabel(courseCos(c), companies)}</small></span></span></td>
              <td><span className="num">{c.startDate ? `${md(c.startDate)}〜${md(c.endDate)}` : "未定"}</span>{dd && <span className="adpg"><span className="bar10"><i style={{ "--w": `${Math.round(dd[0] / dd[1] * 100)}%` }} /></span><small className="num">{dd[0]} / {dd[1]} 日</small></span>}</td>
              <td>{c.traineeCount ? <span className="num">{c.traineeCount} 人</span> : over ? "—" : c.traineeCount == null ? <Chip tone="bad">確認できません</Chip> : <Btn kind="ghost sm" onClick={() => pick(c, true)}>名簿で登録</Btn>}</td>
              <td>{arr(c.instructorIds).length ? (names(c.instructorIds) || `${c.instructorIds.length} 人`) : <button type="button" className="chip bad" onClick={() => pick(c)}>未設定</button>}</td>
              <td>{arr(c.managerIds).length ? (names(c.managerIds) || `${c.managerIds.length} 人`) : over ? "—" : <button type="button" className="chip warn" onClick={() => pick(c)}>未設定</button>}</td>
              <td><Chip tone={s === "研修中" ? "ok" : s === "下書き" ? "warn" : s === "これから" ? "blue" : ""}>{s}</Chip></td>
            </tr>
          );
        })}
        {!list.length && <tr><td colSpan={7}><Chip>なし</Chip></td></tr>}
      </tbody></table></div></Card>
      {creating && <CourseCreate companies={companies} courses={st.courses} copyFrom={copyFrom} onClose={() => setCreating(false)} onDone={(id, r) => { setCreating(false); setMade(r); load().then(() => { if (id) { setActiveCourseId(id); setOpen(id); } }); say?.("コースを下書きで作りました"); }} />}
    </div>
  );
}
