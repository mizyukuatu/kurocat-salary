# KuroCat · 工资条插件

把 [niuma](https://github.com/feiyuaq/niuma) 的「今日工资」算法，做成一个插件接进桌面宠物 [KuroCat](https://github.com/qianyiai/kurocat)。

双击桌上的小猫，它头顶弹出一张工资条，金额按秒往上跳；点一下还能展开看时薪、本月累计、距发薪日和今天赚到了什么。

> 这是基于 **KuroCat v5.2.3** 的修改版，不是上游官方发行版。工资算法移植自 niuma，两者都是 MIT。

![精简态](docs/screenshots/card-collapsed.png)
![展开态](docs/screenshots/card-expanded.png)

## 功能

- **双击小猫** 开 / 关工资条；**单击仍然只是摸猫**，不抢原有互动
- 金额逐秒滚动，状态跟着时间段走：未上班 / 上班中 / 午休 / 加班中 / 已下班 / 休息日
- 点卡片展开：时薪、本月累计、距发薪日、今日日薪、心愿单（"再过 20 分钟，一件 T 恤就赚回来了"）、毒鸡汤
- 卡片可以拖到窗口任意位置，位置自动记住；右键菜单里有「重置工资卡位置」
- 计薪方式支持日薪 / 月薪，可设午休不计薪、工作日、加班倍率、发薪日
- 卡片默认贴在猫头顶上方，高度压到 55px，不遮住猫耳

## 安装

### 方式一：安装包（推荐）

1. 下载 [KuroCat_5.2.3_x64-setup.exe](https://github.com/mizyukuatu/kurocat-salary/releases/download/v5.2.3-plugin/KuroCat_5.2.3_x64-setup.exe)（4.3 MB，或到 [Releases](../../releases) 页自己挑）
2. 双击安装 —— 当前用户级安装（装到 `%LOCALAPPDATA%\KuroCat`），不需要管理员
3. 从开始菜单启动 KuroCat，桌面上会出现小猫

环境要求：Windows 10 / 11 x64，需要 WebView2 Runtime（Win11 自带，Win10 多数已随系统更新安装）。

### 方式二：从源码构建

```bash
git clone https://github.com/mizyukuatu/kurocat-salary.git
cd kurocat-salary
npm install
npm run tauri:build -- --bundles nsis
```

需要 Node.js 18+、Rust stable、Visual Studio 生成工具（MSVC）。产物在
`src-tauri/target/release/bundle/nsis/`。

首次构建会编译 360 多个 Rust crate，耗时较长；国内网络建议先配好 cargo 镜像：

```toml
# ~/.cargo/config.toml
[source.crates-io]
replace-with = 'rsproxy-sparse'
[source.rsproxy-sparse]
registry = "sparse+https://rsproxy.cn/index/"
```

## 怎么显示 / 隐藏工资条

| 场景 | 操作 |
| --- | --- |
| **桌面浮层版**（贴在猫头顶） | **双击小猫** 打开/关闭；单击只是摸猫，不会误触 |
| 桌面浮层版 · 收起 | 点卡片右上角 `×`（再双击小猫也能收起） |
| **技能版**（v5.2.3+ 官方技能生态） | 右键小猫 → 「互动」 → 「互动技能」里点 `今日工资` |
| 技能版 · 收起 | 关掉技能窗口（右上角 `×`） |

浮层版在钓鱼时会自动让位（淡出），钓完自己回来。

> **双击小猫 = 显示/隐藏工资条**，这是最顺手的入口。
> 参数设置已合并到技能面板的「设置」页，菜单里原先排在「系统」旁边的「💰 工资」页已下线，避免同一功能两套入口。

## 使用

| 操作 | 结果 |
|---|---|
| 双击小猫 | 打开 / 关闭工资条 |
| 单击小猫 | 摸猫（原有互动，不受影响） |
| 拖动卡片 | 移到任意位置，下次打开还在那儿 |
| 点卡片 | 展开 / 收起详情 |
| 右键小猫 → 💰 工资 | 打开设置页 |

设置页里可改：计薪方式（日薪 / 月薪）、金额、上班时间、下班时间、发薪日、午休不计薪、工作日、下班后按加班计薪、是否启用工资条、重置卡片位置。改完立即生效。

配置存在 `%APPDATA%\kuro-cat-pet\settings.json` 的 `plugins.salary` 字段里，**不会影响** KuroCat 自身的任何设置项。

## 计薪口径

与 niuma 的 `Engine.cs` 保持一致：

- 日薪模式：`元/秒 = 日薪 ÷ 当日计薪总秒数`；月薪模式先把月薪除以「月计薪天数」（默认 21.75）换算成日薪
- 当日计薪总秒数会扣掉午休区间（开启午休时）
- 下班后若开启加班，超出部分按 `基础速率 × 加班倍率` 额外累加
- 本月累计 = 本月已过的工作日 × 日薪 + 今日已赚
- 距发薪日按「每月 N 号」计算，跨月自动进位
- 心愿单每行一个 `名称=价格`，程序挑出「已经赚到的最贵那件」；还没赚到时提示还差多久

## 插件化改造

上游没有插件运行时，所以这里定义了一套最小的插件约定：**核心只认识「插件」，不认识「工资」**。

```
src/plugins/
├── types.ts      PetPlugin / PluginContext / PluginMenuTab 接口
├── context.ts    插件统一读写配置、上报浮层可交互区域
├── registry.ts   注册表 + 菜单页挂载
└── salary/       engine(算法) card(卡片+拖拽) settings(设置页) salary.css index
```

宿主只改了 8 处：

| 文件 | 改动 |
|---|---|
| `src-tauri/src/config.rs` | `AppSettings` 增加通用容器 `plugins: Map<String, Value>`，限制 32 个插件 / 单个 64KB |
| `src-tauri/src/lib.rs` | 新增 `set_plugin_overlay_bounds` 命令；光标穿透判定里放行插件浮层矩形 |
| `src/main.ts` | 引入注册表、`petPlugins.init()`、双击派发 |
| `src/menuMain.ts` | 挂载插件设置页、放开 tab 类型与白名单 |
| `index.html` / `menu.html` | **零改动**（插件 DOM 全部由脚本生成） |

加新插件只需在 `src/plugins/index.ts` 里 `register` 一行。

### 两个实现上的坑

1. **浮层要单独放行**：KuroCat 的主窗口按「猫的轮廓」决定鼠标穿透，爪子之外的像素一律穿透到桌面。工资条是矩形，不额外上报矩形就会被整块穿透，表现为「点不动」。
2. **触发方式自己算**：上游内部的轻拍判定在不同构建里时序不一致，最终改成自己监听 `mousedown` + `click`，判断「短按且无位移」，再按 420ms 间隔识别双击，稳定得多。

## 与上游的关系

- 完整包含 [KuroCat](https://github.com/qianyiai/kurocat) v5.2.3 源码，改动见上表与仓库提交历史
- 工资算法移植自 [niuma](https://github.com/feiyuaq/niuma) 的 `Engine.cs`
- 本项目同样以 MIT 发布，保留上游版权声明

## 致谢

- [KuroCat](https://github.com/qianyiai/kurocat) —— 会敲键盘的小黑猫，摸鱼搭子
- [niuma](https://github.com/feiyuaq/niuma) —— 「牛马计时器」，把工资算得明明白白

## License

MIT
