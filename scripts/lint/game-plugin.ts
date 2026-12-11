import { definePlugin, defineRule, type ESTree } from "@oxlint/plugins";

const MATH_TYPES = new Set([
	"Vector2",
	"Vector3",
	"Vector4",
	"Color",
	"Matrix3",
	"Matrix4",
	"Quaternion",
	"Euler",
	"Box3",
	"Sphere",
	"Ray",
	"Plane",
	"Raycaster",
	"Frustum",
]);

function nameOf(node: ESTree.Node): string | undefined {
	if (node.type === "Identifier" || node.type === "PrivateIdentifier") return node.name;
	if (node.type === "Literal" && typeof node.value === "string") return node.value;
	return undefined;
}

function functionName(node: ESTree.Node): string | undefined {
	if (node.type === "FunctionDeclaration") return node.id?.name;
	if (node.type !== "FunctionExpression" && node.type !== "ArrowFunctionExpression") return undefined;
	const owner = node.parent;
	if (
		(owner.type === "MethodDefinition" || owner.type === "Property" || owner.type === "PropertyDefinition") &&
		owner.value === node &&
		(!owner.computed || owner.key.type === "Literal")
	) {
		return nameOf(owner.key);
	}
	if (owner.type === "VariableDeclarator" && owner.init === node) return nameOf(owner.id);
	return node.type === "FunctionExpression" ? node.id?.name : undefined;
}

function mathConstructor(callee: ESTree.Expression): string | undefined {
	if (callee.type === "Identifier" && MATH_TYPES.has(callee.name)) return callee.name;
	if (callee.type !== "MemberExpression" || callee.object.type !== "Identifier" || callee.object.name !== "THREE") {
		return undefined;
	}
	const name = nameOf(callee.property);
	if (name !== undefined && (!callee.computed || callee.property.type === "Literal") && MATH_TYPES.has(name)) {
		return `THREE.${name}`;
	}
	return undefined;
}

const noAllocInUpdate = defineRule({
	meta: {
		messages: {
			allocation:
				"毎コマ呼ばれる {{functionName}} の中で new {{constructor}}() を作らない。使い回す値をフィールドやモジュールの定数に持つ(#8)。",
		},
	},
	create(context) {
		// Game passes this.frame to requestAnimationFrame.
		const isGame = context.filename.replaceAll("\\", "/").endsWith("/src/client/game/Game.ts");
		return {
			NewExpression(node) {
				const constructor = mathConstructor(node.callee);
				if (constructor === undefined) return;
				for (let owner: ESTree.Node | null = node.parent; owner !== null; owner = owner.parent) {
					const name = functionName(owner);
					if (name !== undefined && (name.startsWith("update") || (isGame && name === "frame"))) {
						context.report({ node, messageId: "allocation", data: { functionName: name, constructor } });
						return;
					}
				}
			},
		};
	},
});

const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
const ERROR_TYPES = new Set([
	"Error",
	"TypeError",
	"RangeError",
	"ReferenceError",
	"SyntaxError",
	"EvalError",
	"URIError",
	"AggregateError",
]);

function isErrorArgument(node: ESTree.Node): boolean {
	for (let child = node, parent = child.parent; parent !== null; child = parent, parent = child.parent) {
		if (parent.type === "ArrowFunctionExpression" || parent.type === "FunctionExpression") return false;
		if (parent.type === "NewExpression" && parent.callee.type === "Identifier" && ERROR_TYPES.has(parent.callee.name)) {
			return parent.arguments.some((argument) => argument === child);
		}
	}
	return false;
}

const textInContent = defineRule({
	meta: { messages: { text: "画面に出す文字列は content.ts に置く(#8)。" } },
	create(context) {
		const filename = context.filename.replaceAll("\\", "/");
		if (filename.endsWith("/content.ts") || /\/src\/client\/game\/dungeon\/autoplay(?:Stats)?\.ts$/u.test(filename)) {
			return {};
		}
		function report(node: ESTree.Node) {
			if (!isErrorArgument(node)) context.report({ node, messageId: "text" });
		}
		return {
			Literal(node) {
				if (typeof node.value === "string" && JAPANESE.test(node.value)) report(node);
			},
			TemplateLiteral(node) {
				if (node.quasis.some(({ value }) => JAPANESE.test(value.cooked ?? value.raw))) report(node);
			},
		};
	},
});

export default definePlugin({
	meta: { name: "game" },
	rules: { "no-alloc-in-update": noAllocInUpdate, "text-in-content": textInContent },
});
