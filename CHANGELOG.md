# Changelog

版本变更记录。每个版本对应一个 `vX.Y.Z` tag，见 [Releases](https://github.com/skillre/dsh-plugin-mind-map/releases)。

## 0.1.3

- 修复：右侧栏打开后空白。tab body 读取 `props.hooks.tabInfo`，但注册时未声明
  `inject` 工厂，而 slot 运行时只把工厂返回值交给组件，导致 `props.hooks` 为
  undefined、读取即抛错、整个面板空白。三个注册现均声明 `inject`，且库面板在
  hook 上下文缺失时降级而不是崩溃。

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
