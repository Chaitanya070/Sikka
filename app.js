import { analyticsAvailable, firebaseConfigured, firebaseInitializationError, firebaseReady, getPublishedProducts, setAnalyticsConsent, trackStoreEvent } from './firebase-client.js';

/* SIKKA product catalogue. Replace the clearly marked names, prices and copy
   when final product information is available; image pairs are matched by index. */
let products = [
  { id:'sikka-01', name:'Oversized Tee 01', collection:'FIRST EDITION', price:null, mrp:null, description:'A heavyweight oversized tee with the “Value Is Earned” SIKKA graphic.', front:'OversizedTee/tshirtFront/SikkaF%20(1).png', side:'OversizedTee/tshirtSide/SikkaS%20(1).png', sizes:[], inventory:[], availability:null },
  { id:'sikka-02', name:'Oversized Tee 02', collection:'FIRST EDITION', price:null, mrp:null, description:'A heavyweight oversized tee with the “Built Different” SIKKA graphic.', front:'OversizedTee/tshirtFront/SikkaF%20(2).png', side:'OversizedTee/tshirtSide/SikkaS%20(2).png', sizes:[], inventory:[], availability:null },
  { id:'sikka-03', name:'Oversized Tee 03', collection:'FIRST EDITION', price:null, mrp:null, description:'A heavyweight oversized tee with the “Born to Rule” SIKKA graphic.', front:'OversizedTee/tshirtFront/SikkaF%20(3).png', side:'OversizedTee/tshirtSide/SikkaS%20(3).png', sizes:[], inventory:[], availability:null },
  { id:'sikka-04', name:'Oversized Tee 04', collection:'FIRST EDITION', price:null, mrp:null, description:'A heavyweight oversized tee from the SIKKA First Edition.', front:'OversizedTee/tshirtFront/SikkaF%20(4).png', side:'OversizedTee/tshirtSide/SikkaS%20(4).png', sizes:[], inventory:[], availability:null },
  { id:'sikka-05', name:'Oversized Tee 05', collection:'FIRST EDITION', price:null, mrp:null, description:'A heavyweight oversized tee from the SIKKA First Edition.', front:'OversizedTee/tshirtFront/SikkaF%20(5).png', side:'OversizedTee/tshirtSide/SikkaS%20(5).png', sizes:[], inventory:[], availability:null }
];

const $ = (selector, root=document) => root.querySelector(selector);
const rack = $('#rack');
const caption = $('#product-caption');
const captionCollection = $('#caption-collection');
const captionName = $('#caption-name');
const captionPrice = $('#caption-price');
const captionOpen = $('#caption-open');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const imageCache = new Map();
const rackItems = [];
const BAG_KEY='sikka-bag-v1', WISHLIST_KEY='sikka-wishlist-v1';
let activeIndex = -1;
let detailIndex = 0;
let focusBeforeDialog = null;
let pointerStart = null;
let animationFrame = 0;
const contactSettings = { email:'', instagram:'', businessInquiry:'', customerSupport:'' };

const analyticsConsent=$('#analytics-consent');
if(analyticsAvailable){
  let consent=null;try{consent=localStorage.getItem('sikka-analytics-consent-v1');}catch{}
  analyticsConsent.hidden=consent==='yes'||consent==='no';
  $('#analytics-allow').addEventListener('click',()=>{setAnalyticsConsent(true);analyticsConsent.hidden=true;});
  $('#analytics-decline').addEventListener('click',()=>{setAnalyticsConsent(false);analyticsConsent.hidden=true;});
}else analyticsConsent.hidden=true;

function loadImage(path) {
  if (!imageCache.has(path)) {
    const image = new Image();
    image.decoding = 'async';
    image.src = path;
    const loaded = image.decode().then(() => image).catch(() => image);
    imageCache.set(path, loaded);
  }
  return imageCache.get(path);
}

function prepareImage(source, removeWhiteBackground=false) {
  const sourceCanvas = document.createElement('canvas');
  sourceCanvas.width = source.naturalWidth;
  sourceCanvas.height = source.naturalHeight;
  const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently:true });
  sourceContext.drawImage(source, 0, 0);
  let frame;
  try { frame = sourceContext.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height); }
  catch { return source; } // Cross-origin Firebase images still render; pixel processing is optional.
  const { data, width, height } = frame;

  // One uploaded side PNG has an opaque white studio background. Clear only
  // the near-white region connected to its outer edge; garment highlights stay.
  if (removeWhiteBackground) {
    const total = width * height;
    const queue = new Int32Array(total);
    let read = 0, write = 0;
    const enqueue = index => {
      const p = index * 4;
      if (data[p + 3] === 0 || data[p] < 232 || data[p + 1] < 232 || data[p + 2] < 232 || Math.max(data[p],data[p+1],data[p+2])-Math.min(data[p],data[p+1],data[p+2]) > 18) return;
      data[p + 3] = 0;
      queue[write++] = index;
    };
    for (let x=0; x<width; x++) { enqueue(x); enqueue((height-1)*width+x); }
    for (let y=1; y<height-1; y++) { enqueue(y*width); enqueue(y*width+width-1); }
    while (read < write) {
      const pixel = queue[read++], x = pixel % width, y = (pixel / width) | 0;
      if (x > 0) enqueue(pixel-1);
      if (x+1 < width) enqueue(pixel+1);
      if (y > 0) enqueue(pixel-width);
      if (y+1 < height) enqueue(pixel+width);
    }
    sourceContext.putImageData(frame, 0, 0);
  }

  // Remove only transparent padding. This keeps front and side views aligned
  // at their hanger hooks while letting their different silhouettes stay true.
  const pixels = sourceContext.getImageData(0, 0, width, height).data;
  let left=width, top=height, right=-1, bottom=-1;
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    if (pixels[(y*width+x)*4+3] > 8) { if (x<left) left=x; if (x>right) right=x; if (y<top) top=y; if (y>bottom) bottom=y; }
  }
  if (right < left || bottom < top) return sourceCanvas;
  const pad=2;
  left=Math.max(0,left-pad); top=Math.max(0,top-pad); right=Math.min(width-1,right+pad); bottom=Math.min(height-1,bottom+pad);
  const cropped=document.createElement('canvas');
  cropped.width=right-left+1; cropped.height=bottom-top+1;
  cropped.getContext('2d').drawImage(sourceCanvas,left,top,cropped.width,cropped.height,0,0,cropped.width,cropped.height);
  return cropped;
}

function setActive(index) {
  activeIndex = index;
  rackItems.forEach((item, i) => {
    const selected = i === index;
    item.element.classList.toggle('is-active', selected);
    item.element.setAttribute('aria-pressed', String(selected));
    if (selected) item.element.setAttribute('aria-label', `${products[i].name}, front view. Click to view details.`);
    else item.element.setAttribute('aria-label', `${products[i].name}, side view. Activate to preview.`);
    item.from = item.progress;
    item.target = selected ? 1 : 0;
    item.startedAt = performance.now();
    item.duration = reducedMotion.matches ? 1 : 1100 * Math.max(.08, Math.abs(item.target - item.progress));
    if (reducedMotion.matches) item.progress = item.target;
  });
  if (index < 0) {
    caption.classList.remove('is-visible');
    captionOpen.disabled = true;
    captionOpen.dataset.index = '';
  } else {
    const product = products[index];
    captionCollection.textContent = product.collection;
    captionName.textContent = product.name;
    captionPrice.textContent = product.price==null?'PRICE NOT SET':new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(product.price);
    captionOpen.disabled = false;
    captionOpen.dataset.index = String(index);
    caption.classList.add('is-visible');
  }
  if (!animationFrame) animationFrame = requestAnimationFrame(animate);
}

function fitImage(ctx, image, canvasWidth, canvasHeight, alpha=1, scaleX=1, shiftX=0) {
  const imageWidth = image?.naturalWidth || image?.width;
  const imageHeight = image?.naturalHeight || image?.height;
  if (!imageWidth || !imageHeight) return;
  const scale = canvasHeight / imageHeight;
  const width = imageWidth * scale;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(canvasWidth / 2 + shiftX, 0);
  ctx.scale(scaleX, 1);
  ctx.drawImage(image, -width / 2, 0, width, canvasHeight);
  ctx.restore();
}

/* The two source photos are genuine endpoints. For the in-between pose, the
   side silhouette narrows as the front silhouette opens. This geometric
   projection plus a restrained dissolve reads as a turn without faking artwork
   or mirroring either supplied view. */
function drawGarment(item) {
  const { canvas, context, width, height, images } = item;
  if (!width || !height || !(images.side?.naturalWidth || images.side?.width) || !(images.front?.naturalWidth || images.front?.width)) return;
  const alignment=products[item.index]?.alignment||{};
  const scale=Math.min(1.4,Math.max(.6,Number(alignment.scale)||1));
  const offsetX=Number(alignment.offsetX)||0,offsetY=Number(alignment.offsetY)||0;
  context.setTransform(item.dpr*scale,0,0,item.dpr*scale,item.dpr*(width/2*(1-scale)+offsetX),item.dpr*offsetY);
  context.clearRect(0, 0, width, height);
  const p = item.progress;
  if (p === 0) { fitImage(context, images.side, width, height); return; }
  if (p === 1) { fitImage(context, images.front, width, height); return; }
  const sideT = Math.min(1, p / .62);
  const frontT = Math.max(0, Math.min(1, (p - .24) / .76));
  const sideScale = 1 - .76 * easeInOut(sideT);
  const frontScale = .24 + .76 * easeInOut(frontT);
  const sideAlpha = p < .38 ? 1 : 1 - easeInOut(Math.min(1, (p - .38) / .32));
  const frontAlpha = p < .34 ? 0 : easeInOut(Math.min(1, (p - .34) / .36));
  const direction=products[item.index]?.rotationDirection||-1;
  const drift = Math.sin(p * Math.PI) * width * .018 * direction;
  fitImage(context, images.side, width, height, sideAlpha, sideScale, drift);
  fitImage(context, images.front, width, height, frontAlpha, frontScale, -drift);
}

function easeInOut(t) { return t * t * (3 - 2 * t); }

function resizeItem(item) {
  const rect = item.canvas.getBoundingClientRect();
  const dpr = Math.min(devicePixelRatio || 1, 1.6);
  if (!rect.width || !rect.height) return;
  item.width = rect.width;
  item.height = rect.height;
  item.dpr = dpr;
  const pixelWidth = Math.round(rect.width * dpr);
  const pixelHeight = Math.round(rect.height * dpr);
  if (item.canvas.width !== pixelWidth || item.canvas.height !== pixelHeight) {
    item.canvas.width = pixelWidth;
    item.canvas.height = pixelHeight;
  }
  drawGarment(item);
}

function buildRack() {
  $('#rack-count').textContent = String(products.length).padStart(2, '0');
  products.forEach((product, index) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'rack-item';
    element.setAttribute('aria-pressed', 'false');
    element.setAttribute('aria-label', `${product.name}, side view. Activate to preview.`);
    element.tabIndex = 0;
    const canvas = document.createElement('canvas');
    canvas.className = 'garment-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    element.append(canvas);
    rack.append(element);
    const item = { index, element, canvas, context:canvas.getContext('2d', { alpha:true }), width:0, height:0, dpr:1, progress:0, from:0, target:0, startedAt:0, duration:1100, images:{} };
    rackItems.push(item);
    Promise.all([loadImage(product.side), loadImage(product.front)]).then(([side, front]) => {
      item.images = { side:prepareImage(side, index === 0), front:prepareImage(front) };
      resizeItem(item);
    });
    element.addEventListener('pointerenter', event => { if (event.pointerType !== 'touch' && !$('#detail-dialog').open) setActive(index); });
    element.addEventListener('pointerleave', event => { if (event.pointerType !== 'touch' && activeIndex === index && document.activeElement !== element && !$('#detail-dialog').open) setActive(-1); });
    element.addEventListener('focus', () => { if (!$('#detail-dialog').open) setActive(index); });
    element.addEventListener('blur', event => { if (!element.contains(event.relatedTarget) && activeIndex === index && !$('#detail-dialog').open) setActive(-1); });
    element.addEventListener('click', () => activateProduct(index));
    if ('ResizeObserver' in window) new ResizeObserver(() => resizeItem(item)).observe(element);
    else addEventListener('resize', () => resizeItem(item), { passive:true });
  });
}

function activateProduct(index) {
  if (matchMedia('(hover: none)').matches && activeIndex !== index) {
    setActive(index);
    return;
  }
  openDetail(index);
}

function animate(timestamp) {
  animationFrame = 0;
  let stillMoving = false;
  rackItems.forEach(item => {
    const previousProgress = item.progress;
    const elapsed = Math.max(0, timestamp - item.startedAt);
    const t = item.duration ? Math.min(1, elapsed / item.duration) : 1;
    item.progress = item.from + (item.target - item.from) * easeInOut(t);
    if (t < 1) stillMoving = true;
    // The rack's slot expansion follows the exact same progress curve as its turn.
    item.element.style.flexGrow = String(1 + item.progress * 1.12);
    if (t < 1 || previousProgress !== item.progress) drawGarment(item);
  });
  if (stillMoving) animationFrame = requestAnimationFrame(animate);
}

const detailDialog = $('#detail-dialog');
const detailImage = $('#detail-image');
function renderDetail(index) {
  detailIndex = (index + products.length) % products.length;
  const product = products[detailIndex];
  $('#detail-collection').textContent = product.collection;
  $('#detail-counter').textContent = `${String(detailIndex + 1).padStart(2,'0')} / ${String(products.length).padStart(2,'0')}`;
  $('#detail-name').textContent = product.name;
  $('#detail-price').textContent = product.price==null?'Price not configured':new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(product.price);
  $('#detail-description').textContent = product.description;
  detailImage.alt = `${product.name}, front view on hanger`;
  detailImage.src = product.front;
  detailImage.style.animation = 'none';
  void detailImage.offsetWidth;
  detailImage.style.animation = '';
  $('#wishlist-toggle').textContent=loadStored(WISHLIST_KEY).includes(product.id)?'♥ SAVED TO WISHLIST':'♡ SAVE TO WISHLIST';
  const message = $('#availability-message');
  message.hidden = true;
  message.textContent = '';
  configurePurchasing(product);
}

function openDetail(index) {
  focusBeforeDialog = document.activeElement;
  setActive(index);
  renderDetail(index);
  const product=products[detailIndex];
  trackStoreEvent('view_item',{currency:'INR',value:product.price??0,items:[{item_id:product.id,item_name:product.name,price:product.price??0}]});
  detailDialog.showModal();
  document.body.classList.add('dialog-open');
  $('.detail-prev', detailDialog).focus({ preventScroll:true });
}

function closeDetail() {
  if (!detailDialog.open) return;
  detailDialog.close();
  document.body.classList.remove('dialog-open');
  setActive(-1);
  if (focusBeforeDialog?.isConnected) focusBeforeDialog.focus({ preventScroll:true });
}

$('.detail-prev').addEventListener('click', () => renderDetail(detailIndex - 1));
$('.detail-next').addEventListener('click', () => renderDetail(detailIndex + 1));
detailDialog.querySelectorAll('[data-close-detail]').forEach(button => button.addEventListener('click', closeDetail));
detailDialog.addEventListener('cancel', event => { event.preventDefault(); closeDetail(); });
$('#availability-button').addEventListener('click', () => {
  const product = products[detailIndex];
  const message = $('#availability-message');
  const sizes = product.sizes?.length ? `Available sizes: ${product.sizes.join(', ')}.` : '';
  message.textContent = product.availability || sizes || 'Availability and sizes have not been confirmed yet. Please check back or contact SIKKA for product information.';
  message.hidden = false;
});

const infoDialog = $('#info-dialog');
const infoPanels = {
  about: { kicker:'SIKKA / ABOUT', title:'Rooted here.<br>Made to move.', body:'<p>SIKKA is an independent Indian streetwear label shaped by heritage, self-expression and the people who wear it.</p><p>We make graphic-led pieces with a contemporary point of view: familiar stories, worn in your own way.</p><p><strong>Wear your identity.</strong></p>' },
  contact: { kicker:'SIKKA / CONTACT', title:'Start a<br>conversation.', body:`<p>For customer support, collaborations or business enquiries, update the <code>contactSettings</code> object in <code>app.js</code>.</p><p>Email: ${contactSettings.email || 'Add your email'}<br>Instagram: ${contactSettings.instagram || 'Add your Instagram'}<br>Business: ${contactSettings.businessInquiry || 'Add business contact'}<br>Support: ${contactSettings.customerSupport || 'Add support contact'}</p><p>Contact details remain editable; none have been guessed.</p>` }
};
function openInfo(type, trigger) {
  const info = infoPanels[type];
  $('#info-kicker').textContent = info.kicker;
  $('#info-title').innerHTML = info.title;
  $('#info-body').innerHTML = info.body;
  focusBeforeDialog = trigger;
  infoDialog.showModal();
  document.body.classList.add('dialog-open');
  $('[data-close-info]', infoDialog).focus({ preventScroll:true });
}
function closeInfo() {
  if (!infoDialog.open) return;
  infoDialog.close();
  document.body.classList.remove('dialog-open');
  if (focusBeforeDialog?.isConnected) focusBeforeDialog.focus({ preventScroll:true });
}

function loadStored(key,fallback=[]){try{const value=JSON.parse(localStorage.getItem(key)||JSON.stringify(fallback));if(!Array.isArray(value))return fallback;if(key===BAG_KEY)return value.filter(line=>line&&typeof line.id==='string'&&typeof line.size==='string'&&Number.isSafeInteger(line.quantity)&&line.quantity>0&&line.quantity<=99);if(key===WISHLIST_KEY)return [...new Set(value.filter(id=>typeof id==='string'))];return value;}catch{return fallback;}}
function saveStored(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{}}
function formatINR(value){return new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(value);}
function escapeMarkup(value){return String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));}
function inventoryFor(product,size){if(product.stockManagedInCloud)return product.availableSizes?.includes(size)?null:0;return (product.inventory||[]).find(item=>(typeof item==='string'?item:item.size)===size)?.stock??0;}
function isSizeAvailable(product,size){const stock=inventoryFor(product,size);return stock===null||stock>0;}
function configurePurchasing(product){const options=$('#purchase-options'),note=$('#purchase-note'),selector=$('#size-select');const sizes=product.sizes||[];const hasStock=sizes.some(size=>isSizeAvailable(product,size));if(product.price==null||!sizes.length||!hasStock){options.hidden=true;note.textContent='Purchase setup is incomplete. Price, sizes and stock must be configured by the SIKKA store owner.';return;}note.textContent='';options.hidden=false;selector.replaceChildren();const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Choose a size';selector.append(placeholder);sizes.forEach(size=>{const stock=inventoryFor(product,size),option=document.createElement('option');option.value=String(size);option.textContent=`${size}${stock===null?' — available':stock>0?` — ${stock} left`:' — sold out'}`;option.disabled=!isSizeAvailable(product,size);selector.append(option);});$('#quantity-select').value='1';}
function renderBag(){const bag=loadStored(BAG_KEY),lines=$('#bag-lines');$('#bag-count').textContent=bag.reduce((sum,line)=>sum+line.quantity,0);$('#bag-heading-count').textContent=`(${bag.reduce((sum,line)=>sum+line.quantity,0)})`;let total=0;lines.innerHTML=bag.map((line,index)=>{const p=products.find(x=>x.id===line.id);if(!p||p.price==null)return '';total+=p.price*line.quantity;const stock=inventoryFor(p,line.size),max=stock===null?'':` max="${stock}"`;return `<article class="bag-line"><img src="${escapeMarkup(p.front)}" alt=""><div><strong>${escapeMarkup(p.name)}</strong><small>${escapeMarkup(line.size)} · ${formatINR(p.price)}</small><label class="sr-only" for="bag-quantity-${index}">Quantity for ${escapeMarkup(p.name)}</label><input id="bag-quantity-${index}" data-quantity="${index}" type="number" min="1"${max} value="${line.quantity}"><button type="button" data-remove="${index}">REMOVE</button></div><strong>${formatINR(p.price*line.quantity)}</strong></article>`;}).join('')||'<p class="muted">Your bag is waiting for its first piece.</p>';$('#bag-subtotal').textContent=total?formatINR(total):'—';lines.querySelectorAll('[data-remove]').forEach(button=>button.addEventListener('click',()=>{const items=loadStored(BAG_KEY);items.splice(Number(button.dataset.remove),1);saveStored(BAG_KEY,items);renderBag();}));lines.querySelectorAll('[data-quantity]').forEach(input=>input.addEventListener('change',()=>{const items=loadStored(BAG_KEY),line=items[Number(input.dataset.quantity)],p=products.find(x=>x.id===line.id),stock=inventoryFor(p,line.size);line.quantity=Math.max(1,stock===null?(Number(input.value)||1):Math.min(stock,Number(input.value)||1));saveStored(BAG_KEY,items);renderBag();}));}
$('#add-to-bag').addEventListener('click',()=>{const product=products[detailIndex],size=$('#size-select').value,quantity=Number($('#quantity-select').value),available=inventoryFor(product,size);if(!size){$('#purchase-note').textContent='Choose a size before adding this piece.';return;}if(!Number.isSafeInteger(quantity)||quantity<1||quantity>99){$('#purchase-note').textContent='Enter a whole quantity between 1 and 99.';return;}if(available===0){$('#purchase-note').textContent='That size is unavailable.';return;}if(available!==null&&quantity>available){$('#purchase-note').textContent=`Only ${available} available in size ${size}.`;return;}const bag=loadStored(BAG_KEY),existing=bag.find(x=>x.id===product.id&&x.size===size);if(existing)existing.quantity=available===null?Math.min(99,existing.quantity+quantity):Math.min(available,existing.quantity+quantity);else bag.push({id:product.id,size,quantity});saveStored(BAG_KEY,bag);renderBag();trackStoreEvent('add_to_cart',{currency:'INR',value:product.price*quantity,items:[{item_id:product.id,item_name:product.name,item_variant:size,price:product.price,quantity}]});$('#purchase-note').textContent='Added to your bag.';});
$('#wishlist-toggle').addEventListener('click',()=>{const saved=loadStored(WISHLIST_KEY);if(saved.includes(products[detailIndex].id)){saveStored(WISHLIST_KEY,saved.filter(id=>id!==products[detailIndex].id));$('#wishlist-toggle').textContent='♡ SAVE TO WISHLIST';}else{saved.push(products[detailIndex].id);saveStored(WISHLIST_KEY,saved);$('#wishlist-toggle').textContent='♥ SAVED TO WISHLIST';}});
const bagDialog=$('#bag-dialog');$('#bag-open').addEventListener('click',()=>{renderBag();focusBeforeDialog=document.activeElement;bagDialog.showModal();document.body.classList.add('dialog-open');$('[data-close-bag]').focus({preventScroll:true});});
function closeBag(){if(!bagDialog.open)return;bagDialog.close();document.body.classList.remove('dialog-open');if(focusBeforeDialog?.isConnected)focusBeforeDialog.focus({preventScroll:true});}
bagDialog.querySelectorAll('[data-close-bag]').forEach(button=>button.addEventListener('click',closeBag));bagDialog.addEventListener('cancel',event=>{event.preventDefault();closeBag();});

function applyFilters(){const query=$('#product-search').value.trim().toLowerCase(),collection=$('#collection-filter').value;let visible=0;rackItems.forEach((item,index)=>{const p=products[index],matches=(!query||`${p.name} ${p.collection} ${p.category||''} ${p.description||''}`.toLowerCase().includes(query))&&(collection==='all'||p.collection===collection);item.element.hidden=!matches;if(matches)visible++;});$('#rack-count').textContent=String(visible).padStart(2,'0');let empty=$('#empty-rack');if(!empty){empty.hidden=visible!==0;empty.textContent=visible?'':"NO PIECES FOUND — CLEAR YOUR FILTERS";}if(activeIndex>=0&&rackItems[activeIndex]?.element.hidden)setActive(-1);}
function fillCollections(){const select=$('#collection-filter'),values=[...new Set(products.map(p=>p.collection).filter(Boolean))];select.replaceChildren();const all=document.createElement('option');all.value='all';all.textContent='All pieces';select.append(all);values.forEach(value=>{const option=document.createElement('option');option.value=value;option.textContent=value;select.append(option);});}
$('#product-search').addEventListener('input',applyFilters);$('#collection-filter').addEventListener('change',applyFilters);$('#clear-filters').addEventListener('click',()=>{$('#product-search').value='';$('#collection-filter').value='all';applyFilters();});

document.querySelectorAll('[data-panel]').forEach(button => button.addEventListener('click', () => openInfo(button.dataset.panel, button)));
infoDialog.querySelectorAll('[data-close-info]').forEach(button => button.addEventListener('click', closeInfo));
infoDialog.addEventListener('cancel', event => { event.preventDefault(); closeInfo(); });
captionOpen.addEventListener('click', () => openDetail(Number(captionOpen.dataset.index)));

document.addEventListener('keydown', event => {
  if (detailDialog.open && event.key === 'ArrowLeft') renderDetail(detailIndex - 1);
  else if (detailDialog.open && event.key === 'ArrowRight') renderDetail(detailIndex + 1);
});

detailDialog.addEventListener('touchstart', event => { pointerStart = event.changedTouches[0].clientX; }, { passive:true });
detailDialog.addEventListener('touchend', event => {
  if (pointerStart === null) return;
  const distance = event.changedTouches[0].clientX - pointerStart;
  if (Math.abs(distance) > 65) renderDetail(detailIndex + (distance < 0 ? 1 : -1));
  pointerStart = null;
}, { passive:true });

async function initializeStorefront(){const status=$('#catalogue-status');try{if(firebaseConfigured){products=[];if(!firebaseReady)throw firebaseInitializationError||new Error('Firebase SDK is unavailable.');const rows=await getPublishedProducts();products=(rows||[]).map(product=>({...product,stockManagedInCloud:true,inventory:[]}));if(!products.length){status.textContent='No published products are available yet.';status.hidden=false;}}else{const response=await fetch('/api/products');if(response.ok){const rows=await response.json();if(rows.length)products=rows.map(product=>({...product,price:product.price==null?null:product.price/100,mrp:product.mrp==null?null:product.mrp/100,rotationDirection:product.rotationDirection||-1}));}}}catch(error){console.error('SIKKA catalogue connection failed:',error);if(firebaseConfigured){products=[];status.textContent='The SIKKA collection is temporarily unavailable.';status.hidden=false;}}buildRack();fillCollections();applyFilters();renderBag();}
initializeStorefront();
