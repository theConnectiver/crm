// Server-rendered pages of the OAuth flow. Every dynamic value is escaped; the
// only style block carries the response's CSP nonce, and there is no script.

export const esc = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

function layout(nonce: string, title: string, body: string, head = ""): string {
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
${head}<title>${esc(title)}</title>
<style nonce="${nonce}">
:root{color-scheme:light dark}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;padding:16px;box-sizing:border-box}
main{max-width:30rem;width:100%}
h1{font-size:1.25rem;margin:0 0 .75rem}
p{line-height:1.5;margin:.5rem 0}
ul{list-style:none;padding:0;margin:1rem 0}
li{margin:.5rem 0}
label{display:flex;gap:.5rem;align-items:flex-start}
.warn{font-weight:600}
.dest{border:2px solid currentColor;border-radius:.4rem;padding:.6rem .8rem;margin:.75rem 0}
.dest strong{display:block;font-size:1.15rem;word-break:break-all}
.actions{display:flex;gap:.75rem;margin-top:1.25rem}
button{font:inherit;padding:.6rem 1.1rem;border-radius:.4rem;border:1px solid currentColor;cursor:pointer;background:transparent;color:inherit}
button.primary{background:#4b3fd1;border-color:#4b3fd1;color:#fff}
</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>`;
}

export const errorPage = (nonce: string, message: string): string =>
  layout(
    nonce,
    "COSMO CRM : autorisation impossible",
    `<h1>Autorisation impossible</h1><p>${esc(message)}</p><p>Vous pouvez fermer cette page.</p>`,
  );

/** A page that sends the browser on to `url` (a same-site hop or the client's callback). */
export const hopPage = (nonce: string, url: string, label: string): string =>
  layout(
    nonce,
    "COSMO CRM : redirection",
    `<h1>${esc(label)}</h1><p>Si la redirection ne démarre pas, <a href="${esc(url)}">continuez ici</a>.</p>`,
    `<meta http-equiv="refresh" content="0;url=${esc(url)}">\n`,
  );

export type ConsentView = {
  clientName: string;
  redirectHost: string;
  email: string;
  /** Hidden fields that carry the authorization request back. */
  fields: Record<string, string>;
  scopes: { scope: string; label: string }[];
};

export function consentPage(nonce: string, view: ConsentView): string {
  const hidden = Object.entries(view.fields)
    .map(
      ([name, value]) =>
        `<input type="hidden" name="${esc(name)}" value="${esc(value)}">`,
    )
    .join("\n");
  const boxes = view.scopes
    .map(
      ({ scope, label }) =>
        `<li><label><input type="checkbox" name="grant" value="${esc(scope)}" checked><span>${esc(label)} <small>(${esc(scope)})</small></span></label></li>`,
    )
    .join("\n");
  return layout(
    nonce,
    "COSMO CRM : autoriser l'accès",
    `<h1>Autoriser « ${esc(view.clientName)} » ?</h1>
<div class="dest"><small>Vous serez renvoyé vers ce site :</small><strong>${esc(view.redirectHost)}</strong></div>
<p>Cette application demande à agir en votre nom (${esc(view.email)}) dans COSMO CRM. Ne continuez que si vous reconnaissez ce site.</p>
<p class="warn">Décochez ce que vous ne souhaitez pas lui permettre.</p>
<form method="post" action="/oauth/consent">
${hidden}
<ul>
${boxes}
</ul>
<div class="actions">
<button type="submit" name="decision" value="allow" class="primary">Autoriser</button>
<button type="submit" name="decision" value="deny">Refuser</button>
</div>
</form>`,
  );
}
