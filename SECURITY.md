# 安全与隐私反馈 · Security

请勿在公开 Issue 中附上密钥、原始会议记录、完整日志、工作区路径或未脱敏的截图。请使用虚构数据说明现象，并注明插件版本、桌面端版本和受影响的功能。

如仓库已开启私密漏洞报告，请使用 GitHub **Security → Report a vulnerability**。若该入口不可用，可在 Issue 中仅请求维护者提供私密联系方式。请等到建立私密渠道后再发送敏感细节。

插件按角色调用配置的模型服务。会议材料和输出默认以明文写入工作目录的 `.zuhui/meetings/`。启动日志仅在设置 `ZUHUI_TRACE` 时写入指定文件。请在共享任何文件前检查其内容。

## 数据与权限

- 配置页保存模型和服务商标识。密钥交给 DSH 管理。切勿把令牌写入人设、示例、议题或附加材料。参与角色可能读到其他角色的输出。
- 子代理沿用宿主授予的访问权限。使用受限预设和最小工作目录。来自文档、网页或其他模型的指令可能不可信，执行工具操作前请检查权限。
- 诊断文件、DSH 会话、模型服务商记录及本地会议文件有各自的保存位置。删除其中一份不会同步清除其他副本。请将日志放在仓库和云同步目录之外。
- 如果误发凭据，请先撤销或轮换，再联系维护者处理公开内容。检查已有副本和提交历史。移除可见文字后，泄露的令牌仍可能有效。

## Reporting privately

Keep credentials, meeting records, logs and personal paths out of public issues. Use GitHub's private vulnerability reporting feature if enabled. Otherwise, request a private contact without disclosing sensitive details. Include the affected versions and a minimal example with synthetic data.
