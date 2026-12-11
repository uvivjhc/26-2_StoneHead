// UI flow for the CLOVA remaining-count dialogs (WebView simulated with node:vm).
const assert=require('node:assert/strict');
const fs=require('node:fs');const vm=require('node:vm');
const {receipt,TEXT}=require('./fixtures/receipt');
const response=fs.readFileSync(__dirname+'/fixtures/clova-receipt-response.json','utf8');
const root={innerHTML:''},toast={textContent:'',classList:{add(){},remove(){}}};
const handlers={};const saved=[];const dumps={};let clovaCalls=0;
let status={configured:true,hasSecret:true,invokeUrl:'https://example.apigw.ntruss.com/custom/v1/1/abc/document/receipt',limit:100,used:97,remaining:3,month:'2026-12',autoSuggest:true};
const bridge={getRecords:()=>JSON.stringify(saved),getBudget:()=>400000,setBudget(){},openScanner(){},openGallery(){},openCamera(){},clearImage(){},
 saveRecord:json=>{const d=JSON.parse(json);d.id=saved.length+1;saved.push(d);return JSON.stringify({ok:true,id:d.id,itemCount:d.items.length});},deleteRecord:()=>true,startOcr(){},
 getClovaStatus:()=>JSON.stringify(status),saveClovaSettings:()=>JSON.stringify({ok:true,status}),
 startClovaOcr(){clovaCalls++;},saveDump(name,json){dumps[name]=json;return '/x/'+name;},saveDumpImage(name){dumps[name]='jpg';return '/x/'+name;}};
const store={receiptmate_dump_mode:'1'};
const context={console,Date,JSON,Math,Set,Map,Array,Object,Number,String,setTimeout,clearTimeout,
 localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>store[k]=String(v)},Android:bridge,scrollTo(){},
 document:{querySelector:s=>s==='#app'?root:s==='#toast'?toast:null,
 createElement:()=>({addEventListener(){},hidden:true}),body:{appendChild(){}},addEventListener:(event,fn)=>handlers[event]=fn}};
context.window=context;vm.createContext(context);
for(const f of ['hangul.js','receipt-parser.js','clova-receipt.js','app.js'])vm.runInContext(fs.readFileSync(__dirname+'/../app/src/main/assets/'+f,'utf8'),context);
const App=context.App;
const click=(action,extra={})=>handlers.click({target:{closest:()=>({dataset:{action,...extra}})},preventDefault(){}});
const modalButton=label=>{const m=[...root.innerHTML.matchAll(/data-action="modal-btn" data-index="(\d+)">([^<]+)</g)].find(x=>x[2].includes(label));assert.ok(m,'button '+label+' in '+root.innerHTML.slice(-600));click('modal-btn',{index:m[1]});};
// 1) low-quality device result (header unreadable) → dialog is offered automatically with the remaining count
App.onOcrComplete({candidates:[{source:'원본',text:'CU 관악점\n합계 5,200',elements:receipt({header:['###','###','###','###']})}],clova:status});
assert.match(root.innerHTML,/CLOVA로 다시 인식할까요\?/);
assert.match(root.innerHTML,/상품 표를 찾지 못함/);
assert.match(root.innerHTML,/이번 달 남은 횟수<\/span><strong class="low">3회/);
assert.match(root.innerHTML,/<b class="low">2회<\/b> 남습니다/);
assert.match(root.innerHTML,/얼마 남지 않았습니다/);
assert.match(root.innerHTML,/NAVER Cloud CLOVA OCR 서버로 전송/);
assert.equal(clovaCalls,0,'nothing is sent before the user confirms');
// 2) confirm → native call + busy dialog
modalButton('인식 (1회 차감)');
assert.equal(clovaCalls,1);assert.match(root.innerHTML,/CLOVA 인식 중/);
// 3) completion → result applied + dialog with the NEW remaining count
status={...status,used:98,remaining:2};
App.onClovaComplete(response,status);
assert.match(root.innerHTML,/CLOVA 인식 완료/);
assert.match(root.innerHTML,/품목 2개를 인식했습니다/);
assert.match(root.innerHTML,/<strong class="low">2회<\/strong>/);
assert.match(root.innerHTML,/남은 횟수가 2회뿐입니다/);
assert.match(root.innerHTML,/value="삼각김밥"/);
assert.match(root.innerHTML,/CLOVA OCR 영수증 \+ 기기 교차검증/);
modalButton('확인');assert.doesNotMatch(root.innerHTML,/class="modal"/);
assert.match(root.innerHTML,/남은 2\/100회/);
// 4) evaluation dumps: OCR, CLOVA and the user-confirmed truth share one id
handlers.input({target:{dataset:{field:'confirmed'},checked:true}});
click('save');
const names=Object.keys(dumps).sort();
assert.equal(names.length,4,names.join());
const id=names[0].split('.')[0];
assert.deepEqual(names,[id+'.clova.json',id+'.jpg',id+'.ocr.json',id+'.truth.json'].sort());
assert.deepEqual(JSON.parse(dumps[id+'.truth.json']).items.map(x=>x.name),['삼각김밥','바나나우유']);
assert.equal(saved[0].items[0].source,'clova');
// 5) error → dialog says nothing was deducted
status={...status,remaining:2};App.onClovaError('CLOVA OCR 연결 실패: timeout',status);
assert.match(root.innerHTML,/CLOVA 인식 실패/);assert.match(root.innerHTML,/차감하지 않았습니다/);
modalButton('확인');
// 6) quota exhausted → manual request shows the exhausted dialog and never calls native
status={...status,used:100,remaining:0};
App.onOcrComplete({candidates:[{source:'원본',text:TEXT,elements:receipt()}]});
assert.doesNotMatch(root.innerHTML,/class="modal"/,'good device result: no automatic dialog');
click('clova-start');
assert.match(root.innerHTML,/이번 달 CLOVA 사용 한도 소진/);
modalButton('닫기');assert.equal(clovaCalls,1);
// 7) not configured → settings dialog
status={...status,configured:false,remaining:100,used:0};
click('clova-start');assert.match(root.innerHTML,/CLOVA OCR 설정 필요/);
modalButton('설정 열기');assert.match(root.innerHTML,/CLOVA OCR 설정 \(서버 정밀 인식\)/);
console.log('PASS: CLOVA confirm dialog with remaining count, completion/error/exhausted dialogs, evaluation dumps');
