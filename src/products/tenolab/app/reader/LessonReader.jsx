import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiPost } from "../../../../api.js";
import "./reader.css";

/* レッスンの読み上げ（2026-11-30、モック docs/design/mockups/leafit-2026-11/leafit-lesson-read.html）
   スライドの下の説明文をそのまま、かずは（Polly Neural）で読む。声は選ばない。
   音声は POST /learning/tts が作って S3 に残すので、同じ説明文なら 2 回目からは誰が聞いても費用はかからない。
   読んでいる文に線を引き、文を押すとそこから読む。「自動で次へ」なら読み終えたら次のページへ進んで続け、演習のページで止まる */
const VOICE = "kazuha";
const SPLIT = /(?<=[。．！？!?\n])/;
export const splitSentences = text => String(text || "").split(SPLIT).filter(s => s.trim());
const RATES = [0.8, 1, 1.25, 1.5];
const cache = new Map(); // text → { chunks:[{url, marks:[{time,text}]}] }（このタブの中だけ）
const load = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 覚えられなくても動く */ } };

// 読み上げに送る文だけ、並べる「・」を「、」に（2026-12-02 改修表 低 No.7）。かずはは「・」で間を空けないため。
// 1 文字を 1 文字に置きかえるので、文の位置（buildIndex）はずれない。「・・・」のような続きは置きかえない
const toSpoken = text => String(text).replace(/(?<!・)・(?!・)/g, "、");

async function fetchSpeech(text) {
  if (cache.has(text)) return cache.get(text);
  const res = await apiPost("/learning/tts", { text: toSpoken(text), voice: VOICE });
  const chunks = (Array.isArray(res?.chunks) && res.chunks.length ? res.chunks : (res?.urls || []).map(url => ({ url, marks: [] })))
    .filter(c => c?.url).map(c => ({ url: c.url, marks: Array.isArray(c.marks) ? c.marks : [] }));
  const v = { chunks };
  cache.set(text, v);
  return v;
}

/* 文の番号と音声の位置を結ぶ。Polly は「Lesson.1」の点でも区切るので、文字の位置（割合）で画面の文に合わせる */
function buildIndex(sentences, chunks) {
  const ends = []; let acc = 0;
  for (const s of sentences) { acc += s.trim().length; ends.push(acc); }
  const total = acc || 1;
  const points = []; let pos = 0;
  chunks.forEach((c, ci) => c.marks.forEach(m => { points.push({ ci, time: m.time, pos }); pos += String(m.text || "").trim().length; }));
  const ptotal = pos || 1;
  const sentenceAt = p => { const x = (p / ptotal) * total; const k = ends.findIndex(e => e > x + 0.5); return k < 0 ? sentences.length - 1 : k; };
  points.forEach(pt => { pt.s = sentenceAt(pt.pos); });
  return {
    sentenceOf: (ci, ms) => { let s = -1; for (const pt of points) { if (pt.ci < ci || (pt.ci === ci && pt.time <= ms)) s = pt.s; } return s; },
    startOf: k => points.find(pt => pt.s >= k) || { ci: 0, time: 0 },
  };
}

/* 読み上げの状態。slideKey が変わったら（ページを移ったら）、読んでいる途中ならそのページを最初から読む */
export function useLessonReader({ text, slideKey, readable, onAdvance }) {
  const [on, setOn] = useState(false);        // 読んでいる
  const [shown, setShown] = useState(false);  // バーを出している
  const [idx, setIdx] = useState(-1);
  const [rate, setRateState] = useState(() => load("leafit.reader.rate", 1));
  const [auto, setAutoState] = useState(() => load("leafit.reader.auto", true));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [folded, setFolded] = useState(false); // 読み上げのバーだけたたむ（読み上げは続ける。2026-11-30）
  const audio = useRef(null), token = useRef(0), st = useRef({});
  const sentences = useMemo(() => splitSentences(text), [text]);
  st.current = { text, sentences, readable, onAdvance, auto, rate, slideKey };

  const stop = useCallback((msg = "") => {
    token.current += 1;
    if (audio.current) { try { audio.current.pause(); } catch (e) { /* もう止まっている */ } audio.current = null; }
    setOn(false); setBusy(false); setNote(msg);
  }, []);

  const play = useCallback(async (from = 0) => {
    const { text: t, sentences: ss, readable: ok } = st.current;
    stop("");
    setShown(true);
    if (!ok) { setIdx(-1); setNote("演習のページで止まりました"); return; }
    if (!t.trim()) { // 説明の無いページは飛ばして次へ
      if (st.current.auto && st.current.onAdvance?.()) { setOn(true); return; }
      setIdx(-1); setNote("このページには読み上げる説明がありません"); return;
    }
    const my = ++token.current;
    setOn(true); setBusy(true); setIdx(from);
    let sp;
    try { sp = await fetchSpeech(t); }
    catch (e) { if (my === token.current) { setOn(false); setBusy(false); setNote("読み上げの音声を用意できませんでした"); } return; }
    if (my !== token.current) return;
    setBusy(false);
    if (!sp.chunks.length) { setOn(false); setNote("読み上げの音声を用意できませんでした"); return; }
    const index = buildIndex(ss, sp.chunks);
    const start = index.startOf(from);
    const playChunk = (ci, atMs) => {
      if (my !== token.current) return;
      if (ci >= sp.chunks.length) { // 読み終えた
        audio.current = null;
        if (st.current.auto && st.current.onAdvance?.()) return; // 次のページで続ける
        setOn(false); setIdx(-1); setNote(st.current.auto ? "最後まで読みました" : "");
        return;
      }
      const a = new Audio(sp.chunks[ci].url);
      audio.current = a;
      a.playbackRate = st.current.rate;
      a.ontimeupdate = () => { if (my === token.current) { const s = index.sentenceOf(ci, a.currentTime * 1000); if (s >= 0) setIdx(s); } };
      a.onended = () => playChunk(ci + 1, 0);
      a.onerror = () => playChunk(ci + 1, 0);
      const go = () => { if (atMs) a.currentTime = atMs / 1000; a.play().catch(() => { if (my === token.current) { setOn(false); setNote("再生できませんでした。もう一度押してください"); } }); };
      if (atMs && a.readyState < 1) a.addEventListener("loadedmetadata", go, { once: true }); else go();
    };
    playChunk(start.ci, start.time);
  }, [stop]);

  // ページを移ったら：読んでいる途中なら、移った先を最初から
  const wasOn = useRef(false);
  wasOn.current = on;
  useEffect(() => {
    if (wasOn.current) play(0); else { setIdx(-1); setNote(""); }
  }, [slideKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { token.current += 1; if (audio.current) audio.current.pause(); }, []);

  const setRate = r => { setRateState(r); save("leafit.reader.rate", r); if (audio.current) audio.current.playbackRate = r; };
  const setAuto = v => { setAutoState(v); save("leafit.reader.auto", v); };
  return {
    on, shown, idx, rate, auto, note, busy, sentences, folded,
    toggle: () => (on ? stop("") : play(Math.max(0, idx))),
    playAt: k => play(k),
    close: () => { stop(""); setShown(false); setFolded(false); setIdx(-1); },
    fold: () => setFolded(true), unfold: () => setFolded(false),
    setRate, setAuto,
  };
}

const Ico = ({ d }) => <svg viewBox="0 0 24 24" aria-hidden="true">{d}</svg>;
export const SoundIcon = () => <Ico d={<><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" /><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></>} />;
const PlayIcon = () => <Ico d={<path d="M7 5l12 7-12 7z" fill="currentColor" />} />;
const PauseIcon = () => <Ico d={<path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor" />} />;

/* 説明文：読んでいる文に線。読み上げ中だけ、文を押すとそこから（止まっているときに押しても読まない。
   文字を選んでコピーしようとしたときに読み出すと驚くため。選んでいる最中も反応しない。2026-11-30）。右上に「聞く／止める」 */
export function ReadCaption({ reader }) {
  const jump = k => { if (!reader.on) return; if (String(window.getSelection?.() || "").trim()) return; reader.playAt(k); };
  // 読んでいる文が見えるように：説明の枠の中で寄せ、画面の下（バーとドックの裏）に来たら、その上まで画面を送る
  const box = useRef(null);
  useEffect(() => {
    if (!reader.on || reader.idx < 0 || !box.current) return;
    const el = box.current.querySelectorAll(".rd-s")[reader.idx];
    if (!el) return;
    const cap = box.current, er = el.getBoundingClientRect(), cr = cap.getBoundingClientRect();
    if (cap.scrollHeight > cap.clientHeight + 2 && (er.bottom > cr.bottom || er.top < cr.top)) cap.scrollTop += er.top - cr.top - 12;
    if (window.innerWidth > 820) return; // PC は画面の高さが決まっている（説明の枠の中だけ送る）
    const reserve = reader.folded ? 100 : 130; // スマホのドック＋バーの高さ
    const r2 = el.getBoundingClientRect();
    if (r2.bottom > window.innerHeight - reserve) window.scrollBy({ top: r2.bottom - (window.innerHeight - reserve) + 16, behavior: "smooth" });
  }, [reader.idx, reader.on]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={box} className={`lsn-cap rd-cap ${reader.on ? "live" : ""}`}>
      {reader.sentences.map((s, k) => (
        <span key={k} className={`rd-s ${reader.idx === k ? "on" : ""}`} onClick={() => jump(k)}
          {...(reader.on ? { role: "button", tabIndex: 0, onKeyDown: e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); jump(k); } } } : {})}>{s}</span>
      ))}
      <button type="button" className="rd-capbtn" aria-pressed={reader.on} onClick={reader.toggle}>{reader.on ? <PauseIcon /> : <SoundIcon />}{reader.on ? "止める" : "聞く"}</button>
    </div>
  );
}

const DownIcon = () => <Ico d={<path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />} />;
const UpIcon = () => <Ico d={<path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />} />;
const AutoIcon = () => <Ico d={<><path d="M5 12h11M12 7l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /><path d="M20 5v14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></>} />;
const rateLabel = r => (r === 1 ? "1.0" : String(r));

/* ドックの上のバー：一時停止・何文目か・速さ・自動で次へ・たたむ・閉じる（声は選ばない）。
   スマホ（820px 以下、モック leafit-read-mobile.html の案A）は 1 行：速さは押すたびに切り替え、自動は小さなボタン、閉じるは無し。
   たたむと読み上げのバーだけ隠し、ドックの上に小さなつまみを残す（押すと戻る） */
export function ReaderBar({ reader }) {
  if (!reader.shown) return null;
  const n = reader.sentences.length;
  const where = reader.busy ? "用意しています…" : n ? <>読んでいます <b>{Math.max(1, reader.idx + 1)} / {n}</b> 文</> : "説明がありません";
  if (reader.folded) {
    return (
      <button type="button" className="rd-tab" aria-label="読み上げのバーを出す" onClick={reader.unfold}>
        <span className={`rd-eq ${reader.on ? "on" : ""}`} aria-hidden="true"><i /><i /><i /></span>
        <span>{reader.on ? <>読んでいます <b>{Math.max(1, reader.idx + 1)}/{n}</b></> : "止めています"}</span><UpIcon />
      </button>
    );
  }
  const nextRate = RATES[(RATES.indexOf(reader.rate) + 1) % RATES.length] ?? 1;
  return (
    <div className="rd-bar" role="region" aria-label="読み上げ">
      <button type="button" className="rd-pp" aria-label={reader.on ? "一時停止" : "読む"} onClick={reader.toggle}>{reader.on ? <PauseIcon /> : <PlayIcon />}</button>
      <span className="rd-prog">
        <small>{where}</small>
        <span className="rd-dots" aria-hidden="true">{Array.from({ length: Math.min(n, 12) }, (_, j) => <i key={j} className={j < reader.idx ? "done" : j === reader.idx ? "on" : ""} />)}</span>
      </span>
      <span className="rd-sep" />
      <span className="rd-lbl rd-pc">速さ<span className="rd-seg" role="group" aria-label="速さ">{RATES.map(r => <button key={r} type="button" aria-pressed={reader.rate === r} onClick={() => reader.setRate(r)}>{rateLabel(r)}</button>)}</span></span>
      <button type="button" className="rd-rate rd-sp" aria-label={`速さ ${rateLabel(reader.rate)}倍（押すと ${rateLabel(nextRate)}倍）`} onClick={() => reader.setRate(nextRate)}>{rateLabel(reader.rate)}×</button>
      <span className="rd-lbl rd-pc">自動で次へ<button type="button" className="rd-sw" role="switch" aria-checked={reader.auto} aria-label="自動で次のページへ" onClick={() => reader.setAuto(!reader.auto)} /></span>
      <button type="button" className="rd-auto rd-sp" aria-pressed={reader.auto} aria-label="自動で次のページへ" onClick={() => reader.setAuto(!reader.auto)}><AutoIcon />自動</button>
      {reader.note && <span className="rd-note" role="status">{reader.note}</span>}
      <button type="button" className="rd-fold" aria-label="読み上げのバーをたたむ" onClick={reader.fold}><DownIcon /></button>
      <button type="button" className="rd-x rd-pc" aria-label="読み上げを閉じる" onClick={reader.close}>×</button>
    </div>
  );
}
