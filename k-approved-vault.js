(() => {
"use strict";
const app=document.getElementById("app"),panel=document.getElementById("project-k-workspace");
if(!app||!panel||document.getElementById("k-approved-private-vault"))return;
const el=(tag,txt)=>{const x=document.createElement(tag);if(txt!==undefined)x.textContent=txt;return x;};
const root=el("section");root.id="k-approved-private-vault";root.className="panel";
root.append(el("h3","K — утверждённые кадры (защищённый раздел)"));
const form=el("form"),input=el("input"),unlock=el("button","Открыть кадры"),lock=el("button","Закрыть кадры"),status=el("p","Закрыто"),body=el("div");
input.type="password";input.autocomplete="off";input.placeholder="Отдельный ключ K";input.required=true;
unlock.type="submit";lock.type="button";lock.hidden=true;form.append(input,unlock);root.append(form,lock,status,body);panel.prepend(root);
let key=null,generation=0,controller=null;const urls=new Set();
function active(){return !panel.hidden && app.dataset.activeProject==="K"&&!app.classList.contains("hidden");}
function reset(){generation++;controller?.abort();controller=null;key=null;body.replaceChildren();for(const url of urls)URL.revokeObjectURL(url);urls.clear();input.value="";input.disabled=false;unlock.disabled=false;form.hidden=false;lock.hidden=true;status.textContent="Закрыто";}
function b64(s){if(typeof s!=="string"||!/^[A-Za-z0-9_-]+$/.test(s)||s.length%4===1)throw Error("bad encoding");return Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));}
const valid=name=>typeof name==="string"&&/^(?:manifest|frame-[0-9a-f]{32})\.enc\.json$/.test(name);
async function read(name,k,signal){
 if(!valid(name))throw Error("path");
 const res=await fetch("./k-approved-vault-v1/"+name,{cache:"no-store",credentials:"omit",signal,redirect:"error"});
 if(!res.ok)throw Error("fetch");
 const x=await res.json();if(x.v!==1)throw Error("version");const iv=b64(x.iv),data=b64(x.data);if(iv.length!==12||data.length<16)throw Error("envelope");
 return new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv,additionalData:new TextEncoder().encode("raptor-m:K-approved:v1:"+name),tagLength:128},k,data));
}
function render(m,k,g){
 if(m.v!==1||!Array.isArray(m.frames)||m.frames.length>203)throw Error("manifest");
 for(const f of m.frames){
  if(typeof f.title!=="string"||!["approved_user","approved_reuse"].includes(f.status)||!valid(f.filename)||f.filename==="manifest.enc.json"||!["image/png","image/jpeg"].includes(f.mime))throw Error("frame");
  const card=el("article"),load=el("button","Показать кадр");load.type="button";card.append(el("h4",f.title),el("p",f.status),load);body.append(card);
  load.onclick=async()=>{if(g!==generation||!active()||key!==k)return;load.disabled=true;try{
    const b=await read(f.filename,k,controller.signal);if(g!==generation||!active()||key!==k)return;
    const url=URL.createObjectURL(new Blob([b],{type:f.mime}));b.fill(0);urls.add(url);
    const img=el("img");img.alt=f.title;img.style.maxWidth="100%";img.src=url;load.replaceWith(img);
   }catch{if(g===generation&&active()){load.disabled=false;load.textContent="Ошибка загрузки; повторить";}}};
 }
 status.textContent="Утверждено: "+m.frames.length+" / 203";
}
form.onsubmit=async e=>{e.preventDefault();if(!active()||unlock.disabled)return;
 const rawInput=input.value.trim();input.value="";unlock.disabled=true;input.disabled=true;
 const g=++generation;controller=new AbortController();
 try{if(!/^[A-Za-z0-9_-]{43}$/.test(rawInput))throw Error("key");const raw=b64(rawInput);if(raw.length!==32)throw Error("key");
  const candidate=await crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["decrypt"]);raw.fill(0);
  const bytes=await read("manifest.enc.json",candidate,controller.signal);
  const data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));bytes.fill(0);
  if(g!==generation||!active())return;key=candidate;render(data,candidate,g);form.hidden=true;lock.hidden=false;
 }catch{if(g===generation){reset();status.textContent="Не удалось открыть: проверка ключа или данных не пройдена.";}}};
lock.onclick=reset;
const obs=new MutationObserver(()=>{if(!active())reset();});
obs.observe(app,{attributes:true,attributeFilter:["class","data-active-project"]});obs.observe(panel,{attributes:true,attributeFilter:["hidden"]});
document.getElementById("logout")?.addEventListener("click",reset);window.addEventListener("pagehide",reset);
})();
