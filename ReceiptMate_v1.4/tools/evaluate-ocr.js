#!/usr/bin/env node
/* ReceiptMate v1.4 — OCR accuracy evaluation.
 *
 * Input: the folder copied from the phone
 *   Android/data/com.capstone.receiptnote/files/ocr-dumps/
 * (더보기 > 정확도 평가 데이터 저장 ON, then scan receipts, correct them and save).
 * Each receipt id has:
 *   <id>.ocr.json    on-device ML Kit passes (input of ReceiptParser.analyzeOcr)
 *   <id>.clova.json  CLOVA response (only when CLOVA was used)
 *   <id>.truth.json  what the user confirmed and saved = ground truth
 *
 * Metrics (targets: 90%):
 *   문자 정확도   = 1 − CER over product names + store name (character edit distance / truth chars)
 *   필드별 정답률 = exact matches over 상호명·날짜·총액 + each item's 상품명·수량·단가·금액
 *   품목 P/R/F1   = item counted correct when name and amount are both exact
 * Pipelines: 기기(ML Kit 다중 패스), CLOVA(+기기 교차검증), 하이브리드(기기 결과가 불확실할 때만 CLOVA)
 *
 * Usage: node tools/evaluate-ocr.js <dump-folder> [--target 0.9] [--no-dict] [--json report.json]
 */
'use strict';
const fs=require('node:fs');const path=require('node:path');
const A=path.join(__dirname,'..','app','src','main','assets');
const H=require(path.join(A,'hangul.js'));const P=require(path.join(A,'receipt-parser.js'));const C=require(path.join(A,'clova-receipt.js'));

function norm(s){return H.compact(s).toLowerCase();}
function matchItems(truth,pred){
 const pairs=[];
 truth.forEach((t,i)=>pred.forEach((p,j)=>{const s=H.similarity(t.name,p.name)+(Number(t.price)===Number(p.price)?0.5:0);if(s>=0.5)pairs.push({i,j,s});}));
 pairs.sort((a,b)=>b.s-a.s);const ti=new Set(),pj=new Set(),out=[];
 for(const p of pairs){if(ti.has(p.i)||pj.has(p.j))continue;ti.add(p.i);pj.add(p.j);out.push(p);}
 return {pairs:out,unmatchedTruth:truth.map((_,i)=>i).filter(i=>!ti.has(i)),unmatchedPred:pred.map((_,j)=>j).filter(j=>!pj.has(j))};
}
function emptyStats(){return {receipts:0,charErrors:0,charTotal:0,fieldCorrect:0,fieldTotal:0,fields:{},tp:0,predItems:0,truthItems:0,clovaCalls:0};}
function field(st,name,ok){st.fieldTotal++;if(ok)st.fieldCorrect++;const f=st.fields[name]||(st.fields[name]={ok:0,n:0});f.n++;if(ok)f.ok++;}
function score(st,truth,pred){
 st.receipts++;
 // characters: store name + matched/unmatched item names
 st.charTotal+=norm(truth.merchant).length;st.charErrors+=H.charDistance(truth.merchant||'',pred.merchant||'');
 const m=matchItems(truth.items,pred.items);
 for(const {i,j} of m.pairs){const t=truth.items[i],p=pred.items[j];
  st.charTotal+=norm(t.name).length;st.charErrors+=H.charDistance(t.name,p.name);
  field(st,'상품명',norm(t.name)===norm(p.name));field(st,'수량',Number(t.qty)===Number(p.qty));
  if(Number(t.unitPrice)>0)field(st,'단가',Number(t.unitPrice)===Number(p.unitPrice));
  field(st,'금액',Number(t.price)===Number(p.price));
  if(norm(t.name)===norm(p.name)&&Number(t.price)===Number(p.price))st.tp++;
 }
 for(const i of m.unmatchedTruth){const t=truth.items[i];st.charTotal+=norm(t.name).length;st.charErrors+=norm(t.name).length;
  field(st,'상품명',false);field(st,'수량',false);if(Number(t.unitPrice)>0)field(st,'단가',false);field(st,'금액',false);}
 for(const j of m.unmatchedPred)st.charErrors+=norm(pred.items[j].name).length;
 field(st,'상호명',norm(truth.merchant)===norm(pred.merchant));field(st,'날짜',truth.date===pred.date);field(st,'총액',Number(truth.total)===Number(pred.total));
 st.predItems+=pred.items.length;st.truthItems+=truth.items.length;
}
function summary(st){
 const p=st.predItems?st.tp/st.predItems:0,r=st.truthItems?st.tp/st.truthItems:0;
 return {receipts:st.receipts,charAccuracy:st.charTotal?Math.max(0,1-st.charErrors/st.charTotal):0,fieldAccuracy:st.fieldTotal?st.fieldCorrect/st.fieldTotal:0,
  precision:p,recall:r,f1:p+r?2*p*r/(p+r):0,clovaCalls:st.clovaCalls,fields:Object.fromEntries(Object.entries(st.fields).map(([k,v])=>[k,v.n?v.ok/v.n:0]))};
}
function evaluate(dir,{useDictionary=true}={}){
 const ids=fs.readdirSync(dir).filter(f=>f.endsWith('.truth.json')).map(f=>f.slice(0,-'.truth.json'.length)).sort();
 const read=f=>JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'));
 const truths=Object.fromEntries(ids.map(id=>[id,read(id+'.truth.json')]));
 const stats={'기기':emptyStats(),'CLOVA':emptyStats(),'하이브리드':emptyStats()};const perReceipt=[];
 for(const id of ids){
  if(!fs.existsSync(path.join(dir,id+'.ocr.json')))continue;
  const truth=truths[id];
  // leave-one-out dictionary: names confirmed on OTHER receipts (what the app would have learned)
  const dictionary=useDictionary?ids.filter(x=>x!==id).flatMap(x=>truths[x].items.map(i=>i.name)):undefined;
  const device=P.analyzeOcr(read(id+'.ocr.json'),{dictionary});
  score(stats['기기'],truth,device);
  let clova=null;
  if(fs.existsSync(path.join(dir,id+'.clova.json'))){
   const raw=read(id+'.clova.json');const parsed=C.parse(typeof raw==='string'?JSON.parse(raw):raw);
   if(parsed.ok){clova=C.merge(parsed,device,{dictionary});score(stats['CLOVA'],truth,clova);stats['CLOVA'].clovaCalls++;}
  }
  const useClova=!device.quality.good&&clova;
  score(stats['하이브리드'],truth,useClova?clova:device);if(useClova)stats['하이브리드'].clovaCalls++;
  perReceipt.push({id,deviceGood:device.quality.good,reasons:device.quality.reasons,usedClova:Boolean(useClova)});
 }
 return {pipelines:Object.fromEntries(Object.entries(stats).filter(([,s])=>s.receipts).map(([k,s])=>[k,summary(s)])),perReceipt};
}
function pct(x){return (x*100).toFixed(1).padStart(5)+'%';}
function print(report,target){
 console.log(`\n영수증 OCR 정확도 평가 (목표: 문자 정확도·필드별 정답률 ${Math.round(target*100)}% 이상)\n`);
 console.log('파이프라인    영수증  문자정확도  필드정답률  품목P   품목R   F1     CLOVA호출  판정');
 for(const [name,s] of Object.entries(report.pipelines)){
  const ok=s.charAccuracy>=target&&s.fieldAccuracy>=target;
  console.log(`${name.padEnd(9)}  ${String(s.receipts).padStart(5)}   ${pct(s.charAccuracy)}     ${pct(s.fieldAccuracy)}     ${pct(s.precision)} ${pct(s.recall)} ${pct(s.f1)}  ${String(s.clovaCalls).padStart(6)}     ${ok?'달성':'미달'}`);
 }
 for(const [name,s] of Object.entries(report.pipelines))console.log(`  · ${name} 필드별: `+Object.entries(s.fields).map(([k,v])=>`${k} ${pct(v).trim()}`).join(', '));
 const weak=report.perReceipt.filter(r=>!r.deviceGood);
 if(weak.length)console.log(`\n기기 인식이 불확실했던 영수증 ${weak.length}/${report.perReceipt.length}장: `+weak.map(r=>`${r.id}(${r.reasons.join('·')})`).join(', '));
}
if(require.main===module){
 const args=process.argv.slice(2);const dir=args.find(a=>!a.startsWith('--')&&!/^\d/.test(a));
 if(!dir){console.error('사용법: node tools/evaluate-ocr.js <ocr-dumps 폴더> [--target 0.9] [--no-dict] [--json report.json]');process.exit(2);}
 const ti=args.indexOf('--target');const target=ti>=0?Number(args[ti+1]):0.9;
 const report=evaluate(dir,{useDictionary:!args.includes('--no-dict')});
 if(!Object.keys(report.pipelines).length){console.error('평가할 영수증이 없습니다 (<id>.truth.json + <id>.ocr.json 필요).');process.exit(2);}
 print(report,target);
 const ji=args.indexOf('--json');if(ji>=0)fs.writeFileSync(args[ji+1],JSON.stringify(report,null,2));
}
module.exports={evaluate,matchItems,summary};
