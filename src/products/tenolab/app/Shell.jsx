import React, { useEffect, useRef, useState } from "react";
import { confirmUserAttribute, fetchAuthSession, sendUserAttributeVerificationCode } from "aws-amplify/auth";
import { ICON_SPRITE, INDIVIDUAL_OPEN, LockToast } from "./ui.jsx";
import { LeafitLogo } from "./brand.jsx";
import { NoticeBell } from "./notices/Notices.jsx";
import { StepTabs } from "./steps/Steps.jsx";
import OpsGuide from "./OpsGuide.jsx";

/* ログイン後の外枠（モックの header.bar）。右上に名前とメニュー。
   受講生の画面：ホーム／学ぶ（コース）› 試す（演習）› 実践（案件体験）› 本物の環境（AWS実習）のタブ（steps/Steps.jsx、2026-11-19）。
   管理の画面（variant "admin"、モック tenolab-admin.html）：帯を黒にして受講生の画面と見分ける。
   企業担当者の画面（variant "client"）も黒い帯。右上のリンク（switchLink）で受講生の画面と行き来できる */
export const LEARNER_NAV = [["home", "ホーム", "#/home"], ["courses", "コース一覧", "#/courses"], ["drills", "演習一覧", "#/drills"], ["cases", "案件体験", "#/cases"]];
// AWS の実習があるときは「AWS実習」を4つ目の段（本物の環境）として最後に（2026-11-19、モック tenolab-nav.html）
export const AWS_NAV = [...LEARNER_NAV, ["aws", "AWS実習", "#/aws"]];
const ROLE_LABEL = { admin: "管理者", instructor: "講師", client: "企業担当者", trainee: "受講生", individual: "個人" };

const verifyErr = e => {
  const n = e?.name || "";
  if (n === "CodeMismatchException") return "コードがちがいます";
  if (n === "ExpiredCodeException") return "コードの期限切れ。送り直してください";
  if (n === "LimitExceededException" || n === "TooManyRequestsException") return "回数が多すぎます。しばらくしてから";
  return "うまくいきませんでした";
};

export default function Shell({ section, name, email, role, switchLink, onLogout, onRename, emailVerified = true, onEmailVerified, children, variant = "learner", nav = LEARNER_NAV, notices }) {
  const [open, setOpen] = useState(false);
  const [ops, setOps] = useState(false); // 操作について（受講生。2026-12-02 改修案 No.5）
  // メールアドレスの確認（はじめての設定で確認コードを省いた人。2026-11-30）
  const [verify, setVerify] = useState({ step: "", code: "", busy: false, err: "" });
  async function sendVerifyCode() {
    setVerify(v => ({ ...v, busy: true, err: "" }));
    try { await sendUserAttributeVerificationCode({ userAttributeKey: "email" }); setVerify({ step: "code", code: "", busy: false, err: "" }); }
    catch (er) { setVerify(v => ({ ...v, busy: false, err: verifyErr(er) })); }
  }
  async function confirmVerify(e) {
    e.preventDefault();
    if (!/^\d{6}$/.test(verify.code)) { setVerify(v => ({ ...v, err: "6けたの数字を入れてください" })); return; }
    setVerify(v => ({ ...v, busy: true, err: "" }));
    try {
      await confirmUserAttribute({ userAttributeKey: "email", confirmationCode: verify.code });
      await fetchAuthSession({ forceRefresh: true });
      setVerify({ step: "", code: "", busy: false, err: "" }); setOpen(false);
      await onEmailVerified?.();
    } catch (er) { setVerify(v => ({ ...v, busy: false, err: verifyErr(er) })); }
  }
  // 名前を変える（まとめて発行したアカウントの人だけ。2026-10-16）
  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  async function saveName(e) {
    e.preventDefault();
    const n = newName.trim();
    if (!n || renameBusy) return;
    setRenameBusy(true);
    try { await onRename(n); setRenaming(false); setOpen(false); } catch (er) { /* 失敗したら開いたまま */ } finally { setRenameBusy(false); }
  }
  const um = useRef(null), btn = useRef(null);
  const isAdminView = variant === "admin" || variant === "client";
  useEffect(() => {
    if (!open) return undefined;
    const onDoc = e => { if (um.current && !um.current.contains(e.target)) setOpen(false); };
    const onKey = e => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    document.addEventListener("click", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("click", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div className={`tl-course ${isAdminView ? "is-admin" : ""}`}>
      <span dangerouslySetInnerHTML={{ __html: ICON_SPRITE }} />
      <header className={`bar ${isAdminView ? "admin" : ""}`}>
        <div className="wrap">
          <a className="logo" href={variant === "admin" ? "#/manage" : variant === "client" ? "#/company" : "#/home"} style={{ textDecoration: "none", color: "inherit" }}><LeafitLogo size={30} dark={isAdminView} /></a>
          {isAdminView && <span className="mode">{variant === "client" ? "CLIENT" : "ADMIN"}</span>}
          {variant === "learner" ? (nav.length > 0 && <StepTabs nav={nav} section={section} />) : (
            <nav className="nav" aria-label="画面">
              {nav.map(([k, label, href, count]) => <a key={k} href={href} aria-current={section === k ? "page" : undefined} className="navlink">{label}{count ? <span className="n">{count}</span> : null}</a>)}
            </nav>
          )}
          <div className="me">
            {switchLink && <a className="switch" href={switchLink[0]}>{switchLink[1]}</a>}
            {notices && variant !== "admin" && <NoticeBell notices={notices} dark={isAdminView} />}
            <div className="um" ref={um}>
              <button type="button" className="um-btn" aria-haspopup="menu" aria-expanded={open} ref={btn} onClick={e => { e.stopPropagation(); setOpen(o => !o); }}>
                <span className="um-name"><b>{name}</b><small>{ROLE_LABEL[role] || "受講生"}</small></span>
                <svg className="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
              </button>
              <div className="um-menu" role="menu" hidden={!open}>
                <div className="um-head"><b>{name}</b>{email && <small>{email}{!emailVerified && <span className="um-unv">未確認</span>}</small>}</div>
                {/* 受講生の画面は、名前・メール・パスワードをプロフィールにまとめる（2026-11-30） */}
                {variant === "learner" && <a role="menuitem" className="um-item" href="#/profile" onClick={() => setOpen(false)}>プロフィール{!emailVerified && <span className="um-dot" aria-label="メールアドレスが未確認です" />}</a>}
                {variant !== "learner" && !emailVerified && email && onEmailVerified && (verify.step === "code"
                  ? <form onSubmit={confirmVerify} className="um-verify">
                      <label className="um-verify-l" htmlFor="um-code">{email} に届いたコード</label>
                      <input id="um-code" inputMode="numeric" autoComplete="one-time-code" autoFocus placeholder="123456" value={verify.code} onChange={e => setVerify(v => ({ ...v, code: e.target.value.replace(/\D/g, "").slice(0, 6), err: "" }))} />
                      {verify.err && <span className="um-verify-err" role="alert">{verify.err}</span>}
                      <span className="um-verify-row"><button type="button" className="btn ghost" disabled={verify.busy} onClick={sendVerifyCode}>送り直す</button><button type="submit" className="btn" disabled={verify.busy}>{verify.busy ? "確かめています…" : "確認する"}</button></span>
                    </form>
                  : <>
                      <button type="button" role="menuitem" className="um-item" disabled={verify.busy} onClick={sendVerifyCode}>{verify.busy ? "送っています…" : "メールアドレスを確認する"}</button>
                      {verify.err && <span className="um-verify-err" role="alert" style={{ padding: "0 12px 8px" }}>{verify.err}</span>}
                    </>)}
                {variant !== "learner" && onRename && (renaming
                  ? <form onSubmit={saveName} style={{ display: "grid", gap: 6, padding: "8px 12px" }}><input id="um-rename" aria-label="新しい名前" value={newName} autoFocus onChange={e => setNewName(e.target.value.slice(0, 40))} /><span style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}><button type="button" className="btn ghost" onClick={() => setRenaming(false)}>やめる</button><button type="submit" className="btn" disabled={renameBusy || !newName.trim()}>{renameBusy ? "保存しています…" : "保存"}</button></span></form>
                  : <button type="button" role="menuitem" className="um-item" onClick={() => { setNewName(name || ""); setRenaming(true); }}>名前を変える</button>)}
                {variant === "learner" && <a role="menuitem" className="um-item" href="#/record" onClick={() => setOpen(false)}>学習の記録</a>}
                {variant === "learner" && <button type="button" role="menuitem" className="um-item" onClick={() => { setOpen(false); setOps(true); }}>操作について</button>}
                {INDIVIDUAL_OPEN && role === "individual" && <a role="menuitem" className="um-item" href="#/account" onClick={() => setOpen(false)}>プランと支払い</a>}
                <button type="button" role="menuitem" className="um-out" onClick={() => { setOpen(false); onLogout(); }}>ログアウト</button>
              </div>
            </div>
          </div>
        </div>
      </header>
      <main className="wrap" id="app">{children}</main>
      {variant === "learner" && <LockToast />}
      {ops && <OpsGuide onClose={() => setOps(false)} />}
    </div>
  );
}
