# Techzjc Index Page

[![GitHub Workflow Status](https://img.shields.io/github/actions/workflow/status/g497813927/techzjc-index-page/build-container.yml?branch=main)](https://github.com/g497813927/techzjc-index-page/actions/workflows/build-container.yml) [![GitHub license](https://img.shields.io/github/license/g497813927/techzjc-index-page)](https://github.com/g497813927/techzjc-index-page/blob/main/LICENSE) [![GitHub issues](https://img.shields.io/github/issues/g497813927/techzjc-index-page)](https://github.com/g497813927/techzjc-index-page/issues) [![GitHub pull requests](https://img.shields.io/github/issues-pr/g497813927/techzjc-index-page)](https://github.com/g497813927/techzjc-index-page/pulls) [![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/g497813927/techzjc-index-page) 

This is the index page for Techzjc's personal site using React + TypeScript + Next.js framework.

## Node.js runtime

Use Node.js 26.15.1 or a newer 26.x release. Version 26.15.1 fixes a [critical vulnerability in `JSON.parse()`](https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability) affecting earlier 26.x releases.

```sh
nvm install
nvm use
npm ci
```

CI reads `.nvmrc`, and every Docker stage uses Node.js 26.15.1 on Alpine 3.25. The Dockerfile installs the official Node.js release with pinned SHA-256 checksums so security updates do not depend on Docker Hub image publication. AMD64 uses the official musl binary; ARM64 builds the verified source archive, following the [Node.js Alpine image recipe](https://github.com/nodejs/docker-node/blob/main/26/alpine3.25/Dockerfile). Keep the runtime versions and archive checksums aligned when updating Node.js.

The package engine range also selects Node 26 on Vercel, where minor and patch versions are managed by the platform. Rebuild and redeploy existing containers to apply runtime fixes; changing npm packages alone does not update Node.js. Verify the actual `nodeVersion` at `/api/healthz` after deployment, including on Vercel.

## Outbound links

Only the protected `main` release workflow generates the production link list.
It checks the site and blog revisions and includes the resulting file in the
Alibaba Cloud image. Local builds, Vercel builds, PRs and previews do not
publish it. The navigation API checks the deployed site and blog revisions.
It compares the file's SHA-256 digest with the artifact from the latest
successful site `main` workflow on GitHub before updating its [live list](https://api.techzjc.com/v1/navigation/external-links).

**Publications** use the DOI, article URL and ORCIDs from
`src/data/publications.ts`. Merging the publication into site `main` approves
those exact destinations.

**Blog posts** can publish independently. Their links keep the outbound
confirmation prompt until the exact URL is also approved on site `main`.
The main workflow summary counts pending links. To review them locally,
update the nested blog checkout to the published revision and run
`npm run review:blog-links`. Use `npm run review:blog-links -- --write` to
prepare a proposed change to [the approval file](src/data/approved-blog-links.json).
Review the diff, remove any unwanted entries, then submit the change through
the normal PR process. Running this command never updates the API.

The generator preserves queries and fragments. It reads static Markdown,
GFM and MDX anchors, omitting code, embedded resources, drafts and dynamic
expressions. A post marked `draft: true` or `published: false` cannot confer
trust even if a page for it is visible. This rule governs navigation only.
Common credential parameters are excluded from queries and fragments.
Keep confidential URLs out of both repositories. A removed link
drops out of the generated list when no published source uses it. Remove
obsolete approvals from the file to prevent future reuse.

The API refreshes every five minutes and retains manual site links. A failed
refresh leaves the last valid list in place. Run `npm run test:external-links`
to test extraction and approval rules with disposable fixtures.

## Alibaba Cloud deployment

On `main`, GitHub Actions builds a Linux AMD64 image with the pinned blog revision. Function Compute (FC) pulls an ACR tag. The smoke test checks the account, tag and resolved image digest before invoking FC to verify the region, site commit and blog revision.

For Alibaba Cloud Container Registry (ACR), set the repository variable `ACR_IMAGE` to the Hangzhou repository path ending in `/techzjc/index-page`, without a tag. Store `ACR_USERNAME` and `ACR_PASSWORD` in the `acr-publish` GitHub environment and limit its deployment branches to `main`. Leave ACR's source builds disabled.

Pushes and manual runs with `registry=auto` use the repository variable `FC_REGISTRY`. Set it to `acr` after a successful manual `acr` run. To use GHCR for a single release, select `ghcr-legacy` on `main`. GHCR uses the existing `IMAGE` variable and is also the fallback when `FC_REGISTRY` is unset.

ACR builds publish `fc-candidate`. The deployment alternates between `fc-blue` and `fc-green`, copying the exact build digest to the inactive tag. Only after the FC update and smoke test pass does CI move `fc-rollback` to the last accepted digest and `latest` to the new one. Reserve these tags for the workflow. Older versioned tags require manual removal on ACR Personal Edition.

## TypeScript compilers

`npm run typecheck` uses the TypeScript 7 native compiler. Both production build commands run this check after Next.js generates its route types. The `typescript` dependency aliases Microsoft's TypeScript 6 compatibility package because ESLint, the Next.js editor plugin, and the test loaders still use its JavaScript compiler API. The native compiler is installed separately as `@typescript/native`, following [Microsoft's side-by-side setup](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-6-0). Keep both dependencies until those API consumers support TypeScript 7.

## Any suggestions or issues?

Feel free to open an issue or a pull request!

## License

This project is licensed under the MIT License. See the [LICENSE](./LICENSE) file for details.
