const assert=require('node:assert/strict');
const P=require('../app/src/main/assets/receipt-parser');
function fixture({order=['name','unitPrice','qty','amount'],noise=true,missingHeader=false,splitted=false,twolines=false}){
 const xs={name:40,unitPrice:224,qty:315,amount:395};const data=[];
 function cell(text,role,y){data.push({text,x:xs[role],y,w:role==='name'?88:44,h:22,angle:0});}
 if(noise){cell('CU 관악점','name',20);cell('전화번호 02-123-4567','name',51);cell('대표자 김영수','name',80);}
 if(!missingHeader)for(const role of order)cell(({name:'상품명',unitPrice:'단가',qty:'수량',amount:'금액'})[role],role,130);
 if(splitted){cell('상품','name',130);cell('명','name',130);data.splice(data.findIndex(x=>x.text==='상품명'),1);}
 cell('삼각김밥','name',169);cell('1,700','unitPrice',169);cell('2','qty',169);cell('3,400','amount',169);
 if(twolines){cell('바나나우유','name',203);cell('1,800','unitPrice',227);cell('1','qty',227);cell('1,800','amount',227);}
 else{cell('바나나우유','name',203);cell('1,800','unitPrice',203);cell('1','qty',203);cell('1,800','amount',203);}
 cell('할인 -500원','name',253);
 cell('합계','name',285);cell('4,700','amount',285);
 cell('고객님의 소중한 구매 감사합니다','name',321);cell('김밥 맛있게 드세요','name',355);cell('12,300','amount',355);
 return data;
}
let res=P.parseTable(fixture({}));console.log(JSON.stringify(res,null,2));
assert.equal(res.found,true);assert.deepEqual(res.items.map(x=>[x.name,x.qty,x.unitPrice,x.price]),[['삼각김밥',2,1700,3400],['바나나우유',1,1800,1800]]);
assert.equal(res.items.length,2);
assert.equal(P.parseTable(fixture({missingHeader:true})).items.length,0);
assert.equal(P.parseTable(fixture({missingHeader:true})).found,false);
assert.equal(P.parseTable(fixture({splitted:true})).items.length,2);
assert.equal(P.parseTable(fixture({twolines:true})).items.length,2);
const noise=fixture({});noise.unshift({text:'김밥 2 3,400',x:22,y:95,w:130,h:20});assert.equal(P.parseTable(noise).items.length,2);
const p=P.analyzeOcr({candidates:[{text:'CU 관악점\n2026-11-20\n합계 5,200원',elements:fixture({}),source:'original'}]});
assert.equal(p.items.length,2);assert.equal(p.total,5200);assert.equal(p.date,'2026-11-20');
assert.equal(p.merchant,'CU 관악점');
console.log('PASS column-anchored extracted items; stray Hangul ignored');
