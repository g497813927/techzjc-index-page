import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildExternalLinks } from "./generate-external-links.mjs";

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
  return { post, build: (papers = []) => buildExternalLinks(papers, root) };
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
    schemaVersion: 1,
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
