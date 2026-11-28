import { colors, minTouchTarget, radius, space, typography, type ColorRoles, type ThemeName } from './tokens.ts';

const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function colorDeclarations(roles: ColorRoles): string {
  return Object.entries(roles)
    .map(([role, value]) => `--color-${kebab(role)}: ${value};`)
    .join(' ');
}

function staticDeclarations(): string {
  const lines: string[] = [];
  for (const [name, value] of Object.entries(space)) lines.push(`--space-${name}: ${value}px;`);
  for (const [name, value] of Object.entries(radius)) lines.push(`--radius-${name}: ${value}px;`);
  for (const [name, value] of Object.entries(typography.size)) lines.push(`--font-size-${name}: ${value}px;`);
  for (const [name, value] of Object.entries(typography.weight)) lines.push(`--font-weight-${name}: ${value};`);
  lines.push(`--font-family: ${typography.family};`);
  lines.push(`--touch-target: ${minTouchTarget}px;`);
  return lines.join(' ');
}

/**
 * Custom properties for the web client. System appearance decides the theme
 * until the document root carries `data-theme="light"` or `"dark"`.
 */
export function themeCss(): string {
  const scheme = (name: ThemeName) => `color-scheme: ${name}; ${colorDeclarations(colors[name])}`;
  return [
    `:root { ${staticDeclarations()} ${scheme('light')} }`,
    `@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ${scheme('dark')} } }`,
    `:root[data-theme="dark"] { ${scheme('dark')} }`,
  ].join('\n');
}
