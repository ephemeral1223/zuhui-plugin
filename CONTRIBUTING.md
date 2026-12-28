# 参与开发 · Contributing

欢迎提交可复现的问题、文档更正和小范围改进。涉及泄露或权限问题时，请先读[安全反馈](./SECURITY.md)。使用虚构数据，不要上传个人 DSH 配置、对话、会议原件或完整安装日志。

请确认你有权按 [MIT + NO CLAUDE（MITNC-1.0）](./LICENSE) 提供所提交的内容。

## 从干净目录构建

在包含 `package.json` 的插件根目录执行。推荐 Node.js 24 和项目指定的 pnpm 11.25.0。首次安装需要获取锁文件中的开发依赖。后续测试使用本地组件及模拟模型，无需 API 密钥。源码目录如果正被桌面端引用，请在独立副本中开发和测试。

```sh
pnpm install --frozen-lockfile --ignore-scripts
npm run typecheck
npm run build
npm test
npm run verify:pack
```

- `npm test` 检查索引、安装兼容性、宿主、配置页、技能注册、启动日志隐私和模拟会议。单测会议可运行 `node scripts/verify-meeting.mjs`。
- `verify:compat` 调用 DSH 安装器的版本判断函数，传入多个版本号。技能注册检查使用当前加载的组件。若要换用另一套桌面组件，设置 `DSH_DESKTOP_APP` 指向已解包的应用目录，再运行测试。单改版本号无法验证该版本组件的行为。
- `npm run verify:desktop` 默认读取本机 Windows 桌面安装的 `app.asar`，也可用 `npm run verify:desktop -- <app.asar 路径>`。对未核验的版本会提醒并继续检查接口。静态特征变化时请人工核对上游实现，不能据此直接认定插件无法运行。
- `npm run verify:desktop -- --npm 0.4.0-rc.1` 在线检查相应版本的公开宿主组件，依赖系统 tar。CI 覆盖 0.3.0-rc.4、0.3.0-rc.5 和 0.4.0-rc.1。它不执行模型请求，也不启动桌面窗口。
- `npm run verify:registry` 从官方 npm 读取版本、发布时间、DSH 范围及 latest 标签。候选版本在发布前不进入市场索引。本地 `npm test` 保持离线。
- `verify:pack` 检查文件清单，再用 npm 离线安装实际生成的包，在临时配置中用锁定的 DSH 组件加载插件、检查四个命令和五个工具的注册。用 `npm run verify:install -- <旧版.tgz>` 另测升级及配置保留。另行检查包内文件内容，尤其是编译后的代码和文档。

## 修改入口

| 位置 | 用途 |
| --- | --- |
| `src/index.ts`、`src/skill.ts` | 配置、服务注册与斜杠命令 |
| `src/tool.ts` | 角色预设、会议阶段、缓存、状态及文件写入 |
| `src/client/index.js` | 插件配置页与表单提交 |
| `locale/`、`market/` | 插件展示信息和候选市场索引 |
| `scripts/` | 构建与离线检查 |
| `lib/` | 供本地安装和 npm 使用的编译结果，随源码一同提交 |

修改预设人设后，依次运行 `npm run build:host`、`node scripts/sync-client-personas.mjs`、`npm run build` 和测试。请勿手工修改生成的预设块或编译产物。提交生成文件后再次构建，`git diff --exit-code -- lib` 应无差异。

## 提交前

1. 用最小示例说明问题。修复缺陷时补充一个能复现旧行为的测试。说明验证过的 DSH 版本以及哪些部分使用了模拟数据。
2. 影响界面或路由时，在独立工作目录用 [README 示例](./README.md)验证空命令、角色选择、模型路由、进度和恢复。真实调用可能产生费用，注明未测项即可。
3. 检查 `git diff --cached` 和 `git status --short --untracked-files=all`。只提交相关文件。附图前移除账号、绝对路径、文件名和其他会话信息。
4. 引入第三方代码或素材时标注来源与许可，保留必要声明。新增依赖请说明原因和锁文件变化。

## English quick start

Please ensure you can contribute under [MIT + NO CLAUDE (MITNC-1.0)](./LICENSE).

Use Node.js 24 and the pinned pnpm version. Run the five commands above from the plugin root. Tests use a local adapter and require no model credentials. Commit regenerated `lib/` files alongside source changes. For persona changes, build the host and run `node scripts/sync-client-personas.mjs` before rebuilding. Include a minimal synthetic example, test results, relevant DSH versions and any gaps. Keep private data out of submissions. Read [Security](./SECURITY.md) before reporting a vulnerability.
