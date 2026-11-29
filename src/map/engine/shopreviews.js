// Shop reviews (slice 21b, database step 34): everyone reads and posts over plain REST with the public key (no login,
// user 2026-11-29); editors delete with the logged-in client (questauth.js). The database checks the limits too.

import { dbClient } from './questauth.js';

export const REVIEW_MAX = 120, NAME_MAX = 30;

const headers = (cfg) => ({ apikey: cfg.key, Authorization: `Bearer ${cfg.key}` });
const notRun = () => new Error('Database step 34 has not been run yet.');

// A shop's reviews, newest first: [{ id, name, stars, review, created_at }].
export async function fetchReviews(cfg, shop) {
  const res = await fetch(`${cfg.url}/rest/v1/map_shop_reviews?select=id,name,stars,review,created_at&shop=eq.${encodeURIComponent(shop)}&order=created_at.desc`, { headers: headers(cfg) });
  if (res.status === 404) throw notRun();
  if (!res.ok) throw new Error(`shop reviews: ${res.status}`);
  return res.json();
}

// Posts a review; returns it as stored.
export async function postReview(cfg, shop, { name, stars, review }) {
  const res = await fetch(`${cfg.url}/rest/v1/map_shop_reviews?select=id,name,stars,review,created_at`, {
    method: 'POST',
    headers: { ...headers(cfg), 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify({ shop, name: name.trim(), stars, review: review.trim() }),
  });
  if (res.status === 404) throw notRun();
  if (!res.ok) throw new Error(`Not posted (${res.status}).`);
  return (await res.json())[0];
}

// Deletes review id. Fails if you're not an editor.
export async function deleteReview(cfg, id) {
  const { data, error } = await (await dbClient(cfg)).from('map_shop_reviews').delete().eq('id', id).select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('Not deleted: this account may not delete reviews.');
}

// The average stars and the number of reviews: { avg, n } (avg null without reviews).
export function rating(reviews) {
  const n = reviews.length;
  return { avg: n ? reviews.reduce((a, r) => a + r.stars, 0) / n : null, n };
}
