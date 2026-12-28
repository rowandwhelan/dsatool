import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { iconPosition } from "./src/lib/icon.ts";
import type { Item } from "./src/lib/types.ts";

const PAGES = ["blueprint", "prices", "economy", "drops", "farming", "weapons", "ships", "resources", "changelog"];
/** Page, label and the item whose icon it uses. */
const NAV = [
  ["home", "Calculator", 257],
  ["blueprint", "Blueprint", 120],
  ["ships", "Ships", 215],
  ["prices", "Prices", 5],
  ["economy", "Economy", 1],
  ["farming", "Farming", 101],
  ["drops", "Drops", 326],
  ["weapons", "Weapons", 150],
  ["resources", "Resources", 217],
] as const;
/** Data that a page shows first. It is part of the page, so nothing waits for a second request. */
const EMBED: Record<string, string[]> = {
  home: ["items", "prices", "economy/days", "economy/ships"],
  blueprint: ["items", "prices"],
  prices: ["items", "prices"],
  economy: ["items", "prices", "economy/days", "economy/latest", "economy/1", "economy/2", "economy/5"],
  drops: ["items", "drops"],
  farming: ["items", "drops", "farming/7"],
  weapons: ["items", "weapons-30"],
  ships: ["items", "prices", "ships/recent"],
};
const DATA = resolve(import.meta.dirname, "static/data");
const read = (name: string) => readFileSync(resolve(DATA, name));
const text = (name: string) => read(name).toString("utf8");
/** A closing tag inside the data must not end the script. */
const embed = (name: string) =>
  `<script type="application/json" data-file="${name}.json">${text(`${name}.json`).replace(/</g, "\\u003c")}</script>`;
const lucide = (name: string) =>
  readFileSync(resolve(import.meta.dirname, `node_modules/lucide-static/icons/${name}.svg`), "utf8").replace(/<!--.*?-->/s, "");

const HEAD = `
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#161e1c" />
    <link rel="icon" type="image/png" href="/images/diamondWrench.png" />
    <script type="speculationrules">{"prefetch":[{"where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":"/data/*"}}]},"eagerness":"moderate"}]}</script>`;
const ANALYTICS = `
    <script async src="https://www.googletagmanager.com/gtag/js?id=G-QJ031LC0LP"></script>
    <script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag("js",new Date());gtag("config","G-QJ031LC0LP");</script>`;
const ADS = `
    <meta name="google-adsense-account" content="ca-pub-4972043844070417" />
    <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-4972043844070417" crossorigin="anonymous"></script>`;

/** Title, text and picture for links that people share. */
function preview(html: string, path: string) {
  const title = /<title>(.*?)<\/title>/.exec(html)?.[1];
  const about = /<meta\s+name="description"\s+content="(.*?)"/.exec(html)?.[1];
  if (!title || !about) throw new Error("Missing title or description in " + path);
  const url = "https://dsatool.com" + path.replace(/index\.html$/, "");
  return `
    <link rel="canonical" href="${url}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="DSA Tool" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${about}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="https://dsatool.com/images/diamondWrench.png" />
    <meta name="twitter:card" content="summary" />`;
}

/** Puts the shared head, navigation, footer and first data in every page, so they show before any script runs. */
function shell(production: boolean): Plugin {
  return {
    name: "shell",
    transformIndexHtml: {
      order: "pre",
      handler(html, { path }) {
        if (!existsSync(DATA)) throw new Error("No game data. Run: npm run data:snapshot");
        const page = /data-page="(\w+)"/.exec(html)?.[1] ?? "";
        const cells = new Map((JSON.parse(text("items.json")) as Item[]).map((i) => [i.id, i.cell]));
        const sheet = `/data/icons.png?v=${createHash("sha1").update(read("icons.png")).digest("hex").slice(0, 8)}`;
        const icons = `
    <style>:root{--icons:url("${sheet}")}</style>`;
        const links = NAV.map(([key, label, item]) => {
          const cell = cells.get(item);
          if (cell === undefined) throw new Error(`No item ${item} for the ${label} icon`);
          const current = key === page ? ' aria-current="page"' : "";
          return `<a href="${key === "home" ? "/" : `/${key}/`}"${current}><span class="icon" aria-hidden="true" style="--at:${iconPosition(cell)}"></span>${label}</a>`;
        }).join("");
        return html
          .replace(
            "<!--head-->",
            HEAD +
              (path === "/404.html" ? "" : preview(html, path)) +
              icons +
              (production ? ANALYTICS + (page === "home" ? ADS : "") : ""),
          )
          .replace(
            "<!--header-->",
            `<a class="skip" href="#content">Skip to content</a>
            <header id="rail"><div class="nav-inner"><a href="/" class="brand"><img src="/images/diamondWrench.png" width="32" height="32" alt=""><span>DSA <b>Tool</b></span></a>
            <nav aria-label="Tools">${links}</nav><a class="play" href="https://drednot.io/">Play ${lucide("arrow-up-right")}</a></div></header><div id="content"><script type="module" src="/src/shell.ts"></script>`,
          )
          .replace(
            "<!--footer-->",
            `<footer class="bottom"><p>Game art and data by <a href="https://drednot.io/">drednot.io</a>.</p><a href="/changelog/">Changelog</a><a href="/privacyPolicy.html">Privacy</a><a href="mailto:contact@dsatool.com">Contact</a></footer></div>${(EMBED[page] ?? []).map(embed).join("")}`,
          );
      },
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [shell(mode === "production")],
  publicDir: "static",
  // dsabp-js finds its tables by class name, so shorter names would mix them up.
  build: { rolldownOptions: { output: { keepNames: true } } },
  input: ["index.html", "404.html", "privacyPolicy.html", ...PAGES.map((p) => `${p}/index.html`)],
}));
