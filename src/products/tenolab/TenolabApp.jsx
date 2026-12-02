import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchAuthSession, getCurrentUser, signOut } from "aws-amplify/auth";
import { apiGet, apiPut } from "../../api.js";
import { roleOf, isStaffRole } from "./role.js";
import { ENTRY_HTML } from "./entry/entryMarkup.js";
import { mountEntry } from "./entry/mountEntry.js";
import { entryAuth } from "./entry/entryAuth.js";
import { useLearning } from "../learning/useLearning.js";
import Shell, { LEARNER_NAV, AWS_NAV } from "./app/Shell.jsx";
import FirstSetup from "./app/FirstSetup.jsx";
import { ListPage, TopicPage } from "./app/Browse.jsx";
import Home from "./app/home/Home.jsx";
import { CourseDetail, FinalTestPage, LessonPage } from "./app/CoursePages.jsx";
import DrillPage from "./app/DrillPage.jsx";
import DrillList from "./app/drills/DrillList.jsx";
import AwsLabs from "./app/aws/AwsLabs.jsx";
import CasePage from "./app/CasePage.jsx";
import ManagePage, { ADMIN_NAV, adminSection } from "./app/manage/ManagePage.jsx";
import ClientPages, { CLIENT_NAV, clientSection } from "./app/company/CompanyPages.jsx";
import StudioPage from "./app/studio/StudioPage.jsx";
import AccountPlan from "./app/AccountPlan.jsx";
import RecordPage from "./app/RecordPage.jsx";
import ProfilePage from "./app/profile/ProfilePage.jsx";
import VerifyPrompt from "./app/profile/VerifyPrompt.jsx";
import { LoadError, Loading, setViewerRole, INDIVIDUAL_OPEN } from "./app/ui.jsx";
import { softTopic, submitContact, submitInquiry, useCases, useDrills, useLabProgress, useMe, useTopics, useNotices, markNoticeRead } from "./app/data.js";
import { NoticeDrawer } from "./app/notices/Notices.jsx";
import { caseModels, courseModels, drillModels } from "./app/model.js";
import "./app/app.css";
import "./app/leafit.css";

/* テノラボ（コース型、ADR 0024）の本体。LMS（TrainingApp）とは別の入口 lab.html で開く。
   CloudFront に SPA のフォールバックが無いので、画面は URL の # の後ろで切り替える。
     #/  #/login  #/try  #/quote          入口（モック tenolab-entry.html をそのまま載せる）
     #/home  #/topics/{id}                 ホーム・単元
     #/courses  #/drills  #/cases          一覧
     #/aws                                 AWS実習（本物の環境の演習。2026-11-19）
     #/courses/{id}[/lessons/{lid}[/{slide}] | /test | /result]
     #/drills/{id}  #/cases/{id}
     #/manage/…                            管理の画面（管理者だけ。ログインすると、管理者はここから始まる）
     #/company/…                           企業担当者の画面（自社の社員の習得状況・スキル・契約。企業担当者はここから始まる）
     #/studio[/course/{courseId}]           教材づくり（AIとチャットで作る。管理者だけ。外枠はモックどおり専用）
     #/account[?billing=success|cancel]    プランと支払い（個人だけ。ADR 0029）
     #/record                               学習の記録（PDF に出す。有料の人）
   「研修のみ」の契約の企業の人（/tenolab/me の elearning が false）は、ログアウトしてログインの画面に戻す（ADR 0025） */
// 入口の画面（紹介・法人・無料登録・規約。2026-10-20 に signup / business / terms / privacy / tokushoho を足した）
const ENTRY = new Set(["", "login", "signup", "business", "try", "quote", "terms", "privacy", "tokushoho"]);

function parseHash() {
  const h = (window.location.hash || "").replace(/^#\/?/, "").split("?")[0];
  const p = h.split("/").filter(Boolean).map(decodeURIComponent);
  if (!p.length || ENTRY.has(p[0])) return { page: "entry", view: p[0] || "" };
  if (p[0] === "home") return { page: "home" };
  if (p[0] === "account") return { page: "account" };
  if (p[0] === "record") return { page: "record" };
  if (p[0] === "profile") return { page: "profile" };
  if (p[0] === "topics" && p[1]) return { page: "topic", id: p[1] };
  if (p[0] === "courses" && !p[1]) return { page: "list", kind: "courses" };
  if (p[0] === "courses" && p[2] === "lessons" && p[3]) return { page: "lesson", id: p[1], lessonId: p[3], slideId: p[4] || null };
  if (p[0] === "courses" && (p[2] === "test" || p[2] === "result")) return { page: "test", id: p[1], mode: p[2] };
  if (p[0] === "courses") return { page: "course", id: p[1] };
  if (p[0] === "drills" && p[1]) return { page: "drill", id: p[1] };
  if (p[0] === "drills") return { page: "list", kind: "drills" };
  if (p[0] === "aws") return { page: "aws" };
  if (p[0] === "cases" && p[1]) return { page: "case", id: p[1] };
  if (p[0] === "cases") return { page: "list", kind: "cases" };
  if (p[0] === "manage") return { page: "manage", rest: p.slice(1) };
  if (p[0] === "company") return { page: "company", rest: p.slice(1) };
  if (p[0] === "studio") return { page: "studio", rest: p.slice(1) };
  return { page: "entry", view: "", anchor: p[0] };   // #how のようなページ内リンク
}
const NO_ELEARNING = "リーフィットを使える契約がありません。研修のご担当者にお問い合わせください。";
const startHash = role => (role === "admin" ? "#/manage" : role === "client" ? "#/company" : "#/home");
const SECTION = { home: "home", topic: "home", list: null, course: "courses", lesson: "courses", test: "courses", drill: "drills", case: "cases", aws: "aws" };

// 契約と公開の期間の外（2026-11-26）。始まる前・終わったあと
function GateClosed({ gate }) {
  const d = v => (v ? v.replaceAll("-", "/") : "");
  const before = gate.phase === "before" || (gate.openFrom && gate.phase === "active");
  return (
    <div className="card flat" style={{ padding: 24, marginTop: 24, display: "grid", gap: 8, maxWidth: 560 }} role="status">
      <b style={{ fontSize: 17 }}>{before ? "まだ始まっていません" : "ご利用の期間が終わりました"}</b>
      <span className="muted">{before ? `${d(gate.openFrom || gate.startDate) || "開始日"} から使えます。` : "続けて使うときは、お勤め先の研修のご担当者に聞いてください。"}</span>
    </div>
  );
}

export default function TenolabApp() {
  const [route, setRoute] = useState(parseHash);
  const [auth, setAuth] = useState({ state: "loading", name: "", email: "", role: "" }); // loading | in | out
  const [loginError, setLoginError] = useState("");

  useEffect(() => {
    const onHash = () => {
      const r = parseHash();
      setRoute(r);
      if (!r.anchor) window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const loadUser = useCallback(async () => {
    try {
      const u = await getCurrentUser();
      let idPayload = {};
      try { idPayload = (await fetchAuthSession())?.tokens?.idToken?.payload || {}; } catch (e) { console.warn("tenolab session load failed", e); }
      // Google で入ったときは signInDetails が無いので、IDトークンのメールを使う（2026-10-17）
      // プロフィールでメールアドレスを変えたら、ログインしたときの入力ではなく今のトークンのメールを出す（2026-11-30）
      const email = String(idPayload.email || "") || u?.signInDetails?.loginId || "";
      let name = email.split("@")[0] || "";
      let placeholder = false, nameEditable = false, profileEmail = "", issuePrefix = "";
      try {
        const p = await apiGet("/profile/me");
        if (p?.name) name = p.name;
        // まとめて発行した仮のIDの人は、はじめての設定へ（2026-10-16）
        placeholder = p?.placeholder === true;
        nameEditable = p?.nameEditable === true;
        profileEmail = String(p?.email || "");   // 発行したID（はじめての設定で、コードの画面から始めるかの見分けに使う）
        issuePrefix = String(p?.issuePrefix || ""); // 仮のIDのままかの見分け（ログイン時のお知らせ）
      } catch (e) {
        console.warn("tenolab profile load failed", e);   // 名前が取れなくてもログインは続ける
      }
      const role = roleOf(idPayload);
      // メールの確認がまだの人は、ユーザーメニューから確認できる（2026-11-30）
      const emailVerified = idPayload.email_verified === true || idPayload.email_verified === "true";
      setAuth({ state: "in", name: name || "あなた", email, role, placeholder, nameEditable, emailVerified, profileEmail, issuePrefix, authTime: idPayload.auth_time || "" });
      return role;
    } catch (e) {
      setAuth({ state: "out", name: "", email: "", role: "" });
      return null;
    }
  }, []);
  useEffect(() => { loadUser(); }, [loadUser]);

  // ログインが要る画面は、ログインしていなければログインへ。ログイン画面はログイン済みならホームへ
  useEffect(() => {
    if (auth.state === "out" && route.page !== "entry") window.location.hash = "#/login";
    if (auth.state === "in" && route.page === "entry" && route.view === "login") window.location.hash = startHash(auth.role);
  }, [auth.state, auth.role, route.page, route.view]);

  async function logout(message) {
    try { await signOut(); } catch (e) { /* 抜けられなくても入口へ戻す */ }
    setAuth({ state: "out", name: "", email: "", role: "" });
    setLoginError(typeof message === "string" ? message : "");
    window.location.hash = typeof message === "string" ? "#/login" : "#/";
  }
  // Google から戻ってきたら、パスワードでログインしたときと同じ確かめ方をする（2026-10-17、ADR 0028）
  const onLoggedInRef = useRef(null);
  onLoggedInRef.current = onLoggedIn;
  useEffect(() => entryAuth.onGoogleResult(async r => {
    if (r.error) { setLoginError(r.error); window.location.hash = "#/login"; return; }
    const msg = await onLoggedInRef.current();
    if (msg) { setLoginError(msg); window.location.hash = "#/login"; }
  }), []);

  // ログインしたら、先にテノラボを使える契約かを確かめる（ログイン済みにしてから確かめると、
  // いったんホームへ移ってからログインに戻り、ログインの画面が作り直されてしまう）。使えなければ文言を返す
  async function onLoggedIn() {
    const me = await apiGet("/tenolab/me").catch(() => null);
    if (me && me.elearning === false) {
      try { await signOut(); } catch (e) { /* 抜けられなくてもログインの画面のまま */ }
      return NO_ELEARNING;
    }
    const role = await loadUser();
    if (!role) return "";
    setLoginError("");
    window.location.hash = startHash(role);
    return "";
  }

  if (route.page === "entry") {
    return <EntryHost key={loginError} loginError={route.view === "login" ? loginError : ""} onLoggedIn={onLoggedIn} />;
  }
  if (auth.state !== "in") return <div className="tl-boot" role="status">読み込んでいます…</div>;
  if (auth.placeholder) {
    return <Shell nav={[]} name={auth.name} email={auth.email} role={auth.role} onLogout={logout}><FirstSetup name={auth.name} skippable issuedEmail={auth.profileEmail} onDone={async () => { await loadUser(); window.location.hash = "#/home"; }} /></Shell>;
  }
  const rename = auth.nameEditable ? async n => { await apiPut("/profile/me", { name: n }); await loadUser(); } : null;
  return <App route={route} auth={{ ...auth, rename, onEmailVerified: loadUser }} onLogout={logout} />;
}

/* 入口（紹介・ログイン・Java体験・お見積り）。モックの HTML と動きをそのまま載せる */
function EntryHost({ onLoggedIn, loginError }) {
  const ref = useRef(null);
  const loggedIn = useRef(onLoggedIn);
  loggedIn.current = onLoggedIn;
  useEffect(() => {
    const root = ref.current;
    root.innerHTML = ENTRY_HTML;
    // ページ内リンク（#how など）は、画面の切り替えと区別してスクロールにする
    const onClick = e => {
      const a = e.target.closest?.('a[href^="#"]');
      if (!a || !root.contains(a)) return;
      const href = a.getAttribute("href");
      if (href.startsWith("#/") || href === "#") return;
      e.preventDefault();
      const el = document.getElementById(href.slice(1));
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (el) el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
      else window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
    };
    root.addEventListener("click", onClick, true);
    let destroy = null;
    try {
      destroy = mountEntry(root, { auth: entryAuth, onLoggedIn: () => loggedIn.current(), submitInquiry, submitContact, loginError });
    } catch (e) {
      console.error("tenolab entry mount failed", e);
    }
    return () => {
      root.removeEventListener("click", onClick, true);
      if (typeof destroy === "function") destroy();
      root.innerHTML = "";
    };
  }, []);
  return <div ref={ref} className="tl-entry" />;
}

/* ログイン後 */
function App({ route, auth, onLogout }) {
  setViewerRole(auth.role);   // 有料の言い方（個人は Pro、企業の人は Premium）
  const staff = isStaffRole(auth.role);
  const admin = auth.role === "admin";
  const client = auth.role === "client";
  const lrn = useLearning(auth.role);
  const me = useMe(true);
  const topicsQ = useTopics(true);
  const drillsQ = useDrills(true);
  const casesQ = useCases(true);
  const progress = useLabProgress(true);
  const noticesQ = useNotices(true);
  const [noticeDrawer, setNoticeDrawer] = useState(null);   // null | { id }
  const noticeItems = noticesQ.data || [];
  const notices = useMemo(() => ({
    items: noticeItems,
    drawer: noticeDrawer,
    open: id => {
      setNoticeDrawer({ id: id || null });
      if (id && noticeItems.some(n => n.id === id && !n.read)) {
        noticesQ.setData(list => (list || []).map(n => (n.id === id ? { ...n, read: true } : n)));
        markNoticeRead(id).catch(() => {});
      }
    },
    close: () => setNoticeDrawer(null),
  }), [noticeItems, noticeDrawer]); // eslint-disable-line react-hooks/exhaustive-deps
  const [views, setViews] = useState({ courses: {}, drills: { screen: "home" }, cases: {} }); // 演習は単元別（次にやる・単元ごとの進み）から（2026-11-19）
  // 「戻る」用に、アプリの中で開いた画面を覚えておく（外から直接来たときは、決まった画面へ戻す）
  const prevHashes = useRef([]);
  const lastHash = useRef(window.location.hash);
  const goingBack = useRef(false);
  useEffect(() => {
    const onHash = () => {
      if (goingBack.current) goingBack.current = false;
      else { prevHashes.current.push(lastHash.current); if (prevHashes.current.length > 50) prevHashes.current.shift(); }
      lastHash.current = window.location.hash;
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const premium = !!me.data?.premium || staff;
  const rawTopics = useMemo(() => topicsQ.data || [], [topicsQ.data]);
  const topics = useMemo(() => rawTopics.map(softTopic), [rawTopics]);   // 受講生の画面は淡い色（管理・教材づくりは rawTopics）
  const rawCases = casesQ.data || [];
  const courses = useMemo(() => courseModels(lrn, topics, rawCases, premium), [lrn, topics, rawCases, premium]);
  const drills = useMemo(() => drillModels(drillsQ.data, topics, progress, premium), [drillsQ.data, topics, progress, premium]);
  const hasAws = drills.some(d => d.runtime === "aws");
  const cases = useMemo(() => caseModels(rawCases, topics, courses, premium), [rawCases, topics, courses, premium]);

  // 続きから：最後に開いたレッスン（修了していないコース）
  const resume = useMemo(() => {
    const entries = Object.entries(lrn.progress || {}).filter(([id, p]) => p?.lastLessonId && lrn.courseById(id) && lrn.getCourseState(id).status !== "completed");
    entries.sort((a, b) => String(b[1].lastAccessedAt || "").localeCompare(String(a[1].lastAccessedAt || "")));
    const [cid, p] = entries[0] || [];
    if (!cid) return null;
    const course = lrn.courseById(cid);
    const lesson = lrn.lessonsForCourse(cid).find(l => l.id === p.lastLessonId) || null;
    return { course, lesson, label: "レッスンの続きから", href: `#/courses/${cid}/lessons/${p.lastLessonId}` };
  }, [lrn]);

  const go = useCallback(href => { if (window.location.hash !== href) window.location.hash = href; }, []);
  const back = useCallback(fallback => {
    if (prevHashes.current.length) { prevHashes.current.pop(); goingBack.current = true; window.history.back(); }
    else go(fallback);
  }, [go]);

  // レッスンの最後の「演習へ」（2026-10-15）。演習一覧で、このレッスンに紐づいた演習を先頭に並べる
  const openLessonDrills = useCallback((course, lesson, nextLesson) => {
    const base = `#/courses/${encodeURIComponent(course.id)}`;
    // 演習一覧の単元の道のりを開き、このレッスンの段に印を付ける（単元に演習が無ければ単元別の画面になる）
    setViews(s => ({ ...s, drills: { ...s.drills, screen: "topic", topic: course.topic || "", q: "", lesson: {
      courseId: course.id, lessonId: lesson.id, title: `${course.title} ${lesson.title}`,
      back: `${base}/lessons/${encodeURIComponent(lesson.id)}`,
      next: nextLesson ? `${base}/lessons/${encodeURIComponent(nextLesson.id)}` : base, nextLabel: nextLesson ? "次のレッスンへ" : "コースへ戻る",
    } } }));
    go("#/drills");
  }, [go]);
  // AI の今月の残り（企業の人だけ。答えが返るたびに画面で 1 減らす。2026-11-26）
  const ai = !staff ? me.data?.ai || null : null;
  const spendAi = useCallback(() => me.setData(d => (d?.ai ? { ...d, ai: { ...d.ai, left: Math.max(0, d.ai.left - 1), usedMonth: d.ai.usedMonth + 1, usedDay: d.ai.usedDay + 1 } } : d)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const ctx = { lrn, topics, courses, drills, cases, premium, staff, go, back, progress, resume, reloadCases: casesQ.reload, notices, openLessonDrills, ai, spendAi };
  const noticeDrawerEl = <NoticeDrawer notices={notices} courseTitle={id => lrn.courseById?.(id)?.title || ""} onCourse={id => go(`#/courses/${id}`)} />;
  const loading = [topicsQ, me].some(q => q.state === "loading") || lrn.courseCatalogState === "loading";
  // 「研修のみ」の契約の人は入れない（ログイン済みのまま開いたときもここで戻す）
  const blocked = me.data && me.data.elearning === false && !staff;
  useEffect(() => { if (blocked) onLogout(NO_ELEARNING); }, [blocked]); // eslint-disable-line react-hooks/exhaustive-deps
  const failed = [topicsQ, me].find(q => q.state === "error");

  if (blocked) return <div className="tl-boot" role="status">読み込んでいます…</div>;
  // 管理の画面（管理者だけ）は黒い帯の外枠
  if (route.page === "manage" && admin) {
    return (
      <Shell variant="admin" nav={ADMIN_NAV} section={adminSection(route.rest)} name={auth.name} email={auth.email} role={auth.role} switchLink={["#/home", "受講生の画面で見る"]} onLogout={onLogout}>
        {failed ? <LoadError onRetry={() => { topicsQ.reload(); me.reload(); }} /> : loading ? <Loading /> : <ManagePage ctx={{ ...ctx, topics: rawTopics }} rest={route.rest} />}
      </Shell>
    );
  }

  // 教材づくり（管理者だけ）。外枠（ヘッダー）は画面の中に持つ
  if (route.page === "studio" && admin) {
    return failed ? <LoadError onRetry={() => { topicsQ.reload(); me.reload(); }} /> : loading ? <div className="tl-boot" role="status">読み込んでいます…</div> : <StudioPage key={route.rest.join("/")} ctx={{ ...ctx, topics: rawTopics }} rest={route.rest} />;
  }
  // 企業担当者の画面（企業担当者と、確かめたい管理者）
  if (route.page === "company" && (client || admin)) {
    return (
      <Shell variant="client" nav={CLIENT_NAV} section={clientSection(route.rest)} name={auth.name} email={auth.email} role={auth.role} switchLink={client ? ["#/home", "教材を見る"] : ["#/manage", "管理の画面"]} onLogout={onLogout} notices={notices}>
        <ClientPages rest={route.rest} go={go} notices={notices} />
        {noticeDrawerEl}
      </Shell>
    );
  }

  // 企業ごとの設定（2026-11-26）：契約と公開の期間の外は入れない。公開していない機能はメニューから外し、開いたら止める
  const gate = !staff ? me.data?.gate : null;
  const feat = !staff ? me.data?.features : null;
  const featOff = { courses: feat && !feat.lesson, drills: feat && !feat.drill, cases: feat && !feat.case, aws: feat && !feat.aws };
  const navList = (hasAws && !featOff.aws ? AWS_NAV : LEARNER_NAV).filter(([k]) => !featOff[k]);
  const pageKind = route.page === "list" ? route.kind : SECTION[route.page];
  let page;
  if (gate && !gate.view && !["account", "record", "profile"].includes(route.page)) page = <GateClosed gate={gate} />;
  else if (pageKind && featOff[pageKind]) page = <p className="muted" style={{ paddingTop: 24 }}>この機能は、お勤め先の契約では使えません。</p>;
  else if (route.page === "company") page = <p className="muted" style={{ paddingTop: 24 }}>この画面は企業担当者だけが使えます。</p>;
  else if (route.page === "manage") page = <p className="muted" style={{ paddingTop: 24 }}>この画面は管理者だけが使えます。</p>;
  else if (failed) page = <LoadError onRetry={() => { topicsQ.reload(); me.reload(); }} />;
  else if (loading) page = <Loading />;
  else if (lrn.courseCatalogState === "error" && ["home", "topic", "list", "course"].includes(route.page) && route.kind !== "drills" && route.kind !== "cases") page = <LoadError onRetry={() => window.location.reload()} what="コースを読み込めませんでした" />;
  else if (route.page === "home") page = <Home ctx={ctx} alert={(drillsQ.state === "error" || casesQ.state === "error" || progress.state === "error") && <LoadError onRetry={() => { drillsQ.reload(); casesQ.reload(); progress.reload(); }} what="演習・案件体験を読み込めませんでした" />} />;
  else if (route.page === "topic") page = <TopicPage ctx={ctx} topicId={route.id} />;
  else if (route.page === "list") {
    const q = route.kind === "drills" ? drillsQ : route.kind === "cases" ? casesQ : null;
    page = q?.state === "error" ? <LoadError onRetry={q.reload} />
      : q?.state === "loading" && !q.data ? <Loading />
        : route.kind === "drills" ? <DrillList ctx={ctx} view={views.drills} setView={v => setViews(s => ({ ...s, drills: v }))} />
          : <ListPage ctx={ctx} kind={route.kind} view={views[route.kind]} setView={v => setViews(s => ({ ...s, [route.kind]: v }))} />;
  }
  else if (route.page === "course") page = <CourseDetail ctx={ctx} courseId={route.id} />;
  else if (route.page === "lesson") page = <LessonPage ctx={ctx} courseId={route.id} lessonId={route.lessonId} slideId={route.slideId} />;
  else if (route.page === "test") page = <FinalTestPage ctx={ctx} courseId={route.id} mode={route.mode} />;
  else if (route.page === "drill") page = <DrillPage ctx={ctx} id={route.id} />;
  else if (route.page === "aws") page = drillsQ.state === "error" ? <LoadError onRetry={drillsQ.reload} /> : drillsQ.state === "loading" && !drillsQ.data ? <Loading /> : <AwsLabs ctx={ctx} />;
  else if (route.page === "case") page = <CasePage ctx={ctx} id={route.id} />;
  else if (route.page === "record") page = <RecordPage ctx={ctx} name={auth.name} email={auth.email} />;
  else if (route.page === "profile") page = <ProfilePage ctx={ctx} auth={auth} />;
  else if (route.page === "account") page = INDIVIDUAL_OPEN && auth.role === "individual" ? <AccountPlan />
    : <p className="muted" style={{ paddingTop: 24 }}>契約は、お勤め先の研修のご担当者が管理しています。</p>;

  return (
    <Shell nav={navList} section={route.page === "list" ? route.kind : route.page === "drill" && drills.find(d => d.id === route.id)?.runtime === "aws" ? "aws" : SECTION[route.page]} name={auth.name} email={auth.email} role={auth.role} switchLink={admin ? ["#/manage", "管理の画面"] : client ? ["#/company", "企業の画面"] : null} onLogout={() => onLogout()} onRename={auth.rename} emailVerified={auth.emailVerified} onEmailVerified={auth.onEmailVerified} notices={notices}>
      {page}
      {noticeDrawerEl}
      <VerifyPrompt auth={auth} go={go} page={route.page} />
    </Shell>
  );
}
