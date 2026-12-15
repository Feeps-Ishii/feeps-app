import React, { useMemo, useState } from "react";
import { testIdOf } from "../../training/useTraining.js";
import { Btn, Card, Chip } from "../parts/ui.jsx";
import { PASS, attemptsOf, avgOf, bestOf, firstOf } from "../parts/attempts.js";
import { arr, saveXlsx } from "./common.js";

/* テストの集計（講師・運営、モック lms-test-results.html）：個人別（受講生 × テスト）と単元別。
   点は「初回」と「最高」を並べる（ユーザー決定 2026-12-15）。合否・合格率は最高で見る */

const Pt = ({ v }) => (v == null ? "—" : <span className={`tr-pt${v < PASS ? " ng" : ""}`}>{v}</span>);

export default function TestSummary({ course, tests, sections, res, roster }) {
  const [view, setView] = useState("ppl");
  const [sort, setSort] = useState("name");
  // 単元の順にテストを並べる。単元につながっていないものは「コース全体」
  const groups = useMemo(() => {
    const inSec = new Set(sections.map(s => s.id));
    const g = sections.map((s, i) => ({ k: s.id, no: i + 1, title: s.title, tests: tests.filter(t => t.sectionId === s.id) }));
    const whole = tests.filter(t => !inSec.has(t.sectionId));
    if (whole.length) g.push({ k: "_", no: null, title: "コース全体", tests: whole });
    return g.filter(x => x.tests.length);
  }, [tests, sections]);
  const cols = groups.flatMap(g => g.tests);
  const rowOf = (pid, t) => arr(res[testIdOf(t)]).find(r => r.traineeId === pid) || null;
  const unknown = cols.some(t => res[testIdOf(t)] === null);
  const loading = cols.some(t => res[testIdOf(t)] === undefined);
  const people = useMemo(() => arr(roster).map(p => {
    const cells = cols.map(t => rowOf(p.id, t));
    const first = cells.map(r => (r ? firstOf(r) : null)), best = cells.map(r => (r ? bestOf(r) : null));
    return { ...p, cells, first, best, avgF: avgOf(first), avgB: avgOf(best), ng: best.filter(v => v != null && v < PASS).length, re: cells.filter(r => attemptsOf(r).length > 1).length };
  }), [roster, cols, res]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!cols.length) return <Card className="pad"><Chip>テストなし</Chip></Card>;
  if (roster === null) return <Card className="pad"><Chip tone="bad">受講生を確認できません</Chip></Card>;
  if (loading || roster === undefined) return <div className="soon card">読み込み中</div>;

  const sorted = [...people].sort({
    name: (a, b) => String(a.kana || a.name).localeCompare(String(b.kana || b.name), "ja"),
    lowF: (a, b) => (a.avgF ?? 999) - (b.avgF ?? 999),
    lowB: (a, b) => (a.avgB ?? 999) - (b.avgB ?? 999),
    ng: (a, b) => b.ng - a.ng,
  }[sort]);

  const units = groups.map(g => {
    const rs = people.flatMap(p => g.tests.map(t => rowOf(p.id, t)).filter(Boolean));
    const f = avgOf(rs.map(firstOf)), b = avgOf(rs.map(bestOf)), bs = rs.map(bestOf).filter(v => v != null);
    return { ...g, took: people.filter(p => g.tests.some(t => rowOf(p.id, t))).length, f, b, pass: bs.length ? Math.round(bs.filter(v => v >= PASS).length / bs.length * 100) : null, re: rs.filter(r => attemptsOf(r).length > 1).length };
  });

  const xlsx = () => {
    if (view === "ppl") {
      saveXlsx(`テストの集計_${course?.name || ""}`, "個人別", [
        ["受講生", ...cols.flatMap(t => [`${t.title}（初回）`, `${t.title}（最高）`]), "初回の平均", "最高の平均", "不合格", "受け直し"],
        ...sorted.map(p => [p.name, ...p.cells.flatMap((_, i) => [p.first[i] ?? "", p.best[i] ?? ""]), p.avgF ?? "", p.avgB ?? "", p.ng, p.re]),
      ]);
    } else {
      saveXlsx(`テストの集計_${course?.name || ""}`, "単元別", [
        ["単元", "テスト", "受けた", "初回の平均", "最高の平均", "合格率（%）", "受け直し"],
        ...units.map(u => [u.no ? `単元 ${u.no} ${u.title}` : u.title, u.tests.length, `${u.took} / ${people.length}`, u.f ?? "", u.b ?? "", u.pass ?? "", u.re]),
      ]);
    }
  };

  return (
    <div className="st">
      <div className="row">
        <span className="seg"><button type="button" aria-pressed={view === "ppl"} onClick={() => setView("ppl")}>個人別</button><button type="button" aria-pressed={view === "unit"} onClick={() => setView("unit")}>単元別</button></span>
        <Chip>初回 / 最高</Chip><Chip>合格 {PASS} 点（最高で判断）</Chip>
        <span style={{ marginLeft: "auto" }} />
        <Btn kind="ghost sm" onClick={xlsx}>Excel で受け取る</Btn>
      </div>
      {unknown && <div className="lms-err" role="alert">結果を確認できないテストがあります</div>}
      {view === "ppl" ? (
        <>
          <div className="row"><span className="seg">{[["name", "名前順"], ["lowF", "初回の平均の低い順"], ["lowB", "最高の平均の低い順"], ["ng", "不合格の多い順"]].map(([k, t]) => <button key={k} type="button" aria-pressed={sort === k} onClick={() => setSort(k)}>{t}</button>)}</span></div>
          <Card className="tr-t"><div className="scroll"><table className="tbl ts-mx">
            <thead>
              <tr><th rowSpan={2} className="ts-sticky">受講生</th>{groups.map(g => <th key={g.k} colSpan={g.tests.length} className="ts-u">{g.no ? `単元 ${g.no} ・ ` : ""}{g.title}</th>)}<th rowSpan={2} className="ts-c">初回の平均</th><th rowSpan={2} className="ts-c">最高の平均</th><th rowSpan={2} className="ts-c">不合格</th><th rowSpan={2} className="ts-c">受け直し</th></tr>
              <tr>{cols.map(t => <th key={testIdOf(t)} className="ts-tt">{t.title}</th>)}</tr>
            </thead>
            <tbody>
              {sorted.map(p => (
                <tr key={p.id}>
                  <td className="ts-sticky"><b>{p.name}</b></td>
                  {p.cells.map((r, i) => (!r ? <td key={i} className="ts-c ts-none">まだ</td> : <td key={i} className="ts-c"><Pt v={p.best[i]} />{attemptsOf(r).length > 1 && <small className="ts-f num">初回 {p.first[i] ?? "—"}</small>}</td>))}
                  <td className="ts-c ts-av num"><Pt v={p.avgF} /></td>
                  <td className="ts-c ts-av num"><Pt v={p.avgB} /></td>
                  <td className="ts-c">{p.ng > 0 && <Chip tone="bad">{p.ng}</Chip>}</td>
                  <td className="ts-c num">{p.re || ""}</td>
                </tr>
              ))}
              {!sorted.length && <tr><td colSpan={cols.length + 5}><Chip>受講生なし</Chip></td></tr>}
              {sorted.length > 0 && (
                <tr className="ts-ft">
                  <td className="ts-sticky">平均（初回 / 最高）</td>
                  {cols.map((_, i) => <td key={i} className="ts-c num">{avgOf(people.map(p => p.first[i])) ?? "—"} / {avgOf(people.map(p => p.best[i])) ?? "—"}</td>)}
                  <td className="ts-c num">{avgOf(people.map(p => p.avgF)) ?? "—"}</td><td className="ts-c num">{avgOf(people.map(p => p.avgB)) ?? "—"}</td><td /><td />
                </tr>
              )}
            </tbody>
          </table></div></Card>
        </>
      ) : (
        <div className="ts-ut">
          <div className="ts-ur h"><span /><span>単元</span><span>受けた</span><span>初回の平均</span><span>最高の平均</span><span>合格率</span><span>初回 → 最高</span></div>
          {units.map(u => (
            <div key={u.k} className="card ts-ur">
              <span className="ts-no num">{u.no ?? "全"}</span>
              <span><b>{u.title}</b><small>テスト {u.tests.length} ・ 受け直し {u.re} 件</small></span>
              <span className="num">{u.took} / {people.length}</span>
              <span className="ts-big num"><Pt v={u.f} /></span>
              <span className="ts-big num"><Pt v={u.b} /></span>
              <span className="ts-big num">{u.pass ?? "—"}{u.pass != null && <small>%</small>}</span>
              <span className="ts-gain">
                <span className="ts-gb" aria-hidden="true"><i className="b" style={{ width: `${u.b ?? 0}%` }} /><i className="f" style={{ width: `${u.f ?? 0}%` }} /><span className="pass" style={{ left: `${PASS}%` }} /></span>
                <span className="ts-gl"><span>初回 {u.f ?? "—"}</span><span>{u.f != null && u.b != null ? `+${u.b - u.f}` : ""}</span><span>最高 {u.b ?? "—"}</span></span>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
