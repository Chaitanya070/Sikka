import { firebaseConfig, useFirebaseEmulators, useFirebaseInLocalDevelopment } from './firebase-config.js';

const hostname = typeof location === 'undefined' ? '' : location.hostname;
const isLocalDevelopment = hostname === 'localhost' || hostname === '127.0.0.1';
export const firebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.storageBucket && firebaseConfig.appId) && (!isLocalDevelopment || useFirebaseInLocalDevelopment);
let sdk = null;
let analyticsSdk = null;
export let firebaseInitializationError = null;
if (firebaseConfigured) {
  try {
    sdk = await Promise.all([
      import('https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/13.2.0/firebase-auth.js'),
      import('https://www.gstatic.com/firebasejs/13.2.0/firebase-firestore.js'),
      import('https://www.gstatic.com/firebasejs/13.2.0/firebase-storage.js'),
      import('https://www.gstatic.com/firebasejs/13.2.0/firebase-functions.js'),
    ]);
    if (firebaseConfig.measurementId) {
      analyticsSdk = await import('https://www.gstatic.com/firebasejs/13.2.0/firebase-analytics.js').catch(() => null);
    }
  } catch (error) {
    firebaseInitializationError = error;
  }
}

let auth, db, storage, functions, analytics;
const analyticsConsentKey = 'sikka-analytics-consent-v1';
function readAnalyticsConsent() { try { return localStorage.getItem(analyticsConsentKey); } catch { return null; } }
function writeAnalyticsConsent(value) { try { localStorage.setItem(analyticsConsentKey, value); } catch {} }
let analyticsAllowed = readAnalyticsConsent() === 'yes';
if (sdk) {
  const [appSdk, authSdk, firestoreSdk, storageSdk, functionsSdk] = sdk;
  const app = appSdk.initializeApp(firebaseConfig);
  auth = authSdk.getAuth(app);
  db = firestoreSdk.getFirestore(app);
  storage = storageSdk.getStorage(app);
  functions = functionsSdk.getFunctions(app, 'asia-south1');
  const isStudioPage = location.pathname.startsWith('/admin') || location.pathname.endsWith('/admin.html');
  if (analyticsSdk && firebaseConfig.measurementId && !isStudioPage) {
    try {
      if (await analyticsSdk.isSupported()) {
        analytics = analyticsSdk.getAnalytics(app);
        analyticsSdk.setAnalyticsCollectionEnabled(analytics, analyticsAllowed);
      }
    } catch { /* Analytics is optional in unsupported browser contexts. */ }
  }
  if (useFirebaseEmulators) {
    authSdk.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    firestoreSdk.connectFirestoreEmulator(db, '127.0.0.1', 8080);
    storageSdk.connectStorageEmulator(storage, '127.0.0.1', 9199);
    functionsSdk.connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  }
}

export const firebaseAuth = auth;
export const firebaseReady = Boolean(sdk);
export const analyticsAvailable = Boolean(analytics);
export function setAnalyticsConsent(enabled) {
  if (!analytics) return;
  analyticsAllowed = enabled;
  writeAnalyticsConsent(enabled ? 'yes' : 'no');
  analyticsSdk.setAnalyticsCollectionEnabled(analytics, enabled);
}
export function trackStoreEvent(name, parameters = {}) {
  if (analytics && analyticsAllowed) analyticsSdk.logEvent(analytics, name, parameters);
}
const callable = name => {
  if (!functions) throw new Error(firebaseInitializationError ? 'Firebase could not load. Check your connection and Firebase SDK access.' : 'Firebase is not configured.');
  return sdk[4].httpsCallable(functions, name);
};

async function imageUrl(path) {
  if (!path) return '';
  if (/^(https?:|data:|\/|OversizedTee\/)/.test(path)) return path;
  try { return await sdk[3].getDownloadURL(sdk[3].ref(storage, path)); } catch { return ''; }
}

export async function getPublishedProducts() {
  if (!db) return null;
  const { collection, getDocs, limit, orderBy, query, where } = sdk[2];
  const products = await getDocs(query(collection(db, 'products'), where('status', '==', 'published'), orderBy('sortOrder', 'asc'), limit(60)));
  return Promise.all(products.docs.map(async snapshot => {
    const data = snapshot.data();
    const [front, side] = await Promise.all([imageUrl(data.front), imageUrl(data.side)]);
    return { ...data, id: snapshot.id, front, side, price: data.price == null ? null : data.price / 100,
      mrp: data.mrp == null ? null : data.mrp / 100, rotationDirection: data.rotationDirection || -1 };
  }));
}

export async function signInStudio(email, password) {
  if (!auth) throw new Error('Firebase is not configured.');
  return sdk[1].signInWithEmailAndPassword(auth, email, password);
}
export async function currentStudioUser() {
  if (!auth) return null;
  return new Promise(resolve => {
    const unsubscribe = sdk[1].onAuthStateChanged(auth, user => { unsubscribe(); resolve(user); });
  });
}
export async function signOutStudio() { if (auth) await sdk[1].signOut(auth); }
export async function provisionFirstOwner() { return (await callable('bootstrapFirstOwner')({})).data; }
export async function listStudioProducts() {
  const result = await callable('listStudioProducts')({});
  return Promise.all(result.data.products.map(async product => {
    const [front, side] = await Promise.all([imageUrl(product.front), imageUrl(product.side)]);
    return { ...product, inventory: (product.inventory || []).map(item => ({ ...item, stock: item.physical ?? item.stock ?? 0 })), frontPath: product.front, sidePath: product.side, front, side };
  }));
}
export async function saveStudioProduct(product) { return (await callable('saveStudioProduct')({ product })).data; }
export async function archiveStudioProduct(id) { return (await callable('archiveStudioProduct')({ productId: id })).data; }
export async function studioOverview() { return (await callable('studioOverview')({})).data; }
export async function publishStudioImage(draftPath) { return (await callable('publishProductMedia')({ draftPath })).data.path; }
export async function uploadStudioImage(file, productId, view, onProgress = () => {}) {
  if (!storage) throw new Error('Firebase Storage is not configured.');
  if (!['front', 'side'].includes(view) || !/^(image\/png|image\/jpeg|image\/webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) throw new Error('Choose a PNG, JPEG or WebP image under 8 MB.');
  const extension = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `product-drafts/${productId}/${view}/${crypto.randomUUID()}.${extension}`;
  const task = sdk[3].uploadBytesResumable(sdk[3].ref(storage, path), file, { contentType: file.type, cacheControl: 'private,no-store' });
  await new Promise((resolve, reject) => task.on('state_changed', snapshot => onProgress(snapshot.totalBytes ? snapshot.bytesTransferred / snapshot.totalBytes : 0), reject, resolve));
  return publishStudioImage(path);
}
