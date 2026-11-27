import { DEFAULT_PRODUCTS, DEFAULT_SETTINGS, loadStudioData, publishStoreData, saveStoreData } from './store-data.js';

const $ = (selector, root=document) => root.querySelector(selector);
const boot = await loadStudioData();
const data = boot.localData || boot.sharedData || { products:structuredClone(DEFAULT_PRODUCTS), settings:{ ...DEFAULT_SETTINGS } };
const app = { products:data.products, settings:data.settings, activeView:'overview', editing:null, pending:{} };
const form = $('#product-form');
const dialog = $('#product-dialog');
const settingsForm = $('#settings-form');

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}

function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('visible');
  setTimeout(() => el.classList.remove('visible'), 3000);
}

function persist(message='Changes saved in this browser.') {
  const ok = saveStoreData(app);
  if (ok) {
    toast('Saved here. Publishing to GitHub…');
    publishStoreData(app).then(result => {
      toast(result.message || message);
      if(result.ok)$('#sync-conflict').hidden=true;
    });
  }
  else toast('Browser storage is full. Export your content or use smaller product images.');
  return ok;
}

function sameContent(first, second) {
  return JSON.stringify(first.products)===JSON.stringify(second.products)
    && JSON.stringify(first.settings)===JSON.stringify(second.settings);
}

function showSyncConflict() {
  if (!boot.sharedData || !boot.localData || sameContent(boot.sharedData,boot.localData)) return;
  const panel=$('#sync-conflict');
  panel.hidden=false;
  $('#use-shared').addEventListener('click',()=>{
    app.products=structuredClone(boot.sharedData.products);
    app.settings={...boot.sharedData.settings};
    saveStoreData(app);
    panel.hidden=true;
    renderProducts();
    fillSettings();
    toast('Loaded the shared GitHub version.');
  });
  $('#publish-local').addEventListener('click',async()=>{
    const result=await publishStoreData(app);
    toast(result.message);
    if(result.ok)panel.hidden=true;
  });
}

function money(value) {
  return value == null ? 'Price not set' : new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(value);
}

function renderProducts() {
  const query = ($('#product-search').value || '').trim().toLowerCase();
  const status = $('#status-filter').value;
  const matches = app.products.filter(p => (status==='all' || p.status===status) && (!query || `${p.name} ${p.sku} ${p.collection}`.toLowerCase().includes(query)));
  const rows = list => list.map(p => `<article class="product-row"><img src="${escapeHtml(p.front)}" alt=""><div><strong>${escapeHtml(p.name)}</strong><small>${escapeHtml(p.collection||'No collection')} · SKU ${escapeHtml(p.sku||'not set')}</small></div><span class="product-price">${money(p.price)}</span><span class="status-pill ${escapeHtml(p.status)}">${escapeHtml(p.status)}</span><div class="row-actions"><button type="button" data-move="-1" data-id="${escapeHtml(p.id)}" aria-label="Move ${escapeHtml(p.name)} earlier">↑</button><button type="button" data-move="1" data-id="${escapeHtml(p.id)}" aria-label="Move ${escapeHtml(p.name)} later">↓</button><button type="button" data-edit="${escapeHtml(p.id)}">Edit</button>${p.status==='archived'?'':`<button type="button" data-archive="${escapeHtml(p.id)}">Archive</button>`}</div></article>`).join('');
  $('#overview-products').innerHTML = rows(app.products.slice(0,5)) || '<p class="muted">Your product library is empty.</p>';
  $('#products-table').innerHTML = rows(matches) || '<p class="muted">No products match these filters.</p>';
  document.querySelectorAll('[data-edit]').forEach(button => button.addEventListener('click', () => openProduct(app.products.find(p=>p.id===button.dataset.edit))));
  document.querySelectorAll('[data-archive]').forEach(button => button.addEventListener('click', () => archiveProduct(button.dataset.archive)));
  document.querySelectorAll('[data-move]').forEach(button => button.addEventListener('click', () => moveProduct(button.dataset.id,Number(button.dataset.move))));
  $('#metric-total').textContent = app.products.filter(p=>p.status!=='archived').length;
  $('#metric-published').textContent = app.products.filter(p=>p.status==='published').length;
  $('#metric-priced').textContent = app.products.filter(p=>p.status==='published' && p.price!=null).length;
  $('#metric-setup').textContent = app.products.filter(p=>p.status==='published' && (p.price==null || !p.sizes?.length || !p.sizes.some(size=>(p.inventory||[]).some(row=>row.size===size && row.stock>0)))).length;
}

function setField(name, value) {
  const field = form.elements.namedItem(name);
  if (field) field.value = value ?? '';
}

function openProduct(product=null) {
  app.editing = product;
  app.pending = {};
  form.reset();
  $('#form-title').textContent = product ? 'Edit product' : 'Add product';
  $('#product-message').textContent = '';
  $('#archive-product').hidden = !product;
  setField('id',product?.id||'');
  setField('name',product?.name||'');
  setField('collection',product?.collection||app.settings.edition||'First Edition');
  setField('category',product?.category||'Oversized T-shirt');
  setField('sku',product?.sku||'');
  setField('status',product?.status||'published');
  setField('price',product?.price??'');
  setField('mrp',product?.mrp??'');
  setField('badge',product?.badge||'');
  setField('description',product?.description||'');
  setField('sizes',(product?.sizes||[]).join(', '));
  setField('stock',(product?.inventory||[]).map(row=>row.stock??0).join(', '));
  setField('rotationDirection',product?.rotationDirection??-1);
  setField('scale',product?.alignment?.scale??1);
  setField('offsetX',product?.alignment?.offsetX??0);
  setField('offsetY',product?.alignment?.offsetY??0);
  for (const key of ['front','side']) {
    $(`#${key}-preview`).src = product?.[key] || '';
    $(`#${key}-meta`).textContent = product?.[key] ? 'Current image · choose to replace' : 'Choose an image';
    form.elements.namedItem(`${key}File`).value = '';
  }
  dialog.showModal();
}

async function optimizeImage(file) {
  const bitmap = await createImageBitmap(file);
  const maxSide = 1100;
  const ratio = Math.min(1,maxSide/Math.max(bitmap.width,bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1,Math.round(bitmap.width*ratio));
  canvas.height = Math.max(1,Math.round(bitmap.height*ratio));
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
  bitmap.close();
  const value = canvas.toDataURL('image/webp',0.82);
  if (value.length > 1_500_000) throw new Error('This image is too large for browser preview storage. Choose a smaller image.');
  return value;
}

for (const key of ['front','side']) {
  form.elements.namedItem(`${key}File`).addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 8*1024*1024) {
      event.target.value = '';
      $('#product-message').textContent = 'Choose a PNG, JPEG or WebP image under 8 MB.';
      return;
    }
    try {
      app.pending[key] = await optimizeImage(file);
      $(`#${key}-preview`).src = app.pending[key];
      $(`#${key}-meta`).textContent = `${file.name} · optimized for this browser`;
    } catch (error) {
      event.target.value = '';
      $('#product-message').textContent = error.message || 'This browser could not prepare the image.';
    }
  });
}

form.addEventListener('submit', event => {
  event.preventDefault();
  const message = $('#product-message');
  message.textContent = '';
  const values = Object.fromEntries(new FormData(form));
  const old = app.editing || {};
  const name = values.name.trim();
  const price = values.price==='' ? null : Number(values.price);
  const mrp = values.mrp==='' ? null : Number(values.mrp);
  const sizes = [...new Set(values.sizes.split(',').map(x=>x.trim()).filter(Boolean))];
  const stockNumbers = values.stock.split(',').map(x=>x.trim()===''?0:Number(x.trim()));
  if (!name) { message.textContent='Add a product name.'; return; }
  if ((price!==null && (!Number.isFinite(price)||price<0)) || (mrp!==null && (!Number.isFinite(mrp)||mrp<0))) { message.textContent='Enter valid non-negative INR prices.'; return; }
  if (mrp!==null && price!==null && mrp<price) { message.textContent='MRP cannot be lower than the selling price.'; return; }
  if (sizes.length>20 || sizes.some(size=>size.length>24) || stockNumbers.some(stock=>!Number.isSafeInteger(stock)||stock<0)) { message.textContent='Check the size list and use a non-negative whole stock count for each size.'; return; }
  if (!old.front && !app.pending.front || !old.side && !app.pending.side) { message.textContent='Add both a front and side product view.'; return; }
  const slug = values.name.toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  if (app.products.some(p=>p.id!==old.id && p.slug===slug)) { message.textContent='That product name creates a duplicate URL slug.'; return; }
  const sku=values.sku.trim().toUpperCase();
  if (sku && app.products.some(p=>p.id!==old.id && (p.sku||'').toUpperCase()===sku)) { message.textContent='That SKU is already assigned to another product.'; return; }
  const inventory = sizes.map((size,index)=>({size,stock:stockNumbers[index]??0}));
  const next = {
    ...old,
    id:old.id||`sikka-${crypto.randomUUID()}`,
    name,slug,collection:values.collection.trim(),category:values.category.trim(),sku,
    status:['published','draft','archived'].includes(values.status)?values.status:'draft',
    price,mrp,badge:values.badge.trim(),description:values.description.trim(),sizes,inventory,
    front:app.pending.front||old.front,side:app.pending.side||old.side,
    rotationDirection:Number(values.rotationDirection)<0?-1:1,
    alignment:{scale:Math.min(1.4,Math.max(.6,Number(values.scale)||1)),offsetX:Math.min(80,Math.max(-80,Number(values.offsetX)||0)),offsetY:Math.min(80,Math.max(-80,Number(values.offsetY)||0))}
  };
  const index = app.products.findIndex(p=>p.id===old.id);
  if (index<0) app.products.push(next); else app.products[index]=next;
  if (!persist('Product saved.')) return;
  dialog.close();
  renderProducts();
});

function archiveProduct(id) {
  if (!confirm('Archive this product? It will no longer show on the storefront.')) return false;
  const item=app.products.find(p=>p.id===id);
  if (!item) return false;
  item.status='archived';
  if(!persist('Product archived.'))return false;
  renderProducts();
  return true;
}

function moveProduct(id,step) {
  const from=app.products.findIndex(product=>product.id===id),to=from+step;
  if(from<0||to<0||to>=app.products.length)return;
  [app.products[from],app.products[to]]=[app.products[to],app.products[from]];
  if(persist('Product order updated.'))renderProducts();
}

function fillSettings() {
  for (const [key,value] of Object.entries(app.settings)) {
    const field=settingsForm.elements.namedItem(key);
    if (field) field.value=value;
  }
}

settingsForm.addEventListener('submit', event => {
  event.preventDefault();
  app.settings={...DEFAULT_SETTINGS,...app.settings,...Object.fromEntries(new FormData(settingsForm))};
  if (app.settings.instagram && !app.settings.instagram.startsWith('@')) app.settings.instagram=`@${app.settings.instagram.replace(/^https?:\/\/www\.instagram\.com\//,'').replaceAll('/','')}`;
  if (persist('Storefront updated. Open the store to see your changes.')) fillSettings();
});

function exportContent() {
  const blob=new Blob([JSON.stringify({version:1,products:app.products,settings:app.settings},null,2)],{type:'application/json'});
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);
  link.download='sikka-showcase-content.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

$('#export-data').addEventListener('click',exportContent);
$('#import-data').addEventListener('change',async event=>{
  const file=event.target.files[0];
  if (!file) return;
  try {
    if (file.size>10*1024*1024) throw new Error('Choose a content file under 10 MB.');
    const imported=JSON.parse(await file.text());
    if (!Array.isArray(imported.products)||!imported.settings||typeof imported.settings!=='object') throw new Error('This file does not contain SIKKA showcase content.');
    app.products=imported.products;
    app.settings={...DEFAULT_SETTINGS,...imported.settings};
    if (persist('Showcase content imported.')) { renderProducts(); fillSettings(); }
  } catch (error) { toast(error.message||'Could not import this content file.'); }
  event.target.value='';
});

$('#reset-data').addEventListener('click',()=>{
  if (!confirm('Reset products and storefront settings to the original SIKKA showcase? This replaces the changes saved in this browser.')) return;
  app.products=structuredClone(DEFAULT_PRODUCTS);
  app.settings={...DEFAULT_SETTINGS};
  if (persist('Starter showcase restored.')) { renderProducts(); fillSettings(); }
});

function setView(name) {
  document.querySelectorAll('.nav-item').forEach(button=>button.classList.toggle('active',button.dataset.view===name));
  document.querySelectorAll('.view').forEach(view=>view.hidden=view.id!==`view-${name}`);
  $('#page-title').textContent={overview:'Overview',products:'Products',storefront:'Storefront'}[name]||'Overview';
}

document.querySelectorAll('.nav-item').forEach(button=>button.addEventListener('click',()=>setView(button.dataset.view)));
document.querySelectorAll('[data-go]').forEach(button=>button.addEventListener('click',()=>setView(button.dataset.go)));
document.querySelectorAll('[data-new-product]').forEach(button=>button.addEventListener('click',()=>openProduct()));
$('#product-search').addEventListener('input',renderProducts);
$('#status-filter').addEventListener('change',renderProducts);
$('#cancel-product').addEventListener('click',()=>dialog.close());
$('#close-product').addEventListener('click',()=>dialog.close());
$('#archive-product').addEventListener('click',()=>{if(app.editing&&archiveProduct(app.editing.id))dialog.close();});

fillSettings();
renderProducts();
showSyncConflict();

window.addEventListener('storage',event=>{
  if (event.key==='sikka-showcase-v1') location.reload();
});
