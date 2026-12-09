const assert=require('node:assert/strict');
const fs=require('node:fs');const vm=require('node:vm');
const root={innerHTML:''},toast={textContent:'',classList:{add(){},remove(){}}};
const handlers={};const saved=[];
const bridge={getRecords:()=>JSON.stringify(saved),getBudget:()=>400000,setBudget(){},openScanner(){},openGallery(){},openCamera(){},clearImage(){},
 saveRecord:json=>{const d=JSON.parse(json);d.id=1;saved.push(d);return JSON.stringify({ok:true,id:d.id,itemCount:d.items.length});},deleteRecord:()=>true,startOcr(){}};
const context={console,Date,JSON,Math,Set,Map,Array,Object,Number,String,setTimeout,clearTimeout,
 localStorage:{getItem:()=>null,setItem:()=>{}},Android:bridge,scrollTo(){},
 document:{querySelector:s=>s==='#app'?root:s==='#toast'?toast:null,
 createElement:()=>({addEventListener(){},hidden:true}),body:{appendChild(){}},addEventListener:(event,fn)=>handlers[event]=fn},
};context.window=context;
vm.createContext(context);
for(const f of ['hangul.js','receipt-parser.js','clova-receipt.js'])vm.runInContext(fs.readFileSync(__dirname+'/../app/src/main/assets/'+f,'utf8'),context);
vm.runInContext(fs.readFileSync(__dirname+'/../app/src/main/assets/app.js','utf8'),context);
assert.match(root.innerHTML,/카테고리별 지출/);
function words(){return [
 ['상호: CU 서울점',35,20,155],['2026-11-20',35,60,120],
 ['상품명',40,130,80],['단가',222,130,45],['수량',305,130,38],['금액',400,130,48],
 ['삼각김밥',40,170,120],['1,700',222,170,50],['2',305,170,25],['3,400',400,170,50],
 ['합계',40,240,60],['3,400원',400,240,80],['연락처 010-1234-5678',40,290,250]
 ].map(([text,x,y,w])=>({text,x,y,w,h:20,angle:0}));}
const text='상호: CU 서울점\n2026-11-20\n상품명 단가 수량 금액\n삼각김밥 1,700 2 3,400\n합계 3,400원';
context.App.onOcrComplete({candidates:[{text,source:'한국어 원본',elements:words()}]});
assert.match(root.innerHTML,/구매상품 \(1\)/);
assert.match(root.innerHTML,/찾아낸 상품 표 열 위치 확인/);
assert.match(root.innerHTML,/삼각김밥/);
const checkbox=handlers.input;
checkbox({target:{dataset:{field:'confirmed'},checked:true}});
handlers.click({target:{closest:()=>({dataset:{action:'save'}})},preventDefault(){}});
assert.equal(saved.length,1);
assert.equal(saved[0].items.length,1);
assert.deepEqual([saved[0].items[0].name,saved[0].items[0].qty,saved[0].items[0].unitPrice,saved[0].items[0].price],['삼각김밥',2,1700,3400]);
assert.match(root.innerHTML,/등록된 구매상품/);
assert.match(root.innerHTML,/CU 서울점/);
// New OCR result with no product header must NOT import arbitrary Korean/amounts.
context.App.onOcrComplete({candidates:[{text:'상호: CU 서울점\n상품명 없음\n삼각김밥 2 3,400원\n합계 3400원',elements:words().filter(x=>!['상품명','단가','수량','금액'].includes(x.text))}]});
assert.match(root.innerHTML,/상품 표 확인 필요/);
assert.match(root.innerHTML,/구매상품 \(0\)/);
console.log('PASS: geometry → UI candidate → manual confirmation → SQLite bridge payload → purchase list; no-header fail closed');
