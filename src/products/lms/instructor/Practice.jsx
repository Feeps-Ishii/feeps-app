import React, { useEffect, useMemo, useRef, useState } from "react";
import { apiDelete, apiGet, apiPost, apiPut } from "../../../api.js";
import { CodeBlock, Items, Sheet, Style } from "../../training/PracticeView.jsx";
import { normalizeCurriculumSections } from "../../training/TrainingComponents.jsx";
import { Btn, Card, Chip, Modal } from "../parts/ui.jsx";
import { DropBox } from "../staff/TestFile.jsx";
import { arr, errText, md, useRoster, useStaffCourse } from "../staff/common.js";
import { todayStr } from "../../training/useTraining.js";

/* 練習問題（講師・管理者。モック pracS）：問題集の一覧と受講生の「できた」の進み、Word から作る、直す・公開。
   問題の見え方は受講生と同じ部品（training/PracticeView.jsx）。API は routes/practice.mjs */

const q = (c, extra = "") => `?courseId=${encodeURIComponent(c)}${extra}`;
const pid = id => encodeURIComponent(id);
const STATUS = { new: ["Word を送る前", ""], building: ["AI が作っています", "warn"], draft: ["下書き", "warn"], published: ["公開中", "ok"] };

async function waitJob(courseId, id, jobId, onTick) {
  for (let i = 0; i < 120; i++) {
    // eslint-disable-next-line no-await-in-loop
    await new Promise(r => setTimeout(r, 5000));
    // eslint-disable-next-line no-await-in-loop
    const r = await apiGet(`/practice/${pid(id)}/jobs/${encodeURIComponent(jobId)}${q(courseId)}`);
    if (r.status === "done") return r;
    if (r.status === "error") throw new Error(r.error || "問題集にできませんでした");
    onTick?.(i);
  }
  throw new Error("時間がかかりすぎています。少し待ってから開き直してください");
}
async function putFile(url, file, contentType) {
  const r = await fetch(url, { method: "PUT", headers: { "content-type": contentType }, body: file });
  if (!r.ok) throw new Error(`「${file.name}」を送れませんでした（${r.status}）`);
}

// 練習問題を作る（テストを作る窓と同じ形）：① 問題と解答を選ぶ → ② 読み取る（AI が問題集にする）→ ③ 確かめて保存。
// ② が終わった時点で下書きができている。onMade(id, "draft" | "published")
export function CreateModal({ courseId, initial, onClose, onMade }) {
  const [step, setStep] = useState(1);
  const [title, setTitle] = useState(""); const [show, setShow] = useState(true);
  const [prob, setProb] = useState(initial?.prob || null); const [ans, setAns] = useState(initial?.ans || null);
  const [made, setMade] = useState(null); const [sec, setSec] = useState(0);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const isDocx = f => !f || /\.docx$/i.test(f.name);
  const read = async () => {
    if (!prob) { setErr("問題の Word を入れてください"); return; }
    if (!isDocx(prob) || !isDocx(ans)) { setErr("Word（.docx）を入れてください"); return; }
    setErr(""); setStep(2); setSec(0);
    try {
      const c = await apiPost("/practice", { courseId, title: title.trim() });
      await putFile(c.uploads.problem, prob, c.uploads.contentType);
      if (ans) await putFile(c.uploads.answer, ans, c.uploads.contentType);
      const { jobId } = await apiPost(`/practice/${pid(c.item.id)}/build${q(courseId)}`, { hasAnswer: !!ans, problemName: prob.name, answerName: ans?.name || "" });
      await waitJob(courseId, c.item.id, jobId, i => { if (alive.current) setSec((i + 1) * 5); });
      const g = await apiGet(`/practice/${pid(c.item.id)}${q(courseId)}`);
      if (alive.current) { setMade({ id: c.item.id, item: g.item, set: g.set }); setStep(3); }
    } catch (e) { if (alive.current) { setErr(errText(e, "読み取れませんでした")); setStep(1); } }
  };
  const save = async status => {
    setBusy(true); setErr("");
    const { id, item, set } = made;
    try {
      // 単元から作ったとき・解答を見せないときは、中身ごと保存し直す
      if (initial?.sectionId || !show) await apiPut(`/practice/${pid(id)}${q(courseId)}`, { title: set.title, lessons: set.lessons.map(l => (initial?.sectionId ? { ...l, sectionId: initial.sectionId } : l)), warnings: set.warnings || [], showAnswers: show, dueDate: item.dueDate || "" });
      if (status === "published") await apiPost(`/practice/${pid(id)}/publish${q(courseId)}`, {});
      onMade(id, status);
    } catch (e) { setErr(errText(e, "保存できませんでした")); setBusy(false); }
  };
  const qs = made ? arr(made.set?.lessons).flatMap(l => arr(l.questions)) : [];
  const answered = qs.filter(x => x.answer).length;
  const foot = step === 1 ? <><Btn kind="ghost" onClick={onClose}>やめる</Btn><Btn onClick={read}>読み取る</Btn></>
    : step === 2 ? <Btn kind="ghost" onClick={onClose}>やめる</Btn>
      : <><Btn kind="ghost" disabled={busy} onClick={() => save("draft")}>下書きで保存</Btn><Btn disabled={busy || !qs.length} onClick={() => save("published")}>公開する</Btn></>;
  return (
    <Modal title="練習問題を作る" width={720} onClose={() => (step === 3 ? !busy && save("draft") : onClose())} footer={foot}>
      <div className="steps">{["① 問題と解答を選ぶ", "② 読み取る", "③ 確かめて保存"].map((x, i) => <span key={x} className={step === i + 1 ? "on" : step > i + 1 ? "done" : ""}>{x}</span>)}</div>
      {err && <div className="lms-err" role="alert">{err}</div>}
      {step === 1 && (
        <>
          {initial?.sectionTitle && <span><Chip tone="mk">単元：{initial.sectionTitle}</Chip></span>}
          <label className="field">練習問題の名前<input type="text" maxLength={120} value={title} placeholder="空なら Word の題名" onChange={e => setTitle(e.target.value)} /></label>
          <div className="g2e"><DropBox label="問題の Word" file={prob} onFile={setProb} accept=".docx" /><DropBox label="解答の Word" file={ans} onFile={setAns} accept=".docx" /></div>
          <div className="rowsx"><div><span>作り方</span><b>AI が Word を読んで問題集にする</b></div></div>
          <span className="checks"><label className={show ? "on" : ""}><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} />解き終わったら解答を見せる</label></span>
        </>
      )}
      {step === 2 && <><div className="empty">問題と解答を読み取っています…{sec ? `（${sec} 秒）` : ""}</div><span className="bar10"><i style={{ "--w": `${Math.min(92, 20 + sec)}%` }} /></span></>}
      {step === 3 && made && (
        <>
          <div className="okmsg">{qs.length} 問・解答 {answered} を読み取りました（下書き）</div>
          {arr(made.set?.warnings).map(w => <span key={w}><Chip tone="warn">{w}</Chip></span>)}
          <div className="scroll"><table className="tbl"><thead><tr><th>#</th><th>問題</th><th>解答</th><th>ヒント</th></tr></thead><tbody>
            {qs.map((x, i) => (
              <tr key={x.id || i}>
                <td className="num">{i + 1}</td><td>{x.title || `問題${x.n || i + 1}`}</td>
                <td><Chip tone={x.answer ? "mk" : "warn"}>{x.answer ? "あり" : "解答なし"}</Chip></td>
                <td className="num">{arr(x.hints).length}</td>
              </tr>
            ))}
          </tbody></table></div>
        </>
      )}
    </Modal>
  );
}

function ReplaceModal({ courseId, id, onClose, onDone }) {
  const [prob, setProb] = useState(null); const [ans, setAns] = useState(null);
  const [busy, setBusy] = useState(""); const [err, setErr] = useState("");
  const run = async () => {
    if (!prob) { setErr("問題の Word を選んでください"); return; }
    setErr(""); setBusy("Word を送っています");
    try {
      const c = await apiPost(`/practice/${pid(id)}/uploads${q(courseId)}`, {});
      await putFile(c.uploads.problem, prob, c.uploads.contentType);
      if (ans) await putFile(c.uploads.answer, ans, c.uploads.contentType);
      setBusy("AI が問題集にしています");
      const { jobId } = await apiPost(`/practice/${pid(id)}/build${q(courseId)}`, { hasAnswer: !!ans, problemName: prob.name, answerName: ans?.name || "" });
      await waitJob(courseId, id, jobId, i => setBusy(`AI が問題集にしています（${(i + 1) * 5} 秒）`));
      onDone();
    } catch (e) { setErr(errText(e, "取り込めませんでした")); setBusy(""); }
  };
  return (
    <Modal title="Word から取り込み直す" width={480} onClose={() => !busy && onClose()} footer={<><Btn kind="ghost" disabled={!!busy} onClick={onClose}>やめる</Btn><Btn disabled={!!busy} onClick={run}>取り込み直す</Btn></>}>
      <label className="field">問題の Word（必須）<input type="file" accept=".docx" disabled={!!busy} onChange={e => setProb(e.target.files?.[0] || null)} /></label>
      <label className="field">解答の Word<input type="file" accept=".docx" disabled={!!busy} onChange={e => setAns(e.target.files?.[0] || null)} /></label>
      <Chip tone="warn">修正した中身は新しい取り込みで置き換わる</Chip>
      {busy && <Chip tone="mk">{busy}</Chip>}
      {err && <div className="lms-err" role="alert">{err}</div>}
    </Modal>
  );
}

export function Editor({ courseId, id, onBack, say }) {
  const [st, setSt] = useState("loading");
  const [set, setSet] = useState(null); const [meta, setMeta] = useState(null);
  const [sections, setSections] = useState([]);
  const [qid, setQid] = useState("");
  const [preview, setPreview] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(""); const [err, setErr] = useState("");
  const [conf, setConf] = useState(null);
  const [replacing, setReplacing] = useState(false); const [ver, setVer] = useState(0);
  useEffect(() => {
    let alive = true;
    apiGet(`/practice/${pid(id)}${q(courseId)}`).then(r => { if (!alive) return; setMeta(r.item); setSet(r.set); setQid(r.set?.lessons?.[0]?.questions?.[0]?.id || ""); setSt("ready"); }).catch(() => { if (alive) setSt("error"); });
    apiGet(`/courses/${encodeURIComponent(courseId)}/curriculum`).then(c => { if (alive) setSections(arr(c?.sections).map(s => ({ id: s.id, title: s.title || s.categoryTitle || "" })).filter(s => s.id)); }).catch(() => {});
    return () => { alive = false; };
  }, [courseId, id, ver]);
  const cur = useMemo(() => set?.lessons.flatMap(l => l.questions).find(x => x.id === qid) || null, [set, qid]);
  const edit = fn => { setSet(s => { const n = structuredClone(s); fn(n); return n; }); setDirty(true); };
  const editQ = fn => edit(n => { n.lessons.forEach(l => l.questions.forEach(x => { if (x.id === qid) fn(x); })); });
  const save = async publish => {
    setBusy(publish ? "publish" : "save"); setErr("");
    try {
      let r = await apiPut(`/practice/${pid(id)}${q(courseId)}`, { title: set.title, lessons: set.lessons, warnings: set.warnings || [], showAnswers: meta.showAnswers !== false, dueDate: meta.dueDate || "" });
      if (publish) r = await apiPost(`/practice/${pid(id)}/publish${q(courseId)}`, {});
      setMeta(r.item); setDirty(false);
      say?.(publish ? "公開しました" : "保存しました");
    } catch (e) { setErr(errText(e, "保存できませんでした")); } finally { setBusy(""); }
  };
  const hide = async () => { setBusy("hide"); setErr(""); try { const r = await apiPost(`/practice/${pid(id)}/hide${q(courseId)}`, {}); setMeta(r.item); say?.("公開をやめました"); } catch (e) { setErr(errText(e, "公開をやめられませんでした")); } finally { setBusy(""); } };
  const remove = async () => { setErr(""); try { await apiDelete(`/practice/${pid(id)}${q(courseId)}`); say?.("消しました"); onBack(); } catch (e) { setErr(errText(e, "消せませんでした")); } };
  if (st === "loading") return <div className="soon card">読み込み中</div>;
  if (st === "error" || !set) return <Card><div className="empty"><b>練習問題を確認できません</b><Btn kind="ghost sm" onClick={onBack}>一覧へ</Btn></div></Card>;
  const [label, tone] = STATUS[meta?.status] || STATUS.draft;
  const back = () => { if (dirty) setConf({ title: "保存していない変更があります", ok: "保存せずに戻る", note: "保存していない変更は消える", run: onBack }); else onBack(); };
  return (
    <div className="st">
      <Style />
      <div className="head"><div><div className="eyebrow">練習問題</div><h1 className="h1">{set.title || "題名なし"}</h1></div>
        <span className="r"><Btn kind="ghost sm" onClick={back}>← 一覧</Btn><Btn kind="ghost sm" onClick={() => setReplacing(true)}>Word から取り込み直す</Btn><Btn kind="ghost sm" onClick={() => setPreview(p => !p)}>{preview ? "修正画面へ" : "受講生の見え方"}</Btn>{courseId !== "common" && meta?.status === "published" && <Btn kind="ghost sm" disabled={!!busy} onClick={hide}>公開をやめる</Btn>}<Btn kind="ghost sm" onClick={() => setConf({ title: "この練習問題を消す", ok: "消す", note: "受講生の「できた」も見えなくなる", run: remove })}>消す</Btn><Btn kind="ghost sm" disabled={!!busy || !dirty} onClick={() => save(false)}>保存</Btn>{courseId !== "common" && <Btn kind="sm" disabled={!!busy} onClick={() => save(true)}>{meta?.status === "published" ? "公開し直す" : "公開する"}</Btn>}</span>
      </div>
      <div className="row"><Chip tone={tone}>{label}</Chip>{meta?.hasDraftChanges && <Chip tone="warn">公開中のものと違う下書き</Chip>}{dirty && <Chip tone="warn">保存していない変更</Chip>}{set.source?.problem && <Chip>元 {set.source.problem}{set.source.answer ? ` ・ ${set.source.answer}` : ""}</Chip>}</div>
      {err && <div className="lms-err" role="alert">{err}</div>}
      {preview ? <Sheet meta={meta} set={set} showAnswers={meta?.showAnswers !== false} /> : (
        <>
          <Card className="pad st-g">
            <div className="ce-g3"><label className="field">題名<input type="text" maxLength={120} value={set.title} onChange={e => edit(n => { n.title = e.target.value; })} /></label><label className="field">締め切り<input type="date" value={meta?.dueDate || ""} onChange={e => { setMeta(m => ({ ...m, dueDate: e.target.value })); setDirty(true); }} /></label><label className="st-ck pc-ck"><input type="checkbox" checked={meta?.showAnswers !== false} onChange={e => { setMeta(m => ({ ...m, showAnswers: e.target.checked })); setDirty(true); }} />受講生に解答を見せる</label></div>
            {arr(set.warnings).map((w, i) => <div key={i} className="ce-tr"><Chip tone="warn">注意</Chip><span>{w}</span><span className="r"><button type="button" className="x2" aria-label="この注意を消す" onClick={() => edit(n => { n.warnings.splice(i, 1); })}>×</button></span></div>)}
            {set.lessons.map((l, li) => <label key={l.id} className="field">{l.no} {l.name}<select className="in" value={l.sectionId || ""} onChange={e => edit(n => { n.lessons[li].sectionId = e.target.value; })}><option value="">カリキュラムと結ばない</option>{sections.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label>)}
          </Card>
          <div className="fsw">
            <nav className="card fs-tree" aria-label="問題">
              {set.lessons.map(l => (
                <React.Fragment key={l.id}>
                  <div className="fs-sec"><span className="eyebrow">{l.no} {l.name}</span></div>
                  {l.questions.map(x => <button key={x.id} type="button" className="fs-n" aria-current={qid === x.id} onClick={() => setQid(x.id)}><span>問題{x.n} {x.title}</span><em>{x.answer ? "" : "解答なし ・ "}ヒント {x.hints.length}</em></button>)}
                </React.Fragment>
              ))}
            </nav>
            {cur && (
              <div className="st">
                <Card className="pad st-g">
                  <div className="ce-exh pc-qh"><input type="text" maxLength={80} value={cur.title} aria-label="問題の名前" onChange={e => editQ(x => { x.title = e.target.value; })} /><select className="in" aria-label="問題の種類" value={cur.type} onChange={e => editQ(x => { x.type = e.target.value; })}><option value="answer">答える</option><option value="build">作る</option></select></div>
                  <div className="pq-q pc-parts"><Items items={cur.parts} images={set.images} onZoom={() => {}} /></div>
                </Card>
                <Card className="pad st-g">
                  <div className="head"><h2 className="h3">ヒント</h2><span className="r"><Chip tone="mk">AI の下書き</Chip>{cur.hints.length < 6 && <Btn kind="ghost sm" onClick={() => editQ(x => { x.hints.push(""); })}>＋ ヒント</Btn>}</span></div>
                  {cur.hints.map((h, i) => <div key={i} className="pc-h"><Chip>ヒント {i + 1}</Chip><textarea rows={2} maxLength={300} value={h} aria-label={`ヒント ${i + 1}`} onChange={e => editQ(x => { x.hints[i] = e.target.value; })} /><button type="button" className="x2" aria-label={`ヒント ${i + 1} を消す`} onClick={() => editQ(x => { x.hints.splice(i, 1); })}>×</button></div>)}
                  {!cur.hints.length && <Chip>なし</Chip>}
                </Card>
                <Card className="pad st-g">
                  <div className="head"><h2 className="h3">解答</h2><span className="r">{cur.answer ? <Chip>解答の Word から</Chip> : <Chip tone="warn">解答の Word にこの問題なし</Chip>}</span></div>
                  {arr(cur.answer?.rows).map((r, i) => <div key={i} className="pc-a"><b className="num">({i + 1})</b><textarea rows={1} value={r[0]} aria-label={`(${i + 1}) の解答`} onChange={e => editQ(x => { x.answer.rows[i][0] = e.target.value; })} /><textarea rows={1} value={r[1]} aria-label={`(${i + 1}) の解説`} onChange={e => editQ(x => { x.answer.rows[i][1] = e.target.value; })} /></div>)}
                  {arr(cur.answer?.files).map((f, i) => <CodeBlock key={i} fn={f.fn} code={f.code} />)}
                  {arr(cur.answer?.points).length > 0 && <div><span className="eyebrow">ポイント</span><ul className="pc-pts">{cur.answer.points.map((t, i) => <li key={i}>{t}</li>)}</ul></div>}
                </Card>
              </div>
            )}
          </div>
        </>
      )}
      {replacing && <ReplaceModal courseId={courseId} id={id} onClose={() => setReplacing(false)} onDone={() => { setReplacing(false); setDirty(false); setVer(x => x + 1); say?.("取り込み直しました"); }} />}
      {conf && <Modal title={conf.title} width={440} onClose={() => setConf(null)} footer={<><Btn kind="ghost" onClick={() => setConf(null)}>やめる</Btn><Btn onClick={() => { const c = conf; setConf(null); c.run(); }}>{conf.ok}</Btn></>}><Chip tone="warn">{conf.note}</Chip></Modal>}
    </div>
  );
}

const rangeOf = s => {
  const ds = [s, ...arr(s.chapters).flatMap(c => arr(c.lessons))].flatMap(x => [String(x.startDate || "").slice(0, 10), String(x.endDate || x.startDate || "").slice(0, 10)]).filter(d => /^\d{4}-/.test(d)).sort();
  return ds.length ? { start: ds[0], end: ds[ds.length - 1] } : null;
};
// 共通から足す（モック xtlib）
function AddCommon({ courseId, sections, onClose, onDone }) {
  const [st, setSt] = useState({ state: "loading", items: [] });
  const [id, setId] = useState(""); const [unit, setUnit] = useState(sections[0]?.id || ""); const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [text, setText] = useState("");
  useEffect(() => { let alive = true; apiGet("/practice/common").then(r => { if (alive) setSt({ state: "ready", items: arr(r?.items).filter(x => x.status !== "new" && x.status !== "building") }); }).catch(() => { if (alive) setSt({ state: "error", items: [] }); }); return () => { alive = false; }; }, []);
  const add = async () => {
    setBusy(true); setErr("");
    try { await apiPost(`/practice/common/${pid(id)}/add`, { courseId, sectionId: unit }); onDone(st.items.find(x => x.id === id)); }
    catch (e) { setErr(errText(e, "足せませんでした")); setBusy(false); }
  };
  const list = st.items.filter(x => !text.trim() || String(x.title).includes(text.trim()) || String(x.category || "").includes(text.trim()));
  return (
    <Modal title="共通から足す" width={600} onClose={onClose} footer={<><Btn kind="ghost" onClick={onClose}>やめる</Btn><Btn disabled={busy || !id} onClick={add}>このコースに足す</Btn></>}>
      {st.state === "loading" ? <div className="dv-mt">読み込み中</div> : st.state === "error" ? <div className="empty"><b>共通の練習問題を確認できません</b></div> : (
        <>
          <span className="fsearch pc-q"><input type="search" value={text} placeholder="名前で探す" aria-label="名前で探す" onChange={e => setText(e.target.value)} /></span>
          <div className="fs-pick">{list.map(x => <label key={x.id} className="st-ck fs-pr"><input type="radio" name="pc-common" checked={id === x.id} onChange={() => setId(x.id)} />{x.title || "題名なし"}<small className="num"> {x.counts?.questions || 0}問 ・ 解答つき ・ {arr(x.usedIn).length} コースで使用</small></label>)}{!list.length && <Chip>なし</Chip>}</div>
          <label className="field">単元<select className="in" value={unit} onChange={e => setUnit(e.target.value)}><option value="">コース全体</option>{sections.map(u => <option key={u.id} value={u.id}>{u.title}</option>)}</select></label>
        </>
      )}
      {err && <div className="lms-err" role="alert">{err}</div>}
    </Modal>
  );
}

// 全コース共通にする（モック xlibup）
function LibUp({ set, courseId, qn, onClose, onDone }) {
  const [t, setT] = useState(set.title || ""); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const ok = async () => {
    if (!t.trim()) { setErr("名前を入れてください"); return; }
    setBusy(true); setErr("");
    try { await apiPost(`/practice/${pid(set.id)}/common${q(courseId)}`, { title: t.trim() }); onDone(); }
    catch (e) { setErr(errText(e, "共通にできませんでした")); setBusy(false); }
  };
  return (
    <Modal title="コース共通にする" width={520} onClose={onClose} footer={<><Btn kind="ghost" onClick={onClose}>やめる</Btn><Btn disabled={busy} onClick={ok}>全コース共通にする</Btn></>}>
      <div className="rowsx"><div><span>名前</span><b>{set.title || "題名なし"}</b></div><div><span>種類</span><b>練習問題</b></div><div><span>中身</span><b>{qn}問 ・ ヒント・解答</b></div><div><span>使えるコース</span><b>すべてのコース</b></div></div>
      <label className="field">共通での名前<input type="text" maxLength={120} value={t} onChange={e => setT(e.target.value)} /></label>
      {err && <div className="lms-err" role="alert">{err}</div>}
    </Modal>
  );
}

const takeFiles = files => {
  const list = [...files], ans = list.find(f => /解答|answer/i.test(f.name)) || null;
  return { ans, prob: list.find(f => f !== ans) || null };
};

export default function InstructorPractice({ say }) {
  const sc = useStaffCourse();
  const courseId = sc.course?.courseId || "";
  const { list: roster } = useRoster(courseId);
  const [sets, setSets] = useState(undefined);
  const [sections, setSections] = useState([]);
  const [key, setKey] = useState(0);
  const [making, setMaking] = useState(null);
  const [editing, setEditing] = useState("");
  const [dropOn, setDropOn] = useState(false);
  const [adding, setAdding] = useState(false); const [up, setUp] = useState(null);
  useEffect(() => {
    if (!courseId) return undefined;
    let alive = true;
    setSets(undefined);
    apiGet(`/courses/${encodeURIComponent(courseId)}/curriculum`).then(c => { if (alive) setSections(normalizeCurriculumSections(c)); }).catch(() => { if (alive) setSections([]); });
    apiGet(`/practice${q(courseId)}`).then(async r => {
      const items = arr(r?.items);
      const full = await Promise.all(items.map(s => (s.status === "published" ? apiGet(`/practice/${pid(s.id)}/progress${q(courseId)}`).then(p => ({ ...s, rows: arr(p?.items) })).catch(() => ({ ...s, rows: null })) : Promise.resolve(s))));
      if (alive) setSets(full);
    }).catch(() => { if (alive) setSets(null); });
    return () => { alive = false; };
  }, [courseId, key]);
  if (sc.state === "loading") return <div className="soon card">読み込み中</div>;
  if (sc.state === "error") return <Card><div className="empty"><b>コースを確認できません</b><Btn kind="ghost sm" onClick={sc.reload}>再読み込み</Btn></div></Card>;
  if (!courseId) return <Card><div className="empty"><b>担当のコース</b><Chip>なし</Chip></div></Card>;
  if (editing) return <Editor courseId={courseId} id={editing} say={say} onBack={() => { setEditing(""); setKey(k => k + 1); }} />;
  const n = roster?.length || 0, today = todayStr();
  const avgOf = s => { const c = s.counts?.questions || 0; return c && n && s.rows ? Math.round(s.rows.reduce((a, r) => a + r.done, 0) / (c * n) * 100) : 0; };
  const all = arr(sets), ids = new Set(sections.map(s => s.id));
  // 問題集は Lesson ごとに単元と結ぶ。結んでいないものは「コース全体」に出す
  const rowsOf = sid => all.flatMap(s => { const ls = arr(s.lessons).filter(l => (sid ? l.sectionId === sid : !ids.has(l.sectionId))); return ls.length ? [{ s, qn: ls.reduce((a, l) => a + arr(l.nums).length, 0) }] : arr(s.lessons).length || sid ? [] : [{ s, qn: 0 }]; });
  const curIdx = sections.findIndex(s => { const r = rangeOf(s); return r && r.start <= today && today <= r.end; });
  const table = rows => (
    <div className="scroll"><table className="tbl pc-t"><thead><tr><th>練習問題</th><th>使う日</th><th>状態</th><th>できた（平均）</th><th /></tr></thead><tbody>
      {rows.map(({ s, qn }) => {
        const [label, tone] = STATUS[s.status] || STATUS.draft, wip = s.status === "new" || s.status === "building";
        return (
          <tr key={s.id}>
            <td><b>{s.title || "題名なし"}</b>{s.commonId && <> <Chip tone="mk">共通</Chip></>}<small className="sm2">{qn}問 ・ ヒント・解答つき</small></td>
            <td className="num">{s.dueDate ? `${md(s.dueDate)} まで` : "単元を通して"}</td>
            <td><span className="row"><Chip tone={tone}>{label}</Chip>{s.hasDraftChanges && <Chip tone="warn">変更あり</Chip>}</span></td>
            <td>{s.status !== "published" ? "—" : s.rows === null ? <Chip tone="bad">確認できません</Chip> : <span className="row sx-nw"><span className="tp-bar sm pc-bar"><i style={{ "--w": `${avgOf(s)}%` }} /></span><b className="num">{avgOf(s)}%</b></span>}</td>
            <td><span className="row st-nw"><Btn kind="ghost sm" disabled={wip} onClick={() => setEditing(s.id)}>中身を確かめる ↗</Btn>{!s.commonId && !wip && <Btn kind="ghost sm" onClick={() => setUp({ s, qn: s.counts?.questions || qn })}>全コース共通にする</Btn>}</span></td>
          </tr>
        );
      })}
    </tbody></table></div>
  );
  const whole = rowsOf("");
  return (
    <div className="st">
      <div className="head"><div><div className="eyebrow eb-c">{sc.course?.name}</div><h1 className="h1">練習問題</h1></div><span className="r"><Btn kind="ghost sm" onClick={() => setAdding(true)}>共通から足す</Btn><Btn kind="sm" onClick={() => setMaking({})}>練習問題を作る</Btn></span></div>
      {sets === null ? <Card><div className="empty"><b>練習問題を確認できません</b><Btn kind="ghost sm" onClick={() => setKey(k => k + 1)}>再読み込み</Btn></div></Card> : sets === undefined ? <div className="soon card">読み込み中</div> : (
        <>
          <div className={`fdrop${dropOn ? " dropon" : ""}`} onDragOver={e => { e.preventDefault(); setDropOn(true); }} onDragLeave={() => setDropOn(false)} onDrop={e => { e.preventDefault(); setDropOn(false); if (e.dataTransfer.files.length) setMaking(takeFiles(e.dataTransfer.files)); }}>
            <span className="fd-t"><b>問題と解答のファイルをここに落とす</b><small>Word ・ このコースだけに足す</small></span>
            <label className="btn ghost sm">ファイルを選ぶ<input type="file" accept=".docx" multiple className="lms-sr" onChange={e => { const fs = e.target.files; if (fs?.length) setMaking(takeFiles(fs)); e.target.value = ""; }} /></label>
          </div>
          {curIdx >= 0 && (
            <div className="tp-now c-tst tu-now">
              <span className="tp-nl"><span className="eyebrow">今の単元</span><b>単元 {curIdx + 1} ・ {sections[curIdx].title}</b><small className="num">{(r => (r ? `${md(r.start)}〜${md(r.end)} ・ ` : ""))(rangeOf(sections[curIdx]))}練習問題 {rowsOf(sections[curIdx].id).reduce((a, x) => a + x.qn, 0)} 問</small></span>
              <span style={{ marginLeft: "auto" }} />
              <Btn kind="ghost sm" onClick={() => document.getElementById(`tu-prac-${sections[curIdx].id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}>一覧で見る</Btn>
            </div>
          )}
          <div className="tunits">
            {sections.map((u, i) => {
              const r = rangeOf(u), rows = rowsOf(u.id);
              return (
                <section key={u.id} id={`tu-prac-${u.id}`} className={`card tx-card${i === curIdx ? " tu-cur" : ""}`}>
                  <div className="head pad tx-h"><div className="tu-h"><span className="tu-no num" aria-hidden="true">{i + 1}</span><div><span className="eyebrow num">単元 {i + 1} ・ {r ? `${md(r.start)}〜${md(r.end)}` : "日程未設定"}</span><h2 className="h3">{u.title}</h2></div></div><span className="r"><Btn kind="ghost sm" onClick={() => setMaking({ sectionId: u.id, sectionTitle: u.title })}>この単元で作る</Btn></span></div>
                  {rows.length ? table(rows) : <div className="tx-e"><Chip>なし</Chip></div>}
                </section>
              );
            })}
            {whole.length > 0 && <section className="card tx-card"><div className="head pad tx-h"><h2 className="h3">コース全体</h2></div>{table(whole)}</section>}
            {!sections.length && !whole.length && <Card className="pad"><Chip>なし</Chip></Card>}
          </div>
        </>
      )}
      {adding && <AddCommon courseId={courseId} sections={sections} onClose={() => setAdding(false)} onDone={x => { setAdding(false); say?.(`${x?.title || "練習問題"} を下書きで足しました`); setKey(k => k + 1); }} />}
      {up && <LibUp set={up.s} courseId={courseId} qn={up.qn} onClose={() => setUp(null)} onDone={() => { setUp(null); say?.("全コース共通にしました"); setKey(k => k + 1); }} />}
      {making && <CreateModal courseId={courseId} initial={making} onClose={() => setMaking(null)} onMade={(id, s) => { setMaking(null); say?.(s === "published" ? "練習問題を公開しました" : "練習問題を下書きで保存しました"); setKey(k => k + 1); }} />}
    </div>
  );
}
