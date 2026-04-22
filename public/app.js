/* ── State ─────────────────────────────────────────────────────────────────── */
let project  = null;
let editMode = false;
let _uploadCtx = null;

/* ── DOM refs ──────────────────────────────────────────────────────────────── */
const $name         = document.getElementById('project-name');
const $client       = document.getElementById('project-client');
const $phasesWrap   = document.getElementById('phases-timeline');
const $sections     = document.getElementById('sections-container');
const $fileInput    = document.getElementById('item-file-input');
const $editToggle   = document.getElementById('edit-toggle');
const $modalOverlay = document.getElementById('modal-overlay');
const $modalTitle   = document.getElementById('modal-title');
const $modalBody    = document.getElementById('modal-body');
const $modalConfirm = document.getElementById('modal-confirm');
const $modalCancel  = document.getElementById('modal-cancel');
const $lightbox     = document.getElementById('lightbox');
const $lightboxImg  = document.getElementById('lightbox-img');
const $toast        = document.getElementById('toast');

/* ── File type helpers ─────────────────────────────────────────────────────── */
const IMAGE_EXTS = new Set(['jpg','jpeg','png','gif','webp','svg','bmp']);
const EXT_LABEL  = {pdf:'PDF',doc:'DOC',docx:'DOCX',xls:'XLS',xlsx:'XLSX',ppt:'PPT',pptx:'PPTX',zip:'ZIP',rar:'RAR','7z':'7Z',mp4:'MP4',mov:'MOV',avi:'AVI',mp3:'MP3',wav:'WAV',txt:'TXT',csv:'CSV'};
function extOf(f)       { return (f||'').split('.').pop().toLowerCase(); }
function isImageFile(f) { return IMAGE_EXTS.has(extOf(f)); }
function fileLabel(f)   { const e=extOf(f); return EXT_LABEL[e]||e.toUpperCase()||'FILE'; }

/* ── Utilities ─────────────────────────────────────────────────────────────── */
function esc(s){ return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function fmt(n){ return (parseFloat(n)||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}); }
function fmtDate(iso){ if(!iso)return''; const [y,m,d]=(iso||'').split('-'); return d&&m&&y?`${d}/${m}/${y}`:''; }
function uid(){ return Math.random().toString(36).slice(2,10); }

let _toastTimer;
function toast(msg,type=''){
  $toast.textContent=msg; $toast.className='show'+(type?' '+type:'');
  clearTimeout(_toastTimer);
  _toastTimer=setTimeout(()=>{ $toast.className=''; },3200);
}

/* ── API ───────────────────────────────────────────────────────────────────── */
async function api(method,path,body){
  const opts={method,headers:{}};
  if(body){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(body);}
  const res=await fetch('/api'+path,opts);
  const data=await res.json();
  if(!res.ok) throw new Error(data.error||'Request failed');
  return data;
}

/* ── Load & render ─────────────────────────────────────────────────────────── */
async function load(){
  project=await api('GET','/project');
  document.getElementById('page-title').textContent=project.name||'Painel do Projeto';
  render();
}
function render(){
  $name.textContent   = project.name   || '';
  $client.textContent = project.client || '';
  renderPhases();
  renderSections();
}

/* ── Edit mode toggle ──────────────────────────────────────────────────────── */
$editToggle.addEventListener('click',()=>{
  editMode=!editMode;
  document.body.classList.toggle('edit-mode', editMode);
  document.body.classList.toggle('view-mode', !editMode);
  $editToggle.classList.toggle('active', editMode);
  $editToggle.title       = editMode ? 'Sair do modo de edição' : 'Editar projeto';
  $editToggle.textContent = editMode ? '✕' : '✏';
  $name.contentEditable   = editMode ? 'true' : 'false';
  $client.contentEditable = editMode ? 'true' : 'false';
  render();
});

/* ── Save ──────────────────────────────────────────────────────────────────── */
document.getElementById('btn-save').addEventListener('click',async()=>{
  project.name   = $name.textContent.trim()   || project.name;
  project.client = $client.textContent.trim() || '';
  try{
    project=await api('PUT','/project',project);
    document.getElementById('page-title').textContent=project.name;
    toast('Salvo com sucesso','success');
  }catch(err){ toast(err.message,'error'); }
});

/* ── Phases ────────────────────────────────────────────────────────────────── */
function renderPhases(){
  $phasesWrap.innerHTML='';
  if(!project.phases?.length){ $phasesWrap.innerHTML='<span class="phase-empty">Nenhuma fase cadastrada.</span>'; return; }
  project.phases.forEach((ph,i)=>{
    const cls  = ph.status==='completed'?'done':ph.status==='in-progress'?'active':'pending';
    const lbl  = {completed:'Concluído','in-progress':'Em andamento',pending:'Pendente'}[ph.status]||ph.status;
    const icon = cls==='done'?'✓':cls==='active'?'◉':i+1;
    const div=document.createElement('div');
    div.className=`phase-item ${cls}`;
    div.innerHTML=`
      <div class="phase-dot">${icon}</div>
      <div class="phase-label">${esc(ph.name)}</div>
      ${ph.date?`<div class="phase-date">${fmtDate(ph.date)}</div>`:''}
      <span class="phase-pill">${lbl}</span>
      <div class="phase-actions edit-only">
        <button class="btn-icon" data-action="edit-phase" data-idx="${i}">✎</button>
        <button class="btn-icon" data-action="del-phase"  data-idx="${i}">✕</button>
      </div>`;
    $phasesWrap.appendChild(div);
  });
}
$phasesWrap.addEventListener('click',e=>{
  const btn=e.target.closest('[data-action]'); if(!btn)return;
  const idx=parseInt(btn.dataset.idx);
  if(btn.dataset.action==='del-phase'){
    if(!window.confirm('Quer mesmo excluir esta fase?')) return;
    project.phases.splice(idx,1); renderPhases();
    api('PUT','/project',project).catch(err=>toast(err.message,'error'));
  }
  if(btn.dataset.action==='edit-phase'){
    openModal('Editar Fase',phaseFormHtml(project.phases[idx]),async data=>{
      project.phases[idx]={...project.phases[idx],...data}; renderPhases();
      try{ project=await api('PUT','/project',project); }catch(err){ toast(err.message,'error'); }
    });
  }
});
document.querySelector('[data-target="phases"]').addEventListener('click',()=>{
  openModal('Adicionar Fase',phaseFormHtml(),async data=>{
    (project.phases=project.phases||[]).push(data);
    renderPhases();
    try{ project=await api('PUT','/project',project); }catch(err){ toast(err.message,'error'); }
  });
});

/* ════════════════════════════════════════════════════════════════════════════
   DYNAMIC SECTIONS
   ════════════════════════════════════════════════════════════════════════════ */

function renderSections(){
  $sections.innerHTML='';
  (project.sections||[]).forEach((sec,si)=>{ $sections.appendChild(buildSectionEl(sec,si)); });
}

function buildSectionEl(sec,si){
  const block=document.createElement('div');
  block.className='section-block';
  block.dataset.si=si;

  /* ── Section heading ── */
  const heading=document.createElement('div');
  heading.className='section-heading';
  heading.innerHTML=`
    <div class="section-icon" style="cursor:${editMode?'pointer':'default'}" data-action="edit-icon" data-si="${si}">${esc(sec.icon||'📋')}</div>
    <h2 class="section-title" contenteditable="${editMode?'true':'false'}" data-si="${si}">${esc(sec.title)}</h2>
    <button class="btn-add edit-only" data-action="add-row" data-si="${si}">+ Adicionar Linha</button>
    <button class="section-del-btn edit-only" data-action="del-section" data-si="${si}" title="Excluir seção">✕</button>`;

  /* ── Filter (view mode only) ── */
  const filterWrap=document.createElement('div');
  filterWrap.className='filter-wrap view-only';
  filterWrap.innerHTML=`<button class="filter-btn" title="Filtrar linhas">🔍</button><input class="filter-input hidden" type="text" placeholder="Filtrar…" />`;
  heading.appendChild(filterWrap);
  const filterBtn=filterWrap.querySelector('.filter-btn');
  const filterInput=filterWrap.querySelector('.filter-input');
  filterBtn.addEventListener('click',()=>{
    filterInput.classList.toggle('hidden');
    if(!filterInput.classList.contains('hidden')) filterInput.focus(); else { filterInput.value=''; applyFilter(''); }
  });
  filterInput.addEventListener('input',()=>applyFilter(filterInput.value));
  function applyFilter(q){
    const tbody=block.querySelector('tbody'); if(!tbody)return;
    const t=q.toLowerCase().trim();
    tbody.querySelectorAll('tr').forEach(tr=>{ tr.style.display=!t||[...tr.querySelectorAll('td')].some(td=>td.textContent.toLowerCase().includes(t))?'':'none'; });
  }

  /* save title on blur */
  heading.querySelector('.section-title').addEventListener('blur',e=>{
    project.sections[si].title = e.target.textContent.trim() || project.sections[si].title;
  });
  heading.addEventListener('click',e=>{
    const btn=e.target.closest('[data-action]'); if(!btn)return;
    const s=parseInt(btn.dataset.si);
    if(btn.dataset.action==='edit-icon')  editIcon(s);
    if(btn.dataset.action==='add-row')    addRow(s);
    if(btn.dataset.action==='del-section') deleteSection(s);
  });
  block.appendChild(heading);

  /* ── Table ── */
  const wrap=document.createElement('div');
  wrap.className='table-wrap';
  const table=document.createElement('table');
  table.appendChild(buildThead(sec,si));
  table.appendChild(buildTbody(sec,si));
  table.appendChild(buildTfoot(sec));
  wrap.appendChild(table);
  block.appendChild(wrap);
  return block;
}

/* ── Table head ── */
function buildThead(sec,si){
  const thead=document.createElement('thead');
  const tr=document.createElement('tr');

  sec.columns.forEach((col,ci)=>{
    const th=document.createElement('th');
    th.innerHTML=`
      <span class="col-label" contenteditable="${editMode?'true':'false'}"
            data-si="${si}" data-ci="${ci}">${esc(col.label)}</span>
      ${col.type==='status'?`<button class="col-opts-btn edit-only" data-action="edit-status-opts" data-si="${si}" data-ci="${ci}" title="Editar opções de status">⚙</button>`:''}
      <button class="col-del edit-only" data-action="del-col" data-si="${si}" data-ci="${ci}" title="Remover coluna">×</button>`;
    th.querySelector('.col-label').addEventListener('blur',e=>{
      project.sections[si].columns[ci].label = e.target.textContent.trim() || col.label;
    });
    tr.appendChild(th);
  });

  /* + add column (edit only) */
  const thAdd=document.createElement('th');
  thAdd.className='edit-only';
  thAdd.innerHTML=`<button class="col-add-btn" data-action="add-col" data-si="${si}" title="Adicionar coluna">+</button>`;
  tr.appendChild(thAdd);

  /* files column header */
  const thFiles=document.createElement('th');
  thFiles.innerHTML='<span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--text-faint)">Anexo</span>';
  tr.appendChild(thFiles);

  /* delete row column header */
  const thDel=document.createElement('th');
  thDel.className='edit-only';
  tr.appendChild(thDel);

  thead.appendChild(tr);

  /* header event delegation */
  thead.addEventListener('click',e=>{
    const btn=e.target.closest('[data-action]'); if(!btn)return;
    const s=parseInt(btn.dataset.si), c=parseInt(btn.dataset.ci);
    if(btn.dataset.action==='del-col') deleteColumn(s,c);
    if(btn.dataset.action==='add-col') addColumn(s);
    if(btn.dataset.action==='edit-status-opts') editStatusOptions(s,c);
  });
  return thead;
}

/* ── Table body ── */
function buildTbody(sec,si){
  const tbody=document.createElement('tbody');
  if(!sec.rows?.length){
    const tr=document.createElement('tr');
    const td=document.createElement('td');
    td.colSpan=sec.columns.length+3;
    td.className='table-empty';
    td.style.padding='14px';
    td.textContent='Nenhuma linha ainda.';
    tr.appendChild(td); tbody.appendChild(tr);
    return tbody;
  }

  sec.rows.forEach((row,ri)=>{
    const tr=document.createElement('tr');

    sec.columns.forEach(col=>{
      const td=document.createElement('td');
      const val=row[col.key]||'';

      if(col.type==='status'){
        const opts=(col.options||['pending','completed','cancelled']);
        const lbls=col.labels||{};
        td.innerHTML=`<select class="status-badge ${val||opts[0]}" onchange="onDynStatus(this,${si},${ri},'${col.key}')">
          ${opts.map(o=>`<option value="${o}"${o===val?' selected':''}>${esc(lbls[o]||o)}</option>`).join('')}
        </select>`;
      } else {
        const view = col.type==='currency' && val ? fmt(val) : esc(val);
        td.innerHTML=`<span class="editable-cell" contenteditable="${editMode?'true':'false'}"
          data-si="${si}" data-ri="${ri}" data-key="${col.key}"
          data-type="${col.type}">${editMode ? esc(val) : view}</span>`;
        const span=td.querySelector('.editable-cell');
        span.addEventListener('blur',e=>{
          project.sections[si].rows[ri][col.key]=e.target.textContent.trim();
          if(col.type==='currency') rebuildFooter(si);
        });
        span.addEventListener('keydown',e=>{ if(e.key==='Enter'){e.preventDefault();e.target.blur();} });
        span.addEventListener('click',()=>{
          if(!editMode && val) showTextModal(col.label, col.type==='currency'?fmt(val):val);
        });
      }
      tr.appendChild(td);
    });

    /* files cell */
    const tdFiles=document.createElement('td');
    tdFiles.innerHTML=fileChipsHtml(row.files||[],si,ri);
    tr.appendChild(tdFiles);

    /* delete row (edit-only) */
    const tdDel=document.createElement('td');
    tdDel.className='edit-only';
    tdDel.innerHTML=`<button class="btn-icon" data-action="del-row" data-si="${si}" data-ri="${ri}">✕</button>`;
    tdDel.querySelector('button').addEventListener('click',()=>deleteRow(si,ri));
    tr.appendChild(tdDel);

    /* file chip events */
    tdFiles.addEventListener('click',e=>{
      const btn=e.target.closest('[data-action]'); if(!btn)return;
      const s=parseInt(btn.dataset.si),r=parseInt(btn.dataset.ri),fi=parseInt(btn.dataset.fidx);
      if(btn.dataset.action==='add-file')  triggerUpload(s,r);
      if(btn.dataset.action==='del-file')  confirmDeleteFile(s,r,fi);
      if(btn.dataset.action==='view-file'){
        const f=project.sections[s].rows[r].files?.[fi];
        if(f) openLightbox(f.url);
      }
    });

    tbody.appendChild(tr);
  });
  return tbody;
}

/* ── Table footer (sum of currency columns) ── */
function buildTfoot(sec){
  const tfoot=document.createElement('tfoot');
  const hasCurrency=sec.columns.some(c=>c.type==='currency');
  if(!hasCurrency) return tfoot;

  const tr=document.createElement('tr');
  sec.columns.forEach(col=>{
    const td=document.createElement('td');
    if(col.type==='currency'){
      const sum=(sec.rows||[]).reduce((a,r)=>a+(parseFloat(r[col.key])||0),0);
      td.className='total-value';
      td.textContent=sum>0?fmt(sum):'—';
    } else {
      td.className='total-label';
      td.textContent=col===sec.columns[0]?'Total (R$)':'';
    }
    tr.appendChild(td);
  });
  /* empty cells for files, del */
  tr.appendChild(Object.assign(document.createElement('td'),{className:'edit-only'}));
  tr.appendChild(Object.assign(document.createElement('td'),{className:'edit-only'}));
  tfoot.appendChild(tr);
  return tfoot;
}

/* Rebuild just the footer of a section without full re-render */
function rebuildFooter(si){
  const block=[...$sections.querySelectorAll('.section-block')][si];
  if(!block)return;
  const old=block.querySelector('tfoot');
  const neo=buildTfoot(project.sections[si]);
  if(old) old.replaceWith(neo); else block.querySelector('table').appendChild(neo);
}

window.onDynStatus=function(sel,si,ri,key){
  sel.className=`status-badge ${sel.value}`;
  project.sections[si].rows[ri][key]=sel.value;
};

/* ── Section / column / row CRUD ─────────────────────────────────────────── */

function deleteSection(si){
  if(!window.confirm(`Excluir seção "${project.sections[si].title}"?`)) return;
  project.sections.splice(si,1);
  renderSections();
}

function editIcon(si){
  if(!editMode) return;
  openModal('Alterar Ícone',`
    <div class="form-group"><label>Emoji / Ícone</label>
      <input id="f-icon" value="${esc(project.sections[si].icon||'📋')}" placeholder="Cole um emoji…" style="font-size:20px;text-align:center" maxlength="4" />
    </div>`,
  data=>{ project.sections[si].icon=data.icon||project.sections[si].icon; renderSections(); },
  {confirmLabel:'Salvar',skipNameRequired:true});
}

function editStatusOptions(si,ci){
  const col=project.sections[si].columns[ci];
  const opts=col.options||[];
  const lbls=col.labels||{};
  const current=opts.map(o=>lbls[o]||o).join('\n');
  openModal('Opções de Status',`
    <div class="form-group">
      <label>Uma opção por linha</label>
      <textarea id="f-opts" rows="6" placeholder="Aguardando\nEm andamento\nConcluído\nCancelado" style="resize:vertical">${esc(current)}</textarea>
    </div>`,
  data=>{
    const newLabels=(data.opts||'').split('\n').map(s=>s.trim()).filter(Boolean);
    if(!newLabels.length) return;
    const SLUG_MAP={'aguardando':'pending','pendente':'pending','em andamento':'in-progress','em progresso':'in-progress','concluído':'completed','concluido':'completed','finalizado':'completed','cancelado':'cancelled','entregue':'delivered','negociado':'negotiated','pedido':'ordered'};
    const newOpts=newLabels.map((lbl,i)=>{
      const existing=opts.find(o=>(lbls[o]||o)===lbl); if(existing) return existing;
      const slug=SLUG_MAP[lbl.toLowerCase()]; if(slug) return slug;
      return lbl.toLowerCase().replace(/\s+/g,'-').replace(/[^a-z0-9-]/g,'')||`opt${i}`;
    });
    const newLbls={};
    newOpts.forEach((o,i)=>{ newLbls[o]=newLabels[i]; });
    project.sections[si].columns[ci].options=newOpts;
    project.sections[si].columns[ci].labels=newLbls;
    project.sections[si].rows.forEach(row=>{ if(!newOpts.includes(row[col.key])) row[col.key]=newOpts[0]; });
    renderSections();
  },{confirmLabel:'Salvar',skipNameRequired:true});
}

function addColumn(si){
  openModal('Adicionar Coluna',`
    <div class="form-group"><label>Nome da Coluna</label><input id="f-name" placeholder="ex: Fornecedor" /></div>
    <div class="form-group"><label>Tipo</label>
      <select id="f-type">
        <option value="text">Texto</option>
        <option value="currency">Moeda (soma no rodapé)</option>
        <option value="status">Status (etiqueta)</option>
      </select>
    </div>`,
  data=>{
    if(!data.name) return;
    const key='col_'+uid();
    const col={key,label:data.name,type:data.type||'text'};
    if(col.type==='status') col.options=['pending','in-progress','completed','cancelled'];
    project.sections[si].columns.push(col);
    project.sections[si].rows.forEach(r=>{ r[key]=''; });
    renderSections();
  });
}

function deleteColumn(si,ci){
  const sec=project.sections[si];
  if(sec.columns.length<=1){ toast('É necessário ao menos uma coluna','error'); return; }
  if(!window.confirm(`Quer mesmo excluir a coluna "${sec.columns[ci].label}"?`)) return;
  const key=sec.columns[ci].key;
  sec.columns.splice(ci,1);
  sec.rows.forEach(r=>delete r[key]);
  renderSections();
}

function addRow(si){
  const sec=project.sections[si];
  const row={files:[]};
  sec.columns.forEach(col=>{ row[col.key]=col.type==='status'?(col.options?.[0]||'pending'):''; });
  (sec.rows=sec.rows||[]).push(row);
  renderSections();
}

function deleteRow(si,ri){
  if(!window.confirm('Quer mesmo excluir esta linha?')) return;
  project.sections[si].rows.splice(ri,1);
  renderSections();
}

document.getElementById('btn-add-section').addEventListener('click',()=>{
  openModal('Nova Seção',`
    <div class="form-group"><label>Título</label><input id="f-name" placeholder="ex: Orçamento, Equipe, Equipamentos…" /></div>
    <div class="form-group"><label>Ícone (emoji)</label><input id="f-icon" placeholder="📦" style="font-size:18px;text-align:center" maxlength="4" /></div>`,
  async data=>{
    const sec={
      id:uid(), title:data.name, icon:data.icon||'📋',
      columns:[
        {key:'col_'+uid(),label:'Item',type:'text'},
        {key:'col_'+uid(),label:'Valor',type:'currency'},
        {key:'col_'+uid(),label:'Status',type:'status',options:['pending','in-progress','completed','cancelled'],labels:{pending:'Pendente','in-progress':'Em andamento',completed:'Concluído',cancelled:'Cancelado'}},
        {key:'col_'+uid(),label:'Notas',type:'text'},
      ],
      rows:[]
    };
    const emptyRow={files:[]};
    sec.columns.forEach(col=>{ emptyRow[col.key]=col.type==='status'?(col.options?.[0]||'pending'):''; });
    sec.rows.push(emptyRow);
    (project.sections=project.sections||[]).push(sec);
    renderSections();
    try{ project=await api('PUT','/project',project); }catch(err){ toast(err.message,'error'); }
  });
});

/* ── File chips ─────────────────────────────────────────────────────────────── */
function fileChipsHtml(files,si,ri){
  const chips=(files||[]).map((f,fi)=>{
    const isImg=f.isImage??isImageFile(f.filename);
    const label=fileLabel(f.originalName||f.filename);
    const ext  =extOf(f.originalName||f.filename);
    const title=esc(f.title||f.originalName||f.filename);
    if(isImg) return `<span class="file-chip is-image" style="background-image:url('${esc(f.url)}')" title="${title}" data-action="view-file" data-si="${si}" data-ri="${ri}" data-fidx="${fi}"><button class="chip-del" data-action="del-file" data-si="${si}" data-ri="${ri}" data-fidx="${fi}">✕</button></span>`;
    return `<a class="file-chip is-file ${ext||'file'}" href="${esc(f.url)}" target="_blank" title="${title}" data-si="${si}" data-ri="${ri}" data-fidx="${fi}">${esc(label)}<button class="chip-del" data-action="del-file" data-si="${si}" data-ri="${ri}" data-fidx="${fi}">✕</button></a>`;
  }).join('');
  return `<div class="item-files">${chips}<button class="file-chip-add" data-action="add-file" data-si="${si}" data-ri="${ri}" title="Anexar arquivo">+</button></div>`;
}

function triggerUpload(si,ri){ _uploadCtx={si,ri}; $fileInput.value=''; $fileInput.click(); }

$fileInput.addEventListener('change',async function(){
  const files=Array.from(this.files); if(!files.length||!_uploadCtx)return;
  this.value='';
  const{si,ri}=_uploadCtx; _uploadCtx=null;
  const row=project.sections[si]?.rows[ri]; if(!row)return;

  for(const file of files){
    const info=await promptFileInfo(file); if(info===null)continue;
    toast(`Enviando ${file.name}…`);
    const fd=new FormData();
    fd.append('title',info.title); fd.append('description',info.description); fd.append('file',file);
    try{
      const res=await fetch('/api/project/files',{method:'POST',body:fd});
      const data=await res.json();
      if(!res.ok) throw new Error(data.error||'Falha no envio');
      (row.files=row.files||[]).push(data);
      await api('PUT','/project',project);
      toast(`Enviado: ${file.name}`,'success');
    }catch(err){ toast(`Falha: ${err.message}`,'error'); }
  }
  renderSections();
});

async function confirmDeleteFile(si,ri,fidx){
  const row=project.sections[si]?.rows[ri];
  const f=row?.files?.[fidx]; if(!f)return;
  if(!window.confirm(`Remover "${f.title||f.originalName||f.filename}" do FTP?`))return;
  try{
    await api('DELETE',`/project/files/${f.filename}`);
    row.files.splice(fidx,1);
    await api('PUT','/project',project);
    renderSections();
    toast('Arquivo removido','success');
  }catch(err){ toast(err.message,'error'); }
}

function promptFileInfo(file){
  return new Promise(resolve=>{
    const isImg=file.type.startsWith('image/');
    const ext=extOf(file.name)||'file';
    let url=isImg?URL.createObjectURL(file):null;
    const preview=isImg
      ?`<div class="img-preview-wrap"><img src="${url}" /></div>`
      :`<div class="img-preview-wrap" style="background:#f8f7f5;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;"><div class="file-type-badge ${ext}">${fileLabel(file.name)}</div><div style="font-size:12px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:90%">${esc(file.name)}</div></div>`;
    openModal(`Anexar: ${file.name}`,`${preview}
      <div class="form-group"><label>Título</label><input id="f-title" placeholder="ex: Nota Fiscal · Abril 2026" /></div>
      <div class="form-group"><label>Descrição</label><textarea id="f-description" rows="2" placeholder="Observações (opcional)…"></textarea></div>`,
    data=>{ if(url)URL.revokeObjectURL(url); resolve({title:data.title||'',description:data.description||''}); },
    {confirmLabel:'Enviar',skipNameRequired:true,onCancel:()=>{ if(url)URL.revokeObjectURL(url); resolve(null); }});
  });
}

/* ── Form helpers ──────────────────────────────────────────────────────────── */
const STATUS_PT={'pending':'Pendente','in-progress':'Em andamento','completed':'Concluído'};
function phaseFormHtml(ph={}){ return `
  <div class="form-group"><label>Nome da Fase</label><input id="f-name" value="${esc(ph.name||'')}" placeholder="ex: Planejamento" /></div>
  <div class="form-group"><label>Data</label><input id="f-date" type="date" value="${ph.date||''}" /></div>
  <div class="form-group"><label>Status</label>
    <select id="f-status">${['pending','in-progress','completed'].map(s=>`<option value="${s}"${s===(ph.status||'pending')?' selected':''}>${STATUS_PT[s]||s}</option>`).join('')}</select>
  </div>`;}

function collectForm(){ const d={}; $modalBody.querySelectorAll('[id^="f-"]').forEach(el=>{ d[el.id.slice(2)]=el.value.trim(); }); return d; }
function showTextModal(label,text){ openModal(label,`<p style="white-space:pre-wrap;word-break:break-word;line-height:1.7;font-size:14px">${esc(text)}</p>`,null,{skipNameRequired:true,hideCancel:true,hideConfirm:true}); }

/* ── Modal ─────────────────────────────────────────────────────────────────── */
let _modalCb=null,_modalOpts={};
function openModal(title,html,onConfirm,opts={}){
  $modalTitle.textContent=title; $modalBody.innerHTML=html;
  $modalConfirm.textContent=opts.confirmLabel||'Adicionar';
  $modalCancel.style.display=opts.hideCancel?'none':'';
  $modalConfirm.style.display=opts.hideConfirm?'none':'';
  _modalCb=onConfirm; _modalOpts=opts;
  $modalOverlay.classList.remove('hidden');
  setTimeout(()=>$modalBody.querySelector('input,select,textarea')?.focus(),60);
}
$modalConfirm.addEventListener('click',()=>{
  const data=collectForm();
  if(!_modalOpts.skipNameRequired&&!data.name){
    toast('Fill in the name to continue','error');
    $modalBody.querySelector('input')?.focus();
    return;
  }
  try{
    if(_modalCb) _modalCb(data);
    closeModal();
  }catch(err){
    console.error('Modal error:',err);
    toast(err.message||'Algo deu errado','error');
  }
});
$modalCancel.addEventListener('click',()=>{ if(_modalOpts.onCancel)_modalOpts.onCancel(); closeModal(); });
document.getElementById('modal-close-x').addEventListener('click',()=>{ if(_modalOpts.onCancel)_modalOpts.onCancel(); closeModal(); });
$modalOverlay.addEventListener('click',e=>{ if(e.target===$modalOverlay){if(_modalOpts.onCancel)_modalOpts.onCancel();closeModal();} });
function closeModal(){ $modalOverlay.classList.add('hidden'); _modalCb=null; _modalOpts={}; }

/* ── Lightbox ──────────────────────────────────────────────────────────────── */
function openLightbox(url){ $lightboxImg.src=url; $lightbox.classList.remove('hidden'); }
document.getElementById('lightbox-close').addEventListener('click',()=>$lightbox.classList.add('hidden'));
$lightbox.addEventListener('click',e=>{ if(e.target===$lightbox)$lightbox.classList.add('hidden'); });
document.addEventListener('keydown',e=>{ if(e.key==='Escape'){$lightbox.classList.add('hidden');closeModal();} });

/* ── Boot ──────────────────────────────────────────────────────────────────── */
load();
