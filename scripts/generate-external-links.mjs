import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { isIP } from "node:net";
import { join, relative, sep } from "node:path";
import { compile } from "@mdx-js/mdx";
import matter from "gray-matter";
import remarkGfm from "remark-gfm";

import { publications } from "../src/data/publications.ts";
import { canonicalizeNavigationUrl, isOwnedSiteHostname } from "../src/lib/browserSecurity.ts";

// Only static public web destinations belong in the generated part of the
// manifest. Other protocols and exceptional links require a manual entry.
function publicLink(value) {
  if (typeof value !== "string" || !/^(?:https?:)?\/\//i.test(value.trim())) return;
  const href = canonicalizeNavigationUrl(value.trim(), "https://techzjc.com/");
  if (!href || href.length > 2048) return;
  const url = new URL(href);
  const host = url.hostname;
  if (
    !host.includes(".") || isIP(host) || isOwnedSiteHostname(host) ||
    /\.(?:localhost|local|internal|lan|home|invalid|test)$/.test(host) ||
    /(?:^|\.)(?:lovehgg\.com|tnm589\.com|51\.la)$/.test(host)
  ) return;
  const sensitive = /^(?:(?:access|refresh|auth|id)?token|apikey|password|secret|signature|xamzsignature)$/i;
  for (const key of url.searchParams.keys()) {
    if (sensitive.test(key.replace(/[-_]/g, ""))) return;
  }
  return href;
}

// After remark has resolved references and GFM autolinks, inspect anchors
// without executing JSX expressions or treating code and embeds as links.
function anchorHref(node) {
  if (node.type === "element" && node.tagName === "a") return node.properties.href;
  if (!["mdxJsxTextElement", "mdxJsxFlowElement"].includes(node.type) || node.name !== "a") return;
  if (node.attributes.some(attr => attr.type === "mdxJsxExpressionAttribute")) return;
  const attrs = node.attributes.filter(attr => attr.name === "href");
  if (attrs.length !== 1) return;
  const value = attrs[0].value;
  if (typeof value === "string") return value;
  const expression = value?.data?.estree?.body[0]?.expression;
  if (expression?.type === "Literal") return expression.value;
}

export async function buildExternalLinks(papers, blogDirectory) {
  const urls = new Set();
  function add(value) {
    const href = publicLink(value);
    if (href) urls.add(href);
  }
  for (const paper of papers) {
    if (paper.doi) add("https://doi.org/" + paper.doi);
    add(paper.url);
    for (const author of paper.authors) {
      if (author.orcid) add("https://orcid.org/" + author.orcid);
    }
  }

  function collectAnchors() {
    function visit(node) {
      add(anchorHref(node));
      node.children?.forEach(visit);
    }
    return visit;
  }
  const files = await readdir(blogDirectory, { recursive: true, withFileTypes: true });
  for (const file of files) {
    if (!file.isFile() || !/\.mdx?$/.test(file.name) || file.name === "README.md") continue;
    const date = relative(blogDirectory, file.parentPath).split(sep).join("-");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const { content, data } = matter(await readFile(join(file.parentPath, file.name), "utf8"));
    if (data.draft === true || data.published === false || !["en-US", "zh-CN"].includes(data.lang)) continue;
    if (typeof data.time !== "string" || data.time.split(" ")[0] !== date) continue;
    await compile(content, { remarkPlugins: [remarkGfm], rehypePlugins: [collectAnchors] });
  }
  return { schemaVersion: 1, urls: [...urls].sort() };
}

if (import.meta.main) {
  const links = await buildExternalLinks(publications, "content/blog");
  if (links.urls.length === 0 || links.urls.length > 1024) {
    throw new Error("Check the content and browser manifest size limit before publishing links");
  }
  await mkdir("public/assets", { recursive: true });
  await writeFile("public/assets/external-links.json", JSON.stringify(links) + "\n");
  console.log("Generated " + links.urls.length + " publication and blog links");
}
