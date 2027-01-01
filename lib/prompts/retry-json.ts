export const retryJsonPrompt = (problems: string[]) => `Your reply failed these checks:
${problems.map(p => `- ${p}`).join("\n")}
Return the same JSON again with only these fields corrected and everything else unchanged. Follow the original instructions, and return one complete JSON object with no Markdown.`;
