# Techzjc Index Page

[![GitHub Workflow Status](https://img.shields.io/github/actions/workflow/status/g497813927/techzjc-index-page/build-container.yml?branch=main)](https://github.com/g497813927/techzjc-index-page/actions/workflows/build-container.yml) [![GitHub license](https://img.shields.io/github/license/g497813927/techzjc-index-page)](https://github.com/g497813927/techzjc-index-page/blob/main/LICENSE) [![GitHub issues](https://img.shields.io/github/issues/g497813927/techzjc-index-page)](https://github.com/g497813927/techzjc-index-page/issues) [![GitHub pull requests](https://img.shields.io/github/issues-pr/g497813927/techzjc-index-page)](https://github.com/g497813927/techzjc-index-page/pulls) [![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/g497813927/techzjc-index-page) 

This is the index page for Techzjc's personal site using React + TypeScript + Next.js framework.

## Node.js runtime

Use Node.js 26.15.0 or a newer 26.x release. This is the minimum patched 26.x version for the [December 2026 security release](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases).

```sh
nvm install
nvm use
npm ci
```

CI reads `.nvmrc`, and every Docker stage uses Node.js 26.15.0 on Alpine 3.24. The Dockerfile installs the official Node.js release with pinned SHA-256 checksums so security updates do not depend on Docker Hub image publication. AMD64 uses the official musl binary; ARM64 builds the verified source archive, following the [Node.js Alpine image recipe](https://github.com/nodejs/docker-node/blob/main/26/alpine3.24/Dockerfile). Keep the runtime versions and archive checksums aligned when updating Node.js.

The package engine range also selects Node 26 on Vercel, where minor and patch versions are managed by the platform. Rebuild and redeploy existing containers to apply runtime fixes; changing npm packages alone does not update Node.js. Verify the actual `nodeVersion` at `/api/healthz` after deployment, including on Vercel.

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
