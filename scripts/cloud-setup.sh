#!/bin/bash

log_failure() {
	printf '[setup] %s\n' "$*" >&2
}

[[ -d ./dungeon-life ]] || exit 0
if ! cd ./dungeon-life 2>/dev/null; then
	log_failure 'dungeon-life に移動できませんでした。'
	exit 0
fi

node_dir=/opt/node24

can_reuse_node() {
	local installed=$1 required=$2
	[[ $installed =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ && $installed == "v${required%%.*}."* ]] || return 1
	printf '%s\n' "$required" "${installed#v}" | LC_ALL=C sort -V -C
}

# 取得・展開・依存のインストールの制限時間は合計 20 + 90 + 30 + 60 × 2 = 260 秒（強制終了までの猶予を除く）。
install_node() (
	archive="node-v${node_version}-linux-x64.tar.xz"
	url="https://nodejs.org/dist/v${node_version}"
	download_dir=$(mktemp -d /tmp/dungeon-life-node.XXXXXXXX) || return 1
	trap 'rm -rf -- "$download_dir"' EXIT
	cd "$download_dir" || return 1

	timeout --kill-after=2s 20s curl -fsSL --max-time 15 --retry 1 --retry-max-time 20 -o SHASUMS256.txt "$url/SHASUMS256.txt" &&
		timeout --kill-after=2s 90s curl -fsSL --max-time 60 --retry 1 --retry-max-time 90 -o "$archive" "$url/$archive" &&
		awk -v archive="$archive" '$2 == archive { print }' SHASUMS256.txt | sha256sum --check --status --strict &&
		mkdir -p "$node_dir" &&
		timeout --kill-after=2s 30s tar -xJf "$archive" --strip-components=1 -C "$node_dir"
)

if node_version=$(cat .node-version 2>/dev/null) && [[ $node_version =~ ^24\.[0-9]+\.[0-9]+$ ]]; then
	installed_version=$(timeout --kill-after=1s 5s "$node_dir/bin/node" --version 2>/dev/null) || installed_version=
	# 同じメジャー版で .node-version 以上の Node.js は再利用する。
	if can_reuse_node "$installed_version" "$node_version" || install_node >/dev/null 2>&1; then
		# セッションの PATH では /root/.local/bin が /opt/node22/bin より先にある。
		# このスクリプトでも、依存パッケージのインストールと版の表示に同じリンクを使う。
		if mkdir -p "$HOME/.local/bin" 2>/dev/null; then
			for node_command in node npm npx corepack; do
				if ! ln -sfn "$node_dir/bin/$node_command" "$HOME/.local/bin/$node_command" 2>/dev/null; then
					log_failure "${node_command} のリンクを作れませんでした。"
				fi
			done
			export PATH="$HOME/.local/bin:$PATH"
		else
			log_failure 'リンクの置き場所 $HOME/.local/bin を作れませんでした。'
		fi
	else
		log_failure "Node.js ${node_version} の取得、ハッシュの検証、展開のいずれかに失敗しました。"
	fi
else
	log_failure '.node-version から Node.js 24 の版を読み取れませんでした。'
fi

# 依存パッケージのインストールは各試行に時間の上限を設ける。
# Git の作業コピーでは、依存のインストール時に prepare が Vite+ のフックを設定する。
if ! timeout --kill-after=2s 60s bun install --frozen-lockfile; then
	log_failure 'bun install --frozen-lockfile に失敗しました。もう一度試します。'
	if ! timeout --kill-after=2s 60s bun install --frozen-lockfile; then
		log_failure '再試行でも依存パッケージを入れられませんでした。'
	fi
fi

# Playwright は /usr/bin/google-chrome (CHROME_PATH) か /opt/pw-browsers/chromium を使う。
# WebGL はソフトウェア描画。

for version_command in node bun ./node_modules/.bin/cf; do
	if version_output=$(timeout --kill-after=1s 5s "$version_command" --version 2>/dev/null); then
		printf '[setup] %s %s\n' "${version_command##*/}" "$version_output"
	else
		log_failure "${version_command} --version に失敗しました。"
	fi
done

exit 0
