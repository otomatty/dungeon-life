// すべての筋書きが使う `test`。ブラウザーの `pageerror` と `console.error` を集め、テストの終わりに 1 件でもあれば失敗にする。
import { expect, test as base } from "@playwright/test";

/**
 * 既知で無害なエラー。理由を書いて 1 件ずつ足す。まとめて握りつぶさない。
 * 例: { pattern: /favicon/u, reason: "…" }
 */
const KNOWN_HARMLESS: readonly { pattern: RegExp; reason: string }[] = [];

/** テストが自分で宣言する、予期した通信エラーの許可。ほかのテストには効かない。 */
export interface ConsoleErrors {
	/** 集めたエラー(許可したものを除く)。 */
	readonly errors: string[];
	/** このテストだけ、`pattern` に合うエラーを除く。理由を必ず書く。 */
	allow: (pattern: RegExp, reason: string) => void;
}

export const test = base.extend<{ consoleErrors: ConsoleErrors }>({
	consoleErrors: [
		async ({ page }, use) => {
			const errors: string[] = [];
			const allowed: RegExp[] = [];
			page.on("pageerror", (error) => {
				errors.push(`pageerror: ${error.message}`);
			});
			page.on("console", (message) => {
				if (message.type() !== "error") return;
				const text = message.text();
				const line = `console.error: ${text} (${message.location().url})`;
				if (KNOWN_HARMLESS.some(({ pattern }) => pattern.test(line)) || allowed.some((pattern) => pattern.test(line)))
					return;
				errors.push(line);
			});
			await use({
				errors,
				allow: (pattern, reason) => {
					if (reason === "") throw new Error("許可する理由を書いてください");
					allowed.push(pattern);
				},
			});
			expect(errors, "ブラウザーのコンソールにエラーが出ています").toEqual([]);
		},
		{ auto: true },
	],
});

export { expect } from "@playwright/test";
