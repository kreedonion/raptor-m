(() => {
  'use strict';
  const panel = document.getElementById('project-k-workspace');
  const switcher = document.getElementById('project-choice');
  const logout = document.getElementById('logout');
  const app = document.getElementById('app');
  const bar = panel?.querySelector('[aria-label="Разделы проекта K"]');
  const content = bar?.nextElementSibling;
  if (!panel || !switcher || !bar || !content || !logout || !app || document.getElementById('k-vault-controls')) return;

  const make = (tag, text, cls) => {const e=document.createElement(tag); if (text !== undefined) e.textContent=text; if(cls)e.className=cls; return e;};
  const sections = new Set(Array.from(bar.querySelectorAll('button'), b => b.textContent.trim()));
  const controls = make('section',undefined,'panel'); controls.id='k-vault-controls';
  controls.append(make('p','Защищённый журнал проекта K','eyebrow'));
  controls.append(make('p','Авторские материалы зашифрованы. Введите отдельный ключ K; он не сохраняется и не отправляется на сервер.','small'));
  const form=make('form'); form.autocomplete='off';
  const label=make('label','Ключ K'); label.htmlFor='k-vault-key';
  const field=make('input'); field.id='k-vault-key'; field.type='password'; field.autocomplete='off'; field.spellcheck=false; field.required=true;
  const actions=make('div',undefined,'k-vault-actions');
  const unlock=make('button','Открыть журнал','primary'); unlock.type='submit';
  const lock=make('button','Закрыть журнал'); lock.type='button'; lock.hidden=true;
  const msg=make('p','Журнал закрыт.','small'); msg.setAttribute('role','status'); msg.setAttribute('aria-live','polite');
  actions.append(unlock,lock); form.append(label,field,actions); controls.append(form,msg); bar.before(controls);

  let key=null, journal=null, revision=0, controller=null, selectedCharacter=null;
  const urls = new Set();
  const imageTypes=new Set(['image/png','image/jpeg','image/webp','image/gif']);
  function wipeRender(){
    const old=content.querySelector('#k-vault-private'); if(old) old.remove();
    for (const n of content.querySelectorAll('[data-k-vault-suppressed="true"]')) n.removeAttribute('data-k-vault-suppressed');
    for(const url of urls) URL.revokeObjectURL(url); urls.clear();
  }
  function activeK(){return !panel.hidden && app.dataset.activeProject==='K' && !app.classList.contains('hidden');}
  function isCurrent(n){return n===revision && activeK();}
  function closeVault(){
    ++revision; controller?.abort(); controller=null; key=null; journal=null; selectedCharacter=null;
    wipeRender(); field.value=''; field.hidden=false; label.hidden=false; field.required=true; unlock.hidden=false; unlock.disabled=false; lock.hidden=true;
    msg.className='small'; msg.textContent='Журнал закрыт.';
  }
  function fromB64(s){
    if(typeof s!=='string'|| !/^[A-Za-z0-9_-]+={0,2}$/.test(s)|| s.length%4===1) throw Error('bad encoding');
    const v=s.replace(/-/g,'+').replace(/_/g,'/').replace(/=+$/,'');
    return Uint8Array.from(atob(v+'='.repeat((4-v.length%4)%4)), c=>c.charCodeAt(0));
  }
  function validRef(s){return typeof s==='string' && /^(?:refs\/|k-refs\/)[A-Za-z0-9._/-]+\.enc\.json$/.test(s) && !s.split('/').some(v=>!v||v==='.'||v==='..');}
  async function decryptEnvelope(url, cryptoKey, signal){
    const r=await fetch(url,{cache:'no-store',credentials:'omit',signal,redirect:'error'}); if(!r.ok) throw Error('fetch');
    const raw=await r.json(); const iv=fromB64(raw.iv), data=fromB64(raw.data);
    if(iv.byteLength!==12 || data.byteLength<16) throw Error('invalid envelope');
    return {bytes:await crypto.subtle.decrypt({name:'AES-GCM',iv,tagLength:128}, cryptoKey,data),mime:raw.mime};
  }
  function normalise(data){
    if(!data || typeof data!=='object' || Array.isArray(data) || !data.sections || typeof data.sections!=='object' || Array.isArray(data.sections)) throw Error('invalid journal');
    const clean = new Map();
    for(const name of sections){
      const entries=data.sections[name]; if(entries===undefined)continue;
      if(!Array.isArray(entries)) throw Error('invalid entries');
      clean.set(name, entries.map(e=>{
        if(!e|| typeof e.text!=='string'||(typeof e.title!=='string'&&(name!=='Персонажи'||typeof e.name!=='string'))) throw Error('invalid card');
        const refs=Array.isArray(e.refs)?e.refs.filter(v=>v&&validRef(v.ref)&&typeof v.label==='string').map(v=>({label:v.label,ref:v.ref,mime:imageTypes.has(v.mime)?v.mime:undefined})):[];
        const title=typeof e.title==='string'?e.title:e.name;
        const characterName=typeof e.name==='string'&&e.name.trim()?e.name.trim():title.trim();
        const id=typeof e.id==='string'&&e.id.trim()?e.id.trim():null;
        return {id,name:characterName,title,text:e.text,refs};
      }));
    }
    return clean;
  }
  function attachRef(card, ref, renderVersion, renderKey){
    const wrap=make('div',undefined,'block'); wrap.append(make('h3',ref.label));
    const load=make('button','Показать референс'); load.type='button'; wrap.append(load); card.append(wrap);
    load.onclick=async()=>{
      if(!isCurrent(renderVersion)||key!==renderKey||!wrap.isConnected)return;
      load.disabled=true; load.textContent='Загрузка…';
      try{
        const {bytes,mime:envelopeMime}=await decryptEnvelope('./'+ref.ref,renderKey,controller?.signal);
        if(!isCurrent(renderVersion)||key!==renderKey||!wrap.isConnected)return;
        const mime=ref.mime||envelopeMime||'image/png'; if(!imageTypes.has(mime))throw Error('bad mime');
        const url=URL.createObjectURL(new Blob([bytes],{type:mime})); urls.add(url);
        const im=make('img',undefined,'k-vault-ref'); im.alt=ref.label; im.src=url; load.replaceWith(im);
      }catch{if(isCurrent(renderVersion)&&key===renderKey&&wrap.isConnected){load.disabled=false;load.textContent='Не удалось загрузить. Повторить';}}
    };
    return load;
  }
  function appendCard(host, entry, renderVersion, renderKey){
    const card=make('article',undefined,'block k-vault-card'); card.append(make('h3',entry.title),make('p',entry.text));
    const loads=entry.refs.map(ref=>attachRef(card,ref,renderVersion,renderKey)); host.append(card); return loads;
  }
  function renderCharacters(root,entries){
    const groups=new Map();
    for(const entry of entries){
      const groupKey=entry.id?'id:'+entry.id:'name:'+entry.name.toLocaleLowerCase('ru');
      if(!groups.has(groupKey))groups.set(groupKey,{key:groupKey,name:entry.name,entries:[]});
      groups.get(groupKey).entries.push(entry);
    }
    const layout=make('div',undefined,'k-vault-character-layout');
    const list=make('nav',undefined,'k-vault-character-list'); list.setAttribute('aria-label','Персонажи K');
    const detail=make('section',undefined,'k-vault-character-detail'); detail.setAttribute('aria-live','polite');
    const buttons=new Map();
    function selectCharacter(groupKey){
      if(!activeK()||!key||!journal||!layout.isConnected||!groups.has(groupKey))return;
      const group=groups.get(groupKey); selectedCharacter=groupKey;
      ++revision; controller?.abort(); controller=new AbortController();
      for(const url of urls)URL.revokeObjectURL(url); urls.clear();
      for(const [id,b] of buttons){b.className=id===groupKey?'active':''; b.setAttribute('aria-pressed',String(id===groupKey));}
      detail.replaceChildren(make('h2',group.name));
      const n=revision,savedKey=key; const loads=[];
      for(const entry of group.entries)loads.push(...appendCard(detail,entry,n,savedKey));
      // Selecting a character opens all of that character’s visual references, while other categories keep their explicit load button.
      for(const load of loads)void load.onclick();
    }
    for(const [id,group] of groups){const b=make('button',group.name);b.type='button';b.setAttribute('aria-pressed','false');b.onclick=()=>selectCharacter(id);buttons.set(id,b);list.append(b);}
    layout.append(list,detail);root.append(layout);
    selectCharacter(groups.has(selectedCharacter)?selectedCharacter:groups.keys().next().value);
  }
  function render(){
    // Invalidate all in-flight images whenever a category changes; key/journal stay in memory while K is open.
    ++revision; controller?.abort(); controller=new AbortController(); wipeRender();
    if(!activeK()||!key||!journal)return;
    const name=bar.querySelector('button.active')?.textContent.trim(); if(!sections.has(name))return;
    const entries=journal.get(name)||[]; if(!entries.length)return;
    for(const n of content.children) if(n.tagName==='P'&&n.textContent==='Раздел пока пуст.')n.setAttribute('data-k-vault-suppressed','true');
    const root=make('div'); root.id='k-vault-private';
    root.append(make('p','Закрытые материалы · '+entries.length+' записей','small'));
    content.append(root);
    if(name==='Персонажи'){renderCharacters(root,entries);return;}
    const n=revision,savedKey=key;
    for(const entry of entries)appendCard(root,entry,n,savedKey);
  }
  form.addEventListener('submit',async e=>{
    e.preventDefault(); if(!activeK()||unlock.disabled||key)return;
    const n=++revision; controller?.abort(); controller=new AbortController(); const signal=controller.signal;
    let input=field.value.trim(); field.value=''; unlock.disabled=true; msg.className='small'; msg.textContent='Проверка ключа…';
    try{
      if(!/^[A-Za-z0-9_-]{43}$/.test(input))throw Error('bad key');
      const raw=fromB64(input); input=''; if(raw.byteLength!==32)throw Error('bad key');
      const candidate=await crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['decrypt']); raw.fill(0);
      const {bytes}=await decryptEnvelope('./k-journal.enc.json',candidate,signal);
      if(!isCurrent(n))return;
      const parsed=normalise(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
      new Uint8Array(bytes).fill(0); key=candidate; journal=parsed;
      field.required=false; field.hidden=true; label.hidden=true; unlock.hidden=true; lock.hidden=false;
      msg.textContent='Журнал открыт. Выберите раздел проекта.'; render();
    }catch{if(isCurrent(n)){key=null;journal=null;wipeRender();msg.className='err';msg.textContent='Не удалось открыть журнал: проверьте отдельный ключ K и наличие зашифрованного файла.';}}
    finally{input=''; if(isCurrent(n)&&!key)unlock.disabled=false;}
  });
  lock.addEventListener('click',closeVault);
  bar.addEventListener('click',e=>{if(e.target.closest('button')){if(!key){if(unlock.disabled)closeVault();}else render();}});
  switcher.addEventListener('click',()=>{if(!activeK())closeVault();});
  logout.addEventListener('click',closeVault);
  // Also clear if the original app changes project or is logged out through any other path.
  const observer=new MutationObserver(()=>{if(!activeK()&&(key||journal||unlock.disabled||field.value))closeVault();});
  observer.observe(app,{attributes:true,attributeFilter:['data-active-project','class']});
  observer.observe(panel,{attributes:true,attributeFilter:['hidden']});
  window.addEventListener('pagehide',closeVault);
})();
