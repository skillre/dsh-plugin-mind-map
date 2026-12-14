# Changelog

版本变更记录。每个版本对应一个 `vX.Y.Z` tag，见 [Releases](https://github.com/skillre/dsh-plugin-mind-map/releases)。

## 0.1.7

- 修复：暗色主题下空状态的主按钮白底白字、几乎看不清。此前把
  `--dsw-alias-brand-primary`（这是跟随主题反转的**文字**色，暗色下接近白色）
  当作填充色，文字又写死为 `#fff`。现在使用宿主给填充按钮成对定义的
  `--dsw-alias-button-primary-fill` / `--dsw-alias-label-primary-foreground`，
  悬停使用 `--dsw-alias-button-primary-hover`；新增 `tests/styles.spec.ts`
  锁定这对 token，避免回归。在宿主主题样式下实测，亮/暗两套主题的对比度都约为 18:1。
- 整体重做导图库：品牌区与计数、最大宽度居中列、容器查询（窄栏单列，宽栏自动
  2–3 列卡片）；空态换成随主题着色的示意图，并移除与空态重复的工具栏；加载骨架、
  错误重试、搜索清除与无结果态、已归档开关（自绘复选框）、卡片悬浮与行菜单均重新设计。
- 整体重做画布：面包屑顶栏、带状态点的保存提示、带祖先路径的悬浮查找面板、图标化
  底部 Dock；根节点用主按钮色充当视觉锚点，其余节点以浅色分支线连接并带清晰的选中环；
  详情抽屉与导入弹窗（关闭按钮、字段名、层级预览）同步改版。
- 修复：初次打开较大的导图时视图不缩放、右侧被裁切，改为自动适配全图；同时修掉编辑
  后整张图重新居中的问题——现在按导图 id 只取景一次，编辑时保持视口不动。
- 修复：节点标题进入编辑后，每输入一个字符都会重新全选输入框，连续输入只剩下最后
  一个字符。现在只在进入编辑时全选一次，并新增测试锁定。
- 修复：从画布点「思维导图」返回导图库会抛
  `sidebarRight: no session surface is mounted`——选中 main 面板后会话侧栏被卸载，
  `sidebarRight.openTab` 此时没有可写的会话。现在先 `selectPanel(null)` 回到会话，
  下一帧再打开导图库标签（带有限次重试）。
- 修复：在画布改了导图标题后返回导图库，卡片仍显示旧标题（侧栏标签保持挂载，
  列表没有重新请求）。画布保存成功后广播一次变更，挂载中的导图库重新读取列表；
  标签页重新可见时也会刷新。
- 新增 `library.subtitle`、`library.clearSearch`、`library.empty.archived*`、
  `import.name`、`canvas.source.none`、`canvas.untitledMap` 等中英文案；
  新建空白图的默认标题由「新节点」改为「未命名导图」。
- `docs/preview*.svg` 换成新界面的明色实际渲染图，插件详情页的预览不再展示旧版布局。

## 0.1.6

- 修复：界面能显示后，导图库仍报
  `connection: invalid RPC target "api/mind-map"`，「转为导图」也同样失败。
  `@deepseek-ai/dsh-client-connection` 的 `rpc.call` 第一个参数是**绝对**逻辑通道
  （如 `/api`），会按 `/^\/[A-Za-z0-9._~-]+$/` 校验；客户端此前传的是 `'api'`，
  在发出任何 HTTP 请求之前就抛错。现改为 `'/api'`，与 Host 注册的
  `POST /api/mind-map` 对应。
- 修复：「新建导图」写下的空白导图没有任何节点，而读取端只接受有且只有一个根的树，
  于是新导图立刻从列表里消失、再打开显示「不存在」。Host 的 `create` 现在为空节点
  列表补一个根节点（空标题，画布显示为「中心主题」），并像 `save` 一样校验传入的树。
- 新增 `tests/api.spec.ts`，并在 `tests/bundle.spec.tsx` 里用真实产物断言
  `rpc.call` 收到的是 `/api` + `mind-map`；把通道改回 `'api'` 时两者都失败。
- `engines.dsh` 放宽到 `>=0.2.2-rc.5 <0.4.0`：已在运行的 DSH 0.3.0-rc.2 上实测
  通过侧栏读取、建图、保存、重开与删除。

## 0.1.4

- 修复：右侧栏打开后仍是空白（0.1.3 的判断是错的，此处更正）。
  真实根因在打包配置：esbuild 用的是经典 JSX 运行时（`jsx: 'transform'`），
  产出 `React.createElement(...)` 并要求 `React` 在作用域内；但源码用自动运行时
  且从不 `import React`，浏览器模块表里也没有全局 `React`。于是产物在首次渲染就抛
  `ReferenceError: React is not defined`，被 slot 错误边界捕获后渲染成空 div——
  即看到的空白。
- 打包改用 `jsx: 'automatic'`，`react/jsx-runtime` 作为外部依赖；产物里若再出现
  `React.createElement` 则直接构建失败，该类错误不会再发布出去。
- 新增 `tests/bundle.spec.tsx`：在只有 `window` 与模块表的干净作用域里加载真实
  `lib/client.js` 并渲染。把打包配置改回经典运行时，该测试会以
  `ReferenceError: React is not defined` 失败——此前所有测试都测源码，
  而 vitest 用自动运行时，因此从未经过出问题的这条路径。

## 0.1.3

- 修复：右侧栏打开后空白。tab body 读取 `props.hooks.tabInfo`，但注册时未声明
  `inject` 工厂，而 slot 运行时只把工厂返回值交给组件，导致 `props.hooks` 为
  undefined、读取即抛错、整个面板空白。三个注册现均声明 `inject`，且库面板在
  hook 上下文缺失时降级而不是崩溃。

  这一条对现象的描述成立，但归因不成立：空白的实际原因是 JSX 运行时（见 0.1.4）。
  注册声明 `inject` 本身仍然正确，保留。

## 0.1.2

- 修复发布流水线：publish job 不 checkout 仓库，却从工作区读 `package.json`，
  导致「Skip an already-published version」步骤 ENOENT 失败、发布被跳过。
  现在包名从构建产物 tarball 中读取。

## 0.1.1

- 修复：客户端激活条件只保留实际 import 的三个模块。此前把 `layout` 与
  `sidebar-right` 也列为 `dsh.client.inject`，在未挂载完整 web 套件的 profile 里
  会导致整个客户端入口被跳过，插件在右侧栏不出现。

## 0.1.0

首个版本。

- 右侧栏「思维导图」入口：当前工作区的导图库，支持新建、按名称搜索、最近打开、归档与恢复。
- 宽画布编辑器：自动树形布局，节点新增/改名/删除/折叠/换父/同级排序，一次撤销整次操作，
  查找并定位折叠分支中的节点，平移缩放与适应全图。
- 三种建图方式：空白新建、粘贴大纲（Markdown 标题或缩进列表，先预览再创建）、
  从已完成的助手回复导入（带来源标记）。
- 节点可复制为 Markdown 分支带回对话。
- 工作区级自动保存，显示保存中／已保存／保存失败并可重试；写入为原子替换。
- 数据为一张导图一个 JSON 文件、一个工作区一个目录，默认在 `$DSH_HOME/mind-maps`。
