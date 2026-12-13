// Lesungen vergleichbar machen: Pinyin (mit Tonzahl oder Tonzeichen) und
// Zhuyin werden beide in Silben { laut, ton } zerlegt.
//   laut = Zhuyin-Buchstaben ohne Tonzeichen, ton = 1–5 (5 = neutral) oder
//   null, wenn bei der Eingabe kein Ton angegeben wurde.
// Die Umrechnung Pinyin → Zhuyin ist dieselbe wie in scripts/zh_lib.js.

const INITIALS = [
  ['zh','ㄓ'],['ch','ㄔ'],['sh','ㄕ'],['b','ㄅ'],['p','ㄆ'],['m','ㄇ'],['f','ㄈ'],
  ['d','ㄉ'],['t','ㄊ'],['n','ㄋ'],['l','ㄌ'],['g','ㄍ'],['k','ㄎ'],['h','ㄏ'],
  ['j','ㄐ'],['q','ㄑ'],['x','ㄒ'],['r','ㄖ'],['z','ㄗ'],['c','ㄘ'],['s','ㄙ'],
];
const FINALS = {
  'iong':'ㄩㄥ','iang':'ㄧㄤ','uang':'ㄨㄤ','ueng':'ㄨㄥ',
  'iao':'ㄧㄠ','ian':'ㄧㄢ','ing':'ㄧㄥ','uai':'ㄨㄞ','uan':'ㄨㄢ','ang':'ㄤ','eng':'ㄥ',
  'ia':'ㄧㄚ','ie':'ㄧㄝ','iu':'ㄧㄡ','iou':'ㄧㄡ','in':'ㄧㄣ','io':'ㄧㄛ',
  'ua':'ㄨㄚ','uo':'ㄨㄛ','ui':'ㄨㄟ','uei':'ㄨㄟ','un':'ㄨㄣ','uen':'ㄨㄣ','ue':'ㄩㄝ','ve':'ㄩㄝ',
  'van':'ㄩㄢ','vn':'ㄩㄣ','ong':'ㄨㄥ',
  'ai':'ㄞ','ei':'ㄟ','ao':'ㄠ','ou':'ㄡ','an':'ㄢ','en':'ㄣ','er':'ㄦ',
  'a':'ㄚ','o':'ㄛ','e':'ㄜ','i':'ㄧ','u':'ㄨ','v':'ㄩ',
};

// Pinyin-Silbe ohne Ton → Zhuyin-Buchstaben, oder null, wenn es keine Silbe ist.
export function lautVonPinyin(syl) {
  syl = syl.replace('u:', 'v').replace(/ü/g, 'v');
  if (syl === 'r') return 'ㄦ';
  let ini = '', rest = syl;
  for (const [p, z] of INITIALS) {
    if (syl.startsWith(p)) { ini = z; rest = syl.slice(p.length); break; }
  }
  if (ini && rest === '') return null;                 // nur ein Anlaut, keine Silbe
  if (ini && rest === 'i' && 'ㄓㄔㄕㄖㄗㄘㄙ'.includes(ini)) return ini;   // zhi, chi, shi, ri, zi, ci, si
  if (!ini) {
    if (rest === 'yi' || rest === 'i') rest = 'i';
    else if (rest === 'wu' || rest === 'u') rest = 'u';
    else if (rest === 'yu' || rest === 'v') rest = 'v';
    else if (rest.startsWith('yu')) rest = 'v' + rest.slice(2);
    else if (rest.startsWith('y')) { rest = rest.slice(1); if (!rest.startsWith('i')) rest = 'i' + rest; }
    else if (rest.startsWith('w')) { rest = rest.slice(1); if (!rest.startsWith('u')) rest = 'u' + rest; }
  }
  if (ini && 'ㄐㄑㄒ'.includes(ini) && rest.startsWith('u')) rest = 'v' + rest.slice(1);
  if (!rest) return null;
  const fin = FINALS[rest];
  return fin === undefined ? null : ini + fin;
}

// Tonzeichen im Pinyin → Grundvokal + Tonzahl
const MARKEN = {
  'ā':['a',1],'á':['a',2],'ǎ':['a',3],'à':['a',4],
  'ē':['e',1],'é':['e',2],'ě':['e',3],'è':['e',4],
  'ī':['i',1],'í':['i',2],'ǐ':['i',3],'ì':['i',4],
  'ō':['o',1],'ó':['o',2],'ǒ':['o',3],'ò':['o',4],
  'ū':['u',1],'ú':['u',2],'ǔ':['u',3],'ù':['u',4],
  'ǖ':['v',1],'ǘ':['v',2],'ǚ':['v',3],'ǜ':['v',4],
  // Manche Quellen schreiben den 3. Ton mit Breve (ŭ statt ǔ)
  'ă':['a',3],'ĕ':['e',3],'ĭ':['i',3],'ŏ':['o',3],'ŭ':['u',3],
};

// Alle Silben des Hochchinesischen (ohne Ton, ü als v), für das Zerlegen von
// „women“ → wo|men. Eine feste Liste statt aller Anlaut×Auslaut-Kombinationen,
// sonst gäbe es Schein-Silben wie „ker“, und „keren“ zerfiele in ker|en.
const SILBEN = new Set(`
a ai an ang ao ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu
ca cai can cang cao ce cen ceng cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo ci cong cou cu cuan cui cun cuo
da dai dan dang dao de dei den deng di dia dian diao die ding diu dong dou du duan dui dun duo
e ei en eng er fa fan fang fei fen feng fo fou fu
ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun guo
ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo
ji jia jian jiang jiao jie jin jing jiong jiu ju juan jue jun
ka kai kan kang kao ke kei ken keng kong kou ku kua kuai kuan kuang kui kun kuo
la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu lo long lou lu luan lun luo lv lve
ma mai man mang mao me mei men meng mi mian miao mie min ming miu mo mou mu
na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong nou nu nuan nuo nv nve
o ou pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou pu
qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun
ran rang rao re ren reng ri rong rou ru rua ruan rui run ruo
sa sai san sang sao se sen seng sha shai shan shang shao she shei shen sheng shi shou shu shua shuai shuan shuang shui shun shuo si song sou su suan sui sun suo
ta tai tan tang tao te teng ti tian tiao tie ting tong tou tu tuan tui tun tuo
wa wai wan wang wei wen weng wo wu xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun
ya yan yang yao ye yi yin ying yo yong you yu yuan yue yun
za zai zan zang zao ze zei zen zeng zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo
zi zong zou zu zuan zui zun zuo r`.trim().split(/\s+/));

const ZHUYIN_BUCHSTABE = /[ㄅ-ㄩ]/;
const ZHUYIN_TON = { 'ˊ': 2, 'ˇ': 3, 'ˋ': 4, '˙': 5, 'ˉ': 1 };

// Zhuyin-Text → Silben. Das Neutralton-Zeichen darf vorn oder hinten stehen.
export function silbenAusZhuyin(text) {
  const silben = [];
  let laut = '', ton = null, vorTon = null;
  const fertig = () => {
    if (laut) silben.push({ laut, ton: vorTon ?? ton ?? 1 });
    laut = ''; ton = null; vorTon = null;
  };
  for (const c of text) {
    if (ZHUYIN_BUCHSTABE.test(c)) {
      if (ton != null) fertig();
      laut += c;
    } else if (c in ZHUYIN_TON) {
      if (!laut) vorTon = ZHUYIN_TON[c];    // ˙ steht vor der Silbe
      else { ton = ZHUYIN_TON[c]; fertig(); }
    } else if (/\s/.test(c)) {
      fertig();
    }
  }
  fertig();
  return silben;
}

// Pinyin-Text → Silben, oder null, wenn er sich nicht in Silben zerlegen lässt.
// Ton: Zahl hinter der Silbe (ni3, 0 oder 5 = neutral) oder Tonzeichen (nǐ).
// Wer mit Tonzeichen schreibt, meint mit einer Silbe ohne Zeichen den
// Neutralton (wǒmen); wer mit Zahlen oder gar nicht markiert, hat den Ton
// dort nur weggelassen → ton = null.
export function silbenAusPinyin(text) {
  // ü darf auch als v oder u: getippt werden (nü = nv = nu:)
  const roh = text.toLowerCase().normalize('NFC').trim().replace(/u:/g, 'v').replace(/ü/g, 'v');
  if (!roh) return null;
  const mitZeichen = [...roh].some(c => MARKEN[c]);
  // Tonzeichen herausziehen: buchstaben ohne Zeichen, tonAn[pos] = Ton
  let rest = '';
  const tonAn = [];
  for (const c of roh) {
    if (MARKEN[c]) { tonAn[rest.length] = MARKEN[c][1]; rest += MARKEN[c][0]; }
    else rest += c;
  }
  const silben = [];
  let i = 0;
  while (i < rest.length) {
    if (/[\s'’\-]/.test(rest[i])) { i++; continue; }
    let laenge = 0;
    for (let l = Math.min(6, rest.length - i); l >= 1; l--) {
      if (SILBEN.has(rest.slice(i, i + l))) { laenge = l; break; }
    }
    if (!laenge) return null;
    let ton = null;
    for (let k = i; k < i + laenge; k++) if (tonAn[k]) ton = tonAn[k];
    const laut = lautVonPinyin(rest.slice(i, i + laenge));
    i += laenge;
    if (/[0-5]/.test(rest[i] || '')) { ton = Number(rest[i]) || 5; i++; }
    if (ton == null && mitZeichen) ton = 5;
    silben.push({ laut, ton });
  }
  return silben.length ? silben : null;
}

// Zerlegt eine Eingabe aus Zhuyin, Pinyin oder beidem gemischt (beim Tippen
// wird Pinyin Silbe für Silbe zu Zhuyin, der Rest steht noch als Pinyin da).
export function silben(text) {
  const alle = [];
  for (const teil of String(text).match(/[ㄅ-ㄩˊˇˋ˙ˉ]+|[^ㄅ-ㄩˊˇˋ˙ˉ]+/g) || []) {
    if (ZHUYIN_BUCHSTABE.test(teil) || /^[ˊˇˋ˙ˉ]+$/.test(teil)) { alle.push(...silbenAusZhuyin(teil)); continue; }
    if (!teil.trim()) continue;
    const s = silbenAusPinyin(teil);
    if (!s) return null;
    alle.push(...s);
  }
  return alle.length ? alle : null;
}

// Beim Tippen: Eine Pinyin-Silbe wird zu Zhuyin, sobald ihre Tonzahl kommt
// („ni3“ → „ㄋㄧˇ“). So steht im Feld nie Pinyin, nur das, was gerade getippt
// wird. Mehrere Silben mit nur einer Zahl (nihao3) bleiben stehen, bis jede
// Silbe ihren Ton hat — sonst sähe „ni“ ohne Ton aus wie der 1. Ton.
export function tippeZhuyin(text) {
  return String(text).replace(/([a-zA-ZüÜ:]+)([0-5])/g, (ganz, py, ton) => {
    const s = silbenAusPinyin(py + ton);
    return s && s.every(x => x.laut && x.ton != null) ? zhuyinText(s) + ' ' : ganz;
  });
}

// Zhuyin-Darstellung von Silben.
const TON_ZEICHEN = { 1: '', 2: 'ˊ', 3: 'ˇ', 4: 'ˋ' };
export function zhuyinText(silbenListe) {
  return silbenListe.map(s => s.ton === 5 ? '˙' + s.laut : s.laut + (s.ton ? TON_ZEICHEN[s.ton] : '')).join(' ');
}

// Pinyin mit Tonzahlen („ni3 hao3“, 5 = Neutralton) → Zhuyin mit Tonzeichen.
// Tokens ohne Tonzahl (Namen in Lateinschrift) bleiben, wie sie sind.
const TONZEICHEN = { 1: '', 2: 'ˊ', 3: 'ˇ', 4: 'ˋ' };
export function zhuyinAusPinyin(py) {
  return py.split(' ').map(t => {
    const m = t.match(/^([a-zü:]+)([1-5])$/);
    if (!m) return t;
    const laut = lautVonPinyin(m[1]);
    if (!laut) throw new Error(`Keine Pinyin-Silbe: ${t}`);
    return m[2] === '5' ? '˙' + laut : laut + TONZEICHEN[m[2]];
  }).join(' ');
}
