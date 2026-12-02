import React, { useEffect, useState } from "react";
import { confirmUserAttribute, fetchAuthSession, fetchUserAttributes, sendUserAttributeVerificationCode, updateUserAttributes } from "aws-amplify/auth";
import { apiPut } from "../../../api.js";

/* はじめての設定（2026-10-16）。管理者がまとめて発行した仮のIDで入った人は、パスワードを変えたあと、ここで名前とメールアドレスを登録する。
   リーフィット（2026-12-01）：メールに届く確認コードを入れて始めるのが基本。届かなければ、その場で「メールアドレスを直す」「送り直す」。
   skippable のときは「メールの確認をスキップ」も出す（パスワードを忘れたときに再設定できない旨を確かめてから）。
   - 入力の画面でスキップ：ログインIDは発行した仮のアドレスのまま
   - コードの画面でスキップ：入れたアドレスでログインでき、確認はあとでプロフィールから
   noCode（LMS）：確認コードなしで登録する（管理者がメールを直せて、仮パスワードも出せるため）。
   途中でやめても、次にログインしたときにここへ戻る（profile.placeholder が外れるまで）。
   アドレスを変えてコードを入れずにやめた人は、コードの画面から（issuedEmail＝発行したID と今のメールがちがい、未確認のとき） */
const PLACEHOLDER = /@id\.devhub-lms\.com$/i;
const MAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROW = { display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end", alignItems: "center" };
const SKIP_NOTE = "メールアドレスを確認しないと、パスワードを忘れたときに再設定できません。あとでプロフィールから登録・確認できます。";
const errText = e => {
  const n = e?.name || "";
  if (n === "AliasExistsException") return "このメールアドレスはもう使われています。別のメールアドレスを入れてください。";
  if (n === "CodeMismatchException") return "確認コードがちがいます。メールの6けたの数字を入れてください。";
  if (n === "ExpiredCodeException") return "確認コードの期限が切れました。「コードを送り直す」を押してください。";
  if (n === "LimitExceededException" || n === "TooManyRequestsException") return "回数が多すぎます。しばらくしてからもう一度お試しください。";
  if (n === "InvalidParameterException") return "メールアドレスの形が正しくありません。";
  return e?.errorMessage || e?.message || "うまくいきませんでした。もう一度お試しください。";
};

export default function FirstSetup({ name: initialName, onDone, noCode = false, skippable = false, issuedEmail = "" }) {
  const [issued, setIssued] = useState(String(issuedEmail || "").toLowerCase());
  const [step, setStep] = useState("loading");
  const [name, setName] = useState(/^受講者\d*$/.test(initialName || "") ? "" : initialName || "");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [skipAsk, setSkipAsk] = useState(false);
  const [msg, setMsg] = useState({ kind: "", text: "" });

  useEffect(() => {
    fetchUserAttributes().then(a => {
      const cur = String(a?.email || "").toLowerCase();
      const iss = String(issuedEmail || "").toLowerCase() || cur;
      setIssued(iss);
      if (!noCode && cur && cur !== iss && !PLACEHOLDER.test(cur) && a.email_verified !== "true") { setEmail(cur); setStep("code"); }
      else setStep("form");
    }).catch(() => setStep("form"));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const needName = () => { if (name.trim()) return true; setMsg({ kind: "ng", text: "お名前を入れてください。" }); return false; };

  async function sendForm(e) {
    e.preventDefault();
    const n = name.trim(), m = email.trim().toLowerCase();
    if (!needName()) return;
    if (!MAIL_RE.test(m) || PLACEHOLDER.test(m) || m === issued) { setMsg({ kind: "ng", text: "ふだん使うメールアドレスを入れてください。" }); return; }
    setBusy(true); setMsg({ kind: "", text: "" }); setSkipAsk(false);
    if (noCode) {
      try {
        await apiPut("/profile/me/email", { email: m, name: n });
        await fetchAuthSession({ forceRefresh: true });
        onDone?.();
      } catch (er) { setMsg({ kind: "ng", text: errText(er) }); setBusy(false); }
      return;
    }
    try {
      // 名前は確かめたあとにまとめて保存する（先に保存すると、仮の印が外れてこの画面に戻らなくなる）
      await updateUserAttributes({ userAttributes: { email: m } });
      setEmail(m); setStep("code"); setCode("");
      setMsg({ kind: "ok", text: `${m} に確認コードを送りました。` });
    } catch (er) { setMsg({ kind: "ng", text: errText(er) }); } finally { setBusy(false); }
  }
  async function sendCode(e) {
    e.preventDefault();
    if (!needName()) return;
    if (!/^\d{6}$/.test(code.trim())) { setMsg({ kind: "ng", text: "メールに届いた6けたの数字を入れてください。" }); return; }
    setBusy(true); setMsg({ kind: "", text: "" });
    try {
      await confirmUserAttribute({ userAttributeKey: "email", confirmationCode: code.trim() });
      await fetchAuthSession({ forceRefresh: true });
      await apiPut("/profile/me", { name: name.trim() });
      onDone?.();
    } catch (er) { setMsg({ kind: "ng", text: errText(er) }); setBusy(false); }
  }
  async function resend() {
    setBusy(true); setMsg({ kind: "", text: "" });
    try { await sendUserAttributeVerificationCode({ userAttributeKey: "email" }); setMsg({ kind: "ok", text: `${email} に確認コードを送り直しました。` }); }
    catch (er) { setMsg({ kind: "ng", text: errText(er) }); } finally { setBusy(false); }
  }
  // メールの確認をスキップして始める（入力の画面：仮のIDのまま／コードの画面：入れたアドレスで、確認はあとで）
  async function skip() {
    if (!needName()) return;
    setBusy(true); setMsg({ kind: "", text: "" });
    try {
      await fetchAuthSession({ forceRefresh: true });
      await apiPut("/profile/me", { name: name.trim(), skipEmail: true });
      onDone?.();
    } catch (er) { setMsg({ kind: "ng", text: errText(er) }); setBusy(false); }
  }

  const skipBox = skippable && (skipAsk ? (
    <div className="fs-skip" role="alertdialog" aria-labelledby="fs-skip-t">
      <b id="fs-skip-t">メールの確認をスキップしますか？</b>
      <p>{SKIP_NOTE}</p>
      {step === "form" && issued && <p className="muted">ログインIDは今のまま（<span className="mono">{issued}</span>）です。</p>}
      <div style={ROW}><button type="button" className="btn ghost" disabled={busy} onClick={() => setSkipAsk(false)}>戻る</button><button type="button" className="btn" disabled={busy} onClick={skip}>{busy ? "はじめています…" : "スキップしてはじめる"}</button></div>
    </div>
  ) : <button type="button" className="fs-skiplink" disabled={busy} onClick={() => { setSkipAsk(true); setMsg({ kind: "", text: "" }); }}>メールの確認をスキップ</button>);

  return (
    <section className="card fs-card" style={{ maxWidth: 520, margin: "32px auto", padding: "26px 28px", display: "grid", gap: 16 }}>
      <div>
        <div className="eyebrow">はじめての設定</div>
        <h1 className="h1" style={{ margin: "6px 0 0", fontSize: 24 }}>{step === "code" ? "確認コードを入れてください" : "お名前とメールアドレスを登録します"}</h1>
      </div>
      {step === "loading" && <p className="muted">読み込んでいます…</p>}
      {step === "form" && (
        <form onSubmit={sendForm} style={{ display: "grid", gap: 12 }}>
          <label className="mfield"><span>お名前</span><input id="fs-name" value={name} onChange={e => setName(e.target.value.slice(0, 40))} autoComplete="name" placeholder="山田 太郎" /></label>
          {/* ログインIDが「発行したもの → 入れたアドレス」に変わることを並べて見せる（2026-12-02 改修案 No.3、モック leafit-kaishu-mid.html） */}
          {!noCode && issued ? <>
            <div className="mfield"><span>ログインID</span>
              <div className="fs-idflow">
                <div className="old"><small>今（発行したもの）</small><b>{issued}</b></div>
                <span className="ar" aria-hidden="true">→</span>
                <div className="new"><small>これから</small><b className={email.trim() ? "" : "empty"}>{email.trim() || "下に入れたアドレス"}</b></div>
              </div>
            </div>
            <label className="mfield"><span>メールアドレス</span><input id="fs-email" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" placeholder="name@example.co.jp" /></label>
            <div className="fs-keep"><span>パスワードは今のまま</span></div>
          </> : <label className="mfield"><span>メールアドレス（次からのログインに使います）</span><input id="fs-email" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" placeholder="name@example.co.jp" /></label>}
          <div style={ROW}>{skippable && !skipAsk && <span style={{ marginRight: "auto" }}>{skipBox}</span>}<button type="submit" className="btn" disabled={busy}>{busy ? (noCode ? "登録しています…" : "送っています…") : noCode ? "登録する" : "確認コードを送る"}</button></div>
        </form>
      )}
      {step === "code" && (
        <form onSubmit={sendCode} style={{ display: "grid", gap: 12 }}>
          <p style={{ margin: 0 }}><b>{email}</b> に届いた6けたの数字を入れてください。</p>
          {!name.trim() && <label className="mfield"><span>お名前</span><input id="fs-name2" value={name} onChange={e => setName(e.target.value.slice(0, 40))} autoComplete="name" placeholder="山田 太郎" /></label>}
          <label className="mfield"><span>確認コード</span><input id="fs-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="123456" /></label>
          <div className="fs-loginas"><small>次からのログインID</small><b>{email}</b></div>
          <div style={ROW}>
            <button type="button" className="btn ghost" disabled={busy} onClick={resend}>コードを送り直す</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => { setStep("form"); setCode(""); setSkipAsk(false); setMsg({ kind: "", text: "" }); }}>メールアドレスを直す</button>
            <button type="submit" className="btn" disabled={busy}>{busy ? "確かめています…" : "はじめる"}</button>
          </div>
          {skippable && !skipAsk && <div>{skipBox}</div>}
        </form>
      )}
      {skipAsk && skipBox}
      {msg.text && <div className={`verdict ${msg.kind}`} role={msg.kind === "ng" ? "alert" : "status"}>{msg.text}</div>}
    </section>
  );
}
