// soloLogic.js - ソロモード(CPU対戦)。対局自体はFirestoreを使わず、ブラウザ内だけで完結するConnect4。
// キャラ選択・チャージ・必殺技は通常戦同様に使えるが、レート・キャラ別勝利数には一切影響しない。
// アチーブメント（難易度別勝利）のみ、users/{uid}.achStats に記録する（rating/charaWinsとは完全に別フィールド）。

import { getMyStoneSkin, applyBattleBackground } from './designSettings.js';
import { getMyCosmetic, applyRankFrame, applyCharaFrame, playDropFx } from './cosmetics.js';
import { drawPiece as _drawPiece, drawStoneAt as _drawStoneAt, flashScreen as _flashScreen, shakeElement as _shakeElement, spawnParticleBurst as _spawnParticleBurst } from "./renderer.js";
import { moveSound, chargeSound, AbilityStandby, setupSystemVolumeSlider } from "./audioManager.js";
import { setupScaledLayout, setupMobileBoardLayout } from "./layoutScaler.js";
import { setupSettingsModal, bindSettingsUI, getDisplayColor, getUltIntensity, getCpuSearchDepth as _getCpuSearchDepth, getCpuDifficulty as _getCpuDifficulty, getClickMode, getVoicePlaybackVolume, VOICE_GAIN, CPU_DIFFICULTY_LEVELS } from "./settingsManager.js";
import { getSoloChallenge, clearSoloChallenge, setSoloChallenge, challengeText, loadProgress, saveProgress, afterWin, nextMatch, CLEAR_STAT, CHALLENGE_INFO, challengeResultFields } from "./challengeManager.js";
import { initLang, t, getCharaText } from "./i18n.js";
import './helpGuide.js'; // あそびかたのスライド
import { getRandomTwoNumbers, getRandomThreeNumbers, getRandomElements } from "./abilities.js";
import { characterData, TEST_ALL_CHARAS_UNLOCKED } from "./characterData.js";
import { playDiceRoll } from "./diceRoll.js";
import { gravityFlip, flipTouchNeighbors, bombBlastKeys, bestBombTargets, bestBombValue, otherColor, drawBombMarker, playGravityFlipAnimation, BOMB_TURNS, pickMaxEnemyColumn, pickMaxEnemyRow, pickTopEnemyColumns, ALHAITHAM_COLS, CASTORICE_COLS, CASTORICE_REFUND } from "./specialAbilities.js";
import { boardFromStones as sharedBoardFromStones, findFirstLine, firstLineColor, hasLineOfColor, collectWinPositions } from "./winCheck.js";
import { APP_VERSION } from "./version.js";
import { styleWeights, extraCharaBonus, WHIMSICAL_CHARAS } from "./engine/connectEngine.js";
import { authReady } from "./firebaseConfig.js";
import { recordSoloWin, recordSoloResult, recordSoloUlts, recordChallengeClear, applyTitleDisplay, refreshTitleDisplay } from "./achievementManager.js";
import { getUserRating } from "./eloRating.js";
import { showAchievementToast, showCharacterUnlockModal } from "./achievementToast.js";

document.getElementById('version').textContent = APP_VERSION;

const topCanvas = document.getElementById('connect4Canvas_top');
const canvas = document.getElementById('connect4Canvas');
const ctx = canvas.getContext('2d');

const rows = 6;
const cols = 7;
let cellSize = 110; // PC版はラジオボタンで変更可能

// 石の色は「その対戦で最初に打つ側が赤」(マッチング対戦と同じ。2026-10-11、以前は自分がいつも赤)。
// 対戦開始時(初戦の先攻が決まった時)に assignMatchColors() で決め直す
let PLAYER_COLOR = 'red';
// 自分の石のスキン(デザイン変更タブで選んだもの。自分の石にだけ使う)
const MY_STONE_SKIN = getMyStoneSkin();
applyBattleBackground();
// ガチャの石置きエフェクト・ランク欄の枠・キャラ枠(2026-12-01、cosmetics.js)。自分(左)にだけ付ける
const MY_DROP_FX = getMyCosmetic('fx');
applyRankFrame(document.querySelector('#leftPane .player-info'), getMyCosmetic('rf'));
applyCharaFrame(document.getElementById('thumbnailContainerP1'), getMyCosmetic('cf'));
let CPU_COLOR = 'yellow';
const ABEN_CHARGE_PENALTY = 50; // ソロモード専用(BAKATARE以外)：アベンチュリンは相手のチャージを減らす
const ABEN_MAX_USES = 5;
const BAKATARE_THINK_MS_PER_NODE = 0.1;  // BAKATARE思考時間係数: 探索ノード数 × この値(ms) が待機時間
const BAKATARE_THINK_MAX_MS = 12000;     // BAKATARE思考時間の上限(ms)

let stones = {}; // "col_row" -> 'red' | 'yellow'
let turn = 'player'; // 'player' | 'cpu'
let gameOver = false;
let nowCol = 3;
let droppingKey = null; // アニメ中のセル（静的描画から除外する）
let highlightedColumn = null;
let pendingDropCol = null; // 2クリックモード：1回目のクリックで選択した列
let boardScale = 1;
let turnCount = 1;
let changeStone = 0; // 花火の色反転効果の残りターン
let playerRoundWins = 0;
let cpuRoundWins = 0;
let startingSide = 'player'; // 各ラウンドの先攻

// 鍾離：列封鎖のクロスターン状態
let zhongliBlockedCols = [];
let zhongliReblockRemaining = 0;
let zhongliCasterSide = null;
let zhongliBlockOverlays = [];

// ドゥリン：次の自分ターン自動破壊
let durinAutoDeletePending = false;
let durinCasterSide = null;

// ケリュドラ：次の相手ターン追加投下
let cerluaActive = false;
let cerluaCasterSide = null;

let playerChara = null;
let cpuChara = null;
let playerUltAudio = null;
let cpuUltAudio = null;
let playerAttackAudio = null;
let cpuAttackAudio = null;
let hanabiSetupCol = -1; // 花火CPUセットアップ列（-1=なし）
// 新しい必殺技(2026-10-21、specialAbilities.js 参照)
// 爆弾: CPU戦の石は色の文字列だけなので、爆弾の石の位置(key)を別に持ち、石が動く処理で一緒に動かす。
// pendingShift: 爆弾より下の石が壊された数(次の重力落下で、その分だけ爆弾も下がる)
let soloBomb = null;            // { key, turnsLeft, casterSide, pendingShift }
let flipTouchPendingSide = null; // 反転の一手: 'player' | 'cpu'(そのターンに置く石で発動)
let flipTouchCol = -1;           // CPUが反転の一手で狙う列(-1=なし)
// 挑戦モード(2026-10-22、challengeManager.js)。挑戦中は難易度と相手キャラを挑戦の内容に固定する
const CHALLENGE = getSoloChallenge();
function getCpuDifficulty() { return CHALLENGE?.difficulty || _getCpuDifficulty(); }
function getCpuSearchDepth() {
    if (!CHALLENGE) return _getCpuSearchDepth();
    return (CPU_DIFFICULTY_LEVELS.find((d) => d.id === CHALLENGE.difficulty) || CPU_DIFFICULTY_LEVELS[1]).depth;
}
let currentUid = null; // アチーブメント記録用（認証は裏で進める。対局の進行はブロックしない）
authReady.then(async (user) => {
    currentUid = user.uid;
    try {
        const userData = await getUserRating(currentUid);
        applyTitleDisplay(document.getElementById('playerTitles_1'), userData);
    } catch (e) {
        console.warn("[solo] ユーザーデータ取得失敗:", e);
    }
}).catch((e) => console.warn("[solo] 認証取得失敗:", e));
let playerCharge = 0;
let cpuCharge = 0;
let playerUltCount = 0;
let cpuUltCount = 0;
let abilityInProgress = false;
let playerMoveInProgress = false; // 連打で複数手が同時に処理されるのを防ぐロック
let minimaxNodeCount = 0;           // minimax探索ノード数（pickAiColumn毎にリセット）
const SOLO_TIME_LIMIT = 100;        // BAKATAREの1ターン持ち時間初期値(秒)
let soloPlayerTimeLimit = SOLO_TIME_LIMIT;  // プレイヤーの1ターン持ち時間上限（アベンチュリンで恒久削減）
let soloCpuTimeLimit    = SOLO_TIME_LIMIT;  // CPUの1ターン持ち時間上限（アベンチュリンで恒久削減）
let soloCurrentTimeRemaining = SOLO_TIME_LIMIT; // 現在ターンの残り時間
let soloTimeLimitTimer = null;      // 思考タイマーのID
let playerTimeoutCount = 0;         // プレイヤーのタイムアウト回数（2回で試合終了）
let cpuTimeoutCount    = 0;         // CPUのタイムアウト回数（2回で試合終了）

//------------------------------------------------------------------------------------------------
// 必殺技演出強度に応じたフラッシュ・シェイク・パーティクル（バトル画面と同じ考え方）
function fxFlash(color, duration) {
    const level = getUltIntensity();
    if (level === 'off') return;
    _flashScreen(color, level === 'weak' ? duration * 0.5 : duration);
}
function fxShake(el, intensity, duration) {
    const level = getUltIntensity();
    if (level === 'off') return;
    _shakeElement(el, level === 'weak' ? intensity * 0.5 : intensity, level === 'weak' ? duration * 0.5 : duration);
}
function fxParticles(x, y, colors = ['#ff7a00', '#ffd400', '#fff6cc'], count = 16) {
    const level = getUltIntensity();
    if (level === 'off') return;
    const n = level === 'weak' ? Math.max(1, Math.round(count * 0.5)) : count;
    _spawnParticleBurst(x, y, colors, n);
}

function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// BAKATAREモード専用: タイムリミットゲージ操作ヘルパー（PvP同一仕様）
function getSoloTimeLimitGauge() {
    return document.getElementById('timeLimitGauge');
}

// PvPと同じく remaining/limit の割合でゲージ幅を設定
function updateSoloGauge(remaining, limit) {
    const gauge = getSoloTimeLimitGauge();
    if (!gauge) return;
    gauge.style.backgroundColor = 'green';
    gauge.style.width = limit > 0 ? Math.max(0, (remaining / limit) * 100) + '%' : '0%';
}

// タイムアウト時の共通処理（PvP同様: 2回目で試合終了、1回目はランダム投下）
async function handlePlayerTimeout() {
    if (gameOver || turn !== 'player') return;
    playerTimeoutCount++;
    if (playerTimeoutCount >= 2) {
        stopSoloPlayerTimer();
        gameOver = true;
        updateSpecialMoveButtonVisibility();
        await showFinalResult('lose');
        return;
    }
    if (!playerMoveInProgress) {
        const validCols = getValidColumns().filter(c => zhongliCasterSide !== 'cpu' || !zhongliBlockedCols.includes(c));
        if (validCols.length > 0) {
            await handlePlayerDrop(validCols[Math.floor(Math.random() * validCols.length)]);
        }
    }
}

// プレイヤーターン開始時: soloPlayerTimeLimitから毎ターンリセット（PvP同一）
function startSoloPlayerTimer() {
    if (getCpuDifficulty() !== 'bakatare') return;
    clearInterval(soloTimeLimitTimer);
    soloCurrentTimeRemaining = soloPlayerTimeLimit;
    updateSoloGauge(soloCurrentTimeRemaining, soloPlayerTimeLimit);
    if (soloPlayerTimeLimit <= 0) {
        setTimeout(() => handlePlayerTimeout(), 0);
        return;
    }
    soloTimeLimitTimer = setInterval(async () => {
        if (soloCurrentTimeRemaining > 0) {
            updateSoloGauge(soloCurrentTimeRemaining, soloPlayerTimeLimit); // ①表示してからデクリメント（PvP同一）
            soloCurrentTimeRemaining--;
        } else {
            clearInterval(soloTimeLimitTimer);
            soloTimeLimitTimer = null;
            await handlePlayerTimeout();
        }
    }, 1000);
}

function stopSoloPlayerTimer() {
    clearInterval(soloTimeLimitTimer);
    soloTimeLimitTimer = null;
}

// CPUターン: soloCpuTimeLimitからリセットして思考時間(thinkMs)だけ待機。
// タイムリミット到達時は true(タイムアウト)を返す。PvPと同じくターン毎にゲージリセット。
function cpuThinkWithTimer(thinkMs) {
    soloCurrentTimeRemaining = soloCpuTimeLimit;
    updateSoloGauge(soloCurrentTimeRemaining, soloCpuTimeLimit);
    if (soloCpuTimeLimit <= 0) return Promise.resolve(true);
    if (thinkMs <= 0) return Promise.resolve(false);

    return new Promise(resolve => {
        let done = false;
        const cpuTimer = setInterval(() => {
            if (soloCurrentTimeRemaining > 0) {
                updateSoloGauge(soloCurrentTimeRemaining, soloCpuTimeLimit); // ①表示してからデクリメント（PvP同一）
                soloCurrentTimeRemaining--;
            } else if (!done) {
                done = true;
                clearInterval(cpuTimer);
                clearTimeout(thinkTimeout);
                resolve(true);
            }
        }, 1000);
        const thinkTimeout = setTimeout(() => {
            if (!done) {
                done = true;
                clearInterval(cpuTimer);
                resolve(false);
            }
        }, thinkMs);
    });
}

//------------------------------------------------------------------------------------------------
// 盤面ロジック（row 0 = 上, row(rows-1) = 下。下から積み上げる）

function getDropRow(column) {
    for (let r = rows - 1; r >= 0; r--) {
        if (!stones[`${column}_${r}`]) return r;
    }
    return -1; // 列が満杯
}

function checkWinLocal() {
    return findFirstLine(sharedBoardFromStones(stones, rows, cols));
}

function isBoardFull() {
    for (let c = 0; c < cols; c++) {
        if (getDropRow(c) >= 0) return false;
    }
    return true;
}

// ケリュドラの呪縛(2026-10-30 改): 空いている全部の列に投下した側の本来の色の石を1つずつ落とし、
// 落とした石のうちランダムな1つを使った側の色に変える(対人戦・connectEngine.js と同じ決まり)
async function cerydraCurse(victimColor, casterColor) {
    const dropped = [];
    for (const c of getValidColumns()) {
        const r = getDropRow(c);
        if (await dropAt(c, victimColor)) dropped.push(`${c}_${r}`);
    }
    if (!dropped.length) return;
    const k = dropped[Math.floor(Math.random() * dropped.length)];
    await highlightStonesLocal([k], 400);
    stones[k] = casterColor;
    drawBoard();
}

function randomValidColumn() {
    const v = getValidColumns();
    return v.length ? v[Math.floor(Math.random() * v.length)] : -1;
}

function getValidColumns() {
    const valid = [];
    for (let c = 0; c < cols; c++) {
        if (getDropRow(c) >= 0) valid.push(c);
    }
    return valid;
}

function wouldWin(column, color) {
    const row = getDropRow(column);
    if (row < 0) return false;
    stones[`${column}_${row}`] = color;
    const result = checkWinLocal();
    delete stones[`${column}_${row}`];
    return !!(result && result.color === color);
}

function hasImmediateThreat(color) {
    return getValidColumns().some(c => wouldWin(c, color));
}

//------------------------------------------------------------------------------------------------
// CPU AI: ミニマックス探索（アルファベータ枝刈り）で数手先まで読む

const COLUMN_SEARCH_ORDER = [3, 2, 4, 1, 5, 0, 6]; // 中央優先（枝刈り効率＆同点時の優先度）

function boardFromStones() {
    return sharedBoardFromStones(stones, rows, cols);
}

function dropRowOnBoard(board, column) {
    for (let r = rows - 1; r >= 0; r--) {
        if (!board[r][column]) return r;
    }
    return -1;
}

function validColumnsOnBoard(board) {
    return COLUMN_SEARCH_ORDER.filter(c => dropRowOnBoard(board, c) >= 0);
}

function checkWinOnBoard(board) {
    return firstLineColor(board);
}

// 4セット連続の「窓」をヒューリスティック評価する（古典的なConnect4の評価関数）
// w: キャラの性格の重み(engine/connectEngine.js の styleWeights。攻め寄り・守り寄り、2026-11-03)
function scoreWindow(window, color, w = [5, 2, -4, -1]) {
    const opp = color === CPU_COLOR ? PLAYER_COLOR : CPU_COLOR;
    const mine = window.filter(v => v === color).length;
    const theirs = window.filter(v => v === opp).length;
    const empty = window.filter(v => v === null).length;

    if (mine === 4) return 100000;
    if (theirs === 4) return -100000;
    if (mine === 3 && empty === 1) return w[0];
    if (mine === 2 && empty === 2) return w[1];
    if (theirs === 3 && empty === 1) return w[2];
    if (theirs === 2 && empty === 2) return w[3];
    return 0;
}

// 各列の上から depth 個の石: CPUの石なら減点、相手の石なら加点（上から石を消す必殺技向け）
function topStonesBonus(board, depth, weight) {
    let bonus = 0;
    for (let c = 0; c < cols; c++) {
        let seen = 0;
        for (let r = 0; r < rows && seen < depth; r++) {
            if (!board[r][c]) continue;
            bonus += board[r][c] === CPU_COLOR ? -weight : weight;
            seen++;
        }
    }
    return bonus;
}

// キャラ別の盤面評価ボーナス（自キャラの必殺技を活かす配置を優遇する）
function characterBonus(board, charaID = cpuChara?.charaID) {
    if (!charaID) return 0;
    // サフェル: 相手の必殺技をコピーするので、相手キャラの置き方に合わせる
    if (charaID === '013') {
        const oppID = playerChara?.charaID;
        return (!oppID || oppID === '013') ? 0 : characterBonus(board, oppID);
    }
    let bonus = 0;
    switch (charaID) {
        case '001': // 放浪者: ランダム4列の上から2個を消す → 列の上2個は相手の石にさせ、自石は下に
            bonus += topStonesBonus(board, 2, 2);
            break;
        case '002': // シトラリ: ランダム3列の一番上を消す → 列の一番上は相手の石にさせる
            bonus += topStonesBonus(board, 1, 2);
            break;
        case '004': // ナヴィア: 必殺技で上3行を消す → 下3行(row3-5)に自石を積み、上3行は避ける
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    if (board[r][c] === CPU_COLOR)    bonus += r >= 3 ? 4 : -2;
                    else if (board[r][c] === PLAYER_COLOR) bonus -= r >= 3 ? 1 : 0;
                }
            }
            break;
        case '003': // アルハイゼン: 中央3列(2,3,4)が消去対象 → 自石は避け、相手石は誘導する
            for (let r = 0; r < rows; r++) {
                for (const c of [2, 3, 4]) {
                    if (board[r][c] === CPU_COLOR)    bonus -= 3;
                    else if (board[r][c] === PLAYER_COLOR) bonus += 3;
                }
            }
            break;
        case '007': // キャストリス: 外側4列(0,1,5,6)が消去対象 → 自石は避け、相手石は誘導する(2026-11-03 自石の減点を弱めた: -3 → -1)
            for (let r = 0; r < rows; r++) {
                for (const c of [0, 1, 5, 6]) {
                    if (board[r][c] === CPU_COLOR)    bonus -= 1;
                    else if (board[r][c] === PLAYER_COLOR) bonus += 3;
                }
            }
            break;
        case '011': // ローエン: 下から2段目(row4)の相手の石だけを消す → 相手の石をその段に誘導する
            for (let c = 0; c < cols; c++) {
                if (board[4][c] === PLAYER_COLOR) bonus += 5;
            }
            break;
        default:
            // 魈・ヘルタ・クレー・フリーナ・アッハ・ケリュドラ・花火(2026-11-03)。ランク戦のCPUと同じ点(engine/connectEngine.js)
            bonus += extraCharaBonus(board, CPU_COLOR, charaID);
            break;
    }
    return bonus;
}

function evaluateBoard(board, color) {
    let score = 0;
    const w = styleWeights(cpuChara?.charaID);
    const centerCol = Math.floor(cols / 2);

    for (let r = 0; r < rows; r++) {
        if (board[r][centerCol] === color) score += 3;
        else if (board[r][centerCol]) score -= 3;
    }

    for (let r = 0; r < rows; r++) {
        for (let c = 0; c <= cols - 4; c++) {
            score += scoreWindow([board[r][c], board[r][c + 1], board[r][c + 2], board[r][c + 3]], color, w);
        }
    }
    for (let c = 0; c < cols; c++) {
        for (let r = 0; r <= rows - 4; r++) {
            score += scoreWindow([board[r][c], board[r + 1][c], board[r + 2][c], board[r + 3][c]], color, w);
        }
    }
    for (let r = 0; r <= rows - 4; r++) {
        for (let c = 0; c <= cols - 4; c++) {
            score += scoreWindow([board[r][c], board[r + 1][c + 1], board[r + 2][c + 2], board[r + 3][c + 3]], color, w);
        }
    }
    for (let r = 0; r <= rows - 4; r++) {
        for (let c = 3; c < cols; c++) {
            score += scoreWindow([board[r][c], board[r + 1][c - 1], board[r + 2][c - 2], board[r + 3][c - 3]], color, w);
        }
    }
    score += characterBonus(board);
    return score;
}

function minimax(board, depth, alpha, beta, maximizing) {
    minimaxNodeCount++;
    const winner = checkWinOnBoard(board);
    if (winner === CPU_COLOR) return { score: 1000000 + depth };
    if (winner === PLAYER_COLOR) return { score: -1000000 - depth };

    const validCols = validColumnsOnBoard(board);
    if (validCols.length === 0) return { score: 0 }; // 満杯（引き分け）
    if (depth === 0) return { score: evaluateBoard(board, CPU_COLOR) };

    let bestCol = validCols[0];

    if (maximizing) {
        let value = -Infinity;
        for (const c of validCols) {
            const row = dropRowOnBoard(board, c);
            board[row][c] = CPU_COLOR;
            const result = minimax(board, depth - 1, alpha, beta, false);
            board[row][c] = null;
            if (result.score > value) {
                value = result.score;
                bestCol = c;
            }
            alpha = Math.max(alpha, value);
            if (alpha >= beta) break;
        }
        return { score: value, column: bestCol };
    } else {
        let value = Infinity;
        for (const c of validCols) {
            const row = dropRowOnBoard(board, c);
            board[row][c] = PLAYER_COLOR;
            const result = minimax(board, depth - 1, alpha, beta, true);
            board[row][c] = null;
            if (result.score < value) {
                value = result.score;
                bestCol = c;
            }
            beta = Math.min(beta, value);
            if (alpha >= beta) break;
        }
        return { score: value, column: bestCol };
    }
}

// 同じ盤面でいつも同じ手にならないよう、一番いい手との点差がこの幅以内の手からランダムに選ぶ(2026-11-03)。
// さらに wideChance の確率で幅を wide まで広げ、ときどき少し点の低い手も打つ(人間らしい隙。ユーザー判断で BAKATARE も10%)。
// 勝ち・負けが読めている時(すぐ勝てる手・すぐ負ける手がある時)は幅を使わず最善の手だけから選ぶので、
// 目の前の勝ちを見逃したり、相手にすぐ勝たせたりはしない。
const CPU_RANDOM_MARGIN = {
    easy:     { base: 6, wide: 15, wideChance: 0.4 },
    normal:   { base: 3, wide: 10, wideChance: 0.3 },
    hard:     { base: 2, wide: 6,  wideChance: 0.2 },
    bakatare: { base: 0, wide: 3,  wideChance: 0.1 },
};
function cpuRandomMargin() {
    const m = CPU_RANDOM_MARGIN[getCpuDifficulty()];
    if (!m) return 0;
    // 気まぐれなキャラ(アベンチュリン)は、少し低い手を打つ確率が2倍
    const chance = WHIMSICAL_CHARAS.includes(cpuChara?.charaID) ? Math.min(0.8, m.wideChance * 2) : m.wideChance;
    return Math.random() < chance ? m.wide : m.base;
}

// 最初の1手の列ごとに点数を出し、候補の中からランダムに選ぶ。firstColor は最初の1手で実際に落ちる色。
// 花火の色反転中(プレイヤーが花火を使った直後のCPUの番)は、CPUの石がプレイヤーの色で落ちる。
// 2026-11-03: 以前はそれを知らずに選んでいたため、プレイヤーの3つ並びを「ふさいだ」つもりで4つ並びを完成させていた。
// 点数の比較に必要な所だけ読むよう、それまでの最善 - 幅 より悪いと分かった列はそこで読むのをやめる(alpha)。
function chooseRootColumn(board, depth, allowed, firstColor, margin) {
    const scored = [];
    let best = -Infinity;
    for (const c of validColumnsOnBoard(board).filter(allowed)) {
        const row = dropRowOnBoard(board, c);
        board[row][c] = firstColor;
        const alpha = best === -Infinity ? -Infinity : best - margin - 1;
        const score = minimax(board, Math.max(0, depth - 1), alpha, Infinity, false).score;
        board[row][c] = null;
        if (score > alpha) {
            scored.push({ c, score });
            if (score > best) best = score;
        }
    }
    if (!scored.length) return undefined;
    const limit = Math.abs(best) >= 500000 ? best : best - margin;
    const cands = scored.filter((s) => s.score >= limit);
    // 浅く読む難易度(EASY)では、相手の次の1手の勝ちが点数に出にくい。候補から「置いた後に相手がすぐ勝てる手」を外す
    // (全部そうなら仕方ないのでそのまま)
    const safe = cands.filter(({ c }) => {
        const row = dropRowOnBoard(board, c);
        board[row][c] = firstColor;
        const unsafe = checkWinOnBoard(board) === PLAYER_COLOR || validColumnsOnBoard(board).some((x) => {
            const r = dropRowOnBoard(board, x);
            board[r][x] = PLAYER_COLOR;
            const w = checkWinOnBoard(board) === PLAYER_COLOR;
            board[r][x] = null;
            return w;
        });
        board[row][c] = null;
        return !unsafe;
    });
    const pool = safe.length ? safe : cands;
    return pool[Math.floor(Math.random() * pool.length)].c;
}

function pickAiColumn() {
    minimaxNodeCount = 0;
    const board = boardFromStones();
    const depth = getCpuSearchDepth();
    // 鍾離の封鎖列を考慮：プレイヤー発動時のみCPUに封鎖適用
    const isZhongliBlockedForCpu = (c) => zhongliCasterSide === 'player' && zhongliBlockedCols.includes(c);
    const result = {
        column: chooseRootColumn(board, depth, (c) => !isZhongliBlockedForCpu(c),
            applyColorSwap(CPU_COLOR), cpuRandomMargin()),
    };
    const validNonBlocked = getValidColumns().filter(c => !isZhongliBlockedForCpu(c));
    if (validNonBlocked.length === 0) return getValidColumns()[0]; // 全列封鎖（理論上ありえない）
    if (result.column !== undefined && !isZhongliBlockedForCpu(result.column) && getDropRow(result.column) >= 0) {
        return result.column;
    }
    return validNonBlocked[0];
}

// 花火CPU専用：セットアップ石を置くと次手で同列に勝てる列を探す
// 守備には使えない（セットアップ石が相手色で記録され、相手の勝ちを完成させてしまう）
function findHanabiSetupCol() {
    // 直接勝てる列があるなら花火は不要
    for (let c = 0; c < cols; c++) {
        if (wouldWin(c, CPU_COLOR)) return -1;
    }
    for (let c = 0; c < cols; c++) {
        const row = getDropRow(c);
        if (row <= 0) continue; // セットアップ石＋勝ち石の2手分の余地が必要
        // セットアップ石を仮置き（花火効果で相手色として記録される）
        stones[`${c}_${row}`] = PLAYER_COLOR;
        const canWinNext = wouldWin(c, CPU_COLOR);       // 同列に次手で勝てるか
        const playerWins = checkWinLocal()?.color === PLAYER_COLOR; // 相手の勝ちを完成させないか
        delete stones[`${c}_${row}`];
        if (canWinNext && !playerWins) return c;
    }
    return -1;
}

// シミュレーション用: 仮想stonesでCPUの4連を確認
function checkWinInSim(simStones) {
    return hasLineOfColor(sharedBoardFromStones(simStones, rows, cols), CPU_COLOR);
}

// シミュレーション用: 仮想stonesに重力を適用して返す（グローバルstonesは変更しない）
function applyGravityToSim(simStones) {
    const result = {};
    for (let c = 0; c < cols; c++) {
        const colStones = [];
        for (let r = rows - 1; r >= 0; r--) {
            if (simStones[`${c}_${r}`]) colStones.push(simStones[`${c}_${r}`]);
        }
        for (let i = 0; i < colStones.length; i++) {
            result[`${c}_${rows - 1 - i}`] = colStones[i];
        }
    }
    return result;
}

// 能力発動後の盤面をシミュレートし、CPUが即勝ちになるか確認
function wouldWinAfterAbility(charaID) {
    switch (charaID) {
        case '004': { // ナヴィア：上3行を全消し（固定）
            const sim = {...stones};
            for (let c = 0; c < cols; c++) for (let r = 0; r < 3; r++) delete sim[`${c}_${r}`];
            return checkWinInSim(sim);
        }
        case '006': { // マダム・ヘルタ：相手の石が一番多い横1段を消して、重力落下後に勝てるか
            const row = pickMaxEnemyRow((c, r) => stones[`${c}_${r}`] || null, rows, cols, PLAYER_COLOR);
            if (row < 0) return false;
            const sim = {...stones};
            for (let c = 0; c < cols; c++) delete sim[`${c}_${row}`];
            return checkWinInSim(applyGravityToSim(sim));
        }
        case '003': // アルハイゼン(2026-10-25〜)：中央3列のうち相手の石が多い2列を消す
        case '007': { // キャストリス(2026-10-25〜)：外側4列のうち相手の石が多い3列を消す
            const sim = {...stones};
            for (const c of soloTargetColumns(charaID, 'cpu')) for (let r = 0; r < rows; r++) delete sim[`${c}_${r}`];
            return checkWinInSim(sim) && !hasLineOfColor(sharedBoardFromStones(sim, rows, cols), PLAYER_COLOR);
        }
        case '011': { // ローエン：下から2段目(row 4)の相手の石を消す→重力落下後に勝ちがあるか
            const sim = {...stones};
            for (let c = 0; c < cols; c++) if (sim[`${c}_4`] === PLAYER_COLOR) delete sim[`${c}_4`];
            return checkWinInSim(applyGravityToSim(sim));
        }
        case '002': { // シトラリ：石がある列からランダム3列の最上段を破壊 → C(n,3)全パターン試行
            const colsWithStones = [];
            for (let c = 0; c < cols; c++) {
                for (let r = 0; r < rows; r++) {
                    if (stones[`${c}_${r}`]) { colsWithStones.push(c); break; }
                }
            }
            if (colsWithStones.length < 3) return false;
            for (let i = 0; i < colsWithStones.length; i++) {
                for (let j = i + 1; j < colsWithStones.length; j++) {
                    for (let k = j + 1; k < colsWithStones.length; k++) {
                        const sim = {...stones};
                        for (const c of [colsWithStones[i], colsWithStones[j], colsWithStones[k]]) {
                            for (let r = 0; r < rows; r++) {
                                if (sim[`${c}_${r}`]) { delete sim[`${c}_${r}`]; break; }
                            }
                        }
                        if (checkWinInSim(sim)) return true;
                    }
                }
            }
            return false;
        }
        default:
            return false;
    }
}

// キャラIDごとの発動条件判定（cpuShouldUseAbility・サフェルコピー共用）
function cpuAbilityConditionByID(charaID) {
    // 新しい必殺技(2026-10-21)は技の種類で判断する
    const proc = characterData.find((c) => c.charaID === charaID)?.process;
    if (proc === 'ult_gravityFlip') return cpuShouldGravityFlip();
    if (proc === 'ult_bomb') return cpuShouldBomb();
    if (proc === 'ult_flipTouch') return cpuShouldFlipTouch();
    // ケリュドラ：相手に追加手を与えるだけなので使わない
    // ケリュドラ: 「この列にもう1つ積まれれば、その上に置いて勝てる」列があるときだけ使う
    if (charaID === '015') return getValidColumns().some((c) => {
        const r = getDropRow(c);
        if (r <= 0) return false;
        const sim = { ...stones, [`${c}_${r}`]: PLAYER_COLOR, [`${c}_${r - 1}`]: CPU_COLOR };
        return hasLineOfColor(sharedBoardFromStones(sim, rows, cols), CPU_COLOR);
    });
    // ホタル・銀狼・アベンチュリン：チャージが溜まったら即使う
    if (charaID === '009' || charaID === '016' || charaID === '017') return true;
    // 魈：入れ替えでCPUだけが4つ並ぶ組み合わせが、相手が並ぶ組み合わせより多い時。
    // または相手に即詰めの脅威があり、入れ替えで相手が並ぶ組み合わせが無い時(崩しに賭ける)
    // 列の入れ替え(旧・魈。今は使っているキャラなし)
    if (proc === 'ult_columnSwap') {
        const { cpuOnly, playerAny } = columnSwapOutcomes();
        if (cpuOnly > playerAny) return true;
        return playerAny === 0 && hasImmediateThreat(PLAYER_COLOR);
    }
    // ローエン：下から2段目に相手の石が2個以上ある時(または相手に即詰めがある時)
    if (charaID === '011') {
        let n = 0;
        for (let c = 0; c < cols; c++) if (stones[`${c}_4`] === PLAYER_COLOR) n++;
        return n >= 2 || hasImmediateThreat(PLAYER_COLOR);
    }
    // マダム・ヘルタ：狙う段で相手の石が自分より2個以上多い時、またはその段を消すと相手の即詰めが消える時
    if (proc === 'ult_maxRowWipe') {
        const row = pickMaxEnemyRow((c, r) => stones[`${c}_${r}`] || null, rows, cols, PLAYER_COLOR);
        if (row < 0) return false;
        let nOp = 0, nMe = 0;
        for (let c = 0; c < cols; c++) { const v = stones[`${c}_${row}`]; if (v === PLAYER_COLOR) nOp++; else if (v) nMe++; }
        if (nOp - nMe >= 2) return true;
        const sim = { ...stones };
        for (let c = 0; c < cols; c++) delete sim[`${c}_${row}`];
        return hasImmediateThreat(PLAYER_COLOR) && !immediateThreatIn(applyGravityToSim(sim), PLAYER_COLOR);
    }
    // 魈：狙う列で相手の石が自分より2個以上多い時、またはその列を消すと相手の即詰めが消える時
    if (proc === 'ult_maxColumnWipe') {
        const col = pickMaxEnemyColumn((c, r) => stones[`${c}_${r}`] || null, rows, cols, PLAYER_COLOR);
        if (col < 0) return false;
        let nOp = 0, nMe = 0;
        for (let r = 0; r < rows; r++) { const v = stones[`${col}_${r}`]; if (v === PLAYER_COLOR) nOp++; else if (v) nMe++; }
        if (nOp - nMe >= 2) return true;
        const sim = { ...stones };
        for (let r = 0; r < rows; r++) delete sim[`${col}_${r}`];
        return hasImmediateThreat(PLAYER_COLOR) && !immediateThreatIn(sim, PLAYER_COLOR);
    }
    // 花火：セットアップが成立するときのみ使う
    if (charaID === '005') {
        hanabiSetupCol = findHanabiSetupCol();
        return hanabiSetupCol >= 0;
    }
    // シトラリ：各列の最上段に相手の石が多いとき
    if (charaID === '002') {
        let opponentTopCount = 0, occupiedCols = 0;
        for (let c = 0; c < cols; c++) {
            for (let r = 0; r < rows; r++) {
                if (stones[`${c}_${r}`]) {
                    occupiedCols++;
                    if (stones[`${c}_${r}`] === PLAYER_COLOR) opponentTopCount++;
                    break;
                }
            }
        }
        return occupiedCols >= 3 && opponentTopCount > occupiedCols / 2;
    }
    // 鍾離：自分に即勝ち筋があるときは使わない
    if (charaID === '012') {
        const cpuCanWin = getValidColumns().some(c => wouldWin(c, CPU_COLOR));
        return !cpuCanWin;
    }
    // ルアン・メェイ：相手の石≥3かつ自分の石≥6のとき
    if (charaID === '010') {
        const opponentStones = Object.values(stones).filter(c => c === PLAYER_COLOR).length;
        const ownStones = Object.values(stones).filter(c => c === CPU_COLOR).length;
        return opponentStones >= 3 && ownStones >= 6;
    }
    // 放浪者：盤面全体に相手石が6個以上
    if (charaID === '001') {
        return Object.values(stones).filter(c => c === PLAYER_COLOR).length >= 6;
    }
    // アルハイゼン・キャストリス(2026-10-25〜)：消す列で相手の石が自分より2個以上多い時、または消すと相手の即詰めが消える時
    if (charaID === '003' || charaID === '007') {
        const picked = soloTargetColumns(charaID, 'cpu');
        if (picked.length === 0) return false;
        let nOp = 0, nMe = 0;
        for (const c of picked) for (let r = 0; r < rows; r++) { const v = stones[`${c}_${r}`]; if (v === PLAYER_COLOR) nOp++; else if (v) nMe++; }
        if (nOp - nMe >= 2) return true;
        const sim = { ...stones };
        for (const c of picked) for (let r = 0; r < rows; r++) delete sim[`${c}_${r}`];
        return hasImmediateThreat(PLAYER_COLOR) && !immediateThreatIn(sim, PLAYER_COLOR);
    }
    // ナヴィア：上から3段（row 0,1,2）に相手石が2個以上
    if (charaID === '004') {
        const opp = Object.keys(stones).filter(k => parseInt(k.split('_')[1]) <= 2 && stones[k] === PLAYER_COLOR).length;
        return opp >= 2;
    }
    // デフォルト：相手に即詰め脅威 or チャージ差30以上
    const playerAheadOnCharge = playerCharge > cpuCharge + 30;
    return hasImmediateThreat(PLAYER_COLOR) || playerAheadOnCharge;
}

function cpuShouldUseAbility() {
    if (!abilityAvailable('cpu')) return false;
    // 能力発動後に即勝ちになるなら最優先で発動
    if (wouldWinAfterAbility(cpuChara?.charaID)) return true;
    // サフェル：相手キャラの発動条件をそのまま使用（コピー効果なのでタイミングも同じ）
    if (cpuChara?.charaID === '013') {
        if (!playerChara || playerChara.charaID === '013') return false; // 相手もサフェルなら不発
        return cpuAbilityConditionByID(playerChara.charaID);
    }
    return cpuAbilityConditionByID(cpuChara?.charaID);
}

//------------------------------------------------------------------------------------------------
// 必殺技：石削除系の共通ヘルパー（gameLogic.jsのFirestore版を、ローカルstones向けに書き直したもの）

function getStonesToDeleteLocal(topPositions, rowsToDelete) {
    const keys = [];
    for (const { column, row } of topPositions) {
        if (rowsToDelete === 6) {
            for (let r = 0; r <= 5; r++) keys.push(`${column}_${r}`);
        } else {
            for (let offset = 0; offset < rowsToDelete; offset++) {
                const r = row + offset;
                if (r > 5) break;
                const key = `${column}_${r}`;
                if (stones[key]) keys.push(key);
            }
        }
    }
    return keys;
}

// 石がある列の中からランダムにcount列選び、それぞれの一番上の石の位置を返す
function getRandomTopStonesLocal(count) {
    const columnsWithStones = [...new Set(Object.keys(stones).map(k => k.split('_')[0]))];
    const n = Math.min(count, columnsWithStones.length);
    const pool = [...columnsWithStones];
    const chosen = [];
    while (chosen.length < n && pool.length > 0) {
        const idx = Math.floor(Math.random() * pool.length);
        chosen.push(pool.splice(idx, 1)[0]);
    }
    return chosen.map(colStr => {
        const col = parseInt(colStr, 10);
        const rowsFilled = Object.keys(stones)
            .filter(k => k.startsWith(`${col}_`))
            .map(k => parseInt(k.split('_')[1], 10));
        return { column: col, row: Math.min(...rowsFilled) };
    });
}

// 全列の上から3段（row 0,1,2）。石の有無を問わない
function getTopRowsAllColumnsLocal() {
    const keys = [];
    for (let c = 0; c < cols; c++) {
        for (let r = 0; r <= 2; r++) keys.push(`${c}_${r}`);
    }
    return keys;
}

async function highlightStonesLocal(keys, duration) {
    const validKeys = [...new Set(keys)].filter(k => stones[k]);
    if (validKeys.length === 0) return;
    const canvasRect = canvas.getBoundingClientRect();
    const cellW = canvasRect.width / cols;
    const cellH = canvasRect.height / rows;
    const cells = validKeys.map(key => {
        const [c, r] = key.split('_').map(Number);
        const cell = document.createElement('div');
        cell.classList.add('cell', 'selected');
        cell.style.position = 'fixed';
        cell.style.width = `${cellW}px`;
        cell.style.height = `${cellH}px`;
        cell.style.left = `${canvasRect.left + c * cellW}px`;
        cell.style.top = `${canvasRect.top + r * cellH}px`;
        cell.style.pointerEvents = 'none';
        document.body.appendChild(cell);
        return cell;
    });
    await wait(duration);
    cells.forEach(cell => cell.remove());
}

async function deleteStonesLocal(keys) {
    const validKeys = [...new Set(keys)].filter(k => stones[k]);
    if (validKeys.length === 0) return;

    const canvasRect = canvas.getBoundingClientRect();
    const cellW = canvasRect.width / cols;
    const cellH = canvasRect.height / rows;

    const cells = validKeys.map(key => {
        const [c, r] = key.split('_').map(Number);
        const cell = document.createElement('div');
        cell.classList.add('cell', 'selected');
        cell.style.position = 'fixed';
        cell.style.width = `${cellW}px`;
        cell.style.height = `${cellH}px`;
        cell.style.left = `${canvasRect.left + c * cellW}px`;
        cell.style.top = `${canvasRect.top + r * cellH}px`;
        cell.style.pointerEvents = 'none';
        document.body.appendChild(cell);
        fxParticles(canvasRect.left + (c + 0.5) * cellW, canvasRect.top + (r + 0.5) * cellH);
        return cell;
    });

    fxFlash('rgba(255, 140, 0, 0.35)', 180);
    fxShake(document.getElementById('centerPanel'), Math.min(6 + validKeys.length, 18), 350);

    await wait(450);
    cells.forEach(cell => cell.remove());
    validKeys.forEach(key => delete stones[key]);
    trackBombOnDelete(validKeys);
    drawBoard();
}

// 爆弾の追従(2026-10-21): 爆弾の石が壊されたら不発。爆弾より下の石が壊されたら、次の重力落下でその分下がる
function trackBombOnDelete(keys) {
    if (!soloBomb) return;
    if (keys.includes(soloBomb.key)) { soloBomb = null; return; }
    const [bc, br] = soloBomb.key.split('_').map(Number);
    soloBomb.pendingShift = (soloBomb.pendingShift || 0) +
        keys.filter((k) => { const [c, r] = k.split('_').map(Number); return c === bc && r > br; }).length;
}
function trackBombOnGravity(affectedCols) {
    if (!soloBomb || !soloBomb.pendingShift) return;
    const [bc, br] = soloBomb.key.split('_').map(Number);
    if ([...affectedCols].map(Number).includes(bc)) {
        soloBomb.key = `${bc}_${br + soloBomb.pendingShift}`;
        soloBomb.pendingShift = 0;
    }
}

// 鍾離：封鎖列のビジュアルオーバーレイ（×マーク表示）
function showZhongliBlockOverlay() {
    removeZhongliBlockOverlay();
    if (zhongliBlockedCols.length === 0) return;
    const boardWrap = document.getElementById('boardWrap');
    const wrapRect = boardWrap.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    const colWidth = wrapRect.width / cols;
    for (const col of zhongliBlockedCols) {
        const overlay = document.createElement('div');
        overlay.style.position = 'fixed';
        overlay.style.width = `${colWidth}px`;
        overlay.style.height = `${canvasRect.height}px`;
        overlay.style.left = `${wrapRect.left + col * colWidth}px`;
        overlay.style.top = `${canvasRect.top}px`;
        overlay.style.pointerEvents = 'none';
        overlay.style.backgroundColor = 'rgba(80, 80, 80, 0.38)';
        overlay.style.border = '2px dashed rgba(255,255,255,0.7)';
        overlay.style.boxSizing = 'border-box';
        overlay.style.zIndex = '50';
        const lockLabel = document.createElement('div');
        lockLabel.style.cssText = 'text-align:center;color:white;font-size:24px;margin-top:6px;text-shadow:0 0 6px #000;font-weight:bold;';
        lockLabel.textContent = '×';
        overlay.appendChild(lockLabel);
        document.body.appendChild(overlay);
        zhongliBlockOverlays.push(overlay);
    }
}

function removeZhongliBlockOverlay() {
    zhongliBlockOverlays.forEach(el => el.remove());
    zhongliBlockOverlays = [];
}

// 鍾離：自分のターン開始時に自動再封鎖を確認する
function zhongliPreTurnCheck(side) {
    if (zhongliReblockRemaining <= 0 || zhongliCasterSide !== side) return;
    zhongliReblockRemaining--;
    const validCols = getValidColumns();
    const picked = getRandomElements(validCols, Math.min(2, validCols.length));
    zhongliBlockedCols = picked;
    showZhongliBlockOverlay();
}

// 鍾離：相手がターンを終えたあとの封鎖解除・継続を判定する
function zhongliPostOpponentDrop() {
    if (zhongliBlockedCols.length === 0 && zhongliReblockRemaining <= 0) return;
    zhongliBlockedCols = [];
    removeZhongliBlockOverlay();
    if (zhongliReblockRemaining <= 0) {
        // 全サイクル終了 → 完全解除
        zhongliCasterSide = null;
    }
    // reblockRemaining > 0 なら次の自分ターン開始時に zhongliPreTurnCheck が再封鎖する
}

// ドゥリン：ターン開始時の自動破壊（awaitが必要なため async）
async function durinPreTurnEffect(side) {
    if (!durinAutoDeletePending || durinCasterSide !== side) return;
    durinAutoDeletePending = false;
    durinCasterSide = null;
    // 2026-10-30: 2回目も相手の石だけを1個
    const enemyColor = side === 'player' ? CPU_COLOR : PLAYER_COLOR;
    const allKeys = Object.keys(stones).filter((k) => stones[k] === enemyColor);
    const toDelete = getRandomElements(allKeys, Math.min(1, allKeys.length));
    if (toDelete.length === 0) return;
    await highlightStonesLocal(toDelete, 450);
    await deleteStonesLocal(toDelete);
    await animateGravitySmoothLocal(toDelete);
}

function applyGravityLocal(deletedKeys) {
    const affectedCols = new Set(deletedKeys.map(k => k.split('_')[0]));
    trackBombOnGravity(affectedCols);
    for (const col of affectedCols) {
        const colStones = [];
        for (let r = rows - 1; r >= 0; r--) {
            const key = `${col}_${r}`;
            if (stones[key]) {
                colStones.push(stones[key]);
                delete stones[key];
            }
        }
        for (let i = 0; i < colStones.length; i++) {
            stones[`${col}_${rows - 1 - i}`] = colStones[i];
        }
    }
}

function animateGravitySmoothLocal(deletedKeys) {
    return new Promise(resolve => {
        const affectedCols = new Set(deletedKeys.map(k => k.split('_')[0]));
        trackBombOnGravity(affectedCols);
        const movingStones = [];

        for (const col of affectedCols) {
            const colEntries = [];
            for (let r = rows - 1; r >= 0; r--) {
                const key = `${col}_${r}`;
                if (stones[key]) {
                    colEntries.push({ r, color: stones[key] });
                    delete stones[key];
                }
            }
            for (let i = 0; i < colEntries.length; i++) {
                const targetRow = rows - 1 - i;
                const fromRow = colEntries[i].r;
                if (fromRow !== targetRow) {
                    movingStones.push({
                        col: parseInt(col),
                        color: colEntries[i].color,
                        currentY: fromRow * cellSize,
                        targetY: targetRow * cellSize,
                    });
                } else {
                    stones[`${col}_${fromRow}`] = colEntries[i].color;
                }
            }
        }

        if (movingStones.length === 0) { drawBoard(); resolve(); return; }

        const interval = setInterval(() => {
            for (const s of movingStones) {
                if (s.currentY < s.targetY) s.currentY = Math.min(s.currentY + 10, s.targetY);
            }
            drawBoard();
            for (const s of movingStones) drawPiece(s.col, s.currentY, s.color);

            if (movingStones.every(s => s.currentY >= s.targetY)) {
                clearInterval(interval);
                for (const s of movingStones) {
                    stones[`${s.col}_${s.targetY / cellSize}`] = s.color;
                }
                drawBoard();
                resolve();
            }
        }, 10);
    });
}

//------------------------------------------------------------------------------------------------
// 必殺技：実行本体（9キャラ分。アベンチュリンのみソロ専用の代替効果）

function abilityAvailable(side) {
    const chara = side === 'player' ? playerChara : cpuChara;
    const charge = side === 'player' ? playerCharge : cpuCharge;
    const ultCount = side === 'player' ? playerUltCount : cpuUltCount;
    if (!chara) return false;
    if (charge < 150) return false;
    if (turnCount < chara.AbilityUseTurn) return false;
    // 「思考時間を減らす」系(旧アベンチュリン)は5回まで。アベンチュリンは2026-10-21にダイスロールになったので種類で判定
    if (chara.process === 'ult_downThinkingTime' && ultCount >= ABEN_MAX_USES) return false;
    if (chara.charaID === '005' && changeStone > 0) return false; // 花火：色反転が有効な間は再使用不可
    return true;
}

async function executeAbility(side, charaID) {
    // 新しい必殺技(2026-10-21)はキャラIDではなく技の種類で動かす(まだどのキャラにも付いていない)
    const proc = characterData.find((c) => c.charaID === charaID)?.process;
    if (proc === 'ult_gravityFlip') { await soloGravityFlip(); return; }
    if (proc === 'ult_bomb') { await soloStartBomb(side); return; }
    if (proc === 'ult_flipTouch') { flipTouchPendingSide = side; return; }
    if (proc === 'ult_maxColumnWipe') { await soloMaxColumnWipe(side); return; }
    if (proc === 'ult_maxRowWipe') { await soloMaxRowWipe(side); return; }
    if (proc === 'ult_columnSwap') { await soloColumnSwap(); return; }
    switch (charaID) {
        case '001': // 放浪者：ランダム4列、上から2個
            await deleteStonesLocal(getStonesToDeleteLocal(getRandomTopStonesLocal(4), 2));
            break;
        case '002': // シトラリ：ランダム3列、上から1個
            await deleteStonesLocal(getStonesToDeleteLocal(getRandomTopStonesLocal(3), 1));
            break;
        case '003': // アルハイゼン(2026-10-25〜)：中央3列のうち相手の石が多い2列を全消し
        case '007': { // キャストリス(2026-10-25〜)：外側4列のうち相手の石が多い3列を全消し＋壊れた自分の石1個につきチャージ回復
            const picked = soloTargetColumns(charaID, side);
            const keys = Object.keys(stones).filter((k) => picked.includes(Number(k.split('_')[0])));
            if (keys.length === 0) break;
            const myColor = side === 'player' ? PLAYER_COLOR : CPU_COLOR;
            const ownLost = keys.filter((k) => stones[k] === myColor).length;
            await highlightStonesLocal(keys, 450);
            await deleteStonesLocal(keys);
            if (charaID === '007' && ownLost > 0) {
                if (side === 'player') playerCharge = Math.min(200, playerCharge + ownLost * CASTORICE_REFUND);
                else cpuCharge = Math.min(200, cpuCharge + ownLost * CASTORICE_REFUND);
                updateGaugeUI();
            }
            break;
        }
        case '004': // ナヴィア：全列の上から3段を消す
            await deleteStonesLocal(getTopRowsAllColumnsLocal());
            break;
        case '005': // 花火：色反転（このターン+次の相手ターン）
            changeStone = changeStone === 0 ? 2 : 3;
            break;
        case '006': { // マダム・ヘルタ：ランダム1列を全消し
            await deleteStonesLocal(getStonesToDeleteLocal(getRandomTopStonesLocal(1), 6));
            break;
        }
        case '017': // アベンチュリン：ダイスロール(2026-10-21。対人戦と同じ。ID 008→017)
            await soloDiceRoll(side);
            break;
        case 'downThinkingTime': { // 旧アベンチュリンの効果(今は使っていない。別キャラで使う時用に残してある)
            const isBakatare = getCpuDifficulty() === 'bakatare';
            if (isBakatare && side === 'player') {
                // PvP同様: 相手(CPU)の1ターン持ち時間上限を恒久削減 → 次ターン以降に反映
                soloCpuTimeLimit = Math.max(0, soloCpuTimeLimit - 19);
            } else if (isBakatare && side === 'cpu') {
                soloPlayerTimeLimit = Math.max(0, soloPlayerTimeLimit - 19);
            } else if (side === 'player') {
                cpuCharge = Math.max(0, cpuCharge - ABEN_CHARGE_PENALTY);
            } else {
                playerCharge = Math.max(0, playerCharge - ABEN_CHARGE_PENALTY);
            }
            break;
        }
        case '009': { // ホタル：ランダムな空き列に自分の石を1個追加投下（ターンは消費しない）
            const validCols = getValidColumns();
            if (validCols.length > 0) {
                const col = validCols[Math.floor(Math.random() * validCols.length)];
                const role = side === 'player' ? PLAYER_COLOR : CPU_COLOR;
                await dropAt(col, applyColorSwap(role));
                turnCount++; // 対人戦と同じく、追加投下も1ターンと数える(必殺技の「○ターン目から」に影響、2026-10-21)
            }
            break;
        }
        case '011': { // ローエン：下から2段目（row 4）の相手の石を全て破壊(2026-10-22〜。対人戦と同じ)
            const enemyL = side === 'player' ? CPU_COLOR : PLAYER_COLOR;
            const keysToDelete = Object.keys(stones).filter(k => k.endsWith('_4') && stones[k] === enemyL);
            if (keysToDelete.length > 0) {
                await highlightStonesLocal(keysToDelete, 450);
                await deleteStonesLocal(keysToDelete);
                await animateGravitySmoothLocal(keysToDelete);
            }
            break;
        }
        case '012': { // 鍾離：相手だけランダム2列を封鎖（3ターン繰り返し）
            const validColsZ = getValidColumns();
            const picked = getRandomElements(validColsZ, Math.min(2, validColsZ.length));
            zhongliBlockedCols = picked;
            zhongliReblockRemaining = 2; // 初期封鎖後さらに2回再封鎖 = 合計3ターン
            zhongliCasterSide = side;
            showZhongliBlockOverlay();
            await wait(600);
            break;
        }
        case '013': { // サフェル：相手の能力をコピー
            const opponentChara = side === 'player' ? cpuChara : playerChara;
            if (!opponentChara || opponentChara.charaID === '013') break; // 不発
            await executeAbility(side, opponentChara.charaID);
            break;
        }
        case '014': { // ドゥリン：今すぐ相手の石を1個破壊＋次の自分ターンにも相手の石を1個破壊(2026-10-30)
            const enemyColorD = side === 'player' ? CPU_COLOR : PLAYER_COLOR;
            const allKeysD = Object.keys(stones).filter((k) => stones[k] === enemyColorD);
            const toDeleteD = getRandomElements(allKeysD, Math.min(1, allKeysD.length));
            if (toDeleteD.length > 0) {
                await highlightStonesLocal(toDeleteD, 450);
                await deleteStonesLocal(toDeleteD);
                await animateGravitySmoothLocal(toDeleteD);
            }
            durinAutoDeletePending = true;
            durinCasterSide = side;
            break;
        }
        case '015': { // ケリュドラ：次の相手ターンに追加投下
            cerluaActive = true;
            cerluaCasterSide = side;
            await wait(400);
            break;
        }
        case '016': { // 銀狼LV.999：自分の勝利数+1（3勝で即試合終了）
            if (side === 'player') {
                playerRoundWins++;
            } else {
                cpuRoundWins++;
            }
            updateWinIndicators();

            if (playerRoundWins >= 3 || cpuRoundWins >= 3) {
                gameOver = true;
                updateSpecialMoveButtonVisibility();
                if (side === 'player' && currentUid) {
                    try {
                        const newlyUnlocked = await recordSoloWin(currentUid, getCpuDifficulty(), playerChara?.charaID, { countRecord: !CHALLENGE });
                        newlyUnlocked.forEach((id) => {
                            showAchievementToast(id);
                            const unlocked = characterData.find(c => c.requiredAchievementId === id);
                            if (unlocked) showCharacterUnlockModal(unlocked);
                        });
                    } catch (e) {
                        console.error("[Achievement] ソロ勝利の記録に失敗:", e);
                    }
                }
                await showFinalResult(side === 'player' ? 'win' : 'lose');
            } else {
                // 3勝未満：盤面を維持してスコア演出のみ。ターン切り替えはuseAbility呼び出し元が担う
                await showRoundResult(side === 'player' ? 'win' : 'lose');
            }
            break;
        }
        case '010': { // ルアン・メェイ：相手3個変換→自分6個破壊(重力あり)
            // 花火の色反転は「打つ石」だけに効くので、ここは本来の色を使う(対人戦と同じ、2026-10-21)
            const myColor = side === 'player' ? PLAYER_COLOR : CPU_COLOR;
            const opponentColor = side === 'player' ? CPU_COLOR : PLAYER_COLOR;

            // Phase 1: 相手の石をランダムに3個選んで自分の色に変換
            const opponentKeys = Object.keys(stones).filter(k => stones[k] === opponentColor);
            const keysToConvert = getRandomElements(opponentKeys, Math.min(3, opponentKeys.length));
            if (keysToConvert.length > 0) {
                await highlightStonesLocal(keysToConvert, 450);
                for (const key of keysToConvert) {
                    stones[key] = myColor;
                }
                drawBoard();
            }

            if (checkWinLocal()) return; // 変換で勝利確定なら Phase2 をスキップ

            await wait(1000);

            // Phase 2: 自分の石をランダムに6個選んで破壊（重力落下あり）
            const myKeys = Object.keys(stones).filter(k => stones[k] === myColor);
            const keysToDelete = getRandomElements(myKeys, Math.min(6, myKeys.length));
            if (keysToDelete.length > 0) {
                await deleteStonesLocal(keysToDelete);
                await animateGravitySmoothLocal(keysToDelete);
            }
            break;
        }
    }
}

async function useAbility(side) {
    const chara = side === 'player' ? playerChara : cpuChara;
    if (!chara || abilityInProgress) return;
    abilityInProgress = true;

    if (side === 'player') {
        playerCharge -= 150;
        playerUltCount++;
    } else {
        cpuCharge -= 150;
        cpuUltCount++;
    }
    updateGaugeUI();

    AbilityStandby.currentTime = 0;
    AbilityStandby.play().catch(() => {});

    // ult音声を再生
    const ultAudio = side === 'player' ? playerUltAudio : cpuUltAudio;
    if (ultAudio) {
        ultAudio.currentTime = 0;
        ultAudio.play().catch(() => {});
    }

    try {
        await showCutIn(chara);
        await executeAbility(side, chara.charaID);
    } finally {
        // ★abilityInProgressをfalseにしてから再描画する（updateGaugeUI内のボタン表示/盤面操作可否判定が
        //   正しい最終状態を見られるようにするため。順序を間違えると必殺技後に盤面が操作不能のまま固まる）
        abilityInProgress = false;
        updateGaugeUI();
    }
}

// 確認用(自分のPCで開いた時だけ): ブラウザのコンソールから必殺技を直接試せる。公開サイトでは無効
if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    window.__soloDebug = {
        useAbility, executeAbility,
        get stones() { return stones; }, set stones(v) { stones = v; drawBoard(); },
        get bomb() { return soloBomb; }, get flipTouch() { return flipTouchPendingSide; },
        setCharge(v) { playerCharge = v; cpuCharge = v; updateGaugeUI(); },
        bombPreTurnEffect, applySoloFlipTouch, dropAt, checkGameEnd, deleteStonesLocal, animateGravitySmoothLocal, swapColumnsIn, soloGravityFlip,
        cpuShouldGravityFlip, cpuShouldBomb, cpuShouldFlipTouch, PLAYER_COLOR: () => PLAYER_COLOR, CPU_COLOR: () => CPU_COLOR,
    };
}

//------------------------------------------------------------------------------------------------
// 新しい必殺技(2026-10-21): 重力反転・爆弾・反転の一手。効果は対人戦(gameLogic.js)と同じ
async function soloGravityFlip() {
    const { stones: flipped, moved } = gravityFlip(stones, rows, cols);
    await playGravityFlipAnimation({
        canvas, stones, rows, cols, cellSize,
        drawPieces: (pieces) => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
                ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
                ctx.fillRect(c * cellSize, r * cellSize, cellSize, cellSize);
                ctx.strokeStyle = '#fff';
                ctx.strokeRect(c * cellSize, r * cellSize, cellSize, cellSize);
            }
            for (const p of pieces) drawPiece(p.c, p.y, p.value);
        },
    });
    stones = flipped;
    if (soloBomb) soloBomb.key = moved[soloBomb.key] || soloBomb.key;
    drawBoard();
}

async function soloStartBomb(side) {
    const oppColor = side === 'player' ? CPU_COLOR : PLAYER_COLOR;
    // 2026-10-30: 一番多く相手の石を巻き込める石を爆弾にする(同点はランダム)
    const target = getRandomElements(bestBombTargets(stones, rows, cols, oppColor), 1)[0];
    if (!target) return;
    await highlightStonesLocal([target], 450);
    // 爆弾は同時に1つだけ(前の爆弾が残っていたら、そちらは消える)
    soloBomb = { key: target, turnsLeft: BOMB_TURNS, casterSide: side, pendingShift: 0 };
    drawBoard();
}

// 爆弾: 両者の番の開始時に残りターン数を1減らし、0で爆発(周り8マスと爆弾自身を壊して重力で落とす)。
// 4ターンなら 相手→自分→相手→自分 の順に減り、0になるのは使った人の番の開始時
async function bombPreTurnEffect(side) {
    if (!soloBomb) return;
    soloBomb.turnsLeft--;
    if (soloBomb.turnsLeft > 0) { drawBoard(); return; }
    const blast = bombBlastKeys(soloBomb.key, rows, cols).filter((k) => stones[k]);
    soloBomb = null;
    if (blast.length === 0) { drawBoard(); return; }
    await highlightStonesLocal(blast, 450);
    await deleteStonesLocal(blast);
    await animateGravitySmoothLocal(blast);
}

// 反転の一手: 置いた石の左右の色を反転し、置いた石自身も相手の色にする
async function applySoloFlipTouch(side, column) {
    if (flipTouchPendingSide !== side) return;
    flipTouchPendingSide = null;
    const row = getDropRow(column) + 1; // 今置いた石の行
    if (row < 0 || row >= rows || !stones[`${column}_${row}`]) return;
    const keys = flipTouchNeighbors(column, row, rows, cols).filter((k) => stones[k]);
    await highlightStonesLocal([...keys, `${column}_${row}`], 350);
    for (const k of keys) stones[k] = otherColor(stones[k]);
    stones[`${column}_${row}`] = otherColor(stones[`${column}_${row}`]);
    drawBoard();
}

// --- CPUの使いどころ ---
// 盤面 sim で、color が次の1手で4つ並べられるか
function immediateThreatIn(sim, color) {
    for (let c = 0; c < cols; c++) {
        let r = rows - 1;
        while (r >= 0 && sim[`${c}_${r}`]) r--;
        if (r < 0) continue;
        const s2 = { ...sim, [`${c}_${r}`]: color };
        if (hasLineOfColor(sharedBoardFromStones(s2, rows, cols), color)) return true;
    }
    return false;
}
// 重力反転: 反転でCPUだけ並ぶなら使う。相手が並ぶ・反転後に相手がすぐ並べるなら使わない。
// それ以外は、相手の即詰めを反転で消せる時か、反転後にCPUが次の1手で並べる時に使う
// (2026-11-03: 以前は後者で使わなかったため、ゲージがたまっても出番がほとんどなかった)
function cpuShouldGravityFlip() {
    const sim = gravityFlip(stones, rows, cols).stones;
    const board = sharedBoardFromStones(sim, rows, cols);
    if (hasLineOfColor(board, PLAYER_COLOR)) return false;
    if (hasLineOfColor(board, CPU_COLOR)) return true;
    if (immediateThreatIn(sim, PLAYER_COLOR)) return false;
    return hasImmediateThreat(PLAYER_COLOR) || immediateThreatIn(sim, CPU_COLOR);
}
// 爆弾: 爆弾にする石で「壊れる相手の石 − 壊れる自分の石」が3以上になるなら使う
function cpuShouldBomb() {
    return bestBombValue(stones, rows, cols, PLAYER_COLOR) >= 3;
}
// 反転の一手: 反転した結果CPUだけが並ぶ列があれば、その列に置く前提で使う
function cpuShouldFlipTouch() {
    flipTouchCol = -1;
    const dropColor = applyColorSwap(CPU_COLOR);
    for (const c of getValidColumns()) {
        const r = getDropRow(c);
        const sim = { ...stones, [`${c}_${r}`]: dropColor };
        for (const k of flipTouchNeighbors(c, r, rows, cols)) if (sim[k]) sim[k] = otherColor(sim[k]);
        sim[`${c}_${r}`] = otherColor(sim[`${c}_${r}`]);
        const board = sharedBoardFromStones(sim, rows, cols);
        if (hasLineOfColor(board, CPU_COLOR) && !hasLineOfColor(board, PLAYER_COLOR)) { flipTouchCol = c; return true; }
    }
    return false;
}

//------------------------------------------------------------------------------------------------
// 魈：列の入れ替え(2026-10-21)
function columnKeyLocal(st, c) {
    let k = '';
    for (let r = 0; r < rows; r++) k += st[`${c}_${r}`] || '-';
    return k;
}
// 中身が違う2列の組み合わせ(同じ中身どうしは入れ替えても変わらないので除く)
function columnSwapPairsLocal(st = stones) {
    const pairs = [];
    for (let a = 0; a < cols; a++) for (let b = a + 1; b < cols; b++) {
        if (columnKeyLocal(st, a) !== columnKeyLocal(st, b)) pairs.push([a, b]);
    }
    return pairs;
}
// アルハイゼン・キャストリス(2026-10-25): 消す列(相手の石が多い順)。side は技を使う側
function soloTargetColumns(charaID, side) {
    const enemy = side === 'player' ? CPU_COLOR : PLAYER_COLOR;
    const [cands, k] = charaID === '003' ? [ALHAITHAM_COLS, 2] : [CASTORICE_COLS, 3];
    return pickTopEnemyColumns((c, r) => stones[`${c}_${r}`] || null, rows, cands, k, enemy);
}
// 魈(2026-10-22): 相手の石が一番多い列を丸ごと破壊
async function soloMaxColumnWipe(side) {
    const enemy = side === 'player' ? CPU_COLOR : PLAYER_COLOR;
    const col = pickMaxEnemyColumn((c, r) => stones[`${c}_${r}`] || null, rows, cols, enemy);
    if (col < 0) return;
    const keys = Object.keys(stones).filter((k) => Number(k.split('_')[0]) === col);
    await highlightStonesLocal(keys, 450);
    await deleteStonesLocal(keys);
}
// マダム・ヘルタ(2026-10-22): 相手の石が一番多い横1段を破壊し、上の石を重力で落とす
async function soloMaxRowWipe(side) {
    const enemy = side === 'player' ? CPU_COLOR : PLAYER_COLOR;
    const row = pickMaxEnemyRow((c, r) => stones[`${c}_${r}`] || null, rows, cols, enemy);
    if (row < 0) return;
    const keys = Object.keys(stones).filter((k) => Number(k.split('_')[1]) === row);
    await highlightStonesLocal(keys, 450);
    await deleteStonesLocal(keys);
    await animateGravitySmoothLocal(keys);
}
// 列の入れ替え(旧・魈の技。別キャラ用に残してある)
async function soloColumnSwap() {
    const pair = pickColumnSwapPairLocal();
    if (!pair) return;
    const [a, b] = pair;
    const keys = Object.keys(stones).filter((k) => [a, b].includes(Number(k.split('_')[0])));
    await highlightStonesLocal(keys, 450);
    swapColumnsIn(stones, a, b);
    drawBoard();
}
function pickColumnSwapPairLocal() {
    const pairs = columnSwapPairsLocal();
    return pairs.length ? pairs[Math.floor(Math.random() * pairs.length)] : null;
}
function swapColumnsIn(st, a, b) {
    if (st === stones && soloBomb) {
        const [bc, br] = soloBomb.key.split('_').map(Number);
        if (bc === a) soloBomb.key = `${b}_${br}`;
        else if (bc === b) soloBomb.key = `${a}_${br}`;
    }
    for (let r = 0; r < rows; r++) {
        const ka = `${a}_${r}`, kb = `${b}_${r}`;
        const va = st[ka], vb = st[kb];
        delete st[ka]; delete st[kb];
        if (vb) st[ka] = vb;
        if (va) st[kb] = va;
    }
}
// CPUの判断用: 全部の組み合わせを試して、CPUだけが並ぶ数・相手が並ぶ数を数える
function columnSwapOutcomes() {
    let cpuOnly = 0, playerAny = 0;
    for (const [a, b] of columnSwapPairsLocal()) {
        const sim = { ...stones };
        swapColumnsIn(sim, a, b);
        const board = sharedBoardFromStones(sim, rows, cols);
        const p = hasLineOfColor(board, PLAYER_COLOR);
        if (p) playerAny++;
        else if (hasLineOfColor(board, CPU_COLOR)) cpuOnly++;
    }
    return { cpuOnly, playerAny };
}

//------------------------------------------------------------------------------------------------
// アベンチュリン：ダイスロール(2026-10-21)。効果は対人戦(gameLogic.js の applyDiceEffect)と同じ。
// 効果の色は花火の色反転に関係なく本来の色。5 の追加投下だけはホタルと同じく「打つ石」なので色反転の影響を受ける
async function soloDiceRoll(side) {
    const n = 1 + Math.floor(Math.random() * 6);
    await playDiceRoll(document.getElementById('boardWrap'), n);
    const myColor = side === 'player' ? PLAYER_COLOR : CPU_COLOR;
    const oppColor = side === 'player' ? CPU_COLOR : PLAYER_COLOR;
    const keysOf = (color) => Object.keys(stones).filter((k) => stones[k] === color);
    const destroy = async (keys) => {
        if (keys.length === 0) return;
        await highlightStonesLocal(keys, 450);
        await deleteStonesLocal(keys);
        await animateGravitySmoothLocal(keys);
    };
    const addCharge = (who, v) => {
        if (who === 'player') playerCharge = Math.min(200, playerCharge + v);
        else cpuCharge = Math.min(200, cpuCharge + v);
    };
    const other = side === 'player' ? 'cpu' : 'player';
    switch (n) {
        case 1: await destroy(getRandomElements(keysOf(myColor), 2)); break;
        case 2: addCharge(other, 50); break;
        case 3: await destroy(getRandomElements(keysOf(oppColor), 1)); break;
        case 4: {
            const keys = getRandomElements(keysOf(oppColor), 1);
            if (keys.length > 0) {
                await highlightStonesLocal(keys, 450);
                for (const key of keys) stones[key] = myColor;
                drawBoard();
            }
            break;
        }
        case 5: {
            const col = randomValidColumn();
            if (col >= 0) {
                await dropAt(col, applyColorSwap(myColor));
                turnCount++; // ホタルと同じく追加投下も1ターンと数える
            }
            addCharge(side, 50);
            break;
        }
        case 6: await destroy(getRandomElements(keysOf(oppColor), 3)); break;
    }
    updateGaugeUI();
}

//------------------------------------------------------------------------------------------------
// カットイン演出（必殺技演出と統一）

function showCutIn(chara) {
    return new Promise(resolve => {
        const cutinImage = document.getElementById('cutin-image');
        const cutinContainer = document.getElementById('cutin-container');
        const centerPanel = document.getElementById('centerPanel');

        cutinImage.src = chara.AbilityCutImage;
        cutinImage.onload = () => {
            cutinContainer.style.display = 'block';
            const parentWidth = centerPanel.offsetWidth;
            cutinImage.classList.remove('ult-cutin-glow');
            cutinImage.style.transition = 'none';
            cutinImage.style.right = `-${parentWidth}px`;
            cutinImage.style.opacity = '0';
            cutinImage.style.transform = 'scale(1.3) rotate(-3deg)';

            setTimeout(() => {
                fxFlash('rgba(255, 60, 20, 0.55)', 250);
                fxShake(centerPanel, 16, 500);

                cutinImage.style.transition =
                    'right 0.6s cubic-bezier(0.17, 0.84, 0.44, 1), opacity 0.4s ease-out, transform 0.6s cubic-bezier(0.34, 1.56, 0.64, 1)';
                cutinImage.style.right = '0';
                cutinImage.style.opacity = '1';
                cutinImage.style.transform = 'scale(1) rotate(0deg)';
                cutinImage.classList.add('ult-cutin-glow');
            }, 50);

            setTimeout(() => {
                cutinImage.classList.remove('ult-cutin-glow');
                cutinImage.style.transition = 'right 1s ease-in-out, opacity 1s ease-in-out, transform 1s ease-in-out';
                cutinImage.style.right = `-${parentWidth}px`;
                cutinImage.style.opacity = '0';
                cutinImage.style.transform = 'scale(1.1)';

                setTimeout(() => {
                    cutinContainer.style.display = 'none';
                    cutinImage.style.transform = '';
                    resolve();
                }, 1000);
            }, 1800);
        };
    });
}

//------------------------------------------------------------------------------------------------
// 描画

function drawBoard() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
            ctx.fillRect(c * cellSize, r * cellSize, cellSize, cellSize);
            ctx.strokeStyle = '#fff';
            ctx.strokeRect(c * cellSize, r * cellSize, cellSize, cellSize);

            const key = `${c}_${r}`;
            if (stones[key] && key !== droppingKey) {
                drawPiece(c, r * cellSize, stones[key]);
                if (soloBomb && soloBomb.key === key) drawBombMarker(ctx, c, r, cellSize, soloBomb.turnsLeft);
            }
        }
    }
}

function drawPiece(column, y, role) {
    _drawPiece(ctx, column, y, getDisplayColor(role), cellSize, role === PLAYER_COLOR ? MY_STONE_SKIN : null, getDisplayColor(CPU_COLOR));
}

function animateStoneDrop(column, row, role) {
    return new Promise(resolve => {
        let currentY = 0;
        const targetY = row * cellSize;
        droppingKey = `${column}_${row}`;

        const interval = setInterval(() => {
            if (currentY < targetY) {
                currentY += 10;
                drawBoard();
                drawPiece(column, Math.min(currentY, targetY), role);
            } else {
                clearInterval(interval);
                droppingKey = null;
                drawBoard();
                if (MY_DROP_FX && role === PLAYER_COLOR) playDropFx(MY_DROP_FX, column, row, MY_STONE_SKIN?.color || getDisplayColor(role));
                resolve();
            }
        }, 10);
    });
}

// 花火の色反転が有効な間、実際に置かれる色を反転させる（勝敗判定もこの色で行う＝gameLogic.jsと同じ仕様）
function applyColorSwap(role) {
    if (changeStone > 0) return role === 'red' ? 'yellow' : 'red';
    return role;
}

function dispTopStone() {
    const topCtx = topCanvas.getContext('2d');
    topCtx.clearRect(0, 0, topCanvas.width, topCanvas.height);
    if (gameOver || turn !== 'player') return;

    const centerY = topCanvas.height / 2;
    const color = getDisplayColor(applyColorSwap(PLAYER_COLOR));

    _drawStoneAt(topCtx, nowCol * cellSize + cellSize / 2, centerY, (cellSize / 2) - 5, color,
        applyColorSwap(PLAYER_COLOR) === PLAYER_COLOR ? MY_STONE_SKIN : null, getDisplayColor(CPU_COLOR));

    highlightColumn(nowCol); // マウスが止まっていてもターン開始時にハイライトを復元
}

function highlightColumn(col) {
    const boardWrap = document.getElementById('boardWrap');
    const wrapRect = boardWrap.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();

    if (highlightedColumn) highlightedColumn.remove();
    if (gameOver || turn !== 'player') return;

    highlightedColumn = document.createElement('div');
    highlightedColumn.classList.add('column', 'selected');

    const colWidth = wrapRect.width / cols;
    highlightedColumn.style.position = 'fixed';
    highlightedColumn.style.width = `${colWidth}px`;
    highlightedColumn.style.height = `${canvasRect.height}px`;
    highlightedColumn.style.left = `${wrapRect.left + col * colWidth}px`;
    highlightedColumn.style.top = `${canvasRect.top}px`;
    highlightedColumn.style.pointerEvents = 'none';
    highlightedColumn.style.backgroundColor = 'rgba(0, 255, 0, 0.2)';
    highlightedColumn.style.setProperty('--shadow-color', 'rgba(0, 255, 0, 0.6)');

    document.body.appendChild(highlightedColumn);
}

async function highlightWinningCells(positions) {
    const canvasRect = canvas.getBoundingClientRect();
    const cellW = canvasRect.width / cols;
    const cellH = canvasRect.height / rows;

    const cells = positions.map(([r, c]) => {
        const cell = document.createElement('div');
        cell.classList.add('cell', 'selected');
        cell.style.position = 'fixed';
        cell.style.width = `${cellW}px`;
        cell.style.height = `${cellH}px`;
        cell.style.left = `${canvasRect.left + c * cellW}px`;
        cell.style.top = `${canvasRect.top + r * cellH}px`;
        cell.style.pointerEvents = 'none';
        document.body.appendChild(cell);
        return cell;
    });

    await wait(1200);
    cells.forEach(cell => cell.remove());
}

//------------------------------------------------------------------------------------------------
// チャージゲージ・必殺技ボタン表示

function updateGaugeUI() {
    document.getElementById('chargeGageNow_1').innerText = playerCharge;
    const g1 = document.getElementById('playerGauge1');
    g1.style.height = Math.min((playerCharge / 200) * 100, 100) + '%';
    g1.style.backgroundColor = playerCharge >= 150 ? '#f00' : playerCharge >= 75 ? '#ffbb00' : '#1eff00';

    document.getElementById('chargeGageNow_2').innerText = cpuCharge;
    const g2 = document.getElementById('playerGauge2');
    g2.style.height = Math.min((cpuCharge / 200) * 100, 100) + '%';
    g2.style.backgroundColor = cpuCharge >= 150 ? '#f00' : cpuCharge >= 75 ? '#ffbb00' : '#1eff00';

    // CT150以上でキャラアイコンを強調表示
    const thumb1 = document.getElementById('thumbnailContainerP1');
    if (thumb1) thumb1.classList.toggle('ult-ready', playerCharge >= 150);
    const thumb2 = document.getElementById('thumbnailContainerP2');
    if (thumb2) thumb2.classList.toggle('ult-ready', cpuCharge >= 150);

    updateSpecialMoveButtonVisibility();
}

// 連打対策：「今、盤面をクリックしてよい状態か」を一箇所で管理する。
// JS変数のロック（playerMoveInProgress等）だけでは、ロック中に発生したクリックイベント自体は
// ブラウザにキューイングされてしまい、ロック解除後（次のターン・次のラウンド）に
// 古いクリックが連続消化されて「気付いたら3連勝していた」という事態が起きる。
// pointer-events:none にしてクリックイベントの発生自体を止めることで、これを防ぐ。
function setBoardInteractive(enabled) {
    canvas.style.pointerEvents = enabled ? 'auto' : 'none';
    topCanvas.style.pointerEvents = enabled ? 'auto' : 'none';
}

function updateSpecialMoveButtonVisibility() {
    const myTurnReady = turn === 'player' && !gameOver && !abilityInProgress && !playerMoveInProgress;
    setBoardInteractive(myTurnReady);

    const img = document.querySelector('#thumbnailContainerP1 img');
    if (!img) return;

    if (myTurnReady && abilityAvailable('player')) {
        img.classList.add('ult-effect'); // 虹色：チャージ準備完了の合図
    } else {
        // 条件を満たさなくなったら即座にボタンを隠してエフェクトもリセット
        img.classList.remove('ult-effect');
        img.classList.remove('glowing-effect');
        img.classList.remove('selected');
        document.getElementById('specialMoveButtonContainer').style.display = 'none';
    }
}

//------------------------------------------------------------------------------------------------
// ターン進行

function showTurnLabel(text) {
    const turnLabel = document.getElementById('turnLabel');
    turnLabel.style.background = turn === 'player'
        ? 'linear-gradient(90deg, rgba(0, 153, 255, 0.8), rgba(100, 200, 255, 0.8))'
        : 'linear-gradient(90deg, rgba(255, 100, 0, 0.8), rgba(255, 180, 80, 0.8))';
    turnLabel.innerHTML = `${text}<br>${t('turnNum').replace('{n}', turnCount)}`;
    turnLabel.style.display = 'block';
    setTimeout(() => (turnLabel.style.opacity = 1), 10);
    setTimeout(() => (turnLabel.style.opacity = 0), 1000);
    setTimeout(() => (turnLabel.style.display = 'none'), 1500);
}

async function dropAt(column, role) {
    const row = getDropRow(column);
    if (row < 0) return false;
    stones[`${column}_${row}`] = role;
    moveSound.currentTime = 0;
    moveSound.play().catch(() => {});
    const attackAudio = role === PLAYER_COLOR ? playerAttackAudio : cpuAttackAudio;
    if (attackAudio) { attackAudio.currentTime = 0; attackAudio.play().catch(() => {}); }
    await animateStoneDrop(column, row, role);
    return true;
}

// BO3(3試合先取)。チャージ・必殺技使用回数はラウンドをまたいで持ち越す（通常マッチと同じ仕様）
function updateWinIndicators() {
    document.getElementById('player1_win').innerText = '◆'.repeat(playerRoundWins) + '◇'.repeat(3 - playerRoundWins);
    document.getElementById('player2_win').innerText = '◆'.repeat(cpuRoundWins) + '◇'.repeat(3 - cpuRoundWins);
}

async function checkGameEnd() {
    if (gameOver) return true; // 銀狼など盤外終了の場合
    // 両者が同時に4つ並んだ場合(必殺技などで起きる)は、対人戦と同じく両者に1ポイント。
    // 両者同時に3ポイントに達したら試合引き分け。次ラウンドの先攻はランダム(2026-10-21 対人戦に合わせた)
    const both = collectWinPositions(sharedBoardFromStones(stones, rows, cols));
    if (both[PLAYER_COLOR] && both[CPU_COLOR]) {
        gameOver = true;
        updateSpecialMoveButtonVisibility();
        await Promise.all([highlightWinningCells(both[PLAYER_COLOR]), highlightWinningCells(both[CPU_COLOR])]);
        playerRoundWins++; cpuRoundWins++;
        updateWinIndicators();
        if (playerRoundWins >= 3 && cpuRoundWins >= 3) {
            await showFinalResult('draw');
        } else if (playerRoundWins >= 3 || cpuRoundWins >= 3) {
            // 片方だけ3ポイント(もう片方は2以下) → 3ポイントの側の勝ち
            const playerWon = playerRoundWins >= 3;
            if (playerWon && currentUid) await recordSoloWinSafe();
            await showFinalResult(playerWon ? 'win' : 'lose');
        } else {
            startingSide = Math.random() < 0.5 ? 'player' : 'cpu';
            await showRoundResult('draw');
            await startNextRound();
        }
        return true;
    }
    const winResult = checkWinLocal();
    if (winResult) {
        gameOver = true;
        updateSpecialMoveButtonVisibility(); // 勝敗確定と同時に必殺技ボタンを即座に隠す
        await highlightWinningCells(winResult.positions);

        const winnerSide = winResult.color === PLAYER_COLOR ? 'player' : 'cpu';
        if (winnerSide === 'player') playerRoundWins++; else cpuRoundWins++;
        updateWinIndicators();

        if (playerRoundWins >= 3 || cpuRoundWins >= 3) {
            if (winnerSide === 'player' && currentUid) {
                try {
                    const newlyUnlocked = await recordSoloWin(currentUid, getCpuDifficulty(), playerChara?.charaID, { countRecord: !CHALLENGE });
                    newlyUnlocked.forEach((id) => {
                        showAchievementToast(id);
                        const unlocked = characterData.find(c => c.requiredAchievementId === id);
                        if (unlocked) showCharacterUnlockModal(unlocked);
                    });
                } catch (e) {
                    console.error("[Achievement] ソロ勝利の記録に失敗:", e);
                }
            }
            await showFinalResult(winnerSide === 'player' ? 'win' : 'lose');
        } else {
            startingSide = winnerSide === 'player' ? 'cpu' : 'player'; // 負けた側が次ラウンドの先攻
            await showRoundResult(winnerSide === 'player' ? 'win' : 'lose');
            await startNextRound();
        }
        return true;
    }
    if (isBoardFull()) {
        // 盤面が全部埋まったら、対人戦(handleFullBoard)と同じくランダムな縦1列を全部消して試合を続ける(2026-10-21。以前はラウンド引き分け)
        const keys = getStonesToDeleteLocal(getRandomTopStonesLocal(1), 6);
        await highlightStonesLocal(keys, 450);
        await deleteStonesLocal(keys);
    }
    return false;
}

async function recordSoloWinSafe() {
    try {
        const newlyUnlocked = await recordSoloWin(currentUid, getCpuDifficulty(), playerChara?.charaID, { countRecord: !CHALLENGE });
        newlyUnlocked.forEach((id) => {
            showAchievementToast(id);
            const unlocked = characterData.find(c => c.requiredAchievementId === id);
            if (unlocked) showCharacterUnlockModal(unlocked);
        });
    } catch (e) {
        console.error("[Achievement] ソロ勝利の記録に失敗:", e);
    }
}

// ラウンド結果（BO3未決着時）：短く表示して次ラウンドへ自動的に進む
async function showRoundResult(result) {
    const winLabel = document.getElementById('winLabel');
    const burstX = window.innerWidth / 2;
    const burstY = window.innerHeight / 2;
    const score = `${playerRoundWins} - ${cpuRoundWins}`;

    if (result === 'win') {
        winLabel.innerHTML = `${t('winLabelWin')}<br>${score}`;
        fxFlash('rgba(255, 215, 0, 0.4)', 250);
        fxParticles(burstX, burstY, ['#ffd700', '#ff7a00', '#fff6cc', '#5cff5c', '#5cc8ff'], 26);
    } else if (result === 'lose') {
        winLabel.innerHTML = `${t('winLabelLose')}<br>${score}`;
        fxFlash('rgba(180, 0, 0, 0.45)', 220);
        fxShake(document.getElementById('centerPanel'), 14, 400);
    } else {
        winLabel.innerHTML = `${t('winLabelDraw')}<br>${score}`;
        fxFlash('rgba(200, 200, 200, 0.3)', 200);
    }

    winLabel.classList.remove('label-pop');
    winLabel.style.display = 'block';
    winLabel.style.opacity = 0;
    setTimeout(() => {
        winLabel.style.opacity = 1;
        winLabel.classList.add('label-pop');
    }, 10);

    await wait(2200);
    winLabel.style.opacity = 0;
    await wait(500);
    winLabel.style.display = 'none';
}

// 最終結果（BO3決着時）：もう一度/ロビーに戻るボタンを表示する
async function showFinalResult(result) {
    const winLabel = document.getElementById('winLabel');
    const burstX = window.innerWidth / 2;
    const burstY = window.innerHeight / 2;
    const score = `${playerRoundWins} - ${cpuRoundWins}`;

    // 戦績(2026-11-03): 勝ちは recordSoloWin で記録済み。負け・引き分けだけここで1回書き込む(挑戦シリーズの試合は別に数える)
    // 必殺技の数(ミッション用、2026-11-30)は負け・引き分けなら同じ書き込みに入れ、それ以外は別に1回書く(使っていなければ書かない)
    if (!CHALLENGE && currentUid && result !== 'win') {
        recordSoloResult(currentUid, getCpuDifficulty(), playerChara?.charaID, result, playerUltCount)
            .catch((e) => console.error('[solo] 戦績の記録に失敗:', e));
    } else if (currentUid && playerUltCount > 0) {
        recordSoloUlts(currentUid, getCpuDifficulty(), playerUltCount)
            .catch((e) => console.error('[solo] 必殺技の数の記録に失敗:', e));
    }

    if (result === 'win') {
        winLabel.innerHTML = `${t('winLabelWin')}<br>${score}`;
        fxFlash('rgba(255, 215, 0, 0.4)', 250);
        fxParticles(burstX, burstY, ['#ffd700', '#ff7a00', '#fff6cc', '#5cff5c', '#5cc8ff'], 26);
    } else if (result === 'draw') {
        winLabel.innerHTML = `${t('winLabelDraw')}<br>${score}`;
        fxFlash('rgba(200, 200, 200, 0.3)', 200);
    } else {
        winLabel.innerHTML = `${t('winLabelLose')}<br>${score}`;
        fxFlash('rgba(180, 0, 0, 0.45)', 220);
        fxShake(document.getElementById('centerPanel'), 14, 400);
    }

    winLabel.classList.remove('label-pop');
    winLabel.style.display = 'block';
    winLabel.style.opacity = 0;
    setTimeout(() => {
        winLabel.style.opacity = 1;
        winLabel.classList.add('label-pop');
    }, 10);

    await wait(900);
    document.getElementById('soloResultPanel').style.display = 'block';
    if (CHALLENGE) await showChallengeResult(result);
}

// ラウンドのみリセット（盤面・ターン数）。チャージ・必殺技使用回数・ラウンド勝数は持ち越す
async function startNextRound() {
    stones = {};
    turnCount = 1;
    changeStone = 0;
    gameOver = false;
    droppingKey = null;
    turn = startingSide;

    // クロスターンエフェクトをリセット
    zhongliBlockedCols = [];
    zhongliReblockRemaining = 0;
    zhongliCasterSide = null;
    removeZhongliBlockOverlay();
    durinAutoDeletePending = false;
    durinCasterSide = null;
    cerluaActive = false;
    cerluaCasterSide = null;
    soloBomb = null;
    flipTouchPendingSide = null;
    flipTouchCol = -1;

    if (highlightedColumn) {
        highlightedColumn.remove();
        highlightedColumn = null;
    }

    drawBoard();
    updateGaugeUI();

    if (turn === 'player') {
        showTurnLabel(t('turnPlayer'));
        dispTopStone();
        startSoloPlayerTimer();
    } else {
        dispTopStone();
        await cpuTurn();
    }
}

async function handlePlayerDrop(column) {
    // ★ここから次のawaitまでは同期的に実行されるため、チェックと同時にロックを立てることで
    //   連打（複数のクリック/タップイベント）による多重実行を確実に防げる
    if (gameOver || turn !== 'player' || abilityInProgress || playerMoveInProgress) return;
    if (column < 0 || column >= cols) return;
    if (getDropRow(column) < 0) return; // 満杯の列は無視
    if (zhongliCasterSide === 'cpu' && zhongliBlockedCols.includes(column)) return; // 鍾離：相手(cpu)発動時のみ封鎖

    playerMoveInProgress = true;
    stopSoloPlayerTimer(); // 石を落とした瞬間にタイマーを止める
    setBoardInteractive(false); // ロックと同時に盤面のクリックイベント自体を止める（キューイング防止）
    try {
        if (highlightedColumn) {
            highlightedColumn.remove();
            highlightedColumn = null;
        }

        const droppedColor = applyColorSwap(PLAYER_COLOR);
        const ok = await dropAt(column, droppedColor);
        if (!ok) return;
        await applySoloFlipTouch('player', column);

        // ケリュドラ：CPUが発動した場合、プレイヤーの投下後に全部の列へ追加投下
        if (cerluaActive && cerluaCasterSide === 'cpu') {
            cerluaActive = false;
            cerluaCasterSide = null;
            await cerydraCurse(PLAYER_COLOR, CPU_COLOR);
        }

        playerCharge = Math.min(200, playerCharge + playerChara.charge);
        if (changeStone > 0) changeStone--;
        turnCount++;
        updateGaugeUI();

        // 鍾離：プレイヤーが投下した後（相手の1ターン目終了）
        if (zhongliCasterSide === 'cpu') zhongliPostOpponentDrop();

        if (await checkGameEnd()) return;
        await cpuTurn();
    } finally {
        // ★ロック解除後に必ず再評価する。checkGameEnd→startNextRound等の内部でも
        //   updateGaugeUIは呼ばれているが、その時点ではまだplayerMoveInProgress=trueのため
        //   盤面が無効化されたまま残ってしまう。ここで最終状態を反映させて復帰させる。
        playerMoveInProgress = false;
        updateSpecialMoveButtonVisibility();
    }
}

async function cpuTurn() {
    turn = 'cpu';

    // CPUターン開始時のプレターンエフェクト
    zhongliPreTurnCheck('cpu');
    await durinPreTurnEffect('cpu');
    await bombPreTurnEffect('cpu');
    if (await checkGameEnd()) return;

    showTurnLabel(t('turnCpu'));
    updateSpecialMoveButtonVisibility();
    dispTopStone();

    let finalCol;

    if (getCpuDifficulty() === 'bakatare') {
        stopSoloPlayerTimer(); // プレイヤータイマーを一時停止

        // 先にminimax計算を走らせてノード数から思考時間を算出
        const usesAbility = cpuShouldUseAbility();
        finalCol = hanabiSetupCol >= 0 ? hanabiSetupCol : flipTouchCol >= 0 ? flipTouchCol : pickAiColumn();

        const thinkMs = Math.min(BAKATARE_THINK_MAX_MS, minimaxNodeCount * BAKATARE_THINK_MS_PER_NODE);
        const cpuTimedOut = await cpuThinkWithTimer(thinkMs);

        if (cpuTimedOut) {
            cpuTimeoutCount++;
            if (cpuTimeoutCount >= 2) {
                // 2回目のタイムアウト: プレイヤーの勝利（PvP同様）
                gameOver = true;
                updateSpecialMoveButtonVisibility();
                if (currentUid) {
                    try {
                        const newlyUnlocked = await recordSoloWin(currentUid, getCpuDifficulty(), playerChara?.charaID, { countRecord: !CHALLENGE });
                        newlyUnlocked.forEach((id) => {
                            showAchievementToast(id);
                            const unlocked = characterData.find(c => c.requiredAchievementId === id);
                            if (unlocked) showCharacterUnlockModal(unlocked);
                        });
                    } catch (e) { console.error("[Achievement]", e); }
                }
                await showFinalResult('win');
                return;
            }
            // 1回目のタイムアウト: ランダム列に投下
            const validCols = getValidColumns().filter(c => zhongliCasterSide !== 'player' || !zhongliBlockedCols.includes(c));
            if (validCols.length > 0) {
                finalCol = validCols[Math.floor(Math.random() * validCols.length)];
            }
        }

        if (usesAbility && !cpuTimedOut) {
            await useAbility('cpu');
            if (await checkGameEnd()) return;
            await wait(400);
        }
    } else {
        await wait(2000); // 「考えている」演出のための待機

        if (cpuShouldUseAbility()) {
            await useAbility('cpu');
            if (await checkGameEnd()) return;
            await wait(400);
        }

        finalCol = hanabiSetupCol >= 0 ? hanabiSetupCol : flipTouchCol >= 0 ? flipTouchCol : pickAiColumn();
    }

    hanabiSetupCol = -1;
    flipTouchCol = -1;
    const droppedColor = applyColorSwap(CPU_COLOR);
    await dropAt(finalCol, droppedColor);
    await applySoloFlipTouch('cpu', finalCol);
    cpuCharge = Math.min(200, cpuCharge + cpuChara.charge);

    // ケリュドラ：プレイヤーが発動した場合、CPUの投下後に全部の列へ追加投下
    if (cerluaActive && cerluaCasterSide === 'player') {
        cerluaActive = false;
        cerluaCasterSide = null;
        await cerydraCurse(CPU_COLOR, PLAYER_COLOR);
    }

    if (changeStone > 0) changeStone--;
    turnCount++;

    // 鍾離：CPUが投下した後（相手の1ターン目終了）
    if (zhongliCasterSide === 'player') zhongliPostOpponentDrop();

    updateGaugeUI();

    if (await checkGameEnd()) return;

    // プレイヤーターン開始前のプレターンエフェクト
    zhongliPreTurnCheck('player');
    await durinPreTurnEffect('player');
    await bombPreTurnEffect('player');
    if (await checkGameEnd()) return;

    turn = 'player';
    showTurnLabel(t('turnPlayer'));
    updateSpecialMoveButtonVisibility();
    dispTopStone();
    startSoloPlayerTimer(); // プレイヤータイマー再開
}

//------------------------------------------------------------------------------------------------
// キャラクター情報表示

function abilityDetailText(chara) {
    // 旧アベンチュリンの「思考時間を減らす」系だけ、CPU戦用の説明に差し替える(今は該当キャラなし)
    if (chara.process === 'ult_downThinkingTime') {
        if (getCpuDifficulty() === 'bakatare') {
            return `【BAKATARE専用】相手の1ターンの持ち時間上限を19秒恒久削減する（PvP同一仕様）。効果は次のターンから反映。(${ABEN_MAX_USES}回まで使用可能)`;
        }
        return `【ソロモード専用効果】相手の現在のチャージを${ABEN_CHARGE_PENALTY}減少させる。(${ABEN_MAX_USES}回まで使用可能。時間制限がないため元の効果から変更しています)`;
    }
    return chara.AbilityDetail;
}

function displayCharaPanel(side, chara) {
    const suffix = side === 'player' ? '1' : '2';
    document.getElementById(`charaID_${suffix}`).innerText = getCharaText(chara.charaID, 'name') ?? chara.name;
    document.getElementById(`charge_${suffix}`).innerText = chara.charge;
    document.getElementById(`Ability_${suffix}`).innerText = getCharaText(chara.charaID, 'Ability') ?? chara.Ability;
    const soloDetail = abilityDetailText(chara);
    const enDetail = getCharaText(chara.charaID, 'AbilityDetail');
    document.getElementById(`AbilityDetail_${suffix}`).innerText =
        (soloDetail === chara.AbilityDetail && enDetail) ? enDetail : soloDetail;

    const container = document.getElementById(`thumbnailContainerP${suffix}`);
    container.innerHTML = '';
    const img = document.createElement('img');
    img.src = chara.src;
    img.alt = chara.name;
    img.className = 'character-thumbnail';
    container.appendChild(img);
}

function pickCpuCharacter() {
    // 挑戦モードは決まった相手(解放前の020でも使う)
    if (CHALLENGE) {
        const fixed = characterData.find((c) => c.charaID === sessionStorage.getItem('soloCpuCharaID'));
        if (fixed) return fixed;
    }
    const unlocked = new Set(JSON.parse(sessionStorage.getItem('soloUnlockedAchievements') || '[]'));
    const upUnlocked = new Set(JSON.parse(sessionStorage.getItem('soloUnlockedUpCharas') || '[]'));
    const pool = characterData.filter(c => TEST_ALL_CHARAS_UNLOCKED
        || (c.requiredGachaItem ? upUnlocked.has(c.charaID) : (!c.requiredAchievementId || unlocked.has(c.requiredAchievementId))));
    // キャラ選択画面で相手を選んでいればそのキャラ（解放済みのみ）。未選択ならランダム
    const chosen = pool.find(c => c.charaID === sessionStorage.getItem('soloCpuCharaID'));
    if (chosen) return chosen;
    const candidates = pool.length > 0 ? pool : characterData;
    return candidates[Math.floor(Math.random() * candidates.length)];
}

function initCharacters() {
    const playerCharaID = sessionStorage.getItem('soloPlayerCharaID');
    playerChara = characterData.find(c => c.charaID === playerCharaID);
    if (!playerChara) {
        alert(t('alertNoChara'));
        window.location.href = 'select.html?mode=cpu';
        return false;
    }
    const playerName = (sessionStorage.getItem('soloPlayerName') || t('defaultPlayerName'))
        .replace(/^ばかたれ@/, '').replace(/[@＠]ばかたれ$/, '').replace(/@debug$/, '');
    document.getElementById('playerName_1').innerText = playerName;

    // ソロモードは称号データなし（両側「未設定」表示）
    applyTitleDisplay(document.getElementById('playerTitles_1'), null);
    applyTitleDisplay(document.getElementById('playerTitles_2'), null);

    cpuChara = pickCpuCharacter();
    displayCharaPanel('player', playerChara);
    displayCharaPanel('cpu', cpuChara);
    applyPaneColors();

    // 音声 Audio オブジェクトを生成
    // 音量バーは設定画面に移した(2026-10-12)ので、保存済みの設定を使う(声は半分の音量で鳴らす)
    const voiceVol = getVoicePlaybackVolume();
    playerUltAudio = new Audio(playerChara.voice_ult);
    playerUltAudio.volume = voiceVol;
    playerAttackAudio = new Audio(playerChara.voice_attack);
    playerAttackAudio.volume = voiceVol;
    setCpuVoices();

    return true;
}

// CPUキャラの声(石を置く時・必殺技)を、今の cpuChara で作り直す。
// 「もう一度」で相手が変わった時も呼ぶ(以前は作り直しておらず、初戦の相手の声のままだった、2026-10-20)
function setCpuVoices() {
    const voiceVol = getVoicePlaybackVolume();
    cpuUltAudio = new Audio(cpuChara.voice_ult);
    cpuUltAudio.volume = voiceVol;
    cpuAttackAudio = new Audio(cpuChara.voice_attack);
    cpuAttackAudio.volume = voiceVol;
}

// 通常戦のbackcolor_player()(#ffe5e5 / #ffffe5 の不透明な薄色)と同じ見た目になるよう、
// 石カラーを白に向けてratio=0.1で混ぜた「不透明」な色を作る（rgbaの半透明だと壁紙が透けて見えてしまうため）
function paleTint(hex, ratio = 0.1) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const mix = (c) => Math.round(c * ratio + 255 * (1 - ratio));
    return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

// 初戦の先攻(startingSide)から、この対戦での自分とCPUの色を決める。ラウンドが変わっても色はそのまま
function assignMatchColors() {
    PLAYER_COLOR = startingSide === 'player' ? 'red' : 'yellow';
    CPU_COLOR = PLAYER_COLOR === 'red' ? 'yellow' : 'red';
    applyPaneColors();
}

function applyPaneColors() {
    document.getElementById('leftPane').style.backgroundColor = paleTint(getDisplayColor(PLAYER_COLOR));
    document.getElementById('rightPane').style.backgroundColor = paleTint(getDisplayColor(CPU_COLOR));
}

//------------------------------------------------------------------------------------------------
// リセット

async function resetGame() {
    stones = {};
    gameOver = false;
    nowCol = 3;
    droppingKey = null;
    turnCount = 1;
    changeStone = 0;
    playerCharge = 0;
    cpuCharge = 0;
    playerUltCount = 0;
    cpuUltCount = 0;
    playerRoundWins = 0;
    cpuRoundWins = 0;
    abilityInProgress = false;
    playerMoveInProgress = false;
    stopSoloPlayerTimer();
    soloPlayerTimeLimit      = SOLO_TIME_LIMIT;
    soloCpuTimeLimit         = SOLO_TIME_LIMIT;
    soloCurrentTimeRemaining = SOLO_TIME_LIMIT;
    playerTimeoutCount       = 0;
    cpuTimeoutCount          = 0;
    startingSide = Math.random() < 0.5 ? 'player' : 'cpu'; // 通常マッチ同様、初戦の先攻はランダム
    assignMatchColors();

    // クロスターンエフェクトをリセット
    zhongliBlockedCols = [];
    zhongliReblockRemaining = 0;
    zhongliCasterSide = null;
    removeZhongliBlockOverlay();
    durinAutoDeletePending = false;
    durinCasterSide = null;
    cerluaActive = false;
    cerluaCasterSide = null;
    soloBomb = null;
    flipTouchPendingSide = null;
    flipTouchCol = -1;

    cpuChara = pickCpuCharacter();
    displayCharaPanel('cpu', cpuChara);
    setCpuVoices();
    updateWinIndicators();

    if (highlightedColumn) {
        highlightedColumn.remove();
        highlightedColumn = null;
    }
    document.getElementById('soloResultPanel').style.display = 'none';
    document.getElementById('winLabel').style.display = 'none';

    // BAKATAREのみ思考ゲージを表示
    const tlContainer = document.getElementById('timeLimitContainer');
    if (tlContainer) {
        tlContainer.style.display = getCpuDifficulty() === 'bakatare' ? 'block' : 'none';
    }

    turn = startingSide;
    updateGaugeUI();
    drawBoard();

    if (turn === 'player') {
        showTurnLabel(t('turnPlayer'));
        dispTopStone();
        startSoloPlayerTimer();
    } else {
        dispTopStone();
        await cpuTurn();
    }
}

//------------------------------------------------------------------------------------------------
// 入力（PC: ホバー追従+クリック / スマホ: タップでドロップ）

function getColumnFromEvent(event) {
    const clientX = event.touches && event.touches.length > 0
        ? event.touches[0].clientX
        : event.changedTouches && event.changedTouches.length > 0
            ? event.changedTouches[0].clientX
            : event.clientX;
    const boardWrap = document.getElementById('boardWrap');
    const rect = boardWrap.getBoundingClientRect();
    return Math.floor((clientX - rect.left) / (rect.width / cols));
}

function setupInput() {
    let touchStartX = 0;
    let touchStartY = 0;
    const TAP_THRESHOLD = 15;

    function updateHover(event) {
        const col = getColumnFromEvent(event);
        if (col < 0 || col >= cols) return;
        nowCol = col;
        highlightColumn(col);
        dispTopStone();
    }

    function handleSoloTap(col) {
        if (getClickMode() === 'single') {
            handlePlayerDrop(col);
            return;
        }
        // 2クリックモード：同じ列を2回クリックで投下
        if (pendingDropCol === col) {
            pendingDropCol = null;
            handlePlayerDrop(col);
        } else {
            pendingDropCol = col;
            nowCol = col;
            highlightColumn(col);
            dispTopStone();
        }
    }

    topCanvas.addEventListener('mousemove', updateHover);
    topCanvas.addEventListener('click', (event) => {
        const col = getColumnFromEvent(event);
        handleSoloTap(col);
    });

    canvas.addEventListener('mousemove', updateHover);
    canvas.addEventListener('click', (event) => {
        const col = getColumnFromEvent(event);
        handleSoloTap(col);
    });

    [topCanvas, canvas].forEach(el => {
        el.addEventListener('touchstart', (event) => {
            event.preventDefault();
            touchStartX = event.touches[0].clientX;
            touchStartY = event.touches[0].clientY;
            updateHover(event);
        }, { passive: false });

        el.addEventListener('touchmove', (event) => {
            event.preventDefault();
            updateHover(event);
        }, { passive: false });

        el.addEventListener('touchend', (event) => {
            const touch = event.changedTouches[0];
            const dx = Math.abs(touch.clientX - touchStartX);
            const dy = Math.abs(touch.clientY - touchStartY);
            if (dx < TAP_THRESHOLD && dy < TAP_THRESHOLD) {
                const col = getColumnFromEvent(event);
                handleSoloTap(col);
            }
        });
    });

    // キャラアイコンをクリックで必殺技ボタンを表示/非表示（チャージ150以上のときのみ）
    document.getElementById('thumbnailContainerP1').addEventListener('click', () => {
        if (turn !== 'player' || gameOver || abilityInProgress || playerMoveInProgress) return;
        if (!abilityAvailable('player')) return;

        const img = document.querySelector('#thumbnailContainerP1 img');
        const btn = document.getElementById('specialMoveButtonContainer');
        const isShowing = btn.style.display === 'block';

        if (isShowing) {
            // 選択解除：glowing → ult-effect（準備完了状態）に戻す
            btn.style.display = 'none';
            img?.classList.remove('glowing-effect');
            img?.classList.remove('selected');
            img?.classList.add('ult-effect');
        } else {
            // 選択：ult-effect → glowing（選択中）に切り替え
            btn.style.display = 'block';
            img?.classList.remove('ult-effect');
            img?.classList.add('glowing-effect');
            img?.classList.add('selected');
            pendingDropCol = null; // 2クリックモードの列選択をリセット
            AbilityStandby.currentTime = 0;
            AbilityStandby.play().catch(() => {});
        }
    });

    document.getElementById('specialMoveButton').addEventListener('click', async () => {
        if (turn !== 'player' || gameOver || abilityInProgress || playerMoveInProgress) return;
        if (!abilityAvailable('player')) return;

        // 発動と同時にボタンとエフェクトをリセット
        document.getElementById('specialMoveButtonContainer').style.display = 'none';
        const img = document.querySelector('#thumbnailContainerP1 img');
        img?.classList.remove('ult-effect');
        img?.classList.remove('glowing-effect');
        img?.classList.remove('selected');

        await useAbility('player');
        if (await checkGameEnd()) return;
        dispTopStone();
    });
}

//------------------------------------------------------------------------------------------------
// 初期化

document.addEventListener('DOMContentLoaded', () => {
    // ヘルプダイアログ（スライダー付き）
    setupSettingsModal('helpButton', 'helpModal');
    const helpSlides = document.querySelectorAll('#helpModal .slide');
    let helpCurrentSlide = 0;
    function updateHelpSlides() {
        helpSlides.forEach((slide, i) => slide.classList.toggle('active', i === helpCurrentSlide));
    }
    document.querySelector('#helpModal .prev-btn')?.addEventListener('click', () => {
        helpCurrentSlide = (helpCurrentSlide - 1 + helpSlides.length) % helpSlides.length;
        updateHelpSlides();
    });
    document.querySelector('#helpModal .next-btn')?.addEventListener('click', () => {
        helpCurrentSlide = (helpCurrentSlide + 1) % helpSlides.length;
        updateHelpSlides();
    });

    // 設定ダイアログ
    setupSettingsModal('settingsButton', 'settingsModal');
    bindSettingsUI(document.getElementById('settingsModal'), () => {
        drawBoard();
        dispTopStone();
        applyPaneColors();
    }, () => {
        if (playerChara) displayCharaPanel('player', playerChara);
        if (cpuChara) displayCharaPanel('cpu', cpuChara);
        refreshTitleDisplay(document.getElementById('playerTitles_1'));
        refreshTitleDisplay(document.getElementById('playerTitles_2'));
    });
    initLang();

    const systemvolumeSlider = document.getElementById('systemvolumeSlider');
    setupSystemVolumeSlider(systemvolumeSlider);

    const voicevolumeSlider = document.getElementById('voicevolumeSlider');
    if (voicevolumeSlider) {
        const voiceHandler = (e) => {
            const v = parseFloat(e.target.value) * VOICE_GAIN;
            if (playerUltAudio) playerUltAudio.volume = v;
            if (cpuUltAudio) cpuUltAudio.volume = v;
            if (playerAttackAudio) playerAttackAudio.volume = v;
            if (cpuAttackAudio) cpuAttackAudio.volume = v;
        };
        voicevolumeSlider.addEventListener('input', voiceHandler);
        voicevolumeSlider.addEventListener('change', voiceHandler); // iOS Safari対策
    }

    if (!initCharacters()) return; // キャラ未選択ならselect.htmlへリダイレクト済み

    // レイアウト（バトル画面と同じスケーリング方式）
    const isMobileLayout = window.matchMedia('(max-width: 1024px)').matches;

    let soloScaledLayout;
    if (isMobileLayout) {
        setupMobileBoardLayout('boardWrap', cellSize * cols, cellSize * rows, 110, 30, (scale) => {
            boardScale = scale;
        });
    } else {
        soloScaledLayout = setupScaledLayout('boardWrap', cellSize * cols, cellSize + cellSize * rows + 30, (scale) => {
            boardScale = scale;
        });
    }

    setupInput();

    document.getElementById('soloRestartButton').addEventListener('click', resetGame);
    document.getElementById('soloBackButton').addEventListener('click', () => {
        window.location.href = 'select.html?mode=cpu';
    });

    // 退出ボタン：ソロモードはペナルティ等が無いので即座にキャラ選択へ戻る
    document.getElementById('leaveButton').addEventListener('click', () => {
        window.location.href = 'select.html?mode=cpu';
    });

    updateWinIndicators();
    startingSide = Math.random() < 0.5 ? 'player' : 'cpu'; // 通常マッチ同様、初戦の先攻はランダム
    assignMatchColors();
    turn = startingSide;
    updateGaugeUI();
    drawBoard();

    // BAKATAREのみ思考ゲージを表示
    const tlContainer = document.getElementById('timeLimitContainer');
    if (tlContainer) {
        tlContainer.style.display = getCpuDifficulty() === 'bakatare' ? 'block' : 'none';
    }

    if (turn === 'player') {
        showTurnLabel(t('turnPlayer'));
        dispTopStone();
        startSoloPlayerTimer();
    } else {
        dispTopStone();
        cpuTurn();
    }
});

//------------------------------------------------------------------------------------------------
// 挑戦モード(2026-10-22): 試合の結果を進み具合に反映し、次の試合・中断・失敗・達成を表示する
const isEn = () => document.documentElement.lang === 'en';

function showChallengeBanner() {
    if (!CHALLENGE) return;
    const el = document.createElement('div');
    el.id = 'challengeBanner';
    const name = challengeText(CHALLENGE.mode).name;
    el.textContent = isEn() ? `${name}  Match ${CHALLENGE.done + 1} / ${CHALLENGE.total}` : `${name}　${CHALLENGE.done + 1} / ${CHALLENGE.total}戦目`;
    document.body.appendChild(el);
}
showChallengeBanner();

async function showChallengeResult(result) {
    const panel = document.getElementById('soloResultPanel');
    panel.querySelectorAll('.solo-result-btn').forEach((b) => { b.style.display = 'none'; });
    let box = document.getElementById('challengeResultBox');
    if (!box) { box = document.createElement('div'); box.id = 'challengeResultBox'; panel.prepend(box); }
    const mode = CHALLENGE.mode;
    const tx = challengeText(mode);
    const setBox = (html, buttons) => {
        box.innerHTML = `<div class="challenge-result-text">${html}</div>`;
        for (const [label, fn] of buttons) {
            const b = document.createElement('button');
            b.className = 'solo-result-btn';
            b.textContent = label;
            b.onclick = fn;
            box.appendChild(b);
        }
    };
    const toLobby = () => { clearSoloChallenge(); window.location.href = 'select.html?mode=cpu'; };
    const lobbyBtn = [isEn() ? 'Back to Lobby' : 'ロビーに戻る', toLobby];
    setBox(isEn() ? 'Saving…' : '記録しています…', []);

    let uid = currentUid;
    try { if (!uid) uid = (await authReady).uid; } catch (e) { /* 下でエラー表示 */ }
    let progress = null;
    try { progress = (await loadProgress(uid))[mode] || null; } catch (e) { console.error('[challenge] 読み込み失敗', e); }
    if (!uid || !progress) {
        setBox(isEn() ? 'Could not load your challenge progress.' : '挑戦の進み具合を読み込めませんでした。', [lobbyBtn]);
        return;
    }
    // 次の試合を始める(または引き分けのやり直し)
    const startMatch = async (p) => {
        const m = nextMatch(mode, p);
        m.progress.playing = true;
        await saveProgress(uid, mode, m.progress);
        sessionStorage.setItem('soloPlayerCharaID', m.player);
        sessionStorage.setItem('soloCpuCharaID', m.cpu);
        setSoloChallenge({ mode, difficulty: CHALLENGE_INFO[mode].difficulty, done: m.done, total: m.total });
        window.location.reload();
    };

    try {
        if (result === 'win') {
            const r = afterWin(mode, progress);
            if (r.cleared) {
                await saveProgress(uid, mode, null, challengeResultFields(mode, 'clears', CHALLENGE.total));
                const ids = await recordChallengeClear(uid, CLEAR_STAT[mode]);
                ids.forEach((id) => {
                    showAchievementToast(id);
                    const unlocked = characterData.find((c) => c.requiredAchievementId === id);
                    if (unlocked) showCharacterUnlockModal(unlocked);
                });
                setBox(isEn() ? `<b>${tx.name} cleared!</b>` : `<b>${tx.name} 達成！</b>`, [lobbyBtn]);
            } else {
                await saveProgress(uid, mode, r.progress);
                const done = CHALLENGE.done + 1;
                setBox(isEn() ? `<b>${done} / ${CHALLENGE.total} wins</b><br>Continue to the next match, or take a break.`
                              : `<b>${done} / ${CHALLENGE.total}勝</b><br>次の試合に進むか、ここで中断できます。`,
                    [[isEn() ? 'Next Match' : '次の試合へ', () => startMatch(r.progress)],
                     [isEn() ? 'Take a Break' : '中断してロビーへ', toLobby]]);
            }
        } else if (result === 'lose') {
            await saveProgress(uid, mode, null, challengeResultFields(mode, 'fails', CHALLENGE.done));
            setBox(isEn() ? `<b>Challenge failed</b><br>Ended at ${CHALLENGE.done} / ${CHALLENGE.total} wins.`
                          : `<b>挑戦失敗</b><br>${CHALLENGE.done} / ${CHALLENGE.total}勝で終了しました。`, [lobbyBtn]);
        } else {
            // 引き分け(両者同時に3ポイント)は、同じ組み合わせでやり直し
            const p = { ...progress, playing: false };
            await saveProgress(uid, mode, p);
            setBox(isEn() ? '<b>Draw</b><br>Play the same match again.' : '<b>引き分け</b><br>同じ組み合わせでもう一度戦います。',
                [[isEn() ? 'Play Again' : 'もう一度', () => startMatch(p)], [isEn() ? 'Take a Break' : '中断してロビーへ', toLobby]]);
        }
    } catch (e) {
        console.error('[challenge] 保存失敗', e);
        setBox(isEn() ? 'Could not save your progress.' : '進み具合を保存できませんでした。', [lobbyBtn]);
    }
}

