const { timingSafeEqual } = require('node:crypto');

const MAX_CONTENT_BYTES = 3 * 1024 * 1024;
const REPOSITORY = process.env.GITHUB_REPOSITORY || 'Chaitanya070/Sikka';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const CONTENT_PATH = 'store-content.json';

function reply(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(status).json(body);
}

function constantTimeMatch(candidate, expected) {
  const left = Buffer.from(candidate || '');
  const right = Buffer.from(expected || '');
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}

function validImage(value) {
  if (typeof value !== 'string' || value.length > 2_500_000) return false;
  if (/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) return true;
  return /^(?!\/)(?!.*\.\.\/)[A-Za-z0-9_./%() -]+$/.test(value);
}

function validContent(body) {
  if (!body || !Array.isArray(body.products) || body.products.length > 100 ||
      !body.settings || typeof body.settings !== 'object' || Array.isArray(body.settings)) return false;
  return body.products.every(product => product && typeof product === 'object' &&
    typeof product.id === 'string' && product.id.length <= 100 &&
    typeof product.name === 'string' && product.name.length <= 100 &&
    ['published', 'draft', 'archived'].includes(product.status) &&
    validImage(product.front) && validImage(product.side));
}

async function githubRequest(method, url, body, token) {
  return fetch(url, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return reply(res, 405, { error: 'Use POST to publish store content.' });
  }

  const expectedSecret = process.env.SIKKA_STUDIO_SECRET || '';
  const githubToken = process.env.GITHUB_TOKEN || '';
  if (!expectedSecret || !githubToken) return reply(res, 503, { error: 'Publishing is not configured in Vercel yet.' });

  const authorization = req.headers.authorization || '';
  if (!constantTimeMatch(authorization.replace(/^Bearer\s+/i, ''), expectedSecret)) {
    return reply(res, 401, { error: 'Studio publishing password is incorrect.' });
  }

  const content = { products:req.body?.products, settings:req.body?.settings };
  if (!validContent(content)) return reply(res, 400, { error: 'Store content is invalid. Check product images, names, and product count.' });

  const serialized = JSON.stringify(content, null, 2);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_CONTENT_BYTES) {
    return reply(res, 413, { error: 'Store content is over 3 MB. Use smaller product images before publishing.' });
  }

  const apiUrl = `https://api.github.com/repos/${REPOSITORY}/contents/${CONTENT_PATH}`;
  try {
    const current = await githubRequest('GET', `${apiUrl}?ref=${encodeURIComponent(BRANCH)}`, null, githubToken);
    let sha;
    if (current.ok) sha = (await current.json()).sha;
    else if (current.status !== 404) return reply(res, 502, { error: 'GitHub could not read the shared content file. Check repository access.' });

    const update = await githubRequest('PUT', apiUrl, {
      message: 'Update SIKKA storefront content from Studio',
      content: Buffer.from(serialized, 'utf8').toString('base64'),
      branch: BRANCH,
      ...(sha ? { sha } : {})
    }, githubToken);
    if (update.status === 409 || update.status === 422) {
      return reply(res, 409, { error: 'Another Studio save arrived at the same time. Save once more to publish the latest edits.' });
    }
    if (!update.ok) return reply(res, 502, { error: 'GitHub rejected the content update. Check that the token has Contents write access.' });
    return reply(res, 200, { ok:true, commit:(await update.json()).commit?.sha || null });
  } catch {
    return reply(res, 502, { error: 'Could not reach GitHub. Check the Vercel Function logs and try again.' });
  }
};
