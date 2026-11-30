
// キャラクターのデータ
import { ownsGachaItem } from './designSettings.js';
export const characterData = [
    { 
        src: 'public/chara/Hourousha.png', 
        charaID: '001', 
        name: '放浪者', 
        charge: 14, 
        chargeMax: 200,
        Ability: '狂言・式楽伍番', 
        AbilityDetail: '【破壊】ランダムな縦4列を選択する。その列の上から2個の石を破壊する。(10ターン目から発動可能)', 
        AbilityUseTurn: 10,  
        AbilityCutImage: 'public/chara/ult_Hourousha.png', 
        voice_select: 'public/scripts/sound/hourousha_select.wav',
        voice_attack: 'public/scripts/sound/hourousha_attack.wav',
        voice_ult: 'public/scripts/sound/hourousha_ult.wav',
        process: 'ult_allTopDelete' // 関数名を文字列として保持
    },
    { 
        src: 'public/chara/Shitorari.png', 
        charaID: '002', 
        name: 'シトラリ', 
        charge: 15, 
        chargeMax: 200,
        Ability: '諸曜の令', 
        AbilityDetail: '【破壊】ランダムな縦3列を選択する。その列の上から1個の石を破壊する。(6ターン目から発動可能)', 
        AbilityUseTurn: 6,  
        AbilityCutImage: 'public/chara/ult_Shitorari.png', 
        voice_select: 'public/scripts/sound/shitorari_select.mp3',
        voice_attack: 'public/scripts/sound/shitorari_attack.mp3',
        voice_ult: 'public/scripts/sound/shitorari_ult.mp3',
        process: 'ult_random3TopDelete' // 関数名を文字列として保持
    },
    { 
        src: 'public/chara/Aruhaizen.png', 
        charaID: '003', 
        name: 'アルハイゼン', 
        // 2026-10-25: 「中央3列からランダム2列(チャージ14)」から変更。旧処理 ult_randomCenter2Delete は残してある
        charge: 12, // 2026-11-03: 11→12 
        chargeMax: 200,
        Ability: '殊境・顕象結縛', 
        AbilityDetail: '【破壊】中央縦3列の内、相手の石が多い縦2列を選択する。その列の石を全て破壊する。(10ターン目から発動可能)', 
        AbilityUseTurn: 10,  
        AbilityCutImage: 'public/chara/ult_Aruhaizen.png', 
        voice_select: 'public/scripts/sound/aruhaizen_select.wav',
        voice_attack: 'public/scripts/sound/aruhaizen_attack.wav',
        voice_ult: 'public/scripts/sound/aruhaizen_ult.wav',
        process: 'ult_targetCenter2Wipe' // 関数名を文字列として保持
    },
    { 
        src: 'public/chara/Navia.png', 
        charaID: '004', 
        name: 'ナヴィア', 
        charge: 10, // 2026-11-03: 9→10 
        chargeMax: 200,
        Ability: '晴天を衝く霰弾のサルート', 
        AbilityDetail: '【破壊】上から横3列の石を全て破壊する。', 
        AbilityUseTurn: 1,  
        AbilityCutImage: 'public/chara/ult_Navia.png', 
        voice_select: 'public/scripts/sound/navia_select.mp3',
        voice_attack: 'public/scripts/sound/navia_attack.mp3',
        voice_ult: 'public/scripts/sound/navia_ult.mp3',
        process: 'ult_Top2Delete' // 関数名を文字列として保持
    },
    { 
        src: 'public/chara/hanabi.png', 
        charaID: '005', 
        name: '花火', 
        charge: 10, // 2026-11-03: 9→10(CPUの打ち方の調整で勝率が下がったため) 
        chargeMax: 200,
        Ability: '一人千役', 
        AbilityDetail: '【愉悦】このターンと次の相手のターン、打つ石の色を逆転させる。勝敗判定などは元の色で行う。（1ターン前に相手が「一人千役」を使用した場合、発動できない。）', 
        AbilityUseTurn: 1,  
        AbilityCutImage: 'public/chara/ult_hanabi.png', 
        voice_select: 'public/scripts/sound/hanabi_select.mp3',
        voice_attack: 'public/scripts/sound/hanabi_attack.mp3',
        voice_ult: 'public/scripts/sound/hanabi_ult.mp3',
        process: 'ult_randomAbility' // 関数名を文字列として保持
    },
    { 
        src: 'public/chara/helta.png', 
        charaID: '006', 
        name: 'マダム・ヘルタ', 
        charge: 10, 
        chargeMax: 200,
        Ability: '魔法だって言ったでしょ', 
        // 2026-10-22: 「ランダムな縦1列を全破壊(チャージ17)」から変更。旧処理 ult_randomVerticalAllDelete は盤面が埋まった時にも使うので残してある
        AbilityDetail: '【破壊】相手の石が一番多い横1段を選択し、その段の石を全て破壊する。破壊された石より上の石は重力で落下する。', 
        AbilityUseTurn: 1,  
        AbilityCutImage: 'public/chara/ult_helta.png', 
        voice_select: 'public/scripts/sound/helta_select.mp3',
        voice_attack: 'public/scripts/sound/helta_attack.mp3',
        voice_ult: 'public/scripts/sound/helta_ult.mp3', 
        process: 'ult_maxRowWipe' // 関数名を文字列として保持
    },
    { 
        src: 'public/chara/kyasu.png', 
        charaID: '007', 
        name: 'キャストリス', 
        // 2026-10-25: 「外側4列からランダム3列」から変更。旧処理 ult_madness は残してある
        charge: 16, // 2026-11-03: 15→16 
        chargeMax: 200,
        Ability: '亡者の怒哮、蘇生の鐘', 
        AbilityDetail: '【破壊】左右縦2列ずつの合計縦4列の内、相手の石が多い縦3列を選択する。その列の石を全て破壊する。【蘇生】破壊された自分の石1個につき、チャージが5回復する。(6ターン目から発動可能)', 
        AbilityUseTurn: 6,  
        AbilityCutImage: 'public/chara/ult_kyasu.png', 
        voice_select: 'public/scripts/sound/kyasu_select.mp3',
        voice_attack: 'public/scripts/sound/kyasu_attack.mp3',
        voice_ult: 'public/scripts/sound/kyasu_ult.mp3',
        process: 'ult_targetOuter3Wipe' // 関数名を文字列として保持
    },
    {
        // 2026-10-21: アベンチュリン(ダイスロール)の位置に魈を追加。アベンチュリンはID 017にして末尾(隠しキャラ候補)へ移動
        // 2026-10-22: 必殺技を「ランダムな2列を入れ替え」(ult_columnSwap、弱かった)から「相手の石が一番多い列を全破壊」に変更。入れ替えの処理は別キャラ用に残してある
        src: 'public/chara/Xiao.png',
        charaID: '008',
        name: '魈',
        charge: 11, // 2026-11-03: 13→11(CPUどうしの勝率が70%前後と高かったため)
        chargeMax: 200,
        Ability: '靖妖儺舞',
        AbilityDetail: '【破壊】相手の石が一番多い縦1列を選択し、その列の石を全て破壊する。(6ターン目から発動可能)',
        AbilityUseTurn: 6,
        AbilityCutImage: 'public/chara/ult_Xiao.png',
        voice_select: 'public/scripts/sound/Xiao_select.wav',
        voice_attack: 'public/scripts/sound/Xiao_attack.wav',
        voice_ult: 'public/scripts/sound/Xiao_ult.wav',
        process: 'ult_maxColumnWipe' // 関数名を文字列として保持
    },
    {
        src: 'public/chara/hotaru.png',
        charaID: '009',
        name: 'ホタル',
        charge: 18, // 2026-11-03: 16→18(CPUの打ち方の調整で勝率が下がったため)
        chargeMax: 200,
        Ability: 'ファイアフライ-Ⅳ-完全燃焼',
        AbilityDetail: '【連続攻撃】ランダムな縦1列を選択する。その列に自分の石を投下する。(5ターン目から発動可能)',
        AbilityUseTurn: 5,
        AbilityCutImage: 'public/chara/ult_hotaru.png',
        voice_select: 'public/scripts/sound/hotaru_select.mp3',
        voice_attack: 'public/scripts/sound/hotaru_attack.mp3',
        voice_ult: 'public/scripts/sound/hotaru_ult.mp3',
        process: 'ult_randomVertical1Drop'
    },
    {
        src: 'public/chara/ruanmama.png',
        charaID: '010',
        name: 'ルアン・メェイ',
        charge: 9,
        chargeMax: 200,
        Ability: '花に濡れても雫は払わず',
        AbilityDetail: '【変換/破壊】相手の石をランダムに３個選択し自分の石に変換する。その後、自分の石をランダムに６個選択し破壊する。(18ターン目から発動可能)',
        AbilityUseTurn: 18,
        AbilityCutImage: 'public/chara/ult_ruanmama.png',
        voice_select: 'public/scripts/sound/ruan_select.mp3',
        voice_attack: 'public/scripts/sound/ruan_attack.mp3',
        voice_ult: 'public/scripts/sound/ruan_ult.mp3',
        requiredAchievementId: 'chara_win10_006',
        requiredAchievementLabel: 'マダム・ヘルタの導き',
        process: 'ult_ruanMei'
    },
    {
        src: 'public/chara/Roen.png',
        charaID: '011',
        name: 'ローエン',
        charge: 10, // 2026-11-03: 8→10
        chargeMax: 200,
        Ability: '制裁の刻',
        // 2026-10-22: 「下から2段目の石を全て破壊(チャージ9・15ターン目から)」は自分の石も消えて弱かった(CPU同士の対戦で36%)ので、相手の石だけに変更
        AbilityDetail: '【破壊】盤面の下から2段目にある相手の石を全て破壊する。破壊された石より上の石は重力で落下する。(10ターン目から発動可能)',
        AbilityUseTurn: 10,
        AbilityCutImage: 'public/chara/ult_Roen.png',
        voice_select: 'public/scripts/sound/Roen_select.mp3',
        voice_attack: 'public/scripts/sound/Roen_attack.mp3',
        voice_ult: 'public/scripts/sound/Roen_ult.mp3',
        requiredAchievementId: 'comeback_win',
        requiredAchievementLabel: '掟破りの奇兵',
        process: 'ult_lowen'
    },
    {
        src: 'public/chara/Shori.png',
        charaID: '012',
        name: '鍾離',
        charge: 16, // 2026-11-03: 15→16(CPUどうしの勝率が38%と低かったため)
        chargeMax: 200,
        Ability: '天星',
        AbilityDetail: '【封鎖】石を投下できる列からランダムに2列を選択し相手のみ封鎖する。自分はその列に投下可能。次の自分のターン開始時にも再度発動する（列は再抽選）。この効果を3回繰り返す。(5ターン目から発動可能)',
        AbilityUseTurn: 5,
        AbilityCutImage: 'public/chara/ult_Shori.png',
        voice_select: 'public/scripts/sound/Shori_select.wav',
        voice_attack: 'public/scripts/sound/Shori_attack.wav',
        voice_ult: 'public/scripts/sound/Shori_ult.wav',
        requiredAchievementId: 'rank_gold',
        requiredAchievementLabel: 'Gold',
        process: 'ult_zhongli'
    },
    {
        src: 'public/chara/saferu.png',
        charaID: '013',
        name: 'サフェル',
        charge: 14,
        chargeMax: 200,
        Ability: '怪盗ニャンコ、参上！',
        AbilityDetail: '【模倣】相手と同じ必殺技を使用する。相手もサフェルの場合、不発となる。',
        AbilityUseTurn: 1,
        AbilityCutImage: 'public/chara/ult_saferu.png',
        voice_select: 'public/scripts/sound/saferu_select.mp3',
        voice_attack: 'public/scripts/sound/saferu_attack.mp3',
        voice_ult: 'public/scripts/sound/saferu_ult.mp3',
        requiredAchievementId: 'chara_win10_007',
        requiredAchievementLabel: 'キャストリスの導き',
        process: 'ult_saphel'
    },
    {
        src: 'public/chara/Dorin.png',
        charaID: '014',
        name: 'ドゥリン',
        charge: 15,
        chargeMax: 200,
        Ability: '漆黒の法則・燻る星',
        AbilityDetail: '【破壊】相手の石をランダムに1個破壊する。次の自分のターン開始時にも再度発動する（石は再抽選）。(8ターン目から発動可能)',
        AbilityUseTurn: 8,
        AbilityCutImage: 'public/chara/ult_Dorin.png',
        voice_select: 'public/scripts/sound/Dorin_select.mp3',
        voice_attack: 'public/scripts/sound/Dorin_attack.mp3',
        voice_ult: 'public/scripts/sound/Dorin_ult.mp3',
        process: 'ult_durin',
        requiredAchievementId: 'straight_win_10',
        requiredAchievementLabel: '圧勝３',
    },
    {
        src: 'public/chara/Keryu.png',
        charaID: '015',
        name: 'ケリュドラ',
        charge: 16,
        chargeMax: 200,
        Ability: 'Veni, vidi, vici.',
        AbilityDetail: '【呪縛】次の相手のターン、相手が石を投下した後、すべての列に相手の石を1個ずつ投下し、そのうちランダムな1個を自分の石に変える。',
        AbilityUseTurn: 1,
        AbilityCutImage: 'public/chara/ult_Keryu.png',
        voice_select: 'public/scripts/sound/Keryu_select.mp3',
        voice_attack: 'public/scripts/sound/Keryu_attack.mp3',
        voice_ult: 'public/scripts/sound/Keryu_ult.mp3',
        requiredAchievementId: 'ult_five_win',
        requiredAchievementLabel: '法の皇帝であり、盤上の支配者',
        process: 'ult_cerylua'
    },
    {
        src: 'public/chara/Ginro999.png',
        charaID: '016',
        name: '銀狼LV.999',
        charge: 8,
        chargeMax: 200,
        Ability: '無敵プレイヤー、ゲームスタート！',
        AbilityDetail: '【勝利】自分の勝利ポイントを＋１する。3ポイントに達した場合は即座に試合終了となる。',
        AbilityUseTurn: 1,
        AbilityCutImage: 'public/chara/ult_Ginro999.png',
        voice_select: 'public/scripts/sound/Ginro999_select.mp3',
        voice_attack: 'public/scripts/sound/Ginro999_attack.mp3',
        voice_ult: 'public/scripts/sound/Ginro999_ult.mp3',
        requiredAchievementId: 'solo_bakatare_all',
        requiredAchievementLabel: 'チート？使ってないよ？',
        process: 'ult_silverwolf'
    },
    { 
        src: 'public/chara/aben.png', 
        charaID: '017',
        // 2026-11-30: ガチャのSSR(景品キー 'ch:017')で解放する(ユーザーの決定)。かけら300個の交換・天井でも手に入る。
        // 以前はUP交換所の「アベンチュリン解放」(管理者・デバッガーだけに見えていた)。交換済みの人はそのまま使える(legacyUpPerk)。
        // 管理者・デバッガーは持っていなくても使える
        requiredGachaItem: 'ch:017',
        legacyUpPerk: 'aventurineUnlocked',
        name: 'アベンチュリン',
        charge: 18,
        chargeMax: 200,
        Ability: 'ロード・オブ・ルーレット', 
        // 2026-10-21: 必殺技を「相手の思考時間を19秒減少(5回まで)」(ult_downThinkingTime)からダイスロールに変更。
        // 旧効果の処理は別キャラで使えるよう gameLogic.js / soloLogic.js に残してある
        AbilityDetail: '【運命】サイコロを振り、出目で効果が決まる。\n1：自分の石を2個破壊\n2：相手のチャージ+50\n3：相手の石を1個破壊\n4：相手の石1個を自分の石に変換\n5：石を1個追加投下＋自分のチャージ+50\n6：相手の石を3個破壊',
        AbilityUseTurn: 1,  
        AbilityCutImage: 'public/chara/ult_aben.png', 
        voice_select: 'public/scripts/sound/aben_select.mp3',
        voice_attack: 'public/scripts/sound/aben_attack.mp3',
        voice_ult: 'public/scripts/sound/aben_ult.mp3',  
        process: 'ult_dice' // 関数名を文字列として保持
    },
    {
        // クレー(2026-10-22 正式な素材に差し替え)。「連勝の挑戦」クリアで解放
        src: 'public/chara/Klee.png',
        charaID: '018',
        name: 'クレー',
        charge: 16,
        chargeMax: 200,
        Ability: 'ドッカン花火',
        AbilityDetail: '【爆弾】一番多く相手の石を巻き込める相手の石を1個選び爆弾にする。次の自分の番の開始時に爆発し、周り8マスと爆弾の石を敵味方関係なく破壊する。(6ターン目から発動可能)',
        AbilityUseTurn: 6,
        AbilityCutImage: 'public/chara/ult_Klee.png',
        voice_select: 'public/scripts/sound/Klee_select.mp3',
        voice_attack: 'public/scripts/sound/Klee_attack.mp3',
        voice_ult: 'public/scripts/sound/Klee_ult.mp3',
        requiredAchievementId: 'challenge_streak_clear',
        requiredAchievementLabel: '連勝の挑戦制覇',
        process: 'ult_bomb'
    },
    {
        // フリーナ(2026-10-22 正式な素材に差し替え)。「万象の挑戦」クリアで解放
        src: 'public/chara/Furina.png',
        charaID: '019',
        name: 'フリーナ',
        charge: 14, // 2026-11-03: 12→14(CPUの打ち方の調整で勝率が下がったため)
        chargeMax: 200,
        Ability: '万民のカルナバル',
        AbilityDetail: '【反転】このターンに置いた石の左右の石の色を反転させ、最後に置いた石自身も相手の色になる。(6ターン目から発動可能)',
        AbilityUseTurn: 6,
        AbilityCutImage: 'public/chara/ult_Furina.png',
        voice_select: 'public/scripts/sound/Furina_select.mp3',
        voice_attack: 'public/scripts/sound/Furina_attack.mp3',
        voice_ult: 'public/scripts/sound/Furina_ult.mp3',
        requiredAchievementId: 'challenge_all_clear',
        requiredAchievementLabel: '万象の挑戦制覇',
        process: 'ult_flipTouch'
    },
    {
        // 星神★アッハ(2026-10-22 画像を差し替え)。「逆転の挑戦」クリアで解放。
        // 必殺技名は本家で未実装のため仮。ボイスもまだないので、無音の仮ファイル(AHA_*.mp3)を置いている(同じ名前で上書きすれば差し替わる)
        src: 'public/chara/AHA.png',
        charaID: '020',
        name: '星神★アッハ',
        charge: 14, // 2026-11-03: 15→14(CPUが必殺技をうまく使うようにしたため。人が使う時も同じ使い方ができるので少し下げた)
        chargeMax: 200,
        Ability: 'ひっくり返しの大喝采',
        AbilityDetail: '【反転】盤面を上下にひっくり返し、石を重力で落とし直す(各列の石の積み順が逆になる)。(8ターン目から発動可能)',
        AbilityUseTurn: 8,
        AbilityCutImage: 'public/chara/ult_AHA.png',
        voice_select: 'public/scripts/sound/AHA_select.mp3',
        voice_attack: 'public/scripts/sound/AHA_attack.mp3',
        voice_ult: 'public/scripts/sound/AHA_ult.mp3',
        requiredAchievementId: 'challenge_reverse_clear',
        requiredAchievementLabel: '逆転の挑戦制覇',
        process: 'ult_gravityFlip'
    }
];

// 動作確認のため、隠しキャラも含めて全キャラを一時的に選べるようにする(2026-10-21)。
// 公開前に false に戻すこと(戻すと requiredAchievementId のアチーブで解放する通常の動きになる)
// キャラを使えるか(2026-10-22 まとめた)。achievements: 解放済みアチーブIDのSet。
// upPerks: omikujiUsers.sitePerks.connect(UP交換所で交換した特典)。isStaff: 管理者・デバッガー
// ガチャのキャラは、この端末に写したガチャの所持(designSettings.js の ownsGachaItem)で判定する
export function isCharaUnlocked(c, achievements, upPerks = {}, isStaff = false) {
    if (TEST_ALL_CHARAS_UNLOCKED) return true;
    if (c.requiredGachaItem) return isStaff || ownsGachaItem(c.requiredGachaItem) || !!(c.legacyUpPerk && upPerks?.[c.legacyUpPerk]);
    return !c.requiredAchievementId || achievements.has(c.requiredAchievementId);
}

// 2026-10-22: 本番で全員に全キャラが見えてしまっていたため、手元(localhost)で開いた時だけ有効にする
export const TEST_ALL_CHARAS_UNLOCKED = typeof location !== 'undefined' && ['localhost', '127.0.0.1'].includes(location.hostname);
