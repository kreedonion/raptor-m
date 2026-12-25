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

  let journal=null, selectedCharacter=null, selectedCategory=null, selectedEpisodeTab=null, controller=null, revision=0, wasActive=false, publicEntry=false;
  function activeK(){return !panel.hidden&&app.dataset.activeProject==='K'&&!app.classList.contains('hidden');}
  function clearImages(host){for(const img of host.querySelectorAll('img'))img.removeAttribute('src');}
  function wipeRender(){
    const old=content.querySelector('#k-journal-content');if(old){clearImages(old);old.remove();}
    for(const n of content.querySelectorAll('[data-k-journal-suppressed="true"]'))n.removeAttribute('data-k-journal-suppressed');
  }
  function suppressEmpty(){for(const n of content.children)if(n.tagName==='P'&&n.textContent==='Раздел пока пуст.')n.setAttribute('data-k-journal-suppressed','true');}
  function clearLive(){
    ++revision;controller?.abort();controller=null;journal=null;selectedCharacter=null;selectedCategory=null;selectedEpisodeTab=null;wipeRender();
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
        const status=e.status==='alternative'||e.status==='active'||e.status==='planned'||e.status==='archive'?e.status:(title.includes('Obsidian Fault')&&(name==="Персонажи"||name==="Техника")?'alternative':'active');
        const category=typeof e.category==='string'&&e.category.trim()?e.category.trim():null;
        const displayText=typeof e.displayText==='string'?e.displayText:null;
        const displayRefs=Array.isArray(e.displayRefs)?e.displayRefs.filter(validRef):null;
        const cardId=typeof e.card_id==='string'&&/^[a-z0-9._-]+$/i.test(e.card_id)?e.card_id:null;
        const format=e.format==='markdown'?'markdown':'plain';
        return {id,name:characterName,title,text:e.text,refs,status,category,displayText,displayRefs,cardId,format};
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
  // Safe, narrowly scoped Markdown rendering for authored production documents.
  function appendMarkdownInline(host,value){
    for(const part of value.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)){
      if(part.startsWith('**')&&part.endsWith('**')){const strong=make('strong');appendMarkdownInline(strong,part.slice(2,-2));host.append(strong);}
      else if(part.startsWith('`')&&part.endsWith('`'))host.append(make('code',part.slice(1,-1)));
      else if(part)host.append(document.createTextNode(part));
    }
  }
  function renderProductionMarkdown(text){
    const root=make('div',undefined,'k-production-document');
    const lines=text.replace(/\r\n/g,'\n').split('\n');
    const cells=line=>line.trim().slice(1,-1).split('|').map(v=>v.trim());
    const isTable=line=>line&&line.trim().startsWith('|')&&line.trim().endsWith('|');
    const isSeparator=line=>isTable(line)&&cells(line).every(c=>/^:?-{3,}:?$/.test(c));
    for(let i=0;i<lines.length;){
      const line=lines[i].trim();if(!line){i++;continue;}
      if(line.startsWith(' ```'.trim())){
        const block=[];i++;
        while(i<lines.length&&!lines[i].trim().startsWith('```')){block.push(lines[i]);i++;}
        if(i<lines.length)i++;
        const pre=make('pre',undefined,'k-production-code-block');pre.append(make('code',block.join('\n')));root.append(pre);continue;
      }

      if(isTable(line)&&isSeparator(lines[i+1])){
        const wrap=make('div',undefined,'k-production-table-wrap');
        const table=make('table',undefined,'k-production-table'),head=make('thead'),row=make('tr');
        for(const c of cells(line)){const th=make('th');th.setAttribute('scope','col');appendMarkdownInline(th,c);row.append(th);}
        head.append(row);table.append(head);const body=make('tbody');i+=2;
        while(i<lines.length&&isTable(lines[i])){
          const tr=make('tr');for(const c of cells(lines[i])){const td=make('td');appendMarkdownInline(td,c);tr.append(td);}body.append(tr);i++;
        }
        table.append(body);wrap.append(table);root.append(wrap);continue;
      }
      const heading=/^(#{1,6})\s+(.+)$/.exec(line);
      if(heading){const h=make(heading[1].length<3?'h3':'h4');appendMarkdownInline(h,heading[2]);root.append(h);i++;continue;}
      if(/^---+$/.test(line)){root.append(make('hr'));i++;continue;}
      const para=make('p');appendMarkdownInline(para,line);root.append(para);i++;
    }
    return root;
  }
  function appendCard(host,entry,number=null){
    const card=make('article',undefined,'block k-vault-card');
    const alternative=entry.status==='alternative';
    const planned=entry.status==='planned';
    const archived=entry.status==='archive';
    if(number!==null||alternative||planned||archived){
      const label=archived?"Исторический архив · не канон":planned?plannedLabel:alternative?"Альтернатива · не канон":String(number).padStart(2,'0')+' · '+"Актуальная карточка";
      const badge=make('p',label,'small k-card-status');badge.dataset.status=archived?'archive':planned?'planned':alternative?'alternative':'active';card.append(badge);
    }
    card.append(make('h3',entry.title),entry.format==='markdown'?renderProductionMarkdown(entry.text):make('p',entry.text));
    for(const ref of entry.refs)attachRef(card,ref);host.append(card);
  }
  function appendGroupedCards(host,entries,numbered=true){
    const active=entries.filter(e=>e.status==='active');
    const planned=entries.filter(e=>e.status==='planned');
    const alternatives=entries.filter(e=>e.status==='alternative');
    const archive=entries.filter(e=>e.status==='archive');
    active.forEach((entry,index)=>appendCard(host,entry,numbered?index+1:null));
    planned.forEach(entry=>appendCard(host,entry));
    function appendDisclosure(cards,label,note=null){
    if(!cards.length)return;
    const details=make('details',undefined,'k-vault-alternatives');
    const summary=make('summary',label+' ('+cards.length+')');
    details.append(summary);if(note)details.append(make('p',note,'small'));
    const inner=make('div',undefined,'k-vault-alternative-cards');details.append(inner);
    let loaded=false;
    details.addEventListener('toggle',()=>{
      if(details.open&&!loaded){loaded=true;for(const entry of cards)appendCard(inner,entry);}
    });
    host.append(details);
    }
    appendDisclosure(alternatives,"Альтернативы");
    appendDisclosure(archive,"Исторический архив","История развития K. Эти записи и изображения сохраняются для авторской истории, но не используются как актуальные инструкции или референсы для генерации.");
  }
  const characterUI={"categories": ["Общий образ", "Татуировки", "Техника / протез", "Очки", "Транспорт", "Одежда", "Обувь", "Характер", "Голос", "Реквизит", "Протектор / стопа"], "back": "← Все персонажи", "menu": "Разделы персонажа", "empty": "Пока нет данных", "choose": "Выберите персонажа", "brief": "Бриф для генерации", "copy": "Скопировать бриф", "copied": "Бриф скопирован", "manual": "Выделите текст и скопируйте вручную.", "briefStart": "ПРОЕКТ K · АКТУАЛЬНЫЙ БРИФ ДЛЯ ГЕНЕРАЦИИ", "briefRule": "Использовать только актуальные записи и рисунки ниже. Альтернативы, архив и прежние версии не входят в канон. Применять единый визуальный канон Рисовка Ганнибала Чао, эталон — карточки Ганнибала Чао: кинематографическое 2D-аниме, детализация 6,5/10, чёткие контуры, выразительные объёмные тени, выборочная фактура материалов. При общем плане упрощать мелкие детали. Без фотореализма и 3D.", "briefHandoff": "Для Higgsfield и других генераторов передайте этот бриф и сами изображения, скачанные по ссылкам. Сайт K не подключён к внешним генераторам автоматически.", "briefRefs": "АКТУАЛЬНЫЕ РЕФЕРЕНСЫ (ссылки на изображения)", "briefCanon": "ВИЗУАЛЬНЫЙ КАНОН K", "briefTesman": "Тесман: только протез № 02 Paper Crane является актуальным. № 07 и архив исключены из генерации. Спереди только доллар под анатомически правой грудной мышцей; глаз в треугольнике отменён, не добавлять. Фронтальный эскиз татуировки — лишь ориентир положения и размера; окончательная поверхность пигмента берётся с актуального общего листа. Инвариант киберочков: нет заушин, дужек, переносицы, перемычки или элементов/линий, идущих к ушам; крепление только к компактным модулям, встроенным у бровей. Уши полностью открыты во всех ракурсах. Инвариант складного iPhone: только две панели, один книжный шарнир, без третьей панели. В промежуточном полусложенном положении сохранять тот же единый книжный шарнир и две панели по исправленному листу. Инвариант шорт Graphite Cargo Set: обе штанины обычного одинакового кроя, одинаковой номинальной длины чуть ниже колена. Естественный мягкий слегка изогнутый край как у исходной левой штанины; без специального скошенного выреза над правым протезом, подворота, искусственных волн или идеально прямой «линейки». Старая подпись ANGLED HEM (RIGHT) внутри одобренного общего листа НЕ является каноном. Правильный одинаковый край показан на теле и на отдельном утверждённом листе одежды.", "guide": "ПОДБОР РЕФЕРЕНСОВ ПОД КАДР", "portrait": "Портрет: общий образ + очки", "full": "Полный рост: общий образ, протез, татуировки и одежда", "backView": "Вид спины: общий образ + композиция татуировок и примерка", "car": "Сцена с автомобилем: транспорт (наружные ракурсы и салон)", "chaoDetail": "Деталь костюма или реквизита: соответствующая карточка, плюс общий образ.", "styleOnlyLabel": "STYLE-ONLY · визуальный эталон рисовки (не референс идентичности): ", "styleOnlyRule": "Прилагать к каждому генерационному заданию вместе с полным каноном Рисовка Ганнибала Чао. Не копировать лицо, внешность, одежду или аксессуары Чао на другие цели; использовать отдельные актуальные референсы нужного персонажа, сцены или предмета.", "globalLabel": "ОБЩИЙ БРИФ ПРОЕКТА K", "fullLabel": "ПОЛНЫЙ ВИЗУАЛЬНЫЙ КАНОН Рисовка Ганнибала Чао"};
  const characterBibleOrder=["Роль в проекте", "Биография / хронология", "Цели / мотивация / арка", "Отношения", "Характер", "Голос", "Общий образ", "Мимика и пластика", "Способности и ограничения", "Одежда", "Обувь", "Татуировки", "Техника / протез", "Протектор / стопа", "Очки", "Реквизит", "Украшения", "Техника / связь", "Транспорт", "Правила непрерывности"];
  const plannedLabel="Не заполнено";
  function characterCategory(entry){
    return entry.category||characterUI.categories[0];
  }
  const exportSchema={"jsonDownload": "Скачать JSON-пакет референсов", "jsonCopy": "Скопировать JSON", "jsonCopied": "JSON скопирован", "schemaName": "project-k.generation-reference-package", "styleName": "Рисовка Ганнибала Чао", "styleReference": "Ганнибал Чао — утверждённые листы в рисовке K", "styleRules": ["Кинематографическое 2D-аниме", "Средняя детализация 6,5/10", "Чёткие чистые контуры", "Выразительные объёмные тени, три ступени cel shading", "Выборочная фактура материалов", "На общем плане упрощать мелкие детали", "Сохранять единый визуальный канон в персонажах, предметах, транспорте и сценах"], "negative": ["Не применять фотореализм, 3D или чрезмерно упрощённую мультяшность.", "Не использовать архивные и альтернативные дизайны либо незаполненные разделы.", "Не вводить новые детали канона без решения автора.", "Не передавать приватные исходные фото."], "handoff": "Передайте JSON и только нужные для выбранного кадра изображения по URL. K не отправляет материалы во внешние сервисы автоматически. Астра может сформировать промпт из пакета; доступ к изображениям зависит от возможностей выбранного генератора.", "continuityCategory": "Правила непрерывности", "roles": {"k-tesman-v3-paper-crane.jpg": ["prosthesis_canon", "Единственный актуальный протез № 02, геометрия и материалы"], "k-tesman-v3-sole.jpg": ["prosthesis_sole", "Подошва и протектор, альбом деталей"], "k-tesman-v3-cyberglasses.jpg": ["eyewear_states", "Киберочки, состояния и ракурсы"], "k-tesman-tattoo-dollar.jpg": ["tattoo_motif_right", "Доллар, правые рёбра"], "k-tesman-tattoo-guardian.jpg": ["tattoo_guardian_motif", "Центральный мотив хэчи"], "k-tesman-tattoo-back-v2.jpg": ["tattoo_back_composition", "Утверждённая композиция спины V2"], "k-tesman-tattoo-back-fitting.jpg": ["tattoo_back_fitting", "Расположение композиции на спине"], "k-bmw-m4-g83-tesman-v2-open.jpg": ["vehicle_exterior_open", "BMW, открытая крыша"], "k-bmw-m4-g83-tesman-v2-closed.jpg": ["vehicle_exterior_closed", "BMW, закрытая тканевая крыша"], "k-bmw-m4-g83-tesman-v2-interior.jpg": ["vehicle_interior", "Салон автомобиля"], "k-chao-full.jpg": ["character_turnaround", "Актуальный общий образ"], "k-chao-shoes.jpg": ["footwear", "Обувь, детали и ракурсы"], "k-chao-eyes.jpg": ["eyewear", "Очки"], "k-chao-costume.jpg": ["wardrobe", "Костюм и цепочка"], "k-chao-cane.jpg": ["prop", "Трость, авторский аксессуар"], "k-tesman-gold-bismarck-signet.jpg": ["jewelry", "Цепь Бисмарк и печатка без оникса; вид и детали украшений."], "k-tesman-tattoo-front-dollar-placement.jpg": ["tattoo_placement_only", "Только размер и положение доллара под анатомически правой грудью; слева без татуировки"], "k-tesman-v3-character-brow-implants.jpg": ["character_turnaround", "Тесман · актуальный базовый образ, три ракурса; киберочки без заушин"], "k-tesman-vans-old-skool-left.jpg": ["footwear_left", "Только левый кед на живой левой ноге; правая стопа Paper Crane без обуви."], "k-tesman-fold-iphone-single-hinge.jpg": ["communications_foldable_phone", "Складной iPhone с одним книжным шарниром и двумя панелями; открытое/закрытое состояния."], "k-tesman-graphite-dressed-four-views-even-hem.jpg": ["dressed_full_body", "Утверждённая одетая сборка; старая подпись ANGLED HEM (RIGHT) НЕ канон, правильный край показан на теле и отдельном листе одежды."], "k-tesman-graphite-cargo-set-even-hem.jpg": ["wardrobe", "Graphite Cargo Set: обе одинаковые штанины чуть ниже колена с естественным мягким краем."]}, "shots": [["portrait", "Портрет", ["character_turnaround", "eyewear_states", "eyewear"]], ["full_body", "Полный рост", ["character_turnaround", "prosthesis_canon", "prosthesis_sole", "tattoo_motif_right", "tattoo_back_composition", "wardrobe", "footwear", "prop", "footwear_left", "dressed_full_body"]], ["back_view", "Вид со спины", ["character_turnaround", "tattoo_back_composition", "tattoo_back_fitting", "prosthesis_canon", "wardrobe"]], ["vehicle_scene", "Сцена с автомобилем", ["character_turnaround", "vehicle_exterior_open", "vehicle_exterior_closed", "vehicle_interior"]], ["props_detail", "Крупный план реквизита и украшений", ["communications_foldable_phone", "jewelry", "prop", "character_turnaround"]]], "shotNote": "Выберите ракурсы и изображения, нужные конкретному кадру; не требуется загружать все. Для автомобиля выберите состояние крыши по сцене. Для изображений и видео калибровать плотность по крупности кадра: общий план — силуэты и крупные формы; средний — читаемые материалы, основные тени и складки; крупный — лицо, волосы, фактуры и мелкие детали. При одинаковой крупности все персонажи и объекты должны иметь сопоставимую плотность детализации по утверждённому листу Чао; не менять её произвольно от кадра к кадру.", "tesmanNegative": "Только для Тесмана: не добавлять татуировку глаза в треугольнике. Левая грудь и левые рёбра без татуировок; глаза лица и киберочки сохранить. Для Тесмана запрещены заушины, дужки, переносица, перемычка, любые элементы или линии к ушам. Только две отдельные линзы, закреплённые у бровей; уши открыты. Обувь в соответствующей сцене: один чёрно-белый Vans Old Skool только на анатомически левой живой ноге. Правый протез Paper Crane всегда без обуви, открытые пальцы и резиновый протектор. Jordan отменены, не использовать. Инвариант складного iPhone: только две панели, один книжный шарнир, без третьей панели. В промежуточном полусложенном положении сохранять тот же единый книжный шарнир и две панели по исправленному листу. Инвариант шорт Graphite Cargo Set: обе штанины обычного одинакового кроя, одинаковой номинальной длины чуть ниже колена. Естественный мягкий слегка изогнутый край как у исходной левой штанины; без специального скошенного выреза над правым протезом, подворота, искусственных волн или идеально прямой «линейки».", "style_reference": {"url": "https://kreedonion.github.io/raptor-m/refs/k-chao-full.jpg", "label": "Утверждённый общий лист Ганнибала Чао — визуальный эталон стиля K", "role": "artistic_style_only", "do_not_copy_identity_or_costume": true, "attach_to_every_generation": true}, "styleOnlyRule": "Прилагать к каждому генерационному заданию вместе с полным каноном Рисовка Ганнибала Чао. Не копировать лицо, внешность, одежду или аксессуары Чао на другие цели; использовать отдельные актуальные референсы нужного персонажа, сцены или предмета.", "full_style_text": "Утверждённый эталон рисовки — Рисовка Ганнибала Чао, 6,5/10. Кинематографическое 2D-аниме: тонкие чистые линии, выразительное взрослое лицо, выверенные плоскости щёк и подбородка, выразительные глаза; два тона радужки и главный блик. Волосы 7–10 крупных групп прядей плюс выборочные тонкие акценты. Контур 2–2,5 px на фигуре 2000 px, внутренние линии вдвое тоньше (ориентир), базовый цвет и три ступени cel-теней, глубокая тень локально; выборочная читаемая фактура материалов. Без фотореализма, 3D CGI, пор кожи или слишком плоской мультяшности. Взрослые естественные пропорции (ориентир 7,5 головы), сохранять узнаваемость между кадрами.\n\nПлотность детализации (частота визуальных деталей, сложность контуров, материалов и теней) на соответствующем масштабе должна точно соответствовать утверждённому визуальному листу Ганнибала Чао: калибровать по нему, не увеличивать и не уменьшать произвольно. Число 6,5/10 — лишь приблизительный ориентир; первичен сам художественный эталон Чао. Для изображений и видео калибровать плотность по крупности кадра: общий план — силуэты и крупные формы; средний — читаемые материалы, основные тени и складки; крупный — лицо, волосы, фактуры и мелкие детали. При одинаковой крупности все персонажи и объекты должны иметь сопоставимую плотность детализации по утверждённому листу Чао; не менять её произвольно от кадра к кадру.\n\nЭталон рисовки всего проекта K — иллюстрации Ганнибала Чао в каталоге персонажей. Кинематографическое рисованное 2D-аниме, детализация 6,5/10: чёткие выразительные контуры, объёмные тени, выборочная фактура материалов. Применять ко всем персонажам, транспортным средствам и сценам K, сохраняя форму и пропорции между ракурсами; на общих планах упрощать мелкие детали. Без гиперреализма, 3D-рендера и избыточной цифровой детализации. Связанные сведения и изображения доступны и в карточке соответствующего персонажа, и в профильном разделе K; используется единый источник дизайна, без дублирования физических изображений.\n\nВо всех генерационных заданиях K (персонажи, предметы, транспорт, сцены) передавать полный текст канона Рисовка Ганнибала Чао и утверждённый общий лист Ганнибала Чао как отдельный STYLE-ONLY референс художественной рисовки. Он определяет контуры, объём, тени и уровень детализации; не использовать его для копирования лица, внешности, личности, одежды или аксессуаров других персонажей и предметов. Для идентичности использовать только соответствующие актуальные референсы цели генерации.", "generation_protocol": "Единый порядок для любой генерации K (персонаж, предмет, транспорт, сцена, локация, расстановка декораций, кадр серии или монтажа): 1. Взять из K только актуальные утверждённые сведения и специализированные референсы цели. Не использовать planned, альтернативы, архив, отклонённые эксперименты; незаданные факты не выдумывать. 2. Всегда приложить полный текст Рисовка Ганнибала Чао и отдельный утверждённый визуальный STYLE-ONLY лист Чао (role artistic_style_only; не копировать лицо, тело, костюм или аксессуары). 3. Сначала консультация Astra 6.3 Persistent через Raptor MCP, затем промпт и референсы для выбранного генератора. 4. Для конкретного кадра выбрать нужные материалы, сохранить инварианты; технические детали брать из специализированных карточек. 5. Проверить результат; только после решения автора добавлять его в актуальный канон, старые версии сохранять. Сайт K предоставляет брифы и ссылки, не пересылает данные внешним генераторам автоматически.", "globalButton": "Скопировать общий бриф K", "globalCopyOk": "Общий бриф K скопирован.", "globalManual": "Выделите и скопируйте общий бриф вручную.", "detail_density_rule": "Плотность детализации (частота визуальных деталей, сложность контуров, материалов и теней) на соответствующем масштабе должна точно соответствовать утверждённому визуальному листу Ганнибала Чао: калибровать по нему, не увеличивать и не уменьшать произвольно. Число 6,5/10 — лишь приблизительный ориентир; первичен сам художественный эталон Чао. Для изображений и видео калибровать плотность по крупности кадра: общий план — силуэты и крупные формы; средний — читаемые материалы, основные тени и складки; крупный — лицо, волосы, фактуры и мелкие детали. При одинаковой крупности все персонажи и объекты должны иметь сопоставимую плотность детализации по утверждённому листу Чао; не менять её произвольно от кадра к кадру.", "world_context": {"label": "КОНТЕКСТ МИРА · использовать только в релевантных сценах; не часть идентичности персонажа", "usage_rule": "Релевантно для сцен 2037 и полицейских роботов. Не переносить голосовые и внешние особенности роботов на Тесмана, Чао или других персонажей.", "cards": [{"id": "k-world-police-robots", "section": "Техника", "title": "Полицейские роботы центрального ИИ", "text": "Мир K, 2037 год: после победы центрального ИИ, вымышленный мегаполис по мотивам Шанхая. Центральный ИИ существует отдельно и может подключаться к роботизированным единицам. Полицейская машина сама по себе ограничена набором возможностей и движений; это не универсальный самостоятельный разум. Полицейские роботы человекоподобны, механические, со сдержанной ограниченной пластикой. Утверждён внешний художественный референс механического человекоподобного робота № 01: три ракурса, механический графитно-белый корпус, один синий световой индикатор, сдержанная ограниченная пластика. Это визуальная концепция, не инженерная документация. Остальные человекоподобные варианты не утверждены. Летающие единицы — малые беспилотные дроны с камерой, без кабин и мест человека; утверждён художественный вариант B (отдельная карточка «Полицейский дрон-наблюдатель»). Камеры встречаются выборочно и подчиняются ИИ. Другие детали устройства, имена и численность не утверждены. Для визуальных сцен применять общий эталон «Рисовка Ганнибала Чао», не копируя его внешность.", "status": "active", "refs": [{"asset_id": "k-world-police-humanoid-01.jpg", "label": "Полицейский робот № 01 — утверждённый внешний облик, три ракурса", "role": "world_police_robot_appearance", "usage": "Только внешний художественный референс механического робота № 01 для соответствующей вымышленной сцены.", "url": "https://kreedonion.github.io/raptor-m/refs/k-world-police-humanoid-01.jpg"}]}, {"id": "k-world-police-robots-voice", "section": "Голоса", "title": "Полицейские роботы — голос и манера речи", "text": "Голосовые единицы полицейских роботов: холодный, монотонный роботизированный синтез, короткие фразы, лёгкий металлический/цифровой оттенок, единая сдержанная манера. При непосредственном подключении центрального ИИ голос может звучать более естественно. Конкретный голос, TTS, тембр самого центрального ИИ и точные фразы ещё не утверждены; не выдавать новые решения за канон.", "status": "active"}, {"id": "k-world-police-observer-drone", "section": "Техника", "title": "Полицейский дрон-наблюдатель", "text": "Вымышленный мир K: малый беспилотный полицейский дрон-наблюдатель, около 40 см, с камерой, связан с центральным ИИ. По городу предусмотрены док-станции, куда он садится. Без кабины, сидений и места для человека. Утверждён внешний художественный вариант B с отдельного листа; другие пробные варианты не входят в канон. Это внешний художественный образ и элемент лора, не инженерная документация. Детали устройства и способы наблюдения не определяются.", "status": "active", "refs": [{"asset_id": "k-world-police-observer-drone-b.jpg", "label": "Полицейский дрон-наблюдатель · утверждённый художественный вариант B", "role": "world_police_drone_appearance", "usage": "Только внешний художественный референс малого дрона варианта B для соответствующей вымышленной сцены.", "url": "https://kreedonion.github.io/raptor-m/refs/k-world-police-observer-drone-b.jpg"}]}]}, "directing_rules": {"id": "k-astra-directing-instruction", "title": "Инструкция для Астры — режиссура и монтаж всего K", "section": "Монтаж", "applies_to": "all_K_generation_workflows", "private_video_sources": true, "text": "ДЕЙСТВУЕТ НА ВЕСЬ ПРОЕКТ K. Астра — режиссёр-постановщик и режиссёр монтажа, не продюсер. Автор утверждает сюжет, канон, обязательные ракурсы и ключевые действия. Астра разрабатывает собственную полноценную режиссёрскую разбивку на основе утверждённого сценария, не заменяя его: для каждого кадра номер, ориентир длительности, суммарный хронометраж, крупность, оптика, композиция, свет, положение и движение виртуальной камеры, действие/реплики, звук, визуальный эффект, переход/склейка, неизменные референсы и канон; варианты явно помечать как варианты. Авторские обязательные кадры соблюдать: например, статичный боковой план у стритфуда и согласованная POV-вставка с точным возвращением к этому плану.\n\nМОНТАЖНЫЕ РЕФЕРЕНСЫ — ДВА ЛИЧНЫХ УЧЕБНЫХ ВИДЕО АВТОРА, НЕ ПУБЛИКОВАТЬ ИСХОДНИКИ ИЛИ ПРЯМЫЕ ССЫЛКИ. Просмотрены два MP4, 32,53 и 36,73 сек, 30 fps. Время ориентировочное; автоматическое обнаружение кандидатов смешивает эффекты и склейки, точное число склеек не установлено. Ролик 1: до ~11 сек показ экрана с аниме; ~11–13,2 низкий ракурс и контраст размеров; ~13,2–14,4 резкое контрастное окно/световой росчерк; ~14,4–19,5 читаемый общий план около 5 сек для географии и масштаба; ~19,5–22,1 лицо/глаза/цветной графический эффект; ~22–26,5 деформированный сверхширокий верхний/почти круговой ракурс; ~28–29 короткая чёрно-белая и цветная вспышка; затем широкая спокойная развязка. Ролик 2: экран снят камерой; ~0–3 эмоциональный сверхкрупный/крупный план; ~4–17 быстрое чередование ракурсов, предметов и силуэтов, короткие акценты около 0,3–1 сек; ~23,8–27,4 удержание читаемого общего плана 3–4 сек; ~29–31 световые вспышки/подсветка; ~33,5 крупный глаз; ~34–36 чёрно-белый тушевый графический переход. Это наблюдения для изучения принципов, а не схема копирования произведений.\n\nПРИНЦИПЫ МОНТАЖА. Единого фиксированного темпа нет. Короткие акценты 0,3–1 сек; предметные/реакционные планы 1–3 сек; читаемая география, эмоция или авторский статичный кадр 3–5 сек или дольше. Вспышки и ударные графические кадры только локально, несколько кадров, затем читаемое удержание. Чередовать динамические группы и паузы, крупности, предметные ракурсы и реакции. При необходимости предлагать оптику: сверхширокая/fish-eye стилизация только если оправдана скоростью, масштабом или субъективным POV; выразительные диагонали, верхние и нижние ракурсы. Комиксный сверхкрупный глаз и графические акценты — точечно. Допустимы различающиеся насыщенность и локальные контрастные всплески, когда это служит смыслу и читаемости, а не постоянно.\n\nДИНАМИЧЕСКИЕ ЭФФЕКТЫ ДЛЯ ЛЮБЫХ ДЕЙСТВИЙ, НЕ ТОЛЬКО ДРАК: линии скорости, локальные всплески контраста, визуальные следы, художественные брызги и акцент движения колёс при дрифте, выразительный силуэт и короткий акцент при эпизоде прохода через капот. Это виртуальные художественные эпизоды, не инструкции по опасным действиям; не перегружать кадр и не разрушать читаемость. Не копировать конкретные сцены, персонажей, материалы или музыкальные произведения из учебных видео.\n\nЗВУК И МУЗЫКА. Астра может предлагать подходящие музыкальные треки, в том числе популярные/трендовые, только названием и как кандидаты для согласования. Использовать записи только из предоставленных пользователем файлов при наличии необходимых прав/лицензии; не извлекать, копировать или воспроизводить музыку из учебных референсов или узнаваемые защищённые мотивы. До согласования — оригинальный звук/музыка или временная звуковая схема.\n\nХУДОЖЕСТВЕННЫЙ ЭТАЛОН ОТДЕЛЬНО: «Рисовка Ганнибала Чао», полный визуальный канон и утверждённый лист исключительно STYLE-ONLY для рисовки и плотности по соответствующей крупности; не использовать Чао как внешность другого персонажа. Учебные видео — ориентиры режиссуры, монтажного ритма, оптики, цветовых и графических решений, не идентичности. Применять инструкцию к каждому рабочему брифу/генерационному пакету всего K, включая сцены, предметы, транспорт и видео. Сначала консультация Астры, затем согласованный бриф; не канонизировать неподтверждённое."}};
  function referencePackage(group){
    const current=group.entries.filter(e=>e.status==='active');
    const assets=new Map();
    const cardId=e=>e.cardId||e.card_id||((e.id||group.key).replace(/[^a-z0-9.-]/gi,'-')+'-legacy-'+Array.from(e.title).reduce((h,c)=>(Math.imul(h,31)+c.codePointAt(0))>>>0,2166136261).toString(16));
    const cards=current.map(entry=>{
      const assetIds=[];
      for(const ref of entry.refs){
        const id=ref.ref.split('/').pop();
        if(!assets.has(id)){
          const role=exportSchema.roles[id]||['reference',ref.label];
          assets.set(id,{asset_id:id,label:ref.label,role:role[0],usage:role[1],url:new URL('./'+ref.ref,document.baseURI).href,card_ids:[]});
        }
        const asset=assets.get(id);if(!asset.card_ids.includes(cardId(entry)))asset.card_ids.push(cardId(entry));assetIds.push(id);
      }
      return {id:cardId(entry),title:entry.title,category:characterCategory(entry),status:'active',approved_constraints:entry.text,display_summary:entry.displayText||undefined,asset_ids:assetIds};
    });
    const assetList=Array.from(assets.values());
    const shots=exportSchema.shots.map(([id,label,roles])=>({id,label,asset_ids:assetList.filter(a=>roles.includes(a.role)).map(a=>a.asset_id),note:exportSchema.shotNote})).filter(s=>s.asset_ids.length&& (s.id!=='vehicle_scene'||assetList.some(a=>a.role.startsWith('vehicle_'))));
    return {schema:exportSchema.schemaName,schema_version:'1.0.0',project:'K',character:{id:group.key.replace(/^id:/,''),name:group.name},canon_style:{name:exportSchema.styleName,reference:exportSchema.styleReference,rules:exportSchema.styleRules,full_text:exportSchema.full_style_text,detail_density_rule:exportSchema.detail_density_rule,style_reference:exportSchema.style_reference,usage_rule:exportSchema.styleOnlyRule},generation_protocol:exportSchema.generation_protocol,directing_rules:exportSchema.directing_rules,world_context:exportSchema.world_context,cards,assets:assetList,continuity_rules:cards.filter(c=>c.category===exportSchema.continuityCategory).map(c=>c.approved_constraints),negative_rules:group.key==='id:tesman'?[...exportSchema.negative,exportSchema.tesmanNegative]:exportSchema.negative,shot_checklist:shots,handoff:exportSchema.handoff};
  }
  function projectGenerationBrief(){
    return [characterUI.globalLabel,characterUI.fullLabel,exportSchema.full_style_text,characterUI.styleOnlyLabel+exportSchema.style_reference.url,characterUI.styleOnlyRule,exportSchema.generation_protocol,exportSchema.directing_rules.title,exportSchema.directing_rules.text,exportSchema.world_context.label,exportSchema.world_context.usage_rule,...exportSchema.world_context.cards.map(c=>c.title+'\n'+c.text+(c.refs||[]).map(r=>'\n'+r.label+': '+r.url+' ('+r.usage+')').join('')),exportSchema.handoff].join('\n\n');
  }
  function briefForCharacter(group){
    const current=group.entries.filter(e=>e.status==='active');
    const parts=[characterUI.briefStart,group.name,projectGenerationBrief()];
    parts.push(characterUI.styleOnlyLabel+exportSchema.style_reference.url,characterUI.styleOnlyRule);
    if(group.key==='id:tesman')parts.push(characterUI.briefTesman);
    const themes=[...new Set(current.map(characterCategory))];
    const role="Роль в проекте";const roleIndex=themes.indexOf(role);if(roleIndex>=0){themes.splice(roleIndex,1);themes.unshift(role);}
    for(const category of themes){
      parts.push(category.toLocaleUpperCase('ru'));
      for(const entry of current.filter(e=>characterCategory(e)===category))parts.push(entry.title+'\n'+entry.text);
    }
    const refs=new Map();
    for(const entry of current)for(const ref of entry.refs)if(!refs.has(ref.ref))refs.set(ref.ref,ref.label);
    if(refs.size)parts.push(characterUI.briefRefs,Array.from(refs,([ref,label])=>label+': '+new URL('./'+ref,document.baseURI).href).join('\n'));
    const sceneGuides=group.key==='id:tesman'?[
      [characterUI.portrait,[0,3]], [characterUI.full,[0,1,2,5,10]],
      [characterUI.backView,[0,1]], [characterUI.car,[4]]
    ]:[[characterUI.portrait,[0,3]],[characterUI.chaoDetail,[0,5,6,9]]];
    parts.push(characterUI.guide,...sceneGuides.map(([label,ids])=>{
      const chosen=new Map();
      for(const entry of current.filter(e=>ids.some(i=>characterUI.categories[i]===characterCategory(e))))for(const ref of entry.refs){
        if(characterCategory(entry)===characterUI.categories[0]&&entry.displayRefs&&!entry.displayRefs.includes(ref.ref))continue;
        if(!chosen.has(ref.ref))chosen.set(ref.ref,ref.label);
      }
      return label+': '+Array.from(chosen,([ref,label])=>label+' — '+new URL('./'+ref,document.baseURI).href).join('; ');
    }));
    parts.push(characterUI.briefHandoff);return parts.join('\n\n');
  }
  function renderCharacters(root,entries){
    const groups=new Map();
    for(const entry of entries){
      const groupKey=entry.id?'id:'+entry.id:'name:'+entry.name.toLocaleLowerCase('ru');
      if(!groups.has(groupKey))groups.set(groupKey,{key:groupKey,name:entry.name,entries:[]});groups.get(groupKey).entries.push(entry);
    }
    const layout=make('div',undefined,'k-vault-character-layout');
    const list=make('nav',undefined,'k-vault-character-list');list.setAttribute('aria-label',characterUI.menu);
    const detail=make('section',undefined,'k-vault-character-detail');detail.setAttribute('aria-live','polite');
    function showIndex(){
      selectedCharacter=null;selectedCategory=null;clearImages(detail);list.replaceChildren();detail.replaceChildren(make('h2',characterUI.choose));
      for(const [id,group] of groups){
        const b=make('button',group.name);b.type='button';b.setAttribute('aria-pressed','false');b.onclick=()=>selectCharacter(id);list.append(b);
      }
    }
    function selectCharacter(groupKey){
      if(!activeK()||!journal||!layout.isConnected||!groups.has(groupKey))return;
      const group=groups.get(groupKey);
      if(selectedCharacter!==groupKey)selectedCategory=null;
      selectedCharacter=groupKey;list.replaceChildren();
      const back=make('button',characterUI.back,'k-character-back');back.type='button';back.onclick=showIndex;
      const selected=make('button',group.name,'active k-character-selected');selected.type='button';selected.setAttribute('aria-pressed','true');selected.onclick=showIndex;
      list.append(selected);
      const present=new Set(group.entries.map(characterCategory));
      const categories=[...characterBibleOrder.filter(c=>present.has(c)),...Array.from(present).filter(c=>!characterBibleOrder.includes(c))];
      const role="Роль в проекте";const roleIndex=categories.indexOf(role);if(roleIndex>=0){categories.splice(roleIndex,1);categories.unshift(role);}
      // Keep explicitly relevant empty clothing/voice visible; never imply data exists.
      
      const buttons=new Map();
      function selectCategory(category){
        selectedCategory=category;
        for(const [key,b] of buttons){b.className=key===category?'active k-character-subsection':'k-character-subsection';b.setAttribute('aria-pressed',String(key===category));}
        clearImages(detail);detail.replaceChildren(make('h2',group.name+' / '+(category==='__brief'?characterUI.brief:category)));
        if(category==='__brief'){
          const txt=briefForCharacter(group);
          const copy=make('button',characterUI.copy,'primary');copy.type='button';
          const message=make('p',undefined,'small');message.setAttribute('role','status');
          const field=make('textarea',undefined,'k-character-brief');field.value=txt;field.readOnly=true;field.rows=18;field.setAttribute('aria-label',characterUI.brief);
          copy.onclick=async()=>{try{await navigator.clipboard.writeText(txt);message.textContent=characterUI.copied;}catch{field.focus();field.select();message.textContent=characterUI.manual;}};
          const jsonText=JSON.stringify(referencePackage(group),null,2);
          const copyJson=make('button',exportSchema.jsonCopy);copyJson.type='button';
          const downloadJson=make('button',exportSchema.jsonDownload);downloadJson.type='button';
          copyJson.onclick=async()=>{try{await navigator.clipboard.writeText(jsonText);message.textContent=exportSchema.jsonCopied;}catch{field.value=jsonText;field.focus();field.select();message.textContent=characterUI.manual;}};
          downloadJson.onclick=()=>{const url=URL.createObjectURL(new Blob([jsonText],{type:'application/json;charset=utf-8'}));const link=make('a');link.href=url;link.download='K-'+group.key.replace(/^id:/,'').replace(/[^a-z0-9.-]/gi,'-')+'-references.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);};
          detail.append(copy,copyJson,downloadJson,message,field);return;
        }
        const cards=group.entries.filter(e=>characterCategory(e)===category);
        if(!cards.length){detail.append(make('p',characterUI.empty,'small'));return;}
        appendGroupedCards(detail,cards.map(e=>({...e,text:e.displayText||e.text,refs:e.displayRefs?e.refs.filter(r=>e.displayRefs.includes(r.ref)):e.refs})));
      }
      for(const category of [...categories,'__brief']){
        const isPlanned=category!=='__brief'&&group.entries.filter(e=>characterCategory(e)===category).every(e=>e.status==='planned');
        const b=make('button',category==='__brief'?characterUI.brief:category,'k-character-subsection');
        if(isPlanned){b.dataset.planned='true';const flag=make('span',plannedLabel,'k-character-planned-flag');b.append(flag);}b.type='button';b.setAttribute('aria-pressed','false');b.onclick=()=>selectCategory(category);buttons.set(category,b);list.append(b);
      }
      list.append(back);
      selectCategory(buttons.has(selectedCategory)?selectedCategory:(categories[0]||'__brief'));
    }
    layout.append(list,detail);root.append(layout);
    if(groups.has(selectedCharacter))selectCharacter(selectedCharacter);else showIndex();
  }
  const episodeNavigation={"series": "Серии", "script": "Сценарий", "tabs": [["k-episode-01-astra-scene1", "Сцена 1 — Ночной Шанхай (рабочее название)"], ["k-episode-01-astra-scene2", "Сцена 2 — Ночная улица"], ["k-episode-01-scenes-01-02", "Авторский черновик"], ["k-episode-01-generation-queue", "Очередь референсов"]], "navLabel": "Сцены серии 1", "heading": "Серия 1"};
  function renderEpisodeScripts(root,entries){
    const cards=new Map([...entries,...(journal.get(episodeNavigation.series)||[])].map(e=>[e.cardId,e]));
    const tabs=episodeNavigation.tabs.filter(([id])=>cards.has(id));
    if(!tabs.length){appendGroupedCards(root,entries,false);return;}
    const layout=make('div',undefined,'k-episode-layout');
    const nav=make('nav',undefined,'k-episode-tabs');nav.setAttribute('aria-label',episodeNavigation.navLabel);
    nav.append(make('h3',episodeNavigation.heading));
    const detail=make('section',undefined,'k-episode-detail');detail.setAttribute('aria-live','polite');
    const buttons=new Map();
    function select(id){
      if(!activeK()||!journal||!layout.isConnected||!cards.has(id))return;
      selectedEpisodeTab=id;
      for(const [key,b] of buttons){b.className=key===id?'active':'';b.setAttribute('aria-pressed',String(key===id));}
      clearImages(detail);detail.replaceChildren();appendCard(detail,cards.get(id));
    }
    for(const [id,label] of tabs){
      const b=make('button',label);b.type='button';b.setAttribute('aria-pressed','false');b.onclick=()=>select(id);buttons.set(id,b);nav.append(b);
    }
    layout.append(nav,detail);root.append(layout);
    select(buttons.has(selectedEpisodeTab)?selectedEpisodeTab:tabs[0][0]);
    const shown=new Set(tabs.map(t=>t[0]));
    for(const entry of entries)if(!shown.has(entry.cardId))appendCard(root,entry);
  }
  function render(){
    wipeRender();if(!activeK())return;
    if(!journal){if(refresh.disabled)suppressEmpty();return;}
    const name=bar.querySelector('button.active')?.textContent.trim();if(!sections.has(name))return;
    const entries=journal.get(name)||[];if(!entries.length)return;
    suppressEmpty();const root=make('div');root.id='k-journal-content';root.append(make('p',entries.length+' записей','small'));content.append(root);
    if(name==='Персонажи'){renderCharacters(root,entries);return;}
    if(name===episodeNavigation.script){renderEpisodeScripts(root,entries);return;}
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
  const globalCopy=make('button',exportSchema.globalButton);globalCopy.type='button';
  actions.append(globalCopy);
  globalCopy.onclick=async()=>{
    if(!activeK())return;
    const value=projectGenerationBrief();
    try{await navigator.clipboard.writeText(value);msg.textContent=exportSchema.globalCopyOk;}
    catch{
      const field=make('textarea');field.value=value;field.readOnly=true;field.rows=12;field.setAttribute('aria-label',exportSchema.globalButton);
      field.style.width='100%';controls.append(field);field.focus();field.select();msg.textContent=exportSchema.globalManual;
      field.addEventListener('blur',()=>field.remove(),{once:true});
    }
  };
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
