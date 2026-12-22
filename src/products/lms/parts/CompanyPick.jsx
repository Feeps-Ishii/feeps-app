import React, { useState } from "react";
import { matchName } from "./ui.jsx";

/* コースの企業（複数・2026-12-22）。選んだ企業を並べ、「＋ 企業を足す」から探して足す。
   courseCos(c) は前のコース（companyId だけ）も含めた企業の一覧 */
export const courseCos = c => [...new Set([...(Array.isArray(c?.companyIds) ? c.companyIds : []), c?.companyId].filter(Boolean).map(String))];
export const cosLabel = (ids, companies) => {
  const n = ids.map(id => companies.find(x => x.companyId === id)?.name).filter(Boolean);
  return n.length > 2 ? `${n[0]} ほか ${n.length - 1} 社` : n.join(" ・ ");
};
const COL = ["#2E8F87", "#6F8DB8", "#C9A24A", "#A27DA4", "#B9806E"];
export const coColor = (id, companies) => COL[Math.max(0, companies.findIndex(x => x.companyId === id)) % COL.length];
export const coInitial = name => String(name || "").replace(/^(株式会社|有限会社|合同会社)/, "").slice(0, 1) || "?";

export default function CompanyPick({ companies, value, onChange, extra }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ids = Array.isArray(value) ? value : [];
  const toggle = (id, on) => onChange(on ? [...ids, id] : ids.filter(x => x !== id));
  const shown = companies.filter(c => !q.trim() || matchName(c.name, "", q));
  return (
    <div className="cp">
      <span className="cp-box">
        {ids.map(id => { const c = companies.find(x => x.companyId === id); return (
          <span key={id} className="cp-co"><i style={{ background: coColor(id, companies) }} aria-hidden="true">{coInitial(c?.name)}</i>{c?.name || "見つからない企業"}<button type="button" aria-label={`${c?.name || ""} を外す`} onClick={() => toggle(id, false)}>×</button></span>
        ); })}
        <button type="button" className="cp-add" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? "閉じる" : "＋ 企業を足す"}</button>
      </span>
      {open && (
        <div className="cp-pop">
          {companies.length > 6 && <input type="search" value={q} placeholder="企業を探す" aria-label="企業を探す" onChange={e => setQ(e.target.value)} />}
          {shown.map(c => <label key={c.companyId}><input type="checkbox" checked={ids.includes(c.companyId)} onChange={e => toggle(c.companyId, e.target.checked)} />{c.name}</label>)}
          {!shown.length && <span className="cp-none">見つかりません</span>}
          {extra}
        </div>
      )}
    </div>
  );
}
