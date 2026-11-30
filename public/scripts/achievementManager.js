// achievementManager.js - users/{uid} の実績データ（achievements/achievementCount/achStats）の読み書きと判定
// rating/charaWins には一切触れない（ソロモードの判定もここに限定し、レート・キャラ別勝利数とは完全に分離する）
import { db } from './firebaseConfig.js';
import {
  doc, updateDoc, increment,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { ALL_ACHIEVEMENTS } from './achievements.js';
import { characterData } from './characterData.js';
import { t, getAchText, getCharaAchText, getCharaText } from './i18n.js';
import { equippedSeasonBadge, seasonChip, refreshSeasonChips } from './seasons.js';

// requiredAchievementId → { charaID, name } のマップ（隠しキャラのみ）
const hiddenCharaByAchId = Object.fromEntries(
    characterData
        .filter(c => c.requiredAchievementId)
        .map(c => [c.requiredAchievementId, { charaID: c.charaID, name: c.name }])
);

function computeHiddenCharaFields(achievementIds) {
    const unlockedHiddenCharas = {};
    for (const achId of achievementIds) {
        const chara = hiddenCharaByAchId[achId];
        if (chara) unlockedHiddenCharas[chara.charaID] = chara.name;
    }
    return { unlockedHiddenCharas, unlockedHiddenCharaCount: Object.keys(unlockedHiddenCharas).length };
}

const ACH_STATS_DEFAULTS = {
    soloWins: { easy: false, normal: false, hard: false, bakatare: false },
    soloBakatareWins: {}, // charaID -> true
    maxRatingReached: 1500,
    ultUsedTotal: 0,
    hadSealWin: false,
    hadDoubleUltWin: false,
    hadFiveUltWin: false,
    hadCeryluaUlt5Win: false,
    hadStraightWin: false,
    hadCleanWin: false,
    hadComebackWin: false,
    straightWinCount: 0,
    // 挑戦モードのクリア(2026-10-22、challengeManager.js)
    challengeStreakClear: false,
    challengeAllClear: false,
    challengeReverseClear: false,
};

function loadAchStats(achStats) {
    return {
        ...ACH_STATS_DEFAULTS,
        ...(achStats || {}),
        soloWins: { ...ACH_STATS_DEFAULTS.soloWins, ...(achStats?.soloWins || {}) },
        soloBakatareWins: { ...(achStats?.soloBakatareWins || {}) },
    };
}

// achievements.js の check()/progress() に渡す判定用コンテキストを組み立てる
function buildContext(userData) {
    return {
        winCount: userData.winCount || 0,
        // charaWinsはeloRating.jsのTransactionで更新される値をそのまま読むだけ（ここからは書き込まない）
        charaWins: userData.charaWins || {},
        ...loadAchStats(userData.achStats),
    };
}

function findNewlyUnlocked(ctx, unlockedIds) {
    const unlockedSet = new Set(unlockedIds || []);
    return ALL_ACHIEVEMENTS.filter((ach) => !unlockedSet.has(ach.id) && ach.check(ctx)).map((ach) => ach.id);
}

// users/{uid} を読み、patchFn(currentStats) が返すパッチをachStatsにマージし、
// 新たに解放されたアチーブメントを反映してまとめて書き込む。戻り値は新規解放分のID配列。
// extraUpdate: 同じ書き込みに一緒に入れる項目(CPU戦の戦績 soloRecords など。書き込み回数を増やさないため)
async function applyAchStatsPatch(uid, patchFn, extraUpdate = {}) {
    const userRef = doc(db, "connectUsers", uid);
    const snap = await getDoc(userRef);
    const userData = snap.exists() ? snap.data() : {};
    const currentStats = loadAchStats(userData.achStats);

    const statsPatch = patchFn(currentStats) || {};
    const mergedStats = {
        ...currentStats,
        ...statsPatch,
        soloWins: { ...currentStats.soloWins, ...(statsPatch.soloWins || {}) },
        soloBakatareWins: { ...currentStats.soloBakatareWins, ...(statsPatch.soloBakatareWins || {}) },
    };

    const ctx = { winCount: userData.winCount || 0, charaWins: userData.charaWins || {}, ...mergedStats };
    const newlyUnlocked = findNewlyUnlocked(ctx, userData.achievements);
    const updatedAchievements = [...(userData.achievements || []), ...newlyUnlocked];

    await updateDoc(userRef, {
        achStats: mergedStats,
        achievements: updatedAchievements,
        achievementCount: updatedAchievements.length,
        ...computeHiddenCharaFields(updatedAchievements),
        ...extraUpdate,
    });

    return newlyUnlocked;
}

// ===== CPU戦の戦績(2026-11-03、設定画面の「戦績」タブで表示) =====
// connectUsers.soloRecords = { [難易度]: { w, l, d, c: { [キャラID]: { w, l, d } } } }
// 1試合(3本先取)ごとに1回数える。挑戦シリーズの試合は challengeRecords に別に数えるので、ここには入れない。
// 勝ちは recordSoloWin の書き込みに一緒に入れ、負け・引き分けだけ recordSoloResult で1回書き込む。
const SAFE_KEY = /^[A-Za-z0-9_-]{1,32}$/;
function soloRecordFields(difficultyId, charaId, key) {
    if (!SAFE_KEY.test(difficultyId || '')) return {};
    const fields = { [`soloRecords.${difficultyId}.${key}`]: increment(1) };
    if (SAFE_KEY.test(charaId || '')) fields[`soloRecords.${difficultyId}.c.${charaId}.${key}`] = increment(1);
    return fields;
}

// CPU戦の負け('lose')・引き分け('draw')を記録する
// ults: この試合で使った必殺技の数(ミッション用、soloRecords.{難易度}.u に足す。2026-11-30)
export async function recordSoloResult(uid, difficultyId, charaId, result, ults = 0) {
    const key = result === 'draw' ? 'd' : 'l';
    const fields = soloRecordFields(difficultyId, charaId, key);
    if (!uid || !Object.keys(fields).length) return;
    if (ults > 0) fields[`soloRecords.${difficultyId}.u`] = increment(ults);
    await updateDoc(doc(db, "connectUsers", uid), fields);
}

// CPU戦(挑戦シリーズを含む)で使った必殺技の数を足す(勝った試合・挑戦シリーズの試合用。負け・引き分けは recordSoloResult に入れる)
// ランク戦の分は achStats.ultUsedTotal に入っている。ミッション「必殺技を使う」はこの2つの合計で数える(2026-11-30)
export async function recordSoloUlts(uid, difficultyId, ults) {
    if (!uid || !(ults > 0) || !SAFE_KEY.test(difficultyId || '')) return;
    await updateDoc(doc(db, "connectUsers", uid), { [`soloRecords.${difficultyId}.u`]: increment(ults) });
}

// ソロモード：難易度勝利を記録する。rating/charaWinsには一切触れない
// countRecord: true なら戦績(soloRecords)の勝ちも数える(挑戦シリーズの試合は false)
export async function recordSoloWin(uid, difficultyId, charaId, { countRecord = false } = {}) {
    return applyAchStatsPatch(uid, () => {
        const patch = { soloWins: { [difficultyId]: true } };
        if (difficultyId === 'bakatare' && charaId) {
            patch.soloBakatareWins = { [charaId]: true };
        }
        return patch;
    }, countRecord ? soloRecordFields(difficultyId, charaId, 'w') : {});
}

// ソロの挑戦モードをクリアした(statKey は challengeManager.js の CLEAR_STAT)。戻り値は新しく解放されたアチーブメントのID
export async function recordChallengeClear(uid, statKey) {
    return applyAchStatsPatch(uid, () => ({ [statKey]: true }));
}

// PvP（ランクマッチのみ）：1試合の結果からアチーブメント関連スタッツを更新する
export async function recordPvpMatchAchievements(uid, {
    newRating,
    ultCountThisMatch = 0,
    isWinner = false,
    isStraightWin = false,
    isCleanWin = false,
    isComebackWin = false,
    myCharaId = null,
} = {}) {
    return applyAchStatsPatch(uid, (currentStats) => {
        const patch = {
            maxRatingReached: Math.max(currentStats.maxRatingReached, newRating ?? 0),
            ultUsedTotal: currentStats.ultUsedTotal + ultCountThisMatch,
        };
        if (isWinner) {
            if (ultCountThisMatch === 0) patch.hadSealWin = true;
            if (ultCountThisMatch >= 2) patch.hadDoubleUltWin = true;
            if (ultCountThisMatch >= 5) patch.hadFiveUltWin = true;
            if (ultCountThisMatch >= 5 && myCharaId === '015') patch.hadCeryluaUlt5Win = true;
            if (isStraightWin) {
                patch.hadStraightWin = true;
                patch.straightWinCount = (currentStats.straightWinCount || 0) + 1;
            }
            if (isCleanWin) patch.hadCleanWin = true;
            if (isComebackWin) patch.hadComebackWin = true;
        }
        return patch;
    });
}

// プレイヤー情報画面用：全アチーブメントに unlocked/progress を付与した一覧を返す
export function getAchievementViewModel(userData) {
    const ctx = buildContext(userData || {});
    const unlockedSet = new Set((userData && userData.achievements) || []);
    return ALL_ACHIEVEMENTS.map((ach) => ({
        ...ach,
        unlocked: unlockedSet.has(ach.id),
        progress: ach.progress ? ach.progress(ctx) : null,
    }));
}

// 称号（称号スロットは2つ、0始まりのslotIndexで指定）。achIdにnullを渡すとそのスロットを解除する。
// 両スロットに同じアチーブメントを設定することも可能。
// 戻り値は更新後のequippedTitles配列。
export async function setEquippedTitle(uid, slotIndex, achId) {
    const userRef = doc(db, "connectUsers", uid);
    const snap = await getDoc(userRef);
    const userData = snap.exists() ? snap.data() : {};
    const current = Array.isArray(userData.equippedTitles) && userData.equippedTitles.length === 2
        ? [...userData.equippedTitles]
        : [null, null];

    current[slotIndex] = achId || null;

    await updateDoc(userRef, { equippedTitles: current });
    return current;
}

// ── デバッグ専用 ──────────────────────────────────────────────────────────────
// 条件チェックを一切行わず、指定したアチーブメントIDを直接 Firestore に書き込む。
// @debug ユーザーの playerInfo 画面からのみ呼ばれる想定。

export async function debugForceUnlockAchievement(uid, achId) {
    const userRef = doc(db, "connectUsers", uid);
    const snap = await getDoc(userRef);
    const userData = snap.exists() ? snap.data() : {};
    const current = userData.achievements || [];
    if (current.includes(achId)) return;
    const updated = [...current, achId];
    await updateDoc(userRef, { achievements: updated, achievementCount: updated.length, ...computeHiddenCharaFields(updated) });
}

export async function debugForceResetAchievement(uid, achId) {
    const userRef = doc(db, "connectUsers", uid);
    const snap = await getDoc(userRef);
    const userData = snap.exists() ? snap.data() : {};
    const updated = (userData.achievements || []).filter(id => id !== achId);
    await updateDoc(userRef, { achievements: updated, achievementCount: updated.length, ...computeHiddenCharaFields(updated) });
}
// ─────────────────────────────────────────────────────────────────────────────

// バトル画面用：プレイヤーの設定済み称号をDOM要素に反映する（rarity色のチップ表示）
function resolveAchTitleName(achId, jaName) {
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

export function fitChipText(chip) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
        chip.style.fontSize = '';
        chip.style.maxWidth = '';
        const parent = chip.parentElement;
        const maxW = parent ? parent.getBoundingClientRect().width : 0;
        if (!maxW) return;
        chip.style.maxWidth = maxW + 'px';
        let size = parseFloat(getComputedStyle(chip).fontSize);
        const minSize = 8;
        while (chip.scrollWidth > maxW && size > minSize) {
            size -= 0.5;
            chip.style.fontSize = size + 'px';
        }
    }));
}

// シーズンのバッジ(2026-11-30、seasons.js)。付けていれば称号の上に出す(対戦相手にも見える)
function appendSeasonChip(element, userData) {
    const badge = equippedSeasonBadge(userData);
    if (!badge) return;
    const chip = seasonChip(badge, 'battle-season-chip');
    element.prepend(chip);
    // 幅が足りない時(スマホ)は、文字が全部入るまで小さくする
    requestAnimationFrame(() => requestAnimationFrame(() => {
        const text = chip.querySelector('.season-chip-text');
        let size = parseFloat(getComputedStyle(chip).fontSize);
        while (text && text.scrollWidth > text.clientWidth && size > 7) {
            size -= 0.5;
            chip.style.fontSize = size + 'px';
        }
    }));
}

export function applyTitleDisplay(element, userData) {
    if (!element) return;
    const equipped = (userData && Array.isArray(userData.equippedTitles))
        ? userData.equippedTitles
        : [null, null];
    element.innerHTML = '';
    for (let i = 0; i < 2; i++) {
        const achId = equipped[i] || null;
        const ach = achId ? ALL_ACHIEVEMENTS.find(a => a.id === achId) : null;
        const chip = document.createElement('span');
        if (ach) {
            chip.className = `battle-title-banner rarity-${ach.rarity}`;
            chip.textContent = resolveAchTitleName(ach.id, ach.name);
            chip.dataset.achId = ach.id;
        } else {
            chip.className = 'battle-title-banner empty';
            chip.textContent = t('titleSlotEmpty');
        }
        element.appendChild(chip);
        fitChipText(chip);
    }    appendSeasonChip(element, userData);
}

// 言語切替時専用：既存チップのテキストのみ直接更新（DOM再生成なし）
export function refreshTitleDisplay(element) {
    if (!element) return;
    element.querySelectorAll('.battle-title-banner[data-ach-id]').forEach(chip => {
        const ach = ALL_ACHIEVEMENTS.find(a => a.id === chip.dataset.achId);
        if (ach) chip.textContent = resolveAchTitleName(ach.id, ach.name);
    });
    element.querySelectorAll('.battle-title-banner.empty').forEach(chip => {
        chip.textContent = t('titleSlotEmpty');
    });    refreshSeasonChips(element);
}
