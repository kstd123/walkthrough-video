# 从一句话到有证据的演示

## 目标和约束

用户提供产品和目标。宿主 Agent 负责读取当前可见界面、选择安全的操作并写一次性数据。CLI 只接收受限的数据结构，负责执行、运镜、合成和核验。操作计划中不能指定时间线、绝对坐标、设备权限、代码、预制结果或产品分支。测试空间由操作者提供，录制器不会重置共享服务，也不会自行重放结果不确定的提交。

观察文件绑定任务、网址、视口和有效期。页面实际命中、前后状态和隔离剪贴板是动作证据。主画面与接收端各自的像素、事件和时钟是同步证据。每个录制器只写自己的私有帧，按同一套坐标脱敏后交给合成器。窗口尺寸必须稳定，拖动过程中源画面必须跟得上指针。编码帧率不足以证明源画面流畅。Web 视口不能计入原生端。

```mermaid
stateDiagram-v2
  [*] --> Observe
  Observe --> Plan : clean visible state
  Plan --> Observe : explore reversible local prefix
  Plan --> Arm : validated initial observation and new directory
  Arm --> Act : all receivers ready and marker absent
  Act --> Verify : each gesture once
  Verify --> Act : more steps
  Verify --> Confirm : final primary proof
  Confirm --> Seal : fresh receiver proofs after trigger
  Seal --> Compose : stable pixels and valid clocks
  Compose --> Decode : masked sources only
  Decode --> Review : evidence and frame checks pass
  Review --> [*] : inspect key shots
  Observe --> Block : sensitive or unavailable
  Plan --> Block : stale input or repeated directory
  Arm --> Cancel : setup failure or early result
  Act --> Cancel : timeout or interruption
  Verify --> Cancel : missing result
  Confirm --> Cancel : absent receiver
  Cancel --> Block : stop observers and retain failure
  Seal --> Block : geometry or privacy mismatch
  Compose --> Block : clock or identity mismatch
  Decode --> Block : blank or obscured result
  Review --> Block : visible defect
  Block --> Observe : check side effects and start fresh
```

## 故障复盘

局部截图会让浏览器在录屏期间短暂输出其他分辨率，导致整帧错位。改为在完整视口取样后于内存选区，并在脱敏前检查每帧尺寸。主端网络中断时输入回显不能证明提交，必须核对独立结果。原生无障碍树中父子重复标签只能在同一祖先链、同一几何位置时消歧。兄弟节点、早到结果和重复标记不能作为同步证据。具体操作见 [Skill 指南](../skill/references/director.md)。

### 动作、采集和时钟

拖动时原始录屏流曾连续 16 个输出帧复用一张图，鼠标仍在移动。现在按下指针后额外读取同一视口的真实 JPEG，松开即停。录屏流优先。只在超过约 40 毫秒的采样间隙使用完整落在间隙内的短读取，时间取读取中点，记录采样数和实际使用数。若指针移动超过 4 个 CSS 像素而同一源图连续显示超过 4/60 秒，阻止交付。这是本地质量阈值，不能推导出设备的显示刷新率。

同步录制从所有接收端就绪开始。网页主端只有最后一步观察到真实结果，才给已明确要求的原生详情动作发出一次许可。接收端同时校验本机触发时间、前台应用和目标唯一性。合成时核对各轨独立身份、首个结果变化、遮罩和真实采集时钟。放大和停留由合成器安排，成片中的时间差不能用来测网络延迟。静止页面可能只产生极少数源帧。

### 故障验收矩阵

| 初始状态 | 触发或故障 | 预期结果 | 本机验证结果 | 证据 |
| --- | --- | --- | --- | --- |
| 首次观察已完成 | 换任务、换视口、过期或交入排练文件 | 拒绝执行 | 均拒绝 | `tests/director.test.ts` |
| 无授权的公开页面 | 请求远端写入、未授权 peer 或访问敏感控件 | 不写入 | 请求被拦截 | `tests/director-browser.ts`、`tests/gestures.test.ts` |
| 正常交互 | 输入、切换样式、双击、拖动、复制 | 按实际操作记录点击并验证结果 | 双击有两条点击和两次音效，纯色变化可核验 | `tests/director-camera.test.ts`、`tests/director-camera-browser.ts` |
| 有效采集 | 单张图宽高突变或拖动时源图冻结 | 拒绝交付 | 异常尺寸和长停顿均被拦截 | `tests/director.test.ts` |
| 主端或接收端已有标记 | 再次录制 | 不写入旧标记 | 写入次数不变 | `tests/director-browser.ts` |
| 全端就绪 | 服务返回 503 | 拒绝成片，禁止重放 | 仅尝试一次，无成片报告 | `tests/director-browser.ts` |
| 已失败的会话 | 核实无副作用并在新目录重新观察 | 允许全新任务 | 一次本机写入，三条独立 Web 轨通过 | `tests/director-browser.ts` |
| 等待原生结果 | 提前到达、未获许可、取消、重复请求 | 禁止详情点击 | 均拒绝 | `tests/mobile-observe.test.ts` |
| 多轨已封存 | 伪造平台、重复轨、时间倒置、无像素变化 | 停止合成 | 均拒绝 | `tests/multicam.test.ts`、`tests/multicam-browser.ts` |
| 已生成成片 | 结果被遮挡、解码证据缺失、运镜停顿 | 阻止交付 | 均拦截 | `tests/director-camera.test.ts`、`tests/multicam.test.ts` |
| 已完成的目录 | 重复提交相同输出路径 | 保留原件 | 原报告可复验 | `tests/director-browser.ts` |

### 复验

在可信的源码目录构建后运行 `npm run check`、`npm test`、`npm run test:director`、`npm run test:guards` 和 `npm run test:media`。在已获浏览器测试许可的环境中设置 `WV_TEST_URL=1` 和 `WV_TEST_GESTURES=1` 可启用额外集成用例。运行 `node tests/check-directed.ts OBS FILM` 会核对本机初始观察、计划摘要、动作回执、源轨身份、解码报告和断网播放器。仅用自己生成的可信目录。测试服务是临时 Web 页面，不能代替原生模拟器验收。

保留无任务 URL 概览、已有脚本和旧素材编辑入口。新流程的动作重录须重新观察。发布前可移除本地预览包，继续使用已有发布版。旧版不负责读取新多轨的专用检查数据。
