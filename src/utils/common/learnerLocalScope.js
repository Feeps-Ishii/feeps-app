/* ブラウザに置いている学習の控えを、ログインしている人のものだけにする（2026-12-02）
   同じブラウザで別の受講生がログインすると、前の人のコースの進み具合（localStorage の控え）が見えていた。
   控えに「誰の記録か」（Cognito のユーザー名＝sub）の印を付け、ちがう人なら控えを捨てる。
   記録の本体はサーバー（/learning/progress など）にあるので、元の人がまたログインすれば戻る。
   読み上げの速さ・案内を見たか・一覧の表示の好みなど、端末ごとの設定は残す */
const OWNER_KEY = "feeps.el.owner";
// サーバーに本体がある控え（捨てても戻る）
const SYNCED_KEYS = [
  "feeps.el.progress", "feeps.el.lessons", "feeps.el.lesson.review",
  "feeps.el.finalTestPlans", "feeps.el.finalTestResults",
];
// この端末にしかないもの（修了のお知らせの履歴・スタジオの下書き・閉じたお知らせ・読んだ案件の説明）。持ち主がはっきりちがうときだけ捨てる
const LOCAL_KEYS = ["feeps.el.events", "tl-studio", "dh-notice-hidden"];
const LOCAL_PREFIXES = ["tl-case-brief-"];
const LAST_USER = /^CognitoIdentityServiceProvider\.[^.]+\.LastAuthUser$/;

// いまログインしている人（Amplify がブラウザに置くユーザー名）。わからなければ ""
export function currentLoginUser() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && LAST_USER.test(k)) return localStorage.getItem(k) || "";
    }
  } catch (e) { /* 読めなければ何もしない */ }
  return "";
}

// 控えの持ち主がいまの人とちがえば、控えを捨てて持ち主を書きかえる。捨てたら true
export function claimLearnerLocal() {
  try {
    const who = currentLoginUser();
    if (!who) return false;
    const was = localStorage.getItem(OWNER_KEY);
    if (was === who) return false;
    SYNCED_KEYS.forEach(k => localStorage.removeItem(k));
    // 印がまだ無い（この仕組みの前から使っている端末）ときは、端末にしかない下書きは残す
    if (was) {
      LOCAL_KEYS.forEach(k => localStorage.removeItem(k));
      const drop = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && LOCAL_PREFIXES.some(p => k.startsWith(p))) drop.push(k);
      }
      drop.forEach(k => localStorage.removeItem(k));
    }
    localStorage.setItem(OWNER_KEY, who);
    return true;
  } catch (e) {
    return false;
  }
}
