import React, { useCallback, useEffect, useState } from "react";
import { apiDelete, apiPost } from "../../../../api.js";
import { admin } from "../data.js";
import MaterialScope from "./MaterialScope.jsx";
import CompanyAccounts from "./CompanyAccounts.jsx";
import { ContractExtra, LimitTab, PublishTab, useCompanySettings } from "./CompanyLimits.jsx";
import { Title, yen, usdToYen, PLAN_LABEL, fmtTime } from "./parts.jsx";

/* 企業と契約（モック tenolab-admin.html の companies・company。ADR 0025 §5）
   企業はここの「企業を追加」（2026-11-20）・アカウント発行・LMS の企業管理で作る。ここでは契約（Eラーニングの有効・無効、プラン、受講枠、金額・期間）と使用料を見る・直す。
   研修でLMSを使っている企業は青い点線の枠「研修LMS」で見分ける */
const FILTERS = [["all", "すべて"], ["lms", "研修でLMS利用"], ["el", "Eラーニング契約"], ["off", "Eラーニングなし"], ["inq", "お見積り依頼"]];

export function useOverview() {
  const [st, setSt] = useState({ state: "loading" });
  const load = useCallback(() => {
    setSt(s => ({ ...s, state: "loading" }));
    return admin.overview().then(d => setSt({ state: "ready", data: d })).catch(() => setSt({ state: "error" }));
  }, []);
  useEffect(() => { load(); }, [load]);
  return { ...st, reload: load };
}

export const LmsTag = () => <span className="chip lms">研修LMS</span>;
export function PlanChip({ c }) {
  if (!c.elearning) return <span className="muted">—</span>;
  return <span className={`chip ${c.learningPlan === "premium" ? "prem" : ""}`}>{PLAN_LABEL[c.learningPlan] || c.learningPlan}</span>;
}
export function seatText(c) {
  if (!c.elearning) return "—";
  if (c.billingMode !== "seat") return `${c.trainees}人`;
  const used = c.seats.standard.used + c.seats.premium.used, total = c.seats.standard.total + c.seats.premium.total;
  return `${used} / ${total}`;
}

// 契約の終わりが 30 日以内なら「あと n 日」、過ぎていたら「終了」（2026-11-26）
function EndSoon({ end }) {
  if (!end) return null;
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const days = Math.round((Date.parse(end) - Date.parse(today)) / 864e5);
  if (days < 0) return <> <span className="chip">終了</span></>;
  if (days <= 30) return <> <span className="chip warn">あと {days} 日</span></>;
  return null;
}

export function CompanyTable({ list, rate, go, compact, onDelete }) {
  return (
    <div className="tblwrap"><table className="mtbl" style={{ minWidth: compact ? 520 : 760 }}>
      <thead><tr><th>企業</th>{!compact && <th>Eラーニング</th>}<th>プラン</th><th className="rt">受講</th><th className="rt">契約金額/月</th><th className="rt">AI</th><th className="rt">AWS</th>{!compact && <th>期間</th>}{onDelete && <th aria-label="削除" />}</tr></thead>
      <tbody>
        {list.map(c => (
          <tr key={c.companyId} className={`${c.elearning ? "" : "off"} ${c.lms ? "lmsrow" : ""}`} onClick={() => go(`#/manage/companies/${encodeURIComponent(c.companyId)}`)} tabIndex={0} onKeyDown={e => { if (e.key === "Enter") go(`#/manage/companies/${encodeURIComponent(c.companyId)}`); }}>
            <td style={{ whiteSpace: "nowrap" }}><b>{c.name}</b> {c.lms && <LmsTag />}</td>
            {!compact && <td>{c.elearning ? <span className="chip done">有効</span> : <span className="chip">なし</span>}</td>}
            <td><PlanChip c={c} /></td>
            <td className="rt num">{seatText(c)}</td>
            <td className="rt num">{c.elearning && c.contract.feeMonthly ? yen(c.contract.feeMonthly) : "—"}</td>
            <td className="rt num">{c.elearning ? yen(usdToYen(c.usage.aiUsd, rate)) : "—"}</td>
            <td className="rt num">{c.elearning && c.learningPlan === "premium" ? yen(usdToYen(c.usage.awsUsd, rate)) : "—"}</td>
            {!compact && <td className="num" style={{ whiteSpace: "nowrap" }}>{c.elearning && (c.contract.startDate || c.contract.endDate) ? <>{`${(c.contract.startDate || "?").replaceAll("-", "/")}〜${(c.contract.endDate || "").replaceAll("-", "/")}`}<EndSoon end={c.contract.endDate} /></> : "—"}</td>}
            {onDelete && <td className="rt"><button type="button" className="btn ghost co-del" aria-label={`${c.name}を削除`} onClick={e => { e.stopPropagation(); onDelete(c); }} onKeyDown={e => e.stopPropagation()}>削除</button></td>}
          </tr>
        ))}
      </tbody>
    </table></div>
  );
}

export default function Companies({ go, companyId, tab = "", topics }) {
  const ov = useOverview();
  const [filter, setFilter] = useState("all");
  const [adding, setAdding] = useState(false);
  // 企業の削除（2026-11-30）：確かめてから。所属するユーザーがいる企業は API が断る
  const [del, setDel] = useState(null); // { c, busy, err }
  async function doDelete() {
    if (!del || del.busy) return;
    setDel(x => ({ ...x, busy: true, err: "" }));
    try {
      await apiDelete(`/companies/${encodeURIComponent(del.c.companyId)}`);
      await ov.reload();
      setDel(null);
    } catch (e) { setDel(x => ({ ...x, busy: false, err: e?.errorMessage || e?.message || "削除できませんでした。" })); }
  }
  if (ov.state === "loading" && !ov.data) return <><Title eyebrow="COMPANIES" title="企業と契約" /><p className="muted">読み込んでいます…</p></>;
  if (ov.state === "error") return <><Title eyebrow="COMPANIES" title="企業と契約" /><div className="card flat" style={{ padding: 16 }} role="alert">読み込めませんでした。 <button type="button" className="btn ghost" onClick={ov.reload}>もう一度</button></div></>;
  const d = ov.data;
  if (companyId) {
    const c = d.companies.find(x => x.companyId === companyId);
    if (!c) return <><button type="button" className="back" onClick={() => go("#/manage/companies")}>← 企業と契約</button><p className="muted">この企業は見つかりませんでした。</p></>;
    return <Company key={`${c.companyId}/${c.contractMode}/${JSON.stringify(c.contract)}`} c={c} d={d} go={go} onSaved={ov.reload} tab={tab} topics={topics} />;
  }
  const list = { all: d.companies, lms: d.companies.filter(c => c.lms), el: d.companies.filter(c => c.elearning), off: d.companies.filter(c => !c.elearning) }[filter] || [];
  return (
    <>
      <Title eyebrow="COMPANIES" title="企業と契約">
        {!adding && <button type="button" className="btn" onClick={() => setAdding(true)}>企業を追加</button>}
      </Title>
      {adding && <AddCompany names={d.companies.map(c => c.name)} onCancel={() => setAdding(false)}
        onDone={id => ov.reload().then(() => { setAdding(false); go(`#/manage/companies/${encodeURIComponent(id)}`); })} />}
      <div className="tabs-h" role="tablist" style={{ marginBottom: 14 }}>
        {FILTERS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}>{l}</button>)}
      </div>
      {del && (
        <div className="co-del-dlg" role="dialog" aria-modal="true" aria-labelledby="co-del-t" onClick={() => !del.busy && setDel(null)}>
          <div className="card msec" onClick={e => e.stopPropagation()}>
            <h2 id="co-del-t">「{del.c.name}」を削除しますか？</h2>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>元に戻せません</p>
            {del.err && <div className="verdict ng" role="alert">{del.err}{/所属/.test(del.err) && <> <button type="button" className="btn ghost" onClick={() => { setDel(null); go(`#/manage/companies/${encodeURIComponent(del.c.companyId)}/accounts`); }}>アカウントを見る</button></>}</div>}
            <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn ghost" autoFocus onClick={() => setDel(null)} disabled={del.busy}>やめる</button>
              <button type="button" className="btn danger" onClick={doDelete} disabled={del.busy}>{del.busy ? "削除しています…" : "削除する"}</button>
            </div>
          </div>
        </div>
      )}
      {filter === "inq" ? <Inquiries /> : (
        <section className="card flat" style={{ padding: "4px 8px" }}>
          {list.length ? <CompanyTable list={list} rate={d.rate} go={go} onDelete={c => setDel({ c, busy: false, err: "" })} /> : <p className="muted" style={{ padding: 12 }}>ありません。</p>}
        </section>
      )}
    </>
  );
}

/* 企業を追加（2026-11-20）：企業を登録して、Eラーニングを有効にした契約を作る。金額・期間・受講枠の数は作ったあとの企業の画面で入れる */
function AddCompany({ names, onCancel, onDone }) {
  const [f, setF] = useState({ name: "", learningPlan: "standard", billingMode: "company" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const name = f.name.trim();
  const dup = name && names.some(n => String(n).trim() === name);
  async function submit(e) {
    e.preventDefault();
    if (!name || busy) return;
    setBusy(true); setErr("");
    try {
      const r = await apiPost("/companies", { name });
      const id = r?.companyId;
      if (!id) throw new Error("企業を登録できませんでした。");
      try {
        await admin.saveCompany(id, { elearning: true, learningPlan: f.learningPlan, billingMode: f.billingMode,
          seats: f.billingMode === "seat" ? { standard: 0, premium: 0 } : undefined,
          contract: { feeMonthly: 0, startDate: "", endDate: "", startMonth: "", endMonth: "", awsCapMonthly: 0 } });
      } catch (e2) { console.warn("company contract save failed", e2); }
      onDone(id);
    } catch (e2) {
      setErr(e2?.errorMessage || e2?.message || "企業を登録できませんでした。");
      setBusy(false);
    }
  }
  return (
    <form className="card msec" style={{ marginBottom: 14 }} onSubmit={submit}>
      <h2>企業を追加</h2>
      <div className="mgrid">
        <label className="mfield"><span>企業名</span><input id="newco-name" value={f.name} autoFocus placeholder="株式会社〇〇" onChange={e => set("name", e.target.value)} /></label>
        <label className="mfield"><span>プラン</span>
          <select id="newco-plan" value={f.learningPlan} onChange={e => set("learningPlan", e.target.value)}>{Object.entries(PLAN_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="mfield"><span>受講枠</span>
          <select id="newco-bm" value={f.billingMode} onChange={e => set("billingMode", e.target.value)}><option value="company">枠なし（企業の全員）</option><option value="seat">人数で決める</option></select></label>
      </div>
      {dup && <p className="muted" style={{ margin: 0, fontSize: 13 }}>同じ名前の企業がもうあります。</p>}
      {err && <div className="verdict ng" role="alert">{err}</div>}
      <div className="row" style={{ gap: 8 }}>
        <button type="submit" className="btn" disabled={!name || busy}>{busy ? "登録しています…" : "登録する"}</button>
        <button type="button" className="btn ghost" onClick={onCancel} disabled={busy}>やめる</button>
      </div>
    </form>
  );
}

const CO_TABS = [["", "契約"], ["accounts", "アカウント"], ["pub", "公開"], ["scope", "使える教材"], ["ai", "AI の上限"], ["aws", "AWS の上限"]];

function Company({ c, d, go, onSaved, tab, topics }) {
  const [f, setF] = useState(() => ({
    elearning: c.elearning,
    learningPlan: c.learningPlan || "standard",
    billingMode: c.billingMode,
    seats: { standard: c.seats.standard.total, premium: c.seats.premium.total },
    contract: { ...c.contract },
  }));
  const st = useCompanySettings(c.companyId);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ kind: "", text: "" });
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const setC = (k, v) => setF(x => ({ ...x, contract: { ...x.contract, [k]: v } }));
  const off = !f.elearning;
  const aiYen = usdToYen(c.usage.aiUsd, d.rate), awsYen = usdToYen(c.usage.awsUsd, d.rate);
  const learningOnly = c.contractMode === "learning";
  const t = CO_TABS.some(([k]) => k === tab) ? tab : "";
  const base = `#/manage/companies/${encodeURIComponent(c.companyId)}`;

  // 契約のタブは契約（CURRENT）と期間の効き方（設定）、ほかのタブは設定（公開・上限、2026-11-26）だけを保存する
  async function save() {
    setBusy(true); setMsg({ kind: "", text: "" });
    try {
      if (t === "") {
        await admin.saveCompany(c.companyId, {
          elearning: f.elearning, learningPlan: f.learningPlan, billingMode: f.billingMode,
          seats: f.billingMode === "seat" ? { standard: Number(f.seats.standard) || 0, premium: Number(f.seats.premium) || 0 } : undefined,
          contract: { feeMonthly: Number(f.contract.feeMonthly) || 0, startDate: f.contract.startDate || "", endDate: f.contract.endDate || "", startMonth: f.contract.startMonth || "", endMonth: f.contract.endMonth || "", awsCapMonthly: Number(f.contract.awsCapMonthly) || 0 },
        });
      }
      if (st.dirty) await st.save();
      setMsg({ kind: "ok", text: "保存しました。" });
      if (t === "") onSaved();
    } catch (e) {
      setMsg({ kind: "ng", text: e?.errorMessage || "保存できませんでした。" });
    } finally { setBusy(false); }
  }

  const settingsWait = st.state === "error"
    ? <div className="card flat" style={{ padding: 16 }} role="alert">設定を読み込めませんでした。 <button type="button" className="btn ghost" onClick={st.reload}>もう一度</button></div>
    : st.state === "loading" ? <p className="muted">読み込んでいます…</p> : null;

  return (
    <>
      <div className="mttl">
        <div>
          <button type="button" className="back" onClick={() => go("#/manage/companies")}>← 企業と契約</button>
          <h1 className="h1" style={{ marginTop: 6 }}>{c.name} {c.lms && <LmsTag />}</h1>
        </div>
        <div className="r"><button type="button" className="btn ghost" onClick={() => go(`#/manage/accounts/${encodeURIComponent(c.companyId)}`)}>アカウントを発行</button>{t !== "scope" && t !== "accounts" && <button type="button" className="btn" onClick={save} disabled={busy}>{busy ? "保存しています…" : st.dirty ? "保存（未保存の変更あり）" : "保存"}</button>}</div>
      </div>
      <div className="tabs-h" role="tablist" style={{ marginBottom: 14 }}>
        {CO_TABS.map(([k, l]) => <button key={k || "contract"} type="button" role="tab" aria-selected={t === k} onClick={() => go(k ? `${base}/${k}` : base)}>{l}</button>)}
      </div>
      {msg.text && <div className={`verdict ${msg.kind}`} role={msg.kind === "ng" ? "alert" : "status"} style={{ marginBottom: 12 }}>{msg.text}</div>}
      {t === "scope" && <MaterialScope companyId={c.companyId} topics={topics} />}
      {t === "accounts" && <CompanyAccounts companyId={c.companyId} companyName={c.name} period={{ start: c.contract.startDate || "", end: c.contract.endDate || "" }} go={go} />}
      {(t === "pub" || t === "ai" || t === "aws") && (settingsWait || (t === "pub"
        ? <PublishTab st={st} contract={{ startDate: f.contract.startDate, endDate: f.contract.endDate }} topics={topics} companyId={c.companyId} />
        : <LimitTab st={st} kind={t} companyId={c.companyId} />))}
      {t === "" && <>
      <div className="mtwo" style={{ marginTop: 0 }}>
        <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
          <section className="card msec">
            <div className={`elbox ${f.elearning ? "on" : ""}`}>
              <label className="sw"><input type="checkbox" id={`el-${c.companyId}`} checked={f.elearning} disabled={learningOnly} onChange={e => set("elearning", e.target.checked)} /> Eラーニング</label>
              <span className="muted" style={{ fontSize: 13 }}>{learningOnly ? "Eラーニングだけの契約" : f.elearning ? "有効" : "研修のLMSだけ"}</span>
            </div>
            <div className="mgrid">
              <label className="mfield"><span>プラン</span>
                <select id={`plan-${c.companyId}`} value={f.learningPlan} disabled={off} onChange={e => set("learningPlan", e.target.value)}>{Object.entries(PLAN_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              <label className="mfield"><span>受講枠</span>
                <select id={`bm-${c.companyId}`} value={f.billingMode} disabled={off} onChange={e => set("billingMode", e.target.value)}><option value="company">枠なし（企業の全員）</option><option value="seat">人数で決める</option></select></label>
              {f.billingMode === "seat" && <>
                <label className="mfield"><span>スタンダードの枠（使用 {c.seats.standard.used}）</span><input id={`ss-${c.companyId}`} type="number" min={c.seats.standard.used} value={f.seats.standard} disabled={off} onChange={e => set("seats", { ...f.seats, standard: e.target.value })} /></label>
                <label className="mfield"><span>Premiumの枠（使用 {c.seats.premium.used}）</span><input id={`sp-${c.companyId}`} type="number" min={c.seats.premium.used} value={f.seats.premium} disabled={off} onChange={e => set("seats", { ...f.seats, premium: e.target.value })} /></label>
              </>}
              <label className="mfield"><span>契約の始まり</span><input id={`from-${c.companyId}`} type="date" value={f.contract.startDate || ""} disabled={off} onChange={e => setC("startDate", e.target.value)} /></label>
              <label className="mfield"><span>契約の終わり</span><input id={`to-${c.companyId}`} type="date" value={f.contract.endDate || ""} disabled={off} onChange={e => setC("endDate", e.target.value)} /></label>
              <label className="mfield"><span>月の契約金額（円）</span><input id={`fee-${c.companyId}`} type="number" min="0" step="1000" value={f.contract.feeMonthly} disabled={off} onChange={e => setC("feeMonthly", e.target.value)} /></label>
            </div>
          </section>
          {!off && (settingsWait || <ContractExtra st={st} contract={{ startDate: f.contract.startDate, endDate: f.contract.endDate }} go={go} companyId={c.companyId} />)}
          <section className="card msec">
            <h2>企業担当者</h2>
            {c.clients.length ? <ul className="todo">{c.clients.map((n, i) => <li key={i}><span>{n}</span></li>)}</ul> : <p className="muted" style={{ margin: 0 }}>いません。</p>}
          </section>
        </div>
        <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
          <section className="card msec">
            <h2>今月の使用料</h2>
            {c.elearning ? <>
              <div className="rows">
                <div><span>AI（採点・講評・質問）</span><span className="num">{yen(aiYen)}</span></div>
                <div><span>AWSの演習の環境{c.usage.awsMinutes ? `（${Math.round(c.usage.awsMinutes / 6) / 10}時間）` : ""}</span><span className="num">{c.learningPlan === "premium" ? yen(awsYen) : "—"}</span></div>
                <div className="total"><span>合計</span><span className="num">{yen(aiYen + awsYen)}</span></div>
              </div>
              <span className="muted" style={{ fontSize: 12 }}>概算 ・ 1ドル{d.rate}円 ・ AWSは{d.awsCost?.through || "—"}まで</span>
            </> : <p className="muted" style={{ margin: 0 }}>Eラーニングなし</p>}
          </section>
          <section className="card msec">
            <h2>受講</h2>
            <div className="rows">
              <div><span>受講生</span><span className="num">{c.trainees}人</span></div>
              {c.billingMode === "seat" && <>
                <div><span>スタンダードの枠</span><span className="num">{c.seats.standard.used} / {c.seats.standard.total}</span></div>
                <div><span>Premiumの枠</span><span className="num">{c.seats.premium.used} / {c.seats.premium.total}</span></div>
              </>}
            </div>
          </section>
        </div>
      </div>
      </>}
    </>
  );
}

function Inquiries() {
  const [st, setSt] = useState({ state: "loading", items: [] });
  const load = useCallback(() => {
    setSt(s => ({ ...s, state: "loading" }));
    admin.inquiries().then(r => setSt({ state: "ready", items: r.items || [], contacts: r.contacts || [] })).catch(() => setSt({ state: "error", items: [] }));
  }, []);
  useEffect(() => { load(); }, [load]);
  if (st.state === "loading") return <p className="muted">読み込んでいます…</p>;
  if (st.state === "error") return <div className="card flat" style={{ padding: 16 }} role="alert">読み込めませんでした。 <button type="button" className="btn ghost" onClick={load}>もう一度</button></div>;
  return (
    <>
      {st.items.length ? <InquiryTable items={st.items} /> : <p className="muted">お見積り依頼はまだありません。</p>}
      <h3 style={{ fontSize: 15, margin: "18px 0 8px" }}>お問い合わせ</h3>
      {st.contacts?.length ? <ContactTable items={st.contacts} /> : <p className="muted">お問い合わせはまだありません。</p>}
    </>
  );
}

// お問い合わせ（2026-12-02）。担当へはメールでも届く
function ContactTable({ items }) {
  return (
    <section className="card flat" style={{ padding: "4px 8px" }}>
      <div className="tblwrap"><table className="mtbl" style={{ minWidth: 680 }}>
        <thead><tr><th>受け付け</th><th>種類</th><th>お名前</th><th>内容</th></tr></thead>
        <tbody>
          {items.map(x => (
            <tr key={x.itemKey} style={{ cursor: "default" }}>
              <td className="num muted" style={{ whiteSpace: "nowrap", fontSize: 12 }}>{fmtTime(x.createdAt)}</td>
              <td style={{ whiteSpace: "nowrap" }}>{x.kind}</td>
              <td>{x.name}{x.company && <div className="muted" style={{ fontSize: 12 }}>{x.company}</div>}<div className="muted" style={{ fontSize: 12 }}>{x.email}</div></td>
              <td style={{ fontSize: 13, whiteSpace: "pre-wrap" }}>{x.message}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}

function InquiryTable({ items }) {
  const st = { items };
  return (
    <section className="card flat" style={{ padding: "4px 8px" }}>
      <div className="tblwrap"><table className="mtbl" style={{ minWidth: 680 }}>
        <thead><tr><th>受け付け</th><th>会社</th><th>お名前</th><th>受講予定</th><th>プラン</th><th>単元</th></tr></thead>
        <tbody>
          {st.items.map(x => (
            <tr key={x.itemKey} style={{ cursor: "default" }}>
              <td className="num muted" style={{ whiteSpace: "nowrap", fontSize: 12 }}>{fmtTime(x.createdAt)}</td>
              <td><b>{x.company}</b>{x.dept && <div className="muted" style={{ fontSize: 12 }}>{x.dept}</div>}</td>
              <td>{x.name}<div className="muted" style={{ fontSize: 12 }}>{x.email}{x.phone ? ` ・ ${x.phone}` : ""}</div></td>
              <td>{x.people}{x.period && <div className="muted" style={{ fontSize: 12 }}>{x.period}</div>}</td>
              <td>{x.plan}</td>
              <td style={{ fontSize: 12 }}>{(x.topics || []).join("、")}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}
