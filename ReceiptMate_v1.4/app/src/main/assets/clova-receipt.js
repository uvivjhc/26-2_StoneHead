/* ReceiptMate v1.4 — NAVER Cloud CLOVA OCR (Document OCR · Receipt) result mapping.
 * Converts the CLOVA receipt response into the same shape as ReceiptParser.analyzeOcr()
 * and cross-checks it with the on-device ML Kit result.
 *
 * Expected response (V2):
 *  images[0].inferResult = 'SUCCESS'
 *  images[0].receipt.result.storeInfo.name.{text, formatted.value}
 *  images[0].receipt.result.paymentInfo.date.formatted.{year,month,day}
 *  images[0].receipt.result.subResults[].items[].{name, count, price.price, price.unitPrice}
 *  images[0].receipt.result.totalPrice.price.formatted.value
 * Every access is defensive: a missing field never throws, it just becomes empty.
 */
(function(root){
'use strict';
const H=root.Hangul||(typeof require==='function'?require('./hangul.js'):null);
const P=root.ReceiptParser||(typeof require==='function'?require('./receipt-parser.js'):null);
function field(f){if(!f)return '';const v=f.formatted&&f.formatted.value!==undefined?f.formatted.value:f.text;return String(v??'').trim();}
function money(f){const n=P.num(P.repairNumber(field(f)).text);return Number.isSafeInteger(n)?n:0;}
function conf(f){const c=Number(f&&f.confidenceScore);return Number.isFinite(c)?c:0;}
function dateField(f){
 if(!f)return '';const x=f.formatted||{};
 if(x.year&&x.month&&x.day){let y=Number(x.year);if(y<100)y+=2000;return P.dateOf(`${y}-${x.month}-${x.day}`);}
 return P.dateOf(f.text||'');
}
/** @returns {{ok:boolean,error?:string,merchant,date,total,items}} */
function parse(response){
 const img=response&&Array.isArray(response.images)?response.images[0]:null;
 if(!img)return {ok:false,error:'CLOVA 응답에 이미지 결과가 없습니다.'};
 if(img.inferResult&&img.inferResult!=='SUCCESS')return {ok:false,error:`CLOVA 인식 실패: ${img.message||img.inferResult}`};
 const r=img.receipt&&img.receipt.result;
 if(!r)return {ok:false,error:'CLOVA 응답에 영수증 결과(receipt.result)가 없습니다. 영수증 특화 모델 URL인지 확인하세요.'};
 const items=[];
 for(const sub of Array.isArray(r.subResults)?r.subResults:[]){
  for(const it of Array.isArray(sub.items)?sub.items:[]){
   const name=P.clean(field(it.name));if(!name)continue;
   const countText=field(it.count);const count=P.num(countText);
   const unit=money(it.price&&it.price.unitPrice),price=money(it.price&&it.price.price);
   const qty=count&&count>=1&&count<=99?count:(unit&&price&&price%unit===0&&price/unit<=99?price/unit:1);
   const amount=price||unit*qty;
   if(amount<=0)continue;
   const notes=[];
   if(!count)notes.push('수량 미인식: 확인 필요');
   if(unit&&price&&unit*qty!==price)notes.push('수량×단가와 상품 금액 불일치');
   const c=conf(it.name);
   if(c>0&&c<0.6)notes.push('상품명 인식 신뢰도 낮음');
   items.push({name,qty,unitPrice:unit,price:amount,source:'clova',needsReview:notes.length>0,notes,confidence:c});
  }
 }
 const store=r.storeInfo||{};
 const total=money(r.totalPrice&&r.totalPrice.price);
 return {ok:true,merchant:P.clean(field(store.name)),date:dateField(r.paymentInfo&&r.paymentInfo.date),total,items};
}
/**
 * CLOVA result is primary; the device result confirms or flags each item.
 * deviceResult: output of ReceiptParser.analyzeOcr (may be null).
 */
function merge(clova,deviceResult,options={}){
 const device=deviceResult||{items:[],merchant:'',date:'',total:0,warnings:[]};
 const used=new Set();
 let items=clova.items.map(it=>{
  let best=-1,score=0;
  device.items.forEach((d,i)=>{if(used.has(i))return;const s=H.similarity(d.name,it.name)+(d.price===it.price?0.5:0);if(s>score){score=s;best=i;}});
  if(!device.items.length)return it; // nothing to cross-check against (warning added below)
  if(best<0||score<0.7)return {...it,notes:[...it.notes,'기기 인식 결과에 없는 품목: 확인'],needsReview:true};
  used.add(best);const d=device.items[best];
  const agree=H.compact(d.name)===H.compact(it.name)&&d.price===it.price;
  if(agree)return {...it,needsReview:it.notes.some(n=>/불일치|미인식/.test(n)),notes:[...it.notes,'기기·CLOVA 인식 일치']};
  const diff=[];if(H.compact(d.name)!==H.compact(it.name))diff.push(`상품명 기기: ${d.name}`);if(d.price!==it.price)diff.push(`금액 기기: ${d.price.toLocaleString('ko-KR')}원`);
  return {...it,notes:[...it.notes,diff.join(', ')],needsReview:it.needsReview||d.price!==it.price};
 });
 if(options.dictionary)items=P.applyDictionary(items,P.buildDictionary(options.dictionary));
  const warnings=[];
 if(!device.items.length&&items.length)warnings.push('기기 인식에서 품목을 찾지 못해 CLOVA 결과만으로 채웠습니다. 영수증과 비교해 주세요.');
 if(!items.length&&device.items.length){items=device.items.map(x=>({...x,needsReview:true}));warnings.push('CLOVA에서 품목을 찾지 못해 기기 인식 품목을 표시합니다.');}
 const merchant=clova.merchant||device.merchant,date=clova.date||device.date,total=clova.total||device.total;
 const sum=items.reduce((a,x)=>a+x.price,0);
 if(!merchant)warnings.push('상호명을 확인해 주세요.');if(!date)warnings.push('날짜를 확인해 주세요.');if(!total)warnings.push('총 결제 금액을 확인해 주세요.');
 if(total&&items.length&&sum!==total)warnings.push('상품 금액 합계와 결제 금액이 다릅니다(할인·쿠폰 또는 인식 오류 가능).');
 if(items.some(i=>i.needsReview))warnings.push('수량·단가·금액에 확인이 필요한 품목이 있습니다.');
 const out={merchant,date,total,category:P.category(merchant,items),items,raw:device.raw||'',tableDetected:items.length>0,header:device.header||null,source:'CLOVA OCR 영수증 + 기기 교차검증',warnings,engine:'clova'};
 out.quality=P.qualityOf(out);
 return out;
}
const api={parse,merge};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.ClovaReceipt=api;
})(typeof window!=='undefined'?window:globalThis);
