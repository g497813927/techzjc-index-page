#!/usr/bin/env node
import { execFile } from "node:child_process";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import {
  assertAccountMatches,
  assertImageMatches,
  fetchFunctionInfo,
  matchesResolvedImage,
  parseFunctionInfo,
} from "./fc-smoke.mjs";

const execFileAsync = promisify(execFile);
const digestPattern = /^sha256:[0-9a-f]{64}$/;

function assertReady(info) {
  if (info.state !== "Active" || info.lastUpdateStatus !== "Successful") {
    throw new Error("FC must be active with a successful update before rotating ACR tags");
  }
}

// The configured tag can still be needed for a cold start. Only write to
// the other slot. A retry of an already deployed digest reuses its slot.
export function selectSlot(info, image, digest, acceptedDigest) {
  // A failed update can leave the previous release serving. Only retry if
  // FC still resolves to the last accepted ACR release. Never rotate on failure.
  const recovering = info.state === "Active" && info.lastUpdateStatus === "Failed"
    && digestPattern.test(acceptedDigest)
    && matchesResolvedImage(info.customContainerConfig?.resolvedImageUri, image + "@" + acceptedDigest);
  if (!recovering) assertReady(info);
  const active = info.customContainerConfig?.image;
  if (typeof active !== "string") throw new Error("Cannot establish the current FC image tag");
  if (recovering && !active.startsWith(image + ":")) {
    throw new Error("Cannot verify the active ACR tag after a failed update");
  }
  const pinned = active.startsWith(image + "@") && digestPattern.test(active.slice(image.length + 1));
  if (!pinned && !active.startsWith(image + ":") && !active.startsWith("ghcr.io/")) {
    throw new Error("Cannot establish the current FC image tag");
  }
  const blue = image + ":fc-blue";
  const green = image + ":fc-green";
  if (active !== blue && active !== green) return blue;
  if (matchesResolvedImage(info.customContainerConfig.resolvedImageUri, image + "@" + digest)) {
    return active;
  }
  return active === blue ? green : blue;
}

async function readDigest(ref) {
  const { stdout } = await execFileAsync("docker", [
    "buildx", "imagetools", "inspect", "--format", "{{.Manifest.Digest}}", ref,
  ]);
  const digest = stdout.trim();
  if (!digestPattern.test(digest)) throw new Error("Invalid manifest digest for " + ref);
  return digest;
}

async function tagDigest(image, digest, target) {
  await execFileAsync("docker", [
    "buildx", "imagetools", "create", "--prefer-index=false", "--tag", target,
    image + "@" + digest,
  ]);
  if (await readDigest(target) !== digest) {
    throw new Error("Registry returned a different digest for " + target);
  }
}

export async function rotateAfterSmoke(info, image, slot, digest, registry) {
  assertReady(info);
  if (slot !== image + ":fc-blue" && slot !== image + ":fc-green") {
    throw new Error("Expected an ACR release slot");
  }
  assertImageMatches(info, slot, image + "@" + digest);
  if (await registry.readDigest(slot) !== digest) {
    throw new Error("The deployed ACR tag changed during verification");
  }
  // latest only advances after smoke. Repeating a completed rotation must
  // never replace the rollback with the current release.
  const latest = image + ":latest";
  let previous;
  try {
    previous = await registry.readDigest(latest);
  } catch (error) {
    // Buildx reports this exact reference when ACR has no accepted release yet.
    // Auth failures, timeouts and other lookup errors must not advance latest.
    if (error.code !== 1 || !error.stderr?.trimEnd().endsWith(latest + ": not found")) {
      throw error;
    }
    return registry.tagDigest(image, digest, latest);
  }
  if (previous === digest) return;
  const inactive = slot === image + ":fc-blue" ? image + ":fc-green" : image + ":fc-blue";
  await registry.tagDigest(image, previous, image + ":fc-rollback");
  // This slot may still hold a release that failed its smoke test.
  await registry.tagDigest(image, previous, inactive);
  await registry.tagDigest(image, digest, latest);
}

async function run(action) {
  const {
    IMAGE: image, IMAGE_DIGEST: digest, IMAGE_FULL: slot,
    ALIYUN_ACCOUNT_ID: account, REGION: region, FC_NAME: name,
  } = process.env;
  if (!/^crpi-[a-z0-9]+\.cn-hangzhou\.personal\.cr\.aliyuncs\.com\/techzjc\/index-page$/.test(image)
      || !digestPattern.test(digest) || region !== "cn-hangzhou" || !name || !account) {
    throw new Error("Invalid ACR release settings");
  }
  const info = parseFunctionInfo(await fetchFunctionInfo({ "--function": name, "--region": region }));
  assertAccountMatches(info, account);
  if (action === "prepare") {
    const accepted = info.lastUpdateStatus === "Failed" ? await readDigest(image + ":latest") : undefined;
    const target = selectSlot(info, image, digest, accepted);
    if (accepted && await readDigest(info.customContainerConfig.image) !== accepted) {
      throw new Error("Live ACR tag differs from the last accepted release");
    }
    if (target !== info.customContainerConfig.image) {
      await tagDigest(image, digest, target);
    } else if (await readDigest(target) !== digest) {
      throw new Error("Live ACR tag changed");
    }
    console.log(target);
  } else if (action === "finish") {
    await rotateAfterSmoke(info, image, slot, digest, { readDigest, tagDigest });
    console.log("ACR release and rollback tags verified");
  } else {
    throw new Error("Expected prepare or finish");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run(process.argv[2]);
}
