/** Server-rendered sign-in pages. No scripts, so they work before the app shell is allowed to load. */
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(title: string, body: string): string {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark"><title>${escape(title)} · Wander</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:24rem;margin:3rem auto;padding:0 1rem;background:Canvas;color:CanvasText}
label{display:block;margin-top:1rem}input,button{font:inherit;width:100%;box-sizing:border-box;padding:.6rem;margin-top:.25rem}
button{margin-top:1.25rem;cursor:pointer}[role=alert]{border-left:4px solid #b3261e;padding:.5rem .75rem;margin:1rem 0}</style></head>
<body><main><h1>${escape(title)}</h1>${body}</main></body></html>`;
}

const alert = (message?: string) => (message ? `<p role="alert">${escape(message)}</p>` : '');

export const loginPage = (message?: string) =>
  page(
    'Anmelden',
    `${alert(message)}<form method="post" action="/api/auth/login">
<label for="password">Passwort</label><input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
<label for="phone">Telefonnummer für den Code</label><input id="phone" name="phone" type="tel" autocomplete="tel" placeholder="+49 170 1234567" required>
<button type="submit">Code senden</button></form>`,
  );

export const codePage = (message?: string) =>
  page(
    'Code eingeben',
    `${alert(message)}<p>Wir haben einen Code per SMS gesendet. Kommt keine SMS, folgt ein Anruf.</p>
<form method="post" action="/api/auth/code"><label for="code">Code</label>
<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" required autofocus>
<button type="submit">Bestätigen</button></form><p><a href="/api/auth/login">Neuen Code anfordern</a></p>`,
  );

export const messagePage = (message: string, retry: string) =>
  page('Zugang verweigert', `${alert(message)}<p><a href="/api/auth/login">${escape(retry)}</a></p>`);

export const logoutPage = () =>
  page('Abmelden', `<form method="post" action="/api/auth/logout"><button type="submit">Abmelden</button></form><p><a href="/">Zurück</a></p>`);
