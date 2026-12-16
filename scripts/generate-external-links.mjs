import { execFileSync } from "node:child_process";
import { appendFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { compile } from "@mdx-js/mdx";
import matter from "gray-matter";
import remarkGfm from "remark-gfm";

import { canonicalizeNavigationUrl, isOwnedSiteHostname } from "../src/lib/browserSecurity.ts";

// Only static public web destinations belong in the generated part of the
// manifest. Other protocols and exceptional links require a manual entry.
function sensitiveParameter(key) {
  const name = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  return /token|secret|signature|password|passwd|credential|apikey|accesskey|privatekey|sessionid|bearer|authorization/.test(name)
    || /^(key|sig|auth|session|jwt|pass|pwd|code|policy)$/.test(name);
}

function publicLink(value) {
  if (typeof value !== "string" || !/^(?:https?:)?\/\//i.test(value.trim())) return;
  const href = canonicalizeNavigationUrl(value.trim(), "https://techzjc.com/");
  if (!href || href.length > 2048) return;
  const url = new URL(href);
  const host = url.hostname;
  if (
    !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(host) ||
    url.port === "0" || href.includes("\\") || isOwnedSiteHostname(host) ||
    /\.(?:localhost|local|internal|lan|home|invalid|test)$/.test(host) ||
    /(?:^|\.)(?:lovehgg\.com|tnm589\.com|51\.la)$/.test(host)
  ) return;
  // Fragments can also carry parameters, including hash-router queries.
  for (const part of [url.search, url.hash]) {
    const params = new URLSearchParams(part.slice(1).replace(/[?;]/g, "&"));
    for (const key of params.keys()) {
      if (sensitiveParameter(key)) return;
    }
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

function publicationLinks(papers) {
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

  return urls;
}

export async function blogLinks(blogDirectory) {
  const urls = new Set();
  function collectAnchors() {
    function visit(node) {
      const href = publicLink(anchorHref(node));
      if (href) urls.add(href);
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
    // Navigation trust is deliberately stricter than blog visibility.
    // A draft marker must never grant an outbound confirmation exemption.
    if (data.draft === true || data.published === false || !["en-US", "zh-CN"].includes(data.lang)) continue;
    if (typeof data.time !== "string" || data.time.split(" ")[0] !== date) continue;
    await compile(content, { remarkPlugins: [remarkGfm], rehypePlugins: [collectAnchors] });
  }
  return urls;
}

export function selectLinks(papers, blog, approvals) {
  if (!Array.isArray(approvals) || approvals.some(url => !url || publicLink(url) !== url)) {
    throw new Error("Blog approvals must be an array of exact, canonical public web URLs");
  }
  const allowed = new Set(approvals);
  const urls = publicationLinks(papers);
  const pending = [];
  for (const url of blog) {
    if (allowed.has(url)) urls.add(url);
    else if (!urls.has(url)) pending.push(url);
  }
  return { urls: [...urls].sort(), pending: pending.sort() };
}

// Both normal site pushes and blog-triggered workflow dispatches must come
// through the protected site branch. Never publish from a preview or a fork.
export function releaseInputs(env, siteHead, blogHead) {
  if (
    env.GITHUB_ACTIONS !== "true" ||
    env.GITHUB_REPOSITORY !== "g497813927/techzjc-index-page" ||
    env.GITHUB_REF !== "refs/heads/main" || env.GITHUB_REF_PROTECTED !== "true" ||
    !["push", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME) ||
    env.BLOG_CONTENT_REPOSITORY !== "g497813927/techzjc-blog-content" ||
    env.BLOG_CONTENT_REF !== "main" ||
    !/^[a-f0-9]{40}$/.test(siteHead) || env.GITHUB_SHA !== siteHead ||
    !/^[a-f0-9]{40}$/.test(blogHead) || env.BLOG_CONTENT_REVISION !== blogHead
  ) throw new Error("Link publication requires the verified site and blog main checkouts");
  return { ref: env.GITHUB_REF, commit: siteHead, blogRevision: blogHead };
}

const approvalFile = "src/data/approved-blog-links.json";
const readApprovals = async () => JSON.parse(await readFile(approvalFile, "utf8"));

async function review(write) {
  const approvals = await readApprovals();
  const { publications } = await import("../src/data/publications.ts");
  const { pending } = selectLinks(publications, await blogLinks("content/blog"), approvals);
  console.log(JSON.stringify(pending, null, 2));
  if (write && pending.length > 0) {
    const proposed = [...new Set([...approvals, ...pending])].sort();
    await writeFile(approvalFile, JSON.stringify(proposed, null, 2) + "\n");
    console.log("Review the proposed URLs in " + approvalFile + " before submitting a PR");
  }
}

async function generate() {
  const head = cwd => execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8" }).trim();
  const inputs = releaseInputs(process.env, head("."), head("content/blog"));
  execFileSync("git", ["diff", "--quiet", "HEAD", "--", "src/data/publications.ts", approvalFile]);
  const { publications } = await import("../src/data/publications.ts");
  const { urls, pending } = selectLinks(publications, await blogLinks("content/blog"), await readApprovals());
  if (urls.length === 0 || urls.length > 1024) {
    throw new Error("Check the content and browser manifest size limit before publishing links");
  }
  await mkdir("public/assets", { recursive: true });
  const feed = { schemaVersion: 1, ...inputs, urls };
  await writeFile("public/assets/external-links.json", JSON.stringify(feed) + "\n");
  const summary = "Published " + urls.length + " approved destinations. " +
    pending.length + " blog links await review. Run `npm run review:blog-links` with the latest blog checkout.";
  await appendFile(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
}

if (import.meta.main) {
  if (process.argv[2] === "--review") await review(process.argv.includes("--write"));
  else await generate();
}
