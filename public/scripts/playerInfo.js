// playerInfo.js - プレイヤー情報画面（レート・アチーブメント・称号の表示）
import { authReady, getSharedUserId, db } from './firebaseConfig.js';
import {
  doc,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { APP_VERSION } from './version.js';
import { ensureUserDoc, getUserRating, getUserRank, savePlayerName, syncSharedUserId } from './eloRating.js';
import { getRankTier, getRankCssClass, getRankBadgePath, getRankByRating } from './rankConfig.js';
import { SEASON_FIRST, seasonKeyOf, seasonStarted, seasonLabel, seasonPeriodText, seasonEndMs, ownedSeasonBadges, seasonChip } from './seasons.js';
import { updateDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { ACHIEVEMENT_GROUPS, ALL_ACHIEVEMENTS } from './achievements.js';
import { getAchievementViewModel, setEquippedTitle, debugForceUnlockAchievement, debugForceResetAchievement, fitChipText } from './achievementManager.js';
import { showAchievementToast, showCharacterUnlockModal } from './achievementToast.js';
import { characterData } from './characterData.js';
import { drawStoneAt } from './renderer.js';
import {
    COSMETIC_GROUPS, cosmeticList, cosmeticName, ownsCosmetic, getMyCosmetic, setMyCosmetic,
    makeDropFxPreview, makeRankFramePreview, makeCharaFramePreview,
} from './cosmetics.js';
import { STONE_SKINS, STONE_SKIN_GROUPS, ownsStoneSkin, getStoneSkinId, setStoneSkinId, skinIconUrl,
    getStoneShape, setStoneShape, getStoneSkinById,
    BATTLE_BACKGROUNDS, getBattleBgId, setBattleBgId, applyBattleBackground, ownsBattleBg,
    getHideOpponentSkin, setHideOpponentSkin } from './designSettings.js';

// 背景(デザイン変更で選んだもの)
applyBattleBackground();
import { getHubHeroSetting, setHubHeroSetting, heroCandidates, heroWins, canFixHero, HERO_FIXED_MIN_WINS, syncHubArtUnlocks } from './hubHero.js';
import { setupSettingsModal, bindSettingsUI, getDisplayColor, VOICE_GAIN } from './settingsManager.js';
import { initLang, t, getAchGroupName, getAchText, getCharaAchText, getCharaText } from './i18n.js';
import { CPU_DIFFICULTY_LEVELS } from './settingsManager.js';
import { CHALLENGE_MODES, challengeText, BASE_IDS, REVERSE_WINS } from './challengeManager.js';

initLang();
setupSettingsModal('settingsButton', 'settingsModal');
bindSettingsUI(document.getElementById('basicSettingsPanel'), null, () => renderStats(latestUserData)); // 基本設定タブ(音量・クリック操作・言語)

// ---------- 音量バーの試聴(2026-10-20) ----------
// バーから指を離した時(change)に、その音量で1回だけ鳴らす。ドラッグ中(input)は鳴らさない。
// システム音量は石を置く音、ボイス音量は石を置いた時のキャラの声(ランダムに選んだ1人。画面を開いている間は同じキャラ)。
// 未解放の隠しキャラは声でネタバレになるので選ばない(heroCandidates と同じ判定)。
const previewSe = new Audio('public/scripts/sound/moveSound.wav');
let previewVoice = null;
let previewChara = null;
let previewPlayed = false;
function pickPreviewChara() {
    const list = heroCandidates(latestUserData).filter((c) => c.kind === 'chara' && c.voice_attack);
    if (!list.length) return;
    previewChara = list[Math.floor(Math.random() * list.length)];
}
function playPreview(audio, volume) {
    [previewSe, previewVoice].forEach((a) => { if (a) { a.pause(); a.currentTime = 0; } });
    if (!audio || volume <= 0) return;
    audio.volume = volume; audio.currentTime = 0;
    audio.play().catch(() => {});
    previewPlayed = true;
}
document.getElementById('systemvolumeSlider')?.addEventListener('change', (e) => playPreview(previewSe, Number(e.target.value)));
document.getElementById('voicevolumeSlider')?.addEventListener('change', (e) => {
    if (!previewChara) pickPreviewChara();
    if (!previewChara) return;
    if (!previewVoice || previewVoice.dataset.chara !== previewChara.charaID) {
        previewVoice = new Audio(previewChara.voice_attack); previewVoice.dataset.chara = previewChara.charaID;
    }
    playPreview(previewVoice, Number(e.target.value) * VOICE_GAIN); // 声は実際のゲームと同じく半分の音量
});

// 言語切替時にアチーブメント一覧・称号スロットを即時再描画
document.querySelectorAll('input[name="langSelect"]').forEach(radio => {
    radio.addEventListener('change', () => {
        renderTitleSlots(latestUserData);
        renderAchievements();
        renderSeason();
    });
});

// キャラ別アチーブメント（solo_bakatare_XXX / chara_win10_XXX 等）を含むi18n名前解決
function resolveAchName(achId, jaName) {
    if (!achId) return jaName || '';
    const charaMatch =
        achId.startsWith('chara_win10_') ? achId.slice('chara_win10_'.length) :
        achId.startsWith('chara_win50_') ? achId.slice('chara_win50_'.length) :
        (achId.startsWith('solo_bakatare_') && achId !== 'solo_bakatare_all') ? achId.slice('solo_bakatare_'.length) :
        null;
    if (charaMatch !== null) {
        const charaEnName = getCharaText(charaMatch, 'name');
        return getCharaAchText(achId, jaName, '', charaEnName ?? jaName).name;
    }
    return getAchText(achId, 'name') ?? jaName;
}
document.getElementById('version').textContent = APP_VERSION;

document.getElementById('backToHubButton').addEventListener('click', () => {
    window.location.href = 'index.html';
});

let currentUid = null;
let latestUserData = {};
pickPreviewChara(); // 音量の試聴に使うキャラ(未ログインの間は隠しキャラ以外から)。latestUserData の宣言より後で呼ぶ
let currentSlot = 0; // 称号スロット（0=アチーブメント1, 1=アチーブメント2）。タブで切り替える
let isAdminUser = false;    // ロール「管理者」: 全アチーブメントを解放・リセットできる
let isDebugUser = false;    // ロール「デバッガー」(または「コネクトバトル」の印): 新キャラ解放アチーブだけ解放・リセットできる

document.addEventListener('DOMContentLoaded', async () => {
    try {
        const user = await authReady;
        currentUid = user.uid;
        await ensureUserDoc(user.uid);
        syncSharedUserId(user.uid, getSharedUserId());

        const uidDisplay = document.getElementById('userIdDisplay');
        const copyBtn = document.getElementById('copyUserIdButton');
        if (uidDisplay) uidDisplay.textContent = currentUid;
        if (copyBtn) {
            copyBtn.style.display = '';
            copyBtn.addEventListener('click', () => {
                navigator.clipboard.writeText(currentUid).then(() => {
                    copyBtn.textContent = '✓';
                    setTimeout(() => { copyBtn.textContent = t('btnCopy'); }, 1500);
                });
            });
        }

        const myRating = await getUserRating(user.uid);
        latestUserData = myRating || {};
        // 解放済みの隠しキャラも候補に入れて選び直す(まだ一度も試聴していない時だけ。鳴らした後に声が変わらないように)
        if (!previewPlayed) pickPreviewChara();

        const roleSnap = await getDoc(doc(db, 'sharedUserRoles', getSharedUserId()));
        // 管理者は全アチーブメント、デバッガーは新キャラ解放アチーブだけ(2026-10-02)
        if (roleSnap.exists()) {
            const roleData = roleSnap.data();
            isAdminUser = roleData.role === 'admin';
            isDebugUser = roleData.role === 'debugger' || !!roleData.debugConnect;
        }

        const nameInput = document.getElementById('playerInfoNameInput');
        if (nameInput) nameInput.value = latestUserData.playerName || '';

        renderRankInfo(latestUserData);
        renderStats(latestUserData);
        renderSeason();
        renderTitleSlots(latestUserData);
        renderAchievements();
        renderHeroSetting();
        // 原神おみくじの裏面(10枚)の解放を反映してから、タイトル画面のキャラの選択肢を描き直す
        // ガチャの所持もこの読み込みで最新になるので、石・背景の選択肢も描き直す(2026-11-23)
        syncHubArtUnlocks(currentUid, latestUserData).then((d) => {
            latestUserData = d || latestUserData;
            renderHeroSetting();
            renderStoneSkinSetting();
            renderBattleBgSetting();
            renderCosmeticSettings();
        });
        renderStoneSkinSetting();
        renderBattleBgSetting();
        renderCosmeticSettings();
    } catch (error) {
        console.error('[playerInfo] Auth initialization failed:', error);
    }
});

// ===== 戦績タブ(2026-11-03) =====
// ランク戦: matchCount/winCount と charaWins/charaLosses(サーバーが記録)。
// CPU戦: soloRecords[難易度] = { w, l, d, c: { [キャラID]: { w, l, d } } }(achievementManager.js)。
// 挑戦シリーズ: challengeRecords[mode] = { clears, fails, best }(challengeManager.js)。
// どれも画面を開いた時に読んでいる connectUsers の1件から作るので、読み取りは増えない。
let statsCpuFilter = 'all';
const escStat = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const statCharaName = (id) => getCharaText(id, 'name') ?? characterData.find((c) => c.charaID === id)?.name ?? id;
const statCharaIcon = (id) => characterData.find((c) => c.charaID === id)?.src || '';
function statRate(w, l) {
    return w + l > 0 ? `${Math.round((w / (w + l)) * 100)}%` : '-';
}
// rows: [{ id?, label, w, l, d }]。showDraw なら「分」の列も出す
function statsTable(rows, firstHeader, showDraw) {
    if (!rows.length) return `<div class="stats-empty">${escStat(t('statsNone'))}</div>`;
    const head = `<tr><th class="stats-name">${escStat(firstHeader)}</th><th>${escStat(t('statsWin'))}</th><th>${escStat(t('statsLose'))}</th>${showDraw ? `<th>${escStat(t('statsDraw'))}</th>` : ''}<th>${escStat(t('statsRate'))}</th></tr>`;
    const body = rows.map((r) => {
        const icon = r.id ? `<img class="stats-icon" src="${escStat(statCharaIcon(r.id))}" alt="" loading="lazy">` : '';
        return `<tr${r.total ? ' class="stats-total"' : ''}><td class="stats-name">${icon}<span>${escStat(r.label)}</span></td><td>${r.w}</td><td>${r.l}</td>${showDraw ? `<td>${r.d || 0}</td>` : ''}<td>${statRate(r.w, r.l)}</td></tr>`;
    }).join('');
    return `<table class="stats-table"><thead>${head}</thead><tbody>${body}</tbody></table>`;
}
// キャラの行を、試合数の多い順に並べる
function charaRows(map) {
    return Object.entries(map)
        .map(([id, r]) => ({ id, label: statCharaName(id), w: r.w || 0, l: r.l || 0, d: r.d || 0 }))
        .filter((r) => r.w + r.l + r.d > 0)
        .sort((a, b) => (b.w + b.l + b.d) - (a.w + a.l + a.d) || a.id.localeCompare(b.id));
}

function renderStats(userData) {
    const d = userData || {};
    // --- ランク戦 ---
    const rankedEl = document.getElementById('statsRanked');
    if (rankedEl) {
        const mc = d.matchCount || 0;
        const wc = d.winCount || 0;
        const map = {};
        Object.entries(d.charaWins || {}).forEach(([id, n]) => { (map[id] ||= {}).w = n; });
        Object.entries(d.charaLosses || {}).forEach(([id, n]) => { (map[id] ||= {}).l = n; });
        const rows = charaRows(map);
        if (mc > 0) rows.unshift({ label: t('statsTotal'), w: wc, l: Math.max(0, mc - wc), total: true });
        rankedEl.innerHTML = statsTable(rows, t('statsChara'), false);
    }
    // --- CPU戦 ---
    const cpuEl = document.getElementById('statsCpu');
    if (cpuEl) {
        const rec = d.soloRecords || {};
        const levels = CPU_DIFFICULTY_LEVELS.filter((lv) => rec[lv.id]);
        const sum = { w: 0, l: 0, d: 0 };
        const diffRows = levels.map((lv) => {
            const r = rec[lv.id];
            sum.w += r.w || 0; sum.l += r.l || 0; sum.d += r.d || 0;
            return { label: lv.label, w: r.w || 0, l: r.l || 0, d: r.d || 0 };
        });
        if (diffRows.length > 1) diffRows.unshift({ label: t('statsTotal'), ...sum, total: true });
        if (statsCpuFilter !== 'all' && !rec[statsCpuFilter]) statsCpuFilter = 'all';
        // キャラ別: 「すべて」なら全難易度の合計、難易度を選んだらその難易度だけ
        const charaMap = {};
        levels.filter((lv) => statsCpuFilter === 'all' || lv.id === statsCpuFilter).forEach((lv) => {
            Object.entries(rec[lv.id].c || {}).forEach(([id, r]) => {
                const m = (charaMap[id] ||= { w: 0, l: 0, d: 0 });
                m.w += r.w || 0; m.l += r.l || 0; m.d += r.d || 0;
            });
        });
        const filterBtns = levels.length
            ? `<div class="stats-filter">${[{ id: 'all', label: t('statsAll') }, ...levels].map((lv) =>
                `<button type="button" class="stats-filter-btn${lv.id === statsCpuFilter ? ' active' : ''}" data-diff="${escStat(lv.id)}">${escStat(lv.label)}</button>`).join('')}</div>`
            : '';
        cpuEl.innerHTML = statsTable(diffRows, t('statsDiff'), true)
            + (levels.length ? `${filterBtns}${statsTable(charaRows(charaMap), t('statsChara'), true)}` : '');
        cpuEl.querySelectorAll('.stats-filter-btn').forEach((btn) => {
            btn.addEventListener('click', () => { statsCpuFilter = btn.dataset.diff; renderStats(latestUserData); });
        });
    }
    // --- 挑戦シリーズ ---
    const chEl = document.getElementById('statsChallenge');
    if (chEl) {
        const rec = d.challengeRecords || {};
        const rows = CHALLENGE_MODES.filter((m) => rec[m]).map((m) => {
            const r = rec[m];
            const total = m === 'reverse' ? REVERSE_WINS : BASE_IDS.length;
            return `<tr><td class="stats-name"><span>${escStat(challengeText(m).name)}</span></td><td>${r.clears || 0}</td><td>${r.fails || 0}</td><td>${escStat(t('statsBestValue').replace('{n}', r.best || 0).replace('{total}', total))}</td></tr>`;
        });
        chEl.innerHTML = rows.length
            ? `<table class="stats-table"><thead><tr><th class="stats-name">${escStat(t('statsMode'))}</th><th>${escStat(t('statsClears'))}</th><th>${escStat(t('statsFails'))}</th><th>${escStat(t('statsBest'))}</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
            : `<div class="stats-empty">${escStat(t('statsNone'))}</div>`;
    }
}

// ===== シーズンタブ(2026-11-30、seasons.js) =====
// 今のシーズン・期間中の最高ランク・持っているバッジ。バッジを押すと付けられる(称号の上に出て、対戦相手にも見える)。
// 読み取りは増えない(画面を開いた時の connectUsers の1件を使う)。付け外しは書き込み1回
function renderSeason() {
    const box = document.getElementById('seasonPanel');
    if (!box) return;
    const L = (ja, en) => (isEn() ? en : ja);
    const u = latestUserData || {};
    const cur = seasonKeyOf();
    const parts = [];

    if (!seasonStarted()) {
        parts.push(`<div class="season-now"><div class="season-now-title">${escStat(L(`最初のシーズン「${seasonLabel(SEASON_FIRST)}」は ${SEASON_FIRST.slice(0, 4)}年1月1日から始まります`, `The first season, ${seasonLabel(SEASON_FIRST)}, starts on Jan 1, ${SEASON_FIRST.slice(0, 4)}`))}</div></div>`);
    } else {
        const days = Math.max(0, Math.ceil((seasonEndMs(cur) - Date.now()) / 86400000));
        const peak = u.season === cur && typeof u.seasonPeak === 'number' ? u.seasonPeak : null;
        const peakTier = peak !== null ? getRankByRating(peak) : null;
        const peakHtml = peakTier
            ? `<img src="${escStat(getRankBadgePath(peak))}" alt=""><span class="player-rating ${peakTier.cssClass}">${escStat(peakTier.name)}</span><span class="season-peak-rate">(${peak})</span>`
            : `<span class="season-peak-none">${escStat(L('まだランク戦をしていません', 'No ranked matches yet'))}</span>`;
        parts.push(`<div class="season-now">
            <div class="season-now-title">${escStat(L('いまのシーズン', 'Current season'))}：<b>${escStat(seasonLabel(cur))}</b>
                <span class="season-now-period">${escStat(seasonPeriodText(cur))}・${escStat(L(`あと${days}日`, `${days} days left`))}</span></div>
            <div class="season-peak"><span class="season-peak-label">${escStat(L('今シーズンの最高ランク', 'Best rank this season'))}</span>${peakHtml}</div>
        </div>`);
    }
    parts.push(`<p class="season-note">${escStat(L(
        'シーズンは3か月ごと（冬1〜3月・春4〜6月・夏7〜9月・秋10〜12月）。シーズン中にランク戦をすると、終わった時にその期間の最高ランクのバッジがもらえます。次のシーズンはレートが1500に半分近づいた所から始まります。',
        'Seasons last 3 months (Winter Jan–Mar, Spring Apr–Jun, Summer Jul–Sep, Autumn Oct–Dec). Play ranked during a season to receive a badge of your best rank when it ends. Your rating then moves halfway back toward 1500.'))}</p>`);

    const owned = ownedSeasonBadges(u);
    parts.push(`<div class="season-badges-title">${escStat(L('持っているバッジ', 'Your badges'))}</div>`);
    if (!owned.length) {
        parts.push(`<div class="stats-empty">${escStat(L('まだバッジはありません', 'No badges yet'))}</div>`);
    }
    box.innerHTML = parts.join('');

    if (owned.length) {
        const grid = document.createElement('div');
        grid.className = 'season-badge-grid';
        const equipped = u.equippedSeasonBadge || null;
        owned.forEach((b) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'season-badge-option' + (b.key === equipped ? ' selected' : '');
            btn.appendChild(seasonChip(b));
            const sub = document.createElement('span');
            sub.className = 'season-badge-sub';
            sub.textContent = b.key === equipped ? L('設定中（押すと外す）', 'Equipped (tap to remove)') : L(`最高レート ${b.peak}`, `Best rating ${b.peak}`);
            btn.appendChild(sub);
            btn.addEventListener('click', () => setSeasonBadge(b.key === equipped ? null : b.key));
            grid.appendChild(btn);
        });
        box.appendChild(grid);
        const fb = document.createElement('div');
        fb.id = 'seasonFeedback';
        fb.className = 'save-name-feedback';
        box.appendChild(fb);
    }
}

async function setSeasonBadge(key) {
    if (!currentUid) return;
    try {
        await updateDoc(doc(db, 'connectUsers', currentUid), { equippedSeasonBadge: key });
        latestUserData = { ...latestUserData, equippedSeasonBadge: key };
        renderSeason();
        flashSaved('seasonFeedback');
    } catch (e) {
        console.warn('[playerInfo] シーズンのバッジの保存に失敗:', e);
    }
}

// ページのタブ(アチーブメント / タイトル画面 …)の切り替え(2026-10-11)
document.querySelectorAll('.pi-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
        const key = btn.dataset.piTab;
        document.querySelectorAll('.pi-tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.pi-tab-panel').forEach((p) => { p.hidden = p.dataset.piPanel !== key; });
    });
});

// デザイン変更タブ「タイトル画面のキャラ」: トップ画面の左に出すキャラを「ランダム」か1人に固定する(hubHero.js、この端末に保存)。
// 未解放の隠しキャラは候補に出さない。固定にできるのは、そのキャラでランク戦に5勝以上したキャラだけ。
function renderHeroSetting() {
    const grid = document.getElementById('heroSettingGrid');
    if (!grid) return;
    const current = getHubHeroSetting();
    const candidates = heroCandidates(latestUserData);
    const selected = candidates.some((c) => c.charaID === current) && canFixHero(latestUserData, current) ? current : 'random';
    grid.innerHTML = '';

    const makeOption = (value, inner, label, lockedText = '') => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'hero-option' + (value === selected ? ' selected' : '') + (lockedText ? ' locked' : '');
        btn.innerHTML = inner;
        const span = document.createElement('span');
        span.textContent = label;
        btn.appendChild(span);
        if (lockedText) {
            // まだ固定にできないキャラ: あと何勝で選べるかを出す
            const lock = document.createElement('div');
            lock.className = 'hero-option-lock';
            lock.textContent = lockedText;
            btn.appendChild(lock);
            btn.disabled = true;
            grid.appendChild(btn);
            return;
        }
        btn.addEventListener('click', () => {
            setHubHeroSetting(value);
            renderHeroSetting();
            const fb = document.getElementById('heroSettingFeedback');
            if (fb) {
                fb.textContent = t('heroSaved');
                clearTimeout(renderHeroSetting.timer);
                renderHeroSetting.timer = setTimeout(() => { fb.textContent = ''; }, 2000);
            }
        });
        grid.appendChild(btn);
    };
    makeOption('random', '<div class="hero-option-random">?</div>', t('heroRandom'));
    candidates.forEach((c) => {
        const rest = c.kind === 'card' ? 0 : HERO_FIXED_MIN_WINS - heroWins(latestUserData, c.charaID);
        makeOption(c.charaID, `<img src="${c.src}" alt="" loading="lazy">`, getCharaText(c.charaID, 'name') || c.name,
            rest > 0 ? t('heroWinsLeft').replace('{n}', rest) : '');
    });
}

// 保存したことを数秒だけ知らせる
function flashSaved(id) {
    const fb = document.getElementById(id);
    if (!fb) return;
    fb.textContent = t('heroSaved');
    clearTimeout(flashSaved[id]);
    flashSaved[id] = setTimeout(() => { fb.textContent = ''; }, 2000);
}

const isEn = () => localStorage.getItem('lang') === 'en';

// デザイン変更タブ「石のデザイン」(designSettings.js)。自分の石にだけ反映される。
// いちばん上に「デフォルト(丸)」「デフォルト(四角)」を並べ、選んでいる形のスキンだけを下に出す。
// 石は形ごとに別アイテムなので、その形で持っていないスキンはグレーアウトして押せないようにする。
// 今はテストのため全スキンを持っている扱い(ガチャ実装時に所持チェックへ置き換える)
// 見本の石は、対戦中と同じ描き方(renderer.js の drawStoneAt)でcanvasに描く(2026-10-11)。
// CSSで似せて描くと、八角形のカットなどが実際の見た目と違ってしまうため。
// マーク画像は読み込みに少し時間がかかるので、読み込み後にもう一度描き直す(skinPreviewDraws)
const skinPreviewDraws = [];
function makeSkinPreview(colors, skin) {
    const wrap = document.createElement('div');
    wrap.className = 'skin-preview-pair';
    const SIZE = 52, dpr = Math.min(2, window.devicePixelRatio || 1);
    colors.forEach((c) => {
        const cv = document.createElement('canvas');
        cv.className = 'skin-preview-canvas';
        cv.width = cv.height = Math.round(SIZE * dpr);
        const ctx = cv.getContext('2d');
        const draw = () => {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, SIZE, SIZE);
            drawStoneAt(ctx, SIZE / 2, SIZE / 2, SIZE / 2 - 3, c, skin);
        };
        draw();
        skinPreviewDraws.push(draw);
        wrap.appendChild(cv);
    });
    return wrap;
}

function renderStoneSkinSetting() {
    const list = document.getElementById('skinSettingList');
    if (!list) return;
    const currentId = getStoneSkinId();
    const shape = getStoneShape();
    list.innerHTML = '';
    skinPreviewDraws.length = 0;
    clearTimeout(renderStoneSkinSetting.t1);
    clearTimeout(renderStoneSkinSetting.t2);
    const redrawAll = () => skinPreviewDraws.forEach((f) => f());
    renderStoneSkinSetting.t1 = setTimeout(redrawAll, 600);
    renderStoneSkinSetting.t2 = setTimeout(redrawAll, 2000);

    const addOption = (grid, { label, preview, selected, owned, wide, onClick }) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'skin-option' + (selected ? ' selected' : '') + (wide ? ' skin-option-wide' : '') + (owned ? '' : ' locked');
        btn.appendChild(preview);
        const span = document.createElement('span');
        span.textContent = label;
        btn.appendChild(span);
        if (!owned) btn.disabled = true;
        else btn.addEventListener('click', () => { onClick(); renderStoneSkinSetting(); flashSaved('skinSettingFeedback'); });
        grid.appendChild(btn);
    };
    const groupGrid = (name) => {
        const label = document.createElement('div');
        label.className = 'skin-group-label';
        label.textContent = name;
        list.appendChild(label);
        const grid = document.createElement('div');
        grid.className = 'skin-setting-grid';
        list.appendChild(grid);
        return grid;
    };

    // デフォルト: 丸・四角(どちらも全員が持っている)。押すと形も切り替わる
    const basic = groupGrid(isEn() ? 'Default' : 'デフォルト');
    [['round', isEn() ? 'Default (round)' : 'デフォルト（丸）'], ['square', isEn() ? 'Default (square)' : 'デフォルト（四角）'],
        ['octagon', isEn() ? 'Default (octagon)' : 'デフォルト（八角形）']].forEach(([sh, label]) => {
        addOption(basic, {
            label,
            preview: makeSkinPreview([getDisplayColor('red'), getDisplayColor('yellow')], getStoneSkinById('go', sh)),
            selected: currentId === 'go' && shape === sh,
            owned: ownsStoneSkin('go', sh),
            wide: true,
            onClick: () => { setStoneShape(sh); setStoneSkinId('go'); },
        });
    });

    // 元素・国: いま選んでいる形のものだけ出す
    STONE_SKIN_GROUPS.forEach((g) => {
        if (g.id === 'basic') return;
        const skins = STONE_SKINS.filter((s) => s.group === g.id);
        if (!skins.length) return;
        const grid = groupGrid(isEn() ? g.nameEn : g.name);
        skins.forEach((skin) => {
            addOption(grid, {
                label: isEn() ? skin.nameEn : skin.name,
                preview: makeSkinPreview([skin.color], getStoneSkinById(skin.id, shape)),
                selected: currentId === skin.id,
                owned: ownsStoneSkin(skin.id, shape),
                onClick: () => setStoneSkinId(skin.id),
            });
        });
    });
}

// 石のデザイン: 「相手の石はデフォルトで表示する」(相手のスキンが気になる人向け、2026-10-11)
const hideOppSkinToggle = document.getElementById('hideOppSkinToggle');
if (hideOppSkinToggle) {
    hideOppSkinToggle.checked = getHideOpponentSkin();
    hideOppSkinToggle.addEventListener('change', () => {
        setHideOpponentSkin(hideOppSkinToggle.checked);
        flashSaved('skinSettingFeedback');
    });
}

// デザイン変更タブ「背景」(designSettings.js)。すべての画面の背景になる
function renderBattleBgSetting() {
    const grid = document.getElementById('bgSettingGrid');
    if (!grid) return;
    const current = getBattleBgId();
    grid.innerHTML = '';
    BATTLE_BACKGROUNDS.forEach((bg) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        const owned = ownsBattleBg(bg.id);
        btn.className = 'bg-option' + (bg.id === current ? ' selected' : '') + (owned ? '' : ' locked');
        btn.innerHTML = `<img src="${bg.thumb || bg.file}" alt="" loading="lazy">`; // 背景には名前を付けない(画像だけ)
        if (!owned) { btn.disabled = true; grid.appendChild(btn); return; } // まだ持っていない背景はグレーアウト
        btn.addEventListener('click', () => {
            setBattleBgId(bg.id);
            applyBattleBackground(); // 選んだ瞬間にこの画面の背景も切り替える
            renderBattleBgSetting();
            flashSaved('bgSettingFeedback');
        });
        grid.appendChild(btn);
    });
}

// デザイン変更タブ「石置きエフェクト」「ランク欄の枠」「キャラ枠」(2026-12-01、cosmetics.js)。ガチャの景品
// 見本は実際と同じ見た目: エフェクトは自分の石にくり返しかけ、ランク欄は自分のランク・名前、キャラ枠はキャラの画像に付ける
function renderCosmeticSettings() {
    const rating = latestUserData?.rating ?? 1500;
    const tier = getRankByRating(rating);
    const myName = latestUserData?.playerName || '';
    const charaSrc = (characterData.find((c) => c.charaID === '017') || characterData[0]).src;
    const mySkin = getStoneSkinById(getStoneSkinId(), getStoneShape());
    const stoneColor = mySkin?.color || getDisplayColor('red');
    const previews = {
        fx: (id) => makeDropFxPreview(id, 56, (g, x, y, R) => drawStoneAt(g, x, y, R, stoneColor, mySkin)),
        rf: (id) => makeRankFramePreview(id, { badge: getRankBadgePath(rating), name: myName, rank: tier.name.toUpperCase() }),
        cf: (id) => makeCharaFramePreview(id, charaSrc),
    };
    ['fx', 'rf', 'cf'].forEach((kind) => {
        const list = document.getElementById(`${kind}SettingList`);
        if (!list) return;
        const current = getMyCosmetic(kind);
        list.innerHTML = '';
        const grid = (label) => {
            if (label) {
                const l = document.createElement('div');
                l.className = 'skin-group-label';
                l.textContent = label;
                list.appendChild(l);
            }
            const g = document.createElement('div');
            g.className = `skin-setting-grid cos-grid cos-grid-${kind}`;
            list.appendChild(g);
            return g;
        };
        const add = (g, id, label) => {
            const owned = ownsCosmetic(kind, id);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'skin-option cos-option' + (id === current ? ' selected' : '') + (owned ? '' : ' locked');
            btn.appendChild(previews[kind](id));
            const span = document.createElement('span');
            span.textContent = label;
            btn.appendChild(span);
            if (!owned) btn.disabled = true;
            else btn.addEventListener('click', () => { setMyCosmetic(kind, id); renderCosmeticSettings(); flashSaved(`${kind}SettingFeedback`); });
            g.appendChild(btn);
        };
        const items = cosmeticList(kind);
        const first = grid('');
        add(first, '', t('cosNone'));
        if (!items.some((x) => x.group)) {
            items.forEach((it) => add(first, it.id, cosmeticName(it)));
            return;
        }
        COSMETIC_GROUPS.forEach((grp) => {
            const its = items.filter((x) => x.group === grp.id);
            if (!its.length) return;
            const g = grid(isEn() ? grp.nameEn : grp.name);
            its.forEach((it) => add(g, it.id, cosmeticName(it)));
        });
    });
}

// 称号タブの切り替え（アチーブメント1/2は同じ内容。どちらの枠に「設定」するかだけが変わる）
document.querySelectorAll('.achievement-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
        currentSlot = Number(btn.dataset.slot);
        document.querySelectorAll('.achievement-tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        renderAchievements();
    });
});

// ランク名・レート・ランキングを表示する（playerInfo画面専用のレイアウトのため、共有のapplyRatingDisplay()は使わない）
function renderRankInfo(userData) {
    const rating = userData?.rating ?? 1500;
    const tier = getRankTier(rating);
    const cssClass = getRankCssClass(rating);

    const rankNameEl = document.getElementById('playerInfoRankName');
    if (rankNameEl) {
        rankNameEl.textContent = `${t('rankPrefix')}${tier}`;
        rankNameEl.className = `player-rating ${cssClass}`;
    }

    const badgeEl = document.getElementById('playerInfoRankBadge');
    if (badgeEl) {
        badgeEl.src = getRankBadgePath(rating);
        badgeEl.alt = tier;
        badgeEl.style.display = 'block';
    }

    const rateEl = document.getElementById('playerInfoRatingDisplay');
    if (rateEl) rateEl.textContent = `Rate: ${rating}`;

    getUserRank(rating).then((rankInfo) => {
        if (rateEl && rankInfo) {
            rateEl.textContent = `Rate: ${rating}　　Ranking： #${rankInfo.rank}`;
        }
    });
}

// アチーブメント1/2の称号バナーを表示する（下のアチーブメント一覧で「設定」した内容を反映）
function renderTitleSlots(userData) {
    const ids = userData?.equippedTitles || [];
    for (let slot = 0; slot < 2; slot++) {
        const bannerEl = document.getElementById(`titleSlotBanner${slot}`);
        if (!bannerEl) continue;
        const achId = ids[slot];
        const ach = achId ? ALL_ACHIEVEMENTS.find((a) => a.id === achId) : null;
        bannerEl.className = ach ? `title-slot-banner rarity-${ach.rarity}` : 'title-slot-banner empty';
        bannerEl.textContent = ach ? resolveAchName(ach.id, ach.name) : t('titleSlotEmpty');
        fitChipText(bannerEl);
    }
}

function renderAchievements() {
    const list = document.getElementById('achievementList');
    const summary = document.getElementById('achievementSummary');
    if (!list) return;

    // 開いているグループは再描画後も開いた状態を保つ（タブ切替・設定操作のたびに閉じてしまうと使いづらいため）
    const openGroupIds = new Set(
        [...list.querySelectorAll('details.achievement-group[open]')].map((d) => d.dataset.groupId)
    );

    const items = getAchievementViewModel(latestUserData);
    const unlockedCount = items.filter((a) => a.unlocked).length;
    if (summary) summary.textContent = `${unlockedCount} / ${items.length} ${t('achUnlocked')}`;

    const equippedInSlot = (latestUserData.equippedTitles || [])[currentSlot] || null;

    // ①: ロック中キャラのアチーブメント名・条件文をマスクするためのデータ
    const unlockedAchSet = new Set(latestUserData.achievements || []);
    const lockedCharaIds = new Set(
        characterData
            .filter(c => c.requiredAchievementId && !unlockedAchSet.has(c.requiredAchievementId))
            .map(c => c.charaID)
    );
    const charaIdToName = Object.fromEntries(characterData.map(c => [c.charaID, c.name]));

    // ②: 新キャラ解放に紐づくアチーブメントID一覧
    const charUnlockAchIds = new Set(
        characterData.filter(c => c.requiredAchievementId).map(c => c.requiredAchievementId)
    );

    // ロックキャラに関連するアチーブメントのキャラ名をマスク（日英両方）
    function maskCharaText(text, ach) {
        const match = ach.id.match(/(?:chara_win\d+_|solo_bakatare_)(\d+)$/);
        const charaId = match?.[1] ?? ach.hiddenCharaId ?? null;
        if (!charaId || !lockedCharaIds.has(charaId)) return text;
        let result = text;
        const jaName = charaIdToName[charaId];
        if (jaName) {
            const escaped = jaName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            result = result.replace(new RegExp(escaped, 'g'), '？？？');
        }
        const enName = getCharaText(charaId, 'name');
        if (enName) {
            const escapedEn = enName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            result = result.replace(new RegExp(escapedEn, 'g'), '???');
        }
        return result;
    }

    list.innerHTML = '';

    ACHIEVEMENT_GROUPS.forEach((group) => {
        const allGroupItems = items.filter((a) => a.groupId === group.id);
        // hidden: true かつ未解放のアチーブは存在を隠す（解放済みなら表示）
        const groupItems = allGroupItems.filter((a) => !a.hidden || a.unlocked);
        const groupUnlocked = groupItems.filter((a) => a.unlocked).length;

        // グループはdetails/summaryで開閉式にする（デフォルトは閉じた状態）
        const details = document.createElement('details');
        details.className = 'achievement-group';
        details.dataset.groupId = group.id;
        if (openGroupIds.has(group.id)) details.open = true;

        const summaryEl = document.createElement('summary');
        summaryEl.className = 'achievement-group-header';
        const groupHasLockedCharUnlock = groupItems.some(a => charUnlockAchIds.has(a.id) && !a.unlocked);
        const groupBadgeHtml = groupHasLockedCharUnlock ? `<span class="new-char-badge">${t('newCharBadge')}</span>` : '';
        summaryEl.innerHTML = `<span class="achievement-group-name">${getAchGroupName(group.name)}</span>${groupBadgeHtml}<span class="achievement-group-count">${groupUnlocked} / ${groupItems.length}</span>`;
        details.appendChild(summaryEl);

        const itemsEl = document.createElement('div');
        itemsEl.className = 'achievement-items';

        groupItems.forEach((ach) => {
            const item = document.createElement('div');
            item.className = `achievement-item rarity-${ach.rarity} ${ach.unlocked ? 'unlocked' : 'locked'}`;

            // キャラ別アチーブメント（chara_win10_XXX等）は getCharaAchText、それ以外は getAchText で翻訳
            const charaMatchId = ach.id.match(/(?:chara_win\d+_|solo_bakatare_)(\d+)$/);
            let rawName, rawCondition;
            if (charaMatchId) {
                const enCharaName = getCharaText(charaMatchId[1], 'name') ?? charaIdToName[charaMatchId[1]] ?? '';
                const i18nTexts = getCharaAchText(ach.id, ach.name, ach.condition, enCharaName);
                rawName = i18nTexts.name;
                rawCondition = i18nTexts.condition;
            } else {
                rawName = getAchText(ach.id, 'name') ?? ach.name;
                rawCondition = getAchText(ach.id, 'condition') ?? ach.condition;
            }
            const displayName = maskCharaText(rawName, ach);
            const displayCondition = maskCharaText(rawCondition, ach);

            const progressHtml = ach.progress
                ? `<span class="achievement-progress">${Math.min(ach.progress.current, ach.progress.target)} / ${ach.progress.target}</span>`
                : '';

            const isSet = equippedInSlot === ach.id;
            const isCharUnlock = charUnlockAchIds.has(ach.id);
            const charUnlockBadge = `<span class="new-char-badge">${t('newCharBadge')}</span>`;

            // ②: 未所持かつ新キャラ解放アチーブメントの場合、未所持ボタン左にバッジを表示
            const setBtnHtml = ach.unlocked
                ? `<button type="button" class="ach-set-btn ${isSet ? 'set' : ''}" data-id="${ach.id}">${isSet ? t('btnAchSetDone') : t('btnAchSet')}</button>`
                : (isCharUnlock ? charUnlockBadge : '') + `<button type="button" class="ach-set-btn" disabled>${t('btnAchUnowned')}</button>`;

            // 管理者: 全アチーブメントで解放・リセット / デバッガー: 新キャラ解放アチーブだけ解放・リセット
            const canUnlock = isAdminUser || (isCharUnlock && isDebugUser);
            const canReset = canUnlock;
            const debugBtnsHtml = (canUnlock || canReset)
                ? `<span class="debug-ach-btns">` +
                  (canUnlock ? `<button type="button" class="debug-ach-btn debug-unlock-btn" data-id="${ach.id}">解放</button>` : '') +
                  (canReset ? `<button type="button" class="debug-ach-btn debug-reset-btn" data-id="${ach.id}">リセット</button>` : '') +
                  `</span>`
                : '';

            item.innerHTML =
                `<div class="achievement-text">` +
                    `<span class="achievement-name">${displayName}<span class="rarity-badge rarity-${ach.rarity}">${ach.rarity}</span></span>` +
                    `<span class="achievement-condition">${displayCondition}</span>` +
                    progressHtml +
                `</div>` +
                debugBtnsHtml +
                setBtnHtml;
            itemsEl.appendChild(item);
        });

        details.appendChild(itemsEl);
        list.appendChild(details);
    });
}

// アチーブメント一覧のクリックをイベント委任で一括処理（再描画後もバインド不要）
document.getElementById('achievementList').addEventListener('click', async (event) => {
    if (!currentUid) return;

    // 称号設定ボタン
    const setBtn = event.target.closest('.ach-set-btn');
    if (setBtn && !setBtn.disabled) {
        const achId = setBtn.dataset.id;
        const isCurrentlySet = setBtn.classList.contains('set');
        setBtn.disabled = true;
        try {
            const updated = await setEquippedTitle(currentUid, currentSlot, isCurrentlySet ? null : achId);
            latestUserData = { ...latestUserData, equippedTitles: updated };
            renderTitleSlots(latestUserData);
            renderAchievements();
        } catch (e) {
            console.error('[playerInfo] 称号の設定に失敗:', e);
            setBtn.disabled = false;
        }
        return;
    }

    // デバッグ：解放ボタン
    const unlockBtn = event.target.closest('.debug-unlock-btn');
    if (unlockBtn && !unlockBtn.disabled) {
        unlockBtn.disabled = true;
        const achId = unlockBtn.dataset.id;
        try {
            await debugForceUnlockAchievement(currentUid, achId);
            latestUserData = (await getUserRating(currentUid)) || {};
            renderTitleSlots(latestUserData);
            renderAchievements();
            showAchievementToast(achId);
            const unlocked = characterData.find(c => c.requiredAchievementId === achId);
            if (unlocked) showCharacterUnlockModal(unlocked);
        } catch (e) {
            console.error('[playerInfo] デバッグ解放に失敗:', e);
        }
        return;
    }

    // デバッグ：リセットボタン
    const resetBtn = event.target.closest('.debug-reset-btn');
    if (resetBtn && !resetBtn.disabled) {
        resetBtn.disabled = true;
        try {
            await debugForceResetAchievement(currentUid, resetBtn.dataset.id);
            latestUserData = (await getUserRating(currentUid)) || {};
            renderTitleSlots(latestUserData);
            renderAchievements();
        } catch (e) {
            console.error('[playerInfo] デバッグリセットに失敗:', e);
        }
        return;
    }
});

document.getElementById('savePlayerNameButton').addEventListener('click', async () => {
    const nameInput = document.getElementById('playerInfoNameInput');
    const feedback = document.getElementById('saveNameFeedback');
    if (!currentUid || !nameInput) return;

    if (nameInput.value.trim() === '') {
        if (feedback) feedback.textContent = t('saveFeedbackEmpty');
        return;
    }

    await savePlayerName(currentUid, nameInput.value);

    if (feedback) {
        feedback.textContent = t('saveFeedback');
        setTimeout(() => { feedback.textContent = ''; }, 2000);
    }

    // 名前の最後に「@ばかたれ」(全角＠も可)：隠し実績「ばかたれの同志」を解放するだけ(2026-10-02、以前は先頭の「ばかたれ@」)
    if (/[@＠]ばかたれ$/.test(nameInput.value.trim())) {
        await debugForceUnlockAchievement(currentUid, 'bakatare_tester');
        latestUserData = (await getUserRating(currentUid)) || {};
        renderTitleSlots(latestUserData);
        renderAchievements();
        showAchievementToast('bakatare_tester');
    }
});
