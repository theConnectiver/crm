// HTML bodies built to hurt a mail reader. Each one carries a remote address
// containing "never-" that no reader should ever fetch, even when the user asked
// for the images of the message ("tracker.invalid/pixel" is the one allowed to load then).
// The `.invalid` host name is reserved: it can never resolve.

export type HostileMessage = { name: string; html: string };

const T = "https://tracker.invalid";

export const HOSTILE_MESSAGES: HostileMessage[] = [
  {
    name: "script",
    html: `<p>Hello</p><script>fetch('${T}/never-script')</script><SCRIPT SRC=${T}/never-src.js></SCRIPT><scr<script>ipt>alert(1)</scr</script>ipt>`,
  },
  {
    name: "tracking pixel",
    html: `<p>Offer</p><img src="${T}/pixel.gif?u=42" width="1" height="1" alt="">`,
  },
  {
    name: "trap link",
    html: `<a href="${T}/never-login">https://bank.example/secure</a> <a href="javascript:alert(1)">a</a> <a href="java&#x09;script:alert(2)">b</a> <a href="  JaVaScRiPt:alert(3)">c</a> <a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">d</a> <a href="vbscript:msgbox(1)">e</a>`,
  },
  {
    name: "svg onload",
    html: `<svg onload="fetch('${T}/never-svg')"><image href="${T}/never-svg-image"/><script>alert(1)</script></svg><svg/onload=alert(1)>`,
  },
  {
    name: "style import",
    html: `<style>@import url(${T}/never-import.css); body{background:url(${T}/never-bg)}</style><p>text</p><link rel="stylesheet" href="${T}/never-link.css">`,
  },
  {
    name: "srcset",
    html: `<img srcset="${T}/never-1x 1x, ${T}/never-2x 2x" src="${T}/pixel-fallback"><picture><source srcset="${T}/never-source"><img src="data:image/png;base64,AAAA"></picture>`,
  },
  {
    name: "meta refresh and base",
    html: `<meta http-equiv="refresh" content="0;url=${T}/never-refresh"><base href="${T}/never-base/"><p>text</p><a href="relative">r</a>`,
  },
  {
    name: "css url()",
    html: `<div style="background:url(${T}/never-bg1);width:10px">a</div><div style="background-image:url('${T}/never-bg2')">b</div><div style="color:red;behavior:url(${T}/never-htc)">c</div><div style="width:expression(alert(1))">d</div><div style="background:u\\72l(${T}/never-esc)">e</div><div style="color:red;/*x*/background:image-set('${T}/never-set' 1x)">f</div>`,
  },
  {
    name: "event handlers",
    html: `<body onload="alert(1)"><p onclick="alert(1)" onmouseover="alert(2)">x</p><img src=x onerror="alert(3)"><a href="https://ok.example" onfocus="alert(4)">l</a>`,
  },
  {
    name: "active content",
    html: `<form action="${T}/never-form"><input name="pw"><button formaction="${T}/never-fa">go</button></form><iframe src="${T}/never-frame"></iframe><object data="${T}/never-object"></object><embed src="${T}/never-embed"><video poster="${T}/never-poster" src="${T}/never-video"></video><audio src="${T}/never-audio"></audio>`,
  },
  {
    name: "data uri svg",
    html: `<img src="data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIj48L3N2Zz4="><img src="data:text/html;base64,PHNjcmlwdD48L3NjcmlwdD4=">`,
  },
  {
    name: "background attributes",
    html: `<table background="${T}/never-tbg"><tr><td background="${T}/never-tdbg">x</td></tr></table>`,
  },
  {
    name: "obfuscated schemes",
    html: `<img src="JaVaScRiPt:alert(1)"><img src="//tracker.invalid/never-proto-relative"><img src="file:///etc/passwd"><a href="//tracker.invalid/never-proto-link">p</a>`,
  },
];
