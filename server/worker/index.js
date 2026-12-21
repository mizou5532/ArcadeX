/**
 * Relais Cloudflare de la Boutique ArcadeX (serveur maison, choix du 20 déc. 2026).
 * Cloudflare Pages en mode « _worker.js » + KV (liaison FEED), adresse https://arcadex-boutique.pages.dev.
 *
 * - GET  /v1/<nom>.json : lecture publique (toutes les applis ArcadeX, la tienne et celle de ton ami).
 * - PUT  /v1/<nom>.json : dépôt par le MacBook seulement (jeton « Authorization: Bearer … »).
 *
 * Le jeton n'est écrit nulle part ici : le MacBook le crée à l'installation et le 1er dépôt l'enregistre
 * (empreinte SHA-256 seulement, dans KV sous « __owner »). Ensuite, seul ce jeton peut déposer.
 * Aucune clé Cloudflare n'est sur le MacBook ni dans l'appli.
 */
const NAME = /^\/v1\/([a-z0-9-]{1,48})\.json$/;
const MAX_BYTES = 20 * 1024 * 1024;

const cors = { 'access-control-allow-origin': '*' };
const text = (status, body) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...cors } });

async function sha256(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function sameHex(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/v1/') return text(200, 'ArcadeX Boutique');
    const m = NAME.exec(url.pathname);
    if (!m) return text(404, 'Introuvable');
    const key = m[1];

    if (request.method === 'GET' || request.method === 'HEAD') {
      const value = await env.FEED.get(key, { cacheTtl: 300 });
      if (value == null) return text(404, 'Introuvable');
      return new Response(request.method === 'HEAD' ? null : value, {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300', ...cors },
      });
    }

    if (request.method === 'PUT') {
      const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      if (!/^[a-f0-9]{64}$/.test(token)) return text(401, 'Jeton manquant');
      // Le contenu est vérifié avant tout : un dépôt invalide ne peut pas réserver le relais.
      const body = await request.text();
      if (body.length > MAX_BYTES) return text(413, 'Trop gros');
      try {
        JSON.parse(body);
      } catch {
        return text(400, 'JSON invalide');
      }
      const hash = await sha256(token);
      // OWNER_HASH (variable du projet Pages), si présente, remplace la réservation par le 1er dépôt.
      let owner = env.OWNER_HASH || (await env.FEED.get('__owner'));
      if (!owner) {
        // 1er dépôt : ce MacBook devient le seul à pouvoir déposer.
        await env.FEED.put('__owner', hash);
        owner = hash;
      }
      if (!sameHex(owner, hash)) return text(403, 'Jeton refusé');
      await env.FEED.put(key, body);
      return new Response(null, { status: 204, headers: cors });
    }

    return text(405, 'Méthode refusée');
  },
};
