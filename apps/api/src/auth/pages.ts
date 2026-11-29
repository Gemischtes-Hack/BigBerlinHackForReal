import { authPageCss } from './page-style.ts';

/** Account pages can render before the app shell is allowed to load. */
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface PageContext {
  /** Shown in test mode so testers know how the synthetic verification works. */
  devHint?: string;
}

function page(title: string, body: string, context: PageContext = {}): string {
  const hint = context.devHint ? `<p class="dev"><strong>Test mode</strong> · ${escape(context.devHint)}</p>` : '';
  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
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
    'Tester access',
    `<p class="intro">Enter the shared tester password to open Wander.</p>${alert(message)}
<form method="post" action="/api/beta/access">
  <input type="hidden" name="next"${value(next)}>
  <div class="field">
    <label for="password">Tester password</label>
    <input id="password" name="password" type="password" autocomplete="off" required>
  </div>
  <button class="primary" type="submit">Open Wander</button>
</form>`,
  );

export const loginPage = (context: PageContext, message?: string, email?: string) =>
  page(
    'Sign in',
    `<p class="intro">${context.devHint ? 'Sign in with your Wander account.' : 'After signing in, you will get a confirmation code by SMS.'}</p>
${alert(message)}<form method="post" action="/api/auth/login">
  <div class="field">
    <label for="email">Email</label>
    <input id="email" name="email" type="email" autocomplete="username" required${value(email)}>
  </div>
  <div class="field">
    <label for="password">Password</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required>
  </div>
  <button class="primary" type="submit">Continue</button>
</form>
<p class="form-footer">No account yet? <a href="/api/auth/register">Create account</a></p>`,
    context,
  );

export const registerPage = (context: PageContext, message?: string, fields: { email?: string; phone?: string } = {}) =>
  page(
    'Create account',
    `${alert(message)}<form method="post" action="/api/auth/register">
  <div class="field">
    <label for="email">Email</label>
    <input id="email" name="email" type="email" autocomplete="email" required${value(fields.email)}>
  </div>
  <div class="field">
    <label for="password">Password</label>
    <input id="password" name="password" type="password" autocomplete="new-password" minlength="10" aria-describedby="password-hint" required>
    <small id="password-hint">At least 10 characters.</small>
  </div>
  <div class="field">
    <label for="phone">Mobile number</label>
    <input id="phone" name="phone" type="tel" autocomplete="tel" aria-describedby="phone-hint" required${value(fields.phone)}>
    <small id="phone-hint">International format, for example +49 170 1234567.</small>
  </div>
  <button class="primary" type="submit">${context.devHint ? 'Continue' : 'Send code'}</button>
</form>
<p class="form-footer">Already have an account? <a href="/api/auth/login">Sign in</a></p>`,
    context,
  );

export const codePage = (context: PageContext, phoneHint: string, message?: string) =>
  page(
    'Enter code',
    `<p class="intro">${context.devHint
      ? 'Enter the test code to continue.'
      : `We sent a code by SMS to ${escape(phoneHint)}. If no SMS arrives, you will get a call.`}</p>
${alert(message)}<form method="post" action="/api/auth/code">
  <div class="field">
    <label for="code">Confirmation code</label>
    <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" required>
  </div>
  <button class="primary" type="submit">Confirm</button>
</form>
<p class="form-footer"><a href="/api/auth/login">Start over</a></p>`,
    context,
  );

export const messagePage = (context: PageContext, message: string, retry: string) =>
  page('Access denied', `${alert(message)}<p class="form-footer"><a href="/api/auth/login">${escape(retry)}</a></p>`, context);

export const logoutPage = (context: PageContext, email?: string) =>
  page(
    'Sign out',
    `${email ? `<p class="intro">Signed in as ${escape(email)}.</p>` : ''}
<form method="post" action="/api/auth/logout"><button class="primary" type="submit">Sign out</button></form>
<p class="form-footer"><a href="/">Back to the app</a></p>`,
    context,
  );

/** `491701234567` → `+49 ••• •••• 67`. */
export const maskPhone = (phone: string) => `+${phone.slice(0, 2)} ••• •••• ${phone.slice(-2)}`;
