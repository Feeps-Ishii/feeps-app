import React, { useEffect, useRef, useState } from "react";

/* 操作について（2026-12-02 改修案 No.5、モック leafit-kaishu-mid.html）。
   受講生の右上のメニューから開く。レッスンの画面の操作と、元に戻す方法の一覧。
   レッスンの中の案内（はじめての 1 回・「？ 操作の説明」）は exercise/Tour.jsx */
const OPS = {
  レッスン: [
    ["ページの一覧", "押したページへ移る", ""],
    ["◀ 前へ・次へ ▶", "ページを動かす（← → キーでも）", ""],
    ["聞く", "下の文を読み上げる。速さを変えられる", "もう一度「聞く」／ ▾ でたたむ"],
    ["AI に聞く", "このページについて右で聞ける", "右上の ×"],
    ["⤢ 集中", "一覧と AI を隠して大きく見る", "もう一度「集中」"],
    ["LESSON ▾", "ほかのレッスンへ", ""],
    ["← コース名", "コースのページへ戻る", ""],
    ["？ 操作の説明", "このページの操作の案内", ""],
  ],
  コードの練習: [
    ["▶ 実行", "書いたコードを動かす（Ctrl + Enter でも）", ""],
    ["最初に戻す", "書き換えたコードを最初の形に", ""],
    ["課題をたたむ", "上の課題の欄を小さくする", "「課題を見る」"],
    ["表示をたたむ", "右の表示（SQL はテーブル）を隠してコードを広く", "「表示を開く」"],
    ["PC ／ スマホ", "表示の幅を切り替える（HTML/CSS）", "「PC」"],
    ["⤢ 集中", "課題と表示をたたんで書く場所を広く", "もう一度「集中」"],
  ],
  クイズ: [
    ["選択肢", "選ぶとすぐ答え合わせ", ""],
    ["もう一度", "選び直す", ""],
  ],
};

export default function OpsGuide({ onClose }) {
  const [tab, setTab] = useState("レッスン");
  const box = useRef(null);
  useEffect(() => {
    const onKey = e => { if (e.key === "Escape") onClose?.(); };
    document.addEventListener("keydown", onKey);
    box.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="ops-guide" role="dialog" aria-modal="true" aria-labelledby="ops-guide-t" onClick={e => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="og-box" ref={box} tabIndex={-1}>
        <div className="og-h"><b id="ops-guide-t">操作について</b><button type="button" className="og-x" aria-label="閉じる" onClick={onClose}>×</button></div>
        <div className="og-seg" role="tablist">
          {Object.keys(OPS).map(k => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{k}</button>)}
        </div>
        <div className="og-wrap">
          <table>
            <thead><tr><th>操作</th><th>できること</th><th>元に戻す</th></tr></thead>
            <tbody>{OPS[tab].map(([a, b, c]) => <tr key={a}><td>{a}</td><td>{b}</td><td className={c ? "u" : ""}>{c || "—"}</td></tr>)}</tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
