const assert=require('node:assert/strict');
const P=require('../app/src/main/assets/receipt-parser');
const C=require('../app/src/main/assets/clova-receipt');
const {receipt,TEXT}=require('./fixtures/receipt');
const response=require('./fixtures/clova-receipt-response.json');
const c=C.parse(response);
assert.equal(c.ok,true);
assert.equal(c.merchant,'CU 관악점');assert.equal(c.date,'2026-11-20');assert.equal(c.total,5200);
assert.deepEqual(c.items.map(x=>[x.name,x.qty,x.unitPrice,x.price,x.source]),[['삼각김밥',2,1700,3400,'clova'],['바나나우유',1,1800,1800,'clova']]);
// merge: agreement with device → no review needed
const device=P.analyzeOcr({candidates:[{text:TEXT,elements:receipt()}]});
const m=C.merge(c,device);
assert.equal(m.engine,'clova');assert.equal(m.items.every(i=>!i.needsReview),true);assert.equal(m.quality.good,true);
// disagreement with device is shown to the user
const bad=C.merge(c,P.analyzeOcr({candidates:[{text:TEXT,elements:receipt({typos:{'3,400':'3,900'}})}]}));
assert.equal(bad.items[0].needsReview,true);assert.match(bad.items[0].notes.join(),/금액 기기/);
// missing fields never throw
assert.equal(C.parse({}).ok,false);
assert.equal(C.parse({images:[{inferResult:'FAILURE',message:'invalid image'}]}).ok,false);
assert.equal(C.parse({images:[{inferResult:'SUCCESS'}]}).ok,false);
const partial=C.parse({images:[{inferResult:'SUCCESS',receipt:{result:{subResults:[{items:[{name:{text:'생수'},price:{price:{text:'1,2OO'}}}]}]}}}]});
assert.deepEqual(partial.items.map(x=>[x.name,x.qty,x.price,x.needsReview]),[['생수',1,1200,true]]);
// CLOVA found nothing → device items are kept, flagged
const empty=C.merge({ok:true,merchant:'',date:'',total:0,items:[]},device);
assert.equal(empty.items.length,2);assert.ok(empty.items.every(i=>i.needsReview));
console.log('PASS: CLOVA receipt response mapping, device cross-check, defensive parsing');
