// Explicit aliases, never automatic transliteration. Roster from live MenuBar read-only audit 46607330229 (2026-12-01 JST). Includes former members; not an active-member claim.
export const ROSTER={
  "PN": [
    "真昼ねる",
    "しーはむ",
    "火乃晴るい",
    "水透ユウ",
    "銘兎目あう",
    "小澄くろまる",
    "猫吸はぴ",
    "橙葉ぽん",
    "なかもとおまち"
  ],
  "TB": [
    "秋桜しゅお"
  ],
  "PD": [
    "新巻るろな",
    "愛葉はな",
    "音海まいる",
    "陰山アゲハ",
    "亀城ちかり",
    "恋歌さわこ",
    "東雲アカリ",
    "鈴木沙透",
    "氷雨セイ",
    "緋雨柚",
    "雛菊のん",
    "灯野ぺけ。",
    "夜宵カレン",
    "天辻ゆらぐ",
    "愛乃宮ゆめ",
    "桜雲ほわり",
    "彼方ルカ",
    "桜庭羽奈",
    "シグマ・イングラム",
    "瀬奈りるか",
    "猫乃間うと",
    "畑スイカ",
    "山田スバル",
    "愛上オハナ",
    "相栖るじゅ",
    "天透あわ",
    "雨海まる",
    "犬丸なでこ",
    "黄金つむぎ",
    "堂下さとり",
    "飛渡ココ",
    "フローレ・ブランカ",
    "夢ト見りんね",
    "桜堂ねる",
    "久堂れしあ",
    "黒鋼亜華",
    "七音うら",
    "花晴りら",
    "緋月・ローズ・ブレイド",
    "藤森ちとせ",
    "水無瀬天",
    "ローズ・ダマスクハート",
    "天麗らん",
    "汐月永遠",
    "牡丹雪",
    "さくさくさく",
    "銀河キララ",
    "夜雨ねむる",
    "宵坂伊織",
    "香桜あんにん",
    "天堂ライラ",
    "夕凪万夜",
    "夏凪はつみ",
    "白尾すず",
    "翡翠あかね",
    "冬星れんこん",
    "水凪るぅ",
    "狛社なの",
    "巳野みこと",
    "露草なぎ",
    "雪紫誉",
    "無月いお",
    "四葉みっけ",
    "火狐むい"
  ],
  "PP": [
    "江波キョウカ",
    "鬼多見アユム",
    "暁月クララ",
    "常磐カナメ",
    "香鳴ハノン",
    "七海ロナ",
    "藤宮コトハ",
    "夏渚まはろ"
  ],
  "JG": [
    "八千代あさ",
    "八千代よる",
    "変幻リメ",
    "なる"
  ]
};
export const ALIASES={
  "PN": {
    "METOMEAU": "銘兎目あう",
    "NAKAMOTOOMACHI": "なかもとおまち",
    "HINOHARUI": "火乃晴るい"
  },
  "PD": {
    "HATAKESUIKA": "畑スイカ",
    "KANATARUKA": "彼方ルカ",
    "MITOMIRINNE": "夢ト見りんね",
    "YAMADASUBARU": "山田スバル",
    "FUJIMORICHITOSE": "藤森ちとせ",
    "AMATOAWA": "天透あわ"
  }
};

export function personName(box,id){
 const value=String(id??'').trim(),map=Object.hasOwn(ALIASES,box)?ALIASES[box]:{};
 return Object.hasOwn(map,value.toUpperCase())?map[value.toUpperCase()]:value;
}
export function personNames(box,ids){return [...new Set(ids.map(id=>personName(box,id)).filter(Boolean))];}
export function personSearchTerms(box,ids){
 const names=personNames(box,ids),map=Object.hasOwn(ALIASES,box)?ALIASES[box]:{};
 return [...new Set([...ids,...names,...Object.entries(map).filter(([,name])=>names.includes(name)).map(([id])=>id)])];
}
export function personOptions(box,notices=[]){
 const names=[...(Object.hasOwn(ROSTER,box)?ROSTER[box]:[]),...notices.filter(n=>n.box===box).flatMap(n=>n.persons)];
 return personNames(box,names).sort((a,b)=>a.localeCompare(b,'ja'));
}
// New entries use exact canonical Wiki page names. Unmapped names remain as entered; never guess.
export function normalizePersonInput(box,text){return personNames(box,String(text??'').split(/[,、]/));}
