"use strict";
const $=s=>document.querySelector(s);
const LS="portfolio-holdings-v1", LS_THEME="portfolio-theme", LS_BENCH="portfolio-bench";
const COLORS=["#2dd4bf","#f59e0b","#60a5fa","#f472b6","#a78bfa","#34d399","#f87171","#facc15"];
let INDEX=[], DATA={}, FX=null, holdings=[], range="1y", benchSel=new Set(JSON.parse(localStorage.getItem(LS_BENCH)||'["^GSPC","TA35.TA"]'));
let editIdx=-1, chartGeom=null;

const DEMO=[
 {symbol:"AAPL",name:"Apple",exchange:"US",currency:"USD",qty:20,buyPrice:180,date:"2024-01-15",demo:true},
 {symbol:"NVDA",name:"NVIDIA",exchange:"US",currency:"USD",qty:60,buyPrice:50,date:"2024-02-01",demo:true},
 {symbol:"TEVA.TA",name:"טבע",exchange:"IL",currency:"ILS",qty:300,buyPrice:55,date:"2024-03-03",demo:true},
 {symbol:"LUMI.TA",name:"בנק לאומי",exchange:"IL",currency:"ILS",qty:400,buyPrice:32,date:"2024-03-03",demo:true}];

function save(){localStorage.setItem(LS,JSON.stringify(holdings));}
function load(){try{const h=JSON.parse(localStorage.getItem(LS));if(Array.isArray(h))return h;}catch(e){}return null;}
function fmt(n,d=0){return n==null||!isFinite(n)?"—":n.toLocaleString("he-IL",{minimumFractionDigits:d,maximumFractionDigits:d});}
function pct(n){return (n>=0?"+":"")+fmt(n,1)+"%";}
function cls(n){return n>=0?"up":"down";}
function fileOf(sym){const e=INDEX.find(x=>x.symbol===sym);return e?e.file:sym.replace("^","_").replace("=","_")+".json";}

async function loadData(){
  INDEX=(await (await fetch("data/index.json")).json()).symbols;
  const need=new Set([...holdings.map(h=>h.symbol),...benchSel,"USDILS=X"]);
  await Promise.all([...need].map(async s=>{
    if(DATA[s]||!INDEX.find(x=>x.symbol===s))return;
    try{DATA[s]=await (await fetch("data/"+fileOf(s))).json();}catch(e){}
  }));
  FX=DATA["USDILS=X"];
}
// price on/before date (binary search), points=[[date,val],...]
function priceAt(sym,date){
  const p=DATA[sym]?.points;if(!p||!p.length)return null;
  let lo=0,hi=p.length-1,ans=null;
  while(lo<=hi){const m=(lo+hi)>>1;if(p[m][0]<=date){ans=p[m][1];lo=m+1;}else hi=m-1;}
  return ans;
}
function fxAt(date){return priceAt("USDILS=X",date)||3.6;}
function toILS(sym,price,date){const c=DATA[sym]?.currency;return c==="USD"?price*fxAt(date):price;}
function lastPrice(sym){return DATA[sym]?.last??null;}
function lastDate(){return INDEX.reduce((a,e)=>e.to>a?e.to:a,"");}

function rangeStart(){
  const end=lastDate(),d=new Date(end+"T00:00:00");
  const sub=(m)=>{const x=new Date(d);x.setMonth(x.getMonth()-m);return x.toISOString().slice(0,10);};
  switch(range){
    case "1m":return sub(1);case "3m":return sub(3);case "6m":return sub(6);
    case "ytd":return end.slice(0,4)+"-01-01";
    case "1y":return sub(12);case "3y":return sub(36);case "5y":return sub(60);
    case "custom":return $("#fromDate").value||sub(12);
    default:return "1900-01-01";
  }
}
function rangeEnd(){return range==="custom"&&$("#toDate").value?$("#toDate").value:lastDate();}

// daily dates union from benchmarks+holdings within range (sampled to <=600)
function timeline(start,end){
  const set=new Set();
  [...holdings.map(h=>h.symbol),...benchSel].forEach(s=>DATA[s]?.points.forEach(p=>{if(p[0]>=start&&p[0]<=end)set.add(p[0]);}));
  let dates=[...set].sort();
  if(dates.length>700){const step=Math.ceil(dates.length/700);dates=dates.filter((_,i)=>i%step===0||i===dates.length-1);}
  return dates;
}
// weighted portfolio value in ILS on date; holding enters at its buy date
function portfolioValue(date){
  let v=0,any=false;
  for(const h of holdings){
    if(date<h.date)continue;
    const p=priceAt(h.symbol,date);if(p==null)continue;
    v+=h.qty*toILS(h.symbol,p,date);any=true;
  }
  return any?v:null;
}
function series(){
  const start=rangeStart(),end=rangeEnd(),dates=timeline(start,end);
  if(!dates.length)return{dates:[],lines:[]};
  const lines=[];
  // portfolio: chain-linked daily return (handles entries without jumps)
  const vals=dates.map(portfolioValue);
  let idx=100,prev=null;const port=[];
  dates.forEach((d,i)=>{
    const v=vals[i];
    if(v==null){port.push(null);return;}
    if(prev!=null&&prev.v>0){
      // return of holdings active at prev date, valued today vs prev
      let cur=0,base=0;
      for(const h of holdings){
        if(prev.d<h.date)continue;
        const p0=priceAt(h.symbol,prev.d),p1=priceAt(h.symbol,d);
        if(p0==null||p1==null)continue;
        base+=h.qty*toILS(h.symbol,p0,prev.d);cur+=h.qty*toILS(h.symbol,p1,d);
      }
      if(base>0)idx*=cur/base;
    }
    port.push(idx);prev={d,v};
  });
  lines.push({name:"התיק שלי",color:COLORS[0],data:port,width:2.6});
  let ci=1;
  for(const sym of benchSel){
    if(!DATA[sym])continue;
    const raw=dates.map(d=>{const p=priceAt(sym,d);return p==null?null:toILS(sym,p,d);});
    const first=raw.find(v=>v!=null);
    const name=INDEX.find(x=>x.symbol===sym)?.name||sym;
    lines.push({name,color:COLORS[ci++%COLORS.length],data:raw.map(v=>v==null||!first?null:v/first*100),width:1.6});
  }
  return{dates,lines};
}

function draw(){
  const{dates,lines}=series();
  const cv=$("#chart"),dpr=devicePixelRatio||1,W=cv.clientWidth,H=cv.clientHeight;
  cv.width=W*dpr;cv.height=H*dpr;
  const ctx=cv.getContext("2d");ctx.scale(dpr,dpr);
  const dark=!document.body.classList.contains("light");
  const pad={l:8,r:46,t:12,b:24},iw=W-pad.l-pad.r,ih=H-pad.t-pad.b;
  let mn=Infinity,mx=-Infinity;
  lines.forEach(l=>l.data.forEach(v=>{if(v!=null){mn=Math.min(mn,v);mx=Math.max(mx,v);}}));
  if(!isFinite(mn)){ctx.fillStyle=dark?"#93a4bb":"#5b6b82";ctx.fillText("אין נתונים לטווח",20,40);$("#legend").innerHTML="";return;}
  const span=(mx-mn)||1;mn-=span*.06;mx+=span*.06;
  const X=i=>pad.l+iw*(dates.length<2?0:i/(dates.length-1));
  const Y=v=>pad.t+ih*(1-(v-mn)/(mx-mn));
  ctx.font="11px system-ui";ctx.textAlign="left";
  for(let g=0;g<=4;g++){
    const v=mn+(mx-mn)*g/4,y=Y(v);
    ctx.strokeStyle=dark?"#24314a":"#dde4ee";ctx.beginPath();ctx.moveTo(pad.l,y);ctx.lineTo(pad.l+iw,y);ctx.stroke();
    ctx.fillStyle=dark?"#93a4bb":"#5b6b82";ctx.fillText(fmt(v),pad.l+iw+5,y+4);
  }
  // 100 baseline
  if(mn<100&&mx>100){ctx.strokeStyle=dark?"#3b4c6e":"#b9c6da";ctx.setLineDash([4,4]);ctx.beginPath();ctx.moveTo(pad.l,Y(100));ctx.lineTo(pad.l+iw,Y(100));ctx.stroke();ctx.setLineDash([]);}
  ctx.fillStyle=dark?"#93a4bb":"#5b6b82";ctx.textAlign="center";
  const ticks=Math.min(5,dates.length);
  for(let t=0;t<ticks;t++){const i=Math.round(t*(dates.length-1)/Math.max(1,ticks-1));ctx.fillText(dates[i].slice(0,7),X(i),H-6);}
  for(const l of lines){
    ctx.strokeStyle=l.color;ctx.lineWidth=l.width;ctx.beginPath();let started=false;
    l.data.forEach((v,i)=>{if(v==null){started=false;return;}started?ctx.lineTo(X(i),Y(v)):ctx.moveTo(X(i),Y(v));started=true;});
    ctx.stroke();
  }
  chartGeom={dates,lines,X,pad,iw};
  $("#legend").innerHTML=lines.map(l=>{
    const vals=l.data.filter(v=>v!=null),ret=vals.length?vals[vals.length-1]-100:0;
    return `<span><i style="background:${l.color}"></i>${l.name} <b class="${cls(ret)}">${pct(ret)}</b></span>`;
  }).join("");
}

function summary(){
  const end=lastDate();let value=0,cost=0;
  for(const h of holdings){
    const p=lastPrice(h.symbol);if(p==null)continue;
    value+=h.qty*toILS(h.symbol,p,end);
    cost+=h.qty*(h.currency==="USD"?h.buyPrice*fxAt(h.date):h.buyPrice);
  }
  const pl=value-cost,plp=cost?pl/cost*100:0;
  $("#summary").innerHTML=`
    <div class="stat"><span>שווי תיק</span><b>₪${fmt(value)}</b></div>
    <div class="stat"><span>עלות (בש״ח ביום הקנייה)</span><b>₪${fmt(cost)}</b></div>
    <div class="stat"><span>רווח/הפסד</span><b class="${cls(pl)}">${pl>=0?"+":"−"}₪${fmt(Math.abs(pl))} (${pct(plp)})</b></div>`;
  const upd=INDEX[0]?lastDate():"";
  $("#dataMeta").textContent=`נתונים עד ${upd} · דולר/שקל ${fmt(fxAt(end),3)} · ${holdings.length} החזקות`;
}

function table(){
  const end=lastDate();
  $("#demoBanner").hidden=!holdings.some(h=>h.demo);
  $("#holdingsTable tbody").innerHTML=holdings.map((h,i)=>{
    const p=lastPrice(h.symbol),cur=p==null?null:h.currency;
    const val=p==null?null:h.qty*toILS(h.symbol,p,end);
    const cost=h.qty*(h.currency==="USD"?h.buyPrice*fxAt(h.date):h.buyPrice);
    const pl=val==null?null:val-cost,plp=val==null||!cost?null:pl/cost*100;
    const sign=h.currency==="USD"?"$":"₪";
    return `<tr><td><b>${h.symbol}</b><small>${h.name||""} · ${h.exchange==="IL"?"ישראל":"ארה״ב"} · מ־${h.date}</small></td>
    <td>${fmt(h.qty,2)}</td><td>${sign}${fmt(h.buyPrice,2)}</td>
    <td>${p==null?"אין נתונים":sign+fmt(p,2)}</td><td>${val==null?"—":"₪"+fmt(val)}</td>
    <td class="${pl==null?"":cls(pl)}">${pl==null?"—":(pl>=0?"+":"−")+"₪"+fmt(Math.abs(pl))+"<small>"+pct(plp)+"</small>"}</td>
    <td><button class="rowbtn" data-edit="${i}" title="ערוך">✏️</button><button class="rowbtn" data-del="${i}" title="מחק">🗑️</button></td></tr>`;
  }).join("")||`<tr><td colspan="7">אין החזקות. הוסף מניה עם הכפתור למעלה.</td></tr>`;
  document.querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>openEdit(+b.dataset.edit));
  document.querySelectorAll("[data-del]").forEach(b=>b.onclick=async()=>{
    if(confirm("למחוק את "+holdings[+b.dataset.del].symbol+"?")){holdings.splice(+b.dataset.del,1);save();await refresh();}
  });
  allocation();
}
function allocation(){
  const end=lastDate(),groups={מניה:{},מדינה:{},מטבע:{}};
  let total=0;
  holdings.forEach((h,i)=>{
    const p=lastPrice(h.symbol);if(p==null)return;
    const v=h.qty*toILS(h.symbol,p,end);total+=v;
    groups["מניה"][h.symbol]=(groups["מניה"][h.symbol]||0)+v;
    groups["מדינה"][h.exchange==="IL"?"ישראל":"ארה״ב"]=(groups["מדינה"][h.exchange==="IL"?"ישראל":"ארה״ב"]||0)+v;
    groups["מטבע"][h.currency]=(groups["מטבע"][h.currency]||0)+v;
  });
  $("#alloc").innerHTML=Object.entries(groups).map(([title,g])=>`<div><h3>הקצאה לפי ${title}</h3>${
    Object.entries(g).sort((a,b)=>b[1]-a[1]).map(([k,v],i)=>
    `<div class="bar"><span style="min-width:64px">${k}</span><span class="track"><span class="fill" style="display:block;width:${total?v/total*100:0}%;background:${COLORS[i%COLORS.length]}"></span></span><span>${fmt(total?v/total*100:0,1)}%</span></div>`).join("")
  }</div>`).join("");
}

function benchBox(){
  const idx=INDEX.filter(e=>e.type==="index");
  $("#benchBox").innerHTML="<span style='align-self:center;color:var(--muted);font-size:.88rem'>מדדים להשוואה:</span>"+
    idx.map(e=>`<label><input type="checkbox" value="${e.symbol}" ${benchSel.has(e.symbol)?"checked":""}> ${e.name}</label>`).join("");
  document.querySelectorAll("#benchBox input").forEach(c=>c.onchange=async()=>{
    c.checked?benchSel.add(c.value):benchSel.delete(c.value);
    localStorage.setItem(LS_BENCH,JSON.stringify([...benchSel]));
    await loadData();draw();
  });
  $("#watchlist").innerHTML=INDEX.map(e=>`<span>${e.symbol} · ${e.name}</span>`).join("");
  $("#symbolList").innerHTML=INDEX.filter(e=>e.type==="stock").map(e=>`<option value="${e.symbol}">${e.name}</option>`).join("");
}

function openEdit(i=-1){
  editIdx=i;const h=i>=0?holdings[i]:null;
  $("#editTitle").textContent=h?"עריכת מניה":"הוספת מניה";
  $("#fSymbol").value=h?.symbol||"";$("#fName").value=h?.name||"";
  $("#fExchange").value=h?.exchange||"US";$("#fCurrency").value=h?.currency||"USD";
  $("#fQty").value=h?.qty||"";$("#fBuy").value=h?.buyPrice||"";
  $("#fDate").value=h?.date||new Date().toISOString().slice(0,10);
  $("#fWarn").hidden=true;$("#editDialog").showModal();
}
$("#fSymbol").addEventListener("change",()=>{
  const s=$("#fSymbol").value.trim().toUpperCase(),e=INDEX.find(x=>x.symbol===s);
  if(e){$("#fName").value=e.name;$("#fExchange").value=e.exchange==="IL"?"IL":"US";$("#fCurrency").value=e.currency;$("#fWarn").hidden=true;}
  else if(s){const w=$("#fWarn");w.hidden=false;w.textContent="⚠️ הסמל לא ברשימת המעקב עדיין — הוסף אותו ל־symbols.json במאגר, הנתונים יגיעו בריצת ה־Actions הבאה. ההחזקה תישמר בכל מקרה.";}
});
$("#addBtn").onclick=()=>openEdit();
$("#cancelBtn").onclick=()=>$("#editDialog").close();
$("#editForm").addEventListener("submit",async e=>{
  const h={symbol:$("#fSymbol").value.trim().toUpperCase(),name:$("#fName").value.trim(),
    exchange:$("#fExchange").value,currency:$("#fCurrency").value,
    qty:+$("#fQty").value,buyPrice:+$("#fBuy").value,date:$("#fDate").value};
  if(editIdx>=0)holdings[editIdx]=h;else holdings.push(h);
  save();await refresh();
});
$("#clearDemo").onclick=async()=>{holdings=holdings.filter(h=>!h.demo);save();await refresh();};
$("#ranges").addEventListener("click",e=>{
  const b=e.target.closest("button");if(!b)return;
  range=b.dataset.r;
  document.querySelectorAll("#ranges button").forEach(x=>x.classList.toggle("on",x===b));
  $("#customRange").hidden=range!=="custom";draw();
});
["fromDate","toDate"].forEach(id=>$("#"+id).addEventListener("change",draw));

// tooltip (touch + mouse)
function onMove(ev){
  if(!chartGeom)return;
  const cv=$("#chart"),r=cv.getBoundingClientRect();
  const x=(ev.touches?ev.touches[0].clientX:ev.clientX)-r.left;
  const{dates,lines,pad,iw}=chartGeom;
  let i=Math.round((x-pad.l)/iw*(dates.length-1));i=Math.max(0,Math.min(dates.length-1,i));
  const tip=$("#tooltip");
  tip.innerHTML=`<b>${dates[i]}</b>`+lines.map(l=>{
    const v=l.data[i];return v==null?"":`<div><span style="color:${l.color}">●</span> ${l.name}: ${fmt(v,1)} (${pct(v-100)})</div>`;
  }).join("");
  tip.hidden=false;
  tip.style.left=Math.min(r.width-170,Math.max(0,x+10))+"px";tip.style.top="14px";
  draw();
  const ctx=cv.getContext("2d"),dpr=devicePixelRatio||1;
  ctx.save();ctx.scale(dpr,dpr);ctx.strokeStyle="rgba(150,170,200,.6)";
  ctx.beginPath();ctx.moveTo(chartGeom.X(i),8);ctx.lineTo(chartGeom.X(i),cv.clientHeight-24);ctx.stroke();ctx.restore();
}
$("#chart").addEventListener("mousemove",onMove);
$("#chart").addEventListener("touchmove",onMove,{passive:true});
$("#chart").addEventListener("mouseleave",()=>{$("#tooltip").hidden=true;draw();});
addEventListener("resize",draw);

$("#exportBtn").onclick=()=>{
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([JSON.stringify({holdings},null,1)],{type:"application/json"}));
  a.download="portfolio-holdings.json";a.click();
};
$("#importFile").addEventListener("change",async e=>{
  try{const d=JSON.parse(await e.target.files[0].text());
    const h=Array.isArray(d)?d:d.holdings;
    if(!Array.isArray(h))throw 0;
    holdings=h;save();await refresh();alert("יובאו "+h.length+" החזקות");
  }catch(_){alert("קובץ לא תקין");}
});
function applyTheme(){const light=localStorage.getItem(LS_THEME)==="light";document.body.classList.toggle("light",light);$("#themeBtn").textContent=light?"☀️":"🌙";}
$("#themeBtn").onclick=()=>{localStorage.setItem(LS_THEME,document.body.classList.contains("light")?"dark":"light");applyTheme();draw();};

async function refresh(){await loadData();benchBox();summary();table();draw();}
(async()=>{
  applyTheme();
  holdings=load()??structuredClone(DEMO);
  if(!load())save();
  try{await refresh();}
  catch(e){$("#dataMeta").textContent="שגיאה בטעינת נתונים: "+e.message;}
  if("serviceWorker"in navigator)navigator.serviceWorker.register("sw.js").catch(()=>{});
})();
