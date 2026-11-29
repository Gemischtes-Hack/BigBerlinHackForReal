import type { FastifyInstance } from 'fastify';

/**
 * Hosts the page talks to directly. Everything else (Gemini, Gradium, Tavily,
 * BRouter, weather) goes through /api on our origin, so its keys stay here.
 */
const MAP_HOSTS = [
  'https://*.tile.opentopomap.org', // raster base map
  'https://tiles.openfreemap.org', // vector tiles and glyphs
  'https://s3.amazonaws.com', // terrarium elevation tiles (hillshade, 3D)
  'https://api.maptiler.com', // satellite layer with a MapTiler key
  'https://server.arcgisonline.com', // keyless satellite layer (Esri World Imagery, #97)
];
const MODEL_HOSTS = [
  'https://storage.googleapis.com', // /models redirects to the public model bucket
  'https://huggingface.co', // untrained base model for the /model comparison
  'https://*.huggingface.co',
  'https://*.hf.co', // Hugging Face file CDN behind /resolve/
];

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // wllama, whisper.cpp and Phonon compile WebAssembly; no inline or eval'd scripts.
  "script-src 'self' 'wasm-unsafe-eval'",
  // The theme tokens are an inline <style>, and React sets style attributes.
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${MAP_HOSTS.join(' ')}`,
  "font-src 'self' data:",
  `connect-src 'self' blob: ${[...MAP_HOSTS, ...MODEL_HOSTS].join(' ')}`,
  "media-src 'self' blob: data:",
  // MapLibre and wllama start their workers from blob: URLs.
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join('; ');

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'strict-transport-security': 'max-age=63072000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'content-security-policy': CONTENT_SECURITY_POLICY,
  'permissions-policy': 'camera=(), microphone=(self), geolocation=(self), payment=(), usb=()',
  'cross-origin-opener-policy': 'same-origin',
};

/**
 * Adds the headers to every response, streamed ones (NDJSON, audio via
 * reply.raw.writeHead) included. A header the host already set on the raw
 * response (deploy/gcp/server/server.mjs) is left alone, so the host decides.
 */
export function registerSecurityHeaders(app: FastifyInstance): void {
  app.addHook('onRequest', async (_request, reply) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) if (!reply.raw.hasHeader(name)) reply.raw.setHeader(name, value);
  });
}
