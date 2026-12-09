(function(){
var $=function(i){return document.getElementById(i)};
var UNITS=["Piece","Tablet","Capsule","Strip","Box","Bottle","Pack","Tube","Vial","Sachet"];
var S={shop:{},bills:[],items:[],view:null,canSearch:false};
function esc(s){return String(s==null?"":s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
function m(n){return "৳"+(Math.round(n*100)/100).toLocaleString("en-BD",{minimumFractionDigits:2,maximumFractionDigits:2})}
function unitOpts(sel){var l=UNITS.slice();if(sel&&l.indexOf(sel)<0)l.push(sel);return l.map(function(u){return "<option"+(u===sel?" selected":"")+">"+esc(u)+"</option>"}).join("")}
$("m-unit").innerHTML=unitOpts("Piece");
try{$("pv").value=localStorage.getItem("pv")||"pos";$("pw2").value=localStorage.getItem("pw2")||"80"}catch(e){}
async function api(u,o){
 var r=await fetch(u,{method:o?o.m:"GET",headers:{"Content-Type":"application/json","X-Requested-With":"billing"},body:o&&o.b?JSON.stringify(o.b):undefined});
 if(r.status===401&&u!=="/api/login"){show("login");throw new Error("Sign in required")}
 var d=await r.json().catch(function(){return{}});
 if(!r.ok)throw new Error(d.error||("Error "+r.status));return d;
}
function show(w){$("login").classList.toggle("hide",w!=="login");$("app").classList.toggle("hide",w!=="app")}
async function boot(){
 try{var d=await api("/api/init");S.shop=d.shop;S.bills=d.bills;S.canSearch=d.search;S.role=d.role;show("app");var ow=d.role==="owner";$("own").classList.toggle("hide",!ow);$("s-save").classList.toggle("hide",!ow);["s-name","s-addr","s-phone","s-foot"].forEach(function(i){$(i).disabled=!ow});if(ow)users();
  $("hname").textContent=S.shop.name||"Medicine Shop Billing";
  $("qnote").textContent=d.search?"Catalogue price is the listed MRP, not your stock. Check it before billing.":"Catalogue search is off (no API key on the server). Use Add manually.";
  render()}catch(e){show("login")}
}
$("lg").onclick=async function(){
 try{await api("/api/login",{m:"POST",b:{username:$("un").value,password:$("pw").value}});$("pw").value="";$("lerr").textContent="";boot()}catch(e){$("lerr").textContent=e.message}
};
$("pw").onkeydown=function(e){if(e.key==="Enter")$("lg").click()};
$("out").onclick=async function(){try{await api("/api/logout",{m:"POST",b:{}})}catch(e){}S.items=[];S.bills=[];S.view=null;show("login")};

/* search */
var tm,seq=0,found=[];
function norm(x){var mk=x.manufacturer;
 var dt=x.price_updated_at||x.price_date||x.price_updated||"";
 return{id:x.id||"",name:x.product_name||x.brand||"",strength:x.strength||"",generic:x.generic_name||"",maker:(mk&&mk.name)||(typeof mk==="string"?mk:""),
  price:typeof x.price==="number"?x.price:null,per:x.price_per||"",
  src:typeof x.price==="number"?("Oushodh MRP"+(dt?" ("+String(dt).slice(0,10)+")":"")):"No catalogue price"};
}
$("q").oninput=function(){
 clearTimeout(tm);var q=this.value.trim(),box=$("res");
 if(q.length<2){box.classList.add("hide");return}
 if(!S.canSearch){box.classList.remove("hide");box.innerHTML="<div class='mut'>Search is off. Use Add manually.</div>";return}
 tm=setTimeout(async function(){
  var my=++seq;
  try{var d=await api("/api/search?q="+encodeURIComponent(q));if(my!==seq)return;
   var arr=Array.isArray(d)?d:(d.items||d.results||d.data||[]);found=arr.map(norm);
   box.classList.remove("hide");
   box.innerHTML=found.length?found.map(function(f,k){return "<div data-k='"+k+"'><b>"+esc(f.name)+"</b><br><small>"+esc(f.generic)+" · "+esc(f.maker)+" · "+(f.price==null?"no price":m(f.price)+(f.per?" / "+esc(f.per):""))+"</small></div>"}).join(""):"<div class='mut'>Not found. Use Add manually below.</div>";
  }catch(e){if(my!==seq)return;box.classList.remove("hide");box.innerHTML="<div class='err'>"+esc(e.message)+" — use Add manually.</div>"}
 },300);
};
$("res").onclick=function(e){
 var d=e.target.closest("[data-k]");if(!d)return;var f=found[+d.dataset.k];
 var ex=S.items.filter(function(i){return i.id&&i.id===f.id})[0];
 if(ex)ex.qty++;else S.items.push({id:f.id,name:f.name,strength:"",generic:f.generic,maker:f.maker,unit:f.per||"Piece",per:f.per,qty:1,price:f.price,src:f.src});
 $("res").classList.add("hide");$("q").value="";$("q").focus();S.view=null;renderLines();
};
$("m-add").onclick=function(){
 var n=$("m-name").value.trim();if(!n){$("m-err").textContent="Enter the product name.";return}
 $("m-err").textContent="";
 S.items.push({id:"",name:n,strength:$("m-str").value.trim(),generic:$("m-gen").value.trim(),maker:$("m-mk").value.trim(),unit:$("m-unit").value,per:"",qty:1,price:null,src:"Manual entry"});
 ["m-name","m-str","m-gen","m-mk"].forEach(function(i){$(i).value=""});S.view=null;renderLines();
};

/* bill */
function calc(){
 var sub=S.items.reduce(function(a,i){return a+i.qty*(i.price||0)},0),d=parseFloat($("disc").value)||0;
 var disc=$("dtype").value==="pct"?sub*Math.min(d,100)/100:Math.min(d,sub),total=Math.max(sub-disc,0),pv=$("paid").value;
 var paid=pv===""?total:(parseFloat(pv)||0);
 return{sub:sub,disc:disc,total:total,paid:paid,due:Math.max(total-paid,0),change:Math.max(paid-total,0)};
}
function totals(){
 var c=calc();
 $("tot").innerHTML="<span>Subtotal</span><span>"+m(c.sub)+"</span><span>Discount</span><span>− "+m(c.disc)+"</span><span><b>Total</b></span><b>"+m(c.total)+"</b><span>Paid</span><span>"+m(c.paid)+"</span>"+(c.due>0?"<span>Due</span><span>"+m(c.due)+"</span>":"")+(c.change>0?"<span>Change</span><span>"+m(c.change)+"</span>":"");
 $("bn").textContent=S.items.length+" item"+(S.items.length===1?"":"s");$("bt").textContent=m(c.total);
 S.items.forEach(function(i,k){var e=$("lt"+k);if(e)e.textContent=m(i.qty*(i.price||0))});
 if(!S.view)receipt();
}
function renderLines(){
 $("empty").classList.toggle("hide",S.items.length>0);
 $("lines").innerHTML=S.items.map(function(i,k){
  var warn=i.per&&i.per!==i.unit?"<div class='err'>⚠ MRP is per "+esc(i.per)+" — adjust price for "+esc(i.unit)+"</div>":"";
  return "<div class='ln"+(i.price==null?" miss":"")+"'><div style='display:flex;justify-content:space-between;gap:8px'><div><b>"+esc(i.name)+"</b> "+esc(i.strength)+"<br><span class='mut'>"+esc(i.generic)+(i.maker?" · "+esc(i.maker):"")+" · "+esc(i.src)+"</span></div><button class='x' data-d='"+k+"'>✕</button></div>"+warn+
  "<div class='g'><div><label>Qty</label><input type='number' min='1' step='1' value='"+i.qty+"' data-q='"+k+"' inputmode='numeric'></div>"+
  "<div><label>Unit</label><select data-u='"+k+"'>"+unitOpts(i.unit)+"</select></div>"+
  "<div><label>Price ৳"+(i.price==null?" (required)":"")+"</label><input type='number' min='0' step='0.01' value='"+(i.price==null?"":i.price)+"' data-p='"+k+"' inputmode='decimal'></div>"+
  "<div class='n'><label>Total</label><b id='lt"+k+"'></b></div></div></div>";
 }).join("");
 totals();
}
$("lines").oninput=function(e){var t=e.target,k;
 if((k=t.dataset.q)!=null)S.items[+k].qty=Math.max(1,parseInt(t.value,10)||1);
 else if((k=t.dataset.p)!=null){var v=parseFloat(t.value);S.items[+k].price=isNaN(v)?null:Math.max(v,0);S.items[+k].src=S.items[+k].src.indexOf("Oushodh")===0?S.items[+k].src:S.items[+k].src;t.closest(".ln").classList.toggle("miss",isNaN(v))}
 S.view=null;totals();
};
$("lines").onchange=function(e){var k=e.target.dataset.u;if(k!=null){S.items[+k].unit=e.target.value;renderLines()}};
$("lines").onclick=function(e){var k=e.target.dataset.d;if(k!=null){S.items.splice(+k,1);S.view=null;renderLines()}};
["disc","dtype","paid","pay","cust","phone"].forEach(function(i){$(i).oninput=function(){S.view=null;totals()}});
function reset(){S.items=[];$("disc").value=0;$("paid").value="";$("cust").value="";$("phone").value="";S.view=null;renderLines()}
$("clear").onclick=reset;
async function saveBill(){
 $("serr").textContent="";
 if(!S.items.length){$("serr").textContent="Add at least one item.";return}
 var bad=S.items.filter(function(i){return i.price==null});
 if(bad.length){$("serr").textContent="Enter a price for: "+bad.map(function(i){return i.name}).join(", ");return}
 try{var b=await api("/api/bills",{m:"POST",b:{items:S.items,dtype:$("dtype").value,dval:$("disc").value,paid:$("paid").value,pay:$("pay").value,cust:$("cust").value,phone:$("phone").value}});
  S.bills.push(b);reset();S.view=b;receipt();$("serr").textContent="Saved as "+b.no+".";$("serr").style.color="var(--ac)";setTimeout(function(){$("serr").style.color=""},3000);
 }catch(e){$("serr").textContent=e.message}
}
$("save").onclick=saveBill;$("save2").onclick=saveBill;

/* receipts */
function iname(i){var n=i.name;if(i.strength&&n.indexOf(i.strength)<0)n+=" "+i.strength;return n}
function html(b,mode){
 var sh=b.shop||S.shop,dt=new Date(b.at),W=$("pw2").value;
 var head="<h3>"+esc(sh.name)+"</h3><div class='c'>"+esc(sh.addr)+(sh.phone?"<br>Tel: "+esc(sh.phone):"")+"</div>";
 var tot="<tr><td>Subtotal</td><td class='n'>"+m(b.sub)+"</td></tr>"+(b.disc>0?"<tr><td>Discount</td><td class='n'>− "+m(b.disc)+"</td></tr>":"")+
  "<tr><td><b>TOTAL</b></td><td class='n'><b>"+m(b.total)+"</b></td></tr><tr><td>Paid"+(b.pay?" ("+esc(b.pay)+")":"")+"</td><td class='n'>"+m(b.paid)+"</td></tr>"+
  (b.due>0?"<tr><td>Due</td><td class='n'>"+m(b.due)+"</td></tr>":"")+(b.change>0?"<tr><td>Change</td><td class='n'>"+m(b.change)+"</td></tr>":"");
 var foot=sh.foot?"<div class='c'>"+esc(sh.foot)+"</div>":"";
 var who=(b.cust?"Customer: "+esc(b.cust):"")+(b.phone?" · "+esc(b.phone):"");
 if(mode==="a4"){
  var rows=b.items.map(function(i,k){return "<tr><td>"+(k+1)+"</td><td><b>"+esc(iname(i))+"</b><br>"+esc(i.generic)+(i.maker?" · "+esc(i.maker):"")+"</td><td>"+esc(i.unit)+"</td><td class='n'>"+i.qty+"</td><td class='n'>"+m(i.price)+"</td><td class='n'>"+m(i.qty*i.price)+"</td></tr>"}).join("");
  return "<div class='rc a4'>"+head+"<hr><table><tr><td><b>Receipt "+esc(b.no)+"</b></td><td class='n'>"+dt.toLocaleString("en-GB")+"</td></tr></table>"+(who?"<div>"+who+"</div>":"")+"<br>"+
   "<table class='it'><tr><th>#</th><th>Item</th><th>Unit</th><th class='n'>Qty</th><th class='n'>Price</th><th class='n'>Total</th></tr>"+(rows||"<tr><td colspan='6'>No items</td></tr>")+"</table><br>"+
   "<table style='width:260px;margin-left:auto'>"+tot+"</table><hr>"+foot+"</div>";
 }
 var r=b.items.map(function(i){return "<tr><td colspan='2'>"+esc(iname(i))+"</td></tr><tr><td>"+i.qty+" "+esc(i.unit)+" × "+(Math.round(i.price*100)/100)+"</td><td class='n'>"+(Math.round(i.qty*i.price*100)/100).toFixed(2)+"</td></tr>"}).join("");
 return "<div class='rc' style='width:"+(W==="58"?"54":"76")+"mm;max-width:100%;margin:0 auto'>"+head+"<hr>No: "+esc(b.no)+"<br>"+dt.toLocaleString("en-GB")+(who?"<br>"+who:"")+"<hr>"+(r?"<table>"+r+"</table>":"<div class='c'>No items</div>")+"<hr><table>"+tot+"</table><hr>"+foot+"</div>";
}
function cur(){
 if(S.view)return S.view;var c=calc();
 return{no:"(draft)",at:new Date().toISOString(),cust:$("cust").value,phone:$("phone").value,pay:$("pay").value,items:S.items.map(function(i){return Object.assign({},i,{price:i.price||0})}),sub:c.sub,disc:c.disc,total:c.total,paid:c.paid,due:c.due,change:c.change,shop:S.shop};
}
function receipt(){var b=cur();$("rtitle").textContent=S.view?"Receipt "+b.no:"Receipt preview";$("receipt").innerHTML=html(b,$("pv").value)}
$("pv").onchange=$("pw2").onchange=function(){try{localStorage.setItem("pv",$("pv").value);localStorage.setItem("pw2",$("pw2").value)}catch(e){}receipt()};
function doPrint(mode){
 var b=cur();if(!b.items.length){$("serr").textContent="Nothing to print yet.";return}
 $("ps").textContent=mode==="a4"?"@page{size:A4;margin:12mm}":"@page{size:"+($("pw2").value==="58"?"58":"80")+"mm auto;margin:2mm}";
 $("pr").innerHTML=html(b,mode);setTimeout(function(){window.print()},60);
}
$("p-pos").onclick=function(){doPrint("pos")};$("p-a4").onclick=function(){doPrint("a4")};

/* tabs, saved, shop */
function tab(t){
 ["bill","saved","shop"].forEach(function(x){$("v-"+x).classList.toggle("hide",x!==t);$("t-"+x).classList.toggle("on",x===t)});
 if(t==="saved")saved();
 if(t==="shop"){var s=S.shop;$("s-name").value=s.name||"";$("s-addr").value=s.addr||"";$("s-phone").value=s.phone||"";$("s-foot").value=s.foot||""}
 document.querySelector(".bar").style.visibility=t==="bill"?"visible":"hidden";
}
["bill","saved","shop"].forEach(function(t){$("t-"+t).onclick=function(){if(t==="bill")S.view=null;tab(t);if(t==="bill")receipt()}});
function saved(){
 var f=$("bq").value.toLowerCase();
 $("blist").innerHTML=S.bills.slice().reverse().filter(function(b){return !f||(b.no+" "+b.cust+" "+b.phone).toLowerCase().indexOf(f)>-1}).map(function(b){
  return "<tr style='cursor:pointer' data-b='"+esc(b.no)+"'><td>"+esc(b.no)+"</td><td>"+new Date(b.at).toLocaleDateString("en-GB")+"</td><td>"+esc(b.cust||"—")+"</td><td class='n'>"+m(b.total)+"</td></tr>"}).join("")||"<tr><td colspan='4' class='note'>No saved bills.</td></tr>";
}
$("bq").oninput=saved;
$("blist").onclick=function(e){var r=e.target.closest("[data-b]");if(!r)return;S.view=S.bills.filter(function(b){return b.no===r.dataset.b})[0];receipt();window.scrollTo(0,document.body.scrollHeight>900&&window.innerWidth<860?document.body.scrollHeight:0)};
$("s-save").onclick=async function(){
 try{S.shop=await api("/api/shop",{m:"PUT",b:{name:$("s-name").value,addr:$("s-addr").value,phone:$("s-phone").value,foot:$("s-foot").value}});$("hname").textContent=S.shop.name||"Medicine Shop Billing";$("s-ok").textContent="Saved.";receipt()}catch(e){$("s-ok").textContent=e.message}
};
async function users(){
 try{var d=await api("/api/users");$("ulist").innerHTML=d.users.map(function(u){return "<div style='display:flex;justify-content:space-between;align-items:center;padding:4px 0'><span>"+esc(u.name)+(u.active?"":" <span class='err'>(disabled)</span>")+"</span><button data-tg='"+esc(u.name)+"' data-on='"+(u.active?0:1)+"'>"+(u.active?"Disable":"Enable")+"</button></div>"}).join("")||"<p class='note'>No staff accounts yet.</p>"}catch(e){}
}
$("ulist").onclick=async function(e){var n=e.target.dataset.tg;if(!n)return;try{await api("/api/users/toggle",{m:"POST",b:{name:n,active:e.target.dataset.on==="1"}});users()}catch(x){$("u-err").textContent=x.message}};
$("u-add").onclick=async function(){try{await api("/api/users",{m:"POST",b:{name:$("u-n").value,password:$("u-p").value}});$("u-n").value="";$("u-p").value="";$("u-err").textContent="";users()}catch(e){$("u-err").textContent=e.message}};
$("bk").onclick=async function(){try{var d=await api("/api/export");var a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(d,null,1)],{type:"application/json"}));a.download="bills-backup-"+new Date().toISOString().slice(0,10)+".json";a.click()}catch(e){$("u-err").textContent=e.message}};
function render(){renderLines();tab("bill")}
boot();
})();
