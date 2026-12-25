# h5-handoff-pack

交接前把一个 H5 打成仍可打开的单文件，提高直接改源码的难度。

这不是加密，也不能保证对方绝对改不了。会解包、会重打包的人仍然能改。它主要挡住：打开文件就能看到完整页面结构和函数名，然后随手改一处再交差。

## 和现成开源工具的差别

| 项目 | 做什么 | 不够的地方 |
|---|---|---|
| [javascript-obfuscator](https://github.com/javascript-obfuscator/javascript-obfuscator) | 混淆 JavaScript | 免费版不处理整页 HTML；页面结构和按钮文字仍可读 |
| [openapphub/code-obfuscator](https://github.com/openapphub/code-obfuscator) | 混淆 HTML 里的脚本 | 混淆后 HTML 结构还在 |
| [html-minify-obfuscate](https://github.com/kavishrathod/html-minify-obfuscate) | 压缩并混淆 | 同样保留可读页面结构 |
| [HTML-Packer](https://github.com/VincentBounce/HTML-Packer) | 打成单文件并压缩 | 目标是体积和 `file://`，解开后仍是原页面 |
| [SingleHTML](https://github.com/stonechs/SingleHTML) | 单文件打包、压缩、Closure 优化 | 目标是离线分发和体积，不是改动校验 |

本工具会：内联本地 CSS/JS/图片、混淆内联脚本、把整页收成打开后才还原的载荷，并在载荷被改过后拒绝打开。

## 一键打包

本机需要 Node.js 18 或更高。不用先克隆，直接在任意目录执行：

```bash
npx --yes github:Shellingfordh/h5-handoff-pack /path/to/demo.html
```

会在原文件旁边生成 `demo.packed.html`，不改原文件。

已经克隆到本机时：

```bash
./h5-pack /path/to/demo.html
```

第一次运行会自动安装依赖。也可以指定输出：

```bash
npx --yes github:Shellingfordh/h5-handoff-pack /path/to/demo.html -o /path/to/handoff.html
./h5-pack /path/to/demo.html --in-place
```

以后要改功能，改原始 H5，再重新打包。不要直接改打包后的文件。

`type="module"` 的脚本会原样保留，避免拆坏 `import` / `export`。

## 限制

- 输入应是你自己的页面。
- 远程图片、远程脚本会保留链接，不会下载进文件。
- 打包后的文件仍然能被解开。不要把本仓库和原始 H5 一起交给对方。

## License

MIT
