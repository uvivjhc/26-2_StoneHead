// Synthetic ML Kit element boxes (NOT real OCR output) used by several tests.
// `typos` lets a test inject OCR mistakes per pass.
function receipt({typos={},header=['상품명','단가','수량','금액'],shiftY=0,confidence=0.9}={}){
 const xs={name:40,unitPrice:224,qty:315,amount:395};const data=[];
 const cell=(text,role,y,c=confidence)=>data.push({text:typos[text]??text,x:xs[role],y:y+shiftY,w:role==='name'?88:44,h:22,angle:0,confidence:c});
 cell('CU 관악점','name',20);cell('2026-11-20','name',51);
 ['name','unitPrice','qty','amount'].forEach((r,i)=>cell(header[i],r,130));
 cell('삼각김밥','name',169);cell('1,700','unitPrice',169);cell('2','qty',169);cell('3,400','amount',169);
 cell('바나나우유','name',203);cell('1,800','unitPrice',203);cell('1','qty',203);cell('1,800','amount',203);
 cell('합계','name',250);cell('5,200','amount',250);
 return data;
}
const TEXT='CU 관악점\n2026-11-20\n상품명 단가 수량 금액\n삼각김밥 1,700 2 3,400\n바나나우유 1,800 1 1,800\n합계 5,200';
module.exports={receipt,TEXT};
