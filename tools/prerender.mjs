/**
 * Draws each page into its HTML after the build, with its styles, so that a visitor sees the content as soon as
 * the page arrives.
 * The page then connects itself to what is already there. See mount() in src/ui/parts.tsx.
 */
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "vite";

const PAGES = { home: "index.html" };
for (const page of ["blueprint", "prices", "economy", "drops", "farming", "weapons", "ships"]) PAGES[page] = `${page}/index.html`;
const EMPTY = '<main id="app"></main>';
/** Every page, because the text pages need their styles too. */
const FILES = [
  "index.html",
  "404.html",
  "privacyPolicy.html",
  "resources/index.html",
  "changelog/index.html",
  ...Object.values(PAGES).slice(1),
];

/** A browser shows nothing until it has every stylesheet, so put them in the page. They are small. */
async function withStyles(html) {
  const links = [...html.matchAll(/<link rel="stylesheet"[^>]*href="\/(assets\/[^"]+\.css)"[^>]*>/g)];
  if (!links.length) throw new Error("No stylesheet to put in the page");
  for (const [tag, file] of links) {
    const css = await readFile(`dist/${file}`, "utf8");
    if (/url\((?!["']?(\/|data:))/.test(css)) throw new Error(`${file} has an address that only works next to the file`);
    html = html.replace(tag, () => `<style>${css.trim()}</style>`);
  }
  return html;
}

const server = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
try {
  const { renderToString } = await server.ssrLoadModule("preact-render-to-string");
  for (const [page, file] of Object.entries(PAGES)) {
    const html = await readFile(`dist/${file}`, "utf8");
    if (html.split(EMPTY).length !== 2) throw new Error(`${file} has no empty place for the page`);
    // The page may only read the data that is in its own HTML. The rest shows as loading, like in a browser.
    globalThis.document = {
      querySelector(selector) {
        const name = /^script\[data-file="(.+)"\]$/.exec(selector)?.[1];
        const start = `<script type="application/json" data-file="${name}">`;
        const from = html.indexOf(start);
        return from < 0 ? null : { textContent: html.slice(from + start.length, html.indexOf("</script>", from)) };
      },
    };
    const path = file.replace("index.html", "");
    globalThis.location = { search: "", hash: "", pathname: `/${path}`, href: `https://dsatool.com/${path}` };
    globalThis.history = { state: null };
    let drawn;
    globalThis.drawPage = (node) => (drawn = renderToString(node));
    server.moduleGraph.invalidateAll();
    await server.ssrLoadModule(`/src/pages/${page}.tsx`);
    if (!drawn?.includes("<h1")) throw new Error(`${page} drew nothing`);
    if (/role="alert"/.test(drawn)) throw new Error(`${page} drew an error`);
    await writeFile(
      `dist/${file}`,
      html.replace(EMPTY, () => `<main id="app">${drawn}</main>`),
    );
    console.log(
      `${page.padEnd(10)} ${(drawn.length / 1024).toFixed(0)} KB${/class="bone"/.test(drawn) ? ", with some parts still loading" : ""}`,
    );
  }
  for (const file of FILES) await writeFile(`dist/${file}`, await withStyles(await readFile(`dist/${file}`, "utf8")));
} finally {
  await server.close();
}
process.exit(0);
