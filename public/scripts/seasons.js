// seasons.js — ランク戦のシーズン(2026-11-30)
// シーズンは日本時間の3か月ごと: 冬1〜3月・春4〜6月・夏7〜9月・秋10〜12月。キーは "2027Q1" の形。
// 終わった時に、そのシーズンの最高ランクのバッジがもらえる。次のシーズンはゆるいリセット(1500との差を半分)。
// 集計・バッジ付与・リセットはサーバー(24_AccountCenter/functions/connectSeason.js)が行う。
// connectUsers の項目: season / seasonPeak / seasonBadges{キー:{tier,peak}}(サーバーだけ)、equippedSeasonBadge(本人)
import { RANK_TIERS, getRankById, BADGE_BASE_PATH } from './rankConfig.js';
import { getCurrentLang } from './i18n.js';

// 最初のシーズン。functions/connectSeason.js の SEASON_FIRST と同じ値にする
export const SEASON_FIRST = '2027Q1';

const NAMES_JA = ['冬', '春', '夏', '秋'];
const NAMES_EN = ['Winter', 'Spring', 'Summer', 'Autumn'];
const isEn = () => getCurrentLang() === 'en';

// ミリ秒 → 日本時間のシーズンキー
export function seasonKeyOf(ms = Date.now()) {
    const d = new Date(ms + 9 * 3600 * 1000);
    return `${d.getUTCFullYear()}Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
}

export function seasonStarted(ms = Date.now()) {
    return seasonKeyOf(ms) >= SEASON_FIRST;
}

// "2027Q1" → 「2027冬」/「2027 Winter」
export function seasonLabel(key) {
    const y = key.slice(0, 4);
    const q = Number(key.slice(5)) - 1;
    return isEn() ? `${y} ${NAMES_EN[q]}` : `${y}${NAMES_JA[q]}`;
}

// シーズンの始まり・終わり(日本時間0時)のミリ秒
export function seasonStartMs(key) {
    const y = Number(key.slice(0, 4));
    const q = Number(key.slice(5)) - 1;
    return Date.UTC(y, q * 3, 1) - 9 * 3600 * 1000;
}
export function seasonEndMs(key) {
    const y = Number(key.slice(0, 4));
    const q = Number(key.slice(5));
    return q === 4 ? seasonStartMs(`${y + 1}Q1`) : seasonStartMs(`${y}Q${q + 1}`);
}

// 「1月1日〜3月31日」の形
export function seasonPeriodText(key) {
    const s = new Date(seasonStartMs(key) + 9 * 3600 * 1000);
    const e = new Date(seasonEndMs(key) - 1 + 9 * 3600 * 1000);
    const f = (d) => (isEn() ? `${d.getUTCMonth() + 1}/${d.getUTCDate()}` : `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`);
    return `${f(s)}〜${f(e)}`;
}

// 持っているバッジ(新しい順)。[{ key, tier, peak }]
export function ownedSeasonBadges(userData) {
    const map = userData?.seasonBadges || {};
    return Object.keys(map)
        .filter((k) => /^\d{4}Q[1-4]$/.test(k) && getRankById(map[k]?.tier))
        .sort((a, b) => b.localeCompare(a))
        .map((k) => ({ key: k, tier: map[k].tier, peak: map[k].peak }));
}

// 付けているバッジ(持っていないものは null)
export function equippedSeasonBadge(userData) {
    const key = userData?.equippedSeasonBadge;
    if (!key) return null;
    return ownedSeasonBadges(userData).find((b) => b.key === key) || null;
}

// バッジのチップ(ランクのアイコン + 「2027冬 / Legend」)。cls は追加のクラス
export function seasonChip(badge, cls = '') {
    const tier = getRankById(badge.tier);
    const chip = document.createElement('span');
    chip.className = `season-chip ${tier.cssClass}${cls ? ' ' + cls : ''}`;
    chip.dataset.seasonKey = badge.key;
    const img = document.createElement('img');
    img.src = BADGE_BASE_PATH + tier.badge;
    img.alt = '';
    const text = document.createElement('span');
    text.className = 'season-chip-text';
    text.textContent = `${seasonLabel(badge.key)} / ${tier.name}`;
    chip.append(img, text);
    return chip;
}

// 言語を切り替えた時に、チップの文字だけ書き直す
export function refreshSeasonChips(root = document) {
    root.querySelectorAll('.season-chip[data-season-key]').forEach((chip) => {
        const text = chip.querySelector('.season-chip-text');
        const tierName = text?.textContent.split(' / ')[1] || '';
        if (text) text.textContent = `${seasonLabel(chip.dataset.seasonKey)} / ${tierName}`;
    });
}

export { RANK_TIERS };
