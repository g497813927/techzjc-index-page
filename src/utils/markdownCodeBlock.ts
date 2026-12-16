/** Keep embedded examples in third-party notices inside the surrounding block. */
export function markdownCodeBlock(language: "yaml" | "text", content: string): string {
    let length = 3;
    for (const run of content.matchAll(/`+/g)) {
        length = Math.max(length, run[0].length + 1);
    }
    const fence = "`".repeat(length);
    return `${fence}${language}\n${content}\n${fence}`;
}
