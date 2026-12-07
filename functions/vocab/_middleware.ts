import type { Env } from "../api/_shared";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  isLockedOut,
  isOwner,
  recordFailure,
  sessionValue,
} from "../api/vocab/_auth";

/**
 * Only the owner may open /vocab/. Everyone else gets a plain sign-in form.
 *   POST /vocab/login   passphrase=<…>  -> sets the session cookie, back to /vocab/
 *   POST /vocab/logout                  -> clears it
 * A setup link /vocab/#k=<passphrase> signs in from the form page by itself
 * (the part after # never reaches the server or its logs).
 */
type Ctx = {
  request: Request;
  env: Env;
  next: () => Promise<Response>;
};

const NO_STORE = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" };

function loginPage(error = "", status = 401) {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Sign in</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; }
  body { display: grid; place-items: center; background: #1e2127; color: #c8ccd4;
         font: 15px/1.5 "JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace; padding: 16px; }
  form { width: min(360px, 100%); display: flex; flex-direction: column; gap: 12px; }
  label { color: #6b7280; font-size: 13px; }
  input { width: 100%; padding: 10px 12px; border: 1px solid #2c313a; border-radius: 4px; background: #15171b;
          color: #eceff4; font: inherit; font-size: 16px; }
  input:focus { outline: none; border-color: #56b6c2; }
  button { padding: 10px; border: 1px solid #56b6c2; border-radius: 4px; background: transparent; color: #56b6c2;
           font: inherit; cursor: pointer; }
  button:hover { background: #2c313a; }
  .err { color: #e06c75; font-size: 13px; min-height: 1.5em; margin: 0; }
</style></head>
<body>
<form id="f" method="post" action="/vocab/login">
  <label for="p">password</label>
  <input id="p" name="passphrase" type="password" autocomplete="current-password" autofocus required>
  <button type="submit">sign in</button>
  <p class="err">${error}</p>
</form>
<script>
  // /vocab/#k=<passphrase>: fill the form from the fragment and send it once
  var m = location.hash.match(/^#k=([A-Za-z0-9_-]{8,200})$/);
  var saved = "";
  try { saved = localStorage.getItem("vocab-token") || ""; } catch (e) {}
  if (m) {
    history.replaceState(null, "", location.pathname);
    document.getElementById("p").value = m[1];
    try { localStorage.setItem("vocab-token", m[1]); } catch (e) {}
    document.getElementById("f").submit();
  } else if (saved && ${error ? "false" : "true"}) {
    // a browser that synced before the sign-in existed: sign in once with the saved passphrase
    document.getElementById("p").value = saved;
    document.getElementById("f").submit();
  }
</script>
</body></html>`;
  return new Response(html, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", ...NO_STORE },
  });
}

function cookie(value: string, maxAge: number) {
  return `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export async function onRequest({ request, env, next }: Ctx) {
  const secret = env.VOCAB_TOKEN;
  if (!secret) return new Response("Not found", { status: 404 });
  const url = new URL(request.url);

  if (url.pathname === "/vocab/login" && request.method === "POST") {
    if (await isLockedOut(env, request))
      return loginPage("too many wrong passwords, try again tomorrow", 429);
    const form = await request.formData().catch(() => null);
    const given = String(form?.get("passphrase") ?? "");
    const ok = await isOwner(
      new Request(request.url, { headers: { authorization: `Bearer ${given}` } }),
      secret
    );
    if (!ok) {
      await recordFailure(env, request); // counts the attempt and slows it down
      return loginPage("wrong password");
    }
    return new Response(null, {
      status: 303,
      headers: {
        location: "/vocab/",
        "set-cookie": cookie(await sessionValue(secret), SESSION_MAX_AGE),
        ...NO_STORE,
      },
    });
  }

  if (url.pathname === "/vocab/logout" && request.method === "POST") {
    return new Response(null, {
      status: 303,
      headers: { location: "/vocab/", "set-cookie": cookie("", 0), ...NO_STORE },
    });
  }

  if (!(await isOwner(request, secret))) return loginPage();

  const res = await next();
  // the page must not be kept by shared caches; it is only for the signed-in owner
  const out = new Response(res.body, res);
  out.headers.set("cache-control", "private, no-store");
  out.headers.set("x-robots-tag", "noindex, nofollow");
  return out;
}
