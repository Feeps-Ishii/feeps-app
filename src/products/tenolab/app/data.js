import { useCallback, useEffect, useMemo, useState } from "react";
import { apiDelete, apiGet, apiPost, apiPut } from "../../../api.js";

/* テノラボ（コース型、ADR 0024）のデータ。正本は API（DynamoDB）。
   取得に失敗したら state を "error" にして画面で「確認できません＋もう一度」を出す（0件・未受講として扱わない）。 */

// 1つの GET を読み込む小さなフック。state: loading | ready | error
function useGet(path, { enabled = true, pick = x => x } = {}) {
  const [st, setSt] = useState({ state: enabled ? "loading" : "off", data: null });
  const reload = useCallback(async () => {
    if (!enabled || !path) { setSt({ state: "off", data: null }); return; }
    setSt(s => ({ ...s, state: "loading" }));
    try {
      const res = await apiGet(path);
      setSt({ state: "ready", data: pick(res) });
    } catch (e) {
      console.warn("tenolab load failed", path, e);
      setSt(s => ({ ...s, state: "error", status: e?.status }));
    }
  }, [path, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { reload(); }, [reload]);
  return { ...st, reload, setData: data => setSt(s => ({ ...s, data: typeof data === "function" ? data(s.data) : data })) };
}

// 自分の契約（Premium かどうか）とロール
export function useMe(enabled) {
  // elearning：false は「研修のみ」の契約の企業の人（テノラボには入れない）。返ってこないときは入れる
  // gate（契約と公開の期間）・features（公開する機能）・ai（今月の残り）・lockedTopics / unitDates（公開日の前の単元）は企業の人だけ（2026-11-26）
  return useGet("/tenolab/me", { enabled, pick: r => ({ plan: r?.plan || "basic", premium: !!r?.premium, role: r?.role || "trainee", elearning: r?.elearning !== false,
    gate: r?.gate || null, features: r?.features || null, ai: r?.ai || null, lockedTopics: Array.isArray(r?.lockedTopics) ? r.lockedTopics : [], unitDates: r?.unitDates || {} }) });
}

/* 単元の色を、受講生の画面では淡くやわらかく見せる（リーフィット、2026-11-27。モック leafit-drills-v2.html）。
   保存している色は変えない（管理の画面では元の色のまま） */
const SOFT = {
  "#F2C200": ["#5BAE7C", "#EAF5EE"], "#2457E6": ["#6F8FD8", "#EEF2FB"], "#D9483B": ["#DB7F72", "#FBF0EE"],
  "#11966F": ["#4FA893", "#E9F5F1"], "#7454C7": ["#9A85D6", "#F3F0FB"], "#F29A38": ["#E9AC68", "#FFF5EA"],
};
export function softColor(c) { return SOFT[String(c || "").toUpperCase()]?.[0] || c; }
export function softTopic(t) {
  const s = SOFT[String(t?.color || "").toUpperCase()];
  return s ? { ...t, color: s[0], soft: s[1] } : t;
}

export function useTopics(enabled) {
  return useGet("/tenolab/topics", { enabled, pick: r => (Array.isArray(r?.topics) ? r.topics : []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) });
}

export function useDrills(enabled) {
  return useGet("/tenolab/drills", { enabled, pick: r => (Array.isArray(r?.items) ? r.items : []) });
}

export function useCases(enabled) {
  return useGet("/tenolab/cases", { enabled, pick: r => (Array.isArray(r?.items) ? r.items : []) });
}

export function useDrill(id) {
  return useGet(id ? `/tenolab/drills/${encodeURIComponent(id)}` : null, { enabled: !!id, pick: r => r?.drill || null });
}

export function useCase(id) {
  return useGet(id ? `/tenolab/cases/${encodeURIComponent(id)}` : null, { enabled: !!id, pick: r => (r?.case ? { ...r.case, progress: r.progress || null } : null) });
}

/* 演習・案件体験の記録（自分の分）。unitKey は "drill#<id>" / "case#<id>" */
export function useLabProgress(enabled) {
  const g = useGet("/tenolab/progress", { enabled, pick: r => (Array.isArray(r?.items) ? r.items : []) });
  const byKey = useMemo(() => {
    const m = {};
    for (const it of g.data || []) m[`${it.courseId}#${it.unitId}`] = it;
    return m;
  }, [g.data]);
  const drill = id => byKey[`drill#${id}`] || null;
  const caseOf = id => byKey[`case#${id}`] || null;
  // 演習の進み具合を保存する（クリアは戻さない＝API 側でも守る）
  const saveDrill = useCallback(async (id, data) => {
    const res = await apiPut(`/tenolab/progress/drill/${encodeURIComponent(id)}`, data);
    if (res?.item) g.setData(prev => [...(prev || []).filter(x => !(x.courseId === "drill" && x.unitId === id)), res.item]);
    return res?.item;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const upsert = useCallback(item => {
    if (item) g.setData(prev => [...(prev || []).filter(x => !(x.courseId === item.courseId && x.unitId === item.unitId)), item]);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return { state: g.state, reload: g.reload, items: g.data || [], drill, caseOf, saveDrill, upsert };
}

export const submitCase = (id, body) => apiPost(`/tenolab/cases/${encodeURIComponent(id)}/submit`, body);
export const skipCase = id => apiPost(`/tenolab/cases/${encodeURIComponent(id)}/skip`, {});
// 案件の流れ（2026-10-13）：引き受ける・Servlet を動かす・PM／リーダー／お客さま（AI）に送る
export const acceptCase = id => apiPost(`/tenolab/cases/${encodeURIComponent(id)}/accept`, {});
// 参画を中断して、参画する前に戻す（記録はすべて消える。2026-10-16）
export const withdrawCase = id => apiPost(`/tenolab/cases/${encodeURIComponent(id)}/withdraw`, {});
export const runCaseServlet = (id, body) => apiPost(`/tenolab/cases/${encodeURIComponent(id)}/run`, body);
export const sendCaseChat = (id, body) => apiPost(`/tenolab/cases/${encodeURIComponent(id)}/chat`, body);
export const getDrillAnswer = id => apiGet(`/tenolab/drills/${encodeURIComponent(id)}/answer`);
export const submitInquiry = body => apiPost("/tenolab/inquiries", body);
// お問い合わせ（2026-12-02）。ログイン不要。担当へメールで届く
export const submitContact = body => apiPost("/tenolab/contact", body);

/* お知らせ（2026-10-13）。自分に出すもの（公開・期間内・相手・企業）と既読 */
export function useNotices(enabled) {
  return useGet("/tenolab/notices", { enabled, pick: r => (Array.isArray(r?.items) ? r.items : []) });
}
export const markNoticeRead = id => apiPost(`/tenolab/notices/${encodeURIComponent(id)}/read`, {});

/* 講師・管理者 */
export const manage = {
  list: kind => apiGet(`/tenolab/manage/${kind}`),
  get: (kind, id) => apiGet(`/tenolab/manage/${kind}/${encodeURIComponent(id)}`),
  save: (kind, id, body) => apiPut(`/tenolab/manage/${kind}/${encodeURIComponent(id)}`, body),
  publish: (kind, id) => apiPost(`/tenolab/manage/${kind}/${encodeURIComponent(id)}/publish`, {}),
  // 単元と並び順だけを書きかえる（公開し直さなくても受講生の一覧に効く。2026-11-18）
  arrange: (kind, items) => apiPut("/tenolab/manage/arrange", { kind, items }),
  remove: (kind, id) => apiDelete(`/tenolab/manage/${kind}/${encodeURIComponent(id)}`),
  submissions: ({ status = "all", caseId = "" } = {}) => apiGet(`/tenolab/manage/submissions?status=${encodeURIComponent(status)}${caseId ? `&caseId=${encodeURIComponent(caseId)}` : ""}`),
  review: (userId, caseId, body) => apiPut(`/tenolab/manage/submissions/${encodeURIComponent(userId)}/${encodeURIComponent(caseId)}`, body),
  gradeTest: (id, body) => apiPost(`/tenolab/manage/cases/${encodeURIComponent(id)}/grade-test`, body),
  rubricDraft: (id, body) => apiPost(`/tenolab/manage/cases/${encodeURIComponent(id)}/rubric-draft`, body),
  notices: () => apiGet("/tenolab/manage/notices"),
  saveNotice: (id, notice) => apiPut(`/tenolab/manage/notices/${encodeURIComponent(id)}`, { notice }),
  removeNotice: id => apiDelete(`/tenolab/manage/notices/${encodeURIComponent(id)}`),
  assignments: id => apiGet(`/tenolab/manage/cases/${encodeURIComponent(id)}/assign`),
  assign: (id, body) => apiPut(`/tenolab/manage/cases/${encodeURIComponent(id)}/assign`, body),
  saveTopics: topics => apiPut("/tenolab/topics", { topics }),
};

/* 管理者：企業と契約・使用料・お見積り依頼（ADR 0025 §5） */
export const admin = {
  overview: month => apiGet(`/tenolab/admin/overview${month ? `?month=${encodeURIComponent(month)}` : ""}`),
  saveCompany: (companyId, body) => apiPut(`/tenolab/admin/companies/${encodeURIComponent(companyId)}`, body),
  inquiries: () => apiGet("/tenolab/admin/inquiries"),
  // 企業ごとの使える教材（2026-11-18）
  scope: companyId => apiGet(`/tenolab/admin/companies/${encodeURIComponent(companyId)}/scope`),
  saveScope: (companyId, scope) => apiPut(`/tenolab/admin/companies/${encodeURIComponent(companyId)}/scope`, { scope }),
  // 企業ごとの上限・公開と、全体の上限（2026-11-26、routes/tenolabLimits.mjs）
  settings: companyId => apiGet(`/tenolab/admin/companies/${encodeURIComponent(companyId)}/settings`),
  saveSettings: (companyId, settings) => apiPut(`/tenolab/admin/companies/${encodeURIComponent(companyId)}/settings`, { settings }),
  addExtra: (companyId, body) => apiPost(`/tenolab/admin/companies/${encodeURIComponent(companyId)}/extra`, body),
  limits: () => apiGet("/tenolab/admin/limits"),
  saveLimits: global => apiPut("/tenolab/admin/limits", { global }),
};

/* 企業担当者の画面・管理者の受講状況（ADR 0025 §5） */
export const company = {
  get: companyId => apiGet(`/tenolab/company${companyId ? `?companyId=${encodeURIComponent(companyId)}` : ""}`),
  learner: userId => apiGet(`/tenolab/company/learners/${encodeURIComponent(userId)}`),
  insight: userId => apiPost(`/tenolab/company/learners/${encodeURIComponent(userId)}/insight`, {}),
};

/* AWS（本物の環境） */
export const cloud = {
  session: () => apiGet("/cloudlab/session"),
  start: scenario => apiPost("/cloudlab/session", { scenario }),
  console: () => apiPost("/cloudlab/session/console", {}),
  extend: () => apiPost("/cloudlab/session/extend", {}),
  stop: () => apiDelete("/cloudlab/session"),
  check: scenario => apiPost(`/cloudlab/scenarios/${encodeURIComponent(scenario)}/check`, {}),
  note: (scenario, body) => apiPost(`/cloudlab/scenarios/${encodeURIComponent(scenario)}/note`, body),
};
