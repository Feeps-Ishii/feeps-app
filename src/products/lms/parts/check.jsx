import React from "react";

/* チェックシートの共通（2026-12-22、モック lms-checksheet.html 第2案）。
   1 まだ ・ 2 だいたい ・ 3 できる。単元はカリキュラムの大項目 */
export const CK = { 3: "できる", 2: "だいたい", 1: "まだ" };
export const ckCount = (sc, items) => {
  const c = { 1: 0, 2: 0, 3: 0, n: 0 };
  (items || []).forEach(it => { const v = sc?.[it.id]; if (v >= 1 && v <= 3) { c[v] += 1; c.n += 1; } });
  return c;
};
export function CkBar({ c }) {
  const t = c[1] + c[2] + c[3] || 1;
  return <span className="ck-stk" aria-label={`できる ${c[3]}・だいたい ${c[2]}・まだ ${c[1]}`}><i className="s3" style={{ width: `${(c[3] / t) * 100}%` }} /><i className="s2" style={{ width: `${(c[2] / t) * 100}%` }} /><i className="s1" style={{ width: `${(c[1] / t) * 100}%` }} /></span>;
}
export const CkLegend = () => <span className="ck-lg">{[3, 2, 1].map(n => <span key={n}><i className={`ck-dot d${n}`} />{CK[n]}</span>)}</span>;
// 単元の時期：done 終わった ・ now 学習中 ・ soon まだ先 ・ "" 日付なし
export function unitWhen(u, today) {
  if (!u.startDate) return "";
  if (u.startDate > today) return "soon";
  if ((u.endDate || u.startDate) < today) return "done";
  return "now";
}
export const mdOf = v => { const s = String(v || ""); return s.length >= 10 ? `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}` : ""; };
