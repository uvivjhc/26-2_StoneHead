(function(){
'use strict';
const $=s=>document.querySelector(s);
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const currency=n=>Number(n||0).toLocaleString('ko-KR')+'원';
const calendarNow=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const categories=['식비','생활비','교통비','쇼핑','의료비','문화·여가','기타'];
const palette=['#7667eb','#ffbe52','#52bd9c','#a486eb','#fb928e','#7ca8f5','#a6a4c9'];
const state={page:'home',month:calendarNow().slice(0,7),records:[],budget:400000,image:'',corrected:false,
  corners:null,progress:0,progressMessage:'',processing:false,draft:null,warnings:[],tableDetected:false,
  tableHeader:null,confirmed:false,filter:'전체',productSearch:'', detailed:true};
const browserStore={getRecords:()=>localStorage.getItem('receiptmate_demo_records')||'[]',saveRecord:json=>{
  const d=JSON.parse(json),a=JSON.parse(browserStore.getRecords());d.id=d.id||Date.now();const i=a.findIndex(x=>x.id===d.id);
  if(i<0)a.unshift(d);else a[i]=d;localStorage.setItem('receiptmate_demo_records',JSON.stringify(a));return JSON.stringify({ok:true,id:d.id,itemCount:d.items.length});
},deleteRecord:id=>{const a=JSON.parse(browserStore.getRecords());localStorage.setItem('receiptmate_demo_records',JSON.stringify(a.filter(r=>r.id!==id)));return true;},
  getBudget:()=>Number(localStorage.getItem('receiptmate_demo_budget')||400000),setBudget:n=>localStorage.setItem('receiptmate_demo_budget',String(n)),
  openScanner:()=>message('스마트 스캔은 Android 앱에서 사용할 수 있습니다.'),
  openCamera:()=>message('카메라는 Android 앱에서 사용할 수 있습니다.'),
  openGallery:()=>$('#browserPhoto')?.click(),startOcr:()=>message('OCR은 Android 앱의 ML Kit에서 실행됩니다.'),clearImage:()=>{}};
const bridge=(window.Android&&window.Android.getRecords)?window.Android:browserStore;
function message(s){const b=$('#toast');if(!b)return;b.textContent=s;b.classList.add('show');clearTimeout(message.timer);message.timer=setTimeout(()=>b.classList.remove('show'),3100);}
function refresh(){try{state.records=JSON.parse(bridge.getRecords())||[];state.budget=bridge.getBudget();}catch(e){state.records=[];}}
function monthRecords(){return state.records.filter(r=>String(r.date||'').startsWith(state.month));}
function total(items){return items.reduce((s,x)=>s+Number(x.total||0),0);}
function show(page){if(state.processing&&page!=='scan'){message('인식 중에는 화면을 이동할 수 없습니다.');return;}
  state.page=page;if(['home','ledger','products','stats'].includes(page))refresh();render();window.scrollTo(0,0);}
function monthHtml(){let [y,m]=state.month.split('-');return `<div class="month"><button data-action="month-prev" aria-label="이전 달">‹</button><strong>${y}년 ${Number(m)}월</strong><button data-action="month-next" aria-label="다음 달">›</button></div>`;}
function nav(){const ns=[['home','⌂','홈'],['ledger','▤','가계부'],['scan','▣',''],['stats','▥','통계'],['more','···','더보기']];return `<nav class="nav">${ns.map(([pg,icon,txt])=>pg==='scan'?`<button class="scan-btn" aria-label="영수증 촬영" data-action="go" data-page="scan">▣</button>`:`<button class="${state.page===pg?'active':''}" data-action="go" data-page="${pg}"><span class="navicon">${icon}</span>${txt}</button>`).join('')}</nav>`;}
function title(t,back='home',button=''){return `<div class="titlebar"><button data-action="go" data-page="${back}" aria-label="뒤로">‹</button><h1>${escape(t)}</h1>${button}</div>`;}
function recordRow(r){return `<button class="rowitem" data-action="edit" data-id="${Number(r.id)}"><span class="storelogo">🧾</span><span class="storeinfo"><strong>${escape(r.merchant)}</strong><small>${escape(r.date)} · ${escape(r.category)}</small></span><strong class="amt">${currency(r.total)}</strong></button>`;}
function statsData(recs){return categories.map((c,i)=>({cat:c,value:total(recs.filter(x=>x.category===c)),color:palette[i]})).filter(x=>x.value>0).sort((a,b)=>b.value-a.value);}
function chart(recs){const totalValue=total(recs),ds=statsData(recs);let start=0;const slices=ds.map(d=>{const end=start+d.value/Math.max(1,totalValue)*100;const part=`${d.color} ${start}% ${end}%`;start=end;return part;});
return `<div class="chartarea"><div class="donut" style="background:conic-gradient(${slices.length?slices.join(','):'#ece9f8 0% 100%'})"><div class="donutinside"><small>총 지출</small><strong>${currency(totalValue)}</strong></div></div><div class="legend">${ds.length?ds.slice(0,5).map(d=>`<div class="legenditem"><span><i class="dot" style="background:${d.color}"></i>${escape(d.cat)}</span><b>${currency(d.value)}</b></div>`).join(''):'<span class="muted">아직 지출 내역이 없습니다.</span>'}</div></div>`;}
function home(){const recs=monthRecords(),expense=total(recs),percent=state.budget>0?Math.round(expense/state.budget*100):0;
return `<main class="page home"><header class="top"><div><div class="hello">안녕하세요! 👋</div><div class="subtitle">오늘도 알뜰한 소비를 기록해보세요.</div></div><button class="avatar" data-action="go" data-page="more">👤</button></header>
<button class="hero" data-action="scan-open"><span><strong>영수증 촬영으로<br>지출을 자동 등록해요 ›</strong><small>상품명·단가·수량·금액을 표에서 추출</small></span><span class="receipt-illustration">🧾</span></button>
${monthHtml()}<section class="card"><span class="minor">이번 달 지출</span><div class="bigamount">${currency(expense)}</div><div class="barbg"><div class="barfill" style="width:${Math.min(percent,100)}%"></div></div><div class="caprow"><span>예산 ${currency(state.budget)}</span><span>${percent}%</span></div></section>
<div class="quick"><button data-action="scanner"><span class="qicon">▣</span>스마트 촬영</button><button data-action="gallery"><span class="qicon">▧</span>갤러리 등록</button><button data-action="manual"><span class="qicon">✎</span>수동 입력</button><button data-action="go" data-page="products"><span class="qicon">▤</span>구매상품</button></div>
<section class="card"><div class="section-head"><h2>카테고리별 지출</h2><button class="textlink" data-action="go" data-page="stats">더보기 ›</button></div>${chart(recs)}</section>
<section class="card"><div class="section-head"><h2>최근 지출 내역</h2><button class="textlink" data-action="go" data-page="ledger">더보기 ›</button></div>${recs.length?recs.slice(0,5).map(recordRow).join(''):'<div class="empty">영수증을 등록하면 여기에 내역이 표시됩니다.</div>'}</section></main>${nav()}`;}
function ledger(){const arr=monthRecords().filter(r=>state.filter==='전체'||r.category===state.filter);return `<main class="page">${title('가계부','home','<button class="action" data-action="go" data-page="products">구매상품</button>')}${monthHtml()}
<section class="card"><div class="flex"><span class="muted">이번 달 지출 내역 ${arr.length}건</span><strong>${currency(total(arr))}</strong></div></section><div class="tags">${['전체',...categories].map(c=>`<button class="tag ${state.filter===c?'selected':''}" data-action="filter" data-value="${escape(c)}">${escape(c)}</button>`).join('')}</div><section class="card">${arr.length?arr.map(recordRow).join(''):'<div class="empty">선택한 기간의 지출이 없습니다.</div>'}</section></main>${nav()}`;}
function products(){const list=monthRecords().flatMap(r=>(Array.isArray(r.items)?r.items:[]).map(it=>({...it,merchant:r.merchant,date:r.date,id:r.id})));const term=state.productSearch.trim().toLowerCase();const arr=term?list.filter(it=>[it.name,it.merchant].some(x=>String(x||'').toLowerCase().includes(term))):list;
return `<main class="page">${title('구매상품')}${monthHtml()}<section class="card"><div class="section-head"><h2>등록된 구매상품</h2><strong>${arr.length}개</strong></div><p class="muted">영수증의 상품 표에서 추출하고 확인 후 저장한 품목입니다.</p><input type="search" data-field="product-search" value="${escape(state.productSearch)}" placeholder="상품명·상호명 검색" aria-label="구매상품 검색"></section>
${arr.length?arr.map(it=>`<button class="prodrow" data-action="edit" data-id="${Number(it.id)}"><span>🛍️</span><span class="left"><strong>${escape(it.name)}</strong><small>${escape(it.merchant)} · ${escape(it.date)}<br>${Number(it.qty)}개 ${it.unitPrice?'· 단가 '+currency(it.unitPrice):''}</small></span><strong class="right">${currency(it.price)}</strong></button>`).join(''):'<div class="card empty">저장된 구매상품이 없습니다.</div>'}</main>${nav()}`;}
function stats(){
 const arr=monthRecords(),[yy,mm]=state.month.split('-').map(Number);
 const months=Array.from({length:6},(_,i)=>{const d=new Date(yy,mm-6+i,1),key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
   return {label:(d.getMonth()+1)+'월',value:total(state.records.filter(r=>String(r.date||'').startsWith(key)))};});
 const maximum=Math.max(1,...months.map(x=>x.value));
 return `<main class="page">${title('소비 통계')}${monthHtml()}<section class="card"><div class="section-head"><h2>이번 달 소비 분포</h2><span class="muted">${arr.length}건</span></div>${chart(arr)}</section>
 <section class="card"><h2 style="font-size:15px">최근 6개월 지출 추이</h2><div class="month-bars">${months.map(x=>`<div class="month-bar-col"><div class="month-bar-rect" style="height:${Math.max(2,Math.round(x.value/maximum*125))}px" title="${currency(x.value)}"></div><small>${x.label}</small></div>`).join('')}</div></section>
 <section class="card"><h2 style="font-size:15px">구매상품 합계</h2><p class="muted">상품은 영수증 결제내역과 연결되어 있으며, 지출통계는 최종 결제금액을 기준으로 집계합니다.</p><strong style="font-size:23px">${arr.reduce((n,r)=>n+(r.items||[]).length,0)}개 품목</strong></section></main>${nav()}`;
}
function defaultCorners(corrected){const m=corrected?.01:.06;return [{x:m,y:m},{x:1-m,y:m},{x:1-m,y:1-m},{x:m,y:1-m}];}
function quadIsValid(a){if(!Array.isArray(a)||a.length!==4)return false;let sign=0,sum=0;for(let i=0;i<4;i++){let p=a[i],q=a[(i+1)%4],r=a[(i+2)%4];if(![p.x,p.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))return false;let cross=(q.x-p.x)*(r.y-q.y)-(q.y-p.y)*(r.x-q.x);if(Math.abs(cross)<.0003)return false;if(sign&&Math.sign(cross)!==sign)return false;sign=Math.sign(cross);sum+=p.x*q.y-q.x*p.y;}return Math.abs(sum)/2>.03;}
function scan(){let content='';if(state.processing){content=`<div class="process"><div class="spinner"></div>영수증을 분석하고 있어요<div class="muted" style="margin-top:10px">${escape(state.progressMessage)}</div><div class="progbar"><div style="width:${state.progress}%"></div></div><small>${state.progress}%</small></div>`;}
else if(state.image){const a=state.corners||defaultCorners(state.corrected);content=`<p class="scanintro">${state.corrected?'스캔된 영수증입니다.':'비스듬한 영수증의 모서리를 지정할 수 있습니다.'}<br>상품 표가 잘리지 않도록 네 점을 맞춰주세요.</p><div class="photo" id="photo"><img src="${state.image}" alt="인식할 영수증 사진"><svg class="polygon" viewBox="0 0 100 100" preserveAspectRatio="none"><polygon id="poly" points="${a.map(x=>`${x.x*100},${x.y*100}`).join(' ')}"></polygon></svg>${a.map((x,i)=>`<span class="handle" data-corner="${i}" style="left:${x.x*100}%;top:${x.y*100}%" aria-label="영수증 모서리 ${i+1}"></span>`).join('')}</div><div class="actions"><button class="btn outline" data-action="corners-reset">모서리 초기화</button><button class="btn outline" data-action="gallery">다른 사진</button></div><div style="height:12px"></div><button class="btn wide" data-action="start-ocr">상품 표의 위치를 찾아 OCR 분석</button>`;}
else content=`<p class="scanintro">영수증 전체가 잘 보이도록 촬영하세요.<br>상품명·단가·수량·금액 표를 찾아 인식합니다.</p><div class="scanplace">🧾</div><button class="btn wide" data-action="scanner">자동 영수증 스캔</button><div class="actions"><button class="btn outline" data-action="camera">기본 카메라</button><button class="btn outline" data-action="gallery">갤러리 불러오기</button></div>`;
return `<main class="page scanpage">${title('영수증 촬영')}${content}<p class="scanintro" style="margin-top:20px">표의 헤더를 찾지 못하면 임의의 글자를 구매상품으로 저장하지 않습니다.<br>OCR 데이터는 기기에서 처리됩니다.</p></main>`;}
function draftBlank(){return {merchant:'',date:'',category:'기타',total:0,items:[],raw:''};}
function edit(){const d=state.draft||draftBlank();const items=Array.isArray(d.items)?d.items:[];const itemsSum=items.reduce((n,x)=>n+Number(x.price||0),0);const mismatch=items.length&&Number(d.total)&&Number(d.total)!==itemsSum;
return `<main class="page">${title(d.id?'지출 내역 수정':'영수증 인식 결과','home',d.id?`<button class="action" data-action="delete" data-id="${Number(d.id)}">삭제</button>`:'')}
<div class="status"><strong>${state.tableDetected?'✓ 영수증 상품 표를 확인했습니다.':'! 영수증 상품 표 확인 필요'}</strong><br>${state.tableDetected?'헤더 위치를 기준으로 아래 구매 품목만 추출했습니다.':'상품 영역을 찾지 못해 임의의 한글은 등록하지 않았습니다. 수동 입력 또는 재촬영할 수 있습니다.'}</div>
${state.tableDetected&&state.tableHeader?`<details class="detail-summary"><summary>찾아낸 상품 표 열 위치 확인</summary><p class="muted">인식된 헤더의 가로 위치를 기준으로 아래 품목을 추출합니다.</p>${Object.entries(state.tableHeader.columns).map(([k,v])=>`<div class="muted">${escape(({name:'상품명',unitPrice:'단가',qty:'수량',amount:'금액'})[k]||k)}: X ${Math.round(v.x)}px · Y ${Math.round(state.tableHeader.y)}px</div>`).join('')}</details>`:''}
${state.warnings.length?`<div class="warning"><strong>인식 결과 확인</strong>${state.warnings.map(x=>`<div>• ${escape(x)}</div>`).join('')}</div>`:''}
<section class="card"><div class="field"><label class="label">상호명</label><input data-field="merchant" value="${escape(d.merchant)}" placeholder="상호명 확인"></div><div class="field"><label class="label">결제일</label><input type="date" data-field="date" value="${escape(d.date)}"></div>
<div class="field"><label class="label">카테고리</label><select data-field="category">${categories.map(x=>`<option ${x===d.category?'selected':''}>${escape(x)}</option>`).join('')}</select></div></section>
<div class="section-head" style="margin:20px 2px 12px"><h2>구매상품 (${items.length})</h2><button class="btn small secondary" data-action="item-add">+ 항목 추가</button></div><p class="muted">상품명·단가·수량·금액 순으로 표시합니다. 실제 영수증을 확인한 뒤 저장하세요.</p>
${items.length?items.map((it,i)=>`<div class="product"><div class="producthead"><input data-index="${i}" data-item="name" value="${escape(it.name)}" placeholder="상품명" aria-label="상품명 ${i+1}"><button data-action="item-remove" data-index="${i}" aria-label="품목 삭제">×</button></div><div class="grid3"><label>단가(원)<input type="number" min="0" data-index="${i}" data-item="unitPrice" value="${Number(it.unitPrice)||0}"></label><label>수량<input type="number" min="1" max="99" data-index="${i}" data-item="qty" value="${Number(it.qty)||1}"></label><label>금액(원)<input type="number" min="0" data-index="${i}" data-item="price" value="${Number(it.price)||0}"></label></div>${it.needsReview||it.notes?.length?`<div class="derived">※ ${escape((it.notes||[]).join(', ')||'내용 확인 필요')}</div>`:''}</div>`).join(''):'<div class="card empty">인식된 상품이 없습니다. 필요하면 직접 추가해 주세요.</div>'}
${mismatch?`<div class="warning">상품 금액의 합계(${currency(itemsSum)})와 최종 결제금액이 일치하지 않습니다. 할인 여부를 확인하세요.</div>`:''}
<div class="totalrow"><span>총 결제금액</span><span><input type="number" min="1" data-field="total" value="${Number(d.total)||0}">원</span></div>
${d.raw?`<details class="detail-summary"><summary>OCR 원본 텍스트 보기</summary><pre>${escape(d.raw)}</pre></details>`:''}
<label class="checkrow"><input type="checkbox" data-field="confirmed" ${state.confirmed?'checked':''}>영수증의 구매상품과 결제금액을 확인했습니다.</label>
<div class="actions"><button class="btn outline" data-action="go" data-page="${d.id?'ledger':'scan'}">${d.id?'돌아가기':'다시 인식'}</button><button class="btn" data-action="save">${d.id?'변경사항 저장':'가계부에 저장'}</button></div></main>`;}
function more(){return `<main class="page">${title('더보기')}<section class="card"><h2 style="font-size:16px">월 예산</h2><div class="field"><label class="label">예산(원)</label><input id="budget" type="number" min="0" value="${Number(state.budget)}"></div><button class="btn wide" data-action="budget-save">예산 저장</button></section><section class="card"><div class="setting"><div><b>정밀 인식</b><br><small>한국어 원본 + 명암 보정 인식</small></div><input type="checkbox" data-field="detailed" ${state.detailed?'checked':''}></div><div class="setting"><div><b>수동 입력</b><br><small>인식 실패 시 품목 직접 입력</small></div><button class="btn small secondary" data-action="manual">열기</button></div></section><div class="card muted">인식 정보는 앱 내 SQLite에 저장됩니다. 이전 버전의 가계부 내역과 구매상품은 유지되도록 마이그레이션을 포함했습니다.<br><br>ReceiptMate v1.3 · 표의 위치 기반 OCR</div></main>${nav()}`;}
function render(){const fn={home,scan,edit,ledger,products,stats,more}[state.page]||home;$('#app').innerHTML=fn();}
function action(el){const a=el.dataset.action;
 if(a==='go')return show(el.dataset.page);
 if(a==='month-prev'||a==='month-next'){const [y,m]=state.month.split('-').map(Number),d=new Date(y,m-1+(a==='month-prev'?-1:1),1);state.month=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;return render();}
 if(a==='scan-open')return show('scan');
 if(a==='scanner'){show('scan');bridge.openScanner();return;}
 if(a==='camera'){show('scan');bridge.openCamera();return;}
 if(a==='gallery'){show('scan');bridge.openGallery();return;}
 if(a==='manual'){state.draft=draftBlank();state.warnings=[];state.tableDetected=false;state.confirmed=false;return show('edit');}
 if(a==='corners-reset'){state.corners=defaultCorners(state.corrected);return render();}
 if(a==='start-ocr'){if(!quadIsValid(state.corners))return message('네 모서리를 시계 방향으로 설정해 주세요.');state.processing=true;state.progress=10;state.progressMessage='원근 보정 및 OCR 준비';render();return bridge.startOcr(JSON.stringify({corners:state.corners}),state.detailed);}
 if(a==='item-add'){state.draft.items.push({name:'',qty:1,unitPrice:0,price:0,source:'manual',needsReview:false});return render();}
 if(a==='item-remove'){state.draft.items.splice(Number(el.dataset.index),1);return render();}
 if(a==='edit'){const d=state.records.find(r=>Number(r.id)===Number(el.dataset.id));if(!d)return message('내역을 찾지 못했습니다.');state.draft=JSON.parse(JSON.stringify(d));state.warnings=[];state.confirmed=false;state.tableDetected=true;return show('edit');}
 if(a==='filter'){state.filter=el.dataset.value;return render();}
 if(a==='budget-save'){let n=Number($('#budget')?.value);if(!Number.isSafeInteger(n)||n<0||n>1000000000)return message('예산 값을 확인해 주세요.');bridge.setBudget(n);state.budget=n;return message('예산을 저장했습니다.');}
 if(a==='delete'){if(!window.confirm||window.confirm('해당 지출 내역을 삭제할까요?')){if(bridge.deleteRecord(Number(el.dataset.id))){refresh();state.draft=null;show('ledger');message('삭제되었습니다.');}}return;}
 if(a==='save')return save();
}
function save(){const d=state.draft;if(!d)return;d.merchant=String(d.merchant||'').trim();
 if(!d.merchant||d.merchant.length>120)return message('상호명을 확인해 주세요.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||!ReceiptParser.dateOf(d.date))return message('결제일을 확인해 주세요.');
 if(!Number.isSafeInteger(Number(d.total))||Number(d.total)<=0)return message('총 결제금액을 확인해 주세요.');
 if(d.items.length>100||d.items.some(it=>!String(it.name||'').trim()||!Number.isInteger(Number(it.qty))||Number(it.qty)<1||Number(it.qty)>99||!Number.isSafeInteger(Number(it.price))||Number(it.price)<0||Number(it.unitPrice)<0))return message('상품명·수량·금액을 확인해 주세요.');
 if(!state.confirmed)return message('영수증 구매상품과 결제금액을 확인하고 체크해 주세요.');
 try{const result=JSON.parse(bridge.saveRecord(JSON.stringify(d)));if(!result.ok)return message(result.error||'저장에 실패했습니다.');
  state.draft=null;state.warnings=[];state.image='';bridge.clearImage();refresh();show('products');message(`${result.itemCount}개 구매상품을 저장했습니다.`);
 }catch(e){message('가계부 저장에 실패했습니다: '+e.message);}
}
document.addEventListener('click',e=>{const el=e.target.closest('[data-action]');if(el){e.preventDefault();action(el);}});
document.addEventListener('input',e=>{const el=e.target;
 if(el.dataset.item!==undefined&&state.draft){const it=state.draft.items[Number(el.dataset.index)];if(!it)return;it[el.dataset.item]=el.dataset.item==='name'?el.value:Number(el.value);
  if(['qty','unitPrice'].includes(el.dataset.item)&&Number(it.unitPrice)>0){it.price=Number(it.unitPrice)*Number(it.qty);const price=document.querySelector(`[data-index="${el.dataset.index}"][data-item="price"]`);if(price)price.value=it.price;}
  it.needsReview=false;it.notes=[];
 }else if(el.dataset.field==='product-search'){state.productSearch=el.value;}
 else if(el.dataset.field==='confirmed'){state.confirmed=el.checked;}
 else if(el.dataset.field==='detailed'){state.detailed=el.checked;}
 else if(el.dataset.field&&state.draft){state.draft[el.dataset.field]=el.dataset.field==='total'?Number(el.value):el.value;}
});
document.addEventListener('change',e=>{if(e.target.dataset.field==='product-search')render();});
let activeCorner=null;
document.addEventListener('pointerdown',e=>{const h=e.target.closest('[data-corner]');if(!h)return;activeCorner=Number(h.dataset.corner);h.setPointerCapture?.(e.pointerId);e.preventDefault();});
document.addEventListener('pointermove',e=>{if(activeCorner===null)return;const pic=$('#photo');if(!pic)return;const r=pic.getBoundingClientRect();const corners=state.corners.map(x=>({...x}));corners[activeCorner]={x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))};if(!quadIsValid(corners))return;
 state.corners=corners;const poly=$('#poly');if(poly)poly.setAttribute('points',corners.map(x=>`${x.x*100},${x.y*100}`).join(' '));document.querySelectorAll('.handle').forEach((h,i)=>{h.style.left=corners[i].x*100+'%';h.style.top=corners[i].y*100+'%';});e.preventDefault();});
document.addEventListener('pointerup',()=>activeCorner=null);document.addEventListener('pointercancel',()=>activeCorner=null);
const picker=document.createElement('input');picker.type='file';picker.id='browserPhoto';picker.accept='image/*';picker.hidden=true;document.body.appendChild(picker);
picker.addEventListener('change',()=>{const f=picker.files?.[0];if(!f)return;const reader=new FileReader();reader.onload=()=>App.onImageReady(reader.result,false);reader.readAsDataURL(f);});
const App=window.App={
 onError(s){state.processing=false;render();message(s);},
 onCancelled(){message('사진 선택을 취소했습니다.');},
 onImageLoading(){state.processing=true;state.progress=5;state.progressMessage='영수증 이미지를 불러오는 중';show('scan');},
 onImageReady(dataUrl,corrected){state.image=String(dataUrl);state.corrected=Boolean(corrected);state.corners=defaultCorners(state.corrected);state.processing=false;show('scan');},
 onProgress(s,n){state.progressMessage=String(s);state.progress=Number(n)||0;if(state.page==='scan')render();},
 onOcrComplete(result){state.processing=false;const parsed=ReceiptParser.analyzeOcr(result);state.tableDetected=parsed.tableDetected;state.tableHeader=parsed.header;state.warnings=parsed.warnings;
  state.draft={merchant:parsed.merchant,date:parsed.date,total:parsed.total,category:parsed.category,items:parsed.items,raw:parsed.raw};state.confirmed=false;show('edit');},
 back(){if(state.page==='home')message('홈 화면입니다.');else show('home');}
};
refresh();render();
})();
