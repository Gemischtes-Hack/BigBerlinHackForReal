import { authPageCss } from './page-style.ts';

/** Account pages can render before the app shell is allowed to load. */
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface PageContext {
  /** Shown in test mode so testers know how the synthetic verification works. */
  devHint?: string;
}

function page(title: string, body: string, context: PageContext = {}): string {
  const hint = context.devHint ? `<p class="dev"><strong>Testmodus</strong> · ${escape(context.devHint)}</p>` : '';
  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>${escape(title)} · Wander</title>
  <style>${authPageCss}</style>
</head>
<body>
  <main class="auth-shell">
    <div class="terrain" aria-hidden="true"></div>
    <section class="auth-content" aria-labelledby="page-title">
      <div class="brand">
        <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" focusable="false">
          <rect width="32" height="32" rx="9" fill="var(--color-route)" />
          <path d="M6 23l7-11 4 6 3-4 6 9z" fill="var(--color-inspector)" />
        </svg>
        Wander
      </div>
      <h1 id="page-title">${escape(title)}</h1>
      ${body}
      ${hint}
    </section>
  </main>
</body>
</html>`;
}

const alert = (message?: string) => (message ? `<p role="alert">${escape(message)}</p>` : '');
const value = (text?: string) => (text ? ` value="${escape(text)}"` : '');

export const betaAccessPage = (message?: string, next?: string) =>
  page(
    'Testerzugang',
    `<p class="intro">Gib das gemeinsame Testerpasswort ein, um Wander zu öffnen.</p>${alert(message)}
<form method="post" action="/api/beta/access">
  <input type="hidden" name="next"${value(next)}>
  <div class="field">
    <label for="password">Testerpasswort</label>
    <input id="password" name="password" type="password" autocomplete="off" required>
  </div>
  <button class="primary" type="submit">Zugang öffnen</button>
</form>`,
  );

export const loginPage = (context: PageContext, message?: string, email?: string) =>
  page(
    'Anmelden',
    `<p class="intro">${context.devHint ? 'Melde dich mit deinem Wander-Konto an.' : 'Nach der Anmeldung erhältst du einen Bestätigungscode per SMS.'}</p>
${alert(message)}<form method="post" action="/api/auth/login">
  <div class="field">
    <label for="email">E-Mail</label>
    <input id="email" name="email" type="email" autocomplete="username" required${value(email)}>
  </div>
  <div class="field">
    <label for="password">Passwort</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required>
  </div>
  <button class="primary" type="submit">Weiter</button>
</form>
<p class="form-footer">Noch kein Konto? <a href="/api/auth/register">Konto erstellen</a></p>`,
    context,
  );

export const registerPage = (context: PageContext, message?: string, fields: { email?: string; phone?: string } = {}) =>
  page(
    'Konto erstellen',
    `${alert(message)}<form method="post" action="/api/auth/register">
  <div class="field">
    <label for="email">E-Mail</label>
    <input id="email" name="email" type="email" autocomplete="email" required${value(fields.email)}>
  </div>
  <div class="field">
    <label for="password">Passwort</label>
    <input id="password" name="password" type="password" autocomplete="new-password" minlength="10" aria-describedby="password-hint" required>
    <small id="password-hint">Mindestens 10 Zeichen.</small>
  </div>
  <div class="field">
    <label for="phone">Handynummer</label>
    <input id="phone" name="phone" type="tel" autocomplete="tel" aria-describedby="phone-hint" required${value(fields.phone)}>
    <small id="phone-hint">Internationales Format, zum Beispiel +49 170 1234567.</small>
  </div>
  <button class="primary" type="submit">${context.devHint ? 'Weiter' : 'Code senden'}</button>
</form>
<p class="form-footer">Schon ein Konto? <a href="/api/auth/login">Anmelden</a></p>`,
    context,
  );

export const codePage = (context: PageContext, phoneHint: string, message?: string) =>
  page(
    'Code eingeben',
    `<p class="intro">${context.devHint
      ? 'Gib den Testcode ein, um fortzufahren.'
      : `Wir haben einen Code per SMS an ${escape(phoneHint)} gesendet. Kommt keine SMS, folgt ein Anruf.`}</p>
${alert(message)}<form method="post" action="/api/auth/code">
  <div class="field">
    <label for="code">Bestätigungscode</label>
    <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" required>
  </div>
  <button class="primary" type="submit">Bestätigen</button>
</form>
<p class="form-footer"><a href="/api/auth/login">Von vorn beginnen</a></p>`,
    context,
  );

export const messagePage = (context: PageContext, message: string, retry: string) =>
  page('Zugang verweigert', `${alert(message)}<p class="form-footer"><a href="/api/auth/login">${escape(retry)}</a></p>`, context);

export const logoutPage = (context: PageContext, email?: string) =>
  page(
    'Abmelden',
    `${email ? `<p class="intro">Angemeldet als ${escape(email)}.</p>` : ''}
<form method="post" action="/api/auth/logout"><button class="primary" type="submit">Abmelden</button></form>
<p class="form-footer"><a href="/">Zurück zur App</a></p>`,
    context,
  );

/** `491701234567` → `+49 ••• •••• 67`. */
export const maskPhone = (phone: string) => `+${phone.slice(0, 2)} ••• •••• ${phone.slice(-2)}`;
