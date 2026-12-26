<div align="center">

<img src="./assets/zuhui.svg" alt="Zuhui 组会插件" width="132" />

<p>
  <strong>简体中文</strong>　·　<a href="./README.en.md">English</a>
</p>

<h1>组会 · Zuhui</h1>

<p>
  <strong>让英雄去查英雄，让好汉去查好汉。</strong><br />
  用另一个 AI 替你审一遍输出——在 DeepSeek Harness 里开一场组会，治好长任务跑偏和幻觉。
</p>

<p>
  <img src="https://img.shields.io/badge/DSH-%3E%3D0.2.2--rc.5-111827?style=flat-square" alt="DSH" />
  <img src="https://img.shields.io/badge/Version-0.4.2-0ea5e9?style=flat-square" alt="0.4.2" />
  <img src="https://img.shields.io/badge/License-MITNC--1.0-64748b?style=flat-square" alt="License" />
</p>

<p>
  <a href="#功能介绍">功能介绍</a>　·　<a href="#选择模式">选择模式</a>　·　<a href="#逻辑架构">逻辑架构</a>　·　<a href="#快速安装">快速安装</a>　·　<a href="./CONFIGURATION.md">配置指南</a>
</p>

</div>

---

## 功能介绍

### 为什么需要它

做科研或者攻一个复杂问题时，和 AI 聊得越久越容易跑偏——前面一个幻觉、中间几句带偏的追问，滚到最后往往和初衷差了十万八千里。而它一次写出来的内容又多又长，人眼根本没法字斟句酌地去核对。

我的做法很简单：**让英雄去查英雄，让好汉去查好汉**。与其自己硬啃，不如直接叫另一个 AI 替你审一遍，把暗藏的漏洞、缺的证据和跑偏的逻辑先吵清楚。实际用下来，对科研和长推演确实很管用。

<div align="center">
  <img width="720" alt="Zuhui 组会演示动画" src="https://github.com/user-attachments/assets/dc84d66a-06fc-444e-bd75-83949d7389e1" />
  <p><em>🎬 演示动画：从发送问题到双导师交锋、主持人收口</em></p>
</div>

### 它解决什么问题

<table>
  <tr>
    <td width="33%" valign="top">
      <h4>🟢 方案导师 · 起草与改稿</h4>
      <p>围绕议题给出解法；涉及本地项目时先查真实文件再动笔，有据可依，缺证直说。</p>
    </td>
    <td width="33%" valign="top">
      <h4>🟠 评审导师 · 挑刺与复核</h4>
      <p>专抓逻辑跳跃、事实失真与遗漏条件；中、高风险修改必须交回<strong>原评审</strong>点头才算过关。</p>
    </td>
    <td width="33%" valign="top">
      <h4>🟣 主持人 · 定调与收口</h4>
      <p>开场先锁住原问题防止聊散；散会只交结论、行动项和无法合拢的真实分歧。</p>
    </td>
  </tr>
</table>

> [!TIP]
> **建议在插件设置中将不同导师角色设置成不同厂商的模型；使用同一厂商模型效果会很差。**
> 你可以只把**评审导师**单独换成另一家模型，实现真正的异构互查；一旦某路模型不可用会直接中止，绝不暗中替换模型糊弄过关，完整讨论会同步落盘为纪要文件随时回溯。

### 选择模式

在输入框键入斜杠命令，空格后直接写你的问题：

| 命令 | 模式 | 什么时候用 |
| :--- | :--- | :--- |
| **`/zuhui`** | 默认 | 按设置里的默认模式开会（初始为常规） |
| **`/zuhui-ex`** | **发散** | 思路被聊窄了，想把被忽略的假设和区分实验全摊开 |
| **`/zuhui-st`** | **常规** | 带着具体问题要方案：起草、挑刺、逐条改完再交付 |
| **`/zuhui-au`** | **验收** | 对照原文、数据表或代码做冷酷核查，原主张与修订稿分开判 |

---

## 逻辑架构

<div align="center">

<a href="./assets/architecture.zh.svg">
  <img src="./assets/architecture.zh.svg" alt="组会架构图：上方展示并行开场、评审与回应、主持总结；下方展示两条意见从提出到复核的追踪过程" width="100%" />
</a>

<p><strong>图 1　组会协作流程与逐项评审追踪</strong>　·　<a href="./assets/architecture.zh.svg">查看原图</a></p>

</div>

* **并行开场，按需进下一轮**：主持人梳理核心约束的同时，方案导师同步起草初稿。随后进入“评审 → 回应 → 复核”循环（默认最多 3 轮，可在 1–4 轮间调整）；只要没有待处理的高中风险修改，便提前结束并交由主持人收口。
* **按编号闭环，不留糊涂账**：如架构图下半部分所示，评审提出 `I01` 与 `I02` 后，方案导师对 `I01` 改稿并经**原评审**复核销项；对 `I02` 给出反驳依据后若仍未达成一致，则如实作为分歧保留进最终结论。

> 模型路由搭配、项目目录授权读取、费用控制以及 `.zuhui/meetings/` 纪要续跑等进阶能力，均已收敛在 [配置指南](./CONFIGURATION.md) 中，需要时随查随用。

---

## 安装、版本说明与许可

### 快速安装

**推荐从 npm 安装。** 先在 DSH **设置 → 模型** 中确认至少有一个可用模型。

1. 打开 **插件 → 添加插件**，在 **包名或地址** 输入 `zuhui-plugin`。如需固定版本，输入 `zuhui-plugin@0.4.2`。
2. 安装并启用插件，完全退出 DSH，重启并**新建会话**。
3. 在输入框键入 `/`，确认出现 `zuhui`、`zuhui-ex`、`zuhui-st` 和 `zuhui-au`。

**本地安装（开发或离线试用）**　按[贡献指南](./CONTRIBUTING.md)构建后，在同一输入框填写同时包含 `package.json`、`cordis.patch.yml` 和 `lib/index.js` 的目录绝对路径。保留该目录。开发时使用独立测试配置，避免改动日常使用的插件。

### 版本说明

* **`0.4.2`**：优化最终方案与主持结论的易读性，强化段落间的因果、转折、递进逻辑层次；将分散的防御性免责句集中收拢到末尾边界小节，并在生成独立详案文件时保持对话框答复精炼。
* **`0.4.1`**：面向 DSH `0.3.0-rc.5`，优先采用本轮用户输入的斜杠命令，减少主模型自行改选模式的情况；更新内置人设以引导评审通过 `alternative` 拟定替代方案、方案导师通过 `alternativeResponses` 反向审视。保留 `0.4.0` 的会议记录格式。
* **`0.4.0`**：新增发散 / 常规 / 验收三模式，支持首轮在授权范围内读取项目文件，并实现评审意见与改稿的逐项编号追踪（详情见 [更新记录](./CHANGELOG.md)）。
* **升级提示**：从 `0.3.x` 升级时原有人设与轮数配置保留，旧版多角色 `maxTokens` / `promptClipChars` 不再生效，现仅支持为**主持总结**设置输出上限（最高 12,000 tokens）。

| 依赖环境 | 兼容范围 |
| :--- | :--- |
| **DeepSeek Harness** | 主力适配 `0.3.0-rc.5`，最低支持 `0.2.2-rc.5` |
| **Cordis / Node.js** | Cordis `4.1.x` / `4.2.x` · Node.js `^22.19.0` 或 `>=24.0.0`（构建推荐 Node 24） |

NEXT 请按内置 DSH 版本判断。通过安装检查和技能注册不能保证每个桌面版本的配置界面和所有模型组合均可用。

### 许可

Zuhui 为社区开发的第三方 DSH 插件。`0.4.2` 采用 [MIT + NO CLAUDE（MITNC-1.0）](./LICENSE) 许可协议，第 2 条对 Anthropic 及条款所定义的其他被排除方保留权利；再分发时须完整保留版权声明、许可文本及排除条款。此前以 MIT 发布的版本仍按原许可适用。

---

<div align="center">
  <a href="./CONFIGURATION.md">配置指南</a>　·　<a href="./CHANGELOG.md">更新记录</a>　·　<a href="./CONTRIBUTING.md">参与开发</a>　·　<a href="./SECURITY.md">安全反馈</a>　·　<a href="./LICENSE">MITNC-1.0</a>
</div>
