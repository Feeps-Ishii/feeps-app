import React, { useEffect, useRef, useState } from "react";
import "./verifyPrompt.css";

/* メールが未確認の人へ、ログインしたときのお知らせ（2026-12-01、モック docs/design/mockups/leafit-2026-11/leafit-verify-prompt.html）
   ログインごとに 1 回（IDトークンの auth_time で見分ける。「あとで」を押したログインでは出さない）。
   仮のIDのまま（はじめての設定の入力の画面でスキップ）→「登録」、入れたアドレスが未確認（コードの画面でスキップ）→「確認」。
   ボタンはプロフィールへ。何をしに来たか（change / verify）を sessionStorage で渡し、プロフィールがその状態で開く */
const KEY = "leafit.verifyPrompt.seen";
export const PROFILE_INTENT_KEY = "leafit.profile.intent";
const read = (s, k) => { try { return s.getItem(k); } catch (e) { return null; } };
const write = (s, k, v) => { try { s.setItem(k, v); } catch (e) { /* 覚えられなくても動く */ } };

export default function VerifyPrompt({ auth, go, page }) {
  const loginKey = `${auth.email}|${auth.authTime || ""}`;
  const learner = !["admin", "instructor"].includes(auth.role);
  const [open, setOpen] = useState(false);
  const goRef = useRef(null);
  useEffect(() => {
    if (!learner || auth.emailVerified || !auth.email || page === "profile") return;
    if (read(localStorage, KEY) === loginKey) return;
    setOpen(true);
  }, [loginKey, auth.emailVerified, page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) goRef.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = e => { if (e.key === "Escape") later(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null;

  // 発行した仮のIDのままか（{頭}-001@… の形で、発行の頭と同じ）
  const fake = !!auth.issuePrefix && String(auth.email).toLowerCase().startsWith(`${String(auth.issuePrefix).toLowerCase()}-`);
  const seen = () => write(localStorage, KEY, loginKey);
  function later() { seen(); setOpen(false); }
  function toProfile() { seen(); write(sessionStorage, PROFILE_INTENT_KEY, fake ? "change" : "verify"); setOpen(false); go("#/profile"); }
  return (
    <div className="vp-scrim" onClick={e => { if (e.target === e.currentTarget) later(); }}>
      <div className="vp" role="dialog" aria-modal="true" aria-labelledby="vp-t">
        <span className="vp-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2.5" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M4 7l8 6 8-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg></span>
        <h2 id="vp-t">{fake ? "メールアドレスを登録しましょう" : "メールアドレスを確認しましょう"}</h2>
        <p>{fake ? "今は発行された仮のIDでログインしています。ふだん使うメールアドレスを登録して確認すると、次からそのアドレスでログインできます。"
          : "登録したメールアドレスの確認がまだです。プロフィールで確認コードを入れると、確認が終わります。"}</p>
        <div className="vp-id"><span>ログインID</span><span className="mono">{auth.email}</span><span className="vp-chip">未確認</span></div>
        <div className="vp-warn"><b aria-hidden="true">!</b><span>このままでは、パスワードを忘れたときに再設定できません。</span></div>
        <div className="vp-row">
          <button type="button" className="btn ghost" onClick={later}>あとで</button>
          <button type="button" className="btn vp-go" ref={goRef} onClick={toProfile}>{fake ? "メールアドレスを登録する" : "メールアドレスを確認する"}</button>
        </div>
      </div>
    </div>
  );
}
