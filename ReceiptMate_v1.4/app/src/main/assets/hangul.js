/* ReceiptMate v1.4 — Hangul jamo utilities for OCR post-correction.
 * OCR mistakes in Korean are usually ONE jamo (e.g. 상품명→상품멍, 단가→단기, 합계→합게),
 * so comparing at jamo level is far more precise than comparing whole syllables.
 */
(function(root){
'use strict';
const CHO=['ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
const JUNG=['ㅏ','ㅐ','ㅑ','ㅒ','ㅓ','ㅔ','ㅕ','ㅖ','ㅗ','ㅘ','ㅙ','ㅚ','ㅛ','ㅜ','ㅝ','ㅞ','ㅟ','ㅠ','ㅡ','ㅢ','ㅣ'];
const JONG=['','ㄱ','ㄲ','ㄳ','ㄴ','ㄵ','ㄶ','ㄷ','ㄹ','ㄺ','ㄻ','ㄼ','ㄽ','ㄾ','ㄿ','ㅀ','ㅁ','ㅂ','ㅄ','ㅅ','ㅆ','ㅇ','ㅈ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
// Pairs that printed receipt fonts / OCR confuse often. Substituting them costs less.
const SIMILAR=[['ㅁ','ㅇ'],['ㅐ','ㅔ'],['ㅒ','ㅖ'],['ㅓ','ㅕ'],['ㅏ','ㅑ'],['ㅗ','ㅛ'],['ㅜ','ㅠ'],['ㅡ','ㅜ'],['ㅣ','ㅏ'],
 ['ㄱ','ㅋ'],['ㄷ','ㅌ'],['ㅂ','ㅍ'],['ㅈ','ㅊ'],['ㅅ','ㅈ'],['ㄴ','ㄷ'],['ㄹ','ㄷ'],['ㅎ','ㅇ'],['ㄱ','ㄲ'],['ㄷ','ㄸ'],['ㅂ','ㅃ'],['ㅅ','ㅆ'],['ㅈ','ㅉ']];
const similarSet=new Set(SIMILAR.flatMap(([a,b])=>[a+b,b+a]));

function compact(s){return String(s??'').normalize('NFKC').replace(/\s+/g,'');}
function isSyllable(ch){const c=ch.codePointAt(0);return c>=0xAC00&&c<=0xD7A3;}
/** '값' → ['ㄱ','ㅏ','ㅄ'] ; other characters are returned as themselves. */
function decompose(s){
 const out=[];
 for(const ch of compact(s)){
  if(!isSyllable(ch)){out.push(ch.toLowerCase());continue;}
  const i=ch.codePointAt(0)-0xAC00;
  out.push(CHO[Math.floor(i/588)],JUNG[Math.floor(i%588/28)]);
  if(i%28)out.push(JONG[i%28]);
 }
 return out;
}
function subCost(a,b){if(a===b)return 0;return similarSet.has(a+b)?0.6:1;}
/** Weighted Levenshtein distance between two token arrays. */
function weightedDistance(a,b,cost=subCost){
 let prev=Array.from({length:b.length+1},(_,j)=>j),cur=new Array(b.length+1);
 for(let i=1;i<=a.length;i++){
  cur[0]=i;
  for(let j=1;j<=b.length;j++)cur[j]=Math.min(prev[j]+1,cur[j-1]+1,prev[j-1]+cost(a[i-1],b[j-1]));
  [prev,cur]=[cur,prev];
 }
 return prev[b.length];
}
function jamoDistance(a,b){return weightedDistance(decompose(a),decompose(b));}
/** 1.0 = identical, 0 = unrelated (jamo level). */
function similarity(a,b){
 const x=decompose(a),y=decompose(b);const n=Math.max(x.length,y.length);
 return n?1-weightedDistance(x,y)/n:1;
}
/** Plain character-level edit distance (used for CER). Whitespace is ignored. */
function charDistance(a,b){return weightedDistance([...compact(a)],[...compact(b)],(p,q)=>p===q?0:1);}
function syllableCount(s){return [...compact(s)].filter(isSyllable).length;}
/**
 * Best dictionary entry for `word`. Returns null unless the best match is
 * clearly better than the runner-up (avoids "correcting" into the wrong word).
 */
function bestMatch(word,dictionary,{minSimilarity=0.8,margin=0.04}={}){
 const w=compact(word);if(!w)return null;
 let best=null,second=0;
 for(const entry of dictionary){
  const e=compact(entry);if(!e)continue;
  if(e===w)return {value:entry,similarity:1,exact:true};
  if(Math.abs(e.length-w.length)>2)continue;
  const s=similarity(w,e);
  if(!best||s>best.similarity){second=best?best.similarity:second;best={value:entry,similarity:s,exact:false};}
  else if(s>second)second=s;
 }
 if(!best||best.similarity<minSimilarity||best.similarity-second<margin)return null;
 return best;
}
const api={decompose,jamoDistance,similarity,charDistance,bestMatch,compact,syllableCount,isSyllable};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.Hangul=api;
})(typeof window!=='undefined'?window:globalThis);
