// すべての筋書きが使う `test`。ブラウザーの `pageerror` と `console.error` を集め、テストの終わりに 1 件でもあれば失敗にする。
import { expect, test as base } from "@playwright/test";

/**
 * 既知で無害なエラー。理由を書いて 1 件ずつ足す。まとめて握りつぶさない。
 * 例: { pattern: /favicon/u, reason: "…" }
 */
const KNOWN_HARMLESS: readonly { pattern: RegExp; reason: string }[] = [
	{
		pattern: /Failed to load resource: net::ERR_FAILED \(.*\/api\/saves\//u,
		reason:
			"セーブの API に届かない場合を確かめるテストが、わざと通信を切っている。ブラウザーが失敗を記録するだけで、ゲームは端末の写しで続く。",
	},
];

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
				const line = `console.error: ${text} (${message.location().url})`;
				if (KNOWN_HARMLESS.some(({ pattern }) => pattern.test(line))) return;
				errors.push(line);
			});
			await use(errors);
			expect(errors, "ブラウザーのコンソールにエラーが出ています").toEqual([]);
		},
		{ auto: true },
	],
});

export { expect } from "@playwright/test";
