import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { db, auth, authReady } from "./firebaseConfig.js"; // firebaseの設定ファイル

import {
  getFirestore, collection, addDoc, query, where, deleteDoc, doc, runTransaction, writeBatch, updateDoc, increment, // ★これを追加！
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { onSnapshot, getDocs, getDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

import { characterData } from "./characterData.js";
import { playDiceRoll } from "./diceRoll.js";
import { gravityFlip, flipTouchNeighbors, bombBlastKeys, bestBombTargets, otherColor, drawBombMarker, playGravityFlipAnimation, BOMB_TURNS, pickMaxEnemyColumn, pickMaxEnemyRow, pickTopEnemyColumns, ALHAITHAM_COLS, CASTORICE_COLS, CASTORICE_REFUND } from "./specialAbilities.js";
import { boardFromStones, collectWinPositions } from "./winCheck.js";
import { getMyStoneSkin, getOpponentStoneSkin, applyBattleBackground } from './designSettings.js';
import { getMyCosmetic, parseCosmeticCode, applyRankFrame, applyCharaFrame, playDropFx } from './cosmetics.js';
import { drawPiece as _drawPiece, drawStoneAt as _drawStoneAt, clearPiece as _clearPiece, disp_DeleteStone as _disp_DeleteStone, flashScreen as _flashScreen, shakeElement as _shakeElement, spawnParticleBurst as _spawnParticleBurst, spawnStoneShatter as _spawnStoneShatter } from "./renderer.js";
import { APP_VERSION } from "./version.js";
import {
    chargeSound, moveSound, highlightSound, AbilityStandby,
    initializeAudioPlayback as _initializeAudioPlayback,
    setupSystemVolumeSlider
} from "./audioManager.js";
import {
    getRandomTwoNumbers as _getRandomTwoNumbers,
    getRandomThreeNumbers as _getRandomThreeNumbers,
    getTopStoneInColumn as _getTopStoneInColumn,
    getTop2Stones as _getTop2Stones,
    getRandomElements as _getRandomElements,
    changeStonesColor as _changeStonesColor,
    getStonesToChange as _getStonesToChange
} from "./abilities.js";
import { setupScaledLayout, setupMobileBoardLayout } from "./layoutScaler.js";
import { ensureUserDoc, writeBO3Result, deleteRoomAfterRating, getRoomDocRef, getUserRating, applyRatingDisplay } from "./eloRating.js";
import { setupSettingsModal, bindSettingsUI, getDisplayColor, getUltIntensity, getClickMode, getSystemVolume, getVoicePlaybackVolume, VOICE_GAIN } from "./settingsManager.js";
import { initLang, t, getCharaText } from "./i18n.js";
import './helpGuide.js'; // あそびかたのスライド
import { recordPvpMatchAchievements, applyTitleDisplay, refreshTitleDisplay } from "./achievementManager.js";
import { showAchievementToast, showCharacterUnlockModal } from "./achievementToast.js";


// バージョン表示
document.getElementById('version').textContent = APP_VERSION;

// 必殺技名・内容を高さ内に収まるようフォントサイズを自動縮小
function fitAbilityText(el) {
    if (!el) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
        el.style.fontSize = '';
        let size = parseFloat(getComputedStyle(el).fontSize);
        const minSize = 7;
        while (el.scrollHeight > el.clientHeight && size > minSize) {
            size -= 0.5;
            el.style.fontSize = size + 'px';
        }
    }));
}

//------------------------------------------------------------------------------------------------
const topCanvas = document.getElementById("connect4Canvas_top");
const canvas = document.getElementById('connect4Canvas');

let isInitialLoad = true; // 初期ロードかどうかを管理するフラグ

// プレイヤー情報格納
// 隠し実績用の印(名前の最後の「@ばかたれ」、以前の仕様の先頭「ばかたれ@」)や
// テストプレイヤー識別子をバトル画面上で非表示にするためのサニタイズ関数
function sanitizeDisplayName(name) {
    if (!name) return name;
    return name.replace(/^ばかたれ@/, '').replace(/[@＠]ばかたれ$/, '').replace(/@debug$/, '');
}

let playerLeft_ID = null;
let playerLeft_CharaID = null;
let playerLeft_ChargeNow = 0;
let playerLeft_Name = null;
let playerLeft_Color = null;
// 自分の石のスキン(デザイン変更タブで選んだもの)。自分の色の石にだけ使う
const MY_STONE_SKIN = getMyStoneSkin();
// 相手の石のスキン(対戦部屋の相手側の StoneSkin。設定で非表示にしていればnull)
let OPP_STONE_SKIN = null;
let oppStoneSkinId = null;
// ガチャの石置きエフェクト・ランク欄の枠・キャラ枠(2026-12-01、cosmetics.js)。
// 自分のは左、相手のは右の欄に付ける。相手のものは対戦部屋の player1_Cosmetic / player2_Cosmetic から読む
const MY_COS = { fx: getMyCosmetic('fx'), rf: getMyCosmetic('rf'), cf: getMyCosmetic('cf') };
let OPP_COS = { fx: '', rf: '', cf: '' };
let oppCosCode = null;
applyRankFrame(document.querySelector('#leftPane .player-info'), MY_COS.rf);
applyCharaFrame(document.getElementById('thumbnailContainerP1'), MY_COS.cf);
function updateOpponentCosmetic(data) {
    const code = (player_info === 'P1' ? data.player2_Cosmetic : data.player1_Cosmetic) || '';
    if (code === oppCosCode) return;
    oppCosCode = code;
    OPP_COS = parseCosmeticCode(code);
    applyRankFrame(document.querySelector('#rightPane .player-info'), OPP_COS.rf);
    applyCharaFrame(document.getElementById('thumbnailContainerP2'), OPP_COS.cf);
}
function updateOpponentSkin(data) {
    updateOpponentCosmetic(data);
    const id = (player_info === 'P1' ? data.player2_StoneSkin : data.player1_StoneSkin) || null;
    if (id === oppStoneSkinId) return;
    oppStoneSkinId = id;
    OPP_STONE_SKIN = getOpponentStoneSkin(id);
}
// 石を描く時のスキンと「かぶり判定に使う相手側の色」。自分の石なら自分のスキン、相手の石なら相手のスキン
function stoneSkinArgs(colorRole) {
    const myRole = playerLeft_Color;
    const oppRole = myRole === 'red' ? 'yellow' : 'red';
    const myShown = MY_STONE_SKIN?.color || getDisplayColor(myRole);
    const oppShown = OPP_STONE_SKIN?.color || getDisplayColor(oppRole);
    return colorRole === myRole ? [MY_STONE_SKIN, oppShown] : [OPP_STONE_SKIN, myShown];
}
applyBattleBackground();
let playerLeft_Image = null;
let playerLeft_CutIn = null;
let playerLeft_Ability = null;
let playerLeft_TimeLimit = 100;
let playerLeft_UltCount = 0;

let playerRight_ID = null;
let playerRight_CharaID = null;
let playerRight_ChargeNow = 0;
let playerRight_Name = null;
let playerRight_Color = null;
let playerRight_Image = null;
let playerRight_CutIn = null;
let playerRight_Ability = null;
let playerRight_TimeLimit = 100;
let playerRight_UltCount = 0;

let roomID = null;
let turn = 0;
let playerLeft_AbilityUseTurn = 1;
let playerRight_AbilityUseTurn = 1;
let playerLeft_chargeMax = 0;
let playerRight_chargeMax = 0;
let playerLeft_chargeNum = 0;
let playerRight_chargeNum = 0;
let player_info = null;
let turnCount = 1;

let charaInfo1 = null;
let charaInfo2 = null;
let cachedLeftRating = null;
let cachedRightRating = null;

let startP = null;

let red_Win = 0;
let yellow_Win = 0;
let redComebackFromDown02 = false; // redが0-2の劣勢から逆転したか（アチーブメント「大逆転」判定用）
let yellowComebackFromDown02 = false;
let changeStone = 0;
let matchType = "ranked"; // "ranked" | "private"

// PvP クロスターンエフェクト状態
let pvpZhongliBlocked = null;   // 鍾離：封鎖列 [col, col] | null
let pvpZhongliTurnsLeft = 0;    // 残りターン数（3→2→1→0で解除）
let pvpZhongliCasterColor = null;
let pvpZhongliOverlays = [];
let pvpDurinPending = false;    // ドゥリン：次の自分ターン自動破壊
let pvpDurinCasterColor = null;
let pvpCerluaActive = false;    // ケリュドラ：次の相手ターン追加投下
let pvpCerluaCasterColor = null;
let pvpPrevTurn = null;         // ターン変化検知用
let firestoreRoomDocRef = null; // Firestoreドキュメント参照（Transaction用）
let isMatchFinalized = false; // BO3確定済みフラグ（二重発火防止）
let myPreRating = null; // レート変動表示用：試合前の自分のレート
let achievementToastShownForMatch = false; // 実績トーストの多重表示防止
// ランク戦のレート確定(サーバー計算)と自分の実績記録が終わるのを待つPromise。
// 結果画面の自動遷移・レート変動表示もこれを待つ(待たずに遷移すると実績が記録されない)。
let ratingSettledPromise = null;
let lastRatingResult = null; // サーバーのレート判定(rated:false の時の理由を表示するため)
let roomCleanupPromise = null; // 決着を書いたクライアントが部屋を削除し終えるまで(遷移前に待つ)
const RATING_WAIT_MS = 20 * 1000; // レート確定を待つ上限
let disconnectTimer = null; // 相手切断検知用の猶予タイマー

// 部屋離脱検知用ハートビート：対局中は自分の生存時刻を定期的に書き込み、
// 相手の生存時刻が一定時間更新されなければ「離脱」とみなして既存のleave処理を起動する
// 2026-10-11: 書き込み削減のため10秒→30秒に。石を置いた書き込みでも生存時刻を一緒に送るので、
// 手を打っている間はハートビートを別に送らない(lastBeatSentMs)。離脱判定はハートビート2回分強の75秒
const HEARTBEAT_INTERVAL_MS = 30 * 1000;
const STALE_THRESHOLD_MS = 75 * 1000;
let lastBeatSentMs = 0; // 自分の生存時刻を最後に送った時刻(石を置いた時も更新)
let heartbeatIntervalId = null;
let enemyStaleCheckIntervalId = null;
let enemyLastActiveMs = null; // 直近で観測した相手のlastActive（サーバー時刻のミリ秒）

let winningflg = 0;
let dropInProgress = false; // 連打（ダブルクリック/タップの多重発火）で複数手が同時に処理されるのを防ぐロック

const img1 = document.createElement('img');
    
const abilities = {
    ult_allTopDelete,
    ult_random3TopDelete,
    ult_randomCenter2Delete,
    ult_Top2Delete,
    ult_randomAbility,
    ult_randomVerticalAllDelete,
    ult_madness,
    ult_downThinkingTime,
    ult_randomVertical1Drop,
    ult_ruanMei,
    ult_lowen,
    ult_zhongli,
    ult_saphel,
    ult_durin,
    ult_cerylua,
    ult_silverwolf,
    ult_dice,
    ult_columnSwap,
    ult_maxColumnWipe,
    ult_maxRowWipe,
    ult_targetCenter2Wipe,
    ult_targetOuter3Wipe,
    ult_gravityFlip,
    ult_bomb,
    ult_flipTouch
};

// 新しい必殺技(2026-10-21、specialAbilities.js 参照)
let pvpBomb = null;               // 爆弾: { casterColor, turnsLeft }。爆弾の石は stones の値に bomb: true
let flipShownStones = null;       // 反転の一手を書き込んだ後の盤面(自分の画面に描き直す用)
let pvpFlipTouchPending = false;  // 反転の一手: 必殺技を使った後、このターンに置く石で発動(自分の画面だけで持つ)

// アベンチュリンのダイスロール(2026-10-21)
let diceInProgress = false;   // 自分が振っている間は石を置けないようにする(効果の処理とぶつからないよう)
let lastDiceSeq = null;       // 最後に見た出目の番号(同じ出目を2回転がさない)
let diceSeen = false;         // 最初の受信では、過去の出目を転がさない

// 必殺技の演出の同期(2026-10-22)。使った人は「結果の盤面」と「演出の種類(abilityState.fx)」を書き込むと同時に
// 自分の画面で演出を再生し、相手は書き込みを受け取って同じ演出を再生する(playUltFx)。
// 相手側のカットイン・ダイス・演出は fxChain で順番に流し、次の手(ターンが変わる更新)は演出が終わってから反映する
let fxChain = Promise.resolve();
let lastFxSeq = null;
let fxSeen = false;
function newFx(type, extra = {}) {
    const fx = { seq: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, by: player_info, type, ...extra };
    lastFxSeq = fx.seq;
    return fx;
}
function enqueueFx(task) {
    fxChain = fxChain.then(task).catch((e) => console.error('[fx] 演出の再生に失敗:', e));
    return fxChain;
}
const cloneStones = (src) => { const o = {}; for (const k in (src || {})) o[k] = Object.assign({}, src[k]); return o; };

// before の盤面から fx の演出を再生し、最後に after の盤面にする
// fx.type: destroy(keys を壊す。gravity なら重力で落とす) / convert・swap・mark(keys を光らせてから after) / flip(重力反転)
async function playUltFx(fx, before, after) {
    const local = cloneStones(before);
    const keys = (fx.keys || []).filter((k) => local[k]);
    switch (fx.type) {
        case 'destroy':
            if (keys.length) {
                await highlightStones(keys, fx.wt ?? 400);
                for (const k of keys) delete local[k];
                stonesData = local;
                init_drawBoard(true);
                if (fx.gravity) {
                    await wait(400);
                    await animateGravitySmooth(local, keys);
                } else {
                    await wait(300);
                }
            }
            break;
        case 'convert':
        case 'swap':
        case 'mark':
            if (keys.length) await highlightStones(keys, fx.wt ?? 400);
            break;
        case 'cerydra': {
            // ケリュドラ: 全部の列に落ちた相手の石を見せてから、自分の色に変わる1つを光らせる
            const filled = cloneStones(local);
            for (const k of (fx.dropped || [])) if (after[k]) filled[k] = Object.assign({}, after[k], { color: fx.victimColor });
            stonesData = filled;
            init_drawBoard(true);
            await wait(450);
            const ks = (fx.keys || []).filter((k) => filled[k]);
            if (ks.length) await highlightStones(ks, fx.wt ?? 450);
            break;
        }
        case 'flip':
            await playGravityFlipAnimation({
                canvas: document.getElementById('connect4Canvas'), stones: before || {}, rows, cols, cellSize,
                drawPieces: (pieces) => drawGridAndPieces(pieces.map((p) => ({ c: p.c, y: p.y, color: p.value.color }))),
            });
            break;
    }
    stonesData = after;
    init_drawBoard(true);
}

// 使った人側: 書き込みと演出を同時に始め、両方終わるのを待つ
async function writeAndPlayFx(ref, payload, fx, before, after) {
    const writing = updateDoc(ref, { ...payload, stones: after, 'abilityState.fx': fx });
    await playUltFx(fx, before, after);
    await writing;
}

// 設定の必殺技演出強度に応じて、画面フラッシュ・シェイク・パーティクルの強さを調整するラッパー
// （renderer.jsの関数自体は強度を意識しない「素の」演出プリミティブとして保つ）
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

function fxShatter(stones) {
    const level = getUltIntensity();
    if (level === 'off') return;
    _spawnStoneShatter(stones);
}

// 石の色
let playerColor = null;

let initialTouchY = 0; // 変数を初期化

//フィールド用
const ctx = canvas.getContext('2d');
const rows = 6;
const cols = 7;
let cellSize = 110; // セルのサイズ（PC版はラジオボタンで変更可能）
let boardScale = 1; // 盤面の表示スケール（setupStageLayout で更新）
let nowCol = 3;

// 列の強調表示を制御するための要素を管理
let highlightedColumn = null;

let stonesData = null;

let selectedCharacter = false;
let ultAfter = false;

// 音声（chargeSound, moveSound, highlightSound, AbilityStandby は audioManager.js から import）

let selectSoundUrl = null;
let selectSound = null;

let systemvolumeSlider = null;
let voicevolumeSlider = null;

let playerLeft_Attack = null;
let playerRight_Attack = null;
let pLeft_Attack = null;
let pRight_Attack = null;
let playerLeft_ult = null;
let playerRight_ult = null;
let pLeft_ult = null;
let pRight_ult = null;
let audioInitialized = false; // 音声初期化フラグ

// rooms
let querySnapshot = null; // グローバル変数として定義

let timeLimitTimer = null; // 現在のタイマーIDを追跡
let timeLimit = 100; // タイムリミット（秒）
let timeRemaining = timeLimit; // 残り時間
let timeLimitGauge = document.getElementById('timeLimitGauge');

let lastSlideCol = -1; // ②スライド中の前回列（列変化検知用）
let pendingDropCol = -1; // ① スマホ2タップ制：1回目でセット、2回目同列でdrop
//------------------------------------------------------------------------------------------------
// 要素取得
const modal = document.getElementById("helpModal");
const helpButton = document.getElementById("helpButton");
const closeModalButton = modal.querySelector(".close");
const slides = document.querySelectorAll(".slide");
const prevButton = document.querySelector(".prev-btn");
const nextButton = document.querySelector(".next-btn");

let currentSlide = 0;
//------------------------------------------------------------------------------------------------

// モーダルを開く
helpButton.addEventListener("click", () => {
  modal.style.display = "block";
});
// モーダルを閉じる
closeModalButton.addEventListener("click", () => {
  modal.style.display = "none";
});

window.addEventListener("click", (event) => {
  if (event.target === modal) {
    modal.style.display = "none";
  }
});

// スライダーの操作
function updateSlides() {
  slides.forEach((slide, index) => {
    slide.classList.toggle("active", index === currentSlide);
  });
}

prevButton.addEventListener("click", () => {
  currentSlide = (currentSlide - 1 + slides.length) % slides.length;
  updateSlides();
});

nextButton.addEventListener("click", () => {
  currentSlide = (currentSlide + 1) % slides.length;
  updateSlides();
});

// 初期スライド更新
updateSlides();
//------------------------------------------------------------------------------------------------

// サムネイルを表示するダミー関数
async function displayThumbnails() {

    systemvolumeSlider = document.getElementById('systemvolumeSlider');
    voicevolumeSlider = document.getElementById('voicevolumeSlider');
    
    
    // UUIDの取得
    const player_UUID = getUUIDFromCookie(); 
      
    // ルームを検索する。
    const roomsRef = collection(db, "connectRooms");
    const myroom1 = query(
        roomsRef,
        where("player1_ID", "==", player_UUID)
    );
    const querySnapshotP1 = await getDocs(myroom1);
    
    const myroom2 = query(
        roomsRef,
        where("player2_ID", "==", player_UUID)
    );
    const querySnapshotP2 = await getDocs(myroom2);

    // 自分が参加している部屋のうち、終わっていない(離脱・決着済みでない)一番新しい部屋を使う。
    // 以前は見つかった部屋を全部なめて最後の1件を使い、しかもP1側を優先していたため、
    // 削除されずに残った古い部屋があると、新しい試合でもそちらを掴んでしまっていた。
    const createdMs = (d) => (d.createdAt?.toMillis ? d.createdAt.toMillis() : new Date(d.createdAt).getTime()) || 0;
    const chosenRoom = [
        ...querySnapshotP1.docs.map((snap) => ({ snap, role: 'P1' })),
        ...querySnapshotP2.docs.map((snap) => ({ snap, role: 'P2' })),
    ]
        .filter(({ snap }) => snap.data().status !== 'leave' && snap.data().bo3Final !== true)
        .sort((a, b) => createdMs(b.snap.data()) - createdMs(a.snap.data()))[0];

    // 入る部屋がない(マッチングした瞬間に相手が読み直して部屋が消えた、決着済みの試合を開き直した、など)。
    // 以前はこのまま何も起きない画面で止まっていたので、キャラ選択に戻す(2026-10-25)
    if (!chosenRoom) {
        console.warn('[battle] no active room, back to select');
        location.replace('select.html?mode=match');
        return new Promise(() => {}); // 移動するまで後の処理を進めない
    }

    // どちらがPlayer1かを確認
    if (chosenRoom?.role === 'P1') {

        [chosenRoom.snap].forEach((docSnap) => {
            const data = docSnap.data(); // ドキュメントのデータを取得

            playerLeft_ID = data.player1_ID;
            playerLeft_CharaID = data.player1_CharaID;
            playerLeft_ChargeNow = data.player1_ChargeNow;
            playerLeft_Name = sanitizeDisplayName(data.player1_Name);
            playerLeft_Color = data.player1_Color;
            playerLeft_TimeLimit = data.player1_TimeLimit;
            playerLeft_UltCount = data.player1_UltCount;

            playerRight_ID = data.player2_ID;
            playerRight_CharaID = data.player2_CharaID;
            playerRight_ChargeNow = data.player2_ChargeNow;
            playerRight_Name = sanitizeDisplayName(data.player2_Name);
            playerRight_Color = data.player2_Color;
            playerRight_TimeLimit = data.player2_TimeLimit;
            playerRight_UltCount = data.player2_UltCount;

            roomID = data.roomID;
            startP = data.startP;
            turn = data.turn;
            changeStone = data.changeStone;
            matchType = data.matchType || "ranked";
            firestoreRoomDocRef = docSnap.ref; // Firestoreドキュメント参照を保持

            red_Win = data.red_Win;
            yellow_Win = data.yellow_Win;

            player_info = 'P1';
            if (playerLeft_Color === 'red') {
                updateWinLabels(red_Win, yellow_Win);

            } else {
                updateWinLabels(yellow_Win, red_Win);
            }
        });

    } else if (chosenRoom) {

        [chosenRoom.snap].forEach((docSnap) => {
            const data = docSnap.data(); // ドキュメントのデータを取得

            playerLeft_ID = data.player2_ID;
            playerLeft_CharaID = data.player2_CharaID;
            playerLeft_ChargeNow = data.player2_ChargeNow;
            playerLeft_Name = sanitizeDisplayName(data.player2_Name);
            playerLeft_Color = data.player2_Color;
            playerLeft_TimeLimit = data.player2_TimeLimit;
            playerLeft_UltCount = data.player2_UltCount;

            playerRight_ID = data.player1_ID;
            playerRight_CharaID = data.player1_CharaID;
            playerRight_ChargeNow = data.player1_ChargeNow;
            playerRight_Name = sanitizeDisplayName(data.player1_Name);
            playerRight_Color = data.player1_Color;
            playerRight_TimeLimit = data.player1_TimeLimit;
            playerRight_UltCount = data.player1_UltCount;

            roomID = data.roomID;
            startP = data.startP;
            turn = data.turn;
            changeStone = data.changeStone;
            matchType = data.matchType || "ranked";
            firestoreRoomDocRef = docSnap.ref; // Firestoreドキュメント参照を保持

            red_Win = data.red_Win;
            yellow_Win = data.yellow_Win;

            player_info = 'P2';

            if (playerLeft_Color === 'red') {
                updateWinLabels(red_Win, yellow_Win);
            } else {
                updateWinLabels(yellow_Win, red_Win);
            }
        });
    }
    
    charaInfo1 = getCharacterDataByID(playerLeft_CharaID);
    charaInfo2 = getCharacterDataByID(playerRight_CharaID);
    
    // 攻撃音声
    playerLeft_Attack = charaInfo1.voice_attack;
    pLeft_Attack = new Audio(playerLeft_Attack);
    pLeft_Attack.volume = getVoicePlaybackVolume();
    
    playerRight_Attack = charaInfo2.voice_attack;
    pRight_Attack = new Audio(playerRight_Attack);
    pRight_Attack.volume = getVoicePlaybackVolume();
    
    // 必殺技音声
    playerLeft_ult = charaInfo1.voice_ult;
    pLeft_ult = new Audio(playerLeft_ult);
    pLeft_ult.volume = getVoicePlaybackVolume();
    
    playerRight_ult = charaInfo2.voice_ult;
    pRight_ult = new Audio(playerRight_ult);
    pRight_ult.volume = getVoicePlaybackVolume();
    timeLimit = isTurnPlayer() ? playerLeft_TimeLimit : playerRight_TimeLimit; 
    timeRemaining = timeLimit; 
            
    await dispP1Info(charaInfo1, playerLeft_Name);
    await dispP2Info(charaInfo2, playerRight_Name);

    // 両プレイヤーの users ドキュメントを保証（Transaction前に必須）
    try {
        await Promise.all([
            ensureUserDoc(playerLeft_ID),
            ensureUserDoc(playerRight_ID)
        ]);
    } catch (e) {
        console.error("[gameLogic] ensureUserDoc 失敗:", e);
    }

    // レート表示（バトル画面：両プレイヤー）
    let leftRating = null, rightRating = null;
    try {
        [leftRating, rightRating] = await Promise.all([
            getUserRating(playerLeft_ID),
            getUserRating(playerRight_ID)
        ]);
        // 自分の事前レートを保存（レート変動表示用）
        myPreRating = leftRating?.rating ?? null;
        await Promise.all([
            applyRatingDisplay(document.getElementById('playerRating_1'), leftRating, document.getElementById('rankBadge_1'), document.getElementById('playerRankName_1')),
            applyRatingDisplay(document.getElementById('playerRating_2'), rightRating, document.getElementById('rankBadge_2'), document.getElementById('playerRankName_2'))
        ]);
    } catch (e) {
        console.warn("[Rating] レート表示取得失敗:", e);
    }
    // 称号は rating 取得失敗時も null で「未設定」表示になるよう try 外で呼ぶ
    cachedLeftRating = leftRating;
    cachedRightRating = rightRating;
    applyTitleDisplay(document.getElementById('playerTitles_1'), leftRating);
    applyTitleDisplay(document.getElementById('playerTitles_2'), rightRating);

    playerColor = playerLeft_Color;
         
    // 最後にルーム情報を再取得するクエリを設定
    querySnapshot = await getDocs(roomQuery());
}

// 自分のキャラ情報を表示する関数
async function dispP1Info(charaInfo, player_Name) {
    
    // 自分のキャラを左側に置く
    document.getElementById('playerName_1').innerText = player_Name; // プレイヤー名を表示
    document.getElementById('charaID_1').innerText = getCharaText(charaInfo.charaID, 'name') ?? charaInfo.name;
    playerLeft_chargeNum = charaInfo.charge;
    document.getElementById('charge_1').innerText = playerLeft_chargeNum;
    document.getElementById('Ability_1').innerText = getCharaText(charaInfo.charaID, 'Ability') ?? charaInfo.Ability;
    document.getElementById('AbilityDetail_1').innerText = getCharaText(charaInfo.charaID, 'AbilityDetail') ?? charaInfo.AbilityDetail;
    fitAbilityText(document.getElementById('Ability_1'));
    fitAbilityText(document.getElementById('AbilityDetail_1'));

    document.getElementById('chargeGageNow_1').innerText = 0; // チャージ量を表示
    document.getElementById('chargeGageMax_1').innerText = charaInfo.chargeMax; // チャージ量を表示
    
    playerLeft_AbilityUseTurn = charaInfo.AbilityUseTurn;
    playerLeft_Ability = charaInfo.process;
            
    // キャラクター画像を表示
    const thumbnailContainer = document.getElementById('thumbnailContainerP1');
    thumbnailContainer.innerHTML = ''; // 既存の内容をクリア
    img1.src = charaInfo.src; // 画像のURLを設定
    playerLeft_Image = charaInfo.src;
    img1.alt = charaInfo.name; // alt属性を設定
    img1.classList.add('character-thumbnail'); // 必要に応じてクラスを追加
    playerLeft_CutIn = charaInfo.AbilityCutImage;
    
    // 音声のURLをデータ属性として持たせる
    img1.setAttribute('data-voice', charaInfo.voice_ult); // 画像に音声のURLをセット
    
    // クリックイベントを追加
    img1.addEventListener('click', () => {
        if (!isTurnPlayer() || playerLeft_ChargeNow < 150) return;  // プレイヤーのターンとチャージが150以上かチェック
        if (playerLeft_AbilityUseTurn > turnCount) return;
        
        // 現在のキャラクターを選択/解除
        selectedCharacter = selectedCharacter ? false : true;

        // selectedCharacter の状態に応じてエフェクトを適用または解除
        if (selectedCharacter) {
            // もし音声が再生中なら、停止してリセット
            const currentlyPlayingSound = document.querySelector('audio');
            if (currentlyPlayingSound && !currentlyPlayingSound.paused) {
                currentlyPlayingSound.pause();  // 音声を停止
                currentlyPlayingSound.currentTime = 0;  // 再生位置をリセット
            }

            // エフェクトを適用
            img1.classList.add('glowing-effect');   // エフェクトを追加
            img1.classList.remove('ult-effect');   // 必殺技エフェクトを削除
            img1.classList.add('selected');        // 画像選択のためのクラスを追加

            // 音声を再生
            selectSoundUrl = img1.getAttribute('data-voice'); // 音声URLを取得
            selectSound = new Audio(selectSoundUrl); // Audioオブジェクトを作成
            selectSound.volume = getVoicePlaybackVolume();
            AbilityStandby.volume = getSystemVolume();
            AbilityStandby.play().catch(err => console.error('音声の再生に失敗しました:', err));
            
            nowCol = null;
            toggleSpecialMoveButton(selectedCharacter);
            
            // すでにハイライトが存在する場合は削除
            if (highlightedColumn) {
                highlightedColumn.remove();
            }
            
        } else {
            // エフェクトを解除
            img1.classList.remove('glowing-effect');  // エフェクトを削除
            img1.classList.add('ult-effect');          // 必殺技エフェクトを再適用
            img1.classList.remove('selected');        // 画像選択のクラスを削除

            nowCol = 3;
            toggleSpecialMoveButton(selectedCharacter);

            // すでにハイライトが存在する場合は削除
            if (highlightedColumn) {
                highlightedColumn.remove();
            }
            // 必要があれば、エフェクト解除時に音声を再生
            // ここではエフェクト解除時に音声を鳴らしたい場合、追加できます
        }
    });

    thumbnailContainer.appendChild(img1); // 画像を追加
}

// 退出ボタン：確認のうえ離脱扱い（resultType: "leave"）でキャラ選択へ戻る。レートには通常より大きいペナルティが入る
document.getElementById('leaveButton').addEventListener('click', async () => {
    const confirmed = window.confirm(t('leaveConfirm'));
    if (!confirmed) return;

    stopHeartbeats();
    await updateLeaveRooms(playerRight_ID); // 自分が抜けるので、勝者は相手
    window.location.href = 'select.html?mode=match';
});

document.getElementById('specialMoveButton').addEventListener('click', () => {
    
    // 「思考時間を19秒減少」(ult_downThinkingTime)は5回まで。2026-10-21にアベンチュリンはダイスロールに変わったので、
    // キャラIDではなく必殺技の種類で判定する(以前は >= 6 で6回使えていた)
    if (getCharacterDataByID(playerLeft_CharaID)?.process === 'ult_downThinkingTime' && playerLeft_UltCount >= 5) {
        // アベンチュリンの場合の専用処理
        // 通常状態に戻す
        nowCol = 3;
        toggleSpecialMoveButton(false); // ボタンを非表示にする
        
        img1.classList.remove('glowing-effect');  // エフェクトを削除
        img1.classList.remove('selected');        // 画像選択のクラスを削除
        selectedCharacter = selectedCharacter ? false : true;
        return;
    }
    
    if (playerLeft_CharaID === '005' && changeStone > 0){
        // 花火専用処理
        // 相手も花火で先に必殺技を使われた場合かぶせて使えない
        // 通常状態に戻す
        nowCol = 3;
        toggleSpecialMoveButton(false); // ボタンを非表示にする
        
        img1.classList.remove('glowing-effect');  // エフェクトを削除
        img1.classList.remove('selected');        // 画像選択のクラスを削除
        selectedCharacter = selectedCharacter ? false : true;
        return;
        
    }
    
    // 必殺技の処理をここに記述
    invokeAbility(playerLeft_Ability);
    
    // 通常状態に戻す
    nowCol = 3;
    toggleSpecialMoveButton(false); // ボタンを非表示にする
    
    img1.classList.remove('glowing-effect');  // エフェクトを削除
    img1.classList.remove('selected');        // 画像選択のクラスを削除
    selectedCharacter = selectedCharacter ? false : true;
    ultAfter = true;
});

// 相手のキャラ情報を表示する関数
async function dispP2Info(charaInfo, player_Name) {
    
    // 相手のキャラを右側に置く
    document.getElementById('playerName_2').innerText = player_Name; // プレイヤー名を表示
    document.getElementById('charaID_2').innerText = getCharaText(charaInfo.charaID, 'name') ?? charaInfo.name;
    playerRight_chargeNum = charaInfo.charge;
    document.getElementById('charge_2').innerText = playerRight_chargeNum;
    document.getElementById('Ability_2').innerText = getCharaText(charaInfo.charaID, 'Ability') ?? charaInfo.Ability;
    document.getElementById('AbilityDetail_2').innerText = getCharaText(charaInfo.charaID, 'AbilityDetail') ?? charaInfo.AbilityDetail;
    fitAbilityText(document.getElementById('Ability_2'));
    fitAbilityText(document.getElementById('AbilityDetail_2'));

    document.getElementById('chargeGageNow_2').innerText = 0; // チャージ量を表示
    document.getElementById('chargeGageMax_2').innerText = charaInfo.chargeMax; // チャージ量を表示
    
    playerRight_AbilityUseTurn = charaInfo.AbilityUseTurn;
    playerRight_Ability = charaInfo.process;
    
    // キャラクター画像を表示
    const thumbnailContainer = document.getElementById('thumbnailContainerP2');
    thumbnailContainer.innerHTML = ''; // 既存の内容をクリア
    const img2 = document.createElement('img');
    img2.src = charaInfo.src; // 画像のURLを設定
    playerRight_Image = charaInfo.src;
    img2.alt = charaInfo.name; // alt属性を設定
    img2.classList.add('character-thumbnail'); // 必要に応じてクラスを追加
    playerRight_CutIn = charaInfo.AbilityCutImage;
    
    // 音声のURLをデータ属性として持たせる
    img2.setAttribute('data-voice', charaInfo.voice_ult); // 画像に音声のURLをセット

    thumbnailContainer.appendChild(img2); // 画像を追加
}

// ページを閉じた・読み直した時は、ここでは退出を書かない(2026-10-25)。
// 以前は beforeunload / pagehide で退出(leave)を書いていたが、読み直しの時は書き込みと再入室が競争になり、
// 「退出の負け」になったり「同じ試合に戻れる」になったりしていた。スマホでは裏に回したページが勝手に
// 読み直されることもあるので、読み直しは必ず同じ試合に戻れるようにする。
// 本当に閉じた場合は、相手の画面の生存時刻の監視(startHeartbeat)が約1分で退出として扱う。

// winnerUid: 残ったプレイヤー(2026-10-22)。以前は status だけを書いていたため、退出した本人の画面も
// 「部屋が leave になった＝自分の勝ち」と判定して自分を勝者として書き込み、退出した側のレートが上がって
// 残った側が下がることがあった。勝者を一緒に書き、leave を受け取った側はそれに従う
async function updateLeaveRooms(winnerUid) {
    const roomsRef = collection(db, "connectRooms");
    const q = query(
        roomsRef,
        where("roomID", "==", roomID),
        where("status", "==", "in_progress")
    );

    const updates = {
        status: "leave",
        ...(winnerUid ? { winnerUid } : {}),
    };

    try {
        const querySnapshot = await getDocs(q);

        if (querySnapshot.empty) {
            return;
        }

        const updatePromises = querySnapshot.docs.map((docSnapshot) =>
            updateDoc(docSnapshot.ref, updates)
        );
        await Promise.all(updatePromises);

    } catch (error) {
        console.error("Firestoreの更新に失敗しました:", error);
    }
}

let leaveAlreadyTriggered = false; // 生存時刻の鮮度切れによるupdateLeaveRooms()の多重発火防止

// 対局中、自分の生存時刻を定期送信しつつ、相手の生存時刻の鮮度を監視する。
// watchRoomUpdates()開始後（roomID/player_info/firestoreRoomDocRef確定後）に1回呼ぶ。
function startHeartbeat() {
    stopHeartbeats();
    leaveAlreadyTriggered = false;

    const sendBeat = () => {
        if (document.visibilityState !== 'visible') return;
        if (isMatchFinalized || !firestoreRoomDocRef) return;
        // 直近に石を置いて生存時刻を送ったばかりなら、ハートビートは送らない
        if (Date.now() - lastBeatSentMs < HEARTBEAT_INTERVAL_MS - 2000) return;
        lastBeatSentMs = Date.now();
        const field = player_info === 'P1' ? 'player1_LastActive' : 'player2_LastActive';
        updateDoc(firestoreRoomDocRef, { [field]: serverTimestamp() }).catch((e) => {
            console.error("[heartbeat] failed:", e);
        });
    };
    sendBeat();
    heartbeatIntervalId = setInterval(sendBeat, HEARTBEAT_INTERVAL_MS);

    enemyStaleCheckIntervalId = setInterval(() => {
        if (isMatchFinalized || leaveAlreadyTriggered || enemyLastActiveMs == null) return;
        if (Date.now() - enemyLastActiveMs > STALE_THRESHOLD_MS) {
            leaveAlreadyTriggered = true;
            updateLeaveRooms(playerLeft_ID); // 相手が不在になったので、勝者は自分
        }
    }, 5000);
}

function stopHeartbeats() {
    if (heartbeatIntervalId) {
        clearInterval(heartbeatIntervalId);
        heartbeatIntervalId = null;
    }
    if (enemyStaleCheckIntervalId) {
        clearInterval(enemyStaleCheckIntervalId);
        enemyStaleCheckIntervalId = null;
    }
}

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && heartbeatIntervalId && firestoreRoomDocRef && !isMatchFinalized) {
        const field = player_info === 'P1' ? 'player1_LastActive' : 'player2_LastActive';
        updateDoc(firestoreRoomDocRef, { [field]: serverTimestamp() }).catch((e) => {
            console.error("[heartbeat] resume failed:", e);
        });
    }
});

async function deleteRoomByRoomID() {
    try {
        const q = roomQuery();

        // クエリを実行してドキュメントを取得
        const querySnapshot = await getDocs(q);

        if (querySnapshot.empty) {
            return; // 該当ドキュメントがない場合は終了
        }

        // クエリ結果のドキュメントを削除
        querySnapshot.forEach(async (doc) => {
            await deleteDoc(doc.ref);
        });
    } catch (error) {
        console.error("Error deleting room by roomID:", error);
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    // レート戦で相手が見つからずCPUと当たった場合(2026-10-25)は、対人戦の処理の代わりに cpuMatch.js で進める
    if (sessionStorage.getItem('connectCpuMatch')) {
        isMatchFinalized = true; // 退出の通知(notifyLeaveOnExit)など、対人戦の部屋の処理を動かさない
        (await import('./cpuMatch.js')).startCpuMatch();
        return;
    }

    // 設定ダイアログ（石カラー・必殺技演出強度・音量）
    // ★ 認証やマッチデータ取得とは無関係に動くため、それらより前に必ず初期化する
    //   （displayThumbnails等が失敗してもユーザーが設定画面に到達できるようにする）
    setupSettingsModal('settingsButton', 'settingsModal');
    bindSettingsUI(document.getElementById('settingsModal'), () => {
        // 石カラー変更時に即座に盤面を再描画
        init_drawBoard(true);
        disp_TopStone(turn, nowCol);
    }, () => {
        // 言語切替時: キャラ名・必殺技・称号を即時更新（applyLangの直後に確実に実行）
        if (charaInfo1) {
            const n = document.getElementById('charaID_1');
            if (n) n.innerText = getCharaText(charaInfo1.charaID, 'name') ?? charaInfo1.name;
            const a = document.getElementById('Ability_1');
            if (a) { a.innerText = getCharaText(charaInfo1.charaID, 'Ability') ?? charaInfo1.Ability; fitAbilityText(a); }
            const d = document.getElementById('AbilityDetail_1');
            if (d) { d.innerText = getCharaText(charaInfo1.charaID, 'AbilityDetail') ?? charaInfo1.AbilityDetail; fitAbilityText(d); }
        }
        if (charaInfo2) {
            const n = document.getElementById('charaID_2');
            if (n) n.innerText = getCharaText(charaInfo2.charaID, 'name') ?? charaInfo2.name;
            const a = document.getElementById('Ability_2');
            if (a) { a.innerText = getCharaText(charaInfo2.charaID, 'Ability') ?? charaInfo2.Ability; fitAbilityText(a); }
            const d = document.getElementById('AbilityDetail_2');
            if (d) { d.innerText = getCharaText(charaInfo2.charaID, 'AbilityDetail') ?? charaInfo2.AbilityDetail; fitAbilityText(d); }
        }
        refreshTitleDisplay(document.getElementById('playerTitles_1'));
        refreshTitleDisplay(document.getElementById('playerTitles_2'));
    });
    initLang();

    // Auth完了を待機（Security Rulesで auth != null が必要）
    try {
        await authReady;
    } catch (error) {
        console.error("[gameLogic] Auth failed:", error);
    }

    await displayThumbnails(); // サムネイルの表示

    backcolor_player(turn);
    watchRoomUpdates(); // リアルタイムのルーム更新を監視
    startHeartbeat(); // 自分の生存時刻送信＋相手の生存時刻監視（離脱検知）を開始

    // ================================================================
    // クリック・スライド・タッチ イベント管理
    // ④ PC: マウスドラッグ中にハイライト追従
    //    スマホ: タッチスライド中にハイライト追従
    // ================================================================
    let isMoving = false;
    let touchStartX = 0;  // ③ タップ判定用（スライドと区別）
    let touchStartY = 0;
    const TAP_THRESHOLD = 15; // px以内ならタップと判定

    // --- topCanvas: PC マウス操作 ---
    topCanvas.addEventListener("mousedown", (event) => {
        isMoving = true;
        lastSlideCol = -1; // ②スライド列リセット
        handleMoveColumn(event);
    });
    topCanvas.addEventListener("mousemove", (event) => {
        handleMoveColumnSilent(event); // クリックなしでもハイライト追従
    });
    topCanvas.addEventListener("mouseup", () => { isMoving = false; });

    // --- topCanvas: タッチ操作（スマホ）① 2タップ制 + ④ スライドでハイライト追従 ---
    topCanvas.addEventListener("touchstart", (event) => {
        event.preventDefault();
        isMoving = true;
        lastSlideCol = -1;
        touchStartX = event.touches[0].clientX;
        touchStartY = event.touches[0].clientY;
        handleMoveColumn(event);
    }, { passive: false });
    topCanvas.addEventListener("touchmove", (event) => {
        event.preventDefault();
        if (isMoving) handleMoveColumnSilent(event);
    }, { passive: false });
    topCanvas.addEventListener("touchend", (event) => {
        if (isMoving) {
            const touch = event.changedTouches[0];
            const dx = Math.abs(touch.clientX - touchStartX);
            const dy = Math.abs(touch.clientY - touchStartY);
            if (dx < TAP_THRESHOLD && dy < TAP_THRESHOLD) {
                if (getClickMode() === 'single') {
                    if (winningflg == 0) handleStoneDrop(event);
                } else {
                    handleTouchTap(event);
                }
            }
        }
        isMoving = false;
    });

    // --- topCanvas: クリック（モードに応じて即投下 or 列選択） ---
    topCanvas.addEventListener("click", (event) => {
        if (!selectedCharacter) {
            if (getClickMode() === 'single') {
                if (winningflg == 0) handleStoneDrop(event);
            } else {
                handleTouchTap(event);
            }
        }
    });

    // --- topCanvas: ダブルクリック（石を落とす） ---
    topCanvas.addEventListener("dblclick", (event) => {
        if (!selectedCharacter) {
            if (winningflg == 0){
                handleStoneDrop(event);
            }
        }
    });

    // --- canvas（盤面）: PC マウス操作 ---
    canvas.addEventListener("mousedown", (event) => {
        if (!selectedCharacter) {
            isMoving = true;
            lastSlideCol = -1; // ②スライド列リセット
            handleMoveColumn(event);
        }
    });
    canvas.addEventListener("mousemove", (event) => {
        if (!selectedCharacter) handleMoveColumnSilent(event); // クリックなしでもハイライト追従
    });
    canvas.addEventListener("mouseup", () => { isMoving = false; });

    // --- canvas: タッチ操作（スマホ）① 2タップ制 + ④ スライドでハイライト追従 ---
    canvas.addEventListener("touchstart", (event) => {
        if (!selectedCharacter) {
            event.preventDefault();
            isMoving = true;
            lastSlideCol = -1;
            touchStartX = event.touches[0].clientX;
            touchStartY = event.touches[0].clientY;
            handleMoveColumn(event);
        }
    }, { passive: false });
    canvas.addEventListener("touchmove", (event) => {
        if (!selectedCharacter) {
            event.preventDefault();
            if (isMoving) handleMoveColumnSilent(event);
        }
    }, { passive: false });
    canvas.addEventListener("touchend", (event) => {
        if (!selectedCharacter && isMoving) {
            const touch = event.changedTouches[0];
            const dx = Math.abs(touch.clientX - touchStartX);
            const dy = Math.abs(touch.clientY - touchStartY);
            if (dx < TAP_THRESHOLD && dy < TAP_THRESHOLD) {
                if (getClickMode() === 'single') {
                    if (winningflg == 0) handleStoneDrop(event);
                } else {
                    handleTouchTap(event);
                }
            }
        }
        isMoving = false;
    });

    // --- canvas: クリック（モードに応じて即投下 or 列選択） ---
    canvas.addEventListener("click", (event) => {
        if (!selectedCharacter) {
            if (getClickMode() === 'single') {
                if (winningflg == 0) handleStoneDrop(event);
            } else {
                handleTouchTap(event);
            }
        }
    });

    // --- canvas: ダブルクリック（石を落とす） ---
    canvas.addEventListener("dblclick", (event) => {
        if (!selectedCharacter) {
            if (winningflg == 0){
                handleStoneDrop(event);
            }
        }
    });
    
    loadTimeRemaining(); // 残り時間をローカルストレージから復元
    timeLimitTimer = setInterval(updateTimeLimit, 1000); // タイマーを開始
    
    // 初回クリックで音声を初期化
    document.addEventListener('click', initializeAudioPlayback, { once: true });
    
    // スライダーのイベントリスナーを設定
    setupSystemVolumeSlider(systemvolumeSlider);

    if (voicevolumeSlider) {
        const voiceHandler = (event) => {
            const newVolume = parseFloat(event.target.value) * VOICE_GAIN;
            if (selectSound) selectSound.volume = newVolume;
            if (pLeft_Attack) pLeft_Attack.volume = newVolume;
            if (pRight_Attack) pRight_Attack.volume = newVolume;
            if (pLeft_ult) pLeft_ult.volume = newVolume;
            if (pRight_ult) pRight_ult.volume = newVolume;
        };
        voicevolumeSlider.addEventListener('input', voiceHandler);
        voicevolumeSlider.addEventListener('change', voiceHandler); // iOS Safari対策
    }
});

function initializeAudioPlayback() {
    _initializeAudioPlayback([pLeft_Attack, pRight_Attack, pLeft_ult, pRight_ult]);
}

//------------------------------------------------------------------------------------------------

// スマホ時はCSS実寸レイアウト（transform:scale不使用）で盤面を最大化
const isMobileLayout = window.matchMedia('(max-width: 1024px)').matches;
let refreshBoardLayout; // 手動再計算用

if (isMobileLayout) {
    // スマホ: CSS実寸でレイアウト（transform:scaleを使わない）
    // 全体アスペクト比 770:(110+660+30)=770:800
    refreshBoardLayout = setupMobileBoardLayout('boardWrap', cellSize * cols, cellSize * rows, 110, 30, (scale) => {
        boardScale = scale;
    });
} else {
    // PC: transform:scale + 動的baseHeight
    refreshBoardLayout = setupScaledLayout('boardWrap', cellSize * cols, cellSize + cellSize * rows + 30, (scale) => {
        boardScale = scale;
    });
}


//------------------------------------------------------------------------------------------------

function highlightColumn(col) {
    // boardWrap の rect を基準に（canvas と同じ幅でスケール後の見た目座標）
    const boardWrap = document.getElementById('boardWrap');
    const wrapRect = boardWrap.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();

    // すでにハイライトが存在する場合は削除
    if (highlightedColumn) {
        highlightedColumn.remove();
    }

    // 新しいハイライト要素を作成
    highlightedColumn = document.createElement('div');
    highlightedColumn.classList.add('column', 'selected');

    // ハイライトのスタイルを設定（boardWrap基準でscale後の見た目座標を使用）
    const colWidth = wrapRect.width / cols;
    highlightedColumn.style.position = 'fixed';
    highlightedColumn.style.width = `${colWidth}px`;
    highlightedColumn.style.height = `${canvasRect.height}px`;
    highlightedColumn.style.left = `${wrapRect.left + col * colWidth}px`;
    highlightedColumn.style.top = `${canvasRect.top}px`;
    highlightedColumn.style.pointerEvents = 'none';

    // 背景色とシャドウ色を動的に設定
    let shadowColor;
    let backgroundColor;

    if (selectedCharacter) {
        if (playerColor === 'red') {
            shadowColor = 'rgba(255, 0, 0, 0.6)';
            backgroundColor = 'rgba(255, 0, 0, 0.2)';
        } else {
            shadowColor = 'rgba(255, 255, 0, 0.6)';
            backgroundColor = 'rgba(255, 255, 0, 0.2)';
        }
    } else {
        shadowColor = 'rgba(0, 255, 0, 0.6)';
        backgroundColor = 'rgba(0, 255, 0, 0.2)';
    }

    highlightedColumn.style.backgroundColor = backgroundColor;
    highlightedColumn.style.setProperty('--shadow-color', shadowColor); // カスタムプロパティを設定

    // ボード全体の親要素に追加
    document.body.appendChild(highlightedColumn);
}

// handleMoveColumnを更新して列の強調表示を追加
// ③ boardWrap.getBoundingClientRect() 基準で列判定（transform:scale()補正対応）
function handleMoveColumn(event) {
    // ターンプレイヤーか確認
    if (isTurnPlayer()) {
        moveSound.play();
        const col = getColumnFromEvent(event);
        if (col < 0 || col >= cols) return; // 範囲外は無視

        // 列の強調表示
        highlightColumn(col);

        // 石を移動
        moveStoneToColumn(col);
    }
}

// ② スライド中にハイライト更新 + 列が変わった瞬間だけSEを鳴らす
function handleMoveColumnSilent(event) {
    if (isTurnPlayer()) {
        const col = getColumnFromEvent(event);
        if (col < 0 || col >= cols) return;
        // ② 列が変わった時だけSEを鳴らす（同じ列なら連打しない）
        if (col !== lastSlideCol) {
            lastSlideCol = col;
            moveSound.currentTime = 0;
            moveSound.play().catch(() => {});
        }
        highlightColumn(col);
        moveStoneToColumn(col);
    }
}

// ③ イベント座標から列番号を取得（boardWrap基準・scale補正あり）
function getColumnFromEvent(event) {
    // タッチイベントの場合は touches[0] / changedTouches[0] から座標を取得
    // touchend では touches が空なので changedTouches を使う
    const clientX = event.touches && event.touches.length > 0
        ? event.touches[0].clientX
        : event.changedTouches && event.changedTouches.length > 0
            ? event.changedTouches[0].clientX
            : event.clientX;
    const boardWrap = document.getElementById('boardWrap');
    const rect = boardWrap.getBoundingClientRect();
    // rect は scale 適用後の見た目座標なので、そのまま使える
    // scale 後の1列幅 = rect.width / cols
    const col = Math.floor((clientX - rect.left) / (rect.width / cols));

    // デバッグログ（スマホ時のみ）
    if (isMobileLayout) {
    }
    return col;
}

// ① スマホ2タップ制：1回目=ハイライト更新、2回目同列=石投下
function handleTouchTap(event) {
    if (!isTurnPlayer()) return;
    if (winningflg != 0) return;

    const col = getColumnFromEvent(event);
    if (col < 0 || col >= cols) return;

    if (pendingDropCol === col) {
        // 2回目タップ：同じ列 → 石を落とす（連打ロック）
        if (dropInProgress) return;
        pendingDropCol = -1;
        dropInProgress = true;
        canvas.style.pointerEvents = 'none';
        topCanvas.style.pointerEvents = 'none';
        dropStone(col).finally(() => {
            dropInProgress = false;
            canvas.style.pointerEvents = 'auto';
            topCanvas.style.pointerEvents = 'auto';
        });
    } else {
        // 1回目タップ（or 別列タップ）：ハイライト更新のみ
        pendingDropCol = col;
        highlightColumn(col);
        moveStoneToColumn(col);
    }
}

// 石を移動させる関数
function moveStoneToColumn(col) {
    // colの位置に石を表示
    nowCol = col;
    
    disp_TopStone(turn, nowCol); // 上部の石の状態を更新
}

//------------------------------------------------------------------------------------------------

async function watchRoomUpdates() {
    const q = roomQuery();

    onSnapshot(q, async (snapshot) => {
        if (snapshot.empty) {
            // P2: ドキュメント削除を検知（P1がTransaction後に削除）
            return;
        }

        // BO3確定後は全処理をスキップ（レート確定の待ち受けは recordMyAchievementsWhenRated が行う）
        if (isMatchFinalized) return;

        snapshot.forEach(async (doc) => {
            const data = doc.data();
            updateOpponentSkin(data);

            // 相手のハートビート（生存時刻）を記録。一定時間更新が無ければ離脱とみなす
            const enemyField = player_info === 'P1' ? data.player2_LastActive : data.player1_LastActive;
            if (enemyField?.toMillis) {
                enemyLastActiveMs = enemyField.toMillis();
            }

            // 部屋のステータスが "leave" になった場合の処理
            if (data.status === "leave") {
                if (isMatchFinalized) return;
                // 自分が抜けた側なら何もしない(勝者は相手。決着の書き込みは残った相手が行う)
                if (data.winnerUid && data.winnerUid !== playerLeft_ID) return;
                isMatchFinalized = true;

                // レーティング更新（leave扱い：自分が勝者）
                await handleBO3Final(playerLeft_Color, "leave");

                // 試合を終了してキャラクター画面に戻す処理
                displayLeaveMessage();
                return;
            }

            const isCleaner = (player_info === "P1");

            const myTimeout =
              (player_info === "P1")
                ? (data.player1_TimeoutCount ?? 0)
                : (data.player2_TimeoutCount ?? 0);

            const enemyTimeout =
              (player_info === "P1")
                ? (data.player2_TimeoutCount ?? 0)
                : (data.player1_TimeoutCount ?? 0);

            if (enemyTimeout >= 2) {
              if (isMatchFinalized) return;
              isMatchFinalized = true;
              // レーティング更新（timeout扱い：自分が勝者）
              await handleBO3Final(playerLeft_Color, "timeout");
              displayVictory(playerLeft_Color);
              return;
            }

            if (myTimeout >= 2) {
              if (isMatchFinalized) return;
              isMatchFinalized = true;
              // レーティング更新（timeout扱い：相手が勝者）
              await handleBO3Final(playerRight_Color, "timeout");
              displayVictory(playerRight_Color);
              return;
            }

            // 銀狼LV.999 必殺技による試合終了（非発動者クライアントが検知）
            if (data.abilityState?.silverwolfMatchWinner && !isMatchFinalized) {
              isMatchFinalized = true;
              const winnerColor = data.abilityState?.silverwolfMatchWinner;
              const isStraightWin = winnerColor === 'red' ? yellow_Win === 0 : red_Win === 0;
              await handleBO3Final(winnerColor, "normal", { isStraightWin, isComebackWin: false });
              displayVictory(winnerColor);
              return;
            }

            // アベンチュリンのダイスロール: 相手が振った出目を、こちらの画面でも同じように転がして見せる(2026-10-21)
            // turnCount が変わらない書き込みなので、下の「turnCountが変わらない更新はスキップ」より前で見る
            {
                const dice = data.abilityState?.dice;
                if (!diceSeen) {
                    diceSeen = true;
                    lastDiceSeq = dice?.seq ?? null;
                } else if (dice && dice.seq !== lastDiceSeq) {
                    lastDiceSeq = dice.seq;
                    if (dice.by !== player_info) enqueueFx(() => playDiceRoll(document.getElementById('boardWrap'), dice.n));
                }
            }

            // 相手の必殺技(2026-10-22): 必殺技の書き込みは turnCount を変えないため、下のスキップより前で見る。
            // 以前はここで見ていなかったので、相手の画面ではカットインも石の変化も、次に石を落とすまで出なかった
            if (!fxSeen) {
                fxSeen = true;
                lastFxSeq = data.abilityState?.fx?.seq ?? null;
            }
            if (!isInitialLoad && winningflg !== 1 && data.turnCount === turnCount) {
                // ゲージ: 相手の必殺技のチャージ消費などを、ターンが変わるのを待たずに反映する
                const enemyCharge = player_info === 'P1' ? data.player2_ChargeNow : data.player1_ChargeNow;
                const myCharge = player_info === 'P1' ? data.player1_ChargeNow : data.player2_ChargeNow;
                if ((enemyCharge != null && enemyCharge !== playerRight_ChargeNow) || (data.turn !== player_info && myCharge != null && myCharge !== playerLeft_ChargeNow)) {
                    if (enemyCharge != null) playerRight_ChargeNow = enemyCharge;
                    if (data.turn !== player_info && myCharge != null) playerLeft_ChargeNow = myCharge;
                    updateGauge();
                }
                const enemyUlt = player_info === 'P1' ? data.player2_UltCount : data.player1_UltCount;
                if (enemyUlt != null && enemyUlt !== playerRight_UltCount) {
                    playerRight_UltCount = enemyUlt;
                    enqueueFx(async () => { isTurnPlayerUltVoice(); await showCutIn(); });
                }
                // 銀狼LV.999 の必殺技などで、石を置かずにポイントが増えた時(手番は変わらない)
                {
                    const serverRed = data.red_Win ?? 0;
                    const serverYellow = data.yellow_Win ?? 0;
                    if (serverRed > red_Win || serverYellow > yellow_Win) {
                        red_Win = Math.max(red_Win, serverRed);
                        yellow_Win = Math.max(yellow_Win, serverYellow);
                        enqueueFx(async () => {
                            if (playerLeft_Color === 'red') updateWinLabels(red_Win, yellow_Win);
                            else updateWinLabels(yellow_Win, red_Win);
                        });
                    }
                }
                const fx = data.abilityState?.fx;
                const after = data.stones || {};
                const bombState = data.abilityState?.bomb || null;
                if (fx && fx.seq !== lastFxSeq && fx.by !== player_info) {
                    // 相手が使った必殺技の演出を、こちらでも同じように再生する
                    lastFxSeq = fx.seq;
                    enqueueFx(async () => { pvpBomb = bombState; await playUltFx(fx, stonesData || {}, after); });
                } else if (data.turn !== player_info && JSON.stringify(after) !== JSON.stringify(stonesData || {})) {
                    // 演出の指定がない盤面の変化(ケリュドラの追加投下など)は、そのまま反映する
                    enqueueFx(async () => { pvpBomb = bombState; stonesData = after; init_drawBoard(true); });
                } else if (JSON.stringify(bombState) !== JSON.stringify(pvpBomb)) {
                    // 爆弾の残りターンの数字だけが変わった時
                    enqueueFx(async () => { pvpBomb = bombState; init_drawBoard(true); });
                }
            }

            // ハートビート等でturnCountが変わらない更新はゲーム処理を全スキップ
            // （showTurnLabel/resetTimeLimit/init_drawBoard等の誤発火を防止）
            if (isInitialLoad) {
                isInitialLoad = false;
            } else if (data.turnCount === turnCount) {
                return;
            }

            // ラウンドリセット処理中（showWinner + deleteStonesAndUpdate 実行中）は再入をスキップ。
            // ★ turnCount の更新は winningflg===0 のときだけ行う。
            //   winningflg===1 中にスキップした onSnapshot（例: turnCount:1）は
            //   turnCount_local を変えずに保持し、winningflg=0 になった後に
            //   改めて「turnCount が変わった通知」として正常処理させるため。
            if (winningflg === 1) {
                return;
            }
            // 相手の必殺技の演出が流れている間は、終わってから次の手を反映する(万一止まっても15秒で先に進む)
            await Promise.race([fxChain, wait(15000)]);
            turnCount = data.turnCount;

            playerLeft_ChargeNow = player_info === 'P1' ? data.player1_ChargeNow : data.player2_ChargeNow;
            playerRight_ChargeNow = player_info === 'P1' ? data.player2_ChargeNow : data.player1_ChargeNow;

            // ② TimeLimit・turn を Firestore の最新値で更新（resetTimeLimit より先に実行）
            playerLeft_TimeLimit = player_info === 'P1' ? data.player1_TimeLimit : data.player2_TimeLimit;
            playerRight_TimeLimit = player_info === 'P1' ? data.player2_TimeLimit : data.player1_TimeLimit;
            turn = data.turn; // ② resetTimeLimit 内の isTurnPlayer() が正しいターンで判定できるよう先に更新

            resetTimeLimit();
            if (highlightedColumn) {
                highlightedColumn.remove();
            }
            
            // 相手がULTを使ったときにカットインだけでも出したいなぁ
            let check_UltCount = player_info === 'P1' ? data.player2_UltCount : data.player1_UltCount;
            
            
            // 普段は相手の必殺技を上の「turnCount が同じ更新」で受け取る。ここに来るのは、その更新を
            // 見逃した時(必殺技でそのままラウンドが決着した時など)だけ。
            // 以前はカットインを出して return していたため、この更新のゲージや盤面が反映されず、
            // 相手の画面では1ターンの間ゲージが古いままで、次のラウンドの最初に遅れてカットインが出ていた(2026-10-25)
            if (playerRight_UltCount !== check_UltCount) {
                playerRight_UltCount = check_UltCount;
                if (data.turnCount > 1) {
                    isTurnPlayerUltVoice();
                    disp_TopStone(turn, nowCol);
                    await showCutIn();
                }
            }
            playerRight_UltCount = player_info === 'P1' ? data.player2_UltCount : data.player1_UltCount;
            
            // ターン変化検知（クロスターンエフェクト用）
            const turnJustChanged = (pvpPrevTurn !== data.turn);
            const turnJustChangedToMe = (turnJustChanged && data.turn === player_info);
            pvpPrevTurn = data.turn;

            // 銀狼ULT等による直接ポイント加算をターン変更時に同期（checkWin非経由の加点）
            if (turnJustChanged) {
                const serverRed = data.red_Win ?? 0;
                const serverYellow = data.yellow_Win ?? 0;
                if (serverRed > red_Win || serverYellow > yellow_Win) {
                    red_Win = Math.max(red_Win, serverRed);
                    yellow_Win = Math.max(yellow_Win, serverYellow);
                    if (playerLeft_Color === 'red') {
                        updateWinLabels(red_Win, yellow_Win);
                    } else {
                        updateWinLabels(yellow_Win, red_Win);
                    }
                }
            }

            // クロスターンエフェクト状態をFirestoreから同期
            pvpZhongliBlocked = data.abilityState?.zhongliBlocked || null;
            pvpZhongliTurnsLeft = data.abilityState?.zhongliTurnsLeft || 0;
            pvpZhongliCasterColor = data.abilityState?.zhongliCasterColor || null;
            pvpDurinPending = data.abilityState?.durinPending || false;
            pvpDurinCasterColor = data.abilityState?.durinCasterColor || null;
            pvpCerluaActive = data.abilityState?.cerluaActive || false;
            pvpCerluaCasterColor = data.abilityState?.cerluaCasterColor || null;
            pvpBomb = data.abilityState?.bomb || null;
            // 自分の番でなくなったら、使わずに終わった「反転の一手」は消す(時間切れなど)
            if (data.turn !== player_info) pvpFlipTouchPending = false;

            stonesData = data.stones || {};
            turn = data.turn;
            changeStone = data.changeStone;

            if (!ultAfter) init_drawBoard();
            updateGauge();
            
            // 全てのフィールドが埋まっているときはランダムな列を削除する
            handleFullBoard(stonesData);

            
            let stoneUpdated = false;
            
            for (const key in stonesData) {
              if (stonesData[key].turnCount === turnCount - 1 && !ultAfter) {
                const [column, row] = key.split('_').map(Number);
                const color = stonesData[key].color;

                // 相手の石なら、相手の石置きエフェクト(自分の石は dropStone で出す)
                animateStoneDrop(column, row, color, color !== playerLeft_Color ? OPP_COS.fx : '');
                stoneUpdated = true;

                // 相手の手ならボイス
                const myColor = playerLeft_Color;
                const isEnemyMove = (color !== myColor);

                if (isEnemyMove) {
                  // ① 相手の攻撃ボイス（デバッグログ付き）
                  if (pRight_Attack) {
                    pRight_Attack.currentTime = 0;
                    pRight_Attack.play().then(() => {
                    }).catch((err) => {
                      console.warn('[Voice] 相手攻撃ボイス再生失敗', { err: err.message, src: pRight_Attack.src, turn, color });
                    });
                  } else {
                    console.warn('[Voice] pRight_Attack が未設定');
                  }
                  // 石が落ちた音
                  moveSound.currentTime = 0;
                  moveSound.play().catch(()=>{});
                }
              }
            }

            // 勝利した色の石を格納する。
            const result = checkWin(stonesData);
            
            if ((result.red || result.yellow)) {
            
                
                // 勝敗ラベル表示中は石を落とせないようにフラグを立てる。
                winningflg = 1;
                
                if (result.red && result.yellow) {


                    // ◆引き分け
                    await Promise.all([
                        highlightWinningCells(result.red),
                        highlightWinningCells(result.yellow)
                    ]);

                    red_Win += 1;
                    yellow_Win += 1;
                    if (playerLeft_Color === 'red') {
                        updateWinLabels(red_Win, yellow_Win);
                    } else {
                        updateWinLabels(yellow_Win, red_Win);
                    }

                    // DRAWの場合はランダムで先行後攻を決める
                    startP = (crypto.getRandomValues(new Uint8Array(1))[0] % 2) === 0 ? 'P1' : 'P2';
                    
                } else if (result.red && !result.yellow) {
                
                    
                    // ◆赤が勝ち
                    await highlightWinningCells(result.red);
                    red_Win += 1;
                    if (playerLeft_Color === 'red') {
                        startP = player_info === 'P1' ? 'P2' : 'P1';
                        
                        // ラベル更新
                        updateWinLabels(red_Win, yellow_Win);
            
                    } else {
                        startP = player_info;
                        // ラベル更新
                        updateWinLabels(yellow_Win, red_Win);
            
                    }
                } else if (!result.red && result.yellow) {
                
                    
                    // ◆黄が勝ち   
                    await highlightWinningCells(result.yellow);
                    
                    yellow_Win += 1;
                    if (playerLeft_Color === 'yellow') {
                        startP = player_info === 'P1' ? 'P2' : 'P1';
                        // ラベル更新
                        updateWinLabels(yellow_Win, red_Win);
            
                    } else {
                        startP = player_info;
                        // ラベル更新
                        updateWinLabels(red_Win, yellow_Win);
            
                    }
                }

                // 0-2の劣勢を記録（アチーブメント「大逆転」判定用。このラウンド更新後の値で判定する）
                if (red_Win === 0 && yellow_Win === 2) redComebackFromDown02 = true;
                if (yellow_Win === 0 && red_Win === 2) yellowComebackFromDown02 = true;

                // 勝利したときのラベル表示（YOU WIN:YOU LOSE）
                await showWinner(result);
                
            } 
            
            if (red_Win === 3 || yellow_Win === 3) {
                // 二重発火防止
                if (isMatchFinalized) {
                    return;
                }
                isMatchFinalized = true;


                // 引き分けで両者同時に3点到達（マッチドロー）
                if (red_Win === 3 && yellow_Win === 3) {
                    resetTimeLimit();
                    await handleBO3MatchDraw();
                    displayMatchDraw();
                    return;
                }

                const winningColor = red_Win === 3 ? "red" : "yellow";
                const isStraightWin = winningColor === "red" ? yellow_Win === 0 : red_Win === 0;
                const isComebackWin = winningColor === "red" ? redComebackFromDown02 : yellowComebackFromDown02;

                // レーティング更新処理（ranked のみ）
                await handleBO3Final(winningColor, "normal", { isStraightWin, isComebackWin });

                displayVictory(winningColor); // 勝利画面を表示
                resetTimeLimit();
                return; // この後の処理をスキップ
            }
            
            // ラウンドリセット処理（P1/P2 両方が実行）
            // 連続ポイントの根本原因は turnCount の早期更新だったため（v1.25.6 で修正済み）、
            // 「P1 のみ書き込み」制限は不要。両方が書いても Firestore ルールは通る。
            if (result.red || result.yellow) {


                try {
                    await deleteStonesAndUpdate();
                } catch (error) {
                    console.error("[ラウンドリセット] Firestore 書き込み失敗。winningflg=1 を維持:", error);
                    return; // winningflg = 1 のまま（再入防止）
                }

                turn = startP;
                stonesData = {};
                turnCount = 1;
                disp_DeleteStone();
                resetTimeLimit();
                showTurnLabel();
                disp_TopStone(turn, nowCol);
                init_drawBoard();
                winningflg = 0;
                syncGaugesFromRoom();


            } else {
                // クロスターンエフェクトを処理（勝利なしのターン切替時）
                await processPvpCrossTurnEffects(turnJustChangedToMe);

                // 鍾離封鎖列のオーバーレイ表示を更新
                updateZhongliBlockOverlays();

                showTurnLabel();
                disp_TopStone(turn, nowCol);
            }

            // 初期化処理
            if (!ultAfter) loadTimeRemaining(); // ページ読み込み時に保存されている残り時間を取得
            createMemoryMarks();  // メモリ線を作成
            //updateTimeLimit();    // タイムリミットの更新開始

            
        });
    });
}

// 新しいラウンドの始めに、ゲージと必殺技の回数を部屋の最新の値に合わせる(2026-10-25)。
// 必殺技でそのままラウンドが決着した時、相手の画面では次の手が来るまでゲージが古いままだったため。
// 読み取りは1ラウンドに1回だけ。
async function syncGaugesFromRoom() {
    if (!firestoreRoomDocRef) return;
    try {
        const snap = await getDoc(firestoreRoomDocRef);
        if (!snap.exists() || winningflg === 1) return;
        const d = snap.data();

        const theirs = player_info === 'P1' ? 'player2' : 'player1';
        // 自分のゲージは自分の画面が正しいので触らない(読み取りの間に自分が石を置くと古い値に戻るため)
        if (d[`${theirs}_ChargeNow`] != null) playerRight_ChargeNow = d[`${theirs}_ChargeNow`];
        if (d[`${theirs}_UltCount`] != null) playerRight_UltCount = d[`${theirs}_UltCount`];
        updateGauge();
    } catch (e) {
        console.warn('[gauge] 部屋の値で合わせ直せませんでした', e);
    }
}

async function deleteStonesAndUpdate() {
    // ラウンドリセット時にクロスターンエフェクトもクリアする
    pvpZhongliBlocked = null;
    pvpZhongliTurnsLeft = 0;
    pvpZhongliCasterColor = null;
    pvpZhongliOverlays.forEach(el => el.remove());
    pvpZhongliOverlays = [];
    pvpDurinPending = false;
    pvpDurinCasterColor = null;
    pvpCerluaActive = false;
    pvpCerluaCasterColor = null;
    pvpBomb = null;
    pvpFlipTouchPending = false;

    const q = roomQuery();
    const updates = {
        stones: {},                  // stonesのリセット
        turnCount: 1,                // ターンカウントのリセット
        startP: startP,
        turn: startP,
        red_Win: red_Win,        // 赤プレイヤー勝利数
        yellow_Win: yellow_Win,         // 黄プレイヤー勝利数
        changeStone: 0,
        'abilityState.zhongliBlocked': null,
        'abilityState.zhongliTurnsLeft': 0,
        'abilityState.zhongliCasterColor': null,
        'abilityState.durinPending': false,
        'abilityState.durinCasterColor': null,
        'abilityState.cerluaActive': false,
        'abilityState.cerluaCasterColor': null,
        'abilityState.bomb': null
    };

    try {
        // query で取得したドキュメントに対して更新を行う
        const querySnapshot = await getDocs(q);
        if (!querySnapshot.empty) {
            // ドキュメントが存在する場合は updateDoc または setDoc を実行
            for (const docSnapshot of querySnapshot.docs) {
                await updateDoc(docSnapshot.ref, updates);
            }
        } else {
        }
    } catch (error) {
        console.error("Firestoreの更新に失敗しました:", error);
        throw error; // 呼び出し元で winningflg=1 を維持させるため伝播
    }
}

// 2秒待つ関数
function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}


// ターンを表示するための関数
// hex色("#rrggbb")をrgba()文字列に変換する（設定で選んだ石カラーをグラデーションに反映するため）
function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

async function showTurnLabel() {
  const turnLabel = document.getElementById("turnLabel");

  const isMyTurn = isTurnPlayer();
  const turnlbl = isMyTurn ? t('turnYours') : t('turnOpponent');

  // ★ここが本体：今ターンの色を決める
  const turnColor = (turn === player_info) ? playerLeft_Color : playerRight_Color;
  const turnHex = getDisplayColor(turnColor);

  turnLabel.style.background =
    `linear-gradient(90deg, ${hexToRgba(turnHex, 0.8)}, ${hexToRgba(turnHex, 0.5)})`;

  turnLabel.innerHTML = `${turnlbl} <br> ${t('turnNum').replace('{n}', turnCount)}`;

  // フェードイン
  turnLabel.style.display = "block";
  setTimeout(() => (turnLabel.style.opacity = 1), 10);

  // 1秒後にフェードアウト
  setTimeout(() => (turnLabel.style.opacity = 0), 1000);

  // 非表示
  setTimeout(() => (turnLabel.style.display = "none"), 1500);
}

function handleStoneDrop(event) {
    // ターンプレイヤーか確認 + 連打ロック（チェックとロックは同期的に行うことで多重実行を防ぐ）
    if (!isTurnPlayer() || dropInProgress) return;
    dropInProgress = true;
    // ロックと同時にクリックイベント自体を止める（キューイングされた連打が後で消化されるのを防ぐ）
    canvas.style.pointerEvents = 'none';
    topCanvas.style.pointerEvents = 'none';
    dropStone(nowCol).finally(() => {
        dropInProgress = false;
        canvas.style.pointerEvents = 'auto';
        topCanvas.style.pointerEvents = 'auto';
    });
}

// ターンプレイヤーか確認する関数
function isTurnPlayer() {
    return (player_info === turn); 
}

// ターンプレイヤーか確認する関数
function isTurnChargeNum(player) {
    let rtnNum = 0;
    if (player_info === player) {
        rtnNum = playerLeft_chargeNum;
    } else {
        rtnNum = playerRight_chargeNum;
    }
    return rtnNum;
}

function checkIfAllColumnsFull(stonesData) {
    const columns = [0, 1, 2, 3, 4, 5, 6]; // 確認する列番号

    // すべての列に対して確認
    for (let column of columns) {
        const availableRow = findAvailableRow(column, stonesData);
        
        // もし1つでも空いている行があれば、全て埋まっていないことになる
        if (availableRow !== -1) {
            return false; // 少なくとも1つの列が空いている
        }
    }

    // すべての列が埋まっている
    return true;
}

function handleFullBoard(stonesData) {
    if (checkIfAllColumnsFull(stonesData)) {
        ult_randomVerticalAllDelete();
        return;
        
    } else {
    }
}

// 1. 指定カラムの一番下を調べる関数
function findAvailableRow(column, stonesData) {
    let row = 0;
    while (row < rows && stonesData[`${column}_${row}`] == null) {
        row++;
    }
    return row - 1; // 最後に石を置ける行を返す
}

// attackType: 1=通常, 2=必殺技等, 3=時間切れ
async function dropStone(column, attackType = 1) {

  // 鍾離封鎖中の列には投下不可（相手が発動した場合のみ自分に適用）
  if (pvpZhongliBlocked && pvpZhongliBlocked.includes(column) && pvpZhongliCasterColor !== playerLeft_Color) return;
  // ダイスロールの演出・効果の処理中は通常の投下をしない
  if (diceInProgress && attackType === 1) return;

  let color = playerLeft_Color;
  if (changeStone > 0) {
    color = color === 'red' ? 'yellow' : 'red';
  }

  const row = await findAvailableRow(column, stonesData);
  if (row < 0) return;

  // 反転の一手(フリーナ): 置く石は相手の色で落とす。左右の反転は書き込み後に描き直す
  const flipping = pvpFlipTouchPending && attackType === 1;
  animateStoneDrop(column, row, flipping ? otherColor(color) : color, MY_COS.fx);

  const chargeNum = isTurnChargeNum(turn);

  // ★ attackType を渡す
  await updateRoomWithStone(column, row, color, turnCount, chargeNum, attackType);

  // ★ サウンドは「通常攻撃のみ」
  if (attackType === 1 && !ultAfter) {
    pLeft_Attack.currentTime = 0;
    pLeft_Attack.play();

    updateGauge();
    chargeSound.currentTime = 0;
    chargeSound.play();

  } else {
    if (ultAfter) {
      ultAfter = false;
    }
  }

  await wait(1000);
  // 必殺技の直後の一手は盤面の描き直しを飛ばすので、反転の一手の結果はここで自分の画面に描く。
  // 以前は相手が次の石を置くまで、自分の画面だけ反転前の色のままだった(2026-10-25)
  if (flipShownStones) {
    const shown = flipShownStones;
    flipShownStones = null;
    // ラウンドが終わって盤面が消えた後や、相手がもう次の手を打った後は描かない
    if (winningflg !== 1 && turnCount <= shown.turnCount + 1 && stonesData && stonesData[`${column}_${row}`]) {
      stonesData = shown.stones;
      init_drawBoard(true);
    }
  }
}

function isTurnPlayerAttackVoice() {
    if (isTurnPlayer()) {
        pLeft_Attack.play().catch((error) => {
            console.error("Failed to play left attack voice:", error);
        });
    } else {
        pRight_Attack.play().catch((error) => {
            console.error("Failed to play right attack voice:", error);
        });
    }
}

function isTurnPlayerUltVoice() {
    if (isTurnPlayer()) {
        pLeft_ult.play().catch((error) => {
            console.error("Failed to play left ult voice:", error);
        });
    } else {
        pRight_ult.play().catch((error) => {
            console.error("Failed to play right ult voice:", error);
        });
    }
}


async function updateRoomWithStone(column, row, playerColor, turnCount, chargeNum, attackType) {

  if (attackType === 3) {
    await updateRoomWithStone_timeoutTx(column, playerColor);
    return;
  }
  
  const q = roomQuery();
  const querySnapshot = await getDocs(q);
  
  if (querySnapshot.empty) return;

  for (const docSnap of querySnapshot.docs) {

    const roomData = docSnap.data();

    let p1_chargeNow, p2_chargeNow, p1_UltCount, p2_UltCount;

    // 次のターン（基本は交代）
    let nextTurn = (roomData.turn === "P1") ? "P2" : "P1";


    // ★changeStoneはローカルで持つ（安全）
    let nextChangeStone = roomData.changeStone ?? 0;

    if (attackType === 2) {
      // ULT攻撃

      [p1_chargeNow, p2_chargeNow] = await getcharge(roomData, false);
      // UltCount の加算は ult_CntUP() で済み。ここでは現在値を取得するだけ
      [p1_UltCount, p2_UltCount] = await getUltCount(roomData, true);
      nextChangeStone = roomData.changeStone ?? 0;

      // 必殺技による追加投下(ホタル。サフェルがホタルを模倣した時も)はターンを続ける。
      // 以前は playerLeft_CharaID === "009" の時だけで、サフェルの模倣ではターンが相手に渡っていた(2026-10-21)
      nextTurn = (nextTurn === "P1") ? "P2" : "P1";

    } else if (ultAfter) {
      // 必殺技直後の通常攻撃

      [p1_chargeNow, p2_chargeNow] = await getcharge(roomData);
      [p1_UltCount, p2_UltCount] = await getUltCount(roomData);
      nextChangeStone = (roomData.changeStone ?? 0) > 0 ? (roomData.changeStone - 1) : 0;

    } else {
      // 通常攻撃 or 時間切れ
      [p1_chargeNow, p2_chargeNow] = await getcharge(roomData);
      [p1_UltCount, p2_UltCount] = await getUltCount(roomData);
      nextChangeStone = (roomData.changeStone ?? 0) > 0 ? (roomData.changeStone - 1) : 0;
    }
    if (roomData.turn !== player_info) {
      console.warn("自分のターンじゃないので中断");
      continue;
    }
    const stones = roomData.stones || {};
    if (stones[`${column}_${row}`]) {
      console.warn("row競合検知: サーバー上では埋まってたので中断");
      continue;
    }

    const currentTurnCount = roomData.turnCount ?? 1;

    // 反転の一手(2026-10-21): 置いた石の左右の色を反転し、置いた石自身も相手の色にする。
    // 同じ書き込みに入れるので、相手の画面でも途中の盤面は見えない
    let flipPayload = {};
    let flipColor = false;
    if (pvpFlipTouchPending && attackType === 1) {
      for (const key of flipTouchNeighbors(column, row, rows, cols)) {
        if (stones[key]) flipPayload[`stones.${key}.color`] = otherColor(stones[key].color);
      }
      flipColor = true;
      pvpFlipTouchPending = false;
      // 書き込み後の盤面(自分の画面に描く用)
      const shown = { ...stones };
      for (const [path, c] of Object.entries(flipPayload)) {
        const key = path.split('.')[1];
        shown[key] = { ...shown[key], color: c };
      }
      shown[`${column}_${row}`] = { color: otherColor(playerColor), turnCount: currentTurnCount };
      flipShownStones = { stones: shown, turnCount: currentTurnCount };
    }

    const updatePayload = {
      player1_ChargeNow: p1_chargeNow,
      player1_UltCount: p1_UltCount,
      player2_ChargeNow: p2_chargeNow,
      player2_UltCount: p2_UltCount,
      [`stones.${column}_${row}`]: {
        color: flipColor ? otherColor(playerColor) : playerColor,
        turnCount: currentTurnCount
      },
      ...flipPayload,
      turn: nextTurn,
      turnCount: currentTurnCount + 1,
      changeStone: nextChangeStone,
      // 石を置いた書き込みで生存時刻も送る(ハートビートの書き込みを減らすため)
      [player_info === 'P1' ? 'player1_LastActive' : 'player2_LastActive']: serverTimestamp(),
    };

    await updateDoc(docSnap.ref, updatePayload);
    lastBeatSentMs = Date.now();
  }
}

//--------------------------------------------------------------------------------
// 時間切れ関係（Tx版・ログ/例外ハンドリング付き・increment import前提）
// 戻り値: true=書き込みした / false=書き込み無し（ターン不一致・満杯・room無し等）
async function updateRoomWithStone_timeoutTx(column, playerColor) {
  try {
    const q = roomQuery();
    const qs = await getDocs(q);

    if (qs.empty) {
      console.warn("[timeoutTx] roomが見つからない", { roomID });
      return false;
    }

    const roomRef = qs.docs[0].ref;

    let didUpdate = false;

    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);

      if (!snap.exists()) {
        console.warn("[timeoutTx] snapが存在しない", { roomID });
        return;
      }

      const data = snap.data();

      // ★サーバー上で「今ほんとに自分のターンか」を確認
      if (data.turn !== player_info) {
        console.warn("[timeoutTx] ターン不一致で中断", {
          serverTurn: data.turn,
          me: player_info,
          serverTurnCount: data.turnCount,
        });
        return;
      }

      const stones = data.stones || {};

      // ★サーバーのstonesで row を決める
      const row = findAvailableRowFromStones(column, stones);
      if (row < 0) {
        console.warn("[timeoutTx] 列が満杯で中断", { column });
        return;
      }

      const currentTurnCount = data.turnCount ?? 1;
      const nextTurn = (data.turn === "P1") ? "P2" : "P1";

      const nextChangeStone =
        (data.changeStone ?? 0) > 0 ? (data.changeStone - 1) : 0;

      const timeoutField =
        (player_info === "P1") ? "player1_TimeoutCount" : "player2_TimeoutCount";


      tx.update(roomRef, {
        [`stones.${column}_${row}`]: {
          color: playerColor,
          turnCount: currentTurnCount,
        },
        turn: nextTurn,
        turnCount: currentTurnCount + 1,
        changeStone: nextChangeStone,
        [timeoutField]: increment(1),
      });

      didUpdate = true;
    });

    return didUpdate;

  } catch (e) {
    console.error("[timeoutTx] 例外で失敗", e);
    return false;
  }
}

function findAvailableRowFromStones(column, stones) {
  for (let r = rows - 1; r >= 0; r--) {
    if (!stones[`${column}_${r}`]) return r;
  }
  return -1;
}

// 石が落ちるアニメーションを実行する関数
// fxId: 着地した時に出す石置きエフェクト(cosmetics.js。空なら出さない)
function animateStoneDrop(column, row, playerColor, fxId = '') {
    let currentY = 0;
    const targetY = row * cellSize;
    const dropSpeed = 10;
    const dropInterval = 10;

    const dropAnimation = setInterval(() => {
        if (currentY < targetY) {
            currentY += dropSpeed;

            // 背景と石を描画
            init_drawBoard();
            drawPiece(column, Math.min(currentY, targetY), playerColor);
        } else {
            clearInterval(dropAnimation);
            drawPiece(column, targetY, playerColor); // 最終位置に石を描画
            if (fxId) playDropFx(fxId, column, row, stoneSkinArgs(playerColor)[0]?.color || getDisplayColor(playerColor));
        }
    }, dropInterval);
    
}

// 部屋のドキュメントを取得する関数
async function getRoomDocument() {
    querySnapshot = await getDocs(collection(db, "connectRooms")); // dbを利用
    
    playerLeft_ChargeNow = querySnapshot.docs[0].player1_ChargeNow;
    playerRight_ChargeNow = querySnapshot.docs[0].player2_ChargeNow;
    return querySnapshot.docs[0];
}

// 指定位置の石を消去する関数
function clearPiece(column, row) {
    _clearPiece(ctx, column, row, cellSize);
}

async function switchTurn() {
    turn = turn === 'P1' ? 'P2' : 'P1';
    pendingDropCol = -1; // ① ターン切替時に2タップ制リセット

    if (!querySnapshot || querySnapshot.empty) {
        return; // 処理を中断
    }

    // Firestoreのドキュメントにターンを更新
    await Promise.all(querySnapshot.docs.map(doc => updateDoc(doc.ref, { turn: turn })));
}

//------------------------------------------------------------------------------------------------

function updateGauge() {
    const gauge1 = document.getElementById('playerGauge1');
    document.getElementById('chargeGageNow_1').innerText = playerLeft_ChargeNow; // チャージ量を表示
    const heightPercent1 = Math.min((playerLeft_ChargeNow / 200) * 100, 100); // 最大で100%まで
    gauge1.style.height = heightPercent1 + "%";

    if (playerLeft_ChargeNow >= 150) {
        gauge1.style.backgroundColor = "#f00"; // 最大で赤
    } else if (playerLeft_ChargeNow >= 75) {
        gauge1.style.backgroundColor = "#ffbb00";
    } else if (playerLeft_ChargeNow < 75) {
        gauge1.style.backgroundColor = "#1eff00";
    }

    // CT150以上でキャラアイコンを強調表示
    const thumb1 = document.getElementById('thumbnailContainerP1');
    if (thumb1) thumb1.classList.toggle('ult-ready', playerLeft_ChargeNow >= 150);

    const gauge2 = document.getElementById('playerGauge2');
    document.getElementById('chargeGageNow_2').innerText = playerRight_ChargeNow; // チャージ量を表示
    const heightPercent2 = Math.min((playerRight_ChargeNow / 200) * 100, 100); // 最大で100%まで
    gauge2.style.height = heightPercent2 + "%";

    if (playerRight_ChargeNow >= 150) {
        gauge2.style.backgroundColor = "#f00"; // 最大で赤
    } else if (playerRight_ChargeNow >= 75) {
        gauge2.style.backgroundColor = "#ffbb00";
    } else if (playerRight_ChargeNow < 75) {
        gauge2.style.backgroundColor = "#1eff00";
    }

    const thumb2 = document.getElementById('thumbnailContainerP2');
    if (thumb2) thumb2.classList.toggle('ult-ready', playerRight_ChargeNow >= 150);
}

//------------------------------------------------------------------------------------------------

// 石を削除する
function disp_DeleteStone() {
    _disp_DeleteStone(ctx, canvas);
}

// TOPに石を表示する
function disp_TopStone(turn, col) {

    // 石を描画する処理（PC/スマホ共通 — バッファは常に770x110）
    const topCanvas = document.getElementById('connect4Canvas_top');
    const topCtx = topCanvas.getContext('2d');
    topCtx.clearRect(0, 0, topCanvas.width, topCanvas.height); // キャンバスをクリア

    // 先行の石を描画
    const centerY = topCanvas.height / 2; // 中央のY座標
    let color;

    if (player_info === turn) {
        color = playerLeft_Color === 'red' ? 'red' : 'yellow'; // プレイヤーの色 先行は赤
    } else {
        color = playerLeft_Color === 'yellow' ? 'red' : 'yellow'; // プレイヤーの色 先行は赤
    }
    if (changeStone > 0 && color === playerLeft_Color) {
        color = color === 'red' ? 'yellow' : 'red'; // 色交換
    }
    // 石を描画（'red'/'yellow'は役割名。実際の表示色は設定に応じてマッピングする。見た目は盤面の石と共通）
    _drawStoneAt(topCtx, col * cellSize + cellSize / 2, centerY, (cellSize / 2) - 5, getDisplayColor(color),
        ...stoneSkinArgs(color));
}

// 背景を描画する関数（Firestoreのデータを使用して石も描画）
async function init_drawBoard(allstones = false) {

    ctx.clearRect(0, 0, canvas.width, canvas.height); // キャンバスをクリア

    // querySnapshotが未定義または空である場合、処理を中断
    if (!querySnapshot || querySnapshot.empty) {
        return;
    }
    // グリッドを描く
    for (let r = 0; r < rows; r++) { 
        for (let c = 0; c < cols; c++) { 
            ctx.fillStyle = 'rgba(255, 255, 255, 0.4)'; // 背景色
            ctx.fillRect(c * cellSize, r * cellSize, cellSize, cellSize);
            ctx.strokeStyle = '#fff'; // セルの境界線
            ctx.strokeRect(c * cellSize, r * cellSize, cellSize, cellSize);

            // 石がある場合はその色で描画
            const stoneKey = `${c}_${r}`;
            if (stonesData[stoneKey]) {
                if ((!(stonesData[stoneKey].turnCount == turnCount - 1)) || allstones || stonesData[stoneKey].extra) {
                    // 石の色を設定
                    const stoneColor = stonesData[stoneKey].color;
                    drawPiece(c, r * cellSize, stoneColor);
                    if (stonesData[stoneKey].bomb) drawBombMarker(ctx, c, r, cellSize, pvpBomb?.turnsLeft);
                }
            }
        }
    }
}

// グリッドと、指定した位置の石だけを描く(重力反転の落下演出用)
function drawGridAndPieces(pieces) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
            ctx.fillRect(c * cellSize, r * cellSize, cellSize, cellSize);
            ctx.strokeStyle = '#fff';
            ctx.strokeRect(c * cellSize, r * cellSize, cellSize, cellSize);
        }
    }
    for (const p of pieces) drawPiece(p.c, p.y, p.color);
}

function drawPiece(column, y, color) {
    // 'red'/'yellow'は役割名。実際の表示色は設定に応じてマッピングする
    // 自分の色(playerLeft_Color)の石にだけ、デザイン変更で選んだスキンを使う
    // 自分の石には自分のスキン、相手の石には相手のスキン(かぶる時だけ自分の色の輪を付ける)
    _drawPiece(ctx, column, y, getDisplayColor(color), cellSize, ...stoneSkinArgs(color));
}

//------------------------------------------------------------------------------------------------

function backcolor_player(turn) {
    const leftPane = document.getElementById('leftPane'); // leftPane要素を取得
    const rightPane = document.getElementById('rightPane'); // rightPane要素を取得

    // 背景色を変更
    if (playerColor === 'red') {
        leftPane.style.backgroundColor = '#ffe5e5'; // 赤色に変更
        rightPane.style.backgroundColor = '#ffffe5'; // 黄色に変更
    } else {
        leftPane.style.backgroundColor = '#ffffe5'; // 黄色に変更
        rightPane.style.backgroundColor = '#ffe5e5'; // 赤色に変更
    }
}

// クッキーからUUIDを取得
function getUUIDFromCookie() {
    const cookies = document.cookie.split("; "); // クッキーを配列に分割
    const uuidCookie = cookies.find(cookie => cookie.startsWith("playerUUID="));
    
    // UUIDが見つかった場合に値を返す
    return uuidCookie ? uuidCookie.split("=")[1] : null;
}

// この試合の部屋(connectRooms の roomID 一致)を探すクエリ。以前は同じ2行が各所に重複していた。
function roomQuery() {
    return query(collection(db, "connectRooms"), where("roomID", "==", roomID));
}

// charaIDに一致するキャラ情報を取得する関数
function getCharacterDataByID(charaID) {
    return characterData.find(character => character.charaID === charaID);
}

//------------------------------------------------------------------------------------------------

// 勝利判定は winCheck.js に集約(CPU戦と共通)。両色の勝利マスを全部集めて返す。
function checkWin(stonesData) {
    return collectWinPositions(boardFromStones(stonesData, rows, cols));
}

async function highlightWinningCells(winPositions) {
    const canvasRect = canvas.getBoundingClientRect(); // Canvasの位置とサイズを取得

    for (let i = 0; i < winPositions.length; i++) {
        const [row, col] = winPositions[i];

        // 新しいハイライト要素を作成
        const highlightedCell = document.createElement('div');
        highlightedCell.classList.add('cell', 'selected'); // CSSのクラスを適用

        // ハイライトのスタイルを設定（getBoundingClientRect基準でscale非依存）
        const cellW = canvasRect.width / cols;
        const cellH = canvasRect.height / rows;
        highlightedCell.style.position = 'fixed';
        highlightedCell.style.width = `${cellW}px`;
        highlightedCell.style.height = `${cellH}px`;
        highlightedCell.style.left = `${canvasRect.left + col * cellW}px`;
        highlightedCell.style.top = `${canvasRect.top + row * cellH}px`;
        highlightedCell.style.pointerEvents = 'none';

        // ボード全体の親要素に追加
        document.body.appendChild(highlightedCell);

        // 音声再生
        try {

        } catch (error) {
            console.error("音声の再生エラー:", error);
        }

        // 少し待機して次のセルをハイライト
        await wait(500); // 0.5秒待機

        // ハイライトを削除 (必要に応じてコメントアウト)
        highlightedCell.remove();
    }
}

// 勝利者を表示するための関数
async function showWinner(result) {
    const turnLabel = document.getElementById("winLabel");
    let turnlbl = "";
    let isMyWin = false;
    let isDraw = false;

    if (result.red && !result.yellow) {
        isMyWin = playerLeft_Color === 'red';
        if (isMyWin) {
            turnlbl = t('winLabelWin');
            turnLabel.innerHTML = `${turnlbl}<br>${red_Win} - ${yellow_Win}`;
        } else {
            turnlbl = t('winLabelLose');
            turnLabel.innerHTML = `${turnlbl}<br>${yellow_Win} - ${red_Win}`;
        }
    } else if (!result.red && result.yellow) {
        isMyWin = playerLeft_Color === 'yellow';
        if (isMyWin) {
            turnlbl = t('winLabelWin');
            turnLabel.innerHTML = `${turnlbl}<br>${yellow_Win} - ${red_Win}`;
        } else {
            turnlbl = t('winLabelLose');
            turnLabel.innerHTML = `${turnlbl}<br>${red_Win} - ${yellow_Win}`;
        }
    } else if (result.red && result.yellow) {
        isDraw = true;
        turnlbl = t('winLabelDraw');
        turnLabel.innerHTML = `${turnlbl}<br>${red_Win} - ${yellow_Win}`;
    }

    // 演出: 勝ち=祝福のフラッシュ+紙吹雪、負け=衝撃の赤フラッシュ+シェイク、引き分け=控えめなフラッシュ
    // (画面幅基準なのでスマホ/PCどちらでも中央に発生する)
    const burstX = window.innerWidth / 2;
    const burstY = window.innerHeight / 2;
    if (isDraw) {
        fxFlash('rgba(200, 200, 200, 0.3)', 200);
    } else if (isMyWin) {
        fxFlash('rgba(255, 215, 0, 0.4)', 250);
        fxParticles(burstX, burstY, ['#ffd700', '#ff7a00', '#fff6cc', '#5cff5c', '#5cc8ff'], 26);
    } else {
        fxFlash('rgba(180, 0, 0, 0.45)', 220);
        fxShake(document.getElementById('centerPanel'), 14, 400);
    }

    // フェードイン + ポップイン演出
    turnLabel.classList.remove('label-pop');
    turnLabel.style.display = "block"; // 初めに表示状態に
    setTimeout(() => {
        turnLabel.style.opacity = 1; // 透明度を1にしてフェードイン
        turnLabel.classList.add('label-pop');
    }, 10); // 少し遅れて実行（レイアウトを反映させるため）

    // 3秒後にフェードアウト
    await new Promise(resolve => {
        setTimeout(() => {
            turnLabel.style.opacity = 0; // 透明度を0にしてフェードアウト
        }, 3000); // 3秒後にフェードアウト

        // フェードアウト後に完全に非表示にする
        setTimeout(() => {
            turnLabel.style.display = "none"; // 透明度が0になったら非表示
            turnLabel.classList.remove('label-pop');
            resolve(); // 処理が完了したことを通知
        }, 5000); // フェードアウト後に少し待ってから非表示
    });
}

//------------------------------------------------------------------------------------------------

// ローカルストレージから残り時間を取得
function loadTimeRemaining() {
    const savedTime = localStorage.getItem("timeRemaining");
    const savedTimestamp = localStorage.getItem("lastTimestamp");
    
    if (savedTime !== null && savedTimestamp !== null) {
        const elapsed = Math.floor((Date.now() - parseInt(savedTimestamp, 10)) / 1000);
        timeRemaining = Math.max(0, parseInt(savedTime, 10) - elapsed);
    } else {
        timeRemaining = timeLimit;
    }
    if (timeRemaining >= 100) timeRemaining = 100;

    // ■■■■■2026/01/10　追加 
    // 0やマイナスで復元されたら無効化して満タンにする
    if (isInitialLoad && timeRemaining <= 0) {
      timeRemaining = timeLimit;
      saveTimeRemaining();
    }
    
}

// 残り時間をローカルストレージに保存
function saveTimeRemaining() {
    localStorage.setItem("timeRemaining", timeRemaining); // 残り時間を保存
    localStorage.setItem("lastTimestamp", Date.now()); // 現在のタイムスタンプを保存
}

// ローカルストレージの残り時間関連データを削除
function clearTimeRemaining() {
    
    localStorage.removeItem("timeRemaining"); // 残り時間データを削除
    localStorage.removeItem("lastTimestamp"); // タイムスタンプデータを削除
}

// 1秒ごとにゲージが減少
async function updateTimeLimit() {
    // ■■■■■2026/01/10　修正前 if (timeRemaining >= 0) {
    if (timeRemaining > 0) {
        // 残り時間に応じてゲージの幅を計算
        let width = (timeRemaining / timeLimit) * 100; // ゲージ幅を100%基準に計算
        timeLimitGauge.style.width = width + "%"; // ゲージ幅を更新

        // 残り時間を1秒減らす
        timeRemaining--;
        saveTimeRemaining(); // ローカルストレージに保存
    } else {
        // タイムリミットが終了した場合の処理
        clearInterval(timeLimitTimer); // タイマーを停止
        timeLimitTimer = null;
        
         // ★ターン側じゃない場合：相手のターンでタイムアウト
         // → 5秒の猶予後にFirestore更新がなければ相手切断とみなす
         if (!isTurnPlayer()) {
           timeLimitGauge.style.width = "0%";
           disconnectTimer = setTimeout(async () => {
               if (isMatchFinalized) return;
               isMatchFinalized = true;
               await handleBO3Final(playerLeft_Color, "timeout");
               displayVictory(playerLeft_Color);
           }, 5000);
           return;
         }

        // タイムリミット終了時の処理
        nowCol = await getRandomEmptyColumn();
        if (isTurnPlayer()) {
        
            if (selectedCharacter){
                // エフェクトを解除
                selectedCharacter = false;
                img1.classList.remove('glowing-effect');  // エフェクトを削除
                img1.classList.add('ult-effect');          // 必殺技エフェクトを再適用
                img1.classList.remove('selected');        // 画像選択のクラスを削除

                toggleSpecialMoveButton(selectedCharacter);

                // すでにハイライトが存在する場合は削除
                if (highlightedColumn) {
                    highlightedColumn.remove();
                }  
            }
            
            await dropStone(nowCol, 3);
        }
        resetTimeLimit();
    }
}

// タイムリミットのリセット処理
function resetTimeLimit() {

    // 相手切断検知用の猶予タイマーがあればキャンセル
    if (disconnectTimer) {
        clearTimeout(disconnectTimer);
        disconnectTimer = null;
    }

    // 既存のタイマーがあれば停止
    if (timeLimitTimer !== null) {
        clearInterval(timeLimitTimer);
        timeLimitTimer = null;
    }
    
    // ■■■■■2026/01/10　修正前 timeLimit = isTurnPlayer() ? playerRight_TimeLimit : playerLeft_TimeLimit;
    timeLimit = isTurnPlayer() ? playerLeft_TimeLimit : playerRight_TimeLimit;

    
    // 残り時間を初期値に戻す
    timeRemaining = timeLimit;
    let width = (timeRemaining / timeLimit) * 100; // ゲージ幅を100%に戻す
    timeLimitGauge.style.width = width + "%"; // ゲージを満タンに更新

    saveTimeRemaining(); // ローカルストレージに保存

    // 新たにタイマーを開始
    timeLimitTimer = setInterval(updateTimeLimit, 1000);
}

// ゲージのメモリを動的に作成する
function createMemoryMarks() {
    let marksContainer = document.querySelector('.gauge-tlmarks');
    marksContainer.innerHTML = ""; // ★追加：増殖防止
    let markCount = 10; // メモリ線の数
    for (let i = 1; i <= markCount; i++) {
        let mark = document.createElement('div');
        mark.classList.add('tlmark');
        mark.style.left = `${(i / markCount) * 100}%`; // メモリの位置を計算
        marksContainer.appendChild(mark);
    }
}

// ■■■■■2026/01/10　追加
async function recordTimeoutOncePerTurn() {
  if (!roomID) return;

  const roomRef = doc(db, "connectRooms", roomID);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(roomRef);
    if (!snap.exists()) return;

    const data = snap.data();

    // 自分がどっちか
    const isP1 = (player_info === "P1");
    const timeoutField = isP1 ? "player1_TimeoutCount" : "player2_TimeoutCount";
    const lastField = isP1 ? "player1_lastTimeoutTurnCount" : "player2_lastTimeoutTurnCount";

    const currentTurnCount = data.turnCount ?? 1;
    const lastTimeoutTurnCount = data[lastField] ?? 0;

    // 同じターンで既に記録済みなら何もしない（重複防止）
    if (lastTimeoutTurnCount === currentTurnCount) return;

    const nextTimeout = (data[timeoutField] ?? 0) + 1;

    tx.update(roomRef, {
      [timeoutField]: nextTimeout,
      [lastField]: currentTurnCount,
    });
  });
}

async function getRandomEmptyColumn() {
    // rooms コレクションから roomID フィールドで一致するドキュメントを取得
    const q = roomQuery(); // roomIDが一致するドキュメントを検索
    
    const querySnapshot = await getDocs(q);

    if (querySnapshot.empty) {
        return null; // データが見つからない場合は処理を中断
    }

    let emptyColumns = [];

    querySnapshot.forEach((doc) => {
        const data = doc.data();
        const stonesData = data.stones || {}; // stonesデータを取得
        
        // 0～6列を全て空として初期化
        let columnsFilledAtRow0 = new Set();

        // stonesデータを解析して、row=0の埋まっている列を記録
        for (const key in stonesData) {
            const [column, row] = key.split('_').map(Number);
            if (row === 0) {
                columnsFilledAtRow0.add(column);
            }
        }

        // row=0が埋まっていない列のみをemptyColumnsに追加
        for (let col = 0; col < 7; col++) {
            if (!columnsFilledAtRow0.has(col)) {
                emptyColumns.push(col);
            }
        }
    });

    if (emptyColumns.length === 0) {
        return null; // 空いている列がない場合
    }

    // ランダムに空いている列を選ぶ
    const randomColumn = emptyColumns[Math.floor(Math.random() * emptyColumns.length)];
    return randomColumn;
}

//------------------------------------------------------------------------------------------------

// マッチドロー（3-3同時到達）：レート変動なし、rooms削除のみ（P1のみ実行）
async function handleBO3MatchDraw() {
    if (player_info !== "P1") {
        return;
    }
    if (!firestoreRoomDocRef) {
        console.warn("[Rating] firestoreRoomDocRef is null, skipping match draw cleanup");
        return;
    }
    try {
        // 2026-10-25: 始まった試合の部屋は決着(bo3Final)の印がないと消せない決まりにしたので、先に印を付ける。
        // resultType:'draw' はサーバーのレート計算(connectRateMatch)が何もしない
        await updateDoc(firestoreRoomDocRef, { bo3Final: true, rated: false, resultType: 'draw', finishedAt: serverTimestamp() });
        await deleteRoomAfterRating(firestoreRoomDocRef);
    } catch (error) {
        console.error("[Rating] マッチドロー rooms削除失敗:", error);
    }
}

function displayMatchDraw() {
    stopHeartbeats();

    const victoryModal = document.getElementById("victoryModal");
    const victoryImage = document.getElementById("victoryImage");
    const victoryMessage = document.getElementById("victoryMessage");
    const ratingChangeEl = document.getElementById("ratingChange");

    document.getElementById('leaveButtonContainer').style.display = 'none';

    victoryImage.src = playerLeft_Image;
    victoryMessage.textContent = t('victoryMsgDraw');

    fxFlash('rgba(200, 200, 200, 0.3)', 200);

    victoryModal.style.display = "block";
    ratingChangeEl.style.display = "none";

    setTimeout(() => {
        window.location.href = "select.html?mode=match";
    }, 8000);
}

// BO3確定時の処理
// winningColor: 勝者の色 ("red" | "yellow")
// resultType: "normal" | "leave" | "timeout"
// matchFlags: { isStraightWin, isComebackWin } - "normal"決着時のみ意味を持つ
//
// ランク戦のレート・戦績・キャラ統計の計算はサーバー(24_AccountCenter/functions/connect.js)が行う。
// クライアントは決着内容を部屋に書くだけで、レートには一切触れない(ルールでも書けない)。
// 実績(achStats)は、レート確定後に両クライアントがそれぞれ「自分の分だけ」記録する。
async function handleBO3Final(winningColor, resultType, matchFlags = {}) {
    const { isStraightWin = false, isComebackWin = false } = matchFlags;
    // playerLeft は常に自分(P1/P2どちらのクライアントでも)
    const winnerUid = (playerLeft_Color === winningColor) ? playerLeft_ID : playerRight_ID;

    if (matchType === "ranked") {
        ratingSettledPromise = recordMyAchievementsWhenRated({ winnerUid, resultType, isStraightWin, isComebackWin });
    }

    // 決着の書き込みと部屋の削除は1人だけが行う(二重実行防止)。
    // leave（退出）はP1が退出している可能性があるため残ったプレイヤー、それ以外はP1。
    // 2026-10-23: P1の画面が止まるなどして書けなかった時の保険で、P2も少し待ってから書きに行く
    // (writeBO3Result は既に書かれていれば何もしない)。部屋の削除はP1だけ
    if (resultType !== "leave" && player_info !== "P1") {
        if (!firestoreRoomDocRef) return;
        const roomRef = firestoreRoomDocRef;
        const result = { winnerUid, resultType, p1CharaId: playerRight_CharaID, p2CharaId: playerLeft_CharaID, redWin: red_Win, yellowWin: yellow_Win };
        // 勝利画面の表示を待たせないよう裏で行う
        (async () => {
            await wait(6000);
            try {
                await writeBO3Result(roomRef, result);
            } catch (error) {
                console.error("[Rating] 決着の書き込み(P2の保険)に失敗:", error);
            }
        })();
        return;
    }
    if (!firestoreRoomDocRef) return;

    try {
        await writeBO3Result(firestoreRoomDocRef, {
            winnerUid,
            resultType,
            p1CharaId: playerLeft_CharaID,
            p2CharaId: playerRight_CharaID,
            redWin: red_Win,
            yellowWin: yellow_Win
        });
    } catch (error) {
        console.error("[Rating] 決着の書き込みに失敗:", error);
    }

    // 部屋の削除は、レート確定の後に行う(部屋が先に消えても、相手は試合記録から結果を読める)。
    // 勝利画面の表示を待たせないよう裏で進め、結果画面からの自動遷移はこの削除完了も待つ。
    roomCleanupPromise = (async () => {
        if (matchType === "ranked") {
            await ratingSettledPromise;
            await wait(1000);
        }
        try {
            await deleteRoomAfterRating(firestoreRoomDocRef);
        } catch (delErr) {
            console.error("[Rating] rooms削除失敗:", delErr);
        }
    })();
}

// レート確定(サーバーが部屋に rated:true と ratingResult を書く)を待つ。
// 部屋が先に削除されていた場合は試合記録(connectMatches)から結果を読む。確定しなければ null。
function waitForRatingResult(timeoutMs) {
    return new Promise((resolve) => {
        if (!firestoreRoomDocRef) { resolve(null); return; }
        let done = false;
        let unsubscribe = () => {};
        const finish = (value) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            unsubscribe();
            resolve(value);
        };
        const readFromMatchLog = async () => {
            try {
                const snap = await getDoc(doc(db, "connectMatches", firestoreRoomDocRef.id));
                if (!snap.exists()) return null;
                const m = snap.data();
                return { rated: m.rated, reason: m.reason, p1NewRating: m.p1RatingAfter, p2NewRating: m.p2RatingAfter };
            } catch (e) {
                return null;
            }
        };
        const timer = setTimeout(async () => finish(await readFromMatchLog()), timeoutMs);
        unsubscribe = onSnapshot(firestoreRoomDocRef, async (snap) => {
            if (!snap.exists()) { finish(await readFromMatchLog()); return; }
            const data = snap.data();
            if (data.rated === true) finish(data.ratingResult || null);
        }, async () => finish(await readFromMatchLog()));
    });
}

// レート確定後、自分の実績(achStats)だけを記録し、新しく解放されたものをトースト表示する
async function recordMyAchievementsWhenRated({ winnerUid, resultType, isStraightWin, isComebackWin }) {
    const result = await waitForRatingResult(RATING_WAIT_MS);
    lastRatingResult = result;
    if (!result || !result.rated) {
        if (result) console.warn("[Rating] レート対象外の試合:", result.reason);
        return;
    }
    try {
        const newlyUnlocked = await recordPvpMatchAchievements(playerLeft_ID, {
            newRating: player_info === "P1" ? result.p1NewRating : result.p2NewRating,
            ultCountThisMatch: playerLeft_UltCount,
            isWinner: winnerUid === playerLeft_ID,
            isStraightWin,
            isCleanWin: resultType === "normal",
            isComebackWin,
            myCharaId: playerLeft_CharaID,
        });
        achievementToastShownForMatch = true;
        newlyUnlocked.forEach((id) => {
            showAchievementToast(id);
            const unlocked = characterData.find(c => c.requiredAchievementId === id);
            if (unlocked) showCharacterUnlockModal(unlocked);
        });
    } catch (achError) {
        console.error("[Achievement] PvP実績更新失敗:", achError);
    }
}

//------------------------------------------------------------------------------------------------

function displayVictory(winningColor) {
    stopHeartbeats(); // 試合確定。ハートビート送信・相手生存監視を停止

    const victoryModal = document.getElementById("victoryModal");
    const victoryImage = document.getElementById("victoryImage");
    const victoryMessage = document.getElementById("victoryMessage");
    const ratingChangeEl = document.getElementById("ratingChange");

    document.getElementById('leaveButtonContainer').style.display = 'none'; // 試合終了後は退出ボタンを隠す

    const isMyWin = winningColor === playerLeft_Color;

    // 勝利キャラ画像とメッセージを設定
    if (winningColor === "red") {
        victoryImage.src = playerLeft_Color === 'red' ? playerLeft_Image : playerRight_Image;
        victoryMessage.textContent = `${playerLeft_Color === 'red' ? playerLeft_Name : playerRight_Name} WIN!!`;
    } else if (winningColor === "yellow") {
        victoryImage.src = playerLeft_Color === 'yellow' ? playerLeft_Image : playerRight_Image;
        victoryMessage.textContent = `${playerLeft_Color === 'yellow' ? playerLeft_Name : playerRight_Name} WIN!!`;
    }

    // 演出: 自分が勝った場合は祝福のフラッシュ+紙吹雪+金色の光彩、負けた場合は控えめな赤フラッシュ+シェイク
    // (画面幅基準なのでスマホ/PCどちらでも中央に発生する)
    const burstX = window.innerWidth / 2;
    const burstY = window.innerHeight / 2;
    victoryModal.classList.remove('victory-pop', 'victory-glow');
    if (isMyWin) {
        fxFlash('rgba(255, 215, 0, 0.5)', 300);
        fxParticles(burstX, burstY, ['#ffd700', '#ff7a00', '#fff6cc', '#5cff5c', '#5cc8ff', '#ff5c8a'], 36);
        requestAnimationFrame(() => victoryModal.classList.add('victory-glow'));
    } else {
        fxFlash('rgba(150, 0, 0, 0.4)', 220);
        fxShake(document.getElementById('centerPanel'), 10, 350);
        requestAnimationFrame(() => victoryModal.classList.add('victory-pop'));
    }

    // モーダルを表示
    victoryModal.style.display = "block";

    // rankedマッチの場合のみレート変動を表示
    if (matchType === "ranked" && myPreRating !== null) {
        ratingChangeEl.textContent = t('ratingCalculating');
        fetchAndAnimateRating(ratingChangeEl);
    } else {
        ratingChangeEl.style.display = "none";
    }

    // 8秒後にキャラ選択画面に戻る。ランク戦はレート確定と実績記録が終わるまで待つ(最大20秒)
    Promise.all([
        wait(8000),
        Promise.race([
            Promise.all([ratingSettledPromise, roomCleanupPromise]),
            wait(RATING_WAIT_MS + 5000),
        ]),
    ]).then(() => {
        window.location.href = "select.html?mode=match";
    });
}

// レート変動を取得してアニメーション表示
async function fetchAndAnimateRating(element, retryCount = 0) {
    const MAX_RETRY = 5;
    const RETRY_DELAY = 1500;

    try {
        // サーバーでのレート計算を待ってから取得する
        if (retryCount === 0 && ratingSettledPromise) {
            await Promise.race([ratingSettledPromise, wait(RATING_WAIT_MS)]);
        }
        // レート対象外(同じ相手との4戦目以降など)は、待ち続けずに理由を出す(2026-10-25)
        if (lastRatingResult && lastRatingResult.rated === false) {
            element.textContent = t(lastRatingResult.reason === 'pair_cap' ? 'ratingPairCap' : 'ratingNotRated');
            return;
        }
        const updatedData = await getUserRating(playerLeft_ID);
        const newRating = updatedData?.rating ?? myPreRating;

        // トランザクション未完了の場合リトライ
        if (newRating === myPreRating && retryCount < MAX_RETRY) {
            setTimeout(() => fetchAndAnimateRating(element, retryCount + 1), RETRY_DELAY);
            return;
        }

        animateRatingChange(element, myPreRating, newRating, 2000);
    } catch (e) {
        console.warn("[Rating] レート変動取得失敗:", e);
        element.textContent = "";
    }
}

// カウントアップ/ダウンアニメーション
function animateRatingChange(element, fromRating, toRating, duration) {
    const diff = toRating - fromRating;
    const isUp = diff >= 0;

    element.className = isUp ? "rating-up" : "rating-down";

    const startTime = performance.now();

    function tick(now) {
        const elapsed = now - startTime;
        const progress = Math.min(elapsed / duration, 1);
        // easeOut で最後に減速
        const eased = 1 - Math.pow(1 - progress, 3);
        const current = Math.round(fromRating + diff * eased);

        if (progress < 1) {
            element.textContent = `R: ${current}`;
            requestAnimationFrame(tick);
        } else {
            // 完了時: 差分も表示
            const sign = diff >= 0 ? "+" : "";
            element.textContent = `R: ${toRating} (${sign}${diff})`;
        }
    }

    requestAnimationFrame(tick);
}

function displayLeaveMessage() {
    stopHeartbeats(); // 試合確定。ハートビート送信・相手生存監視を停止

    const victoryModal = document.getElementById("victoryModal");
    const victoryImage = document.getElementById("victoryImage");
    const victoryMessage = document.getElementById("victoryMessage");
    const ratingChangeEl = document.getElementById("ratingChange");

    document.getElementById('leaveButtonContainer').style.display = 'none'; // 試合終了後は退出ボタンを隠す

    victoryImage.src = playerLeft_Image;
    victoryMessage.innerHTML = t('msgOpponentLeft');

    // モーダルを表示
    victoryModal.style.display = "block";

    // rankedマッチの場合のみレート変動を表示
    if (matchType === "ranked" && myPreRating !== null) {
        ratingChangeEl.textContent = t('ratingCalculating');
        fetchAndAnimateRating(ratingChangeEl);
    } else {
        ratingChangeEl.style.display = "none";
    }

    // 8秒後にキャラ選択画面に戻る
    setTimeout(() => {
        window.location.href = "select.html?mode=match";
    }, 8000);
}

function updateWinLabels(player1Wins, player2Wins) {
    // プレイヤー1の勝利数に応じて◇を◆に変更
    let player1Label = '◇◇◇'; // 初期値
    for (let i = 0; i < player1Wins; i++) {
        player1Label = player1Label.replace('◇', '◆'); // ◇を◆に変える
    }

    // プレイヤー2の勝利数に応じて◇を◆に変更
    let player2Label = '◇◇◇'; // 初期値
    for (let i = 0; i < player2Wins; i++) {
        player2Label = player2Label.replace('◇', '◆'); // ◇を◆に変える
    }

    // ラベルを更新
    document.getElementById('player1_win').textContent = player1Label;
    document.getElementById('player2_win').textContent = player2Label;
}

async function getcharge(data, normalAttack = true) {

    let p1_chargeNow = 0;
    let p2_chargeNow = 0;
    let chargeNum = isTurnChargeNum(turn);
    
    if (!normalAttack && ultPayPromise) await ultPayPromise;
    if (!normalAttack && ultChargePaid) {
        // ボタンを押した時点(ult_CntUP)で払い済み。ここでは引かずに今の値を返す
        ultChargePaid = false;
        if (player_info === 'P1') {
            p1_chargeNow = playerLeft_ChargeNow;
            p2_chargeNow = data.player2_ChargeNow ?? playerRight_ChargeNow;
        } else {
            p1_chargeNow = data.player1_ChargeNow ?? playerRight_ChargeNow;
            p2_chargeNow = playerLeft_ChargeNow;
        }
    } else if(!normalAttack) {
        // ULT攻撃
        if (player_info === 'P1') {
            playerLeft_ChargeNow = playerLeft_ChargeNow - 150;
            playerRight_ChargeNow = data.player2_ChargeNow;
        
            p1_chargeNow = playerLeft_ChargeNow;
            p2_chargeNow = playerRight_ChargeNow;
            
        } else {    
            playerLeft_ChargeNow = playerLeft_ChargeNow - 150;
            playerRight_ChargeNow = data.player1_ChargeNow;
        
            p1_chargeNow = playerRight_ChargeNow;
            p2_chargeNow = playerLeft_ChargeNow;
            
        }
        
    } else if(ultAfter) {
        // 必殺技直後の通常攻撃
        if (player_info === 'P1') {
            p1_chargeNow = playerLeft_ChargeNow;
            p2_chargeNow = playerRight_ChargeNow;
            
        } else {
            p1_chargeNow = playerRight_ChargeNow;
            p2_chargeNow = playerLeft_ChargeNow;
            
        }
        
        
    } else {
        // 通常攻撃
        if (player_info === 'P1') {
            playerLeft_ChargeNow = Math.min(playerLeft_ChargeNow + chargeNum, 200);
            playerRight_ChargeNow = data.player2_ChargeNow;
        
            p1_chargeNow = playerLeft_ChargeNow;
            p2_chargeNow = playerRight_ChargeNow;
            
        } else {    
            playerLeft_ChargeNow = Math.min(playerLeft_ChargeNow + chargeNum, 200);
            playerRight_ChargeNow = data.player1_ChargeNow;
        
            p1_chargeNow = playerRight_ChargeNow;
            p2_chargeNow = playerLeft_ChargeNow;
            
        }
        
    }
    if (p1_chargeNow < 0) {
        p1_chargeNow = 0;
    }
    if (p2_chargeNow < 0) {
        p2_chargeNow = 0;
    }
    return [p1_chargeNow, p2_chargeNow];  
}

async function getUltCount(data, normalAttack = true) {

    let p1_UltCount = 0;
    let p2_UltCount = 0;
    const ultCnt = normalAttack ? 0 : 1;

    if (ultCnt > 0) {
    }

    if (player_info === 'P1') {
        playerLeft_UltCount = playerLeft_UltCount + ultCnt;
        playerRight_UltCount = data.player2_UltCount;

        p1_UltCount = playerLeft_UltCount;
        p2_UltCount = playerRight_UltCount;

    } else {
        playerLeft_UltCount = playerLeft_UltCount + ultCnt;
        playerRight_UltCount = data.player1_UltCount;

        p1_UltCount = playerRight_UltCount;
        p2_UltCount = playerLeft_UltCount;
    }
    return [p1_UltCount, p2_UltCount];
}

function toggleSpecialMoveButton(show) {
    const buttonContainer = document.getElementById('specialMoveButtonContainer');
    buttonContainer.style.display = show ? 'block' : 'none'; // 表示・非表示を切り替え
    topCanvas.style.display = show ? 'none' : 'block'; // 表示・非表示を切り替え

    // ④ 必殺技ボタンの幅を boardWrap（盤面見た目幅）に合わせる
    if (show) {
        const boardWrap = document.getElementById('boardWrap');
        if (boardWrap) {
            const btn = document.getElementById('specialMoveButton');
            if (btn) {
                btn.style.width = boardWrap.getBoundingClientRect().width + 'px';
            }
        }
    }
}

//------------------------------------------------------------------------------------------------

async function invokeAbility(functionName) {
    if (typeof abilities[functionName] === "function") {
        
        ultPayPromise = ult_CntUP(); // 必殺技の回数とチャージ消費(150)を、ボタンを押した時点で書き込む
        
        // カットイン終了後に必殺技の関数を実行
        isTurnPlayerUltVoice();
        
        // カットインを表示し、終了を待機
        await showCutIn();

        abilities[functionName](); // 関数を動的に呼び出す
    } else {
        console.error(`Function ${functionName} is not defined in abilities module`);
    }
}

//------------------------------------------------------------------------------------------------

function showCutIn() {
    return new Promise((resolve) => {
        const cutinImage = document.getElementById('cutin-image');
        const cutinContainer = document.getElementById('cutin-container');
        const centerPanel = document.getElementById('centerPanel'); // 親要素を取得

        // 画像が読み込まれたら始める。2026-10-23: 同じ画像を続けて出す時などに読み込み完了の合図(onload)が来ないと
        // 永遠に終わらず、相手側では以降の手を反映しなくなる(決着も書けずレートが付かない)ため、合図が来なくても進める
        let started = false;
        const start = () => {
            if (started) return;
            started = true;
            // カットインコンテナを表示
            cutinContainer.style.display = 'block'; // 画面中央に表示

            // 初期位置は画面外（centerPanel の横幅に基づく）+ 突入前の縮小・回転
            const parentWidth = centerPanel.offsetWidth; // centerPanel の横幅を取得
            cutinImage.classList.remove('ult-cutin-glow');
            cutinImage.style.transition = 'none';
            cutinImage.style.right = `-${parentWidth}px`; // 横幅に基づいて初期位置設定
            cutinImage.style.opacity = '0'; // 初期状態で非表示
            cutinImage.style.transform = 'scale(1.3) rotate(-3deg)';

            // 衝撃の予兆フラッシュ + 盤面シェイク（スライドインと同時に発火）
            setTimeout(() => {
                fxFlash('rgba(255, 60, 20, 0.55)', 250);
                fxShake(centerPanel, 16, 500);

                // スライドイン + フェードイン + 着地時にオーバーシュートする弾けるような演出
                cutinImage.style.transition =
                    'right 0.6s cubic-bezier(0.17, 0.84, 0.44, 1), opacity 0.4s ease-out, transform 0.6s cubic-bezier(0.34, 1.56, 0.64, 1)';
                cutinImage.style.right = '0'; // 画面内にスライドイン
                cutinImage.style.opacity = '1'; // フェードイン
                cutinImage.style.transform = 'scale(1) rotate(0deg)';
                cutinImage.classList.add('ult-cutin-glow'); // 表示中は脈動する光彩
            }, 50); // 少し遅れてアニメーション開始

            // 2.5秒後にスライドアウトとフェードアウト
            setTimeout(() => {
                cutinImage.classList.remove('ult-cutin-glow');
                cutinImage.style.transition = 'right 1s ease-in-out, opacity 1s ease-in-out, transform 1s ease-in-out';
                cutinImage.style.right = `-${parentWidth}px`; // 横幅に基づいて画面外にスライドアウト
                cutinImage.style.opacity = '0'; // フェードアウト
                cutinImage.style.transform = 'scale(1.1)';

                // フェードアウト後に非表示
                setTimeout(() => {
                    cutinContainer.style.display = 'none'; // 完全に非表示
                    cutinImage.style.transform = '';
                    resolve(); // カットイン終了を通知
                }, 1000); // フェードアウトのアニメーション終了後
            }, 2500); // 2.5秒後にスライドアウトとフェードアウト
        };
        cutinImage.onload = start;
        cutinImage.onerror = start;
        // 現在のターンのプレイヤーに基づいて画像を設定
        cutinImage.src = isTurnPlayer() ? playerLeft_CutIn : playerRight_CutIn;
        if (cutinImage.complete && cutinImage.naturalWidth > 0) setTimeout(start, 0);
        setTimeout(start, 1500); // 合図が来ない時の保険
    });
}

//------------------------------------------------------------------------------------------------
// ホタル
async function ult_randomVertical1Drop(){
    nowCol = await getRandomEmptyColumn();
    dropStone(nowCol, 2);
}

//------------------------------------------------------------------------------------------------

// セノ
async function ult_randomCenter2Delete(){
    const randomStones = getRandomTwoNumbers();
    
    const stonesToDelete = await getStonesToDelete(randomStones, 6);

    // 石をハイライト
    // 石をハイライトして削除(相手の画面でも同じ演出を流す)
    await deleteStones(stonesToDelete, 300);
}

function getRandomTwoNumbers() {
    return _getRandomTwoNumbers();
}

function getRandomThreeNumbers() {
    return _getRandomThreeNumbers();
}

//------------------------------------------------------------------------------------------------

async function ult_allTopDelete(){
    const randomStones = await getRandomTopStones(4);
    
    const stonesToDelete = await getStonesToDelete(randomStones, 2);

    // 石をハイライト
    // 石をハイライトして削除(相手の画面でも同じ演出を流す)
    await deleteStones(stonesToDelete, 400);
}

async function ult_random3TopDelete(){
    const randomStones = await getRandomTopStones(3);
    
    const stonesToDelete = await getStonesToDelete(randomStones);

    // 石をハイライト
    // 石をハイライトして削除(相手の画面でも同じ演出を流す)
    await deleteStones(stonesToDelete, 500);
}

async function ult_randomVerticalAllDelete(){
    const randomStones = await getRandomTopStones(1);
    
    const stonesToDelete = await getStonesToDelete(randomStones, 6);

    // 石をハイライト
    // 石をハイライトして削除(相手の画面でも同じ演出を流す)
    await deleteStones(stonesToDelete, 400);
}

async function getStonesToDelete(topStones, numberOfRowsToDelete = 1) {
    try {
        // Firestoreからデータ取得
        const q = roomQuery();
        const querySnapshot = await getDocs(q);

        if (querySnapshot.empty) {
            console.error("Room not found.");
            return [];
        }

        const roomDoc = querySnapshot.docs[0];
        const roomData = roomDoc.data();
        const stonesData = roomData.stones || {};

        const stonesToDelete = [];

        for (const { column, row } of topStones) {
            if (typeof row !== "number") {
                console.error("Row is not a number:", row);
                continue;
            }

            if (numberOfRowsToDelete === 6) {
                // 6を指定した場合は列全体を取得（石の有無を問わず）
                for (let currentRow = 0; currentRow <= 5; currentRow++) {
                    const key = `${column}_${currentRow}`;
                    stonesToDelete.push(key);
                }
            } else {
                // 指定された座標から下方向に指定数分の座標を取得
                for (let offset = 0; offset < numberOfRowsToDelete; offset++) {
                    const currentRow = row + offset;
                    if (currentRow > 5) break; // 行番号が5を超えたら終了

                    const key = `${column}_${currentRow}`;
                    if (stonesData[key] || numberOfRowsToDelete === 6) {
                        stonesToDelete.push(key);
                    } else {
                    }
                }
            }
        }


        // 列番号で昇順にソート
        stonesToDelete.sort((a, b) => {
            const colA = parseInt(a.split('_')[0]);
            const colB = parseInt(b.split('_')[0]);
            return colA - colB;
        });


        return stonesToDelete;
    } catch (error) {
        console.error("削除対象の取得中にエラーが発生しました:", error);
        return [];
    }
}

async function deleteStones(stonesToDelete, wt = 500) {

    try {
        const q = roomQuery();
        const querySnapshot = await getDocs(q);
        if (querySnapshot.empty) return;

        const roomDoc = querySnapshot.docs[0];
        const roomData = roomDoc.data();
        const before = cloneStones(roomData.stones);
        const after = cloneStones(before);
        const [p1_chargeNow, p2_chargeNow] = await getcharge(roomData, false);
        // UltCount の加算は ult_CntUP() で済み。ここでは現在値を取得するだけ
        await getUltCount(roomData, true);

        const keys = stonesToDelete.filter((key) => after[key]);
        keys.forEach((key) => { delete after[key]; });

        // 書き込みと同時に演出(相手の画面でも同じ演出が流れる)。以前は Firestore だけを書き換えていて、
        // 自分の書き込みは turnCount が変わらないため受信側で読み飛ばされ、次に石を落とすまで石が消えなかった
        await writeAndPlayFx(doc(db, "connectRooms", roomDoc.id),
            { player1_ChargeNow: p1_chargeNow, player2_ChargeNow: p2_chargeNow },
            newFx('destroy', { keys, wt }), before, after);
    } catch (error) {
        console.error("石の削除中にエラーが発生しました:", error);
    }
}

async function highlightStones(stonesToDelete, wt = 500) {
    if (!Array.isArray(stonesToDelete)) {
        console.error("stonesToDelete is not an array:", stonesToDelete);
        return;
    }
    if (stonesToDelete.length === 0) return;

    const canvasRect = canvas.getBoundingClientRect(); // Canvasの位置とサイズを取得
    const cellW = canvasRect.width / cols;
    const cellH = canvasRect.height / rows;

    // 全セットを同時に光らせる（以前は1個ずつ順番に光って消える直列処理で地味だった）
    const highlightedCells = [];
    const shatterTargets = [];
    for (const stoneKey of stonesToDelete) {
        const [col, row] = stoneKey.split('_').map(Number);

        if (isNaN(col) || isNaN(row)) {
            console.error("Invalid stoneKey format:", stoneKey);
            continue;
        }

        const centerX = canvasRect.left + (col + 0.5) * cellW;
        const centerY = canvasRect.top + (row + 0.5) * cellH;

        // 新しいハイライト要素を作成
        const highlightedCell = document.createElement('div');
        highlightedCell.classList.add('cell', 'selected'); // CSSのクラスを適用

        // ハイライトのスタイルを設定（getBoundingClientRect基準でscale非依存）
        highlightedCell.style.position = 'fixed';
        highlightedCell.style.width = `${cellW}px`;
        highlightedCell.style.height = `${cellH}px`;
        highlightedCell.style.left = `${canvasRect.left + col * cellW}px`;
        highlightedCell.style.top = `${canvasRect.top + row * cellH}px`;
        highlightedCell.style.pointerEvents = 'none';

        document.body.appendChild(highlightedCell);
        highlightedCells.push(highlightedCell);

        // 破壊される石の位置から弾けるパーティクル
        fxParticles(centerX, centerY);
        shatterTargets.push({ cx: centerX, cy: centerY, color: stonesData[stoneKey]?.color || 'red' });
    }

    // 石砕けシャード演出（renderer.jsのspawnStoneShatter。削除する場合はこの1行とfxShatterのimport/定義を消す）
    fxShatter(shatterTargets);

    // 衝撃フラッシュ + 盤面シェイク（破壊数が多いほど少し強めに）
    fxFlash('rgba(255, 140, 0, 0.35)', 180);
    fxShake(document.getElementById('centerPanel'), Math.min(6 + highlightedCells.length, 18), 350);

    // 全セルを同時に少し保持してから一括で消す
    const holdTime = Math.min(wt, 450);
    await wait(holdTime);

    highlightedCells.forEach(cell => cell.remove());
}

async function getRandomTopStones(count) {
    try {
        if (count < 1 || count > 7) {
            console.error("Count must be between 1 and 7.");
            return null;
        }

        const q = roomQuery();
        const querySnapshot = await getDocs(q);

        if (querySnapshot.empty) {
            console.error("Room not found");
            return null;
        }

        const roomDoc = querySnapshot.docs[0];
        const roomData = roomDoc.data();
        const stonesData = roomData.stones || {};

        // すべての列を取得し、石がある列だけを抽出
        const allColumnsWithStones = [...new Set(Object.keys(stonesData).map(key => key.split('_')[0]))];

        // 石がある列が count より少ない場合、count をその列数に合わせる
        const columnsToSelect = Math.min(count, allColumnsWithStones.length);

        // ランダムに列を選択（重複なし）
        const selectedColumns = [];
        while (selectedColumns.length < columnsToSelect) {
            const randomIndex = Math.floor(Math.random() * allColumnsWithStones.length);
            const randomColumn = allColumnsWithStones[randomIndex];
            if (!selectedColumns.includes(randomColumn)) {
                selectedColumns.push(randomColumn);
            }
        }

        // 選択した列の一番上の石を取得
        const result = [];
        selectedColumns.forEach(col => {
            const topRow = getTopStoneInColumn(stonesData, col);
            if (topRow !== null) {
                result.push({ column: parseInt(col), row: topRow });
            }
        });

        return result;
    } catch (error) {
        console.error("Error getting random top stones:", error);
        return null;
    }
}

// 指定された列で一番上の石を取得するヘルパー関数
function getTopStoneInColumn(stonesData, column) {
    return _getTopStoneInColumn(stonesData, column);
}

//------------------------------------------------------------------------------------------------

async function ult_downThinkingTime() {

  try {
    const q = roomQuery();
    const querySnapshot = await getDocs(q);
    if (querySnapshot.empty) return;

    for (const roomDoc of querySnapshot.docs) {
      const roomData = roomDoc.data();


      const [p1_chargeNow, p2_chargeNow] = await getcharge(roomData, false);
      // UltCount の加算は ult_CntUP() で済み。ここでは現在値を取得するだけ（normalAttack=true で加算しない）
      const [p1_UltCount, p2_UltCount] = await getUltCount(roomData, true);

      // ② 相手側の TimeLimit だけを減らす（自分側は絶対に触らない）
      const roomDocRef = doc(db, "connectRooms", roomDoc.id);
      if (player_info === "P1") {
        // 自分がP1 → 相手はP2 → player2_TimeLimit を減らす
        const p2_Time = Math.max(0, (roomData.player2_TimeLimit ?? 100) - 19);
        playerRight_TimeLimit = p2_Time;
        await updateDoc(roomDocRef, {
          player1_ChargeNow: p1_chargeNow,
          player2_ChargeNow: p2_chargeNow,
          player2_TimeLimit: p2_Time,
        });
      } else {
        // 自分がP2 → 相手はP1 → player1_TimeLimit を減らす
        const p1_Time = Math.max(0, (roomData.player1_TimeLimit ?? 100) - 19);
        playerRight_TimeLimit = p1_Time;
        await updateDoc(roomDocRef, {
          player1_ChargeNow: p1_chargeNow,
          player2_ChargeNow: p2_chargeNow,
          player1_TimeLimit: p1_Time,
        });
      }
    }
  } catch (error) {
    console.error("[ULT] 思考時間更新でエラー:", error);
  }
}

//------------------------------------------------------------------------------------------------

async function ult_Top2Delete() {    
    const stonesToDelete = await getTop2Stones();

    // 石をハイライト
    // 石をハイライトして削除(相手の画面でも同じ演出を流す)
    await deleteStones(stonesToDelete, 100);
}

async function getTop2Stones() {
    return _getTop2Stones();
}

//------------------------------------------------------------------------------------------------

async function ult_randomAbility(){
    
    try {
        const q = roomQuery();
        
        // getDocs に await を追加
        const querySnapshot = await getDocs(q);

        // Firestore のデータを更新
        for (const roomDoc of querySnapshot.docs) {
            const roomData = roomDoc.data(); // roomData を定義
            const [p1_chargeNow, p2_chargeNow] = await getcharge(roomData, false); // roomData を渡す
            // UltCount の加算は ult_CntUP() で済み。ここでは現在値を取得するだけ
            const [p1_UltCount, p2_UltCount] = await getUltCount(roomData, true);
            const roomDocRef = doc(db, "connectRooms", roomDoc.id);

            // 更新
            changeStone = roomData.changeStone === 0 ? 2 : 3;
            
            await updateDoc(roomDocRef, { 
                player1_ChargeNow: p1_chargeNow,
                player2_ChargeNow: p2_chargeNow,
                changeStone: changeStone
            });
        }
    } catch (error) {
        console.error("エラーが発生しました:", error);
    }
}

//------------------------------------------------------------------------------------------------

async function ult_madness() {

    const randomStones = getRandomThreeNumbers();
    
    const stonesToDelete = await getStonesToDelete(randomStones, 6);

    // 石をハイライト
    // 石をハイライトして削除(相手の画面でも同じ演出を流す)
    await deleteStones(stonesToDelete, 250);
    
}

// 石の色を逆転する関数
async function changeStonesColor(stonesData, redChangeStones, yellowChangeStones) {
    return _changeStonesColor(stonesData, redChangeStones, yellowChangeStones);
}

// Firestoreに新しいstonesDataを更新する関数
async function updateRoomWithNewStones(roomDocId, stonesData, p1_chargeNow, p2_chargeNow, p1_UltCount, p2_UltCount) {
    const roomDocRef = doc(db, "connectRooms", roomDocId);

    // バッチ処理で更新
    const batch = writeBatch(db);

    // stonesのデータを更新
    batch.update(roomDocRef, {
        stones: stonesData,
    });

    // Roomドキュメントの追加の更新
    batch.update(roomDocRef, {
        player1_ChargeNow: p1_chargeNow,
        player1_UltCount: p1_UltCount,
        player2_ChargeNow: p2_chargeNow,
        player2_UltCount: p2_UltCount
    });

    // バッチをコミットして更新
    await batch.commit();
}


// 赤と黄色の変更する石の座標を取得する関数
async function getStonesToChange(stonesData, count) {
    return _getStonesToChange(stonesData, count);
}

// ランダムに指定数の要素を取得する関数
function getRandomElements(array, count) {
    return _getRandomElements(array, count);
}

//------------------------------------------------------------------------------------------------


// 必殺技の回数+1とチャージ消費(150)を、ボタンを押した時点で書き込む(2026-10-22)。
// 以前はチャージを各必殺技の処理の中で引いていて、ゲージの表示も次に石を落とすまで変わらなかったため、
// 両方の画面で「必殺技の後の投下」と同時にゲージが減って見えていた。
// ここで払った後は、各必殺技の getcharge(…, false) は引かずに今の値を返す(ultChargePaid)
let ultChargePaid = false;
let ultPayPromise = null;

async function ult_CntUP() {

    // 自分のゲージはすぐ減らして見せる
    playerLeft_ChargeNow = Math.max(0, playerLeft_ChargeNow - 150);
    ultChargePaid = true;
    updateGauge();

    try {
        const q = roomQuery();
        const querySnapshot = await getDocs(q);

        for (const roomDoc of querySnapshot.docs) {
            const roomData = roomDoc.data();

            const [p1_UltCount, p2_UltCount] = await getUltCount(roomData, false);
            const oppCharge = (player_info === 'P1' ? roomData.player2_ChargeNow : roomData.player1_ChargeNow) ?? 0;
            playerRight_ChargeNow = oppCharge;

            const roomDocRef = doc(db, "connectRooms", roomDoc.id);
            await updateDoc(roomDocRef, {
                player1_UltCount: p1_UltCount,
                player2_UltCount: p2_UltCount,
                player1_ChargeNow: player_info === 'P1' ? playerLeft_ChargeNow : oppCharge,
                player2_ChargeNow: player_info === 'P1' ? oppCharge : playerLeft_ChargeNow,
            });
        }
    } catch (error) {
        console.error("処理中にエラーが発生しました。:", error);
    }
}

//------------------------------------------------------------------------------------------------

async function ult_ruanMei() {
    try {
        const q = roomQuery();
        const querySnapshot = await getDocs(q);

        if (querySnapshot.empty) {
            console.error("Room not found.");
            return;
        }

        const roomDoc = querySnapshot.docs[0];
        const roomData = roomDoc.data();
        const localStones = Object.assign({}, roomData.stones || {});
        for (const key in localStones) {
            localStones[key] = Object.assign({}, localStones[key]);
        }

        const myColor = playerLeft_Color;
        const opponentColor = myColor === 'red' ? 'yellow' : 'red';

        // Phase 1: 相手の石をランダムに3個選び自分の色に変換
        const opponentKeys = Object.keys(localStones).filter(k => localStones[k]?.color === opponentColor);
        const keysToConvert = getRandomElements(opponentKeys, Math.min(3, opponentKeys.length));

        const beforeConvert = cloneStones(localStones);
        for (const key of keysToConvert) {
            localStones[key] = Object.assign({}, localStones[key], { color: myColor });
        }

        // 変換後の勝利判定（Phase 2 実行前に確認）
        const winAfterConvert = checkWin(localStones);

        // Phase 1 をFirestoreへ書き込み（チャージ消費もここで処理）。書き込みと同時に演出(相手の画面でも同じ演出)
        const [p1_chargeNow, p2_chargeNow] = await getcharge(roomData, false);
        const roomDocRef = doc(db, "connectRooms", roomDoc.id);
        await writeAndPlayFx(roomDocRef, { player1_ChargeNow: p1_chargeNow, player2_ChargeNow: p2_chargeNow },
            newFx('convert', { keys: keysToConvert }), beforeConvert, cloneStones(localStones));

        if (winAfterConvert.red || winAfterConvert.yellow) {
            // 変換で勝利確定 → handleRoomUpdateが両側で勝利処理を行う
            return;
        }

        await wait(700); // 変換後の盤面を見せる間

        // Phase 2: 自分の石をランダムに6個選び破壊（重力落下あり）
        const myKeys = Object.keys(localStones).filter(k => localStones[k]?.color === myColor);
        const keysToDelete = getRandomElements(myKeys, Math.min(6, myKeys.length));

        if (keysToDelete.length === 0) return;

        // 破壊して重力で落とす。書き込みと同時に演出(相手の画面でも同じ演出)
        const beforeDelete = cloneStones(localStones);
        for (const key of keysToDelete) delete localStones[key];
        applyGravity(localStones, keysToDelete);
        await writeAndPlayFx(roomDocRef, {}, newFx('destroy', { keys: keysToDelete, gravity: true }), beforeDelete, cloneStones(localStones));

    } catch (error) {
        console.error("ルアン・メェイの必殺技処理中にエラーが発生しました:", error);
    }
}

// 指定キーの列について、石を重力で下に詰め直す
function applyGravity(stonesRef, deletedKeys) {
    const affectedCols = new Set(deletedKeys.map(k => k.split('_')[0]));
    for (const col of affectedCols) {
        const colStones = [];
        for (let r = rows - 1; r >= 0; r--) {
            const key = `${col}_${r}`;
            if (stonesRef[key]) {
                colStones.push(stonesRef[key]);
                delete stonesRef[key];
            }
        }
        for (let i = 0; i < colStones.length; i++) {
            stonesRef[`${col}_${rows - 1 - i}`] = colStones[i];
        }
    }
}

function animateGravitySmooth(stonesRef, deletedKeys) {
    return new Promise(resolve => {
        const affectedCols = new Set(deletedKeys.map(k => k.split('_')[0]));
        const movingStones = [];

        for (const col of affectedCols) {
            const colEntries = [];
            for (let r = rows - 1; r >= 0; r--) {
                const key = `${col}_${r}`;
                if (stonesRef[key]) {
                    colEntries.push({ r, data: stonesRef[key] });
                    delete stonesRef[key];
                }
            }
            for (let i = 0; i < colEntries.length; i++) {
                const targetRow = rows - 1 - i;
                const fromRow = colEntries[i].r;
                if (fromRow !== targetRow) {
                    movingStones.push({
                        col: parseInt(col),
                        data: colEntries[i].data,
                        currentY: fromRow * cellSize,
                        targetY: targetRow * cellSize,
                    });
                } else {
                    stonesRef[`${col}_${fromRow}`] = colEntries[i].data;
                }
            }
        }

        stonesData = stonesRef;

        if (movingStones.length === 0) { init_drawBoard(true); resolve(); return; }

        const interval = setInterval(() => {
            for (const s of movingStones) {
                if (s.currentY < s.targetY) s.currentY = Math.min(s.currentY + 10, s.targetY);
            }
            init_drawBoard(true);
            for (const s of movingStones) drawPiece(s.col, s.currentY, s.data.color);

            if (movingStones.every(s => s.currentY >= s.targetY)) {
                clearInterval(interval);
                for (const s of movingStones) {
                    stonesRef[`${s.col}_${s.targetY / cellSize}`] = s.data;
                }
                stonesData = stonesRef;
                init_drawBoard(true);
                resolve();
            }
        }, 10);
    });
}

//------------------------------------------------------------------------------------------------
// 鍾離：封鎖列のビジュアルオーバーレイ管理
function updateZhongliBlockOverlays() {
    pvpZhongliOverlays.forEach(el => el.remove());
    pvpZhongliOverlays = [];
    if (!pvpZhongliBlocked || pvpZhongliBlocked.length === 0) return;

    const boardWrap = document.getElementById('boardWrap');
    if (!boardWrap) return;
    const wrapRect = boardWrap.getBoundingClientRect();
    const canvas = document.getElementById('connect4Canvas');
    const canvasRect = canvas.getBoundingClientRect();
    const colWidth = wrapRect.width / cols;

    for (const col of pvpZhongliBlocked) {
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
        pvpZhongliOverlays.push(overlay);
    }
}

// PvP用非満杯列をランダムに選ぶヘルパー
function pvpGetNonFullCols(count) {
    const nonFull = [];
    for (let c = 0; c < cols; c++) {
        if (findAvailableRow(c, stonesData) >= 0) nonFull.push(c);
    }
    return getRandomElements(nonFull, Math.min(count, nonFull.length));
}

//------------------------------------------------------------------------------------------------
// PvP クロスターンエフェクト処理
// handleRoomUpdate の「勝利なし」ブランチから呼び出される
async function processPvpCrossTurnEffects(turnJustChangedToMe) {
    if (!turnJustChangedToMe || !isTurnPlayer()) return;

    try {
        // ⓪ 爆弾：番の開始時に残りターン数を減らし、0で爆発(2026-10-21)
        await processPvpBomb();

        // ① ドゥリン：自分のターン開始時に自動破壊
        if (pvpDurinPending && playerLeft_Color === pvpDurinCasterColor) {
            const q = roomQuery();
            const querySnapshot = await getDocs(q);
            if (!querySnapshot.empty) {
                const roomDoc = querySnapshot.docs[0];
                const localStones = Object.assign({}, roomDoc.data().stones || {});
                for (const k in localStones) localStones[k] = Object.assign({}, localStones[k]);

                // 2026-10-30: 2回目も相手の石だけを1個
                const enemyColor = otherColor(playerLeft_Color);
                const allKeys = Object.keys(localStones).filter((k) => localStones[k].color === enemyColor);
                const toDelete = getRandomElements(allKeys, Math.min(1, allKeys.length));
                const before = cloneStones(localStones);
                for (const key of toDelete) delete localStones[key];
                applyGravity(localStones, toDelete);
                await writeAndPlayFx(doc(db, "connectRooms", roomDoc.id), {
                    'abilityState.durinPending': false,
                    'abilityState.durinCasterColor': null
                }, newFx('destroy', { keys: toDelete, gravity: true }), before, cloneStones(localStones));
                pvpDurinPending = false;
            }
        }

        // ② 鍾離：ターン開始時の封鎖処理（相手3ターン封鎖→自分のターン毎に再抽選）
        if (pvpZhongliBlocked !== null && playerLeft_Color === pvpZhongliCasterColor) {
            if (pvpZhongliTurnsLeft === 3) {
                // 相手1回目終了 → 再封鎖（2列再抽選）
                const newCols = pvpGetNonFullCols(2);
                pvpZhongliBlocked = newCols;
                pvpZhongliTurnsLeft = 2;
                await updateDoc(firestoreRoomDocRef, {
                    'abilityState.zhongliBlocked': newCols,
                    'abilityState.zhongliTurnsLeft': 2
                });
                updateZhongliBlockOverlays();
            } else if (pvpZhongliTurnsLeft === 2) {
                // 相手2回目終了 → 再封鎖（2列再抽選）
                const newCols = pvpGetNonFullCols(2);
                pvpZhongliBlocked = newCols;
                pvpZhongliTurnsLeft = 1;
                await updateDoc(firestoreRoomDocRef, {
                    'abilityState.zhongliBlocked': newCols,
                    'abilityState.zhongliTurnsLeft': 1
                });
                updateZhongliBlockOverlays();
            } else if (pvpZhongliTurnsLeft === 1) {
                // 相手3回目終了 → 封鎖解除
                pvpZhongliBlocked = null;
                pvpZhongliTurnsLeft = 0;
                pvpZhongliCasterColor = null;
                await updateDoc(firestoreRoomDocRef, {
                    'abilityState.zhongliBlocked': null,
                    'abilityState.zhongliTurnsLeft': 0,
                    'abilityState.zhongliCasterColor': null
                });
                updateZhongliBlockOverlays();
            }
        }

        // ③ ケリュドラ(2026-10-30 改)：相手ターン後、自分(発動者)のターン開始時に、空いている全部の列へ
        //    相手の石を1つずつ落とし、そのうちランダムな1つを自分の色に変える(connectEngine.js・soloLogic.js と同じ決まり)
        if (pvpCerluaActive && playerLeft_Color === pvpCerluaCasterColor) {
            const victimColor = playerLeft_Color === 'red' ? 'yellow' : 'red';
            const q = roomQuery();
            const querySnapshot = await getDocs(q);
            if (!querySnapshot.empty) {
                const roomDoc = querySnapshot.docs[0];
                const before = cloneStones(roomDoc.data().stones || {});
                const after = cloneStones(before);
                const dropped = [];
                for (let c = 0; c < cols; c++) {
                    const r = findAvailableRow(c, after);
                    if (r < 0) continue;
                    // extra: 追加投下の石。直前のターンの石は落下演出のため描かない決まりなので、印を付けて常に描く
                    after[`${c}_${r}`] = { color: victimColor, turnCount: turnCount - 1, extra: true };
                    dropped.push(`${c}_${r}`);
                }
                pvpCerluaActive = false;
                if (dropped.length) {
                    const k = dropped[Math.floor(Math.random() * dropped.length)];
                    after[k] = Object.assign({}, after[k], { color: playerLeft_Color });
                    await writeAndPlayFx(doc(db, "connectRooms", roomDoc.id),
                        { 'abilityState.cerluaActive': false, 'abilityState.cerluaCasterColor': null },
                        newFx('cerydra', { keys: [k], dropped, victimColor }), before, after);
                    stonesData = after;
                } else {
                    // 全列満杯：追加投下なしでフラグのみクリア
                    await updateDoc(firestoreRoomDocRef, { 'abilityState.cerluaActive': false, 'abilityState.cerluaCasterColor': null });
                }
            }
        }
    } catch (e) {
        console.error("[CrossTurn] エフェクト処理中にエラー:", e);
    }
}

//------------------------------------------------------------------------------------------------
// 新キャラクター必殺技

async function ult_lowen() {
    try {
        const q = roomQuery();
        const querySnapshot = await getDocs(q);
        if (querySnapshot.empty) return;

        const roomDoc = querySnapshot.docs[0];
        const roomData = roomDoc.data();
        const localStones = Object.assign({}, roomData.stones || {});
        for (const key in localStones) localStones[key] = Object.assign({}, localStones[key]);

        // 2026-10-22: 下から2段目(row 4)の「相手の石だけ」を破壊する(以前は自分の石も含めて全部)
        const enemy = otherColor(playerLeft_Color);
        const keysToDelete = Object.keys(localStones).filter(k => k.endsWith('_4') && localStones[k].color === enemy);
        // 対象が無くても必殺技は使ったので、チャージは下で必ず消費する(以前は対象なしだと消費せずに終わっていた)
        const before = cloneStones(localStones);
        for (const key of keysToDelete) delete localStones[key];
        applyGravity(localStones, keysToDelete);

        const roomDocRef = doc(db, "connectRooms", roomDoc.id);
        const [p1_chargeNow, p2_chargeNow] = await getcharge(roomData, false);
        await writeAndPlayFx(roomDocRef, { player1_ChargeNow: p1_chargeNow, player2_ChargeNow: p2_chargeNow },
            newFx('destroy', { keys: keysToDelete, gravity: true }), before, cloneStones(localStones));
    } catch (error) {
        console.error("ローエンの必殺技処理中にエラーが発生しました:", error);
    }
}

async function ult_zhongli() {
    try {
        // 非満杯列からランダムに2列選択して封鎖
        const nonFullCols = pvpGetNonFullCols(2);
        pvpZhongliBlocked = nonFullCols;
        pvpZhongliTurnsLeft = 3; // 相手3ターン封鎖
        pvpZhongliCasterColor = playerLeft_Color;

        await updateDoc(firestoreRoomDocRef, {
            'abilityState.zhongliBlocked': nonFullCols,
            'abilityState.zhongliTurnsLeft': 2,
            'abilityState.zhongliCasterColor': playerLeft_Color
        });
        updateZhongliBlockOverlays();
        await wait(600);
    } catch (error) {
        console.error("鍾離の必殺技処理中にエラーが発生しました:", error);
    }
}

async function ult_saphel() {
    try {
        // 相手のキャラIDを取得
        const opponentCharaID = playerRight_CharaID;
        const opponentData = getCharacterDataByID(opponentCharaID);
        if (!opponentData || opponentData.charaID === '013') {
            return;
        }
        const fn = abilities[opponentData.process];
        if (fn) {
            await fn();
        }
    } catch (error) {
        console.error("サフェルの必殺技処理中にエラーが発生しました:", error);
    }
}

async function ult_durin() {
    try {
        const q = roomQuery();
        const querySnapshot = await getDocs(q);
        if (querySnapshot.empty) return;

        const roomDoc = querySnapshot.docs[0];
        const roomData = roomDoc.data();
        const localStones = Object.assign({}, roomData.stones || {});
        for (const key in localStones) localStones[key] = Object.assign({}, localStones[key]);

        // 即時に相手の石を1個破壊(2026-10-30)
        const enemyColor = otherColor(playerLeft_Color);
        const allKeys = Object.keys(localStones).filter((k) => localStones[k].color === enemyColor);
        const toDelete = getRandomElements(allKeys, Math.min(1, allKeys.length));
        const before = cloneStones(localStones);
        for (const key of toDelete) delete localStones[key];
        applyGravity(localStones, toDelete);

        const roomDocRef = doc(db, "connectRooms", roomDoc.id);
        const [p1_chargeNow, p2_chargeNow] = await getcharge(roomData, false);
        await writeAndPlayFx(roomDocRef, {
            player1_ChargeNow: p1_chargeNow,
            player2_ChargeNow: p2_chargeNow,
            'abilityState.durinPending': true,
            'abilityState.durinCasterColor': playerLeft_Color
        }, newFx('destroy', { keys: toDelete, gravity: true }), before, cloneStones(localStones));
        pvpDurinPending = true;
        pvpDurinCasterColor = playerLeft_Color;
    } catch (error) {
        console.error("ドゥリンの必殺技処理中にエラーが発生しました:", error);
    }
}

async function ult_cerylua() {
    try {
        pvpCerluaActive = true;
        pvpCerluaCasterColor = playerLeft_Color;
        await updateDoc(firestoreRoomDocRef, {
            'abilityState.cerluaActive': true,
            'abilityState.cerluaCasterColor': playerLeft_Color
        });
        await wait(400);
    } catch (error) {
        console.error("ケリュドラの必殺技処理中にエラーが発生しました:", error);
    }
}

async function ult_silverwolf() {
    try {
        if (playerLeft_Color === 'red') {
            red_Win++;
            updateWinLabels(red_Win, yellow_Win);
        } else {
            yellow_Win++;
            updateWinLabels(yellow_Win, red_Win);
        }

        await wait(800);

        if (red_Win >= 3 || yellow_Win >= 3) {
            // 即座に試合終了：Firestoreにフラグを書き込み、相手にも通知する
            if (isMatchFinalized) return;
            isMatchFinalized = true;
            const winningColor = red_Win >= 3 ? 'red' : 'yellow';
            const isStraightWin = winningColor === 'red' ? yellow_Win === 0 : red_Win === 0;

            await updateDoc(firestoreRoomDocRef, {
                red_Win: red_Win,
                yellow_Win: yellow_Win,
                'abilityState.silverwolfMatchWinner': winningColor
            });

            await handleBO3Final(winningColor, "normal", { isStraightWin, isComebackWin: false });
            displayVictory(winningColor);
        } else {
            // 3ポイント未満：勝利数だけをFirestoreに同期し、盤面も手番もそのまま(使った本人がそのまま石を置ける。ソロ・CPU戦と同じ)
            // 2026-10-25: 相手の画面は「turnCount が同じ更新」の所でポイントを受け取る(以前は受け取れず、表示がずれていた)
            await updateDoc(firestoreRoomDocRef, {
                red_Win: red_Win,
                yellow_Win: yellow_Win
            });
        }
    } catch (error) {
        console.error("銀狼LV.999の必殺技処理中にエラーが発生しました:", error);
    }
}

//------------------------------------------------------------------------------------------------
// アベンチュリン：ダイスロール(2026-10-21)
// 振った側が出目を決め、abilityState.dice に書く(相手の画面でも同じ出目を転がすため)。
// 演出(diceRoll.js)が終わってから効果を処理する。効果の色は花火の色反転に関係なく本来の色(ルアン・メェイと同じ)。
// ただし 5 の追加投下はホタルと同じく「打つ石」なので色反転の影響を受ける。
async function ult_dice() {
    diceInProgress = true;
    try {
        const n = 1 + Math.floor(Math.random() * 6);
        const seq = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        lastDiceSeq = seq;
        await updateDoc(firestoreRoomDocRef, { 'abilityState.dice': { n, seq, by: player_info } });
        await playDiceRoll(document.getElementById('boardWrap'), n);
        await applyDiceEffect(n);
    } catch (error) {
        console.error("ダイスロールの処理中にエラーが発生しました:", error);
    } finally {
        diceInProgress = false;
    }
}

async function applyDiceEffect(n) {
    const q = roomQuery();
    const querySnapshot = await getDocs(q);
    if (querySnapshot.empty) return;
    const roomDoc = querySnapshot.docs[0];
    const roomData = roomDoc.data();
    const roomDocRef = doc(db, "connectRooms", roomDoc.id);
    const localStones = Object.assign({}, roomData.stones || {});
    for (const key in localStones) localStones[key] = Object.assign({}, localStones[key]);
    const myColor = playerLeft_Color;
    const oppColor = myColor === 'red' ? 'yellow' : 'red';
    const keysOf = (color) => Object.keys(localStones).filter((k) => localStones[k]?.color === color);

    // 必殺技のチャージ消費(150)。getcharge(false) は1回だけ呼ぶこと(呼ぶたびに150減る)
    let [p1_chargeNow, p2_chargeNow] = await getcharge(roomData, false);
    const addMyCharge = (v) => {
        playerLeft_ChargeNow = Math.min(200, playerLeft_ChargeNow + v);
        if (player_info === 'P1') p1_chargeNow = playerLeft_ChargeNow; else p2_chargeNow = playerLeft_ChargeNow;
    };
    const addOppCharge = (v) => {
        playerRight_ChargeNow = Math.min(200, (playerRight_ChargeNow ?? 0) + v);
        if (player_info === 'P1') p2_chargeNow = playerRight_ChargeNow; else p1_chargeNow = playerRight_ChargeNow;
    };

    // 石を壊して重力で落とす(ドゥリン・ルアン・メェイと同じ見せ方)。演出は書き込みと同時に下でまとめて流す
    const before = cloneStones(localStones);
    let fx = null;
    const destroy = async (keys) => {
        if (keys.length === 0) return;
        for (const key of keys) delete localStones[key];
        applyGravity(localStones, keys);
        fx = newFx('destroy', { keys, gravity: true });
    };

    const payload = {};
    switch (n) {
        case 1: await destroy(getRandomElements(keysOf(myColor), 2)); break;
        case 2: addOppCharge(50); break;
        case 3: await destroy(getRandomElements(keysOf(oppColor), 1)); break;
        case 4: {
            const keys = getRandomElements(keysOf(oppColor), 1);
            if (keys.length > 0) {
                for (const key of keys) localStones[key] = Object.assign({}, localStones[key], { color: myColor });
                fx = newFx('convert', { keys });
            }
            break;
        }
        case 5: {
            // ホタルと同じ追加投下(ターンは続く)。ターン数は1進める(ホタルと同じ)
            const col = pvpGetNonFullCols(1)[0];
            if (col !== undefined) {
                const row = findAvailableRow(col, localStones);
                const color = changeStone > 0 ? oppColor : myColor;
                const currentTurnCount = roomData.turnCount ?? 1;
                localStones[`${col}_${row}`] = { color, turnCount: currentTurnCount };
                payload.turnCount = currentTurnCount + 1;
                moveSound.currentTime = 0;
                moveSound.play().catch(() => {});
            }
            addMyCharge(50);
            break;
        }
        case 6: await destroy(getRandomElements(keysOf(oppColor), 3)); break;
    }

    const basePayload = { ...payload, player1_ChargeNow: p1_chargeNow, player2_ChargeNow: p2_chargeNow };
    if (fx) {
        await writeAndPlayFx(roomDocRef, basePayload, fx, before, cloneStones(localStones));
        return;
    }
    await updateDoc(roomDocRef, { ...basePayload, stones: localStones });
    stonesData = localStones;
    init_drawBoard(true);
}

//------------------------------------------------------------------------------------------------
// 魈：靖妖儺舞(2026-10-21) — ランダムな縦2列を選び、2列の石を列ごと入れ替える。
// 中身が同じ2列(どちらも空など)を入れ替えても何も起きないので、中身が違う組み合わせから選ぶ
function pickColumnSwapPair(stonesRef) {
    const colKey = (c) => {
        const parts = [];
        for (let r = 0; r < rows; r++) parts.push(stonesRef[`${c}_${r}`]?.color || '-');
        return parts.join('');
    };
    const pairs = [];
    for (let a = 0; a < cols; a++) for (let b = a + 1; b < cols; b++) if (colKey(a) !== colKey(b)) pairs.push([a, b]);
    return pairs.length ? pairs[Math.floor(Math.random() * pairs.length)] : null;
}

async function ult_columnSwap() {
    try {
        const q = roomQuery();
        const querySnapshot = await getDocs(q);
        if (querySnapshot.empty) return;
        const roomDoc = querySnapshot.docs[0];
        const roomData = roomDoc.data();
        const localStones = Object.assign({}, roomData.stones || {});
        for (const key in localStones) localStones[key] = Object.assign({}, localStones[key]);
        const [p1_chargeNow, p2_chargeNow] = await getcharge(roomData, false);

        const pair = pickColumnSwapPair(localStones);
        const before = cloneStones(localStones);
        let swapKeys = [];
        if (pair) {
            const [a, b] = pair;
            swapKeys = Object.keys(localStones).filter((k) => [a, b].includes(Number(k.split('_')[0])));
            for (let r = 0; r < rows; r++) {
                const ka = `${a}_${r}`, kb = `${b}_${r}`;
                const va = localStones[ka], vb = localStones[kb];
                delete localStones[ka]; delete localStones[kb];
                if (vb) localStones[ka] = vb;
                if (va) localStones[kb] = va;
            }
        }
        await writeAndPlayFx(doc(db, "connectRooms", roomDoc.id), { player1_ChargeNow: p1_chargeNow, player2_ChargeNow: p2_chargeNow },
            newFx('swap', { keys: swapKeys }), before, cloneStones(localStones));
    } catch (error) {
        console.error("魈の必殺技処理中にエラーが発生しました:", error);
    }
}

//------------------------------------------------------------------------------------------------
// 重力反転(2026-10-21): 盤面を上下にひっくり返し、各列の積み順を逆にして落とし直す
async function ult_gravityFlip() {
    try {
        const q = roomQuery();
        const querySnapshot = await getDocs(q);
        if (querySnapshot.empty) return;
        const roomDoc = querySnapshot.docs[0];
        const roomData = roomDoc.data();
        const [p1_chargeNow, p2_chargeNow] = await getcharge(roomData, false);
        const { stones: flipped } = gravityFlip(roomData.stones || {}, rows, cols);
        await writeAndPlayFx(doc(db, "connectRooms", roomDoc.id), { player1_ChargeNow: p1_chargeNow, player2_ChargeNow: p2_chargeNow },
            newFx('flip'), cloneStones(roomData.stones), flipped);
    } catch (error) {
        console.error("重力反転の処理中にエラーが発生しました:", error);
    }
}

// 爆弾(2026-10-21): 相手の石を1つ爆弾にする。爆発は使った人の次の番の開始時(processPvpCrossTurnEffects)
// 2026-10-30: 一番多く相手の石を巻き込める石を選ぶ(同点はランダム)
async function ult_bomb() {
    try {
        const q = roomQuery();
        const querySnapshot = await getDocs(q);
        if (querySnapshot.empty) return;
        const roomDoc = querySnapshot.docs[0];
        const roomData = roomDoc.data();
        const [p1_chargeNow, p2_chargeNow] = await getcharge(roomData, false);
        const localStones = Object.assign({}, roomData.stones || {});
        for (const key in localStones) localStones[key] = Object.assign({}, localStones[key]);
        const oppColor = otherColor(playerLeft_Color);
        // 爆弾は同時に1つだけ(前の爆弾が残っていたら、そちらは消える)
        for (const key in localStones) if (localStones[key].bomb) delete localStones[key].bomb;
        const target = getRandomElements(bestBombTargets(localStones, rows, cols, oppColor, (v) => v.color), 1)[0];
        const payload = { player1_ChargeNow: p1_chargeNow, player2_ChargeNow: p2_chargeNow };
        const before = cloneStones(roomData.stones);
        if (target) {
            localStones[target].bomb = true;
            pvpBomb = { casterColor: playerLeft_Color, turnsLeft: BOMB_TURNS };
            payload['abilityState.bomb'] = pvpBomb;
        }
        await writeAndPlayFx(doc(db, "connectRooms", roomDoc.id), payload,
            newFx('mark', { keys: target ? [target] : [] }), before, cloneStones(localStones));
    } catch (error) {
        console.error("爆弾の処理中にエラーが発生しました:", error);
    }
}

// 爆弾: 両者の番の開始時に呼ぶ(その番の人が書き込む)。残りターン数を1減らし、0になったら爆発させる。
// 2ターンなら 相手→自分 の順に減り、0になるのは使った人の番の開始時
async function processPvpBomb() {
    if (!pvpBomb) return;
    const q = roomQuery();
    const querySnapshot = await getDocs(q);
    if (querySnapshot.empty) return;
    const roomDoc = querySnapshot.docs[0];
    const roomRef = doc(db, "connectRooms", roomDoc.id);
    const localStones = Object.assign({}, roomDoc.data().stones || {});
    for (const k in localStones) localStones[k] = Object.assign({}, localStones[k]);
    const bombKey = Object.keys(localStones).find((k) => localStones[k].bomb);
    if (!bombKey) {
        // 爆弾の石が先に壊された → 不発
        pvpBomb = null;
        await updateDoc(roomRef, { 'abilityState.bomb': null });
        return;
    }
    const left = (pvpBomb.turnsLeft ?? BOMB_TURNS) - 1;
    if (left > 0) {
        pvpBomb = { ...pvpBomb, turnsLeft: left };
        await updateDoc(roomRef, { 'abilityState.bomb': pvpBomb });
        init_drawBoard(true);
        return;
    }
    const blast = bombBlastKeys(bombKey, rows, cols).filter((k) => localStones[k]);
    const before = cloneStones(localStones);
    for (const k of blast) delete localStones[k];
    applyGravity(localStones, blast);
    pvpBomb = null;
    await writeAndPlayFx(roomRef, { 'abilityState.bomb': null },
        newFx('destroy', { keys: blast, gravity: true, wt: 450 }), before, cloneStones(localStones));
}

// 反転の一手(2026-10-21): このターンに置く石で発動する(実際の反転は updateRoomWithStone で行う)
async function ult_flipTouch() {
    try {
        const q = roomQuery();
        const querySnapshot = await getDocs(q);
        if (querySnapshot.empty) return;
        const roomData = querySnapshot.docs[0].data();
        const [p1_chargeNow, p2_chargeNow] = await getcharge(roomData, false);
        await updateDoc(doc(db, "connectRooms", querySnapshot.docs[0].id), {
            player1_ChargeNow: p1_chargeNow,
            player2_ChargeNow: p2_chargeNow,
        });
        pvpFlipTouchPending = true;
    } catch (error) {
        console.error("反転の一手の処理中にエラーが発生しました:", error);
    }
}

//------------------------------------------------------------------------------------------------
// 魈：靖妖儺舞(2026-10-22) — 相手の石が一番多い縦1列を選び、その列の石を全て破壊する(列ごとなので重力は不要)
async function ult_maxColumnWipe() {
    try {
        const q = roomQuery();
        const querySnapshot = await getDocs(q);
        if (querySnapshot.empty) return;
        const roomDoc = querySnapshot.docs[0];
        const roomData = roomDoc.data();
        const localStones = Object.assign({}, roomData.stones || {});
        const [p1_chargeNow, p2_chargeNow] = await getcharge(roomData, false);
        const col = pickMaxEnemyColumn((c, r) => localStones[`${c}_${r}`]?.color || null, rows, cols, otherColor(playerLeft_Color));
        const before = cloneStones(roomData.stones);
        const keys = col >= 0 ? Object.keys(localStones).filter((k) => Number(k.split('_')[0]) === col) : [];
        for (const k of keys) delete localStones[k];
        await writeAndPlayFx(doc(db, "connectRooms", roomDoc.id), { player1_ChargeNow: p1_chargeNow, player2_ChargeNow: p2_chargeNow },
            newFx('destroy', { keys }), before, cloneStones(localStones));
    } catch (error) {
        console.error("魈の必殺技処理中にエラーが発生しました:", error);
    }
}

//------------------------------------------------------------------------------------------------
// アルハイゼン(2026-10-25): 中央3列のうち相手の石が多い2列を全て破壊
// キャストリス(2026-10-25): 外側4列のうち相手の石が多い3列を全て破壊し、壊れた自分の石1個につきチャージ CASTORICE_REFUND 回復
// (列ごと消すので重力は不要。チャージ回復は使った本人の画面で計算して、相手にはルームの値で伝わる)
async function targetColumnsWipe(candidates, k, refundPerOwn, label) {
    try {
        const q = roomQuery();
        const querySnapshot = await getDocs(q);
        if (querySnapshot.empty) return;
        const roomDoc = querySnapshot.docs[0];
        const roomData = roomDoc.data();
        const localStones = Object.assign({}, roomData.stones || {});
        let [p1_chargeNow, p2_chargeNow] = await getcharge(roomData, false);
        const enemy = otherColor(playerLeft_Color);
        const colsPicked = pickTopEnemyColumns((c, r) => localStones[`${c}_${r}`]?.color || null, rows, candidates, k, enemy);
        const before = cloneStones(roomData.stones);
        const keys = Object.keys(localStones).filter((key) => colsPicked.includes(Number(key.split('_')[0])));
        const ownLost = keys.filter((key) => localStones[key]?.color === playerLeft_Color).length;
        for (const key of keys) delete localStones[key];
        if (refundPerOwn && ownLost > 0) {
            playerLeft_ChargeNow = Math.min(200, playerLeft_ChargeNow + ownLost * refundPerOwn);
            if (player_info === 'P1') p1_chargeNow = playerLeft_ChargeNow; else p2_chargeNow = playerLeft_ChargeNow;
            updateGauge(); // 自分の画面のゲージにもすぐ反映(相手の画面はルームの値で更新される)
        }
        await writeAndPlayFx(doc(db, "connectRooms", roomDoc.id), { player1_ChargeNow: p1_chargeNow, player2_ChargeNow: p2_chargeNow },
            newFx('destroy', { keys }), before, cloneStones(localStones));
    } catch (error) {
        console.error(`${label}の必殺技処理中にエラーが発生しました:`, error);
    }
}
async function ult_targetCenter2Wipe() { await targetColumnsWipe(ALHAITHAM_COLS, 2, 0, 'アルハイゼン'); }
async function ult_targetOuter3Wipe() { await targetColumnsWipe(CASTORICE_COLS, 3, CASTORICE_REFUND, 'キャストリス'); }

//------------------------------------------------------------------------------------------------
// マダム・ヘルタ：魔法だって言ったでしょ(2026-10-22) — 相手の石が一番多い横1段の石を全て破壊し、上の石を重力で落とす
async function ult_maxRowWipe() {
    try {
        const q = roomQuery();
        const querySnapshot = await getDocs(q);
        if (querySnapshot.empty) return;
        const roomDoc = querySnapshot.docs[0];
        const roomData = roomDoc.data();
        const localStones = Object.assign({}, roomData.stones || {});
        for (const key in localStones) localStones[key] = Object.assign({}, localStones[key]);
        const [p1_chargeNow, p2_chargeNow] = await getcharge(roomData, false);
        const row = pickMaxEnemyRow((c, r) => localStones[`${c}_${r}`]?.color || null, rows, cols, otherColor(playerLeft_Color));
        const before = cloneStones(localStones);
        const keys = row >= 0 ? Object.keys(localStones).filter((k) => Number(k.split('_')[1]) === row) : [];
        for (const k of keys) delete localStones[k];
        applyGravity(localStones, keys);
        await writeAndPlayFx(doc(db, "connectRooms", roomDoc.id), { player1_ChargeNow: p1_chargeNow, player2_ChargeNow: p2_chargeNow },
            newFx('destroy', { keys, gravity: true }), before, cloneStones(localStones));
    } catch (error) {
        console.error("マダム・ヘルタの必殺技処理中にエラーが発生しました:", error);
    }
}

