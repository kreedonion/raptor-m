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
let key=null,generation=0,controller=null;const urls=new Set(),media=new Set();
function active(){return !panel.hidden && app.dataset.activeProject==="K"&&!app.classList.contains("hidden");}
function reset(){generation++;controller?.abort();controller=null;key=null;for(const v of media){try{v.pause();v.removeAttribute("src");v.load();}catch{}}media.clear();body.replaceChildren();for(const url of urls)URL.revokeObjectURL(url);urls.clear();input.value="";input.disabled=false;unlock.disabled=false;form.hidden=false;lock.hidden=true;status.textContent="Закрыто";}
function b64(s){if(typeof s!=="string"||!/^[A-Za-z0-9_-]+$/.test(s)||s.length%4===1)throw Error("bad encoding");return Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));}
const valid=name=>typeof name==="string"&&/^(?:manifest|production-overview|frame-[0-9a-f]{32}|video-[0-9a-f]{32})\.enc\.json$/.test(name);
async function read(name,k,signal){
 if(!valid(name))throw Error("path");
 const res=await fetch("./k-approved-vault-v1/"+name,{cache:"no-store",credentials:"omit",signal,redirect:"error"});
 if(!res.ok)throw Error("fetch");
 const x=await res.json();if(x.v!==1)throw Error("version");const iv=b64(x.iv),data=b64(x.data);if(iv.length!==12||data.length<16)throw Error("envelope");
 return new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv,additionalData:new TextEncoder().encode("raptor-m:K-approved:v1:"+name),tagLength:128},k,data));
}

const STATES=["approved_user","approved_reuse","candidate_review","repair_needed","missing"];
const RU={approved_user:"Утверждён автором",approved_reuse:"Утверждён повторно / reuse",candidate_review:"Ожидает проверки",repair_needed:"Требует исправления",missing:"Исходник отсутствует"};
function validateOverview(o,frameCount){
 if(!o||o.v!==1||!Array.isArray(o.plans)||o.plans.length!==124||!Array.isArray(o.anchors)||o.anchors.length!==203)throw Error("overview schema");
 if(!o.blender||typeof o.blender.version!=="string"||!["verified_final","verified_technical"].includes(o.blender.qa_status)||typeof o.blender.source_sha256!=="string"||!/^[a-f0-9]{64}$/.test(o.blender.source_sha256))throw Error("final source not verified");
 const plans=new Set();let last=0;
 for(const p of o.plans){if(!Number.isInteger(p.shot)||plans.has(p.shot)||p.shot<1||p.shot>124||p.start!==last+1||!Number.isInteger(p.end)||p.end<p.start||typeof p.plan!=="string")throw Error("plan");plans.add(p.shot);last=p.end;}
 if(!o.timeline||o.timeline.frames!==last||o.timeline.fps!==30)throw Error("timeline");
 const keys=new Set(),counts=Object.fromEntries(STATES.map(x=>[x,0]));
 for(const a of o.anchors){if(!plans.has(a.shot)||!STATES.includes(a.status)||!Number.isInteger(a.frame)||typeof a.phase!=="string")throw Error("anchor");let k=a.shot+"|"+a.phase+"|"+a.frame;if(keys.has(k))throw Error("duplicate anchor");keys.add(k);counts[a.status]++;}
 if(counts.approved_user+counts.approved_reuse!==frameCount)throw Error("approved image mismatch");
 return counts;
}
function addText(parent,tag,text){const e=el(tag);e.textContent=String(text);parent.append(e);return e;}
function renderOverview(o,target,frameCount){
 const counts=validateOverview(o,frameCount);target.replaceChildren();
 addText(target,"h3","Производство K / E01");
 addText(target,"p","Blender: "+o.blender.version+" · QA: "+(o.blender.qa_status==="verified_technical"?"проверенная техническая база; анатомия рук HOLD":"подтверждённая финальная версия")+" · "+o.plans.length+" планов · "+o.timeline.frames+" кадров @ "+o.timeline.fps+" fps");
 if(o.blender.summary)addText(target,"p",o.blender.summary);
 addText(target,"p",STATES.map(x=>RU[x]+": "+counts[x]).join(" | "));
 addText(target,"p","Утверждённые изображения показаны отдельно. HOLD и ожидающие проверки не являются разрешением на генерацию.");
 const selector=el("select");for(const v of ["all",...STATES]){const opt=el("option",v==="all"?"Все статусы":RU[v]);opt.value=v;selector.append(opt);}
 const query=el("input");query.type="search";query.placeholder="План, № кадра, сцена";const filters=el("div");filters.append(selector,query);target.append(filters);
 const list=el("div");target.append(list);
 const renderList=()=>{list.replaceChildren();let visible=0;const q=query.value.toLowerCase().trim();
  for(const p of o.plans){const anchors=o.anchors.filter(a=>a.shot===p.shot);
   if(selector.value!=="all"&&!anchors.some(a=>a.status===selector.value))continue;
   if(q&&!(("S"+p.shot+" "+p.plan+" сцена "+p.scene+" "+anchors.map(a=>a.frame).join(" ")).toLowerCase().includes(q)))continue;
   const details=el("details"),summary=el("summary","№"+p.shot+" · "+p.plan+" · "+p.start+"–"+p.end+" · "+(p.motion_status||"HOLD"));details.append(summary);list.append(details);visible++;
   if(p.action)addText(details,"p",p.action);
   if(p.motion_notes)addText(details,"p","Движение / исправления: "+p.motion_notes);
   if(p.video_state)addText(details,"p","Видео: "+p.video_state+(p.video_note?" · "+p.video_note:""));
   if(p.hold_reason)addText(details,"p","HOLD: "+p.hold_reason);
   for(const a of anchors){if(selector.value!=="all"&&a.status!==selector.value)continue;addText(details,"p",a.phase+" · G"+a.frame+" · "+RU[a.status]+(a.note?" · "+a.note:""));}
   if(p.reference_summary)addText(details,"p","Референсы: "+p.reference_summary);
   if(p.director_prompt){const d=el("details");d.append(el("summary","Режиссёрское задание Astra"));addText(d,"pre",p.director_prompt);details.append(d);}
  }
  addText(list,"small","Показано планов: "+visible+" / 124");
 };
 selector.value="all";selector.addEventListener("change",renderList);query.addEventListener("input",renderList);renderList();
}
function attachOverview(m,k,g){
 if(m.overview!=="production-overview.enc.json")return;
 const open=el("button","Производство K: планы, 203 статуса, QA");open.type="button";const pane=el("div");body.append(open,pane);
 open.onclick=async()=>{if(g!==generation||!active()||key!==k)return;open.disabled=true;try{const bytes=await read(m.overview,k,controller.signal);const data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));bytes.fill(0);if(g!==generation||!active()||key!==k)return;renderOverview(data,pane,m.frames.length);open.hidden=true;}catch{if(g===generation&&active()){pane.replaceChildren();open.disabled=false;open.textContent="Не удалось открыть обзор. Повторить";}}};
}


const VIDEO_RU={author_approved:"Утверждено автором",author_rejected:"Отклонено автором / HOLD",qa_failed:"QA не пройден / HOLD",technical_pass:"Техническая проверка пройдена; автор ещё не утвердил",completed_review:"Получено, ожидает авторской проверки",accepted:"В работе",stopped_after_error:"Остановлено после ошибки",not_generated:"Не генерировалось / HOLD"};
function attachVideos(m,k,g){
 if(!Object.hasOwn(m,"videos"))return;
 if(!Array.isArray(m.videos)||!Array.isArray(m.video_status))throw Error("video manifest");
 const sec=el("section");sec.append(el("h3","Видео K — утверждённые отрезки"));body.append(sec);
 const seen=new Set(),statuses=new Map();
 for(const x of m.video_status){
  if(!Number.isInteger(x.shot)||x.shot<1||x.shot>124||statuses.has(x.shot)||!Object.hasOwn(VIDEO_RU,x.state))throw Error("video state");
  statuses.set(x.shot,x);
 }
 const count=[...statuses.values()].filter(x=>x.state==="author_approved").length;
 if(count!==m.videos.length)throw Error("approval count mismatch");
 addText(sec,"p","Видеопланы, утверждённые автором: "+count+". Воспроизведение — только утверждённый отрезок (локальная проверенная trim-версия, не полный оригинал).");
 const stat=el("details");stat.append(el("summary","Статусы полученных видео и HOLD"));
 for(const x of [...statuses.values()].filter(x=>x.state!=="not_generated").sort((a,b)=>a.shot-b.shot))addText(stat,"p","№"+x.shot+" / "+x.plan+" · "+VIDEO_RU[x.state]+(x.note?" · "+x.note:""));
 sec.append(stat);
 for(const v of m.videos){
  if(!Number.isInteger(v.shot)||seen.has(v.shot)||statuses.get(v.shot)?.state!=="author_approved"||v.status!=="author_approved"||!/^video-[0-9a-f]{32}\.enc\.json$/.test(v.filename)||v.mime!=="video/mp4"||!Number.isInteger(v.trim_frames)||!Number.isInteger(v.source_frames)||v.trim_frames<1||v.trim_frames>v.source_frames)throw Error("video asset");
  seen.add(v.shot);const card=el("article"),load=el("button","Воспроизвести утверждённый отрезок");load.type="button";card.append(el("h4","№"+v.shot+" / "+v.plan),el("p",v.trim_frames+" из "+v.source_frames+" кадров · 30 fps · "+(v.trim_frames/30).toFixed(2)+" с"),el("small",v.method==="lossless_remux"?"Lossless remux, декодированные кадры идентичны исходнику.":"Trim-версия H264 высокого качества; оригинал сохранён отдельно."),load);sec.append(card);
  load.onclick=async()=>{if(g!==generation||!active()||key!==k)return;load.disabled=true;try{
   const bytes=await read(v.filename,k,controller.signal);if(g!==generation||!active()||key!==k){bytes.fill(0);return;}
   const url=URL.createObjectURL(new Blob([bytes],{type:"video/mp4"}));bytes.fill(0);urls.add(url);
   const video=el("video");video.controls=true;video.preload="metadata";video.playsInline=true;video.autoplay=false;video.style.maxWidth="100%";video.src=url;media.add(video);load.replaceWith(video);
  }catch{if(g===generation&&active()){load.disabled=false;load.textContent="Не удалось загрузить. Повторить";}}};
 }
}

function render(m,k,g){
 if(m.v!==1||!Array.isArray(m.frames)||m.frames.length>203)throw Error("manifest");
 attachVideos(m,k,g);
 attachOverview(m,k,g);
 for(const f of m.frames){
  if(typeof f.title!=="string"||!["approved_user","approved_reuse"].includes(f.status)||!valid(f.filename)||!/^frame-[0-9a-f]{32}\.enc\.json$/.test(f.filename)||!["image/png","image/jpeg"].includes(f.mime))throw Error("frame");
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
