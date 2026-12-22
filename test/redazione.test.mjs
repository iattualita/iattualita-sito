// La pagina della redazione deve finire online, restare fuori dai motori e non contenere chiavi.
import fs from "node:fs"; import assert from "node:assert";
const html = fs.readFileSync("redazione.html", "utf8"), js = fs.readFileSync("redazione.js", "utf8"), dist = fs.readFileSync("scripts/prepara-dist.mjs", "utf8");
assert(/name="robots" content="noindex/.test(html)); assert(!/<script>/.test(html), "la CSP blocca gli script scritti nella pagina");
assert(/"redazione\.html"/.test(dist) && /"redazione\.js"/.test(dist)); assert(!/eyJ|service_role|sb_secret/.test(js + html));
for (const m of js.matchAll(/\$\("([a-z-]+)"\)/g)) assert(html.includes(`id="${m[1]}"`), "manca #" + m[1]);
console.log("PASS pagina della redazione");
