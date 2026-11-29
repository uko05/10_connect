// missions.js — トップ画面のミッション(2026-11-30 ユーザーの決定)
//
// きまり:
//  - バトルでUPがもらえるのはミッションだけ(1戦ごとのUPはなし)。ログインボーナスもデイリーの「ログイン」に含める。
//  - かけらはガチャでしか手に入らない(ミッションの報酬はUPだけ)。
//  - デイリーは毎日 朝5時、ウィークリーは毎週 月曜の朝5時に新しくなる(日本時間。おみくじの0時とは別)。
//  - 報酬は自動では入らない。達成したら「受け取る」を押す。
//  - 報酬の数字は仮(2026-11-30「数値はいったん調整する」)。下の DAILY / WEEKLY を直せば変わる。
//
// 数え方(試合のコードには手を入れない):
//  その日・その週の最初にトップ画面を開いた時の connectUsers の戦績(ランク戦の試合数・勝ち数、CPU戦の戦績、
//  挑戦シリーズの戦績、キャラごとの勝ち数)を「基準」として覚え、今の戦績との差で進み具合を出す。
//  ランク戦の数字はサーバー(Cloud Functions)だけが書くので、ランク戦のミッションはズルしにくい。
//
// データ: omikujiUsers/{共有ID}.connectMissions(UPと同じドキュメント。ガチャと同じく画面側から書く)
//   { day: '2026-11-30', db: {mc, wc, sb, sw, ul}, dc: [受け取ったデイリーのID],
//     week: '2026-11-30'(その週の月曜), wb: {wc, ch, cw: {キャラID: 勝ち数}}, wl: [ログインした日], wd: [受け取ったウィークリーのID] }
//   受け取る時は1つのトランザクションで ukoPoints を足し、ukoPointsLog に type 'connectMission' を残す。
//
// 読み取り: トップ画面を開くたびに omikujiUsers を1件(connectUsers は main.js がもともと読んでいるものを使う)。
//   ミッション画面を開いた時に両方を1件ずつ読み直す。受け取る時はトランザクションで1件。

import { db, getSharedUserId } from './firebaseConfig.js';
import {
    doc, getDoc, setDoc, runTransaction, increment, collection, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const RESET_HOUR = 5;   // 日本時間の朝5時に切り替え

// ===== ミッションの中身(数字は仮) =====
// value(p): 進み具合。p は progress() の結果
const DAILY = [
    { id: 'login', up: 10, goal: 1, name: ['ログインする', 'Log in'], value: () => 1 },
    // 1戦が長いので、デイリーは1〜2戦で終わる量にする(2026-11-30 ユーザー: 「必殺技を3回使用」など)
    { id: 'ult3', up: 15, goal: 3, name: ['必殺技を3回使う（ランク戦・CPU戦）', 'Use your Ultimate 3 times (Ranked / CPU)'], value: (p) => p.dUlts },
    { id: 'win1', up: 20, goal: 1, name: ['1勝する（ランク戦・CPU戦はNORMAL以上）', 'Win 1 battle (Ranked, or CPU on NORMAL or higher)'], value: (p) => p.dRankWins + p.dCpuWins },
];
const DAILY_ALL = { id: 'all', up: 15, goal: DAILY.length, name: ['デイリーミッションをすべて達成する', 'Complete all daily missions'] };
const WEEKLY = [
    { id: 'login5', up: 50, goal: 5, name: ['5日ログインする', 'Log in on 5 days'], value: (p) => p.wLoginDays },
    { id: 'rankWin5', up: 40, goal: 5, name: ['ランク戦で5勝する', 'Win 5 ranked battles'], value: (p) => p.wRankWins },
    { id: 'chara3', up: 30, goal: 3, name: ['ちがう3キャラで勝つ（ランク戦・CPU戦）', 'Win with 3 different characters (Ranked / CPU)'], value: (p) => p.wCharas },
    { id: 'challenge3', up: 30, goal: 3, name: ['挑戦モードに3回挑戦する', 'Try the Challenge mode 3 times'], value: (p) => p.wChallenges },
];
const CPU_WIN_LEVELS = ['normal', 'hard', 'bakatare'];

const isEn = () => localStorage.getItem('lang') === 'en';
const L = (ja, en) => (isEn() ? en : ja);
const nameOf = (m) => (isEn() ? m.name[1] : m.name[0]);
const UP_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16V8M8.5 11.5L12 8l3.5 3.5"/></svg>';

// ===== 日付(朝5時区切り) =====
function shifted(now = Date.now()) {
    // 日本時間から5時間引いた時刻。UTCの関数で読むと「5時区切りの日本の日付」になる
    return new Date(now + (9 - RESET_HOUR) * 3600 * 1000);
}
const ymd = (d) => d.toISOString().slice(0, 10);
export function dayKey(now) { return ymd(shifted(now)); }
export function weekKey(now) {
    const d = shifted(now);
    const back = (d.getUTCDay() + 6) % 7;   // 月曜まで何日戻るか
    return ymd(new Date(d.getTime() - back * 86400 * 1000));
}

// ===== 戦績から数を取り出す =====
function snapshot(u) {
    u = u || {};
    let sb = 0, sw = 0;
    const cw = {};
    Object.entries(u.charaWins || {}).forEach(([id, n]) => { cw[id] = (cw[id] || 0) + (n || 0); });
    Object.entries(u.soloRecords || {}).forEach(([lv, r]) => {
        if (!r) return;
        sb += (r.w || 0) + (r.l || 0) + (r.d || 0);
        if (CPU_WIN_LEVELS.includes(lv)) sw += r.w || 0;
        Object.entries(r.c || {}).forEach(([id, x]) => { cw[id] = (cw[id] || 0) + ((x && x.w) || 0); });
    });
    let ch = 0;
    Object.values(u.challengeRecords || {}).forEach((r) => { ch += ((r && r.clears) || 0) + ((r && r.fails) || 0); });
    // 必殺技: ランク戦は achStats.ultUsedTotal、CPU戦は soloRecords.{難易度}.u
    let ul = (u.achStats && u.achStats.ultUsedTotal) || 0;
    Object.values(u.soloRecords || {}).forEach((r) => { ul += (r && r.u) || 0; });
    return { mc: u.matchCount || 0, wc: u.winCount || 0, sb, sw, ch, cw, ul };
}

function progress(m, u) {
    const s = snapshot(u);
    const db0 = m.db || {}, wb = m.wb || {};
    const wcw = wb.cw || {};
    const pos = (n) => Math.max(0, n || 0);
    return {
        dBattles: pos(s.mc - (db0.mc || 0)) + pos(s.sb - (db0.sb || 0)),
        dRankWins: pos(s.wc - (db0.wc || 0)),
        dCpuWins: pos(s.sw - (db0.sw || 0)),
        dUlts: db0.ul == null ? 0 : pos(s.ul - db0.ul),
        wLoginDays: (m.wl || []).length,
        wRankWins: pos(s.wc - (wb.wc || 0)),
        wCharas: Object.keys(s.cw).filter((id) => s.cw[id] > (wcw[id] || 0)).length,
        wChallenges: pos(s.ch - (wb.ch || 0)),
    };
}

// 一覧: [{ kind, m(定義), value, done, claimed }]
function listMissions(m, u) {
    const p = progress(m, u);
    const dc = m.dc || [], wcl = m.wd || [];
    const daily = DAILY.map((x) => {
        const v = Math.min(x.goal, x.value(p));
        return { kind: 'd', def: x, value: v, done: v >= x.goal, claimed: dc.includes(x.id) };
    });
    const nDone = daily.filter((x) => x.done).length;
    daily.push({ kind: 'd', def: DAILY_ALL, value: nDone, done: nDone >= DAILY_ALL.goal, claimed: dc.includes(DAILY_ALL.id) });
    const weekly = WEEKLY.map((x) => {
        const v = Math.min(x.goal, x.value(p));
        return { kind: 'w', def: x, value: v, done: v >= x.goal, claimed: wcl.includes(x.id) };
    });
    return { daily, weekly };
}

const claimable = (lists) => [...lists.daily, ...lists.weekly].filter((x) => x.done && !x.claimed);

// 日・週が変わっていたら基準を取り直し、今日のログインを記録する。変わったら書き込む(1日1回)
function rollOver(m, u, now) {
    const today = dayKey(now), week = weekKey(now);
    let changed = false;
    m = { ...(m || {}) };
    const s = snapshot(u);
    if (m.week !== week) {
        m.week = week;
        m.wb = { wc: s.wc, ch: s.ch, cw: s.cw };
        m.wl = [];
        m.wd = [];
        changed = true;
    }
    if (m.day !== today) {
        m.day = today;
        m.db = { mc: s.mc, wc: s.wc, sb: s.sb, sw: s.sw, ul: s.ul };
        m.dc = [];
        changed = true;
    }
    // v1.90.0 の基準には必殺技の数が無いので、今の数を基準にする(それまでの分をまとめて数えないように)
    if (m.db && m.db.ul == null) {
        m.db = { ...m.db, ul: s.ul };
        changed = true;
    }
    if (!(m.wl || []).includes(today)) {
        m.wl = [...(m.wl || []), today];
        changed = true;
    }
    return { m, changed };
}

// ===== トップ画面から呼ぶ: 基準の更新と、受け取れる報酬があるかどうか =====
let cache = { m: null, u: null, up: 0 };

export async function initMissions(userData, dotEl) {
    try {
        const ref = doc(db, 'omikujiUsers', getSharedUserId());
        const snap = await getDoc(ref);
        const data = snap.exists() ? snap.data() : {};
        const { m, changed } = rollOver(data.connectMissions, userData, Date.now());
        // UPのデータもコネバトの戦績もまだ無い人(初めて来た人・自動テストの新しいブラウザ)は、空のドキュメントを作らない
        if (changed && (snap.exists() || userData)) await setDoc(ref, { connectMissions: m }, { merge: true });
        cache = { m, u: userData, up: data.ukoPoints || 0 };
        if (dotEl) dotEl.hidden = claimable(listMissions(m, userData)).length === 0;
    } catch (e) {
        console.warn('[missions] init failed', e);
    }
}

// ===== 受け取る(1つ、またはまとめて) =====
async function claimTx(ids, u) {
    const userId = getSharedUserId();
    const ref = doc(db, 'omikujiUsers', userId);
    let got = 0, after = null;
    await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        const data = snap.exists() ? snap.data() : {};
        const { m } = rollOver(data.connectMissions, u, Date.now());
        const lists = listMissions(m, u);
        const ok = claimable(lists).filter((x) => ids.includes(x.def.id));
        if (!ok.length) throw new Error('NOTHING');
        got = ok.reduce((a, x) => a + x.def.up, 0);
        m.dc = [...(m.dc || []), ...ok.filter((x) => x.kind === 'd').map((x) => x.def.id)];
        m.wd = [...(m.wd || []), ...ok.filter((x) => x.kind === 'w').map((x) => x.def.id)];
        tx.set(ref, { connectMissions: m, ukoPoints: increment(got) }, { merge: true });
        tx.set(doc(collection(db, 'ukoPointsLog')), {
            userId, amount: got, type: 'connectMission',
            meta: { ids: ok.map((x) => `${x.kind}:${x.def.id}`), day: m.day, week: m.week },
            createdAt: serverTimestamp(),
        });
        after = { m, up: (data.ukoPoints || 0) + got };
    });
    cache = { m: after.m, u, up: after.up };
    return got;
}

// ===== 画面 =====
let modal = null;
let tab = 'd';
let busy = false;
let dotRef = null;

function buildModal() {
    modal = document.createElement('div');
    modal.className = 'mission-modal';
    modal.innerHTML = `
      <div class="ms-panel" role="dialog" aria-modal="true">
        <button class="ms-close" aria-label="close">&times;</button>
        <div class="ms-head">
          <h2 class="ms-title">${L('ミッション', 'Missions')}<small>MISSION</small></h2>
          <div class="ms-wallet"><span>${UP_SVG}<b class="ms-up-n">-</b> UP</span></div>
        </div>
        <div class="ms-tabs">
          <button data-tab="d">${L('デイリー', 'Daily')}<i class="ms-tab-dot" hidden></i></button>
          <button data-tab="w">${L('ウィークリー', 'Weekly')}<i class="ms-tab-dot" hidden></i></button>
        </div>
        <div class="ms-reset"></div>
        <div class="ms-list"></div>
        <div class="ms-foot">
          <span class="ms-msg"></span>
          <button class="ms-all" type="button">${L('まとめて受け取る', 'Claim all')}</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    modal.addEventListener('click', (e) => { if (e.target === modal) closeMissions(); });
    modal.querySelector('.ms-close').addEventListener('click', closeMissions);
    modal.querySelectorAll('.ms-tabs button').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; render(); }));
    modal.querySelector('.ms-all').addEventListener('click', () => {
        const lists = listMissions(cache.m || {}, cache.u);
        doClaim(claimable(lists).map((x) => x.def.id));
    });
}

function resetText() {
    // 次の切り替えまでの時間
    const now = Date.now();
    const s = shifted(now);
    const msDay = 86400 * 1000;
    const sinceDay = s.getTime() % msDay;
    let left = msDay - sinceDay;
    if (tab === 'w') left += ((7 - ((s.getUTCDay() + 6) % 7)) - 1) * msDay;
    const h = Math.floor(left / 3600000), d = Math.floor(h / 24);
    const span = d > 0 ? L(`${d}日${h % 24}時間`, `${d}d ${h % 24}h`) : L(`${h}時間${Math.floor(left / 60000) % 60}分`, `${h}h ${Math.floor(left / 60000) % 60}m`);
    return tab === 'd'
        ? L(`毎日 朝5時に新しくなります（あと ${span}）`, `Resets daily at 5:00 JST (in ${span})`)
        : L(`毎週 月曜の朝5時に新しくなります（あと ${span}）`, `Resets Mondays at 5:00 JST (in ${span})`);
}

function render() {
    if (!modal) return;
    const lists = listMissions(cache.m || {}, cache.u);
    modal.querySelector('.ms-up-n').textContent = (cache.up || 0).toLocaleString();
    modal.querySelectorAll('.ms-tabs button').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.tab === tab);
        const items = b.dataset.tab === 'd' ? lists.daily : lists.weekly;
        b.querySelector('.ms-tab-dot').hidden = !items.some((x) => x.done && !x.claimed);
    });
    modal.querySelector('.ms-reset').textContent = resetText();
    const items = tab === 'd' ? lists.daily : lists.weekly;
    const box = modal.querySelector('.ms-list');
    box.innerHTML = '';
    items.forEach((x) => {
        const row = document.createElement('div');
        row.className = 'ms-row' + (x.claimed ? ' is-claimed' : x.done ? ' is-done' : '');
        const pct = Math.round((x.value / x.def.goal) * 100);
        row.innerHTML = `
          <div class="ms-main">
            <div class="ms-name"></div>
            <div class="ms-bar"><i style="width:${pct}%"></i></div>
          </div>
          <div class="ms-count">${x.value} / ${x.def.goal}</div>
          <div class="ms-reward">${UP_SVG}<b>${x.def.up}</b></div>
          <button class="ms-btn" type="button"></button>`;
        row.querySelector('.ms-name').textContent = nameOf(x.def);
        const btn = row.querySelector('.ms-btn');
        if (x.claimed) { btn.textContent = L('受け取り済み', 'Claimed'); btn.disabled = true; }
        else if (x.done) { btn.textContent = L('受け取る', 'Claim'); btn.disabled = busy; btn.addEventListener('click', () => doClaim([x.def.id])); }
        else { btn.textContent = L('未達成', 'Not yet'); btn.disabled = true; }
        box.appendChild(row);
    });
    const any = claimable(lists);
    const all = modal.querySelector('.ms-all');
    all.disabled = busy || any.length < 2;
    all.hidden = any.length < 2;
    if (dotRef) dotRef.hidden = any.length === 0;
}

function setMsg(t) { if (modal) modal.querySelector('.ms-msg').textContent = t || ''; }

async function doClaim(ids) {
    if (busy || !ids.length) return;
    busy = true;
    render();
    setMsg('');
    try {
        const got = await claimTx(ids, cache.u);
        setMsg(L(`${got} UP を受け取りました`, `Received ${got} UP`));
    } catch (e) {
        if (e.message !== 'NOTHING') console.error('[missions] claim failed', e);
        setMsg(e.message === 'NOTHING' ? L('受け取れる報酬がありません', 'Nothing to claim') : L('受け取りに失敗しました', 'Failed to claim'));
    }
    busy = false;
    render();
}

export async function openMissions(getUserData, dotEl) {
    dotRef = dotEl || dotRef;
    if (!modal) buildModal();
    modal.classList.add('is-open');
    setMsg(L('読み込み中…', 'Loading...'));
    render();
    try {
        // 戦績とUPを読み直す(対戦後に開き直した時のため)
        const u = await getUserData();
        await initMissions(u, dotRef);
        setMsg('');
    } catch (e) {
        console.error('[missions] load failed', e);
        setMsg(L('読み込みに失敗しました', 'Failed to load'));
    }
    render();
}

export function closeMissions() {
    if (modal) modal.classList.remove('is-open');
}

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMissions(); });
