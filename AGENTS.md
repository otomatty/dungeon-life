# エージェント向けの手引き

このリポジトリは AI エージェントと一緒に開発する前提で作られています。
作業の前に `README.md` のディレクトリ構成も読んでください。

このゲームは方向を作り直した。コードは以前の試作(町とダンジョン)から作り替えている途中。
全体の入口は issue [#3](https://github.com/otomatty/dungeon-life/issues/3)、世界観の設定は [docs/lore.md](docs/lore.md)([#62](https://github.com/otomatty/dungeon-life/issues/62))、土地と村の設計は [docs/world.md](docs/world.md)([#24](https://github.com/otomatty/dungeon-life/issues/24))、
セーブに入れる物とその形は [docs/save.md](docs/save.md)([#25](https://github.com/otomatty/dungeon-life/issues/25))、
住民に教える段取りの設計は [docs/plan.md](docs/plan.md)([#72](https://github.com/otomatty/dungeon-life/issues/72))にある。

## 使う道具

- パッケージ管理は **Bun**(`bun add`、`bun install`、`bun run <script>`)。npm / pnpm / yarn は使わない。
- Node.js の版は `.node-version`、Bun の版は `package.json` の `packageManager` で決める。
- Cloudflare の操作は **cf CLI** と `cloudflare.config.ts`。Wrangler と `wrangler.jsonc` は追加しない。
  - コマンドは記憶に頼らず `cf cli search "<やりたいこと>"` で探し、`--help` と `--dry-run` で確かめる。
- ビルド・整形・リント・テストは **Vite+**(`vp`)。ESLint や Prettier は追加しない。

## 変更したら必ず実行する

```sh
bun run check   # 型チェック + 整形チェック + リント + 無効化コメントと独自ルールの確認
bun run test
```

テストは 2 種類ある。どちらも `bun run test` で動く。

| 置き場所                       | 動く場所                                                                          | 書くもの                                                                                      |
| ------------------------------ | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `test/*.test.ts`               | Workers ランタイム(プロジェクト `workers`)                                        | 描画と DOM に依存しない計算(段取り・迷宮・セーブ・API など)                                   |
| `test/browser/*.test.ts`       | Chromium(プロジェクト `browser`)                                                  | DOM に依存する画面の部品(`ui.ts`・`planEditor.ts`・`input.ts`・`cameraPanel.ts`・`screen.ts`) |
| `test/browser/touch/*.test.ts` | Chromium を指で触る端末(縦持ちのスマートフォン)として動かす(プロジェクト `touch`) | 縦に持った端末だけで起きること(ページを回す、タッチ用の部品)                                  |

- 計算のテストは `test/` に書く。DOM や three.js を import したくなったら、ブラウザのテストに書く。
- ブラウザのテストは `test/browser/page.ts` の `usePage()` を呼ぶと、テストごとに `index.html` の `<body>` と
  `src/client/style.css` を本物と同じに作り直す。部品が `window` に登録したリスナーも、テストごとに外す。
  画面に出ているもの(文字・`hidden`・クラス・押せるか)で確かめ、内部の変数はのぞかない。
- 時間で進むもの(トースト、数字が浮く表示)は `vi.useFakeTimers()` で進め、`setTimeout` で待たない。
- 動かすには `bun run test:browser`(ブラウザ側だけ)、`bun run test:workers`(Workers 側だけ)。
  手元で初めて動かすときは `bun x playwright install chromium` でブラウザを入れる。
- Playwright の版は `package.json` で厳密に固定している。版ごとに対応する Chromium が決まっていて、
  版を上げたら CI や手元のブラウザも入れ直しになるため、上げるときは `bun x playwright install` をやり直す。
- WebGL は GPU のない環境でも動くよう、`vitest.config.ts` でソフトウェア描画の起動引数を渡している。
- 型は `test/browser` を DOM の型で検査する(`tsconfig.client.json`)。`test/` の残りは Workers の型。

通しのテスト(#14)は `e2e/*.spec.ts` に置く。実際のブラウザ(Chromium、ソフトウェア描画)で開発サーバーを動かし、
町から迷宮までを遊ぶ。設定は `playwright.config.ts`(`webServer` が `bun run db:local` と `bun run dev` を起動する)。
動かすには `bun run e2e`。Vitest は `e2e/` を拾わず、Playwright は `test/` を拾わない。書き方の決まり:

- 共通の道具は `e2e/game.ts`(ページを開く `openGame`、セーブで主人公を置く `makeSave`、画面から手数や位置を読む関数)、
  `test` は `e2e/fixtures.ts` のものを使う。
- 待つときは時間でなく画面の状態を待つ(`expect(...).toHaveText`、`expect.poll`)。ソフトウェア描画は遅い。
- 迷宮に入るテストは、`?seed=` と `?floor=` で種と階を固定する。運に左右される筋書きは、種と階を選んで毎回同じにする。
- コンソールに `console.error` や `pageerror` が出たら、fixture がテストを失敗にする。
  無害と分かったものだけ、理由を書いて `KNOWN_HARMLESS` に足す。まとめて握りつぶさない。
- 目当ての所まで歩くときは `game.ts` の `walkUntil` と `walkUntilPrompt` を使う。`expect` の既定では確かめる間隔が 1 秒まで空き、通り過ぎることがある。
- 長い距離は歩かない。`openGame` の `save` で主人公を入口や住人の前に置く。`src/` に出しているのは、主人公の位置を
  読むための `body` の `data-player-x` / `data-player-z` だけで、テスト専用の裏口は作らない。
- 失敗したときは `test-results/` に画面の画像が残る。CI は失敗したときだけ `test-results/` と `playwright-report/` を成果物にする。
- ソフトウェア描画では出ない不具合がある(実機の GPU でだけ黒くつぶれたことがある)。実機の確認は #38 で行う。
- 画面は 640x360 と小さくしてある(`playwright.config.ts`)。ソフトウェア描画はコマ数が少なく、ゲームの時間は 1 コマで 0.05 秒しか進まないので、画面が大きいと待ちが何倍にも伸びる。
- 迷宮で押した向き・Space・道具は、1 手のあとの待ちのあいだでも、次に動けるコマまで覚えられる(1 回分)。1 回押して、画面の状態が変わるのを待つ。「まだその状態なら押し直す」形にしない(余分な押下が次の操作になる。町に戻った直後なら、もう一度迷宮に入る)。コマに対して押すタイミングを決めたいときは、`game.ts` の `tapKeyBetweenFrames`(コマとコマの間に押して離す)と `pressDuringTurnPause`(1 手のあとの待ちのあいだに押す)を使う。
- 待ち時間は、手元で通る時間の 4 倍かかっても通るようにする(CI は手元の約 3 倍遅い)。既定は `expect` 30 秒、テスト 180 秒。長い筋書きだけ個別に延ばす。
- コマ数で待つ道具(`pressUntil` など)は、時間切れを「毎秒 1 コマでも足りる長さ」にする(CI の町は毎秒 1 コマ前後)。
- 動きの記録(trace)は CI のやり直しのときだけ取る。すべてのテストで取ると時間が約 2 倍になる(手元で 2.7 分 → 5.4 分)ので既定にしない。
  手元で失敗を調べるときは `bun run e2e -- --trace on` を付ける。
- 住民に仕事を見せて任せる筋書きは `e2e/work.spec.ts`。「売る → 建てる」は #34 と #30 のコードができたら足す。

不具合を直すときは、先に再現するテストを書き、失敗することを確かめてから直す。
多数の種を回すテストは `test/seeds.ts` の `forEachSeed` を使う。

カバレッジは `bun run test:coverage` で測る。対象は `src/**/*.ts` で、ファイルは 2 つの区分に分かれる。
three.js や DOM に依存する「描画と UI」は `scripts/rendering-files.ts` の一覧に書き、それ以外はすべて「計算」とする。
新しいファイルは何もしなければ「計算」に入り、高い基準が掛かる。描画や DOM に依存するファイルを足したら、その一覧に足す。
基準は下げず、テストを足したときに上げる。「描画と UI」はブラウザのテスト(`test/browser/`)で測る。
CI は `bun run test:coverage` を使う。

整形の指摘は `bun run format` で直す。

### 迷宮の自動プレイ

迷宮のルールや階の作り方を変えたら `bun run autoplay` を回し、異常を 0 件にする。種を選んで異常を避けない。
難易度の数字は [docs/autoplay.md](docs/autoplay.md) に記録する。CI は 100 種で異常だけを見る。

コミット前フックは Workers の型定義を更新し、ステージしたファイルの整形・リント、全体の型チェック、インデックス上の無効化コメントの検査を行う。
`--no-verify` でフックを飛ばさない。CI は `bun run check` で同じ検査を全体に掛け、`bun run test:coverage` とビルドも実行する。

## ゲームの方向(決まっていること)

- 1 人用とする。ほかのプレイヤーと通信で同期する仕組みは作らない。
- 核は、住民に段取りを教えて生産を自動化することとする([#72](https://github.com/otomatty/dungeon-life/issues/72))。ダンジョンは核ではないが残す。
- レベルと経験値は置かない。新しく足さない。いまのコードに残っているものは [#28](https://github.com/otomatty/dungeon-life/issues/28) で取り除く。
- 魔物は、ダンジョンから供給されるエネルギーがなければ生きていけない。魔物はダンジョンの中だけに出し、村や野には出さない。ダンジョンから魔物があふれ出す出来事も作らない。
- 住民は人として描く。住民には仕事を頼み、対価を払う。命令する仕組みにはしない。
- 絵と文章は、中世ヨーロッパ風の農村に合わせる。時代に合わない物を出さない(現代から来たのは主人公だけ)。実在の国や人物は、図鑑の中だけに出す。
- 教養はクイズで出さない。「困る → 解決策を建てる → 図鑑で知る」の順にする。
- 図鑑に書く事実には、出典を付ける。説が分かれている話は、分かれていると書く。
- 進み具合は「時代の段階」(1〜6。最初の版は 1〜3)で表す。
- 既存の作品のキャラクター・絵・名前・画面を写さない。

## 設計上の決まり

- **村のルールも描画に依存させない。** 段取り・畑・建設・売り買いの計算は three.js や DOM を import しない(テストが Workers ランタイムで動くため)。
  同じ手順と同じ種で同じ結果になるようにし、乱数は `random.ts` の `createRandom` を使う。
- **村は、住民が止まっても壊れない。** 段取りの途中で材料が尽きたり置き場がいっぱいになったりしたら、住民は止まって理由を持つ。例外で落とさない。
- **住民の仕事は `village.ts` から入る(#72)。** `Village` が置き場(`stores.ts`)と働ける住民(`worker.ts`)を持つ。教えられるのは `TEACHABLE` の人だけ。
  住民の `update` は 1 回につき多くて 1 マス刈り、刈ったマスを `justCut` に入れる。`Game.ts` がそのマスを描き直す。
  画面に何を出すかは `signs.ts` が決め、`Game.ts` と `ui.ts` は置く場所だけを決める。働いている人と見ている人は、主人公の道をふさがない(`letsPass`)。
- **住民が住民に教えるのは `Village.send`(#72)。** 教える人の `Worker.visiting` が相手を指し、話し終えると相手が別の段取り(`plan-<住民の id>`)を持つ。
  教える人・教わる人は、同時に 1 組にしか入らない(`pupilsOf`)。行き来はセーブに入れない。
- **働く人どうしは、草と立つマスを取り合わない。** `worker.ts` の `considerReaping` と `routeBeside` が、ほかの人の行き先を避ける。空きがなければ重なってよい(待たせると、止まったままになる)。
- **仕事の話し方は人ごとに `content.ts` の `WORK_WORDS` に書く。** `TEACHABLE` に人を足したら、その人の言葉も足す(`test/passOn.test.ts` が確かめる)。
- **段取りのどこにいるかは `course.ts`(#72)。** くり返しと条件の札に入り、次の作業の札を探す。何ができるかは `worker.ts` が決める。
  1 周して何もできないくり返しは、抜けるか手が空く。この決まりを崩すと、`seek` が終わらなくなる。
- **札の直し方は `planEdit.ts`、画面は `planEditor.ts`(#72)。** 何を押すと何が起きるか、どこに置けるか、いくつまで増やせるかは `PlanEdit` が決め、
  `PlanEditor` は行とボタンを描いて押された所を伝えるだけにする。直しているあいだは `Worker.waiting` でその人だけ止め、`Village.returnPlan` で返す。
  札の種類や変えられる数を足したら、`PlanEdit` の `tools` と、`planEdit.test.ts` の「何を押しても作業の札が消えない」テストを合わせる。
- **割り符は主人公の持ち物 `tally`(#72)。** 札の枚数の上限、札で直すこと、肥やしの山は、これで開く。段階の仕組み(#30)ができたら置き換える。
- **まだできない札の段取りは、読まずに残す。** `cards.ts` の `cardsOf` が `null` を返した段取りは住民に渡さず、セーブの中身をそのまま書き戻す。
  できる札を足したら、`cardsOf` と `worker.ts` の両方に足す。
- **正式な絵は素材キットのもの。** `src/client/assets/kit/` は `bun run import-kit` が作る。直接描き直さない。
  キットにない絵だけ `scripts/art/` の仮の絵を使い(`bun run art`)、キットに絵が届いたら置き換える。
  外から持ってきた画像は置かない。
- **迷宮のルールは描画に依存させない。** `dungeon/content.ts`・`floor.ts`・`run.ts` と `random.ts` は three.js や DOM を
  import しない(テストが Workers ランタイムで動くため)。表示は `DungeonView.ts`、進行は `Game.ts` が受け持つ。
- **迷宮は 1 手ずつ。** `Run` の `step` / `wait` / `use` / `interact` の 1 回が主人公の 1 手で、続けて魔物が動く。
  その手で起きたことは `run.events` に入り、`Game.ts` が画面に出す。
- **迷宮の壁は、見えている床を隠すものだけ消す。** カメラが低いので、手前の壁は床を長く隠してしまう。
  `DungeonView.lookAround` が、同じ列で「いま見えている床」の手前 `COVER_ROWS` マス以内にある壁を消す。それ以外の壁は立てる。
  床に南からしか触れない壁(手前の壁とその角)は、触れている床が見えているあいだ消す。
  壁は床に接する岩 1 マス(角も含む)で、床の厚みの分だけ下へ伸ばす。暗い迷宮に光の筋のような加算の絵は置かない。
- **迷宮の見た目はマスごとの状態で決まる。** 何が見えるかはルール側(`run.visible`・`run.seen`、決め方は `sight.ts`)が決め、
  `DungeonView` は各マスを「光の受け方・自分で光る量・壁の濃さ」の 3 つの数で描く(頂点の色に載せてシェーダーで掛ける)。
  切り替えは `fadeTiles` が数を動かすフェードで、ぱっと出し入れしない。魔物の表示や「攻撃」の判定も `run.sees()` を使う。
- **迷宮は 1 回押して 1 マス。** `Input.consumeStep()` が「新しく押された向き」を 1 回だけ返す。押しっぱなしの繰り返しは
  `dungeon/stepInput.ts` が `HOLD_DELAY_SECONDS` のあとに始める。町は `getMove()` で押しているあいだ歩く。
- **迷宮の押下は 1 回分だけ覚える。** 1 手のあとの待ちや移動のあいだに押された向き・Space・道具は、`dungeon/stepInput.ts` の `DungeonStepInput` が次に動けるコマまで覚える。覚えるのは最後に押された 1 つで、同じコマなら Space が向きに勝つ。階が変わったとき・町に戻ったときは捨てる。道具を Space と同じ扱いにするのは、急いで押した薬が黙って消えるほうが困るからで、待ちは短い(0.14 秒)ので別の場面で使われる心配は小さい。新しく押された向きと Space は、押している長さに関係なく自動の探索と攻撃を止める。
- **ドットの密度を揃える。** キットの絵は 44 ピクセル、仮の絵は 32 ピクセルで 1 ワールド単位。画像を好きな倍率で置かない。
  例外はキットの迷宮の入口と帰還の門で、粗く描かれているため 22 ピクセルで 1 単位にしている。
  これから作る絵は 88 ピクセルで 1 単位にする([docs/world.md](docs/world.md))。絵がそろうまで、いまの絵は上の密度のまま使う。
- **スプライトの大きさは画像から決まる。** `art.ts` が画像のピクセル数を密度で割ってワールド単位にする。
- **魔物の絵は 4 コマ(立ち・動き・攻撃・被弾)。** `DungeonView.pose()` が攻撃と被弾のコマを短く見せる。
- **土地は文字の地図で描く。** `valley.ts` に、地面の種類と段の高さの 2 枚(1 文字が 1 マス)がある。`map.ts` の `readLand` が読む。
  木・岩・荒れ地の草は地図に描かない。`plantValley(seed)` が種から置き、道や戸口をふさぐ所と、そこに立つ人を隠す所には置かない。
  地図の外は、端のマスが続いているように描く(`sceneryAt`、`SCENERY_MARGIN` マス)。歩けるのは地図の中だけ。
- **荒れ地の開墾は `farm.ts`、見た目は `farmView.ts`(#32)。** `Farm` が谷の写しを持ち、1 マスを「荒れ地 → 刈った(岩や切り株が残る)→ 空き地」と進める。
  町で歩けるかを調べるときは `farm.blocked` を渡す。
  荒れ地の草木は `farmView.ts` だけが描き、`props.ts` は描かない。セーブの `land.ground` は、開いたマスを文字で描いた行の並び。
- **谷はゲームごとに違う。** `map.ts` の `LAND` は草木のない土地で、どのゲームでも同じ。草木は、セーブの種から `plantValley(seed)` で作る。
  新しいゲームの種は毎回違うので、特定のマスに生えている物を当てにしない。テストは `test/valley.ts` の `VALLEY`、通しのテストは `makeSave` で種を固定する。
- **土地は段々。** 1 段は `LEVEL_HEIGHT`(0.7)。`heightAt()` が足元の高さを返し、階段は北・東・西のどれかへなだらかに上る。
  `STEP_HEIGHT` を超える段差は通れないので、段をつなぐのは階段だけ。物や人を置くときは `groundHeight()` の高さに置く。
  地図を変えたら、全員・全部の戸口・ダンジョンの入口・市場への道へ歩いて行けることを、多数の種でテスト(`test/map.test.ts`)が確かめる。
- **家は立体、それ以外の物は板。** 家は `houses.ts` が `map.ts` の `HOUSES` から組み立てる。形の計算は描画に依存しない `house.ts` に置く。
  斜めに置けるのは、はじめからある家だけ(左右 33 度まで)。通れない所は、家がふさぐマスで決める(`coveredTiles`)。
- **道と戸口で、立った人の体が半分以上隠れない。** カメラが低いので、手前の家や段が奥の道を隠す。`test/sight.ts` が体の点ごとに調べ、
  家・段・木のどれについてもテストで確かめている。奥の通りは手前の家より高い段に置き、手前の家は平屋にする。
  プレイヤーが建物を置く形に変えるとき([#30](https://github.com/otomatty/dungeon-life/issues/30))は、置くたびに同じことを確かめる。
- **ぼかすのは奥だけ。** `post.ts` がライブラリのシェーダーを書き換えて、ピントより手前のぼかしを 0 にしている。
  ライブラリを更新してシェーダーが変わると警告が出て手前もぼけるので、そのときは書き換える文字列を直す。
- **同じ絵のスプライトはまとめて描く。** 木や草は `spriteBatch.ts` の `SpriteBatch`(InstancedMesh)に足す。
  `add` が返す `Copy` で、1 つずつ隠したり戻したりできる。
- **キャラクターのシートは 4 列 x 4 行。** 列が向き(下・上・左・右)、行が歩行アニメーションのコマ。
  正面の絵しかない住人(`STANDING_LOOKS`)は、4 列とも同じ絵で、行は立ち姿の 4 コマ。
- **歩き回る住人は `wander.ts`。** `map.ts` の `NPCS` の `wander`(マス数)が歩く範囲。歩く住人はマスをふさがず、
  主人公とは `map.ts` の `bumpsIntoResident` が近づく移動を止める。話しかける位置は、いまいる場所(`interactables` の getter)。
- **スマートフォンは横向きだけ。** 画面の部品は横長の画面に合わせて作る。縦に持った端末では `screen.ts` が
  ページ全体を 90 度回すので、画面の大きさは `window.innerWidth` ではなく `screenSize()`、タッチの位置は
  `playPoint()` で換算する。操作は方向パッド(`#dpad`)と大小 2 つのボタン(`#touch-action`、`#touch-second`)で、
  タッチ画面のときだけ出す。幅で出し分けるときは `@media` ではなく `@container` を使う。
- **画面の部品は em で作る。** `#ui` の `font-size` が画面の大きさに合わせて変わる。px で固定するのは最小のタッチ領域だけ。
  枠は `border-image`(`--frame-*`)。操作できない部品は `pointer-events: none` のままにして、タッチをゲームに通す。
- **画面効果で色を 0 未満にしない。** コントラストを上げると暗い色が負になり、次の効果の色空間変換(べき乗)で
  NaN になって、実機の GPU では真っ黒な斑点になる(ソフトウェア描画では起きないので、手元の確認では見えない)。
  `post.ts` はコントラストの直後に `BlackFloorEffect` で 0 に切り上げている。効果を足す・並べ替えるときは崩さない。
- **自動の探索と攻撃は `dungeon/auto.ts` が次の 1 歩と止まる条件を決める。** `Game.ts` は止まった理由に応じて知らせを出す。
- **`dungeon/autoplay.ts` は画面なしで迷宮を最後まで遊ばせる。** ゲーム本体からは import しない。
- **カメラは回転しない。** スプライトは常に南(+z)を向いた板なので、カメラを回すなら全スプライトの向きを更新する仕組みが要る。
- **`map.ts` は描画に依存させない。** three.js や DOM を import しない(テストが Workers ランタイムで動くため)。
- **セーブデータの形は `src/shared/save.ts` だけで決める。** 段取りの形だけは `plan.ts` に分けてある。クライアントも API も `parseSaveData` で検証する。
  項目を足す・変えるときは `SAVE_VERSION` を上げ、`saveVersions.ts` に前の版から移す手順を足し、`test/saves/` に新しい版の見本を足す。
  前からある手順と見本は書き換えない。品物や建物の種類を足すだけなら、版は上げない。手順は [docs/save.md](docs/save.md)。
- **セーブの読まない項目は、そのまま書き戻す。** `Game.ts` は読んだセーブを `origin` に持ち、`snapshot()` で使っている項目だけを上書きする。
  新しい項目を使い始めるときは、`snapshot()` にも足す。
- **ゲーム内の文章は `content.ts` に置く。** 図鑑の文章と出典も同じ扱いにする。日本語の文言の置き場所は Lint で確かめる。
- **API は `/api/*` のみ。** それ以外のパスは静的アセット(`index.html`)に落ちる。
- **テーブルの変更は `migrations/` に連番の SQL を足す。** 既存のファイルは書き換えない。

## TypeScript の設定

共通の設定は `tsconfig.base.json` にある。実行環境ごとの設定はこれを読み込み、新しいファイルは置き場所で振り分けられる。

| ファイル               | 対象                                                      | 使える型           |
| ---------------------- | --------------------------------------------------------- | ------------------ |
| `tsconfig.client.json` | `src/client`, `src/shared`, `test/browser`                | DOM                |
| `tsconfig.worker.json` | `src/worker`, `src/shared`, `test`(`test/browser` を除く) | Workers ランタイム |
| `tsconfig.node.json`   | `scripts`, 設定ファイル                                   | Node.js            |
| `tsconfig.e2e.json`    | `e2e`, `playwright.config.ts`                             | DOM + Node.js      |

`src/shared` は両方から読まれるので、DOM にも Workers にも依存させない。

Lint では `any` とその危険な使い方、非 null アサーション (`!`)、根拠のない `as`、`@ts-ignore`、
待っていない Promise や Promise の誤用、`switch` の分岐漏れを禁止する。`@ts-expect-error` には説明を書く。
外から来るデータは `unknown` で受けて検査する。

## Lint のルール

ゲーム向けのルール(#8)では、`src/client/**/*.ts` と `src/shared/**/*.ts` のうち
`scripts/rendering-files.ts` の一覧に入っていないファイルを「計算」とする。

- 計算の乱数には `random.ts` の `createRandom` を使う。
- 計算は `Date`・`performance` を使わず、経過時間や手数を引数で受け取る。
- 計算は DOM を使わない。three.js と postprocessing の読み込みは描画と UI に置く。Workers でも両ライブラリの読み込みを禁止する。
- `src/worker` と `src/shared` は `src/client` を読み込まない。`src/shared` は `src/worker` も読み込まない。共有する型や処理は `src/shared` に置く。

`scripts/lint/game-plugin.ts` の Oxlint JS プラグイン `game` は `src/**/*.ts` に次のルールを掛ける。

- `game/no-alloc-in-update` (5) は、`update` で始まる関数・メソッドと `Game.ts` の `frame` の中で three.js の数学の型を `new` することを禁止する。入れ子の関数や代入で入れた関数も含む。別名や名前空間で import した型も対象とする。使い回す値をフィールドやモジュールの定数に持つ。
- `game/text-in-content` (7) は、日本語を含む文字列とテンプレートリテラルを `content.ts` に置くよう求める。迷宮の `autoplay.ts`・`autoplayStats.ts` と例外の引数は対象外。

ルール 6(後片付け)はブラウザのテスト `test/browser/dungeonViewMemory.test.ts` で確かめる。階を作り直したり石を替えたりしても、`renderer.info.memory` のジオメトリとテクスチャの数が増えないことを見る。`DungeonView` で階ごとに作る物を足したら、階を作り直すときに `dispose` する。この検査は `bun run test` で行う。

Oxlint の JS プラグインは alpha で semver の対象外。Oxlint (vite-plus) を上げたら、`bun run check` で独自ルールのテストが通ることを確かめる。

Oxlint のプラグインは `typescript`、`unicorn`、`oxc`、`import`、`promise`、`vitest` を使う。
`correctness`、`suspicious`、`perf`、`pedantic` はエラーにし、警告が出たときも検査を失敗させる。
`style` と `restriction` には、数値リテラルの制限や名前の長さ、キーの並びなど書き方の好みに関わる規則が多いので、種類ごとの有効化はしない。

| 無効にしたルール                             | 理由                                                    |
| -------------------------------------------- | ------------------------------------------------------- |
| `typescript/prefer-readonly-parameter-types` | three.js のオブジェクトなど、引数を更新する処理がある。 |
| `eslint/max-lines`                           | ファイルの行数上限は別の issue で決める。               |
| `eslint/max-lines-per-function`              | 関数の行数上限は別の issue で決める。                   |
| `eslint/max-depth`                           | ネストの深さの上限は別の issue で決める。               |
| `eslint/max-classes-per-file`                | ファイルごとのクラス数上限は別の issue で決める。       |
| `import/max-dependencies`                    | ファイルごとの依存数上限は別の issue で決める。         |
| `eslint/no-inline-comments`                  | 描画の数値などは同じ行に補足があると読みやすい。        |
| `vitest/no-conditional-in-test`              | 地形の探索やテストデータの前提確認に分岐を使う。        |

無効化が必要な行の直前に `// oxlint-disable-next-line <ルール名> -- <理由>` と書く。
`bun run check` は、理由のない無効化、ファイルや範囲の無効化、使われていない無効化を検出する。
