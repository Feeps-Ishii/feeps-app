/* テストの受け直しの記録（2026-12-15、モック lms-test-results.html）。
   成績は「初回」と「最高」を並べて見比べる（ユーザー決定：最高は受け直せば上がるので、初回も必ず出す）。合否は最高で判断する。
   API は回ごとの点を attempts に持つ。attempts の無い前の記録は、その 1 回だけとみなす */

export const PASS = 70;

export function attemptsOf(r) {
  if (!r) return [];
  const a = Array.isArray(r.attempts) && r.attempts.length ? r.attempts : [{ score: r.officialScore ?? r.teacherScore ?? r.score, takenAt: r.takenAt || r.updatedAt || "" }];
  return a.map(x => ({ ...x, score: x.score == null || x.score === "" ? null : Number(x.score) }));
}

export const firstOf = r => attemptsOf(r)[0]?.score ?? null;

export function bestOf(r) {
  const s = attemptsOf(r).map(x => x.score).filter(v => v != null);
  return s.length ? Math.max(...s) : null;
}

// 最高の点を取った回（同じ点なら早い回）
export function bestIdx(r) {
  const a = attemptsOf(r);
  let m = -1;
  a.forEach((x, i) => { if (x.score != null && (m < 0 || x.score > a[m].score)) m = i; });
  return m;
}

export const avgOf = list => { const v = list.filter(x => x != null); return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null; };
