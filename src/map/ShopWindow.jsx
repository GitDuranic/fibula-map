// A player shop's window in the side panel (user 2026-11-29, "Heart's shop"): who runs it, where, the way there, and
// its reviews (21b): the average stars, the reviews newest first, a form anyone can post with (no login), and a
// delete button for editors.
import React, { useEffect, useState } from 'react';
import { fetchReviews, postReview, deleteReview, rating, REVIEW_MAX, NAME_MAX } from './engine/shopreviews.js';

const NAME_KEY = 'tm-review-name'; // the name typed last, filled in next time

// n of 5 stars, as text (★★★★☆); the average rounded to half stars is shown by number next to it.
const Stars = ({ n }) => (
  <span className="tm-stars" aria-label={`${n} of 5 stars`}>
    {'★'.repeat(n)}<span className="tm-stars-off">{'★'.repeat(5 - n)}</span>
  </span>
);

const day = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

// cfg: the database settings; editor: the login may delete; onRating(rating): the average changed (the map's label).
export default function ShopWindow({ shop, cfg, editor, onClose, onRoute, onRating }) {
  const [x, y, z] = shop.p;
  const [reviews, setReviews] = useState(null);
  const [note, setNote] = useState(null);
  const [name, setName] = useState(() => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } });
  const [stars, setStars] = useState(0);
  const [hoverStar, setHoverStar] = useState(0);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setReviews(null); setNote(null);
    if (!cfg) { setNote('Reviews need the database settings.'); return undefined; }
    fetchReviews(cfg, shop.id).then((r) => { if (live) setReviews(r); }, (e) => { if (live) setNote(e.message); });
    return () => { live = false; };
  }, [cfg, shop.id]);

  const changed = (list) => { setReviews(list); onRating?.(rating(list)); };
  const ok = name.trim() && stars && text.trim() && !busy;
  const post = async (e) => {
    e.preventDefault();
    if (!ok) return;
    setBusy(true); setNote(null);
    try {
      const r = await postReview(cfg, shop.id, { name, stars, review: text });
      try { localStorage.setItem(NAME_KEY, name.trim()); } catch { /* private mode */ }
      changed([r, ...(reviews || [])]);
      setText(''); setStars(0);
    } catch (err) { setNote(err.message); }
    setBusy(false);
  };
  const remove = async (id) => {
    setNote(null);
    try { await deleteReview(cfg, id); changed(reviews.filter((r) => r.id !== id)); } catch (err) { setNote(err.message); }
  };
  const avg = reviews && rating(reviews);

  return (
    <div className="tm-panel tm-window">
      <div className="tm-window-title">
        <span className="tm-window-name">{shop.name}</span>
        <button type="button" className="tm-close" onClick={onClose} title="Close" aria-label="Close">×</button>
      </div>
      <div className="tm-window-body">
        <div className="tm-npc-pos">{x}, {y}, {z}</div>
        <div className="tm-shop-line">Run by <span className="tm-shop-owner">{shop.owner}</span></div>
        <div className="tm-shop-line tm-muted">{shop.house}</div>
        {avg?.n > 0 && (
          <div className="tm-shop-line">
            <Stars n={Math.round(avg.avg)} /> {avg.avg.toFixed(1)} <span className="tm-muted">({avg.n} review{avg.n > 1 ? 's' : ''})</span>
          </div>
        )}
        <div className="tm-npc-acts">
          <button type="button" className="tm-btn" onClick={onRoute} title="Find the way to this shop">Route here</button>
        </div>

        {reviews && (
          <form className="tm-section tm-review-form" onSubmit={post}>
            <div className="tm-section-title">Write a review</div>
            <label className="tm-review-label" htmlFor="tm-review-name">Name</label>
            <input id="tm-review-name" className="tm-input" value={name} maxLength={NAME_MAX} placeholder="Your character name" onChange={(e) => setName(e.target.value)} />
            <span className="tm-review-label">Stars</span>
            <div className="tm-star-pick" role="radiogroup" aria-label="Stars" onMouseLeave={() => setHoverStar(0)}>
              {[1, 2, 3, 4, 5].map((i) => (
                <button key={i} type="button" role="radio" aria-checked={stars === i} aria-label={`${i} star${i > 1 ? 's' : ''}`}
                  className={`tm-star${i <= (hoverStar || stars) ? ' tm-star-on' : ''}`}
                  onMouseEnter={() => setHoverStar(i)} onClick={() => setStars(i)}>★</button>
              ))}
            </div>
            <label className="tm-review-label" htmlFor="tm-review-text">Review</label>
            <textarea id="tm-review-text" className="tm-input tm-review-text" value={text} maxLength={REVIEW_MAX} rows={3} placeholder="What did you think of the shop?"
              onChange={(e) => setText(e.target.value)} />
            <div className="tm-review-foot">
              <span className="tm-muted">{text.length}/{REVIEW_MAX}</span>
              <button type="submit" className="tm-btn" disabled={!ok} title={ok ? 'Post your review' : 'Fill in your name, the stars and a review'}>{busy ? 'Posting...' : 'Post'}</button>
            </div>
          </form>
        )}
        {note && <div className="tm-muted tm-review-note">{note}</div>}

        {reviews && (
          <div className="tm-section">
            <div className="tm-section-title">Reviews</div>
            {!reviews.length && <div className="tm-muted">No reviews yet.</div>}
            {reviews.map((r) => (
              <div className="tm-review" key={r.id}>
                <div className="tm-review-head">
                  <Stars n={r.stars} />
                  <span className="tm-review-name" title={r.name}>{r.name}</span>
                  {editor && <button type="button" className="tm-close tm-review-del" onClick={() => remove(r.id)} title="Delete this review (editors)" aria-label="Delete review">×</button>}
                </div>
                <div className="tm-review-body">{r.review}</div>
                <div className="tm-muted tm-review-date">{day(r.created_at)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
