const assert=require('node:assert/strict');
const P=require('../app/src/main/assets/receipt-parser');
const {receipt,TEXT}=require('./fixtures/receipt');
// Three passes, each wrong in a DIFFERENT place. Row voting must recover the truth.
const passes=[
 {source:'원본',text:TEXT,elements:receipt({typos:{'삼각김밥':'삼긱김밥','1,800':'1,300'},confidence:0.6})},
 {source:'원본 확대 분할',text:TEXT,elements:receipt({typos:{'바나나우유':'바나나무유'},shiftY:2})},
 {source:'그림자 제거 확대 분할',text:TEXT.replace('5,200','5,700'),elements:receipt({typos:{'3,400':'3,900'},shiftY:-2})},
];
const fused=P.analyzeOcr({candidates:passes},{dictionary:[]});
assert.deepEqual(fused.items.map(x=>[x.name,x.qty,x.unitPrice,x.price]),[['삼각김밥',2,1700,3400],['바나나우유',1,1800,1800]]);
assert.equal(fused.total,5200,'total equal to the item sum wins');
assert.match(fused.source,/3개 결과 투표/);
assert.equal(fused.quality.good,true,JSON.stringify(fused.quality));
// Any single pass alone is wrong
for(const p of passes){const one=P.analyzeOcr({candidates:[p]}); // no dictionary: raw single pass
 const ok=JSON.stringify(one.items.map(x=>[x.name,x.price]))===JSON.stringify([['삼각김밥',3400],['바나나우유',1800]]);
 assert.equal(ok,false,p.source);}
// A row only one non-anchor pass saw is dropped (no hallucinated products)
const ghost=receipt();ghost.push({text:'유령상품',x:40,y:226,w:88,h:22,confidence:0.9},{text:'9,900',x:395,y:226,w:44,h:22,confidence:0.9});
const g=P.analyzeOcr({candidates:[{source:'a',text:TEXT,elements:receipt()},{source:'b',text:TEXT,elements:receipt()},{source:'c',text:TEXT,elements:ghost}]});
assert.equal(g.items.length,2);
// fusion can be disabled
assert.doesNotMatch(P.analyzeOcr({candidates:passes},{fusion:false}).source,/투표/);
console.log('PASS: row-level voting across 3 OCR passes recovers name/number errors; single-pass ghosts dropped');
