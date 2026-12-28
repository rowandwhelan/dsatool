import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

const PAGES = ["calculator", "blueprint", "prices", "economy", "drops", "farming", "weapons", "ships", "resources", "changelog"];
const NAV = [
  ["calculator", "Calculator"],
  ["blueprint", "Blueprint"],
  ["ships", "Ships"],
  ["prices", "Prices"],
  ["economy", "Economy"],
  ["farming", "Farming"],
  ["drops", "Drops"],
  ["weapons", "Weapons"],
] as const;
const icon = (name: string) =>
  readFileSync(resolve(import.meta.dirname, `node_modules/lucide-static/icons/${name}.svg`), "utf8").replace(/<!--.*?-->/s, "");

const HEAD = `
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#0e1312" />
    <link rel="icon" type="image/png" href="/images/diamondWrench.png" />`;
const ANALYTICS = `
    <script async src="https://www.googletagmanager.com/gtag/js?id=G-QJ031LC0LP"></script>
    <script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag("js",new Date());gtag("config","G-QJ031LC0LP");</script>`;
const ADS = `
    <meta name="google-adsense-account" content="ca-pub-4972043844070417" />
    <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-4972043844070417" crossorigin="anonymous"></script>`;

/** Title, text and picture for links that people share. */
function preview(html: string, path: string) {
  const title = /<title>(.*?)<\/title>/.exec(html)?.[1];
  const text = /<meta name="description" content="(.*?)"/.exec(html)?.[1];
  if (!title || !text) throw new Error("Missing title or description in " + path);
  const url = "https://dsatool.com" + path.replace(/index\.html$/, "");
  return `
    <link rel="canonical" href="${url}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="DSA Tool" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${text}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="https://dsatool.com/images/diamondWrench.png" />
    <meta name="twitter:card" content="summary" />`;
}

/** Puts the shared head, navigation and footer in every page, so they show before any script runs. */
function shell(production: boolean): Plugin {
  return {
    name: "shell",
    transformIndexHtml: {
      order: "pre",
      handler(html, { path }) {
        const page = /data-page="(\w+)"/.exec(html)?.[1];
        const brand = `<a href="/" class="brand"><img src="/images/diamondWrench.png" width="32" height="32" alt=""><span>DSA <b>Tool</b></span></a>`;
        const links = NAV.map(([key, label]) => {
          const art = readFileSync(resolve(import.meta.dirname, `src/icons/${key}.svg`), "utf8");
          return `<a href="/${key}/"${key === page ? ' aria-current="page"' : ""}><span aria-hidden="true">${art}</span>${label}</a>`;
        }).join("");
        return html
          .replace(
            "<!--head-->",
            HEAD +
              (path === "/404.html" ? "" : preview(html, path)) +
              (production ? ANALYTICS + (page === "home" ? ADS : "") : ""),
          )
          .replace(
            "<!--header-->",
            `<a class="skip" href="#content">Skip to content</a>
            ${page === "home" ? "" : `<header class="mobile"><button class="icon-button" id="open-menu" aria-label="Menu" aria-controls="rail" aria-expanded="false">${icon("menu")}</button>${brand}</header>`}
            <div id="shade" hidden></div>
            <header id="rail"><div class="nav-inner"><div class="mast">${brand}<button id="close-menu" class="icon-button" aria-label="Close menu">${icon("x")}</button></div>
            <nav aria-label="Tools">${links}</nav><a class="play" href="https://drednot.io/">Play drednot.io ${icon("arrow-up-right")}</a></div></header><div id="content"><script type="module" src="/src/shell.ts"></script>`,
          )
          .replace(
            "<!--footer-->",
            `<footer class="bottom"><p>Game art and data by <a href="https://drednot.io/">drednot.io</a>.</p><a href="/resources/">Resources</a><a href="/changelog/">Changelog</a><a href="/privacyPolicy.html">Privacy</a><a href="mailto:contact@dsatool.com">Contact</a></footer></div>`,
          );
      },
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [shell(mode === "production")],
  publicDir: "static",
  input: ["index.html", "404.html", "privacyPolicy.html", ...PAGES.map((p) => `${p}/index.html`)],
}));
