import { createServer } from 'node:http';
import { createReadStream, mkdirSync, writeFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';

const scrypt = promisify(scryptCb);
const root = dirname(fileURLToPath(import.meta.url));
const dataDir = join(root, 'data');
const uploadDir = join(root, 'uploads');
mkdirSync(dataDir, { recursive:true });
mkdirSync(uploadDir, { recursive:true });
const db = new DatabaseSync(join(dataDir, 'sikka.sqlite'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS admins (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'owner', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, admin_id TEXT NOT NULL REFERENCES admins(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, collection TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', sku TEXT NOT NULL DEFAULT '', mrp INTEGER, price INTEGER, status TEXT NOT NULL DEFAULT 'draft', badge TEXT NOT NULL DEFAULT '', front TEXT NOT NULL DEFAULT '', side TEXT NOT NULL DEFAULT '', sizes TEXT NOT NULL DEFAULT '[]', inventory TEXT NOT NULL DEFAULT '[]', rotation_direction INTEGER NOT NULL DEFAULT -1, alignment TEXT NOT NULL DEFAULT '{}', sort_order INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY AUTOINCREMENT, admin_id TEXT, action TEXT NOT NULL, item TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);`);
db.exec('DELETE FROM sessions WHERE expires_at < unixepoch()');

const seed = [
  ['sikka-01','Oversized Tee 01','First Edition','Value Is Earned','OversizedTee/tshirtFront/SikkaF%20(1).png','OversizedTee/tshirtSide/SikkaS%20(1).png'],
  ['sikka-02','Oversized Tee 02','First Edition','Built Different','OversizedTee/tshirtFront/SikkaF%20(2).png','OversizedTee/tshirtSide/SikkaS%20(2).png'],
  ['sikka-03','Oversized Tee 03','First Edition','Born to Rule','OversizedTee/tshirtFront/SikkaF%20(3).png','OversizedTee/tshirtSide/SikkaS%20(3).png'],
  ['sikka-04','Oversized Tee 04','First Edition','SIKKA First Edition','OversizedTee/tshirtFront/SikkaF%20(4).png','OversizedTee/tshirtSide/SikkaS%20(4).png'],
  ['sikka-05','Oversized Tee 05','First Edition','SIKKA First Edition','OversizedTee/tshirtFront/SikkaF%20(5).png','OversizedTee/tshirtSide/SikkaS%20(5).png']
];
const seedProduct = db.prepare(`INSERT OR IGNORE INTO products (id,name,slug,collection,category,description,front,side,status,sort_order,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
seed.forEach((p,i) => seedProduct.run(p[0],p[1],p[1].toLowerCase().replaceAll(' ','-'),p[2],'Oversized T-shirt',p[3],p[4],p[5],'published',i,new Date().toISOString()));

const setupToken = db.prepare('SELECT COUNT(*) AS count FROM admins').get().count ? null : randomBytes(24).toString('hex');
const routes = new Map();
const rates = new Map();
const mime = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ico':'image/x-icon'};
const hashToken = token => createHash('sha256').update(token).digest('hex');
const rateLimit = (req, limit=20) => { const key=req.socket.remoteAddress||'local', now=Date.now(), entry=rates.get(key)||{start:now,count:0}; if(now-entry.start>60000){entry.start=now;entry.count=0;} entry.count++; rates.set(key,entry); return entry.count<=limit; };
const send = (res,status,data,headers={}) => {res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers});res.end(JSON.stringify(data));};
const body = async (req,max=1024*1024) => {let text='';for await(const chunk of req){text+=chunk;if(text.length>max)throw new Error('Request body is too large.');}return text?JSON.parse(text):{};};
const cookieValue = (req,name) => (req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1);
function safeText(value,max=3000){return String(value??'').trim().slice(0,max);}
function publicProduct(p){return {...p,sizes:JSON.parse(p.sizes),inventory:JSON.parse(p.inventory),alignment:JSON.parse(p.alignment),price:p.price, mrp:p.mrp, rotationDirection:p.rotation_direction,rotation_direction:undefined};}
function auth(req){const token=cookieValue(req,'sikka_session');if(!token)return null;return db.prepare('SELECT admins.* FROM sessions JOIN admins ON admins.id=sessions.admin_id WHERE token_hash=? AND expires_at>?').get(hashToken(token),Math.floor(Date.now()/1000))||null;}
function originAllowed(req){const origin=req.headers.origin;if(!origin)return true;try{return new URL(origin).host===req.headers.host;}catch{return false;}}
function requireAuth(req,res){const admin=auth(req);if(!admin){send(res,401,{error:'Please sign in to the administration dashboard.'});return null;}return admin;}
async function createAdmin(req,res){if(!setupToken||db.prepare('SELECT COUNT(*) AS count FROM admins').get().count)return send(res,409,{error:'Initial owner setup is already complete.'});if(!rateLimit(req,5))return send(res,429,{error:'Too many setup attempts. Wait a minute and try again.'});const input=await body(req);if(input.setupToken!==setupToken)return send(res,403,{error:'The setup code is invalid.'});const email=safeText(input.email,254).toLowerCase(),password=String(input.password||'');if(!/^\S+@\S+\.\S+$/.test(email)||password.length<12)return send(res,400,{error:'Enter a valid email and a password with at least 12 characters.'});const salt=randomBytes(16).toString('hex');const digest=await scrypt(password,salt,64);const adminId=randomBytes(16).toString('hex');db.exec('BEGIN IMMEDIATE');try{if(db.prepare('SELECT COUNT(*) AS count FROM admins').get().count){db.exec('ROLLBACK');return send(res,409,{error:'Initial owner setup is already complete.'});}db.prepare('INSERT INTO admins (id,email,password_hash,role,created_at) VALUES (?,?,?,?,?)').run(adminId,email,`${salt}:${digest.toString('hex')}`,'owner',new Date().toISOString());db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');if(error.message.includes('UNIQUE'))return send(res,409,{error:'Initial owner setup is already complete or that email is already registered.'});throw error;}await loginAdmin(adminId,res);send(res,201,{ok:true,email});}
async function loginAdmin(adminId,res){const token=randomBytes(32).toString('base64url');db.prepare('INSERT INTO sessions (token_hash,admin_id,expires_at) VALUES (?,?,?)').run(hashToken(token),adminId,Math.floor(Date.now()/1000)+60*60*8);const secure=process.env.SIKKA_SECURE_COOKIES==='1'?'; Secure':'';res.setHeader('Set-Cookie',`sikka_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${secure}`);}
async function login(req,res){if(!rateLimit(req,10))return send(res,429,{error:'Too many sign-in attempts. Wait a minute and try again.'});const input=await body(req,8192),email=safeText(input.email,254).toLowerCase(),password=String(input.password||'');const admin=db.prepare('SELECT * FROM admins WHERE email=?').get(email);let valid=false;if(admin){const [salt,stored]=admin.password_hash.split(':');const digest=await scrypt(password,salt,64);valid=timingSafeEqual(Buffer.from(stored,'hex'),digest);}if(!valid)return send(res,401,{error:'Email or password is incorrect.'});await loginAdmin(admin.id,res);db.prepare('INSERT INTO activity (admin_id,action,item,created_at) VALUES (?,?,?,?)').run(admin.id,'sign_in',admin.email,new Date().toISOString());send(res,200,{ok:true,email:admin.email,role:admin.role});}
function productInput(input,old={}){
  const name=safeText(input.name??old.name,140);
  if(!name)throw new Error('Product name is required.');
  const slug=safeText(input.slug??old.slug??name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/,''),160);
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw new Error('Use letters, numbers and hyphens for the product slug.');
  const price=Object.hasOwn(input,'price')?(input.price===null||input.price===''?null:Number(input.price)):old.price??null;
  const mrp=Object.hasOwn(input,'mrp')?(input.mrp===null||input.mrp===''?null:Number(input.mrp)):old.mrp??null;
  if(price!==null&&(!Number.isSafeInteger(price)||price<0)||mrp!==null&&(!Number.isSafeInteger(mrp)||mrp<0))throw new Error('Prices must be entered as whole paise values.');
  if(price!==null&&mrp!==null&&mrp<price)throw new Error('MRP cannot be lower than the selling price.');
  const sizes=Array.isArray(input.sizes)?input.sizes:JSON.parse(old.sizes||'[]');
  const inventory=Array.isArray(input.inventory)?input.inventory:JSON.parse(old.inventory||'[]');
  if(sizes.length>20||sizes.some(x=>typeof x!=='string'||!x.trim()||x.length>24)||new Set(sizes).size!==sizes.length)throw new Error('Sizes must be unique, non-empty, and no more than 20 options.');
  if(inventory.length>20||inventory.some(x=>!x||typeof x.size!=='string'||!sizes.includes(x.size)||!Number.isSafeInteger(x.stock)||x.stock<0)||new Set(inventory.map(x=>x.size)).size!==inventory.length)throw new Error('Stock counts must be unique, non-negative whole numbers for configured sizes.');
  const validImage=path=>!path||/^\/?uploads\/[a-f0-9]{32}\.(png|jpg|webp)$/i.test(path)||/^OversizedTee\/(tshirtFront\/SikkaF|tshirtSide\/SikkaS)%20\([1-9]\d*\)\.png$/i.test(path);
  const front=safeText(input.front??old.front,500),side=safeText(input.side??old.side,500);
  if(!validImage(front)||!validImage(side))throw new Error('Choose product images from the SIKKA media library.');
  const status=['draft','published','archived'].includes(input.status)?input.status:old.status||'draft';
  if(status==='published'&&(price===null||sizes.length===0||!sizes.some(size=>inventory.some(row=>row.size===size&&row.stock>0))||!front||!side))throw new Error('A published product needs a price, sizes, in-stock inventory, and front and side images.');
  const alignment=input.alignment??JSON.parse(old.alignment||'{}');
  const scale=Number(alignment.scale??1),offsetX=Number(alignment.offsetX??0),offsetY=Number(alignment.offsetY??0);
  if(!Number.isFinite(scale)||scale<0.6||scale>1.4||!Number.isFinite(offsetX)||Math.abs(offsetX)>80||!Number.isFinite(offsetY)||Math.abs(offsetY)>80)throw new Error('Rack alignment values are outside the supported range.');
  return {name,slug,collection:safeText(input.collection??old.collection,120),category:safeText(input.category??old.category,120),description:safeText(input.description??old.description,4000),sku:safeText(input.sku??old.sku,80).toUpperCase(),mrp,price,status,badge:safeText(input.badge??old.badge,40),front,side,sizes:JSON.stringify(sizes),inventory:JSON.stringify(inventory),rotation_direction:Number(input.rotationDirection??old.rotation_direction??-1)<0?-1:1,alignment:JSON.stringify({scale,offsetX,offsetY}),sort_order:Number.isInteger(input.sortOrder)?input.sortOrder:old.sort_order??0};
}

routes.set('GET /api/products',async(req,res)=>{const rows=db.prepare("SELECT * FROM products WHERE status='published' ORDER BY sort_order,id").all();send(res,200,rows.map(publicProduct));});
routes.set('GET /api/admin/setup',async(req,res)=>{const needed=!db.prepare('SELECT COUNT(*) AS count FROM admins').get().count;send(res,200,{needed});});
routes.set('POST /api/admin/setup',createAdmin);
routes.set('POST /api/admin/login',login);
routes.set('POST /api/admin/logout',async(req,res)=>{const token=cookieValue(req,'sikka_session');if(token)db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hashToken(token));res.setHeader('Set-Cookie','sikka_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');send(res,200,{ok:true});});
routes.set('GET /api/admin/me',async(req,res)=>{const admin=requireAuth(req,res);if(admin)send(res,200,{email:admin.email,role:admin.role});});
routes.set('GET /api/admin/products',async(req,res)=>{if(!requireAuth(req,res))return;send(res,200,db.prepare('SELECT * FROM products ORDER BY sort_order,id').all().map(publicProduct));});
routes.set('POST /api/admin/products',async(req,res)=>{const admin=requireAuth(req,res);if(!admin)return;const input=await body(req);try{const p=productInput(input);const id=safeText(input.id,80)||randomBytes(12).toString('hex');if(!/^[a-zA-Z0-9_-]+$/.test(id))throw new Error('Product ID contains unsupported characters.');if(p.sku&&db.prepare('SELECT id FROM products WHERE upper(sku)=?').get(p.sku))throw new Error('That SKU is already in use.');db.prepare(`INSERT INTO products (id,name,slug,collection,category,description,sku,mrp,price,status,badge,front,side,sizes,inventory,rotation_direction,alignment,sort_order,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id,p.name,p.slug,p.collection,p.category,p.description,p.sku,p.mrp,p.price,p.status,p.badge,p.front,p.side,p.sizes,p.inventory,p.rotation_direction,p.alignment,p.sort_order,new Date().toISOString());db.prepare('INSERT INTO activity (admin_id,action,item,created_at) VALUES (?,?,?,?)').run(admin.id,'product_created',p.name,new Date().toISOString());send(res,201,{id,...p,sizes:JSON.parse(p.sizes),inventory:JSON.parse(p.inventory),alignment:JSON.parse(p.alignment)});}catch(error){send(res,400,{error:error.message.includes('UNIQUE')?'That product slug or product ID is already in use.':error.message});}});
routes.set('PUT /api/admin/products/:id',async(req,res,params)=>{const admin=requireAuth(req,res);if(!admin)return;const old=db.prepare('SELECT * FROM products WHERE id=?').get(params.id);if(!old)return send(res,404,{error:'Product not found.'});const input=await body(req);try{const p=productInput(input,old);if(!/^[a-zA-Z0-9_-]+$/.test(params.id))throw new Error('Product ID contains unsupported characters.');if(p.sku&&db.prepare('SELECT id FROM products WHERE upper(sku)=? AND id<>?').get(p.sku,params.id))throw new Error('That SKU is already in use.');db.prepare(`UPDATE products SET name=?,slug=?,collection=?,category=?,description=?,sku=?,mrp=?,price=?,status=?,badge=?,front=?,side=?,sizes=?,inventory=?,rotation_direction=?,alignment=?,sort_order=?,updated_at=? WHERE id=?`).run(p.name,p.slug,p.collection,p.category,p.description,p.sku,p.mrp,p.price,p.status,p.badge,p.front,p.side,p.sizes,p.inventory,p.rotation_direction,p.alignment,p.sort_order,new Date().toISOString(),params.id);db.prepare('INSERT INTO activity (admin_id,action,item,created_at) VALUES (?,?,?,?)').run(admin.id,'product_updated',p.name,new Date().toISOString());send(res,200,{id:params.id,...p,sizes:JSON.parse(p.sizes),inventory:JSON.parse(p.inventory),alignment:JSON.parse(p.alignment)});}catch(error){send(res,400,{error:error.message.includes('UNIQUE')?'That product slug is already in use.':error.message});}});
routes.set('DELETE /api/admin/products/:id',async(req,res,params)=>{const admin=requireAuth(req,res);if(!admin)return;const product=db.prepare('SELECT name FROM products WHERE id=?').get(params.id);if(!product)return send(res,404,{error:'Product not found.'});db.prepare("UPDATE products SET status='archived',updated_at=? WHERE id=?").run(new Date().toISOString(),params.id);db.prepare('INSERT INTO activity (admin_id,action,item,created_at) VALUES (?,?,?,?)').run(admin.id,'product_archived',product.name,new Date().toISOString());send(res,200,{ok:true});});
routes.set('POST /api/admin/upload',async(req,res)=>{if(!requireAuth(req,res))return;const input=await body(req,12*1024*1024);const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(input.data||''));if(!match)return send(res,400,{error:'Use a PNG, JPEG, or WebP image.'});const bytes=Buffer.from(match[2],'base64');if(bytes.length>8*1024*1024)return send(res,413,{error:'Image must be smaller than 8 MB.'});const valid=match[1]==='png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):match[1]==='jpeg'?bytes[0]===255&&bytes[1]===216:bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';if(!valid)return send(res,400,{error:'The image data does not match its file type.'});const ext={png:'png',jpeg:'jpg',webp:'webp'}[match[1]];const id=`${randomBytes(16).toString('hex')}.${ext}`;writeFileSync(join(uploadDir,id),bytes,{flag:'wx'});send(res,201,{path:`/uploads/${id}`,bytes:bytes.length});});
routes.set('GET /api/admin/overview',async(req,res)=>{if(!requireAuth(req,res))return;const total=db.prepare('SELECT COUNT(*) AS n FROM products').get().n;const live=db.prepare("SELECT COUNT(*) AS n FROM products WHERE status='published'").get().n;const activity=db.prepare('SELECT action,item,created_at FROM activity ORDER BY id DESC LIMIT 8').all();send(res,200,{totalProducts:total,publishedProducts:live,orders:0,revenue:0,activity});});

async function serve(req,res){
  const url=new URL(req.url,'http://localhost');
  if(url.pathname.startsWith('/api/')){
    if(!['GET','HEAD','OPTIONS'].includes(req.method)&&!originAllowed(req))return send(res,403,{error:'Request origin is not allowed.'});
    if(!['GET','HEAD','OPTIONS'].includes(req.method)&&!rateLimit(req,120))return send(res,429,{error:'Too many requests.'});
    if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
    const exact=routes.get(`${req.method} ${url.pathname}`);if(exact)return exact(req,res);
    for(const [pattern,handler] of routes){const match=pattern.match(/^(\w+) (.+):([^/]+)$/);if(match&&match[1]===req.method){const prefix=match[2];if(url.pathname.startsWith(prefix)){const id=decodeURIComponent(url.pathname.slice(prefix.length));if(id&&!id.includes('/'))return handler(req,res,{id});}}}
    return send(res,404,{error:'API endpoint not found.'});
  }
  let requested=decodeURIComponent(url.pathname==='/admin'?'/admin.html':url.pathname);
  if(requested==='/'||requested==='/admin/')requested=requested==='/admin/'?'/admin.html':'/index.html';
  if(requested.startsWith('/data/')||requested==='/server.mjs'||requested.startsWith('/.env')){res.writeHead(404);return res.end('Not found');}
  const file=resolve(root,'.'+normalize(requested));if(file!==root&&!file.startsWith(root+sep))return send(res,403,{error:'Forbidden.'});
  try{const info=await stat(file);if(!info.isFile())throw new Error('not a file');res.writeHead(200,{'Content-Type':mime[extname(file).toLowerCase()]||'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':'no-cache'});createReadStream(file).pipe(res);}catch{res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});res.end('Not found');}
}

const server=createServer((req,res)=>{serve(req,res).catch(error=>{console.error(error.message);if(!res.headersSent)send(res,500,{error:'The request could not be completed.'});else res.destroy();});});
const port=Number(process.env.PORT||4173),host=process.env.HOST||'127.0.0.1';
server.listen(port,host,()=>{console.log(`SIKKA running at http://${host}:${port}`);if(setupToken)console.log(`One-time owner setup code (keep private): ${setupToken}`);});
process.on('SIGINT',()=>{db.close();server.close(()=>process.exit(0));});
