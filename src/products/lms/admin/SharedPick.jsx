import React, { useEffect, useMemo, useState } from "react";
import { apiGet } from "../../../api.js";
import { fmtSize } from "../../training/DevReview.jsx";
import { Btn, Chip, FileIcon, Modal } from "../parts/ui.jsx";
import { arr, errText } from "../staff/common.js";

/* 共有フォルダからファイルを選ぶ（2026-12-22）。単元の資料はつなぐだけ、テスト・練習問題は選んだファイルを読み込んで作る。
   accept は拡張子の正規表現（例 /\.docx$/i）。multi でなければ 1 つだけ */

const TOP = "__top";

export default function SharedPick({ title, accept, multi = false, has = [], onClose, onPick }) {
  const [st, setSt] = useState({ state: "loading", nodes: [] });
  const [at, setAt] = useState(TOP);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState([]);
  useEffect(() => {
    let alive = true;
    apiGet("/library?spaceId=shared").then(d => { if (alive) setSt({ state: "ready", nodes: arr(d?.nodes).filter(n => !n.deleted && n.nodeId !== "root" && n.parentId) }); }).catch(e => { if (alive) setSt({ state: "error", nodes: [], err: errText(e, "共有フォルダを確認できません") }); });
    return () => { alive = false; };
  }, []);
  const byId = useMemo(() => Object.fromEntries(st.nodes.map(n => [n.nodeId, n])), [st.nodes]);
  const parentOf = n => (n.parentId !== "root" && byId[n.parentId] ? n.parentId : TOP);
  const ok = n => n.type !== "folder" && (!accept || accept.test(n.name || ""));
  const path = [];
  for (let id = at; id !== TOP && byId[id] && path.length < 30; id = parentOf(byId[id])) path.unshift(byId[id]);
  const kw = q.trim().toLowerCase();
  const rows = kw
    ? st.nodes.filter(n => ok(n) && String(n.name || "").toLowerCase().includes(kw))
    : st.nodes.filter(n => parentOf(n) === at && (n.type === "folder" || ok(n)));
  rows.sort((a, b) => (a.type === "folder") !== (b.type === "folder") ? (a.type === "folder" ? -1 : 1) : String(a.name).localeCompare(String(b.name), "ja"));
  const inside = id => st.nodes.filter(n => parentOf(n) === id && (n.type === "folder" || ok(n))).length;
  const toggle = n => setSel(s => (s.some(x => x.nodeId === n.nodeId) ? s.filter(x => x.nodeId !== n.nodeId) : multi ? [...s, n] : [n]));
  return (
    <Modal title={title} width={560} onClose={onClose}
      footer={<><Btn kind="ghost" onClick={onClose}>やめる</Btn><Btn disabled={!sel.length} onClick={() => onPick(sel)}>{multi ? `${sel.length} 件をつなぐ` : "これを使う"}</Btn></>}>
      <span className="fsearch pc-q"><input type="search" value={q} placeholder="ファイル名で探す" aria-label="ファイル名で探す" onChange={e => setQ(e.target.value)} /></span>
      {!kw && <div className="sp-crumb"><button type="button" onClick={() => setAt(TOP)} disabled={at === TOP}>共有フォルダ</button>{path.map(n => <React.Fragment key={n.nodeId}><span aria-hidden="true">›</span><button type="button" onClick={() => setAt(n.nodeId)} disabled={at === n.nodeId}>{n.name}</button></React.Fragment>)}</div>}
      {st.state === "loading" ? <div className="soon">読み込み中</div> : st.state === "error" ? <div className="lms-err" role="alert">{st.err}</div> : (
        <div className="sp-list">
          {rows.map(n => {
            if (n.type === "folder") return <button key={n.nodeId} type="button" className="sp-r fo" onClick={() => { setAt(n.nodeId); setQ(""); }}><span className="sp-fo" aria-hidden="true" /><b>{n.name}</b><small className="num">{inside(n.nodeId)}</small><span aria-hidden="true">›</span></button>;
            const on = sel.some(x => x.nodeId === n.nodeId), dup = has.includes(n.nodeId);
            return (
              <label key={n.nodeId} className={`sp-r${on ? " on" : ""}${dup ? " off" : ""}`}>
                <input type={multi ? "checkbox" : "radio"} name="sp-pick" checked={on} disabled={dup} onChange={() => toggle(n)} />
                <FileIcon name={n.name} /><b>{n.name}</b><small className="num">{dup ? "つないであります" : fmtSize(n.sizeBytes)}</small>
              </label>
            );
          })}
          {!rows.length && <Chip>{kw ? "見つかりません" : "なし"}</Chip>}
        </div>
      )}
    </Modal>
  );
}

// 選んだファイルを File にする（テスト・練習問題の読み込み用）
export async function sharedFile(n) {
  const r = await apiGet(`/library/download?spaceId=shared&nodeId=${encodeURIComponent(n.nodeId)}&mode=download`);
  const res = await fetch(r.url);
  if (!res.ok) throw new Error(`「${n.name}」を読めませんでした（${res.status}）`);
  const blob = await res.blob();
  return new File([blob], n.name, { type: blob.type || n.contentType || "" });
}
