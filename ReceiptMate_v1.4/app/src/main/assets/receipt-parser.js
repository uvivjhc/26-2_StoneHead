/* ReceiptMate v1.4 — COLUMN-ANCHORED PURCHASE EXTRACTION + MULTI-PASS FUSION.
 * Input: ML Kit Text.Element bounding boxes, one array per OCR pass ("candidate").
 * NEVER search all recognized Korean text for purchases:
 * only rows in the table below a recognized item header and above its footer are trusted.
 *
 * v1.4 accuracy additions
 *  - fuzzy (jamo-level) header / footer labels: 상품멍, 단기, 수랑, 합게 …
 *  - numeric column character repair: 1,7O0 → 1,700 · 3.400 → 3,400 · l2 → 12
 *  - per-word confidence carried into each item; low confidence → review
 *  - row-level voting across several OCR passes (original, enlarged tiles, shadow removed, binarized)
 *  - dictionary correction from names the user already confirmed and saved
 */
(function(root) {
'use strict';
const H=root.Hangul||(typeof require==='function'?require('./hangul.js'):null);
if(!H)throw new Error('hangul.js must be loaded before receipt-parser.js');
const LABELS = {
 name:/^(?:상품명|품명|품목|상품|구매상품|내역)$/i,
 unitPrice:/^(?:단가|개당가격|판매단가|단위가격|판매가)$/i,
 qty:/^(?:수량|구매수량|수|수량EA|EA|QTY)$/i,
 amount:/^(?:금액|합계|합계금액|상품금액|판매금액|소계금액|구매금액|총금액)$/i
};
// Words for jamo-level fuzzy matching when the exact regex fails (2+ syllables only).
const LABEL_WORDS={
 name:['상품명','품명','품목','구매상품','상품'],
 unitPrice:['단가','판매단가','판매가','개당가격'],
 qty:['수량','구매수량'],
 amount:['금액','상품금액','판매금액','구매금액','합계금액','총금액']
};
const FOOTER=/(?:^|\s)(?:합\s*계|총\s*액|총\s*결제|결제\s*(?:금액|합계|내역)|카드\s*(?:결제|승인)|현금\s*결제|받을\s*금액|실\s*결제|부가\s*세|부가가치세|공급\s*가액|과세\s*합계|면세\s*합계|잔돈|거스름돈|승인\s*번호|사업자\s*(?:번호|등록번호)|고객센터|감사합니다|THANK\s*YOU|TOTAL)(?:\s|[:：]|$)/i;
const FOOTER_WORDS=['합계','총액','총결제금액','결제금액','받을금액','실결제금액','카드결제','현금결제','부가세','공급가액','과세물품','면세물품','거스름돈','승인번호'];
const SKIP=/(할인|할인액|쿠폰|반품|환불|취소|적립|포인트|마일리지|봉투값|결제|카드|부가세|포함금액|바코드|승인번호|사업자|할인금액)/i;
const TABLE_END=/(전화번호|휴대전화|매장정보|교환안내|영수증번호|대표자|고객센터|고객문의|문의전화|POS번호|거래번호|전표번호|방문감사|감사합니다|재방문|영수증\s*발행)/i;
const CATS=[['식비',/(CU|GS25|GS\s*25|세븐일레븐|편의점|식당|김밥|우유|라면|카페|커피|치킨|맥도날드|버거|피자|베이커리|음료|식품)/i],['생활비',/(다이소|이마트|마트|올리브영|세제|휴지|샴푸|생활용품)/i],['교통비',/(택시|버스|지하철|주차|주유|충전소|철도|KTX)/i],['의료비',/(약국|병원|치과|진료)/i],['쇼핑',/(무신사|의류|백화점|신발|유니클로)/i],['문화·여가',/(CGV|영화|영화관|도서|서점|게임|공연)/i]];
// Frequently printed product words. Used for correction only when the match is very close
// (≥3 syllables, high similarity, clear margin). Names the user saved take priority.
const BUILTIN_PRODUCTS=['삼각김밥','바나나우유','컵라면','생수','아메리카노','카페라떼','도시락','샌드위치','햄버거','초코우유','딸기우유',
 '오렌지주스','탄산수','콜라','사이다','맥주','소주','막걸리','과자','감자칩','아이스크림','빵','식빵','우유','두부','계란','달걀','라면',
 '진라면','신라면','짜파게티','너구리','불닭볶음면','햇반','즉석밥','김치','참치캔','스팸','소시지','어묵','떡볶이','순대','김밥',
 '치킨','피자','휴지','물티슈','키친타월','세제','섬유유연제','샴푸','린스','바디워시','치약','칫솔','면도기','생리대','기저귀',
 '건전지','쓰레기봉투','종량제봉투','비닐봉투','마스크','손소독제','비타민','박카스','에너지음료','이온음료','포카리스웨트',
 '게토레이','밀키스','칠성사이다','펩시콜라','코카콜라','삼다수','아이시스','트레비','핫바','닭가슴살','샐러드','요거트','치즈',
 '버터','시리얼','커피믹스','녹차','보리차','옥수수수염차','헛개차','초콜릿','젤리','껌','사탕','쿠키','케이크','도넛','베이글'];

function clean(s){return String(s??'').normalize('NFKC').replace(/\s+/g,' ').trim();}
function num(s) { const d=String(s??'').replace(/[,원₩\s]/g,'');return /^\d{1,10}$/.test(d)?Number(d):null; }
function isMoney(t){return /^(?:₩\s*)?\d{1,3}(?:,\d{3})+원?$|^(?:₩\s*)?\d{3,9}원?$/.test(clean(t));}
function isName(s){const v=clean(s);return v.length>=2 && v.length<=90 && /[가-힣A-Za-z]/.test(v) && !SKIP.test(v) && !/^(?:\d{2,}|TEL|주소|전표|매장|상품코드|SKU|PLU|JAN|바코드|일련번호|No\.)/i.test(v) && !/20\d{2}[./-]\d{1,2}/.test(v);}
function median(a){const s=a.filter(Number.isFinite).sort((x,y)=>x-y);return s.length?s[Math.floor(s.length/2)]:0;}

/* ---------- numeric repair ---------- */
const DIGIT_LIKE={O:'0',o:'0',D:'0',Q:'0',U:'0','°':'0',l:'1',I:'1','|':'1',i:'1','!':'1',L:'1',']':'1','[':'1',Z:'2',z:'2',S:'5',s:'5',B:'8',G:'6',b:'6',g:'9',q:'9',T:'7'};
/**
 * Repairs OCR letters inside a token of a NUMERIC column only.
 * Returns {text, fixed}. Tokens that are not mostly digits are returned unchanged.
 */
function repairNumber(raw){
 let t=clean(raw).replace(/\s+/g,'');
 const original=t;
 if(!t)return {text:t,fixed:false};
 const tail=/원$/.test(t)?'원':'';if(tail)t=t.slice(0,-1);
 t=t.replace(/^[₩\\]/,'');
 if(/^-/.test(t))return {text:original,fixed:false}; // discounts stay negative / skipped
 const digits=(t.match(/\d/g)||[]).length,likes=[...t].filter(c=>DIGIT_LIKE[c]).length;
 if(!digits||digits+likes<t.replace(/[.,']/g,'').length||digits<likes)return {text:original,fixed:false};
 let fixed=[...t].map(c=>DIGIT_LIKE[c]||c).join('');
 fixed=fixed.replace(/'/g,',').replace(/\.(?=\d{3}(?:\D|$))/g,',').replace(/,{2,}/g,',');
 // "3400" or "3,400" are fine; "34,00" (misplaced comma) → digits only
 if(/,/.test(fixed)&&!/^\d{1,3}(?:,\d{3})+$/.test(fixed))fixed=fixed.replace(/,/g,'');
 const out=fixed+tail;
 return {text:out,fixed:out!==original};
}

/* ---------- labels ---------- */
function fuzzyRole(text){
 const t=H.compact(text).replace(/[|:：]/g,'');
 if(H.syllableCount(t)<2||t.length>6)return null;
 let best=null;
 for(const [role,words] of Object.entries(LABEL_WORDS))for(const w of words){
  if(Math.abs(w.length-t.length)>1)continue;
  const s=H.similarity(t,w);
  // 2-syllable labels must keep one syllable exactly (단기→단가 ok, 수박→수량 not)
  if(w.length===2&&![...t].some((ch,i)=>ch===w[i]))continue;
  if(s>=0.78&&(!best||s>best.s))best={role,s,label:w};
 }
 return best;
}
function isFooter(t){
 if(FOOTER.test(t))return true;
 const first=clean(t).split(' ').slice(0,2);
 for(let n=1;n<=first.length;n++){
  const w=H.compact(first.slice(0,n).join(''));
  if(H.syllableCount(w)<2)continue;
  if(FOOTER_WORDS.some(f=>Math.abs(f.length-w.length)<=1&&H.similarity(w,f)>=0.8))return true;
 }
 return false;
}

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
     let role=Object.keys(LABELS).find(r=>!result[r]&&LABELS[r].test(t));
     if(!role){const f=fuzzyRole(t);if(f&&!result[f.role])role=f.role;}
     if(role){
       const center=w.x+w.w*(m.index+t.length/2)/w.text.length;
       result[role]={x:center,min:center-10,max:center+10,y:row.y,label:t,approximate:true};
     }
   }}
 }
 for(let i=0;i<words.length;i++){
  for(let width=1;width<=3 && i+width<=words.length;width++){
   const group=words.slice(i,i+width);const joint=group.map(x=>x.text).join('').replace(/[|:：]/g,'');
   let role=Object.keys(LABELS).find(r=>!result[r]&&LABELS[r].test(joint)),fuzzy=false;
   if(!role){const f=fuzzyRole(joint);if(f&&!result[f.role]){role=f.role;fuzzy=true;}}
   if(role){
     const xmin=Math.min(...group.map(x=>x.x)), xmax=Math.max(...group.map(x=>x.x+x.w));
     result[role]={x:(xmin+xmax)/2,min:xmin,max:xmax,y:row.y,label:joint,fuzzy};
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
  if(!roles.name||!roles.amount||!roles.qty&&!roles.unitPrice)continue;
  if(names.length>=3){
   const centers=names.map(n=>roles[n].x).sort((a,b)=>a-b);
   if(centers.some((x,j)=>j&&x-centers[j-1]<5))continue;
   const fuzzyCount=names.filter(n=>roles[n].fuzzy).length;
   // At least one label must be read exactly; exact labels rank higher.
   if(fuzzyCount>=names.length)continue;
   possibilities.push({index:i,lastIndex,roles,score:names.length*100-fuzzyCount*30-i*.001, row:rows[i]});
  }
 }
 return possibilities.length?possibilities.sort((a,b)=>b.score-a.score)[0]:null;
}
function colRanges(roles){const entries=Object.entries(roles).map(([role,v])=>({role,x:v.x})).sort((a,b)=>a.x-b.x);return entries.map((r,i)=>({role:r.role,left:i===0?-Infinity:(entries[i-1].x+r.x)/2,right:i===entries.length-1?Infinity:(r.x+entries[i+1].x)/2,x:r.x}));}
function meanConfidence(words){const c=words.map(w=>Number(w.confidence)).filter(n=>n>0);return c.length?c.reduce((a,b)=>a+b,0)/c.length:0;}
function flatRowFallback(row,order){
 // Entire item row returned as ONE huge OCR element. Remains scoped by the
 // already detected item-table header/footer; never invoked on global text.
 if(row.words.length>2)return null;
 const tokens=clean(row.text).split(/\s+/),roles=order.filter(x=>x!=='name');
 if(tokens.length<roles.length+1)return null;
 let repaired=false;
 const numeric=tokens.slice(-roles.length).map(t=>{const r=repairNumber(t);repaired=repaired||r.fixed;return r.text;});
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
 if(repaired)notes.push('숫자 글자 보정');
 notes.push('한 줄 통합 OCR: 상품명과 열 위치 확인');
 const conf=meanConfidence(row.words);
 return {name,qty,unitPrice:unit,price,source:'ocr',needsReview:true,notes,rowY:Math.round(row.y),confidence:conf};
}
function parseRow(row,columns,order) {
 const segments={name:[],qty:[],unitPrice:[],amount:[]};
 for(const w of row.words){const mid=w.x+w.w/2;const target=columns.find(c=>mid>=c.left&&mid<c.right);if(target)segments[target.role].push(w);}
 let repaired=false;
 for(const role of ['qty','unitPrice','amount'])segments[role]=segments[role].map(w=>{const r=repairNumber(w.text);repaired=repaired||r.fixed;return {...w,text:r.text};});
 const get=role=>segments[role].map(x=>x.text).join(' ').trim();
 let name=clean(get('name'));const atxt=get('amount');
 // If OCR returned a whole printed row in a single Text.Element, split by
 // trailing number tokens in exact order advertised by the table header.
 if(name && !atxt){const tokens=name.split(/\s+/);const suffix=[];while(tokens.length&&suffix.length<3){const r=repairNumber(tokens.at(-1));if(!/^\d[\d,]*원?$/.test(r.text))break;repaired=repaired||r.fixed;tokens.pop();suffix.unshift(r.text);}if(suffix.length && tokens.length){name=tokens.join(' ');const numericCols=order.filter(r=>r!=='name');for(let j=0;j<suffix.length;j++){const role=numericCols[numericCols.length-suffix.length+j];if(role)segments[role]=[{text:suffix[j]}];}}}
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
 const confidence=meanConfidence(segments.name);
 if(confidence>0&&confidence<0.55)notes.push('상품명 인식 신뢰도 낮음');
 const needsReview=notes.length>0;
 if(repaired)notes.push('숫자 글자 보정(O→0, l→1 등)');
 return {name,qty,unitPrice:unit,price,source:'ocr',needsReview,notes,rowY:Math.round(row.y),confidence};
}
function parseTable(elements){
 const rows=rowsOf(normalizedElements(elements)),head=findHeader(rows);
 if(!head)return {found:false,items:[],header:null,warnings:['상품명·단가·수량·금액 표의 헤더를 찾지 못했습니다. 표 밖의 한글은 상품으로 등록하지 않았습니다.'],rowsChecked:0,rowHeight:median(rows.map(r=>r.h))};
 const cols=colRanges(head.roles);const order=cols.map(c=>c.role);
 const items=[];let checked=0,stopReason='';let pendingName=null;const warnings=[];let lastItemY=head.row.y;let invalidStreak=0;
 for(let i=head.lastIndex+1;i<rows.length&&checked<150;i++){
  const row=rows[i],t=clean(row.text);if(!t)continue;
  // Stop at the earliest financial footer, before tax, merchant, and payment text.
  if(isFooter(t)||TABLE_END.test(t)||/^[-=·*]{4,}/.test(t)&&checked>0){stopReason=t;break;}
  // Guard against trailing receipt metadata if the printer never prints a footer.
  if(items.length>0 && row.y-lastItemY>Math.max(80,row.h*4.2)){stopReason='품목 표 이후 큰 여백';break;}
  if(!items.length && row.y-head.row.y>Math.max(110,row.h*5.5)){stopReason='헤더 이후 유효 품목 없음';break;}
  const roles=rolesInRow(row);if(roles.name && roles.amount){continue;}
  checked++;
  if(SKIP.test(t)){pendingName=null;invalidStreak++;if(items.length&&invalidStreak>=4){stopReason='품목 표 이후 연속 비상품 행';break;}continue;}
  let item=parseRow(row,cols,order)||flatRowFallback(row,order);
  if(!item&&pendingName){
    const gap=row.y-pendingName.y;
    if(gap>0 && gap<Math.max(38,row.h*2.6)){
      const synthetic={...row,words:[{text:pendingName.name,x:head.roles.name.x-10,w:20,confidence:pendingName.confidence},...row.words],text:pendingName.name+' '+row.text};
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
    pendingName=isName(candidate)&&row.words.every(w=>!isMoney(w.text))?{name:candidate,y:row.y,confidence:meanConfidence(nameCol)}:null;
  }
 }
 if(!stopReason)warnings.push('합계/결제 구역을 명확히 찾지 못했습니다. 추출 품목을 확인해 주세요.');
 if(!items.length)warnings.push('표 영역에서 가격과 상품명이 함께 확인된 품목이 없습니다.');
 if(items.some(i=>i.needsReview))warnings.push('수량·단가·금액에 확인이 필요한 품목이 있습니다.');
 return {found:true,items,header:{y:Math.round(head.row.y),columns:head.roles},stopReason,rowsChecked:checked,warnings,rowHeight:median(rows.map(r=>r.h))};
}

/* ---------- multi-pass fusion ---------- */
function tableQuality(t){return Number(t.found)*100 + t.items.filter(x=>!x.needsReview).length*10 + t.items.length*3 - t.warnings.length*2;}
function consistent(it){return it.unitPrice>0&&it.price>0&&it.unitPrice*it.qty===it.price;}
/** Name agreed by most passes (weighted medoid by jamo similarity × confidence). */
function voteName(items){
 let best=null;
 for(const a of items){
  let score=0;for(const b of items)score+=(b.confidence||0.5)*H.similarity(a.name,b.name);
  if(!best||score>best.score+1e-9||Math.abs(score-best.score)<1e-9&&(a.confidence||0)>(best.item.confidence||0))best={item:a,score};
 }
 const exact=items.filter(x=>H.compact(x.name)===H.compact(best.item.name)).length;
 return {name:best.item.name,agreement:exact/items.length,confidence:best.item.confidence||0};
}
/** Number triple agreed by most passes; arithmetic consistency (단가×수량=금액) is a strong vote. */
function voteNumbers(items){
 const share=(field,v)=>items.filter(x=>x[field]===v).length/items.length;
 let best=null;
 for(const it of items){
  const score=share('qty',it.qty)+share('unitPrice',it.unitPrice)+share('price',it.price)+(consistent(it)?1.5:0);
  if(!best||score>best.score)best={it,score};
 }
 return best.it;
}
function fuseTables(list){
 const found=list.filter(x=>x.table.found);
 if(found.length<2)return null;
 const anchor=found.slice().sort((a,b)=>tableQuality(b.table)-tableQuality(a.table))[0];
 const tol=Math.max(6,median(found.map(f=>f.table.rowHeight))*0.7);
 const all=found.flatMap(f=>f.table.items.map(it=>({...it,pass:f.index}))).sort((a,b)=>a.rowY-b.rowY);
 const clusters=[];
 for(const it of all){
  let c=clusters.find(c=>Math.abs(c.y-it.rowY)<=tol&&!c.items.some(x=>x.pass===it.pass));
  if(!c){c={y:it.rowY,items:[]};clusters.push(c);}
  c.items.push(it);c.y=c.items.reduce((s,x)=>s+x.rowY,0)/c.items.length;
 }
 const items=[];
 for(const c of clusters.sort((a,b)=>a.y-b.y)){
  const support=new Set(c.items.map(x=>x.pass)).size;
  // A row seen by only one pass is kept only when the other evidence is strong
  // (2 passes: it is the better pass; 3+ passes: 단가×수량=금액 and high confidence) and flagged.
  const lone=support<2;
  if(lone){
   const it=c.items[0];
   const strong=found.length===2?it.pass===anchor.index:consistent(it)&&(it.confidence||0)>=0.8;
   if(!strong)continue;
  }
  const n=voteName(c.items),nums=voteNumbers(c.items);
  const notes=[...new Set(nums.notes||[])].filter(x=>!/신뢰도/.test(x));
  if(lone&&found.length>2)notes.push('한 인식 결과에서만 발견된 품목: 확인');
  let needsReview=Boolean(nums.needsReview)&&!consistent(nums)||lone&&found.length>2;
  if(found.length>=2&&n.agreement<0.5){notes.push('인식 결과 간 상품명이 달라 확인 필요');needsReview=true;}
  if(n.confidence>0&&n.confidence<0.55&&n.agreement<1){notes.push('상품명 인식 신뢰도 낮음');needsReview=true;}
  if(!consistent(nums)&&nums.unitPrice&&nums.price)needsReview=true;
  items.push({name:n.name,qty:nums.qty,unitPrice:nums.unitPrice,price:nums.price,source:'ocr',needsReview,notes,rowY:Math.round(c.y),confidence:n.confidence,support});
 }
 const table={...anchor.table,items};
 const warnings=table.warnings.filter(w=>!/확인이 필요한 품목/.test(w));
 if(items.some(i=>i.needsReview))warnings.push('수량·단가·금액에 확인이 필요한 품목이 있습니다.');
 table.warnings=warnings;
 return {table,source:`기기 OCR ${found.length}개 결과 투표`,passes:found.length};
}

/* ---------- dictionary correction ---------- */
function buildDictionary(names){
 const user=[...new Set((names||[]).map(clean).filter(x=>x&&H.syllableCount(x)>=2))];
 return {user,builtin:BUILTIN_PRODUCTS};
}
function correctName(name,dict){
 if(!dict)return null;
 const n=clean(name);if(H.syllableCount(n)<3)return null;
 const user=H.bestMatch(n,dict.user||[],{minSimilarity:0.82});
 if(user&&user.exact)return null;
 if(user)return {value:user.value,similarity:user.similarity,from:'user'};
 // Built-in words are compared per token (e.g. "삼각김빕 참치" → "삼각김밥 참치").
 const tokens=n.split(' ');let changed=false,minSim=1;
 const out=tokens.map(tok=>{
  if(H.syllableCount(tok)<3)return tok;
  const m=H.bestMatch(tok,dict.builtin||[],{minSimilarity:0.86});
  if(!m||m.exact)return tok;changed=true;minSim=Math.min(minSim,m.similarity);return m.value;
 });
 return changed?{value:out.join(' '),similarity:minSim,from:'builtin'}:null;
}
function applyDictionary(items,dict){
 return items.map(it=>{
  const fix=correctName(it.name,dict);if(!fix)return it;
  const notes=[...(it.notes||[]),`사전 교정: ${it.name} → ${fix.value}`];
  return {...it,name:fix.value,originalName:it.name,notes,needsReview:it.needsReview||fix.similarity<0.9};
 });
}

function vote(values){const c=new Map();for(const v of values)if(v)c.set(v,(c.get(v)||0)+1);return [...c.entries()].sort((a,b)=>b[1]-a[1]).map(x=>x[0]);}
/**
 * Quality judgement used to decide whether the paid CLOVA OCR should be offered.
 * reasons: human readable Korean strings.
 */
function qualityOf(a){
 const reasons=[];
 if(!a.tableDetected)reasons.push('상품 표를 찾지 못함');
 if(!a.items.length)reasons.push('추출된 품목 없음');
 const review=a.items.filter(i=>i.needsReview).length;if(review)reasons.push(`확인 필요 품목 ${review}개`);
 if(!a.total)reasons.push('총 결제금액 미인식');
 if(a.total&&a.items.length&&a.items.reduce((s,x)=>s+x.price,0)!==a.total)reasons.push('품목 합계와 결제금액 불일치');
 if(!a.merchant)reasons.push('상호명 미인식');
 if(!a.date)reasons.push('날짜 미인식');
 return {good:reasons.length===0,reasons};
}
function analyzeOcr(result,options={}){
 const candidates=Array.isArray(result?.candidates)?result.candidates:[];
 const parsed=candidates.map((c,i)=>({table:parseTable(c.elements),raw:String(c.text||''),index:i,source:String(c.source||'Korean')}));
 const ranked=parsed.slice().sort((a,b)=>tableQuality(b.table)-tableQuality(a.table));
 const fused=options.fusion===false?null:fuseTables(parsed);
 const selected=fused||ranked[0]||{table:parseTable([]),raw:'',source:''};
 const raw=candidates.map(x=>`[${x.source||'OCR'}]\n${String(x.text||'')}`).filter(Boolean).join('\n\n');
 const texts=candidates.map(x=>String(x.text||''));
 const merchant=texts.map(merchantOf).find(Boolean)||merchantOf(result?.englishText||'');
 const date=vote(texts.map(dateOf))[0]||'';
 const dict=options.dictionary?buildDictionary(options.dictionary):null;
 let items=selected.table.items.map(({rowY,...it})=>it);
 if(dict)items=applyDictionary(items,dict);
 // Total: the value most passes agree on; if one equals the item sum, prefer it.
 const totals=vote(texts.map(totalOf));const sum=items.reduce((a,x)=>a+x.price,0);
 const total=totals.includes(sum)&&sum?sum:(totals[0]||0);
 const warnings=[...selected.table.warnings];if(!merchant)warnings.push('상호명을 확인해 주세요.');if(!date)warnings.push('날짜를 확인해 주세요.');if(!total)warnings.push('총 결제 금액을 확인해 주세요.');
 if(total&&items.length&&sum!==total)warnings.push('상품 금액 합계와 결제 금액이 다릅니다(할인·쿠폰 또는 인식 오류 가능).');
 const out={merchant,date,total,category:category(merchant,items),items,raw,tableDetected:selected.table.found,header:selected.table.header,source:selected.source,warnings,engine:'device'};
 out.quality=qualityOf(out);
 return out;
}
const api={parseTable,analyzeOcr,rowsOf,findHeader,normalizedElements,merchantOf,dateOf,totalOf,category,
 repairNumber,fuzzyRole,isFooter,fuseTables,correctName,applyDictionary,buildDictionary,qualityOf,num,clean};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.ReceiptParser=api;
})(typeof window!=='undefined'?window:globalThis);
