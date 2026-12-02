import React, { useCallback, useEffect, useMemo, useState } from "react";
import { confirmUserAttribute, fetchAuthSession, sendUserAttributeVerificationCode, updatePassword, updateUserAttributes } from "aws-amplify/auth";
import { apiGet, apiPut } from "../../../../api.js";
import { Ic, LockChip } from "../ui.jsx";
import { PROFILE_INTENT_KEY } from "./VerifyPrompt.jsx";
import "./profile.css";

/* プロフィール（2026-11-30、モック docs/design/mockups/leafit-2026-11/leafit-profile.html）
   #/profile。右上のメニューから。左：お名前・メールアドレス（確認・変更）・パスワード、右：ご契約・今月の利用（回数と時間だけ。金額は出さない）。
   メールの確認がまだの人は、パスワードを忘れたときに再設定できないので、パスワードの欄でも確認をすすめる。
   API：/profile/me（企業名・プラン）、/tenolab/me/usage（期間・AI の回数・AWS の時間） */
const PLAN = { standard: "スタンダード", premium: "Premium", basic: "ベーシック" };
const MAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RULES = [["len", "8文字以上", v => v.length >= 8], ["up", "英大文字", v => /[A-Z]/.test(v)], ["lo", "英小文字", v => /[a-z]/.test(v)], ["num", "数字", v => /\d/.test(v)], ["sym", "記号", v => /[^A-Za-z0-9]/.test(v)]];
const slash = s => (s ? String(s).slice(0, 10).replace(/-/g, "/") : "");
const todayJst = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const hours = m => Math.round((Number(m) || 0) / 6) / 10;
const errText = e => {
  const n = e?.name || "";
  if (n === "AliasExistsException") return "このメールアドレスはもう使われています。";
  if (n === "CodeMismatchException") return "認証コードがちがいます。";
  if (n === "ExpiredCodeException") return "認証コードの期限が切れました。送り直してください。";
  if (n === "NotAuthorizedException") return "今のパスワードがちがいます。";
  if (n === "InvalidPasswordException") return "新しいパスワードの条件を満たしていません。";
  if (n === "LimitExceededException" || n === "TooManyRequestsException") return "回数が多すぎます。しばらくしてからお試しください。";
  if (n === "InvalidParameterException") return "入力の形が正しくありません。";
  return e?.errorMessage || e?.message || "うまくいきませんでした。もう一度お試しください。";
};

function Msg({ m }) {
  if (!m?.text) return null;
  return <div className={`pf-msg ${m.kind}`} role={m.kind === "ng" ? "alert" : "status"}>{m.text}</div>;
}

export default function ProfilePage({ ctx, auth }) {
  const verified = !!auth.emailVerified;
  const reloadAuth = auth.onEmailVerified;
  const [info, setInfo] = useState({ state: "loading" });
  const load = useCallback(() => {
    setInfo(x => ({ ...x, state: "loading" }));
    Promise.all([apiGet("/profile/me").catch(() => null), apiGet("/tenolab/me/usage").catch(() => null)])
      .then(([p, u]) => setInfo({ state: p || u ? "ok" : "error", p: p || {}, u: u || {} }));
  }, []);
  useEffect(() => { load(); }, [load]);

  /* お名前 */
  const [name, setName] = useState(auth.name || "");
  const [nameMsg, setNameMsg] = useState(null);
  const [nameBusy, setNameBusy] = useState(false);
  async function saveName(e) {
    e.preventDefault();
    const n = name.trim();
    if (!n || nameBusy) return;
    setNameBusy(true); setNameMsg(null);
    try { await auth.rename(n); setNameMsg({ kind: "ok", text: "お名前を保存しました。" }); }
    catch (er) { setNameMsg({ kind: "ng", text: errText(er) }); } finally { setNameBusy(false); }
  }

  /* メールアドレス（2026-12-02 モック leafit-profile-mail.html の B）
     状態：仮のアドレス（発行されたまま。メールは届かない）→「登録する」／未認証 →「認証コードを送る」「別のアドレスにする」／認証済み →「変更する」。
     ボタンを押すと、ボタンの代わりに枠が開く（① アドレス → ② 認証コード）。閉じるのは「やめる」だけ */
  const temp = !!auth.issuePrefix && String(auth.email || "").toLowerCase().startsWith(`${String(auth.issuePrefix).toLowerCase()}-`);
  const mailState = temp ? "temp" : verified ? "ok" : "unver";
  const [mail, setMail] = useState({ open: "", flow: "", code: "", next: "", sentTo: "", busy: false });
  const [mailMsg, setMailMsg] = useState(null);
  const syncProfile = async () => { await fetchAuthSession({ forceRefresh: true }); await apiPut("/profile/me", {}).catch(() => {}); await reloadAuth?.(); };
  const openAddr = () => { setMail(m => ({ ...m, open: "addr", flow: "addr", next: "", code: "" })); setMailMsg(null); setTimeout(() => document.getElementById("pf-newmail")?.focus(), 30); };
  const closeMail = () => { setMail(m => ({ ...m, open: "", flow: "", code: "", next: "" })); setMailMsg(null); };
  async function sendCode(again = false) {
    setMail(m => ({ ...m, busy: true })); setMailMsg(null);
    try {
      await sendUserAttributeVerificationCode({ userAttributeKey: "email" });
      setMail(m => ({ ...m, open: "code", flow: again ? m.flow : "send", sentTo: auth.email, code: "", busy: false }));
      if (again) setMailMsg({ kind: "ok", text: `${auth.email} にもう一度送りました。` });
      setTimeout(() => document.getElementById("pf-code")?.focus(), 30);
    } catch (er) { setMail(m => ({ ...m, busy: false })); setMailMsg({ kind: "ng", text: errText(er) }); }
  }
  async function confirmCode(e) {
    e.preventDefault();
    if (!/^\d{6}$/.test(mail.code)) { setMailMsg({ kind: "ng", text: "6 けたの数字を入れてください。" }); return; }
    setMail(m => ({ ...m, busy: true })); setMailMsg(null);
    try { await confirmUserAttribute({ userAttributeKey: "email", confirmationCode: mail.code }); await syncProfile(); setMail({ open: "", flow: "", code: "", next: "", sentTo: "", busy: false }); setMailMsg({ kind: "ok", text: "認証しました。" }); }
    catch (er) { setMail(m => ({ ...m, busy: false })); setMailMsg({ kind: "ng", text: errText(er) }); }
  }
  // ログイン時のお知らせから来たとき：登録（アドレスの枠を開く）／確認（コードを送る）の状態で開く（2026-12-01）
  useEffect(() => {
    let intent = "";
    try { intent = sessionStorage.getItem(PROFILE_INTENT_KEY) || ""; sessionStorage.removeItem(PROFILE_INTENT_KEY); } catch (e) { /* 無くても開ける */ }
    if (!intent || verified) return;
    if (intent === "change") openAddr();
    if (intent === "verify") sendCode();
    setTimeout(() => document.getElementById("pf-h-mail")?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function changeMail(e) {
    e.preventDefault();
    const m2 = mail.next.trim().toLowerCase();
    if (!MAIL_RE.test(m2)) { setMailMsg({ kind: "ng", text: "メールアドレスの形を確かめてください。" }); return; }
    if (m2 === String(auth.email || "").toLowerCase()) { setMailMsg({ kind: "ng", text: "今と同じメールアドレスです。" }); return; }
    setMail(m => ({ ...m, busy: true })); setMailMsg(null);
    try {
      await updateUserAttributes({ userAttributes: { email: m2 } });
      await syncProfile();
      setMail(m => ({ ...m, open: "code", sentTo: m2, code: "", busy: false }));
      setTimeout(() => document.getElementById("pf-code")?.focus(), 30);
    } catch (er) { setMail(m => ({ ...m, busy: false })); setMailMsg({ kind: "ng", text: errText(er) }); }
  }

  /* パスワード */
  const [pw, setPw] = useState({ cur: "", nw: "", nw2: "", busy: false });
  const [pwMsg, setPwMsg] = useState(null);
  const ruleOk = RULES.map(([k, , f]) => [k, f(pw.nw)]);
  const pwReady = pw.cur && ruleOk.every(([, ok]) => ok) && pw.nw === pw.nw2;
  async function savePw(e) {
    e.preventDefault();
    if (!pwReady || pw.busy) return;
    setPw(p => ({ ...p, busy: true })); setPwMsg(null);
    try { await updatePassword({ oldPassword: pw.cur, newPassword: pw.nw }); setPw({ cur: "", nw: "", nw2: "", busy: false }); setPwMsg({ kind: "ok", text: "パスワードを変更しました。" }); }
    catch (er) { setPw(p => ({ ...p, busy: false })); setPwMsg({ kind: "ng", text: errText(er) }); }
  }

  /* ご契約・使える教材 */
  const gate = info.u?.gate || null;
  const today = todayJst();
  const period = gate && (gate.startDate || gate.endDate) ? (() => {
    const s = gate.startDate, e = gate.endDate;
    const left = e ? daysBetween(today, e) : null;
    const total = s && e ? Math.max(1, daysBetween(s, e) + 1) : 0;
    const pct = total ? Math.max(0, Math.min(100, ((daysBetween(s, today) + 1) / total) * 100)) : 0;
    return { s, e, left, pct, before: s && today < s };
  })() : null;
  const mats = useMemo(() => {
    const openCourses = (ctx.courses || []).filter(c => !c.locked);
    const openDrills = (ctx.drills || []).filter(d => !d.locked && d.runtime !== "aws");
    const byTopic = new Map();
    for (const d of openDrills) { const t = d.topicObj?.name || "その他"; byTopic.set(t, (byTopic.get(t) || 0) + 1); }
    const anyLocked = [...(ctx.courses || []), ...(ctx.drills || []), ...(ctx.cases || [])].some(x => x.locked);
    return { courses: openCourses.map(c => c.title), drills: [...byTopic.entries()], anyLocked };
  }, [ctx.courses, ctx.drills, ctx.cases]);
  const plan = info.u?.plan || info.p?.learningPlan || null;
  const ai = info.u?.ai || null, aws = info.u?.aws || null;
  const hasAwsLabs = (ctx.drills || []).some(d => d.runtime === "aws");
  const awsLocked = hasAwsLabs && (ctx.drills || []).filter(d => d.runtime === "aws").every(d => d.locked);
  const month = today.slice(0, 7).replace("-", "/");

  return (
    <div className="pf">
      <div className="pf-ey">PROFILE</div>
      <h1 className="pf-h1">プロフィール</h1>
      <div className="pf-grid">
        <div className="pf-col">
          <section className="pf-card" aria-labelledby="pf-h-name">
            <h2 id="pf-h-name"><span className="ic"><Ic id="user" /></span>お名前</h2>
            {auth.rename ? (
              <form onSubmit={saveName} className="pf-form">
                <label className="pf-field"><span>表示する名前</span><input id="pf-name" value={name} maxLength={40} onChange={e => setName(e.target.value)} autoComplete="name" /></label>
                <div className="pf-row end"><button type="submit" className="btn" disabled={nameBusy || !name.trim() || name.trim() === auth.name}>{nameBusy ? "保存しています…" : "保存"}</button></div>
              </form>
            ) : <p className="pf-val">{auth.name}</p>}
            <Msg m={nameMsg} />
          </section>

          <section className="pf-card" aria-labelledby="pf-h-mail">
            <h2 id="pf-h-mail"><span className="ic"><Ic id="mail" /></span>メールアドレス
              <span className="r">{mailState === "temp" ? <span className="pf-chip temp">仮のアドレス</span> : mailState === "ok" ? <span className="pf-chip ok"><Ic id="check" />認証済み</span> : <span className="pf-chip warn">未認証</span>}</span></h2>
            <div className={`pf-mail ${mailState === "temp" ? "temp" : ""}`}>
              <span className="addr">{auth.email}</span>
              {mailState === "temp" && <span className="pf-mail-tag">メールは届きません</span>}
            </div>
            {!mail.open && (
              <div className="pf-acts">
                {mailState === "temp" && <button type="button" className="btn lime" disabled={mail.busy} onClick={openAddr}>メールアドレスを登録する</button>}
                {mailState === "unver" && <>
                  <button type="button" className="btn lime" disabled={mail.busy} onClick={() => sendCode()}>{mail.busy ? "送っています…" : "認証コードを送る"}</button>
                  <button type="button" className="btn ghost" disabled={mail.busy} onClick={openAddr}>別のアドレスにする</button>
                </>}
                {mailState === "ok" && <button type="button" className="btn ghost" disabled={mail.busy} onClick={openAddr}>メールアドレスを変更する</button>}
              </div>
            )}
            {mail.open && (
              <form onSubmit={mail.open === "addr" ? changeMail : confirmCode} className="pf-flow">
                {mail.flow === "addr" && (
                  <div className="pf-steps" aria-hidden="true">
                    <span className={`s ${mail.open === "addr" ? "on" : "did"}`}><span className="n">{mail.open === "addr" ? "1" : "✓"}</span>{mailState === "temp" ? "アドレス" : "新しいアドレス"}</span>
                    <span className="bar" />
                    <span className={`s ${mail.open === "code" ? "on" : ""}`}><span className="n">2</span>認証コード</span>
                  </div>
                )}
                {mail.open === "addr" ? <>
                  <label className="pf-field"><span>{mailState === "temp" ? "メールアドレス" : "新しいメールアドレス"}</span><input id="pf-newmail" type="email" autoComplete="email" placeholder="name@example.co.jp" value={mail.next} onChange={e => setMail(m => ({ ...m, next: e.target.value }))} /></label>
                  <div className="pf-row">
                    <button type="button" className="btn ghost" disabled={mail.busy} onClick={closeMail}>やめる</button>
                    <span className="sp" />
                    <button type="submit" className="btn dark" disabled={mail.busy}>{mail.busy ? "送っています…" : "認証コードを送る"}</button>
                  </div>
                </> : <>
                  <label className="pf-field"><span><span className="mono">{mail.sentTo || auth.email}</span> に届いた 6 けたのコード</span><input id="pf-code" className="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" value={mail.code} onChange={e => setMail(m => ({ ...m, code: e.target.value.replace(/\D/g, "").slice(0, 6) }))} /></label>
                  <div className="pf-row">
                    <button type="button" className="pf-link" disabled={mail.busy} onClick={() => sendCode(true)}>送り直す</button>
                    {mail.flow === "addr" && <button type="button" className="pf-link" disabled={mail.busy} onClick={() => { setMail(m => ({ ...m, open: "addr", next: m.sentTo, code: "" })); setMailMsg(null); }}>アドレスを直す</button>}
                    <span className="sp" />
                    <button type="button" className="btn ghost" disabled={mail.busy} onClick={closeMail}>やめる</button>
                    <button type="submit" className="btn dark" disabled={mail.busy}>{mail.busy ? "確かめています…" : "認証する"}</button>
                  </div>
                </>}
              </form>
            )}
            <Msg m={mailMsg} />
            <p className="pf-hint">ログインに使います</p>
          </section>

          <section className="pf-card" aria-labelledby="pf-h-pw">
            <h2 id="pf-h-pw"><span className="ic"><Ic id="key" /></span>パスワード</h2>
            {!verified && (
              <div className="pf-warn">
                <span className="k">!</span>
                <p>{mailState === "temp" ? "メールアドレスが仮のままのため" : "メールアドレスが未認証のため"}、パスワードを忘れたときに再設定できません。</p>
                <button type="button" className="btn lime" disabled={mail.busy} onClick={() => { if (mailState === "temp") openAddr(); else sendCode(); document.getElementById("pf-h-mail")?.scrollIntoView({ behavior: "smooth", block: "center" }); }}>{mailState === "temp" ? "メールアドレスを登録する" : "認証コードを送る"}</button>
              </div>
            )}
            <form onSubmit={savePw} className="pf-form">
              <label className="pf-field"><span>今のパスワード</span><input id="pf-cur" type="password" autoComplete="current-password" value={pw.cur} onChange={e => setPw(p => ({ ...p, cur: e.target.value }))} /></label>
              <label className="pf-field"><span>新しいパスワード</span><input id="pf-new" type="password" autoComplete="new-password" value={pw.nw} onChange={e => setPw(p => ({ ...p, nw: e.target.value }))} /></label>
              <div className="pf-rules">{RULES.map(([k, l], i) => <span key={k} className={ruleOk[i][1] ? "on" : ""}>{l}</span>)}</div>
              <label className="pf-field"><span>新しいパスワード（もう一度）</span><input id="pf-new2" type="password" autoComplete="new-password" value={pw.nw2} onChange={e => setPw(p => ({ ...p, nw2: e.target.value }))} /></label>
              <div className="pf-row between">
                <span className={`pf-forgot ${verified ? "ok" : ""}`}>{verified ? <><Ic id="check" />パスワードを忘れたときの再設定：メールで再設定できます</> : <><Ic id="lock" />パスワードを忘れたときの再設定：使えません</>}</span>
                <button type="submit" className="btn" disabled={!pwReady || pw.busy}>{pw.busy ? "変更しています…" : "変更する"}</button>
              </div>
            </form>
            <Msg m={pwMsg} />
          </section>
        </div>

        <div className="pf-col">
          <section className="pf-card" aria-labelledby="pf-h-ct">
            <h2 id="pf-h-ct"><span className="ic"><Ic id="slide" /></span>ご契約</h2>
            {info.state === "loading" ? <p className="pf-hint">読み込んでいます…</p>
              : info.state === "error" ? <p className="pf-hint">確認できません <button type="button" className="btn ghost sm" onClick={load}>もう一度</button></p> : (
                <dl className="pf-ct">
                  {info.p?.companyName && <div><dt>企業</dt><dd>{info.p.companyName}</dd></div>}
                  <div><dt>プラン</dt><dd>{PLAN[plan] || "—"}</dd></div>
                  {period && (
                    <div><dt>使える期間</dt><dd className="pf-period">
                      <span className="d"><span className="num">{slash(period.s) || "—"} 〜 {slash(period.e) || "—"}</span>
                        {period.before ? <span className="pf-chip warn">{slash(period.s)} から</span> : period.left != null && (period.left >= 0 ? <span className={`pf-chip ${period.left <= 7 ? "warn" : "ok"}`}>あと {period.left + 1} 日</span> : <span className="pf-chip warn">終了</span>)}</span>
                      {period.s && period.e && <><span className="pf-track" aria-hidden="true"><i style={{ width: `${period.before ? 0 : period.pct}%` }} /></span>
                        <span className="pf-track-l num"><span>{slash(period.s).slice(5)}</span><span>{slash(period.e).slice(5)}</span></span></>}
                    </dd></div>
                  )}
                  <div><dt>使える教材</dt><dd className="pf-mats-w">
                    {mats.courses.length + mats.drills.length > 0 ? (
                      <span className="pf-mats">{mats.courses.map(t => <span key={`c-${t}`}>{t}（コース）</span>)}{mats.drills.map(([t, n]) => <span key={`d-${t}`}>{t}（演習 {n}問）</span>)}</span>
                    ) : <span className="pf-hint">—</span>}
                    {mats.anyLocked && <span className="pf-lk"><LockChip sm /></span>}
                  </dd></div>
                  <div><dt>種類</dt><dd>{{ trainee: "受講生", client: "企業担当者", individual: "個人" }[auth.role] || "受講生"}</dd></div>
                </dl>
              )}
          </section>

          {info.state === "ok" && (ai || aws || awsLocked) && (
            <section className="pf-card" aria-labelledby="pf-h-use">
              <h2 id="pf-h-use"><span className="ic"><Ic id="chart" /></span>今月の利用<span className="r num pf-month">{month}</span></h2>
              {ai && <Use title="AI" sub="質問・採点・講評" unit="回" used={ai.usedMonth} limit={ai.perMonth} dayUsed={ai.usedDay} dayLimit={ai.perDay} />}
              {awsLocked || (hasAwsLabs && !aws && !info.u?.premium) ? (
                <div className="pf-use"><div className="uh"><b>AWS 実習</b><small>環境を動かした時間</small></div><LockChip sm /></div>
              ) : aws && hasAwsLabs && <Use title="AWS 実習" sub="環境を動かした時間" unit="時間" used={hours(aws.used)} limit={hours((aws.limit || 0) + (aws.extra || 0))} dayUsed={aws.dayLimit != null ? hours(aws.dayUsed) : null} dayLimit={aws.dayLimit != null ? hours(aws.dayLimit) : null} />}
              <p className="pf-hint">毎月1日にもどります</p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function Use({ title, sub, unit, used, limit, dayUsed, dayLimit }) {
  const u = Number(used) || 0, l = Number(limit) || 0;
  const pct = l ? Math.min(100, (u / l) * 100) : 0;
  const left = Math.max(0, Math.round((l - u) * 10) / 10);
  return (
    <div className="pf-use">
      <div className="uh"><b>{title}</b><small>{sub}</small><span className="un num"><b>{u}</b> / {l} {unit}</span></div>
      <span className="pf-track" aria-hidden="true"><i className={pct >= 90 ? "hot" : ""} style={{ width: `${pct}%` }} /></span>
      <div className="ud">{dayLimit != null ? <span>今日 <b className="num">{dayUsed}</b> / {dayLimit} {unit}</span> : <span />}<span>のこり <b className="num">{left}</b> {unit}</span></div>
    </div>
  );
}
