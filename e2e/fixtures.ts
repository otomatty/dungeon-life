// すべての筋書きが使う `test`。ブラウザーの `pageerror` と `console.error` を集め、テストの終わりに 1 件でもあれば失敗にする。
import { expect, test as base } from "@playwright/test";

/**
 * 既知で無害なエラー。理由を書いて 1 件ずつ足す。まとめて握りつぶさない。
 * 例: { pattern: /favicon/u, reason: "…" }
 */
const KNOWN_HARMLESS: readonly { pattern: RegExp; reason: string }[] = [];

export const test = base.extend<{ consoleErrors: string[] }>({
	consoleErrors: [
		async ({ page }, use) => {
			const errors: string[] = [];
			page.on("pageerror", (error) => {
				errors.push(`pageerror: ${error.message}`);
			});
			page.on("console", (message) => {
				if (message.type() !== "error") return;
				const text = message.text();
				if (KNOWN_HARMLESS.some(({ pattern }) => pattern.test(text))) return;
				errors.push(`console.error: ${text} (${message.location().url})`);
			});
			await use(errors);
			expect(errors, "ブラウザーのコンソールにエラーが出ています").toEqual([]);
		},
		{ auto: true },
	],
});

export { expect } from "@playwright/test";
