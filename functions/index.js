import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { defineString } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { setGlobalOptions } from 'firebase-functions/v2';

initializeApp();
setGlobalOptions({ region: 'asia-south1', maxInstances: 10 });
const db = getFirestore();
const ownerEmails = defineString('SIKKA_OWNER_EMAILS');

function requireAdmin(request) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in to the studio.');
  if (request.auth.token.admin !== true) throw new HttpsError('permission-denied', 'Studio administrator access is required.');
}
function cleanString(value, max, field, required = false) {
  if (typeof value !== 'string') {
    if (!required && (value == null || value === '')) return '';
    throw new HttpsError('invalid-argument', `${field} must be text.`);
  }
  const result = value.trim();
  if (required && !result) throw new HttpsError('invalid-argument', `${field} is required.`);
  if (result.length > max) throw new HttpsError('invalid-argument', `${field} is too long.`);
  return result;
}
function validateProduct(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpsError('invalid-argument', 'Product data is required.');
  const id = cleanString(value.id, 80, 'Product ID', true);
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new HttpsError('invalid-argument', 'Product ID contains unsupported characters.');
  const name = cleanString(value.name, 140, 'Name', true);
  const slug = cleanString(value.slug, 160, 'Slug', true).toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new HttpsError('invalid-argument', 'Use letters, numbers and hyphens for the slug.');
  const status = ['draft', 'published', 'archived'].includes(value.status) ? value.status : 'draft';
  const money = (entry, field) => entry == null || entry === '' ? null : Number.isSafeInteger(entry) && entry >= 0 ? entry : (() => { throw new HttpsError('invalid-argument', `${field} must be a non-negative whole number of paise.`); })();
  const sizes = Array.isArray(value.sizes) ? value.sizes.map(x => cleanString(x, 24, 'Size', true)) : [];
  if (sizes.length > 20 || new Set(sizes).size !== sizes.length) throw new HttpsError('invalid-argument', 'Sizes must be unique, with no more than 20 options.');
  const inventory = Array.isArray(value.inventory) ? value.inventory : [];
  if (inventory.length > 20 || inventory.some(x => !x || !sizes.includes(x.size) || !Number.isSafeInteger(x.stock) || x.stock < 0) || new Set(inventory.map(x => x?.size)).size !== inventory.length) {
    throw new HttpsError('invalid-argument', 'Inventory must contain non-negative whole counts for configured sizes.');
  }
  const stockBySize = new Map(inventory.map(x => [x.size, x.stock]));
  const price = money(value.price, 'Price');
  const mrp = money(value.mrp, 'MRP');
  if (price != null && mrp != null && mrp < price) throw new HttpsError('invalid-argument', 'MRP cannot be lower than the selling price.');
  const alignment = value.alignment && typeof value.alignment === 'object' ? value.alignment : {};
  const scale = Number(alignment.scale ?? 1), offsetX = Number(alignment.offsetX ?? 0), offsetY = Number(alignment.offsetY ?? 0);
  if (!Number.isFinite(scale) || scale < 0.6 || scale > 1.4 || !Number.isFinite(offsetX) || Math.abs(offsetX) > 80 || !Number.isFinite(offsetY) || Math.abs(offsetY) > 80) {
    throw new HttpsError('invalid-argument', 'Rack alignment values are outside the supported range.');
  }
  const imagePath = (path, view) => {
    const result = cleanString(path, 500, `${view} image`, true);
    if (!result.startsWith(`public/products/${id}/${view}/`) || !/\.(png|jpe?g|webp)$/i.test(result)) {
      throw new HttpsError('invalid-argument', `${view} image must be uploaded to this product's Firebase media folder.`);
    }
    return result;
  };
  if (status === 'published' && (!sizes.length || [...stockBySize.values()].every(stock => stock === 0) || price == null)) {
    throw new HttpsError('failed-precondition', 'A published product needs a price, sizes and at least one in-stock size.');
  }
  return {
    id, name, slug, status,
    collection: cleanString(value.collection, 120, 'Collection'), category: cleanString(value.category, 120, 'Category'),
    description: cleanString(value.description, 4000, 'Description'), sku: cleanString(value.sku, 80, 'SKU').toUpperCase(),
    price, mrp, badge: cleanString(value.badge, 40, 'Badge'),
    sizes, inventory: sizes.map(size => ({ size, stock: stockBySize.get(size) ?? 0 })),
    front: imagePath(value.front, 'front'), side: imagePath(value.side, 'side'),
    rotationDirection: Number(value.rotationDirection) < 0 ? -1 : 1,
    alignment: { scale, offsetX, offsetY }, sortOrder: Number.isSafeInteger(value.sortOrder) ? value.sortOrder : 0,
  };
}

export const bootstrapFirstOwner = onCall(async request => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in with the owner account first.');
  const email = String(request.auth.token.email || '').trim().toLowerCase();
  const allowedOwnerEmails = new Set(ownerEmails.value().split(',').map(value => value.trim().toLowerCase()).filter(Boolean));
  if (!request.auth.token.email_verified || !email || !allowedOwnerEmails.has(email)) {
    throw new HttpsError('permission-denied', 'The verified account is not in the configured SIKKA owner allowlist.');
  }
  const bootstrapRef = db.doc('systemSettings/adminBootstrap');
  const profileRef = db.doc(`adminProfiles/${request.auth.uid}`);
  await db.runTransaction(async transaction => {
    const [state, profile] = await Promise.all([
      transaction.get(bootstrapRef), transaction.get(profileRef),
    ]);
    if (profile.exists && profile.data().active !== true) {
      throw new HttpsError('permission-denied', 'This SIKKA owner profile is inactive.');
    }
    const stateData = state.exists ? state.data() : {};
    const ownerUids = [...new Set([...(Array.isArray(stateData.ownerUids) ? stateData.ownerUids : []), ...(stateData.ownerUid ? [stateData.ownerUid] : [])])];
    if (!ownerUids.includes(request.auth.uid)) ownerUids.push(request.auth.uid);
    transaction.set(bootstrapRef, {
      completed: true, ownerUid: ownerUids[0], ownerUids, updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    transaction.set(profileRef, {
      uid: request.auth.uid, email, role: 'owner', active: true,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  });
  const user = await getAuth().getUser(request.auth.uid);
  await getAuth().setCustomUserClaims(request.auth.uid, { ...user.customClaims, admin: true, role: 'owner' });
  return { ok: true };
});

export const listStudioProducts = onCall(async request => {
  requireAdmin(request);
  const snapshot = await db.collection('products').orderBy('sortOrder').limit(200).get();
  const products = await Promise.all(snapshot.docs.map(async productDoc => {
    const data = productDoc.data();
    const stockRows = await productDoc.ref.collection('inventory').get();
    return { ...data, id: productDoc.id, inventory: stockRows.docs.map(row => ({ ...row.data(), size: row.data().size || decodeURIComponent(row.id) })) };
  }));
  return { products };
});

export const saveStudioProduct = onCall(async request => {
  requireAdmin(request);
  const product = validateProduct(request.data?.product);
  const productRef = db.doc(`products/${product.id}`);
  const slugRef = db.doc(`productSlugs/${product.slug}`);
  const skuRef = product.sku ? db.doc(`productSkus/${encodeURIComponent(product.sku)}`) : null;
  const activityRef = db.collection('auditLogs').doc();
  const previousInventory = await productRef.collection('inventory').get();
  const inventoryRefs = new Map(product.inventory.map(item => [encodeURIComponent(item.size), productRef.collection('inventory').doc(encodeURIComponent(item.size))]));
  await db.runTransaction(async transaction => {
    const refs = [productRef, slugRef, ...(skuRef ? [skuRef] : []), ...previousInventory.docs.map(row => row.ref)];
    const snapshots = await Promise.all(refs.map(ref => transaction.get(ref)));
    const previous = snapshots[0].exists ? snapshots[0].data() : null;
    const slugSnapshot = snapshots[1];
    const skuSnapshot = skuRef ? snapshots[2] : null;
    if (slugSnapshot.exists && slugSnapshot.data().productId !== product.id) throw new HttpsError('already-exists', 'That product slug is already in use.');
    if (skuSnapshot?.exists && skuSnapshot.data().productId !== product.id) throw new HttpsError('already-exists', 'That SKU is already in use.');
    if (previous?.slug && previous.slug !== product.slug) transaction.delete(db.doc(`productSlugs/${previous.slug}`));
    if (previous?.sku && previous.sku !== product.sku) transaction.delete(db.doc(`productSkus/${encodeURIComponent(previous.sku)}`));
    transaction.set(slugRef, { productId: product.id });
    if (skuRef) transaction.set(skuRef, { productId: product.id });
    const publicProduct = {
      name: product.name, slug: product.slug, collection: product.collection, category: product.category,
      description: product.description, sku: product.sku, price: product.price, mrp: product.mrp,
      status: product.status, badge: product.badge, front: product.front, side: product.side,
      sizes: product.sizes, availableSizes: product.inventory.filter(x => x.stock > 0).map(x => x.size),
      rotationDirection: product.rotationDirection, alignment: product.alignment, sortOrder: product.sortOrder,
      createdAt: previous?.createdAt || FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), schemaVersion: 1,
    };
    transaction.set(productRef, publicProduct, { merge: true });
    for (const row of previousInventory.docs) if (!inventoryRefs.has(row.id)) transaction.delete(row.ref);
    for (const item of product.inventory) {
      const inventoryRef = inventoryRefs.get(encodeURIComponent(item.size));
      const oldSnapshot = snapshots.find(snapshot => snapshot.ref.path === inventoryRef.path);
      const old = oldSnapshot?.exists ? oldSnapshot.data() : {};
      const delta = item.stock - (old.physical ?? 0);
      transaction.set(inventoryRef, {
        size: item.size, physical: item.stock, reserved: old.reserved || 0, sold: old.sold || 0,
        available: Math.max(0, item.stock - (old.reserved || 0)), updatedAt: FieldValue.serverTimestamp(),
      });
      if (item.stock < (old.reserved || 0)) throw new HttpsError('failed-precondition', `Stock for ${item.size} cannot be lower than its reserved quantity.`);
      if (delta !== 0) transaction.set(db.collection(`products/${product.id}/inventory/${encodeURIComponent(item.size)}/transactions`).doc(), {
        delta, reason: previous ? 'studio_update' : 'initial_stock', actorUid: request.auth.uid, createdAt: FieldValue.serverTimestamp(),
      });
    }
    transaction.set(activityRef, { actorUid: request.auth.uid, action: previous ? 'product_updated' : 'product_created', item: product.name, createdAt: FieldValue.serverTimestamp() });
  });
  const inventory = product.inventory;
  return { ...product, inventory };
});

export const archiveStudioProduct = onCall(async request => {
  requireAdmin(request);
  const productId = cleanString(request.data?.productId, 80, 'Product ID', true);
  const productRef = db.doc(`products/${productId}`);
  const activityRef = db.collection('auditLogs').doc();
  await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(productRef);
    if (!snapshot.exists) throw new HttpsError('not-found', 'Product not found.');
    transaction.update(productRef, { status: 'archived', updatedAt: FieldValue.serverTimestamp() });
    transaction.set(activityRef, { actorUid: request.auth.uid, action: 'product_archived', item: snapshot.data().name, createdAt: FieldValue.serverTimestamp() });
  });
  return { ok: true };
});

export const publishProductMedia = onCall(async request => {
  requireAdmin(request);
  const draftPath = cleanString(request.data?.draftPath, 700, 'Media path', true);
  const match = /^product-drafts\/([a-zA-Z0-9_-]+)\/(front|side)\/([a-f0-9-]{36}\.(png|jpg|webp))$/i.exec(draftPath);
  if (!match) throw new HttpsError('invalid-argument', 'The uploaded media path is invalid.');
  const [, productId, view, fileName, extension] = match;
  const bucket = getStorage().bucket();
  const source = bucket.file(draftPath);
  const [metadata] = await source.getMetadata().catch(() => { throw new HttpsError('not-found', 'The uploaded image could not be found.'); });
  const size = Number(metadata.size || 0);
  if (!size || size > 8 * 1024 * 1024) throw new HttpsError('invalid-argument', 'The image must be smaller than 8 MB.');
  const [bytes] = await source.download();
  const type = metadata.contentType;
  const validPng = type === 'image/png' && extension.toLowerCase() === 'png' && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const validJpeg = type === 'image/jpeg' && extension.toLowerCase() === 'jpg' && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const validWebp = type === 'image/webp' && extension.toLowerCase() === 'webp' && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if (!validPng && !validJpeg && !validWebp) {
    await source.delete({ ignoreNotFound: true });
    throw new HttpsError('invalid-argument', 'The image contents do not match a supported image format.');
  }
  const publicPath = `public/products/${productId}/${view}/${fileName}`;
  const destination = bucket.file(publicPath);
  await source.copy(destination);
  await destination.setMetadata({ contentType: type, cacheControl: 'public,max-age=31536000,immutable' });
  await source.delete({ ignoreNotFound: true });
  return { path: publicPath };
});

export const studioOverview = onCall(async request => {
  requireAdmin(request);
  const [products, published, activity] = await Promise.all([
    db.collection('products').count().get(),
    db.collection('products').where('status', '==', 'published').count().get(),
    db.collection('auditLogs').orderBy('createdAt', 'desc').limit(8).get(),
  ]);
  return {
    totalProducts: products.data().count, publishedProducts: published.data().count,
    orders: 0, revenue: null,
    activity: activity.docs.map(doc => ({ action: doc.data().action, item: doc.data().item, created_at: doc.data().createdAt?.toDate?.().toISOString() || '' })),
  };
});
