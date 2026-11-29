/** `?renderer=fallback` forces the plain map, for demos and for checking it by hand. */
export function fallbackRequested(): boolean {
  return new URLSearchParams(window.location.search).get('renderer') === 'fallback';
}

let probed: boolean | undefined;

/** Probed once per page: every probe costs a WebGL context, and phones keep only a few. */
export function canUseWebGL(): boolean {
  if (fallbackRequested()) return false;
  probed ??= probe();
  return probed;
}

function probe(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!context) return false;
    // Release the probe context instead of waiting for garbage collection.
    context.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}
