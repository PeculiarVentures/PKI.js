import fs from "node:fs";
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import starlightLinksValidator from "starlight-links-validator";
import starlightSidebarTopics from "starlight-sidebar-topics";
import { createStarlightTypeDocPlugin } from "starlight-typedoc";
import packageJSON from "../package.json" with { type: "json" };
import runnableExamples from "./plugins/runnable-examples";

const [typeDoc, typeDocSidebarGroup] = createStarlightTypeDocPlugin();

// Examples moved from /docs/examples/ to /examples/, with lowercase slugs; keeps the old links working.
const examplePages = fs
  .globSync("**/*.{md,mdx}", { cwd: new URL("./src/content/docs/examples", import.meta.url) })
  .map((file) => file.replace(/\.mdx?$/, "").replace(/(^|\/)index$/, ""));
const exampleRedirects = Object.fromEntries([
  ...examplePages.map((page) => [`/docs/examples/${page}`.replace(/\/$/, ""), `/examples/${page.toLowerCase()}${page ? "/" : ""}`]),
  // The old category pages only listed their examples.
  ...[...new Set(examplePages.filter((page) => page.includes("/")).map((page) => page.split("/")[0]))].map((dir) => [`/docs/examples/${dir}`, "/examples/"]),
]);

export default defineConfig({
  site: "https://pkijs.org",
  redirects: { ...exampleRedirects, "/docs/api": "/docs/api/readme/" },
  vite: {
    plugins: [runnableExamples()],
  },
  integrations: [
    starlight({
      title: "PKIjs",
      description: packageJSON.description,
      favicon: "/img/favicon.ico",
      logo: {
        light: "./public/img/logo_light.svg",
        dark: "./public/img/logo.svg",
        alt: "PKIjs",
        replacesTitle: true,
      },
      social: [{ icon: "github", label: "GitHub", href: "https://github.com/PeculiarVentures/PKI.js" }],
      customCss: ["./src/styles/custom.css"],
      components: {
        PageFrame: "./src/components/PageFrame.astro",
        // Topic links live in the header (SocialIcons), so the sidebar skips the plugin's topic list.
        Sidebar: "@astrojs/starlight/components/Sidebar.astro",
        SiteTitle: "./src/components/SiteTitle.astro",
        SocialIcons: "./src/components/SocialIcons.astro",
        ThemeSelect: "./src/components/ThemeSelect.astro",
      },
      expressiveCode: { themes: ["one-dark-pro", "one-light"] },
      head: [
        { tag: "meta", attrs: { property: "og:image", content: "https://pkijs.org/img/card.png" } },
        { tag: "meta", attrs: { name: "twitter:card", content: "summary_large_image" } },
      ],
      plugins: [
        starlightLinksValidator(),
        // Before typeDoc, which fills typeDocSidebarGroup in the sidebar this plugin writes.
        starlightSidebarTopics(
          [
            {
              label: "Documentation",
              link: "/docs/installation/",
              items: [{ label: "Getting started", items: ["docs/installation", { label: "API overview", slug: "docs/api/readme" }] }, typeDocSidebarGroup],
            },
            {
              label: "Examples",
              link: "/examples/",
              items: [
                "examples",
                { label: "Certificates and Revocation", items: [{ autogenerate: { directory: "examples/certificates-and-revocation" } }] },
                { label: "Signing and Encryption with CMS", items: [{ autogenerate: { directory: "examples/signing-and-encryption-with-CMS" } }] },
                { label: "Timestamping", items: [{ autogenerate: { directory: "examples/timestamping" } }] },
                { label: "Other", items: [{ autogenerate: { directory: "examples/other" } }] },
              ],
            },
          ],
          // The splash home page has no sidebar.
          { exclude: ["/"] },
        ),
        typeDoc({
          entryPoints: ["../src/index.ts"],
          tsconfig: "../tsconfig.json",
          output: "docs/api",
          sidebar: { label: "API", collapsed: false },
          typeDoc: {
            skipErrorChecking: true,
            disableSources: true,
          },
        }),
      ],
    }),
  ],
});
