# ArchLens · 查找循环依赖和改动影响范围

[English](README.md) · [在线演示](https://mockingbird777.github.io/archlens/) · [全部工具](https://mockingbird777.github.io/)

修改公共模块前，先确认哪些文件直接或间接引用它。ArchLens 可以扫描 JavaScript、TypeScript、Python 和 Go 项目。

## 先运行样例

准备 Node.js 20 或更新版本、npm 和 Git。首次运行需要联网获取代码并构建，演示数据随工具提供。

```bash
npx --yes github:mockingbird777/archlens#main --demo
```

打开当前目录下的 `archlens-demo.html`。样例包含 7 个文件、6 条依赖和 2 组循环。`src/a.ts` 发生变化时，`src/b.ts` 直接受影响，`src/c.js` 经由 `src/b.ts` 间接受影响。

## 在自己的项目里使用

```bash
npx --yes github:mockingbird777/archlens#v0.3.0 . --impact src/config.ts -o architecture.html
```

在项目根目录把 `src/config.ts` 替换为实际存在的文件或目录。只想看全局依赖图时，可以省略 `--impact src/config.ts`。在 `architecture.html` 里查看路径，判断哪些调用方需要回归测试。

`--demo` 使用主分支新增的样例，v0.3.0 仍可用于分析自己的代码。静态引用只能提示潜在影响，动态路径和部分别名可能无法解析，详见[支持范围](README.md#language-support)。

## 反馈与参与

遇到问题时，请附上操作系统、Node.js 版本、命令和脱敏后的最小示例。可以[提交反馈](https://github.com/mockingbird777/archlens/issues/new/choose)或查看[项目计划](https://github.com/mockingbird777/archlens/issues/3)。安全问题请参阅[安全报告流程](SECURITY.md)。
