import { themeCss } from '@wander/theme';

export const authPageCss = `${themeCss()}
* { box-sizing: border-box; }

body {
  min-height: 100vh;
  min-height: 100svh;
  display: grid;
  place-items: center;
  margin: 0;
  padding: clamp(16px, 5vw, 56px);
  background: var(--color-land);
  color: var(--color-text-primary);
  font: var(--font-size-label)/1.5 var(--font-family);
}

.auth-shell {
  display: grid;
  grid-template-columns: minmax(0, 0.8fr) minmax(0, 1fr);
  width: min(100%, 850px);
  border: 1px solid color-mix(in srgb, var(--color-contour) 70%, transparent);
  border-radius: var(--radius-panel);
  background: var(--color-inspector);
  box-shadow: 0 18px 56px color-mix(in srgb, var(--color-text-primary) 12%, transparent);
}

.terrain {
  min-height: 510px;
  border-radius: var(--radius-panel) 0 0 var(--radius-panel);
  background:
    repeating-radial-gradient(ellipse at 19% 37%, transparent 0 15px, color-mix(in srgb, var(--color-contour) 52%, transparent) 16px 17px, transparent 18px 29px),
    radial-gradient(ellipse at 21% 39%, color-mix(in srgb, var(--color-route) 22%, transparent), transparent 68%),
    var(--color-land);
}

.auth-content {
  min-width: 0;
  align-self: center;
  padding: clamp(22px, 5vw, 48px);
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: var(--space-sm);
  margin-block-end: var(--space-xl);
  font-weight: var(--font-weight-bold);
}

h1 {
  margin: 0;
  font-size: clamp(var(--font-size-title), 4vw, 32px);
  line-height: 1.18;
  letter-spacing: -0.03em;
}

p { margin: 0; }

.intro {
  margin-block: var(--space-sm) var(--space-lg);
  color: var(--color-text-secondary);
}

form, .field { display: grid; }
form { gap: var(--space-md); margin-block-start: var(--space-lg); }
.field { gap: var(--space-xs); }

label { font-size: var(--font-size-body); font-weight: var(--font-weight-bold); }

input:not([type="hidden"]), .primary {
  width: 100%;
  min-height: var(--touch-target);
  border-radius: var(--radius-control);
  font: inherit;
}

input:not([type="hidden"]) {
  min-width: 0;
  padding: 8px 12px;
  border: 1px solid var(--color-contour);
  background: color-mix(in srgb, var(--color-land) 34%, var(--color-inspector));
  color: var(--color-text-primary);
}

#code { font-variant-numeric: tabular-nums; letter-spacing: 0.18em; }

.primary {
  display: grid;
  place-items: center;
  margin-block-start: var(--space-xs);
  padding: 9px 14px;
  border: 1px solid transparent;
  background: var(--color-route);
  color: var(--color-inspector);
  font-weight: var(--font-weight-bold);
  text-decoration: none;
  cursor: pointer;
}

.primary:hover { background: color-mix(in srgb, var(--color-text-primary) 15%, var(--color-route)); }

small, .form-footer, .dev {
  color: var(--color-text-secondary);
  font-size: var(--font-size-body);
  overflow-wrap: anywhere;
}

.form-footer {
  margin-top: var(--space-xl);
  padding-top: var(--space-md);
  border-top: 1px solid color-mix(in srgb, var(--color-contour) 60%, transparent);
}

a { color: var(--color-route); font-weight: var(--font-weight-bold); text-underline-offset: 3px; }
:focus-visible { outline: 2px solid var(--color-route); outline-offset: 3px; }

[role="alert"], .dev {
  margin-top: var(--space-md);
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-control);
}

[role="alert"] {
  border-inline-start: 3px solid var(--color-hazard);
  background: color-mix(in srgb, var(--color-hazard) 9%, var(--color-inspector));
}

.dev { background: color-mix(in srgb, var(--color-route) 8%, var(--color-inspector)); }

@media (max-width: 650px) {
  .auth-shell { grid-template-columns: minmax(0, 1fr); max-width: 440px; }
  .terrain { display: none; }
}
`;
