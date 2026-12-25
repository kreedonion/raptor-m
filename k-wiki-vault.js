(() => {
  'use strict';
  // Public K project data. This extension never touches W or asks for a K access key.
  const panel=document.getElementById('project-k-workspace');
  const switcher=document.getElementById('project-choice');
  const logout=document.getElementById('logout');
  const app=document.getElementById('app');
  const bar=panel?.querySelector('[aria-label="Разделы проекта K"]');
  const content=bar?.nextElementSibling;
  if(!panel||!switcher||!bar||!content||!logout||!app||document.getElementById('k-journal-controls'))return;
  const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
  const sections=new Set(Array.from(bar.querySelectorAll('button'),b=>b.textContent.trim()));
  const controls=make('section',undefined,'panel');controls.id='k-journal-controls';
  controls.append(make('p','Журнал проекта K','eyebrow'));
  controls.append(make('p','Материалы проекта открыты.','small'));
  const actions=make('div',undefined,'k-journal-actions');
  const refresh=make('button','Обновить','primary');refresh.type='button';
  const msg=make('p','Выберите проект K.','small');msg.setAttribute('role','status');msg.setAttribute('aria-live','polite');
  actions.append(refresh,msg);controls.append(actions);bar.before(controls);

  let journal=null, selectedCharacter=null, controller=null, revision=0, wasActive=false, publicEntry=false;
  function activeK(){return !panel.hidden&&app.dataset.activeProject==='K'&&!app.classList.contains('hidden');}
  function clearImages(host){for(const img of host.querySelectorAll('img'))img.removeAttribute('src');}
  function wipeRender(){
    const old=content.querySelector('#k-journal-content');if(old){clearImages(old);old.remove();}
    for(const n of content.querySelectorAll('[data-k-journal-suppressed="true"]'))n.removeAttribute('data-k-journal-suppressed');
  }
  function suppressEmpty(){for(const n of content.children)if(n.tagName==='P'&&n.textContent==='Раздел пока пуст.')n.setAttribute('data-k-journal-suppressed','true');}
  function clearLive(){
    ++revision;controller?.abort();controller=null;journal=null;selectedCharacter=null;wipeRender();
    refresh.disabled=false;msg.className='small';msg.textContent='Выберите проект K.';
  }
  function validRef(s){return typeof s==='string'&&/^refs\/k-[A-Za-z0-9._-]+\.(?:jpg|png)$/.test(s)&&!s.includes('..');}
  function normalise(data){
    if(!data||typeof data!=='object'||Array.isArray(data)||!data.sections||typeof data.sections!=='object'||Array.isArray(data.sections))throw Error('invalid journal');
    const clean=new Map();
    for(const name of sections){
      const entries=data.sections[name];if(entries===undefined)continue;
      if(!Array.isArray(entries))throw Error('invalid entries');
      clean.set(name,entries.map(e=>{
        if(!e||typeof e.text!=='string'||(typeof e.title!=='string'&&(name!=='Персонажи'||typeof e.name!=='string')))throw Error('invalid card');
        const title=typeof e.title==='string'?e.title:e.name;
        const characterName=typeof e.name==='string'&&e.name.trim()?e.name.trim():title.trim();
        const id=typeof e.id==='string'&&e.id.trim()?e.id.trim():null;
        const refs=Array.isArray(e.refs)?e.refs.filter(v=>v&&validRef(v.ref)&&typeof v.label==='string').map(v=>({label:v.label,ref:v.ref})):[];
        // Explicit status is authoritative. Legacy fallback is limited to the exact historical alternative.
        const status=e.status==='alternative'||e.status==='active'?e.status:(title.includes('Obsidian Fault')&&(name==="Персонажи"||name==="Техника")?'alternative':'active');
        return {id,name:characterName,title,text:e.text,refs,status};
      }));
    }
    return clean;
  }
  function attachRef(card,ref){
    const wrap=make('figure',undefined,'block k-journal-ref');wrap.append(make('figcaption',ref.label));
    const im=make('img',undefined,'k-vault-ref');im.alt=ref.label;im.loading='eager';im.decoding='async';im.referrerPolicy='no-referrer';
    im.onerror=()=>{if(im.isConnected)im.replaceWith(make('p','Не удалось загрузить изображение. Обновите журнал.','small'));};
    // Strict same-origin relative filename allow-list: no URL, traversal, query string or other project.
    im.src='./'+ref.ref;wrap.append(im);card.append(wrap);
  }
  function appendCard(host,entry,number=null){
    const card=make('article',undefined,'block k-vault-card');
    const alternative=entry.status==='alternative';
    if(number!==null||alternative){
      const label=alternative?"Альтернатива · не канон":String(number).padStart(2,'0')+' · '+"Актуальная карточка";
      const badge=make('p',label,'small k-card-status');badge.dataset.status=alternative?'alternative':'active';card.append(badge);
    }
    card.append(make('h3',entry.title),make('p',entry.text));
    for(const ref of entry.refs)attachRef(card,ref);host.append(card);
  }
  function appendGroupedCards(host,entries,numbered=true){
    const active=entries.filter(e=>e.status!=='alternative');
    const alternatives=entries.filter(e=>e.status==='alternative');
    active.forEach((entry,index)=>appendCard(host,entry,numbered?index+1:null));
    if(!alternatives.length)return;
    const details=make('details',undefined,'k-vault-alternatives');
    const summary=make('summary',"Альтернативы"+ ' ('+alternatives.length+')');
    details.append(summary);
    const inner=make('div',undefined,'k-vault-alternative-cards');details.append(inner);
    let loaded=false;
    details.addEventListener('toggle',()=>{
      if(details.open&&!loaded){loaded=true;for(const entry of alternatives)appendCard(inner,entry);}
    });
    host.append(details);
  }
  function renderCharacters(root,entries){
    const groups=new Map();
    for(const entry of entries){
      const groupKey=entry.id?'id:'+entry.id:'name:'+entry.name.toLocaleLowerCase('ru');
      if(!groups.has(groupKey))groups.set(groupKey,{key:groupKey,name:entry.name,entries:[]});groups.get(groupKey).entries.push(entry);
    }
    const layout=make('div',undefined,'k-vault-character-layout');
    const list=make('nav',undefined,'k-vault-character-list');list.setAttribute('aria-label','Персонажи K');
    const detail=make('section',undefined,'k-vault-character-detail');detail.setAttribute('aria-live','polite');
    const buttons=new Map();
    function selectCharacter(groupKey){
      if(!activeK()||!journal||!layout.isConnected||!groups.has(groupKey))return;
      const group=groups.get(groupKey);selectedCharacter=groupKey;
      for(const [id,b] of buttons){b.className=id===groupKey?'active':'';b.setAttribute('aria-pressed',String(id===groupKey));}
      clearImages(detail);detail.replaceChildren(make('h2',group.name));
      // Only the selected character's reference images enter the DOM.
      appendGroupedCards(detail,group.entries);
    }
    for(const [id,group] of groups){const b=make('button',group.name);b.type='button';b.setAttribute('aria-pressed','false');b.onclick=()=>selectCharacter(id);buttons.set(id,b);list.append(b);}
    layout.append(list,detail);root.append(layout);selectCharacter(groups.has(selectedCharacter)?selectedCharacter:groups.keys().next().value);
  }
  function render(){
    wipeRender();if(!activeK())return;
    if(!journal){if(refresh.disabled)suppressEmpty();return;}
    const name=bar.querySelector('button.active')?.textContent.trim();if(!sections.has(name))return;
    const entries=journal.get(name)||[];if(!entries.length)return;
    suppressEmpty();const root=make('div');root.id='k-journal-content';root.append(make('p',entries.length+' записей','small'));content.append(root);
    if(name==='Персонажи'){renderCharacters(root,entries);return;}
    appendGroupedCards(root,entries,name==="Техника");
  }
  async function loadJournal(){
    if(!activeK())return;
    const n=++revision;controller?.abort();controller=new AbortController();const signal=controller.signal;
    journal=null;refresh.disabled=true;msg.className='small';msg.textContent='Загрузка материалов…';render();
    try{
      const r=await fetch('./k-journal.json',{cache:'no-store',credentials:'omit',signal,redirect:'error'});if(!r.ok)throw Error('fetch');
      const parsed=normalise(await r.json());if(n!==revision||!activeK())return;
      journal=parsed;refresh.disabled=false;msg.textContent='Материалы загружены.';render();
    }catch{if(n===revision&&activeK()){journal=null;refresh.disabled=false;msg.className='err';msg.textContent='Не удалось загрузить журнал. Нажмите «Обновить», чтобы повторить.';render();}}
    finally{if(n===revision)controller=null;}
  }
  function syncEnvironment(){
    const active=activeK();const entered=active&&!wasActive;const left=!active&&wasActive;wasActive=active;
    if(left||(!active&&(journal||controller)))clearLive();
    if(entered)void loadJournal();
  }
  // A fresh visitor can explicitly open K without entering the W code. Never alter W key/session state.
  const gate=document.getElementById('gate');
  const kChoice=Array.from(switcher.querySelectorAll('button')).find(b=>b.textContent.trim()==='K');
  const wChoice=Array.from(switcher.querySelectorAll('button')).find(b=>b.textContent.trim()==='W');
  if(gate&&kChoice&&wChoice&&!document.getElementById('k-public-entry')){
    const entry=make('button','Открыть проект K');entry.id='k-public-entry';entry.type='button';gate.append(entry);
    function leavePublicK(){
      // Hide the entire app before resetting the selector; never invoke W's handler on this path.
      publicEntry=false;app.classList.add('hidden');app.dataset.activeProject='W';panel.hidden=true;
      wChoice.classList.add('active');kChoice.classList.remove('active');wChoice.setAttribute('aria-pressed','true');kChoice.setAttribute('aria-pressed','false');
      gate.classList.remove('hidden');syncEnvironment();
    }
    entry.addEventListener('click',()=>{
      if(gate.classList.contains('hidden')||!app.classList.contains('hidden'))return;
      // Select K while the app remains hidden. Only reveal if the original K selector succeeded.
      publicEntry=true;kChoice.click();
      if(app.dataset.activeProject!=='K'||panel.hidden){publicEntry=false;return;}
      gate.classList.add('hidden');app.classList.remove('hidden');syncEnvironment();
    });
    switcher.addEventListener('click',e=>{
      if(publicEntry&&e.target.closest('button')===wChoice){e.preventDefault();e.stopImmediatePropagation();leavePublicK();entry.disabled=true;void resumeRememberedW().finally(()=>{entry.disabled=false;});}
    },true);
    // In public-only K, closing K must not invoke W's existing logout or touch its saved access key.
    app.addEventListener('click',e=>{
      if(publicEntry&&e.target.closest('button')===logout){e.preventDefault();e.stopImmediatePropagation();leavePublicK();}
    },true);
    // Public K is the normal landing page. W still uses its existing key flow, only on explicit selection or an explicit key link.
    if(document.documentElement.dataset.wExplicitEntry!=='true')entry.click();
  }
  refresh.addEventListener('click',()=>{void loadJournal();});
  bar.addEventListener('click',e=>{if(e.target.closest('button'))render();});
  switcher.addEventListener('click',syncEnvironment);
  logout.addEventListener('click',()=>{wasActive=false;clearLive();});
  const observer=new MutationObserver(syncEnvironment);
  observer.observe(app,{attributes:true,attributeFilter:['data-active-project','class']});
  observer.observe(panel,{attributes:true,attributeFilter:['hidden']});
  window.addEventListener('pagehide',()=>{wasActive=false;clearLive();});window.addEventListener('pageshow',syncEnvironment);
  syncEnvironment();
})();
