// GET /api/properties?q=<street number or name>
// Searches the six buildings named in the 2026 lawsuit. Matching rule matches
// assets/properties.js: every query word must be the start of some search term.
import data from '../../data/properties.json';

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex',
};

const MAX_QUERY = 80;

export function onRequestGet({ request }) {
  const url = new URL(request.url);
  const raw = (url.searchParams.get('q') || '').slice(0, MAX_QUERY);
  const words = raw.toLowerCase().trim().split(/\s+/).filter(Boolean);

  const results = data.properties.filter((p) =>
    words.length === 0 ||
    words.every((w) => p.searchTerms.some((t) => t.startsWith(w)))
  );

  return new Response(
    JSON.stringify({
      query: raw,
      count: results.length,
      results,
    }),
    { status: 200, headers: JSON_HEADERS }
  );
}

