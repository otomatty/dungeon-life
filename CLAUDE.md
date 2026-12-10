@AGENTS.md

# Claude Code での作業

- コミット前に `bun run check` と `bun run test` を通す。整形の指摘は `bun run format` で直す。
- `main` に直接コミットせず、作業ブランチで作業する。プルリクエストは頼まれたときだけ作る。
- 文章では issue を `#12` と書く。コミットやプルリクエストで閉じるときは `Closes #12` と書く。
  ほかのリポジトリの issue は `owner/repo#12` と書く。
- 秘密の値(API キー、トークン、パスワード)はコード・コミット・issue に書かない。
  `.env*` と `.dev.vars*` は読んだり書き換えたりしない。`.env.example` と `.dev.vars.example` は例なので扱ってよい。
