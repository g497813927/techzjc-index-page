import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { blogLinks, releaseInputs, selectLinks } from "./generate-external-links.mjs";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "site-external-links-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "2026/01/21");
  mkdirSync(dir, { recursive: true });
  function post(name, body, flags = "") {
    const path = join(dir, name);
    writeFileSync(path, `---
title: Example
time: "2026-01-21 12:00:00"
lang: en-US
tags: ["https://example.org/tag"]
${flags}
---
${body}
`);
    return path;
  }
  async function build(papers = []) {
    const candidates = await blogLinks(root);
    return selectLinks(papers, candidates, [...candidates]);
  }
  return { post, build };
}

test("keeps DOI, full-text and ORCID destinations, sorted and deduplicated across sources", async t => {
  const { post, build } = fixture(t);
  const url = "https://example.org/Article?b=2&a=1#Page";
  const author = { orcid: "0009-0003-5719-909X" };
  post("reference.mdx", "[Author](https://orcid.org/0009-0003-5719-909X)");
  const papers = [
    { doi: "10.1145/3860405.3860406", url, authors: [author, {}] },
    { url: "https://example.com/full", authors: [author] },
  ];
  assert.deepEqual(await build(papers), {
    pending: [],
    urls: [
      "https://doi.org/10.1145/3860405.3860406",
      "https://example.com/full",
      url,
      "https://orcid.org/0009-0003-5719-909X",
    ],
  });
});

test("resolves GFM, referenced links, linked images and static MDX anchors", async t => {
  const { post, build } = fixture(t);
  post("links.md", `See https://example.org/src#L1063.

[Reference][doc] and [![cover](https://example.org/image)](//example.org/book)

[doc]: http://example.com/docs?b=2&a=1#Notes
[unused]: https://example.org/unused`);
  post("more-links.mdx", `See <a href="https://example.org/a?x=1&amp;y=2">A</a>.

<a href={"https://example.org/b"}>B</a>`);
  assert.deepEqual((await build()).urls, [
    "http://example.com/docs?b=2&a=1#Notes",
    "https://example.org/a?x=1&y=2",
    "https://example.org/b",
    "https://example.org/book",
    "https://example.org/src#L1063",
  ]);
});

test("omits unpublished posts, metadata, code, embeds and dynamic anchors", async t => {
  const { post, build } = fixture(t);
  post("README.md", "https://example.org/readme");
  post("draft.mdx", "https://example.org/draft", "draft: true");
  post("hidden.md", "https://example.org/hidden", "published: false");
  post("public.mdx", `\`https://example.org/code\`

~~~md
[example](https://example.org/inside)
~~~

![photo](https://example.org/picture)

<Image src="https://example.org/photo" />
<iframe src="https://example.org/embed" />
<a href={target}>dynamic</a>
<a href="https://example.org/overridden" {...props}>spread</a>`);
  assert.deepEqual((await build()).urls, []);
});

test("excludes internal, private and credential-bearing links", async t => {
  const { post, build } = fixture(t);
  post("examples.mdx", [
    "./other", "#chapter", "/blog", "https://techzjc.com/en-US", "mailto:hello@example.org",
    "http://localhost:3000/post", "https://127.0.0.1/info", "http://[::1]/test",
    "https://example.org/?api_key=example", "http://files.internal/path",
    "https://sub_name.example.org/doc", "https://example.org:0/",
    "https://user:pass@example.org/", "https://example.org/page?token=example",
  ].map(url => `[link](${url})`).join("\n\n"));
  assert.deepEqual((await build([{ authors: [], url: "https://example.com/?token=example" }])).urls, []);
});

test("regenerates from current inputs and keeps shared links until the last use disappears", async t => {
  const { post, build } = fixture(t);
  const first = "https://example.org/first";
  const second = "https://example.org/second";
  const paper = { authors: [], url: first };
  assert.deepEqual((await build([paper])).urls, [first]);
  post("new.mdx", first);
  assert.deepEqual((await build([paper])).urls, [first]);
  assert.deepEqual((await build()).urls, [first]);
  const edited = post("new.mdx", second);
  assert.deepEqual((await build([paper])).urls, [first, second]);
  assert.deepEqual((await build()).urls, [second]);
  rmSync(edited);
  assert.deepEqual((await build()).urls, []);
});

test("only exact active blog links approved in the site repo may join publication URLs", () => {
  const approved = "https://example.org/guide?view=one#notes";
  const page = "https://example.org/paper";
  const variants = [
    "https://example.org/guide?view=two#notes",
    "https://example.org/guide?view=one#other",
    "https://example.org/new",
  ].sort();
  const candidates = new Set([approved, page, ...variants]);
  const paper = { url: page, authors: [] };
  assert.deepEqual(selectLinks([paper], candidates, [approved]), {
    urls: [approved, page], pending: variants,
  });
  assert.deepEqual(selectLinks([], candidates, []).urls, []);
  assert.deepEqual(selectLinks([], new Set(), [approved]).urls, []);
  assert.throws(() => selectLinks([], candidates, ["*.example.org"]));
  assert.throws(() => selectLinks([], candidates, ["https://example.org/a?x=\\b"]));
});

test("only the protected site main run with its two checked-out revisions may publish", () => {
  const site = "1".repeat(40);
  const blog = "2".repeat(40);
  const env = {
    GITHUB_ACTIONS: "true",
    GITHUB_REPOSITORY: "g497813927/techzjc-index-page",
    GITHUB_REF: "refs/heads/main",
    GITHUB_REF_PROTECTED: "true",
    GITHUB_EVENT_NAME: "push",
    GITHUB_SHA: site,
    BLOG_CONTENT_REPOSITORY: "g497813927/techzjc-blog-content",
    BLOG_CONTENT_REF: "main",
    BLOG_CONTENT_REVISION: blog,
  };
  for (const event of ["push", "workflow_dispatch"]) {
    assert.deepEqual(releaseInputs({ ...env, GITHUB_EVENT_NAME: event }, site, blog), {
      ref: "refs/heads/main", commit: site, blogRevision: blog,
    });
  }
  for (const overrides of [
    { GITHUB_ACTIONS: undefined },
    { GITHUB_REPOSITORY: "fork/techzjc-index-page" },
    { GITHUB_REF: "refs/heads/next-preview" },
    { GITHUB_REF: "refs/tags/main" },
    { GITHUB_REF_PROTECTED: "false" },
    { GITHUB_EVENT_NAME: "pull_request" },
    { BLOG_CONTENT_REF: "draft" },
    { BLOG_CONTENT_REPOSITORY: "fork/techzjc-blog-content" },
    { BLOG_CONTENT_REVISION: site },
    { GITHUB_SHA: blog },
  ]) assert.throws(() => releaseInputs({ ...env, ...overrides }, site, blog));
});

test("ordinary builds clear stale assets and production requires the exact artifact", t => {
  const cwd = mkdtempSync(join(tmpdir(), "site-asset-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const file = join(cwd, "public/assets/external-links.json");
  const script = fileURLToPath(new URL("./prepare-link-asset.mjs", import.meta.url));
  const prepare = digest => execFileSync(process.execPath, [script], {
    cwd, env: { ...process.env, APPROVED_LINKS_SHA256: digest }, stdio: "pipe",
  });
  prepare("");
  mkdirSync(join(cwd, "public/assets"), { recursive: true });
  writeFileSync(file, "stale");
  prepare("");
  assert.equal(existsSync(file), false);
  const digest = createHash("sha256").update("approved").digest("hex");
  assert.throws(() => prepare(digest));
  writeFileSync(file, "wrong");
  assert.throws(() => prepare(digest), /differ from the approved/);
  writeFileSync(file, "approved");
  prepare(digest);
  assert.equal(existsSync(file), true);
});

test("omits sensitive parameters in paper and blog links, including fragments", async t => {
  const { post, build } = fixture(t);
  const urls = [
    "https://example.org/page?client_secret=demo",
    "https://example.org/page?oauth_token=demo",
    "https://example.org/page#oauth.token=demo",
    "https://example.org/page?X-Amz-Security-Token=demo",
    "https://example.org/page?custom[accessToken]=demo",
    "https://example.org/page?X-API-Key=demo",
    "https://example.org/page#access_token=demo",
    "https://example.org/page#/page?x=1&client%5Fsecret=demo",
  ];
  post("params.mdx", urls.map(url => `[example](${url})`).join("\n\n"));
  assert.deepEqual((await build(urls.map(url => ({ url, authors: [] })))).urls, []);
  for (const url of urls) assert.throws(() => selectLinks([], new Set([url]), [url]));
});
