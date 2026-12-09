/* ReceiptMate v1.3 — COLUMN-ANCHORED PURCHASE EXTRACTION.
 * Input ML Kit Text.Element bounding boxes from ONE OCR pass at a time.
 * NEVER search all recognized Korean text for purchases.
 * Only trust rows in the table below a recognized item header and above its footer.
 */
(function(root) {
'use strict';
const ROLES = ['name','unitPrice','qty','amount'];
const LABELS = {
 name:/^(?:상품명|품명|품목|상품|구매상품|내역)$/i,
 unitPrice:/^(?:단가|개당가격|판매단가|단위가격|판매가)$/i,
 qty:/^(?:수량|구매수량|수|수량EA|EA|QTY)$/i,
 amount:/^(?:금액|합계|합계금액|상품금액|판매금액|소계금액|구매금액|총금액)$/i
};
const FOOTER=/(?:^|\s)(?:합\s*계|총\s*액|총\s*결제|결제\s*(?:금액|합계|내역)|카드\s*(?:결제|승인)|현금\s*결제|받을\s*금액|실\s*결제|부가\s*세|부가가치세|공급\s*가액|과세\s*합계|면세\s*합계|잔돈|거스름돈|승인\s*번호|사업자\s*(?:번호|등록번호)|고객센터|감사합니다|THANK\s*YOU|TOTAL)(?:\s|[:：]|$)/i;
const SKIP=/(할인|할인액|쿠폰|반품|환불|취소|적립|포인트|마일리지|봉투값|결제|카드|부가세|포함금액|바코드|승인번호|사업자|할인금액)/i;
const TABLE_END=/(전화번호|휴대전화|매장정보|교환안내|영수증번호|대표자|고객센터|고객문의|문의전화|POS번호|거래번호|전표번호|방문감사|감사합니다|재방문|영수증\s*발행)/i;
const CATS=[['식비',/(CU|GS25|GS\s*25|세븐일레븐|편의점|식당|김밥|우유|라면|카페|커피|치킨|맥도날드|버거|피자|베이커리|음료|식품)/i],['생활비',/(다이소|이마트|마트|올리브영|세제|휴지|샴푸|생활용품)/i],['교통비',/(택시|버스|지하철|주차|주유|충전소|철도|KTX)/i],['의료비',/(약국|병원|치과|진료)/i],['쇼핑',/(무신사|의류|백화점|신발|유니클로)/i],['문화·여가',/(CGV|영화|영화관|도서|서점|게임|공연)/i]];
function clean(s){return String(s??'').normalize('NFKC').replace(/\s+/g,' ').trim();}
function num(s) { const d=String(s??'').replace(/[,원₩\s]/g,'');return /^\d{1,10}$/.test(d)?Number(d):null; }
function isMoney(t){return /^(?:₩\s*)?\d{1,3}(?:,\d{3})+원?$|^(?:₩\s*)?\d{3,9}원?$/.test(clean(t));}
function isQty(t){const n=num(t);return n!==null && /^(?:\d{1,2}|\d{1,2}EA)$/i.test(clean(t)) && n>=1 && n<=99;}
function isName(s){const v=clean(s);return v.length>=2 && v.length<=90 && /[가-힣A-Za-z]/.test(v) && !SKIP.test(v) && !/^(?:\d{2,}|TEL|주소|전표|매장|상품코드|SKU|PLU|JAN|바코드|일련번호|No\.)/i.test(v) && !/20\d{2}[./-]\d{1,2}/.test(v);}
function dateOf(text){ const s=String(text??''); let m=s.match(/\b((?:19|20)\d{2})[.\/-](\d{1,2})[.\/-](\d{1,2})\b/);if(!m)m=s.match(/\b((?:19|20)\d{2})(\d{2})(\d{2})\b/);if(!m)m=s.match(/\b(\d{2})[.\/-](\d{1,2})[.\/-](\d{1,2})\b/);if(!m)return '';
 let y=Number(m[1]);if(y<100)y+=2000;const mm=Number(m[2]),dd=Number(m[3]),d=new Date(y,mm-1,dd);if(d.getFullYear()!==y||d.getMonth()!==mm-1||d.getDate()!==dd)return '';return `${y}-${String(mm).padStart(2,'0')}-${String(dd).padStart(2,'0')}`;
}
function category(merchant,items){const s=[merchant,...items.map(i=>i.name)].join(' ');return CATS.find(([,re])=>re.test(s))?.[0]||'기타';}
function totalOf(text){const lines=String(text??'').split('\n').map(clean);const priorities=[/^(?:총\s*결제\s*금액|실\s*결제\s*금액|결제\s*금액|총\s*합계|합\s*계|총\s*금액|받을\s*금액)\s*[:：]?/i,/(?:카드결제|현금결제|TOTAL)/i];for(const re of priorities){for(let i=lines.length-1;i>=0;i--){if(!re.test(lines[i]))continue;const match=lines[i].match(/(?:₩\s*)?\d{1,3}(?:,\d{3})+|(?:₩\s*)?\d{3,9}(?=\s*원|\s*$)/g);if(match?.length){const a=num(match.at(-1));if(a!==null)return a;}if(lines[i+1]){const a=num(lines[i+1]);if(a!==null)return a;}}}return 0;}
function merchantOf(text){const lines=String(text??'').split('\n').map(clean).filter(Boolean);const l=lines.slice(0,12).find(x=>/^(?:상호명?|매장명?|가맹점)\s*[:：]/i.test(x));if(l)return l.replace(/^(?:상호명?|매장명?|가맹점)\s*[:：]\s*/i,'').trim();return lines.slice(0,6).find(x=>isName(x)&&!/(영수증|전화|TEL|발행|고객|매출|구매|합계|결제|거래|신용|주소|대표|상품명|품명)/i.test(x)&&!/\d{3,}/.test(x))||'';}
function normalizedElements(list){return (Array.isArray(list)?list:[]).filter(x=>x&&typeof x.text==='string'&&[x.x,x.y,x.w,x.h].every(n=>Number.isFinite(Number(n)))&&Number(x.w)>0&&Number(x.h)>0).map(x=>({text:clean(x.text),x:+x.x,y:+x.y,w:+x.w,h:+x.h,cy:+x.y+(+x.h)/2,angle:Number(x.angle)||0,confidence:Number(x.confidence)||0})).filter(x=>x.text).sort((a,b)=>a.cy-b.cy||a.x-b.x);}
function rowsOf(words){
 const angles=words.map(w=>w.angle).filter(n=>Math.abs(n)<12).sort((a,b)=>a-b);const tilt=angles.length?Math.tan(angles[Math.floor(angles.length/2)]*Math.PI/180):0;
 const sorted=words.map(w=>({...w,ry:w.cy-(w.x+w.w/2)*tilt})).sort((a,b)=>a.ry-b.ry||a.x-b.x);
 const rows=[];
 for(const word of sorted){let row=rows.find(r=>Math.abs(r.y-word.ry)<=Math.max(5,Math.min(r.h,word.h)*.65));if(!row){row={y:word.ry,h:word.h,words:[]};rows.push(row);}row.words.push(word);row.y=(row.y*(row.words.length-1)+word.ry)/row.words.length;}
 return rows.sort((a,b)=>a.y-b.y).map(r=>({y:r.y,h:r.h,words:r.words.sort((a,b)=>a.x-b.x),text:r.words.map(w=>w.text).join(' ')}));
}
function rolesInRow(row){
 const result={};const words=row.words;
 // Some OCR engines merge the printed header into one wide element.
 // Use its character offsets only for clearly separated label words.
 if(words.length===1 && words[0].w>150 && /\s/.test(words[0].text)){
   const w=words[0],parts=[...w.text.matchAll(/\S+/g)];
   if(parts.length>=3){for(const m of parts){
     const t=m[0].replace(/[|:：]/g,'');
     for(const [role,re] of Object.entries(LABELS))if(!result[role]&&re.test(t)){
       const center=w.x+w.w*(m.index+t.length/2)/w.text.length;
       result[role]={x:center,min:center-10,max:center+10,y:row.y,label:t,approximate:true};
     }
   }}
 }

 for(let i=0;i<words.length;i++){
  for(let width=1;width<=3 && i+width<=words.length;width++){
   const group=words.slice(i,i+width);const joint=group.map(x=>x.text).join('').replace(/[|:：]/g,'');
   for(const [role,re] of Object.entries(LABELS))if(!result[role]&&re.test(joint)){
     const xmin=Math.min(...group.map(x=>x.x)), xmax=Math.max(...group.map(x=>x.x+x.w));
     result[role]={x:(xmin+xmax)/2,min:xmin,max:xmax,y:row.y,label:joint};
   }
  }
 }
 return result;
}
function findHeader(rows){
 const possibilities=[];
 for(let i=0;i<rows.length;i++){
  let roles=rolesInRow(rows[i]);
  let lastIndex=i;
  // A mildly skewed printed header can be returned as two neighboring lines.
  if(i+1<rows.length && rows[i+1].y-rows[i].y<Math.max(rows[i].h,rows[i+1].h)*1.45){
    const adjacent=rolesInRow(rows[i+1]);
    const joined={...roles};for(const role of Object.keys(adjacent))if(!joined[role])joined[role]=adjacent[role];
    if(Object.keys(joined).length>=3 && joined.name && joined.amount && (joined.qty||joined.unitPrice)){
      roles=joined;lastIndex=i+1;
    }
  }
  const names=Object.keys(roles);
  // Genuine item headers have NAME + AMOUNT + at least one of QTY or UNIT PRICE.
  // A random occurrence of "상품명" outside a column table is insufficient.
  if(!roles.name||!roles.amount||!roles.qty&&!roles.unitPrice)continue;
  if(names.length>=3){
   const centers=names.map(n=>roles[n].x).sort((a,b)=>a-b);
   if(centers.some((x,j)=>j&&x-centers[j-1]<5))continue;
   possibilities.push({index:i,lastIndex,roles,score:names.length*100-i*.001, row:rows[i]});
  }
 }
 return possibilities.length?possibilities.sort((a,b)=>b.score-a.score)[0]:null;
}
function colRanges(roles){const entries=Object.entries(roles).map(([role,v])=>({role,x:v.x})).sort((a,b)=>a.x-b.x);return entries.map((r,i)=>({role:r.role,left:i===0?-Infinity:(entries[i-1].x+r.x)/2,right:i===entries.length-1?Infinity:(r.x+entries[i+1].x)/2,x:r.x}));}
function flatRowFallback(row,order){
 // Entire item row returned as ONE huge OCR element. Remains scoped by the
 // already detected item-table header/footer; never invoked on global text.
 if(row.words.length>2)return null;
 const tokens=clean(row.text).split(/\s+/),roles=order.filter(x=>x!=='name');
 if(tokens.length<roles.length+1)return null;
 const numeric=tokens.slice(-roles.length);
 if(!numeric.every(t=>/^\d{1,3}(?:,\d{3})+원?$|^\d{1,9}원?$/.test(t)))return null;
 const name=tokens.slice(0,-roles.length).join(' ');
 if(!isName(name)||SKIP.test(name))return null;
 const values={};roles.forEach((r,i)=>values[r]=num(numeric[i]));
 const qty=values.qty&&values.qty<=99?values.qty:1;
 const unit=values.unitPrice||0,amount=values.amount||0,price=amount||unit*qty;
 if(price<100||price>100000000)return null;
 const notes=[];if(!unit)notes.push('단가 미인식');
 if(!amount)notes.push('금액을 단가×수량으로 계산함');
 if(!values.qty)notes.push('수량 1 기본값');
 if(unit&&amount&&unit*qty!==amount)notes.push('수량×단가/금액 불일치');
 notes.push('한 줄 통합 OCR: 상품명과 열 위치 확인');
 return {name,qty,unitPrice:unit,price,source:'ocr',needsReview:true,notes,rowY:Math.round(row.y)};
}
function parseRow(row,columns,order) {
 const segments={name:[],qty:[],unitPrice:[],amount:[]};
 for(const w of row.words){const mid=w.x+w.w/2;const target=columns.find(c=>mid>=c.left&&mid<c.right);if(target)segments[target.role].push(w);}
 const get=role=>segments[role].map(x=>x.text).join(' ').trim();
 let name=clean(get('name'));const qtxt=get('qty'),utxt=get('unitPrice'),atxt=get('amount');
 // If OCR returned a whole printed row in a single Text.Element, split by
 // trailing number tokens in exact order advertised by the table header.
 if(name && !atxt){const tokens=name.split(/\s+/);const suffix=[];while(tokens.length&&suffix.length<3&&/^\d[\d,]*원?$/.test(tokens.at(-1))){suffix.unshift(tokens.pop());}if(suffix.length && tokens.length){name=tokens.join(' ');const numericCols=order.filter(r=>r!=='name');for(let j=0;j<suffix.length;j++){const role=numericCols[numericCols.length-suffix.length+j];if(role)segments[role]=[{text:suffix[j]}];}}}
 if(!isName(name)||SKIP.test(row.text))return null;
 const numbers={};for(const role of ['qty','unitPrice','amount']){const raw=get(role);if(raw){const tokens=raw.split(/\s+/).filter(Boolean);if(tokens.length===1)numbers[role]=num(tokens[0]);else if(tokens.every(t=>/^\d[\d,]*원?$/.test(t)))numbers[role]=num(tokens.at(-1));}}
 // Missing a column is allowed only with coherent price/quantity values;
 // never manufacture a value from unrelated numbers outside the detected row.
 const qty=numbers.qty&&numbers.qty<=99?numbers.qty:1;
 const unit=Number.isFinite(numbers.unitPrice)&&numbers.unitPrice>=100?numbers.unitPrice:0;
 const amount=Number.isFinite(numbers.amount)&&numbers.amount>=100?numbers.amount:0;
 if(!amount && !unit)return null;
 const price=amount||unit*qty;
 if(price<100||price>100000000)return null;
 const notes=[];if(!amount)notes.push('품목 금액은 단가×수량으로 계산됨');
 if(!unit)notes.push('단가 미인식: 영수증을 확인해 주세요.');
 if(amount && unit && unit*qty!==amount)notes.push('수량×단가와 상품 금액 불일치');
 if(!numbers.qty)notes.push('수량 기본값 1 (원본 확인)');
 return {name,qty,unitPrice:unit,price,source:'ocr',needsReview:notes.length>0,notes,rowY:Math.round(row.y)};
}
function parseTable(elements){
 const rows=rowsOf(normalizedElements(elements)),head=findHeader(rows);
 if(!head)return {found:false,items:[],header:null,warnings:['상품명·단가·수량·금액 표의 헤더를 찾지 못했습니다. 표 밖의 한글은 상품으로 등록하지 않았습니다.'],rowsChecked:0};
 const cols=colRanges(head.roles);const order=cols.map(c=>c.role);
 const items=[];let checked=0,stopReason='';let pendingName=null;const warnings=[];let lastItemY=head.row.y;let invalidStreak=0;
 for(let i=head.lastIndex+1;i<rows.length&&checked<150;i++){
  const row=rows[i],t=clean(row.text);if(!t)continue;
  // Stop at the earliest financial footer, before tax, merchant, and payment text.
  if(FOOTER.test(t)||TABLE_END.test(t)||/^[-=·*]{4,}/.test(t)&&checked>0){stopReason=t;break;}
  // Guard against trailing receipt metadata if the printer never prints a footer.
  if(items.length>0 && row.y-lastItemY>Math.max(80,row.h*4.2)){stopReason='품목 표 이후 큰 여백';break;}
  if(!items.length && row.y-head.row.y>Math.max(110,row.h*5.5)){stopReason='헤더 이후 유효 품목 없음';break;}
  if(rolesInRow(row).name && rolesInRow(row).amount){continue;}
  checked++;
  if(SKIP.test(t)){pendingName=null;invalidStreak++;if(items.length&&invalidStreak>=4){stopReason='품목 표 이후 연속 비상품 행';break;}continue;}
  let item=parseRow(row,cols,order)||flatRowFallback(row,order);
  if(!item&&pendingName){
    const gap=row.y-pendingName.y;
    if(gap>0 && gap<Math.max(38,row.h*2.6)){
      const synthetic={...row,words:[{text:pendingName.name,x:head.roles.name.x-10,w:20},...row.words],text:pendingName.name+' '+row.text};
      item=parseRow(synthetic,cols,order);
      if(item)item.notes.push('앞줄 상품명 연결: 원본 확인');
    }
  }
  if(item){
    if(pendingName && item.name===pendingName.name)item.needsReview=true;
    items.push(item);pendingName=null;invalidStreak=0;lastItemY=row.y;
    if(items.length>=100){warnings.push('품목 100개까지만 추출했습니다.');break;}
  } else {
    invalidStreak++;if(items.length&&invalidStreak>=4){stopReason='품목 표 이후 연속 비상품 행';break;}
    // Only ONE immediately preceding item-name-only row can be attached.
    const nameCol=row.words.filter(w=>w.x+w.w/2<cols.find(c=>c.role==='name')?.right);
    const candidate=clean(nameCol.map(w=>w.text).join(' '));
    pendingName=isName(candidate)&&row.words.every(w=>!isMoney(w.text))?{name:candidate,y:row.y}:null;
  }
 }
 if(!stopReason)warnings.push('합계/결제 구역을 명확히 찾지 못했습니다. 추출 품목을 확인해 주세요.');
 if(!items.length)warnings.push('표 영역에서 가격과 상품명이 함께 확인된 품목이 없습니다.');
 if(items.some(i=>i.needsReview))warnings.push('수량·단가·금액에 확인이 필요한 품목이 있습니다.');
 return {found:true,items,header:{y:Math.round(head.row.y),columns:head.roles},stopReason,rowsChecked:checked,warnings};
}
function analyzeOcr(result){
 const candidates=Array.isArray(result?.candidates)?result.candidates:[];
 const parsed=candidates.map((c,i)=>({table:parseTable(c.elements),raw:String(c.text||''),index:i,source:String(c.source||'Korean')}));
 parsed.sort((a,b)=>{
  const quality=v=>Number(v.table.found)*100 + v.table.items.filter(x=>!x.needsReview).length*10 + v.table.items.length*3 - v.table.warnings.length*2;
  return quality(b)-quality(a);
 });
 const selected=parsed[0]||{table:parseTable([]),raw:'',source:''};
 const raw=candidates.map(x=>String(x.text||'')).filter(Boolean).join('\n--- 보정 결과 ---\n');
 const merchant=merchantOf(candidates[0]?.text||raw)||merchantOf(result.englishText||''), date=dateOf(candidates[0]?.text||raw),total=totalOf(raw);
 const items=selected.table.items.map(({rowY,...it})=>it);
 const warnings=[...selected.table.warnings];if(!merchant)warnings.push('상호명을 확인해 주세요.');if(!date)warnings.push('날짜를 확인해 주세요.');if(!total)warnings.push('총 결제 금액을 확인해 주세요.');
 if(total&&items.length){const sum=items.reduce((a,x)=>a+x.price,0);if(sum!==total)warnings.push('상품 금액 합계와 결제 금액이 다릅니다(할인·쿠폰 또는 인식 오류 가능).');}
 return {merchant,date,total,category:category(merchant,items),items,raw,tableDetected:selected.table.found,header:selected.table.header,source:selected.source,warnings};
}
const api={parseTable,analyzeOcr,rowsOf,findHeader,normalizedElements,merchantOf,dateOf,totalOf,category};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.ReceiptParser=api;
})(typeof window!=='undefined'?window:globalThis);
