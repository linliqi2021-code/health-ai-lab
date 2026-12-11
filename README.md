# Health AI Lab V1.3

Health AI Lab 是韩语在线情境实验。课堂演示可以切换 A/B，两组都走完整流程。研究服务通过匿名邀请接收预测试或正式会话，并由研究者按模式和版本管理及导出。

[期末提交链接 · 생성형 AI와 커뮤니케이션 연구 · Health AI Lab · liogi](https://linliqi2021-code.github.io/genai-communication-research-health-ai-lab-liogi/)

[研究者演示](https://linliqi2021-code.github.io/genai-communication-research-health-ai-lab-liogi/demo/) · [参与者预览](https://linliqi2021-code.github.io/genai-communication-research-health-ai-lab-liogi/preview/) · [ChatGPT Site](https://health-ai-lab-demo.myeonghan.chatgpt.site/)

## 本地启动

使用 Node.js 24 LTS。在仓库根目录执行以下命令。

```powershell
npm ci
npm run build
npm run demo
```

演示首页为 `http://127.0.0.1:4173/`，也可以直接打开 `/demo/`。演示仅使用静态文件。刷新通过当前浏览器历史条目恢复阶段和 A/B 设置，答案仅在当页内存短暂使用。切换分组或点击 `초기화` 会重置。

演示默认使用韩文，可在首页或实验中切换「한국어 / 中文」。当页填写内容、组别及阶段会在切换时保留。中文展示文案位于 `materials/stimuli.zh-CN.demo.json`，构建从新版韩文包继承题项 ID、可选值及量表范围。旧版演示标签页刷新到新版本时从头开始，避免混用材料。正式研究服务继续使用韩文。

另开一个终端运行研究服务。

```powershell
npm start
```

默认服务地址为 `http://127.0.0.1:4180`。正式共用入口是 `/study/`，邀请入口是 `/study/main` 和 `/study/pilot`。这些路径默认显示关闭。研究者从 `/admin` 使用 Google 身份验证，服务端检查允许名单。完整的研究写入测试使用临时环境。

## 版本与数据

- 正式、预测试分别位于 `main.sqlite` 和 `pilot.sqlite`，迁移见 `server/001-study.sql` 至 `server/003-study.sql`。管理员登录、会话与导出审计使用 `admin.sqlite`。SQLite 提供单主机事务写入，部署需持久存储和单实例服务。数据库文件仅由私有应用进程访问。
- 原始 V1.0 材料位于 `materials/stimuli.ko.json`。V1.1 候选材料位于 `materials/stimuli.ko.v1.1.json`，含所有新增韩语文案。首轮回复只替换指定开头，医学段落来自同一数组。两组均即时呈现，版本为 `instant-v1`。服务端记录完整绘制确认的首次接收时间。两个预设回复选中后须点击发送才写入 Y。
- V1.1 的情境代入感作为后测材料检查。预测试在后测提交后显示一页可留空的反馈。CSV 两个新增列位于末尾。详细流程、兼容规则和 Proposal 更新点见 [V1.1 研究变更说明](./RESEARCH_UPDATE_V1.1.md)。
- V1.2 增加参与者预览和须额外启用的正式共用链接。预测试的目的猜测和研究语言追加到 CSV。正式 20 项问卷沿用 V1.1。完整入口说明、字段与审批设置见 [V1.2 正式实验更新](./RESEARCH_UPDATE_V1.2.md)。
- V1.3 增加可放大的虚拟报告、阅读确认、两轮固定脚本的流式呈现、答题进度与吸顶退出。测量仍为前测 6 项、中间测量 6 项、披露行为 1 项、后测 7 项。加上 4 项知情同意及筛选，共 24 项。实现、事件时间及问卷同步内容见 [V1.3 实施更新](./RESEARCH_UPDATE_V1.3.md)。
- 前测成功时服务端以密码学安全随机数独立分组，A/B 概率各 50%。邀请可在有效期及原会话有效期内恢复同一会话。会话固定有效期为七天。网络重试不会刷新会话期限或覆盖已提交答案。
- 关闭招募会阻止新会话和新的邀请恢复。浏览器里仍具有效会话凭据的参与者可以继续完成。撤回会删除该参与者的答案、分组和事件，并保留最少的撤回及防止同一邀请重入的记录。短期重试凭据仅用于确认已撤回。
- 后台按模式、刺激物版本和状态查看匿名记录、人数和分组。导出以模式和版本为必选条件，保存 UTF-8 BOM CSV，参与者及事件分别导出。未发送披露为空，明确拒绝为 0。撤回者从两种分析导出中排除。审计记录导出模式、版本、时间及行数。

## 公开演示部署

`npm run build` 生成可独立部署的 `dist/`。课程提交使用原 GitHub Pages 仓库。验收覆盖首页、`/demo/` 与 `/preview/` 深链接。ChatGPT Site 有独立发布流程。研究服务、后台、数据目录及密钥均部署在独立的私有环境。

## 研究者须手动配置

1. 先完成韩语与医学复核，确认伦理审批或豁免、联系方式、撤回期限、数据库地区、加密备份及数据保留和删除方案。正式研究前完成预测试并冻结版本及分析规则。
2. 准备独立 HTTPS 域名和单实例 Node.js 服务。保持 Node 监听端口仅供本机反向代理或受控内部网络访问。数据库目录使用专用持久化加密卷和最小文件权限。限制代理请求体和访问速率，日志避免记录 Cookie、回调查询字符串、请求正文或邀请令牌。按已批准政策处理 WAL、备份和旧导出。
3. 参考 `.env.example` 在部署平台安全配置环境变量。设置明确的 `STUDY_ORIGIN`、私有 `STUDY_DATA_DIR` 及随机的 32 字节 base64url `STUDY_SESSION_KEY`。保持 `STUDY_ALLOW_ENROLLMENT=false`。生产启动后验证两个研究入口均显示关闭。
4. 在 Google Cloud 配置 Web OAuth 客户端，登记 `<STUDY_ORIGIN>/admin/auth/callback`，并将客户端 ID、客户端密钥和研究者的 Gmail 或 Google Workspace 账号允许名单填入环境变量。用获准账号与未获准账号分别验证后台及 CSV 接口。
5. 从 `materials/stimuli.ko.v1.3.json` 复制一份私有版本，按已批准材料更新版本号及 `release_status`。在私有 JSON 中填入 `stimulus_file`、`consent_version`、`consent_notice`、`approval_ref`、`withdrawal_policy`、`target` 和 `participant_information`。当前实现的撤回规则标识是 `erase-keep-enrollment-marker`，须与获准政策一致。为任何材料、问卷、呈现规则或同意书变更注册新的刺激物版本。
6. 用下方命令注册版本。后台可为指定版本制作七天匿名邀请，链接中的凭据应通过批准的私下渠道交付。只有研究者确认该批招募获准后，才在独立服务中启用 `STUDY_ALLOW_ENROLLMENT=true` 并手动执行 `open`。正式批次需得到明确确认。

```powershell
node --env-file=.env scripts/study-ops.mjs register pilot .study-private/pilot.json
node --env-file=.env scripts/study-ops.mjs open pilot <run-id> --confirm-approved
node --env-file=.env scripts/study-ops.mjs close pilot <run-id>
```

正式批次使用 `main` 和自己的私有配置。设置总开关、审核材料后，授权研究者可在后台明确确认开关。共用链接还须设置 `STUDY_ALLOW_SHARED_LINK=true`。启用研究服务后请先用独立虚拟测试环境核验邀请、采集、撤回及导出。

## 测试

```powershell
npm test
npm run test:browser
npm run test:languages
```

浏览器验收使用本机 Microsoft Edge、Playwright 和临时测试库。可用 `BROWSER_CHANNEL=chrome` 选择 Chrome。实际验收范围和待验证事项见 [QA_RESULTS.md](./QA_RESULTS.md)。

技术参考见 [Node.js SQLite 文档](https://nodejs.org/download/release/latest-v24.x/docs/api/sqlite.html)、[Google OpenID Connect 文档](https://developers.google.com/identity/openid-connect/openid-connect)及 [GitHub Pages 静态工作流文档](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)。
