# 变更日志

> 规矩：每次发版追加一条到「记录」最上方，格式见文件末尾模板。
> 由打包发布脚本自动追加，也可手写。新 AI 会话先读本文件了解近期改动。

## 记录
### v1.1.5（2026-12-07）移除「查成分」功能 + 图标名称中性化
- **移除**：删除 `chazi.js`（分析引擎）与 `chazi-ui.js`（面板）两个模块，以及资料浮窗的第四个分栏、对应的长按彩蛋入口与专属样式。`profile.js` 的 `switchProfTab` 收窄为资料 / 发帖记录 / 回复记录三栏，`renderer.js` 中的相关搬迁标记与注释一并清掉。桌面端同步。
- **原因**：该功能会对他人公开发言做多维度画像，不适合随开源版分发；且原实现的「界面显示已禁用」只是表面处理，源码可读后不构成任何保护。
- **图标名称中性化**：摸鱼伪装的图标下拉不再直接使用商业软件名（WPS 表格 / Excel / Word / PPT / PDF），改为「绿色表格 / 电子表格 / 蓝色文档 / 演示文稿 / 阅读文档」。图标图片与功能本身不变。
- **摸鱼伪装默认关闭**：窗口标题假名与图标伪装不再首次安装自动开启（原 v1.9.7 的一次性迁移改为只落标记、不改设置）；需要的人在设置里自行勾选，已配置的用户不受影响。
- **转发图去掉软件名**：顶部不再显示绿色「Navega」徽标，只保留「内容来源：NGA玩家社区（bbs.nga.cn）」一行灰字。相关样式一并删除，双端同步。
- **设置页仓库地址**：改为 `https://github.com/AngaliaD/navega`（原先只有账号主页，点开找不到项目）。
- **回归**：手机冒烟 13/13 PASS（含 profile-regress、skin-regress）；桌面冒烟 9/9 PASS、fwd 专项 PASS。
- versionCode 1105；桌面 1.0.29（同版本内含本项移除）。

### v1.1.4（2026-12-07）向上补页的分隔条错位/丢失修复
- **现象**：左滑两次到第 3 页，再一路往上滚回主楼，顶部出现「第 2 页 / 第 1 页」两条分隔条倒序叠在主楼上方；而页 1 与页 2、页 2 与页 3 之间反而一条分隔标记都没有。
- **根因**：`loadPrevPage` 的插入锚点固定取 `scroll.querySelector('.post')`（当前最上面那一页的首楼）。第二次往上补页时，上次插入的 `.page-divider.pd-up` 仍停在这栋首楼前面，新内容只能插到这条分隔条**下面** → 分隔条被倒序顶到最上面，页与页之间失去标记。
- **修法**：锚点改为 `.post[data-page="minPage"]`；若它的前一个兄弟节点是 `.page-divider`，就插到分隔条之前。分隔条同时写 `dataset.page` 便于后续锚定。手机 `www/renderer.js` 与桌面 `src/renderer.js` 同改。
- **回归**：新增 `shot-ck/pagedivider-repro.js`（左滑两次到第 3 页 → 连补两页 → dump DOM 顺序）。修复前序列 `第2页 / 第1页 / 主楼`；修复后 `第1页 / 主楼… / 第2页 / 页2…`。手机冒烟 13/13、桌面冒烟 9/9、turnbug-regress PASS。
- versionCode 1104；桌面 1.0.29。**本版未打包**，等用户指令再出包。

### v1.1.3（2026-12-07）细节优化
- 资料浮窗交互打磨；手机冒烟 13/13。

### v1.1.2（2026-12-07）翻页跳页 bug 根治（外部分析文档 P0/P1/P2 全量落地）
- **根因**：上翻判定 `scrollTop < 180` 无方向检查（向下滚过 0~180px 区间误触发补上一页）+ scroll anchoring 与手动 `scrollTop += delta` 双份补偿把视口甩到文档底部 + IO rootMargin 500px 太宽 → 观感「左滑到第 2 页轻滚一下跳第 3 页」。v1.1.1 的 grace 只是推迟触发，没断链条。
- renderer.js：上翻改「方向 + 真贴顶(≤24px) + 600ms 冷却」（wheel/touchmove 同步收紧到 `<=0`）；删 ioTop 顶部哨兵（rootMargin 300px 常驻误触发源）；IO 下翻预判 500→120px；loadNextPage 加 250ms 追加冷却；turnPage/openThreadPage 翻页后重置方向状态（tpLast）；loadNext/loadPrev 追加后 `pageIndAt=0` 强制刷页码。保留 v1.1.1 的 700ms grace。
- mobile.css：滚动容器 `overflow-anchor: auto → none`（只留手动补偿，消双份位移）；style.css `.thread-list` 同款。
- board-subs.js：列表页上翻判定同款修法（方向+贴顶+冷却，替换 `scrollTop < 200` 无方向判定），下翻阈值 240→120。
- 回归：shot-ck/turnbug-regress.js（左滑到第 2 页→下滚 60/179px 仍停第 2 页、上滑贴顶正确补第 1 页）PASS；smoke-all.sh 13/13 PASS。

### v1.1.1（2026-12-07）更名 Navega + 图片复制/保存修复 + 翻页修复
- 软件更名 Angalia → **Navega**：图标字标、启动器名、顶栏、关于页、通知、转发图落款、文件名前缀全部同步；launcher/round/foreground 三套 mipmap 图标重生成。
- 修复长按帖子图片「复制图片」只复制链接（bridge copyImage 原来直接 copyText(url)）→ 改走位图通道，失败由 copyViaCanvas 兜底。
- 修复「保存图片」报「保存数据为空」（bridge saveImageFile 忽略调用方 b64，改用未传的 url 重抓）→ b64 直通。
- 修复左滑翻页后稍滚即跳第三页：预载阈值 320→160、删 loadNextPage 级联递归、换页后 700ms 预载 grace。
- 关于页：删除顶部描述段；「开发者有话说」+「性质」双端显示。
- versionCode 1101。
### v1.1.0（2026-12-07）新安装默认板块顺序改为用户指定 9 个
- store.js 的 DEFAULT_BOARDS 从 7 个游戏板块改为按用户截图的 9 个顺序：英雄联盟 Let′s Gank(-152678) / LOL云顶之弈(660) / 英雄联盟手游(681) / 影音讨论区(-576177) / 消费电子 IT新闻(436) / PC软硬件(334) / 网事杂谈(-7) / 优惠信息 购物指南(570) / 二手交易(498)
- 新安装（localStorage 无 ngaBoards）即取此顺序；老用户收藏不受影响（resetV122 标记）
- fid 由 forum.php 全量目录按官方名核对；「Let′s Gank」撇号是 U+2032
- 探针 shot-ck/default-boards-110.js 12/12 全绿；版本 1.0.99→1.1.0（versionCode 1099→1100）

### v1.0.83（2026-12-06）
- 架构改造（纯重构，行为零变化）：store.js 收拢 20 个核心状态；renderer.js 从 8491 行拆到 3037 行，新增 12 个功能模块（format/thread-parse/skin/board-subs/msg-data/msg-ui/profile/composer/search/votes/images/forward）
- 新增 ARCHITECTURE.md 架构地图、RULES-禁区清单.md、需求模板.md、release.sh 一键打包、smoke-all.sh 冒烟总控（13 探针）
- nga-bridge.js 与登录桥时序未动（禁区）

### v1.0.83（2026-12-06，计划中）
- 架构改造：store.js 收拢核心状态 + renderer.js 拆分为功能模块 + ARCHITECTURE.md 地图（纯重构，不改任何行为）

### v1.0.82（2026-12-06，其它 AI 会话开发）
- 本版本由其它 AI 完成，源码经 APK 解包对齐回本机（www/ 全量替换）
- 明细以那个会话的记录为准，此处不臆测

### v1.0.32（本机原状态，2026-12-05 前）
- versionCode 58；30 页内覆写 alert；31 登录页固定二维码登录+覆写 _btnon/_btnoff 治扫码按钮闪烁；29 全屏弹窗状态栏跟色；28 引用块减浅40%（黄系限定）；27 关闭键移左上；26 热评块卡片化；25 设置竖排/vt-bar-follow/自绘确认框/状态栏补同步；24 修皮肤残留

---

## 追加模板

### vX.Y.Z（日期）
- 改了什么（每条一行，写"用户可见的行为变化"，不写代码细节）
- 为什么改 / 谁提的
- 验证方式（跑过哪个回归/截图）
