/** Server-rendered account pages. No scripts, so they work before the app shell is allowed to load. */
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface PageContext {
  /** Set in local test mode: shown on every page so testers know no SMS is sent. */
  devHint?: string;
}

function page(title: string, body: string, context: PageContext): string {
  const hint = context.devHint ? `<p class="dev"><strong>Testmodus:</strong> ${escape(context.devHint)}</p>` : '';
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark"><title>${escape(title)} · Wander</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:24rem;margin:3rem auto;padding:0 1rem;background:Canvas;color:CanvasText}
label{display:block;margin-top:1rem}input,button{font:inherit;width:100%;box-sizing:border-box;padding:.6rem;margin-top:.25rem}
small{display:block;opacity:.75}button{margin-top:1.25rem;cursor:pointer}
[role=alert]{border-left:4px solid #b3261e;padding:.5rem .75rem;margin:1rem 0}
.dev{border:1px dashed currentColor;padding:.5rem .75rem;margin:0 0 1rem}</style></head>
<body><main>${hint}<h1>${escape(title)}</h1>${body}</main></body></html>`;
}

const alert = (message?: string) => (message ? `<p role="alert">${escape(message)}</p>` : '');
const value = (text?: string) => (text ? ` value="${escape(text)}"` : '');

export const loginPage = (context: PageContext, message?: string, email?: string) =>
  page(
    'Anmelden',
    `${alert(message)}<form method="post" action="/api/auth/login">
<label for="email">E-Mail</label><input id="email" name="email" type="email" autocomplete="username" required autofocus${value(email)}>
<label for="password">Passwort</label><input id="password" name="password" type="password" autocomplete="current-password" required>
<button type="submit">Weiter</button></form>
<p>Danach schicken wir einen Code per SMS an die Nummer deines Kontos.</p>
<p>Noch kein Konto? <a href="/api/auth/register">Konto erstellen</a></p>`,
    context,
  );

export const registerPage = (context: PageContext, message?: string, fields: { email?: string; phone?: string } = {}) =>
  page(
    'Konto erstellen',
    `${alert(message)}<form method="post" action="/api/auth/register">
<label for="email">E-Mail</label><input id="email" name="email" type="email" autocomplete="email" required autofocus${value(fields.email)}>
<label for="password">Passwort</label><input id="password" name="password" type="password" autocomplete="new-password" minlength="10" required>
<small>Mindestens 10 Zeichen.</small>
<label for="phone">Handynummer</label><input id="phone" name="phone" type="tel" autocomplete="tel" placeholder="+49 170 1234567" required${value(fields.phone)}>
<small>Für den Bestätigungscode bei jeder Anmeldung.</small>
<button type="submit">Code senden</button></form>
<p>Schon ein Konto? <a href="/api/auth/login">Anmelden</a></p>`,
    context,
  );

export const codePage = (context: PageContext, phoneHint: string, message?: string) =>
  page(
    'Code eingeben',
    `${alert(message)}<p>Wir haben einen Code per SMS an ${escape(phoneHint)} gesendet. Kommt keine SMS, folgt ein Anruf.</p>
<form method="post" action="/api/auth/code"><label for="code">Code</label>
<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" required autofocus>
<button type="submit">Bestätigen</button></form><p><a href="/api/auth/login">Von vorn beginnen</a></p>`,
    context,
  );

export const messagePage = (context: PageContext, message: string, retry: string) =>
  page('Zugang verweigert', `${alert(message)}<p><a href="/api/auth/login">${escape(retry)}</a></p>`, context);

export const logoutPage = (context: PageContext, email?: string) =>
  page(
    'Abmelden',
    `${email ? `<p>Angemeldet als ${escape(email)}.</p>` : ''}<form method="post" action="/api/auth/logout"><button type="submit">Abmelden</button></form><p><a href="/">Zurück zur App</a></p>`,
    context,
  );

/** `491701234567` → `+49 ••• •••• 67`. */
export const maskPhone = (phone: string) => `+${phone.slice(0, 2)} ••• •••• ${phone.slice(-2)}`;
