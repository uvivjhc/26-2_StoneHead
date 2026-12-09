const assert=require('node:assert/strict');
const H=require('../app/src/main/assets/hangul');
const P=require('../app/src/main/assets/receipt-parser');
const {receipt}=require('./fixtures/receipt');
// jamo distance: one jamo apart
assert.equal(H.jamoDistance('상품명','상품명'),0);
assert.ok(H.similarity('상품명','상품멍')>0.9);
assert.ok(H.similarity('수박','수량')<0.78);
assert.equal(H.charDistance('삼각김밥','삼각 김밥'),0);
assert.equal(H.charDistance('삼각김빕','삼각김밥'),1);
// numeric column repair
assert.equal(P.repairNumber('1,7O0').text,'1,700');
assert.equal(P.repairNumber('3.400').text,'3,400');
assert.equal(P.repairNumber('l2').text,'12');
assert.equal(P.repairNumber('김밥').fixed,false);
assert.equal(P.repairNumber('-500').fixed,false);
// fuzzy header: 3 of 4 labels misread by one jamo — table must still be found
const t=P.parseTable(receipt({header:['상품멍','단기','수랑','금액']}));
assert.equal(t.found,true);
assert.deepEqual(t.items.map(x=>[x.name,x.qty,x.unitPrice,x.price]),[['삼각김밥',2,1700,3400],['바나나우유',1,1800,1800]]);
// unrelated words never become a header
assert.equal(P.parseTable(receipt({header:['수박','참외','사과','배']})).found,false);
// fuzzy footer (합게) stops the table
const foot=P.parseTable(receipt({typos:{'합계':'합게'}}));
assert.equal(foot.items.length,2);assert.match(foot.stopReason,/합게/);
// numbers with letters inside the numeric columns
const num=P.parseTable(receipt({typos:{'1,700':'1,7O0','3,400':'3.4OO'}}));
assert.deepEqual(num.items[0].unitPrice,1700);assert.equal(num.items[0].price,3400);
assert.ok(num.items[0].notes.some(n=>/숫자 글자 보정/.test(n)));
// dictionary correction: user dictionary first, built-in words per token
const dict=P.buildDictionary(['삼각김밥 참치마요']);
assert.equal(P.correctName('삼각김밥 참치마오',dict).value,'삼각김밥 참치마요');
assert.equal(P.correctName('바나나우율',dict).value,'바나나우유');
assert.equal(P.correctName('콜라',dict),null,'2-syllable names are never auto-corrected');
assert.equal(P.correctName('전혀다른상품',dict),null);
const a=P.analyzeOcr({candidates:[{text:'CU 관악점\n2026-11-20\n합계 5,200',elements:receipt({typos:{'바나나우유':'바나나우율'}})}]},{dictionary:[]});
assert.equal(a.items[1].name,'바나나우유');assert.equal(a.items[1].originalName,'바나나우율');
// low confidence makes an item reviewable
const low=P.parseTable(receipt({confidence:0.3}));
assert.ok(low.items.every(i=>i.needsReview));
console.log('PASS: jamo fuzzy header/footer, numeric repair, dictionary correction, confidence review');
