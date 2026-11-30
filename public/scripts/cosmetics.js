// cosmetics.js — ガチャの景品「石置きエフェクト」「ランク欄の枠」「キャラ枠」(2026-12-01 ユーザーの決定)
// 見た目は 2026-10-12 の案(Downloads/コネバト演出試作/ガチャ景品デザイン案.html)のとおり。CSS は public/cosmetics.css。
//
// - どれもガチャ(gacha.js)の景品。キー: 'fx:ripple' / 'rf:el_hi' / 'cf:el_hi' など。持っているかは designSettings.js の ownsGachaItem。
// - 選んだものはこの端末に保存する(石のデザイン・背景と同じ)。
// - マッチング対戦では、対戦部屋の player1_Cosmetic / player2_Cosmetic("エフェクト|ランク枠|キャラ枠")で相手に伝え、
//   相手の画面にも自分のエフェクト・枠が出る(相手のものも自分の画面に出る)。
// - ランク欄の枠: トップ画面の自分のランク欄と、対戦画面の上のプレイヤー欄(名前・ランク・レート)。
// - キャラ枠: 対戦画面のキャラ画像。
// - 石置きエフェクト: 自分の石が盤面に着地した時。盤面の上に重ねた透明なキャンバスに描く。
// レア度は仮(10/12 の案の★3→R、★4→SR、★5→SSR)。

import { ownsGachaItem, TEST_OWN_ALL_SKINS } from './designSettings.js';

const isEn = () => { try { return localStorage.getItem('lang') === 'en'; } catch (e) { return false; } };

// 元素の色: [id, 名前, 英語名, 縁の色, 明るい色, 基本色, 暗い色]
const ELEMENT_COLORS = [
    ['el_hi', '炎', 'Pyro', '#ffd0c0', '#ffb59a', '#e8452c', '#4a0c08'],
    ['el_mizu', '水', 'Hydro', '#d6ecff', '#a8d4ff', '#2f8ff0', '#082a5a'],
    ['el_kaze', '風', 'Anemo', '#dcfffd', '#aef0ec', '#36c2c0', '#063a44'],
    ['el_kaminari', '雷', 'Electro', '#ecdcff', '#d2b4ff', '#a35be0', '#24104a'],
    ['el_kusa', '草', 'Dendro', '#eaffd0', '#cdf09a', '#7fc02a', '#1e3a08'],
    ['el_koori', '氷', 'Cryo', '#eaf9ff', '#c8efff', '#6fcde6', '#123a55'],
    ['el_iwa', '岩', 'Geo', '#fff2c8', '#ffe39a', '#e0a52a', '#4a3008'],
];
// 特別シリーズ: [id, 名前, 英語名, 縁, 明るい, 基本, 暗い, レア度]
const SPECIAL_COLORS = [
    ['sakura', '桜', 'Sakura', '#ffe6f0', '#ffd0e4', '#eb8cb4', '#5a1e3c', 'SR'],
    ['tsukishiro', '月白', 'Moonlight', '#ffffff', '#eef3ff', '#a9b8d6', '#2a3450', 'SR'],
    ['hisui', '翡翠', 'Jade', '#e0fff0', '#bff5dc', '#3aa883', '#062a20', 'SR'],
    ['shinen', '深淵', 'Abyss', '#cfc6ff', '#9e8cff', '#3a2a8a', '#06040f', 'SSR'],
    ['yoi', '宵', 'Dusk', '#ffe0c8', '#ffc8a0', '#c8607a', '#1a1240', 'SSR'],
];
const tint = (row) => ({ edge: row[3], light: row[4], base: row[5], dark: row[6] });

// ===== 石置きエフェクト =====
// draw(ctx, x, y, R, t, color, seed, h): t は 0→1。h は盤面の高さ(光の柱用)
export const DROP_FX = [
    { id: 'ripple', name: '波紋', nameEn: 'Ripple', rarity: 'R',
        draw: (fx, x, y, R, t) => { fx.strokeStyle = `rgba(255,255,255,${1 - t})`; fx.lineWidth = 3 * (1 - t) + 1; fx.beginPath(); fx.arc(x, y, R * (1 + t * 1.6), 0, 7); fx.stroke(); } },
    { id: 'particles', name: '元素の粒', nameEn: 'Element Sparks', rarity: 'SR',
        draw: (fx, x, y, R, t, col, seed) => { fx.fillStyle = col; fx.globalAlpha = 1 - t; for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2 + seed, r = R * (0.6 + t * 1.8); fx.beginPath(); fx.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, (3 * (1 - t) + 1) * R / 25, 0, 7); fx.fill(); } fx.globalAlpha = 1; } },
    { id: 'pillar', name: '光の柱', nameEn: 'Light Pillar', rarity: 'SR',
        draw: (fx, x, y, R, t, col, seed, h) => { const w = R * 2.2 * (1 - t * 0.5); const g = fx.createLinearGradient(x - w / 2, 0, x + w / 2, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, `rgba(255,250,220,${0.7 * (1 - t)})`); g.addColorStop(1, 'rgba(255,255,255,0)'); fx.fillStyle = g; fx.fillRect(x - w / 2, 0, w, h); } },
    { id: 'shock', name: '衝撃波', nameEn: 'Shockwave', rarity: 'SR',
        draw: (fx, x, y, R, t) => { fx.strokeStyle = `rgba(255,220,150,${1 - t})`; fx.lineWidth = 4 * (1 - t) + 1; fx.beginPath(); fx.ellipse(x, y + R * 0.6, R * (1 + t * 2.2), R * (0.25 + t * 0.4), 0, 0, 7); fx.stroke(); } },
    { id: 'stars', name: '星のきらめき', nameEn: 'Starlight', rarity: 'SSR',
        draw: (fx, x, y, R, t, col, seed) => {
            fx.fillStyle = '#fff';
            for (let i = 0; i < 5; i++) {
                const a = seed + i * 1.3, r = R * (0.9 + ((i * 37) % 10) / 10 * 0.6), s = R * 0.35 * Math.sin(Math.min(1, t * 1.3) * Math.PI);
                const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
                fx.beginPath(); fx.moveTo(px, py - s); fx.lineTo(px + s * 0.18, py); fx.lineTo(px, py + s); fx.lineTo(px - s * 0.18, py); fx.closePath(); fx.fill();
                fx.beginPath(); fx.moveTo(px - s, py); fx.lineTo(px, py + s * 0.18); fx.lineTo(px + s, py); fx.lineTo(px, py - s * 0.18); fx.closePath(); fx.fill();
            }
        } },
];

// ===== ランク欄の枠 =====
// type: 'tint'(氷結と同じ作りの色違い。地が暗くなる) / 'css'(cosmetics.css の rf-○○)。dark: 地が暗い(文字を白くする)
export const RANK_FRAMES = [
    ...ELEMENT_COLORS.map((c) => ({ id: c[0], group: 'element', name: `${c[1]}の結晶`, nameEn: `${c[2]} Crystal`, rarity: 'SR', type: 'tint', dark: true, colors: tint(c) })),
    ...SPECIAL_COLORS.map((c) => ({ id: c[0], group: 'special', name: c[1], nameEn: c[2], rarity: c[7], type: 'tint', dark: true, colors: tint(c) })),
    { id: 'gold', group: 'other', name: '金の縁', nameEn: 'Gold Rim', rarity: 'R', type: 'css', dark: false },
    { id: 'rainbow', group: 'other', name: '虹色', nameEn: 'Rainbow', rarity: 'SSR', type: 'css', dark: true },
    { id: 'fire', group: 'other', name: '炎の揺らめき', nameEn: 'Flicker', rarity: 'SR', type: 'css', dark: false },
    { id: 'star', group: 'other', name: '星空', nameEn: 'Starry Sky', rarity: 'SR', type: 'css', dark: true },
];

// ===== キャラ枠 =====
// type: 'oct'(角を落とした四角。色のグラデーション) / 'css'(cosmetics.css の cf-○○)
export const CHARA_FRAMES = [
    ...ELEMENT_COLORS.map((c) => ({ id: c[0], group: 'element', name: c[1], nameEn: c[2], rarity: 'SR', type: 'oct', colors: tint(c) })),
    ...SPECIAL_COLORS.map((c) => ({ id: c[0], group: 'special', name: c[1], nameEn: c[2], rarity: c[7], type: 'oct', colors: tint(c) })),
    { id: 'gold', group: 'other', name: '金細工', nameEn: 'Gold Filigree', rarity: 'SR', type: 'css' },
    { id: 'step', group: 'other', name: '八角形・カット', nameEn: 'Step Cut', rarity: 'SR', type: 'css' },
    { id: 'flame', group: 'other', name: '炎の縁', nameEn: 'Flame Edge', rarity: 'SR', type: 'css' },
    { id: 'orbit', group: 'other', name: '回る光', nameEn: 'Orbiting Light', rarity: 'SR', type: 'css' },
    { id: 'double', group: 'other', name: '二重線', nameEn: 'Double Line', rarity: 'R', type: 'css' },
];

export const COSMETIC_GROUPS = [
    { id: 'element', name: '元素シリーズ', nameEn: 'Elements' },
    { id: 'special', name: '特別シリーズ', nameEn: 'Specials' },
    { id: 'other', name: 'そのほか', nameEn: 'Others' },
];

// 種類ごとの情報: キーの頭・一覧・保存先・景品名の頭
const KINDS = {
    fx: { list: DROP_FX, storage: 'connectDropFx', label: ['石置きエフェクト', 'Drop Effect'] },
    rf: { list: RANK_FRAMES, storage: 'connectRankFrame', label: ['ランク欄の枠', 'Rank Frame'] },
    cf: { list: CHARA_FRAMES, storage: 'connectCharaFrame', label: ['キャラ枠', 'Character Frame'] },
};
export const COSMETIC_KINDS = Object.keys(KINDS);
export const cosmeticKey = (kind, id) => `${kind}:${id}`;
export const cosmeticList = (kind) => KINDS[kind].list;
export const cosmeticKindLabel = (kind) => (isEn() ? KINDS[kind].label[1] : KINDS[kind].label[0]);
export const cosmeticName = (item) => (isEn() ? item.nameEn : item.name);
const findItem = (kind, id) => (id ? KINDS[kind]?.list.find((x) => x.id === id) || null : null);

export function ownsCosmetic(kind, id) {
    if (!id) return true; // 「なし」は全員
    return !!findItem(kind, id) && (TEST_OWN_ALL_SKINS || ownsGachaItem(cosmeticKey(kind, id)));
}

// 自分が選んでいるもの(持っていなければ '' = なし)
export function getMyCosmetic(kind) {
    try {
        const id = localStorage.getItem(KINDS[kind].storage) || '';
        return ownsCosmetic(kind, id) ? id : '';
    } catch (e) { return ''; }
}
export function setMyCosmetic(kind, id) {
    try { localStorage.setItem(KINDS[kind].storage, id || ''); } catch (e) { /* 保存できなくても続ける */ }
}

// 対戦部屋に書く文字列 "エフェクト|ランク枠|キャラ枠"(なしは空)
export function getMyCosmeticCode() {
    return COSMETIC_KINDS.map((k) => getMyCosmetic(k)).join('|');
}
// 対戦部屋の文字列 → { fx, rf, cf }。知らないIDは無視する(相手が新しい版の場合など)
export function parseCosmeticCode(code) {
    const parts = String(code || '').split('|');
    const out = {};
    COSMETIC_KINDS.forEach((k, i) => { out[k] = findItem(k, parts[i]) ? parts[i] : ''; });
    return out;
}

// ===== 枠を付ける =====
const RF_CLASSES = () => RANK_FRAMES.map((f) => `rf-${f.id}`);
const CF_CLASSES = () => CHARA_FRAMES.map((f) => `cf-${f.id}`);
const hexA = (h, a) => { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

// ランク欄の要素に枠を付ける(id が空なら外す)
export function applyRankFrame(el, id) {
    if (!el) return;
    el.classList.remove('rframe', 'rf-tint', 'rf-dark', ...RF_CLASSES());
    el.querySelectorAll(':scope > .rf-frost').forEach((x) => x.remove());
    ['--rf-e', '--rf-b1', '--rf-b2', '--rf-glow', '--rf-g', '--rf-g2'].forEach((v) => el.style.removeProperty(v));
    const f = findItem('rf', id);
    if (!f) return;
    el.classList.add('rframe', `rf-${f.id}`);
    if (f.dark) el.classList.add('rf-dark');
    if (f.type === 'tint') {
        const c = f.colors;
        el.classList.add('rf-tint');
        el.style.setProperty('--rf-e', hexA(c.edge, 0.9));
        el.style.setProperty('--rf-b1', hexA(c.base, 0.6));
        el.style.setProperty('--rf-b2', hexA(c.dark, 0.92));
        el.style.setProperty('--rf-glow', hexA(c.base, 0.5));
        el.style.setProperty('--rf-g', hexA(c.light, 0.55));
        el.style.setProperty('--rf-g2', hexA(c.light, 0.3));
        const frost = document.createElement('div');
        frost.className = 'rf-frost';
        el.prepend(frost);
    }
}

// キャラ画像の入れ物に枠を付ける(id が空なら外す)
export function applyCharaFrame(el, id) {
    if (!el) return;
    el.classList.remove('cframe', 'cf-oct', ...CF_CLASSES());
    el.style.removeProperty('--cf-grad');
    const f = findItem('cf', id);
    if (!f) return;
    el.classList.add('cframe', `cf-${f.id}`);
    if (f.type === 'oct') {
        const c = f.colors;
        el.classList.add('cf-oct');
        el.style.setProperty('--cf-grad', `linear-gradient(150deg,${c.edge},${c.light} 22%,${c.base} 55%,${c.dark})`);
    }
}

// ===== 石置きエフェクトを出す =====
// 盤面(#connect4Canvas)の上に透明なキャンバスを重ねて描き、終わったら消す。col,row は盤面のマス(7×6)
export function playDropFx(fxId, col, row, color = '#ffffff') {
    const fx = findItem('fx', fxId);
    const board = document.getElementById('connect4Canvas');
    if (!fx || !board) return;
    const rect = board.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cv = document.createElement('canvas');
    cv.className = 'drop-fx-layer';
    cv.width = Math.round(rect.width * dpr);
    cv.height = Math.round(rect.height * dpr);
    Object.assign(cv.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    document.body.appendChild(cv);
    const g = cv.getContext('2d');
    const cw = rect.width / 7, ch = rect.height / 6;
    const x = (col + 0.5) * cw, y = (row + 0.5) * ch, R = Math.min(cw, ch) / 2 - 3;
    const seed = Math.random() * 6;
    const start = performance.now();
    const DURATION = 420; // ミリ秒(10/12 の案の 25 フレームと同じくらい)
    const step = (now) => {
        const t = Math.min(1, (now - start) / DURATION);
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, rect.width, rect.height);
        g.save();
        fx.draw(g, x, y, R, t, color, seed, rect.height);
        g.restore();
        if (t < 1) requestAnimationFrame(step);
        else cv.remove();
    };
    requestAnimationFrame(step);
}

// ===== 見本(設定画面・ガチャで使う) =====
// エフェクトの見本: 石1つにエフェクトをくり返しかける小さなキャンバス。画面から外れたら止まる
export function makeDropFxPreview(fxId, size, drawStone) {
    const fx = findItem('fx', fxId);
    const cv = document.createElement('canvas');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = cv.height = Math.round(size * dpr);
    cv.style.width = cv.style.height = `${size}px`;
    cv.className = 'drop-fx-preview';
    const g = cv.getContext('2d');
    const R = size * 0.22, x = size / 2, y = size * 0.55;
    const seed = 1.2;
    let started = false;
    const loop = (now) => {
        if (started && !cv.isConnected) return;
        if (cv.isConnected) started = true;
        const t = ((now % 1500) / 1500) * 1.6; // 1.6 秒ごとに1回(残りは止まって見える)
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, size, size);
        drawStone(g, x, y, R);
        if (fx && t < 1) { g.save(); fx.draw(g, x, y, R, t, '#ff6a4a', seed, size); g.restore(); }
        requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    return cv;
}

// ランク欄の枠の見本: 小さなランク欄に枠を付けたもの
export function makeRankFramePreview(frameId, { badge = '', name = '', rank = 'RANK' } = {}) {
    const box = document.createElement('div');
    box.className = 'rf-preview';
    box.innerHTML = `${badge ? `<img src="${badge}" alt="">` : ''}<div class="rf-preview-text"><b></b><span></span></div>`;
    box.querySelector('b').textContent = rank;
    box.querySelector('span').textContent = name;
    applyRankFrame(box, frameId);
    return box;
}

// キャラ枠の見本
export function makeCharaFramePreview(frameId, imgSrc) {
    const box = document.createElement('div');
    box.className = 'cf-preview';
    const img = document.createElement('img');
    img.src = imgSrc;
    img.alt = '';
    box.appendChild(img);
    applyCharaFrame(box, frameId);
    return box;
}
