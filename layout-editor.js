(() => {
  'use strict';
  const W=900,H=620, GRID=20, LIMIT=150;
  const COLORS=['#446458','#58677e','#8b734e','#805960','#606060','#5c736e'];
  const KEY='raptor-m-art-layout-v1';
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const minSize=o=>o.type==='shape'?[12,12]:[60,40];
  const digits=()=>Math.random().toString(36).slice(2,10)+Date.now().toString(36);
  const copy=v=>JSON.parse(JSON.stringify(v));
  let dbPromise, current=null, pending=null, instance=0;
  function db(){
    return dbPromise ||= new Promise((ok,no)=>{
      const r=indexedDB.open(KEY,1);
      r.onupgradeneeded=()=>r.result.createObjectStore('vault');
      r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
    });
  }
  async function get(name){
    const d=await db(); return new Promise((ok,no)=>{
      const t=d.transaction('vault').objectStore('vault').get(name);
      t.onsuccess=()=>ok(t.result);t.onerror=()=>no(t.error);
    });
  }
  async function put(name,value){
    const d=await db();await new Promise((ok,no)=>{
      const t=d.transaction('vault','readwrite');t.objectStore('vault').put(value,name);
      t.oncomplete=ok;t.onerror=()=>no(t.error);t.onabort=()=>no(t.error);
    });
  }
  async function localKey(){
    let key=await get('device-key');
    if(!key){key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']); await put('device-key',key);}
    return key;
  }

  const INDEX='scene-index-v2', LEGACY='legacy';
  const record=id=>id===LEGACY?'draft':'scene:'+id;
  const defaultIndex=()=>({active:LEGACY,scenes:[{id:LEGACY,name:'Первый черновик'}]});
  async function encrypt(value){
    const key=await localKey(),iv=crypto.getRandomValues(new Uint8Array(12));
    const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(value)));
    return {iv,ciphertext};
  }
  async function decrypt(saved){
    const key=await localKey();
    const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:saved.iv},key,saved.ciphertext);
    return JSON.parse(new TextDecoder().decode(raw));
  }
  async function writeRecords(entries){
    const d=await db();await new Promise((ok,no)=>{
      const t=d.transaction('vault','readwrite'), store=t.objectStore('vault');
      for(const [name,value] of entries)store.put(value,name);
      t.oncomplete=ok;t.onerror=()=>no(t.error);t.onabort=()=>no(t.error);
    });
  }
  async function loadIndex(){
    const saved=await get(INDEX);
    if(!saved)return defaultIndex();
    const index=await decrypt(saved);
    if(!index||!Array.isArray(index.scenes)||!index.scenes.some(x=>x.id===LEGACY)||
      !index.scenes.some(x=>x.id===index.active)||index.scenes.some(x=>typeof x.id!=='string'||typeof x.name!=='string'))throw Error('invalid scene index');
    return index;
  }
  async function saveIndex(index){await put(INDEX,await encrypt(index));}
  async function saveScene(id,data,index){
    // Each scene has its own record. Index and new snapshot commit together.
    const snapshot=await encrypt(data.map((o,layer)=>({...o,layer})));
    const meta=await encrypt(index);
    await writeRecords([[record(id),snapshot],[INDEX,meta]]);
  }
  async function load(id){
    const saved=await get(record(id));
    if(!saved){if(id===LEGACY)return [];throw Error('missing scene');}
    const parsed=await decrypt(saved);
    if(!Array.isArray(parsed)||parsed.length>LIMIT)throw Error('invalid draft');
    const ordered=parsed.every(o=>Number.isInteger(o.layer))?[...parsed].sort((a,b)=>a.layer-b.layer):[...parsed].sort((a,b)=>(a.type==='zone'?0:1)-(b.type==='zone'?0:1));
    return ordered.map(o=>{
      const [minW,minH]=minSize(o);
      const w=clamp(Number(o.w)||140,minW,W),h=clamp(Number(o.h)||90,minH,H);
      return {id:String(o.id||digits()),type:['card','zone','shape'].includes(o.type)?o.type:'card',
        title:String(o.title||'Декорация').slice(0,90),x:clamp(Number(o.x)||0,0,W-w),y:clamp(Number(o.y)||0,0,H-h),
        w,h,color:COLORS.includes(o.color)?o.color:COLORS[0]};
    });
  }
  function el(tag,cls,txt){
    const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;
  }
  function btn(label,fn,cls=''){
    const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b;
  }
  // Existing benign source names, only when their category is ordinary set dressing.
  function palette(locations){
    const safe=/кухн|столов|церк|храм|гардероб|сумок|огород|сад\b|библиотек|душ|сушилк|швей|гараж|школ|з[аa]л|жил[аое]|спальн|комнат[аы]/i;
    const restricted=/изоля|контрол|охра|штраф|пропуск|шлагбаум|КПП|ШИЗО|ЕКПТ|СУС|локалк|забор|огражд|стена|периметр|патрул|ворот|пост|вход|выход|приёмк|свидан/i;
    return (locations||[]).flatMap((loc,index)=>{
      if(loc.hidden)return [];
      const name=String(loc.name||'').trim();
      return name&&safe.test(name)&&!restricted.test(name)?[{title:'#'+(index+1)+' · '+name.slice(0,75)}]:[];
    });
  }
  async function mount(host,locations){
    const ticket=++instance;
    if(!pending)pending=(async()=>{const index=await loadIndex(),data=await load(index.active);return {index,data,undo:[],redo:[],dirty:false,selected:null,loaded:true};})().catch(()=>({index:defaultIndex(),data:[],undo:[],redo:[],dirty:false,selected:null,loaded:false}));
    host.append(el('div','panel','Загрузка рабочего поля…'));
    const state=await pending;
    if(ticket!==instance||!host.isConnected)return;
    current=state;
    const panel=el('section','panel rm-layout');
    host.replaceChildren(panel);
    panel.append(el('div','eyebrow','Рабочая доска'),el('h2','','Расстановка декораций'),
      el('p','small','Условные карточки для композиции кадра. Масштаб не задан. Нажмите на элемент, чтобы добавить его на пустое поле.'));
    const toolbar=el('div','rm-layout-bar'), status=el('span','small rm-layout-status');
    const sceneBar=el('div','rm-layout-scenes'),sceneSelect=el('select','rm-layout-scene-select');
    sceneSelect.setAttribute('aria-label','Выбор локальной сцены');
    const sceneLabel=el('label','small','Сохранённые сцены на устройстве');sceneLabel.append(sceneSelect);
    const sceneName=el('input','rm-layout-scene-name');sceneName.type='text';sceneName.maxLength=90;sceneName.setAttribute('aria-label','Название текущей сцены');
    const nameLabel=el('label','small','Название текущей сцены');nameLabel.append(sceneName);
    const newSceneBtn=btn('Новая сцена',()=>runSceneAction(async()=>{await saveIfDirty();await createScene(uniqueName('Сцена'),[]);return true;},'Создана новая пустая сцена'));
    const copySceneBtn=btn('Сохранить копию',()=>runSceneAction(async()=>{await createScene(uniqueName(activeName()+' — копия'),copy(state.data));return true;},'Копия сохранена отдельной сценой'));
    const renameSceneBtn=btn('Переименовать',()=>runSceneAction(async()=>{const name=sceneName.value.trim().slice(0,90);if(!name||name===activeName())return;const index=copy(state.index);index.scenes.find(x=>x.id===index.active).name=name;await saveIndex(index);state.index=index;return true;},'Название сохранено'));
    sceneName.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();renameSceneBtn.click();}});
    sceneSelect.addEventListener('change',()=>{const target=sceneSelect.value;runSceneAction(async()=>{if(target===state.index.active)return;await saveIfDirty();const data=await load(target);const index={...state.index,active:target};await saveIndex(index);activate(index,data);return true;},'Сцена открыта');});
    sceneBar.append(sceneLabel,newSceneBtn,copySceneBtn,nameLabel,renameSceneBtn);panel.append(sceneBar);
    const undo=btn('↶ Отменить',()=>{
      if(!state.undo.length)return;state.redo.push(copy(state.data));state.data=state.undo.pop();state.selected=null;state.dirty=true;render();
    });
    const redo=btn('↷ Повторить',()=>{
      if(!state.redo.length)return;state.undo.push(copy(state.data));state.data=state.redo.pop();state.selected=null;state.dirty=true;render();
    });
    const clear=btn('Очистить',()=>{
      if(state.data.length&&confirm('Очистить всё поле? Действие можно отменить.')){checkpoint();state.data=[];state.selected=null;changed();}
    });
    const saveBtn=btn('Сохранить на устройстве',()=>runSceneAction(()=>saveActive(),'Сохранено в этом браузере'),'primary');
    toolbar.append(undo,redo,clear,saveBtn,status);panel.append(toolbar);
    const columns=el('div','rm-layout-columns'), aside=el('aside','rm-layout-side');
    const boardWrap=el('div','rm-layout-scroll'),board=el('div','rm-layout-board');
    board.setAttribute('aria-label','Поле расстановки декораций');
    const empty=el('div','rm-layout-empty','Добавьте карточку, цветовую зону или декоративную фигуру');
    boardWrap.append(board);columns.append(aside,boardWrap);panel.append(columns);
    const paletteBox=el('div','rm-layout-palette'), items=palette(locations);
    aside.append(el('h3','','Элементы'));
    const defaults=[['card','Добавить карточку','Декорация'],['zone','Цветовая зона','Цветовая зона'],['shape','Декоративная фигура','Декор']];
    for(const [type,label,title] of defaults)aside.append(btn('+ '+label,()=>add(type,title)));
    if(items.length){aside.append(el('h3','','Из каталога'));for(const item of items)paletteBox.append(btn(item.title,()=>add('card',item.title)));aside.append(paletteBox);}
    const layers=el('div','rm-layout-layers');
    const inspector=el('div','rm-layout-inspector');aside.append(layers,inspector);
    panel.append(el('p','small rm-layout-foot','Перетаскивайте карточки пальцем или мышью. Размер меняется за нижний правый угол. Сетка условная. Сохранение локальное, не синхронизируется с сайтом или другими устройствами.'));
    function activeName(){return state.index.scenes.find(x=>x.id===state.index.active)?.name||'Сцена';}
    function uniqueName(base){const names=new Set(state.index.scenes.map(x=>x.name.toLocaleLowerCase()));base=base.slice(0,90);if(!names.has(base.toLocaleLowerCase()))return base;for(let i=2;;i++){const suffix=' '+i,name=base.slice(0,90-suffix.length)+suffix;if(!names.has(name.toLocaleLowerCase()))return name;}}
    function refreshScenes(){sceneSelect.replaceChildren(...state.index.scenes.map(x=>{const opt=el('option','',x.name);opt.value=x.id;return opt;}));sceneSelect.value=state.index.active;sceneName.value=activeName();}
    async function saveActive(){await saveScene(state.index.active,copy(state.data),state.index);state.dirty=false;return true;}
    async function saveIfDirty(){if(state.dirty)await saveActive();}
    function activate(index,data){state.index=index;state.data=data;state.undo=[];state.redo=[];state.selected=null;state.dirty=false;}
    async function createScene(name,data){const id=digits();const index={active:id,scenes:[...state.index.scenes,{id,name}]};await saveScene(id,data,index);activate(index,data);}
    async function runSceneAction(action,message){if(!state.loaded){status.textContent='Не удалось прочитать прежние сцены. Изменения не сохранены.';refreshScenes();return;}if(state.busy)return;state.busy=true;panel.inert=true;try{const done=await action();render();if(done)status.textContent=message;}catch{render();status.textContent='Не удалось выполнить действие. Предыдущие сцены не удалены.';}finally{state.busy=false;panel.inert=false;refreshScenes();}}
    function checkpoint(){state.undo.push(copy(state.data));if(state.undo.length>60)state.undo.shift();state.redo=[];}
    function changed(){state.dirty=true;render();}
    function add(type,title){
      if(state.data.length>=LIMIT){status.textContent='Максимум 150 объектов';return;}
      checkpoint();
      const w=type==='zone'?300:type==='shape'?100:160,h=type==='zone'?200:type==='shape'?60:100;
      const offset=state.data.length%12*GRID;
      const o={id:digits(),type,title,x:clamp(20+offset,0,W-w),y:clamp(20+offset,0,H-h),w,h,color:COLORS[type==='zone'?1:type==='shape'?2:0]};
      if(type==='zone')state.data.unshift(o);else state.data.push(o);state.selected=o.id;changed();
    }
    function place(node,o){
      Object.assign(node.style,{left:o.x/W*100+'%',top:o.y/H*100+'%',width:o.w/W*100+'%',height:o.h/H*100+'%',backgroundColor:o.color});
    }
    function buttonState(){sceneSelect.disabled=!state.loaded;sceneName.disabled=!state.loaded;newSceneBtn.disabled=!state.loaded;copySceneBtn.disabled=!state.loaded;renameSceneBtn.disabled=!state.loaded;saveBtn.disabled=!state.loaded;undo.disabled=!state.undo.length;redo.disabled=!state.redo.length;clear.disabled=!state.data.length;status.textContent=!state.loaded?'Черновик не удалось прочитать':state.dirty?'Есть несохранённые изменения':'Черновик на этом устройстве';}
    function select(id){state.selected=id;drawLayers();drawInspector();for(const n of board.querySelectorAll('.rm-layout-object'))n.classList.toggle('rm-selected',n.dataset.id===id);}
    function drawLayers(){
      layers.replaceChildren(el('h3','','Слои · верхний первым'));
      if(!state.data.length)return;
      const list=el('div','rm-layout-layer-list');
      for(const o of [...state.data].reverse()){
        const b=btn(o.title,()=>select(o.id));
        b.classList.toggle('active',state.selected===o.id);
        b.setAttribute('aria-pressed',String(state.selected===o.id));
        list.append(b);
      }
      layers.append(list);
    }
    function reorder(o,dest){
      const from=state.data.indexOf(o),to=clamp(dest,0,state.data.length-1);
      if(from<0||from===to)return;
      checkpoint();state.data.splice(from,1);state.data.splice(to,0,o);changed();
    }
    function remove(o){
      checkpoint();state.data=state.data.filter(x=>x.id!==o.id);state.selected=null;changed();
    }
    function drawInspector(){
      inspector.replaceChildren(el('h3','','Выбранный элемент'));
      const o=state.data.find(x=>x.id===state.selected);
      if(!o){inspector.append(el('p','small','Нажмите на объект на поле.'));return;}
      const name=el('input');name.type='text';name.maxLength=90;name.value=o.title;name.setAttribute('aria-label','Название элемента');
      const commitName=()=>{let value=name.value.trim()||'Декорация';if(o.title!==value){checkpoint();o.title=value;state.dirty=true;const node=board.querySelector('[data-id="'+o.id+'"] .rm-layout-label');if(node)node.textContent=value;drawLayers();buttonState();}};
      name.addEventListener('change',commitName);name.addEventListener('keydown',e=>{if(e.key==='Enter'){commitName();name.blur();}});
      inspector.append(name);
      const swatches=el('div','rm-layout-swatches');
      for(const [i,c] of COLORS.entries()){
        const b=btn('',()=>{if(o.color===c)return;checkpoint();o.color=c;changed();});b.style.backgroundColor=c;b.setAttribute('aria-label','Цвет '+(i+1));b.classList.toggle('active-color',o.color===c);swatches.append(b);
      }
      const controls=el('div','rm-layout-layer-controls');
      const index=state.data.indexOf(o),last=state.data.length-1;
      for(const [label,dest] of [['На передний план',last],['Поднять на слой',index+1],['Опустить на слой',index-1],['На задний план',0]]){
        const b=btn(label,()=>reorder(o,dest));b.disabled=clamp(dest,0,last)===index;controls.append(b);
      }
      inspector.append(swatches,controls,btn('Удалить объект',()=>remove(o),'rm-layout-delete'));
    }
    function snap(value,o){return o.type==='card'?Math.round(value/GRID)*GRID:value;}
    function pointer(e,o,node,resize){
      if(e.button!==undefined&&e.button!==0)return;e.preventDefault();e.stopPropagation();
      select(o.id);const start={x:o.x,y:o.y,w:o.w,h:o.h},rect=board.getBoundingClientRect(),initial={x:e.clientX,y:e.clientY},before=copy(state.data);
      let moving=false;
      node.setPointerCapture(e.pointerId);
      const move=ev=>{
        if(ev.pointerId!==e.pointerId)return;const dx=(ev.clientX-initial.x)*W/rect.width,dy=(ev.clientY-initial.y)*H/rect.height;
        if(!moving&&Math.abs(dx)+Math.abs(dy)<5)return;
        moving=true;
        if(resize){const [minW,minH]=minSize(o);o.w=clamp(snap(start.w+dx,o),minW,W-o.x);o.h=clamp(snap(start.h+dy,o),minH,H-o.y);}
        else{o.x=clamp(snap(start.x+dx,o),0,W-o.w);o.y=clamp(snap(start.y+dy,o),0,H-o.h);}
        place(node,o);
      };
      const end=ev=>{
        if(ev.pointerId!==e.pointerId)return;
        node.removeEventListener('pointermove',move);node.removeEventListener('pointerup',end);node.removeEventListener('pointercancel',end);
        if(moving){state.undo.push(before);if(state.undo.length>60)state.undo.shift();state.redo=[];state.dirty=true;buttonState();}
      };
      node.addEventListener('pointermove',move);node.addEventListener('pointerup',end);node.addEventListener('pointercancel',end);
    }
    function render(){
      board.replaceChildren();
      if(!state.data.length)board.append(empty);
      for(const o of state.data){
        const node=el('div','rm-layout-object rm-layout-'+o.type);
        node.dataset.id=o.id;node.tabIndex=0;
        const label=el('span','rm-layout-label',o.title),handle=el('span','rm-layout-handle','↘');
        handle.setAttribute('aria-hidden','true');node.append(label,handle);place(node,o);
        node.classList.toggle('rm-selected',state.selected===o.id);
        node.addEventListener('pointerdown',e=>pointer(e,o,node,e.target===handle));
        node.addEventListener('focus',()=>select(o.id));
        node.addEventListener('keydown',e=>{
          const arrows={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
          if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();remove(o);return;}
          if(!arrows[e.key])return;
          e.preventDefault();checkpoint();const [dx,dy]=arrows[e.key];const step=20;o.x=clamp(o.x+dx*step,0,W-o.w);o.y=clamp(o.y+dy*step,0,H-o.h);place(node,o);state.dirty=true;buttonState();
        });
        board.append(node);
      }
      drawLayers();drawInspector();buttonState();refreshScenes();
    }
    render();
  }
  window.RaptorLayoutEditor={mount,leave(){++instance;},reset(){++instance;current=null;pending=null;}};
})();
