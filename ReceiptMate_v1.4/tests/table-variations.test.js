const assert=require('node:assert/strict');
const P=require('../app/src/main/assets/receipt-parser');
function make(order=['name','qty','unitPrice','amount'],variant='normal'){
 const x={};order.forEach((r,i)=>x[r]=30+i*110);
 const parts=[];function add(s,r,y,w=56){parts.push({text:s,x:x[r],y,w,h:21,angle:0});}
 add('김밥 천국','name',20);add('사장님 감사합니다','name',56);
 for(const r of order)add(({name:'품명',qty:'수량',unitPrice:'단가',amount:'합계'})[r],r,115);
 add('김밥', 'name',156);add('1', 'qty',156);add('3,000','unitPrice',156);add('3,000','amount',156);
 add('치즈 라면', 'name',194);add('2','qty',194);add('4,000','unitPrice',194);add('8,000','amount',194);
 add('즉시할인', 'name',224);add('-500','amount',224);
 add('총 결제 금액','name',265);add('10,500','amount',265);
 add('고객 상담원 김철수','name',305);add('5,000','amount',305);
 return parts;
}
for(const order of [
 ['name','unitPrice','qty','amount'],['name','qty','unitPrice','amount'],['name','amount','qty','unitPrice'],['name','amount','unitPrice','qty']
]){
 const r=P.parseTable(make(order));
 assert.equal(r.found,true,JSON.stringify(order));
 assert.deepEqual(r.items.map(x=>[x.name,x.qty,x.unitPrice,x.price]),[['김밥',1,3000,3000],['치즈 라면',2,4000,8000]],JSON.stringify(order));
 assert.equal(r.items.length,2,'footer metadata cannot be a product');
}
// Header split over two OCR baselines.
const split=make();split.find(x=>x.text==='단가').y+=21;
assert.equal(P.parseTable(split).items.length,2);
// Header missing: deliberately return zero items even if many product-like lines exist.
const missing=make().filter(x=>!['품명','수량','단가','합계'].includes(x.text));
assert.equal(P.parseTable(missing).items.length,0);
// Name only and unrelated price below footer are not products.
const after=make();after.push({text:'라면',x:30,y:370,w:50,h:20},{text:'2,000',x:360,y:370,w:60,h:20});
assert.equal(P.parseTable(after).items.length,2);
// If values contradict quantity*unit price, keep the OCR and warn instead of rewriting.
const broken=make();broken.find(x=>x.text==='8,000').text='8,500';
const checked=P.parseTable(broken);
assert.equal(checked.items[1].price,8500);
assert.equal(checked.items[1].needsReview,true);
// No printed footer: non-product customer service details must terminate extraction.
const noFooter=make().filter(w=>w.text!=='총 결제 금액'&&w.text!=='10,500');
noFooter.push({text:'전화번호',x:30,y:275,w:90,h:21},{text:'02-123-9876',x:360,y:275,w:80,h:21});
noFooter.push({text:'고객 안내',x:30,y:315,w:90,h:21},{text:'8,800',x:360,y:315,w:80,h:21});
const isolated=P.parseTable(noFooter);
assert.equal(isolated.items.length,2);
assert.match(isolated.stopReason,/전화번호/);
// A single OCR element covering the whole printed header/item row is recoverable
// only when the entire table has an explicit recognized header.
const wholeLine=[
 {text:'CU 서울점',x:38,y:20,w:85,h:20},
 {text:'상품명 단가 수량 금액',x:38,y:115,w:410,h:21},
 {text:'삼각김밥 1700 2 3400',x:38,y:154,w:410,h:22},
 {text:'합계 3400',x:38,y:213,w:155,h:22}
];
const full=P.parseTable(wholeLine);
assert.equal(full.found,true);
assert.equal(full.items.length,1);
assert.equal(full.items[0].name,'삼각김밥');
assert.equal(full.items[0].qty,2);
assert.equal(full.items[0].price,3400);
assert.equal(full.items[0].needsReview,true);
console.log('PASS: 4 column permutations, two-line header, footer exclusion, mismatch review, full-row OCR merge');
