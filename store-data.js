export const STORE_DATA_KEY = 'sikka-showcase-v1';

export const DEFAULT_PRODUCTS = [
  { id:'sikka-01', name:'Oversized Tee 01', slug:'oversized-tee-01', collection:'FIRST EDITION', category:'Oversized T-shirt', price:1499, mrp:1999, description:'A heavyweight oversized tee with the “Value Is Earned” SIKKA graphic.', front:'OversizedTee/tshirtFront/SikkaF%20(1).png', side:'OversizedTee/tshirtSide/SikkaS%20(1).png', sizes:['S','M','L','XL'], inventory:[{size:'S',stock:8},{size:'M',stock:12},{size:'L',stock:10},{size:'XL',stock:6}], status:'published', badge:'FIRST DROP', rotationDirection:-1, alignment:{scale:1,offsetX:0,offsetY:0} },
  { id:'sikka-02', name:'Oversized Tee 02', slug:'oversized-tee-02', collection:'FIRST EDITION', category:'Oversized T-shirt', price:1499, mrp:1999, description:'A heavyweight oversized tee with the “Built Different” SIKKA graphic.', front:'OversizedTee/tshirtFront/SikkaF%20(2).png', side:'OversizedTee/tshirtSide/SikkaS%20(2).png', sizes:['S','M','L','XL'], inventory:[{size:'S',stock:8},{size:'M',stock:12},{size:'L',stock:10},{size:'XL',stock:6}], status:'published', badge:'FIRST DROP', rotationDirection:-1, alignment:{scale:1,offsetX:0,offsetY:0} },
  { id:'sikka-03', name:'Oversized Tee 03', slug:'oversized-tee-03', collection:'FIRST EDITION', category:'Oversized T-shirt', price:1599, mrp:2199, description:'A heavyweight oversized tee with the “Born to Rule” SIKKA graphic.', front:'OversizedTee/tshirtFront/SikkaF%20(3).png', side:'OversizedTee/tshirtSide/SikkaS%20(3).png', sizes:['S','M','L','XL'], inventory:[{size:'S',stock:8},{size:'M',stock:12},{size:'L',stock:10},{size:'XL',stock:6}], status:'published', badge:'FIRST DROP', rotationDirection:-1, alignment:{scale:1,offsetX:0,offsetY:0} },
  { id:'sikka-04', name:'Oversized Tee 04', slug:'oversized-tee-04', collection:'FIRST EDITION', category:'Oversized T-shirt', price:1499, mrp:1999, description:'A heavyweight oversized tee from the SIKKA First Edition.', front:'OversizedTee/tshirtFront/SikkaF%20(4).png', side:'OversizedTee/tshirtSide/SikkaS%20(4).png', sizes:['S','M','L','XL'], inventory:[{size:'S',stock:8},{size:'M',stock:12},{size:'L',stock:10},{size:'XL',stock:6}], status:'published', badge:'FIRST DROP', rotationDirection:-1, alignment:{scale:1,offsetX:0,offsetY:0} },
  { id:'sikka-05', name:'Oversized Tee 05', slug:'oversized-tee-05', collection:'FIRST EDITION', category:'Oversized T-shirt', price:1599, mrp:2199, description:'A heavyweight oversized tee from the SIKKA First Edition.', front:'OversizedTee/tshirtFront/SikkaF%20(5).png', side:'OversizedTee/tshirtSide/SikkaS%20(5).png', sizes:['S','M','L','XL'], inventory:[{size:'S',stock:8},{size:'M',stock:12},{size:'L',stock:10},{size:'XL',stock:6}], status:'published', badge:'FIRST DROP', rotationDirection:-1, alignment:{scale:1,offsetX:0,offsetY:0} }
];

export const DEFAULT_SETTINGS = {
  brandName:'SIKKA', seoDescription:'SIKKA — independent Indian streetwear. Explore the First Edition and wear your identity.', eyebrow:'INDEPENDENT STREETWEAR · INDIA', heroLead:'Wear your', heroAccent:'identity.', introLine1:'Culture in every thread.', introLine2:'Character in every detail.', edition:'THE FIRST EDITION', editionNumber:'NO. 01',
  footerLeft:'MADE TO BE WORN YOUR WAY', footerCenter:'SCROLL / EXPLORE', footerRight:'EST. IN INDIA ✳',
  ticker:'WEAR YOUR IDENTITY · BUILT DIFFERENT · ROOTED IN CULTURE · NOT JUST CLOTHING',
  aboutTitle1:'Rooted here.', aboutTitle2:'Made to move.', aboutCopy:'SIKKA is an independent Indian streetwear label shaped by heritage, self-expression and the people who wear it.\n\nWe make graphic-led pieces with a contemporary point of view: familiar stories, worn in your own way.\n\nWear your identity.',
  contactTitle1:'Start a', contactTitle2:'conversation.', contactCopy:'For customer support, collaborations or business enquiries, reach the SIKKA team.', contactEmail:'', instagram:'', shippingNote:'Shipping and taxes are shown only after store settings are configured.',
  pageColor:'#f3f1ea', textColor:'#141412', accentColor:'#dfff00'
};

export function loadStoreData() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_DATA_KEY) || 'null');
    if (saved && Array.isArray(saved.products) && saved.settings && typeof saved.settings === 'object') {
      return { products:saved.products, settings:{ ...DEFAULT_SETTINGS, ...saved.settings } };
    }
  } catch {}
  return { products:structuredClone(DEFAULT_PRODUCTS), settings:{ ...DEFAULT_SETTINGS } };
}

export function saveStoreData(data) {
  try {
    localStorage.setItem(STORE_DATA_KEY, JSON.stringify({ products:data.products, settings:{ ...DEFAULT_SETTINGS, ...data.settings } }));
    return true;
  } catch {
    return false;
  }
}
