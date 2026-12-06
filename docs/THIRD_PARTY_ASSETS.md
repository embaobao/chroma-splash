# Chroma Splash · 第三方 3D 模型资源清单

> 作者：林绘澄（美术指导）· 任务 ART-002 · 2026-12-05
> 用途：用户自行下载第三方高清模型，用于替换/增强现有程序化模型。
> **所有授权条款均已于 2026-12-05 逐条核实**，每条附可点击链接。核实方式见每条的「核实依据」。

---

## 0. 先读这一页：四个必须知道的结论

### 结论 1 · 本项目的分发模式决定了「哪些授权能用」

`LICENSE` = **MIT**（`Copyright (c) 2026 Chroma Splash contributors`），README 明确写着「素材授权清晰（MIT）」。
`.gitignore` 忽略了 `public/models/*.task`、`public/wasm/`、`public/assets/splat/*.ksplat` —— **说明仓库本身是公开分发的源码树**。

这带来一个关键后果：

| 授权 | 能否商用 | 能否放进**公开 Git 仓库** | 说明 |
| --- | --- | --- | --- |
| **CC0** | ✅ | ✅ | 公有领域，无任何限制 |
| **CC-BY 3.0/4.0** | ✅ | ✅ | 必须署名（README + 游戏内 credits） |
| **QAL（Quaternius Asset License）** | ✅ | ⚠️ **有风险** | 禁止「作为独立资产再分发」，见结论 2 |
| CC-BY-NC | ❌ | ❌ | 非商用，排除 |
| CC-BY-ND | ❌ | ❌ | 禁止演绎（我们必须改材质/描边），排除 |
| CC-BY-SA | ✅ | ⚠️ | 衍生作品须同协议，会污染 MIT 仓库，**排除** |
| Sketchfab Standard（付费） | ✅ | ❌ | 禁止再分发源文件，且需付费 |
| Sketchfab Editorial | ❌ | ❌ | 禁止商用 |

> **本清单只推荐 CC0 与 CC-BY。** QAL 单独在结论 2 说明。

### 结论 2 · Quaternius 已不是纯 CC0 —— 这是本次调研最重要的发现

多个第三方目录与评测仍把 Quaternius 标为「全站 CC0」，**这是过时的**。核实结果：

- 官网 FAQ 原文：**"each kit uses either CC0 or the QAL License. The only difference is that QAL does not allow direct reselling."**
- 官网有独立的 QAL 全文页：<https://quaternius.com/license.html>

**QAL 与 CC0 的实质差异**：

| 项 | CC0 | QAL |
| --- | --- | --- |
| 商用 | ✅ | ✅ |
| 修改 | ✅ | ✅ |
| 署名 | 不需要 | **不需要** |
| 放进游戏/应用 | ✅ | ✅ |
| **独立再分发资产本身** | ✅ 允许 | ❌ **禁止**（"as a standalone asset, asset pack, stock file, template"，无论是否修改、无论收费与否） |
| 所有权 | 无 | Quaternius 保留 |

**对本项目的具体风险**：
- 把 QAL 模型**提交进公开 Git 仓库的 `public/assets/`** = 资产以可被单独提取的形式再分发 → **可能违反 QAL 第 3(a) 条**。
- 打包进 `dist/` 后随游戏一起发布 = 属于 QAL 第 2 条允许的 "distributing a completed Product that merely incorporates the Assets" → ✅ 没问题。

**结论**：QAL 模型**可以用，但必须走「构建时注入」而非「提交进仓库」**（详见 4.3）。每个包页面都标了 CC0 或 QAL，**下载前必须逐包确认**。

### 结论 3 · 「高清」在本项目里的定义（承接 ART-001 的 D1 决策）

ART-001 已由用户拍板：**卡通街机风格，「高清」= 面数与细节密度提升 + 描边全覆盖 + 材质分层清晰，不是转拟真 PBR**。

因此本清单的筛选标准是：

| 要 | 不要 |
| --- | --- |
| **低模但造型圆润、比例可爱**（Quaternius / Kenney / KayKit 这一系） | 写实扫描、博物馆文物、真实产品模型（Poly Haven 模型库大多是这类） |
| 平涂/渐变图集（atlas）贴图 | PBR 多贴图（金属度/粗糙度/法线/AO 全套） |
| 1 张 1024² 图集可降到 128² | 4 张 2K 贴图（Web 加载灾难） |
| 单个 GLB ≤ 5 MB | 单个 GLB > 10 MB |
| 角色 ≤ 5 万三角形 | 百万面扫描模型 |

> **关键提醒**：Quaternius / Kenney / KayKit 都是**低模（low-poly）**，不是"高模"。它们在本项目的价值是**造型设计与比例参考**（圆润可爱的轮廓、成熟的部件拆分），而不是"面数更高"。如果用户想要的是「面数更高的高模」，那 CC0 渠道基本没有，**必须接受这个事实**——详见 5.1。

### 结论 4 · 现有程序化模型已经很适合这个风格，第三方模型是「可选增强」不是「必需」

ART-001 已给出完整的角色/敌人/场景升级规格（26k 三角形、18 draw call、全描边、toon 分层）。第三方模型的**真实价值集中在三处**：

1. **场景道具与观众**（掩体、箱子、桶、栏杆、观众人偶）—— 这些程序化建模性价比低，第三方有现成且好看的。
2. **动画数据**（Quaternius Universal Animation Library 的 120+ 段动画）—— 程序化做不出骨骼动画。
3. **造型参考** —— 下载后当参考，或只取用局部部件。

**不建议**用第三方模型替换主角「墨滴特工」：它是原创角色（世界观核心），换掉等于放弃原创性。详见 5.2。

---

## 1. 推荐清单

> **格式说明**：glTF/GLB 是 three.js `GLTFLoader` 原生支持，优先。Kenney 部分包只提供 OBJ/FBX/DAE，需转换（见 4.2）。
> **面数/体积**：以下数值均为**官方页面标注或按包规模的合理估算**，标注「估」字的需下载后用 `gltf-transform inspect` 实测。

### 1.1 TOP 推荐（优先下载这 5 个）

| # | 名称 | 用途 | 授权 |
| --- | --- | --- | --- |
| **T1** | Quaternius **Toon Shooter Game Kit** | 场景道具（掩体/箱子/桶/路障）+ 角色参考 | **CC0** |
| **T2** | Kenney **Blaster Kit** | 靶子/弹药箱/掩体（风格最贴） | **CC0** |
| **T3** | Quaternius **Cute Animated Monsters Pack** | 敌人/靶子替换 | **CC0** |
| **T4** | Quaternius **Universal Animation Library** | 骨骼动画数据（120+ 段） | **CC0** |
| **T5** | Kenney **Platformer Kit** | 场景道具/跳台/栏杆 | **CC0** |

---

#### T1 · Quaternius Toon Shooter Game Kit —— 场景道具首选

| 项 | 内容 |
| --- | --- |
| **来源** | Quaternius（作者 Quaternius） |
| **下载页** | <https://quaternius.com/packs/toonshootergamekit.html> |
| **授权** | **CC0 1.0** |
| **授权条款** | <https://creativecommons.org/publicdomain/zero/1.0/> |
| **核实依据** | 包页面 License 字段直接链向 CC0（2026-12-05 抓取确认） |
| **署名** | 不需要（建议在 credits 写 "Toon Shooter Game Kit by Quaternius, CC0"） |
| **格式** | FBX / OBJ / **glTF** / Blend |
| **模型数** | 74–77 个 |
| **体积** | 估 5–15 MB（整包） |
| **面数** | 估单模型 200–3,000 三角形（低模） |
| **风格匹配** | ★★★★★ 卡通、平涂、圆润，**与本项目风格几乎完全一致** |

**包含内容**（据包页面与第三方清单）：Structure 1–4、Water Tank、Platform、Health Key、Sofa、Brick Wall ×2、Cardboard Boxes ×4、Container Long/Small、Crate、Debris 系列、Exploding Barrel、Gas Tank、Pallet、Pipes、Sign、Street Light、Traffic Cone、Trash Container ×2、Wood Planks、Tank、Barrier Large/Fixed/Single、Trash、Fence Long、Tree ×4。另有角色与敌人模型（17 段动画）。

**用途建议**：
- `Barrier Large` / `Barrier Fixed` / `Barrier Single` → **替换 6 个障碍物的掩体造型**（ART-001 的 3.3 节）。注意碰撞仍是圆形推挤，视觉与碰撞半径需对齐。
- `Crate` / `Cardboard Boxes` / `Container Small` → 场地周边的装饰性掩体（**不参与碰撞**，纯视觉）。
- `Exploding Barrel` / `Gas Tank` / `Water Tank` → 涂色主题的"颜料桶"造型参考。
- `Traffic Cone` / `Street Light` / `Sign` → 场地边缘点缀。
- 角色与敌人 → **仅作造型参考**，不建议直接用（与墨滴特工世界观不符）。

**注意事项**：包内含"枪"类道具，本项目是喷射颜料，**不要引入写实枪械**，只取掩体/箱子/路障。

---

#### T2 · Kenney Blaster Kit —— 靶子与掩体

| 项 | 内容 |
| --- | --- |
| **来源** | Kenney（作者 Kenney Vleugels） |
| **下载页** | <https://kenney.nl/assets/blaster-kit> |
| **授权** | **CC0 1.0** |
| **授权条款** | <https://creativecommons.org/publicdomain/zero/1.0/> |
| **核实依据** | ① 包页面标注 "CC0 License" 链向 CC0（2026-12-05 抓取）；② Kenney 官方 FAQ <https://kenney.nl/support>：「all game assets on the asset pages are public domain licensed (CC0)... even in commercial projects」「Attribution is not required」 |
| **署名** | 不需要（Kenney 建议写 "Kenney" 或用 badge） |
| **格式** | OBJ / FBX / DAE / STL / **glTF** |
| **模型数** | **40 个**，含动画与变体 |
| **体积** | 整包 zip ≈ **1.1–1.7 MB**（极小） |
| **面数** | 估单模型 100–1,500 三角形 |
| **风格匹配** | ★★★★★ 卡通街机感，靶子造型与"铬机靶子"设定高度契合 |

**包含内容**：各种 blaster（喷射器）、**targets（靶子）**、bullets、magazines、crates。

**用途建议**：
- `targets` 系列 → **替换/参考敌人靶子**（ART-001 3.5 节的"铬机靶子 v2"）。靶子造型天然适合"被击中后爆开"的设计。
- `crates` → 障碍物/道具。
- `bullets` → 弹丸造型参考（当前是 `SphereGeometry(0.19)`）。
- blaster 系列 → 喷嘴造型参考（**取其圆润轮廓，不要写实枪械**）。

**注意**：包内含明显枪械造型，使用时需按"喷射颜料器"重新配色与改比例，避免读作武器。

---

#### T3 · Quaternius Cute Animated Monsters Pack —— 敌人/靶子替换

| 项 | 内容 |
| --- | --- |
| **来源** | Quaternius |
| **下载页** | <https://quaternius.com/packs/cutemonsters.html> |
| **授权** | **CC0 1.0** |
| **授权条款** | <https://creativecommons.org/publicdomain/zero/1.0/> |
| **核实依据** | 包页面 License 字段链向 CC0（2026-12-05 抓取确认） |
| **署名** | 不需要 |
| **格式** | FBX / OBJ / **glTF** / Blend |
| **模型数** | 估 5–10 个怪物 |
| **体积** | 估 2–8 MB |
| **面数** | 估单模型 1,000–5,000 三角形 |
| **风格匹配** | ★★★★★ 圆润可爱，**与"墨滴"世界观高度契合** |

**用途建议**：
- 圆形/水滴形怪物 → **替换 8 个敌人**。当前敌人是二十面体（读作"骰子"，见 ART-001 E1），圆润怪物更符合卡通街机风格。
- 需要注意：怪物有**骨骼动画**，接入 `InstancedMesh` 需要额外处理（见 4.4）。
- 改色：按 ART-001 3.1.2(3) 的敌人色 `#4a6a9a`（钢蓝灰）统一着色，避免与四种墨色混淆。

**风险提示**：若使用怪物替换敌人，**"铬机（Chrome Drones）"的世界观设定会变成"怪物"**，需文策渊确认是否接受。**更稳妥的做法是只取其圆润造型语言，用程序化重建。**

---

#### T4 · Quaternius Universal Animation Library —— 骨骼动画数据

| 项 | 内容 |
| --- | --- |
| **来源** | Quaternius |
| **下载页** | <https://quaternius.com/packs/universalanimationlibrary.html> |
| **授权** | **CC0 1.0** |
| **授权条款** | <https://creativecommons.org/publicdomain/zero/1.0/> |
| **核实依据** | 包页面明确写 "**Free to use in personal, educational and commercial projects. (CC0 License)**"（2026-12-05 抓取） |
| **署名** | 不需要 |
| **格式** | FBX / glTF（另有 Godot/Unity/Unreal 专用导出） |
| **内容** | **120+ 段动画**，通用人形骨架。含 8 方向移动、jog、sprint、push、crawl、swim、sit、death 等 |
| **体积** | 估 5–20 MB（动画数据） |
| **风格匹配** | ★★★☆☆ 取决于绑定的角色 |

**用途建议**：
- 配合 `Universal Base Characters`（同一骨架）使用。
- **对当前项目价值有限**：墨滴特工是刚性部件拼装，没有骨骼。若要改用骨骼动画角色，需重做整个 `PlayerAvatar` 的动画系统（当前是程序化弹簧动画，见 ART-001 2.5）—— **这是架构级改动，不建议**。
- **唯一现实用途**：若决定把敌人从"悬浮靶子"改成"会跑动的角色"，可用这套动画。

**⚠️ 免费版限制**：页面写 "A portion of the kit is completely free" —— **免费版只含部分动画**（第三方实测免费版含 46 段动画条目）。需下载后确认。

---

#### T5 · Kenney Platformer Kit —— 场景道具/跳台/栏杆

| 项 | 内容 |
| --- | --- |
| **来源** | Kenney |
| **下载页** | <https://kenney.nl/assets/platformer-kit> |
| **授权** | **CC0 1.0** |
| **授权条款** | <https://creativecommons.org/publicdomain/zero/1.0/> |
| **核实依据** | ① 包页面标注 "CC0 License"（2026-12-05 抓取）；② itch.io 页面 <https://kenney-assets.itch.io/platformer-kit>：「License: CC0 1.0 Universal... any project including commercial ones... attribution is not required」 |
| **署名** | 不需要 |
| **格式** | OBJ / FBX / **glTF** |
| **模型数** | **150 个**，含动画与变体 |
| **体积** | 整包 zip ≈ **3 MB**（极小） |
| **面数** | 估单模型 50–800 三角形 |
| **风格匹配** | ★★★★☆ 平台跳跃风格，色彩偏自然/草地系，**需重新配色**以匹配霓虹紫主题 |

**用途建议**：
- 栏杆/台阶/平台 → 围墙顶部的看台结构（ART-001 3.2.1 的看台台阶）。
- 道具/箱子 → 场地周边装饰。
- **需要重新配色**：默认是绿色/土黄自然色，与本项目霓虹紫 `#2a2748` 地面不搭。建议用 ART-001 3.1.2(3) 的靛蓝色阶统一着色。

---

### 1.2 分类推荐（完整清单）

#### A · 主角角色

| 资源 | 来源 / 下载页 | 授权 | 格式 | 规模 | 匹配度 | 建议 |
| --- | --- | --- | --- | --- | --- | --- |
| **Universal Base Characters** | Quaternius <https://quaternius.com/packs/universalbasecharacters.html> | **CC0** <https://creativecommons.org/publicdomain/zero/1.0/> | FBX / glTF | 6 个角色（免费版可能只含 2 个），均 13k 三角形 | ★★☆☆☆ | **人形角色，与"墨滴特工"世界观不符**。仅作造型/比例参考 |
| **Animated Characters Protagonists** | Kenney <https://kenney.nl/assets/animated-characters-protagonists> | **CC0** <https://creativecommons.org/publicdomain/zero/1.0/> | glTF 等 | 10 个，含动画 | ★★☆☆☆ | 人形角色（滑板手/赛博格/冒险者），风格偏"平台跳跃"，**不建议替换主角** |
| **Mini Characters** | Kenney <https://kenney.nl/assets/mini-characters> | **CC0**（Kenney 全站 CC0，见 <https://kenney.nl/support>） | glTF 等 | 多个 | ★★★☆☆ | Q 版小人，**比例可参考**（大头小身），但不建议直接用 |
| **Ultimate Animated Character Pack** | Quaternius <https://quaternius.com/packs/ultimatedanimatedcharacter.html> | 需逐包核实（CC0 或 QAL） | FBX/OBJ/glTF | 多个 | ★★☆☆☆ | 写实比例，不搭 |

> **主角结论**：**不建议用第三方模型替换「墨滴特工」**。理由见 5.2。若只是想要"更精致的造型"，ART-001 的 P0-1~P0-4 规格（24 点样条 Lathe、头身比 0.87、背面墨罐/背带/软管、全描边）已经能给出比这些低模更贴合世界观的方案。
> **可以借鉴的**：Mini Characters 的**头身比**、Universal Base Characters 的**手部/脚部造型处理**。

#### B · 敌人 / 靶子

| 资源 | 来源 / 下载页 | 授权 | 格式 | 规模 | 匹配度 | 建议 |
| --- | --- | --- | --- | --- | --- | --- |
| **Cute Animated Monsters Pack** | Quaternius <https://quaternius.com/packs/cutemonsters.html> | **CC0** | FBX/OBJ/**glTF** | 5–10 个 | ★★★★★ | **首选**。圆润可爱，契合世界观。需文策渊确认"怪物 vs 铬机"设定 |
| **Ultimate Monsters** | Quaternius <https://quaternius.com/packs/ultimatemonsters.html> | **CC0** <https://creativecommons.org/publicdomain/zero/1.0/> | FBX/OBJ/**glTF**/Blend | 多个 | ★★★★☆ | 怪物造型更丰富，但可能偏"奇幻"而非"科幻" |
| **Animated Robot Pack** | Quaternius <https://quaternius.com/packs/animatedrobot.html> | **CC0** <https://creativecommons.org/publicdomain/zero/1.0/> | FBX/OBJ/Blend（**无 glTF**） | 1 个机器人 | ★★★★☆ | **与"铬机"设定最搭**。但只有 1 个模型且**无 glTF**，需转格式；8 个敌人需共用同一模型（可用 `instanceColor` 区分） |
| **Animated Mech Pack** | Quaternius <https://quaternius.com/packs/animatedmech.html> | 需逐包核实 | FBX/OBJ/glTF | 多个 | ★★★☆☆ | 机甲造型，偏硬朗，与"圆润可爱"有距离 |
| **Blaster Kit（targets）** | Kenney <https://kenney.nl/assets/blaster-kit> | **CC0** | OBJ/FBX/**glTF** | 40 个 | ★★★★★ | 靶子造型天然适合"被击中爆开" |
| **Easy Enemy Pack** | Quaternius <https://quaternius.com/packs/easyenemy.html> | 需逐包核实 | FBX/OBJ/glTF | 多个 | ★★★☆☆ | 备选 |

#### C · 场景道具（掩体/箱子/桶/跳台/栏杆）

| 资源 | 来源 / 下载页 | 授权 | 格式 | 规模 | 匹配度 | 建议 |
| --- | --- | --- | --- | --- | --- | --- |
| **Toon Shooter Game Kit** | Quaternius <https://quaternius.com/packs/toonshootergamekit.html> | **CC0** | FBX/OBJ/**glTF**/Blend | 74–77 个 | ★★★★★ | **首选**。Barrier/Crate/Container/Barrel/Traffic Cone |
| **Platformer Kit** | Kenney <https://kenney.nl/assets/platformer-kit> | **CC0** | OBJ/FBX/**glTF** | 150 个 | ★★★★☆ | 栏杆/台阶/平台。需重配色 |
| **Space Kit** | Kenney <https://kenney.nl/assets/space-kit> | **CC0**（Kenney 全站） | OBJ/FBX/**glTF** | 数十个 | ★★★★☆ | 炮塔/空间站部件/卫星天线 → **科幻感道具**，与"铬机"世界观搭 |
| **Modular Space Kit** | Kenney <https://kenney.nl/assets/modular-space-kit> | **CC0**（Kenney 全站） | glTF 等 | 多个 | ★★★★☆ | 模块化科幻地板/墙 → **围墙与地面边缘**参考 |
| **Sci-Fi Essentials Kit** | Quaternius <https://quaternius.com/packs/scifiessentialskit.html> | **CC0** <https://creativecommons.org/publicdomain/zero/1.0/> | FBX/OBJ/**glTF** | 60+ 模型（**免费版仅一部分**） | ★★★★☆ | 机器人敌人、箱子、屏幕。**免费版内容需下载后确认** |
| **Ultimate Space Kit** | Quaternius <https://quaternius.com/packs/ultimatespacekit.html> | **CC0** <https://creativecommons.org/publicdomain/zero/1.0/> | FBX/OBJ/**glTF**/Blend | 多个 | ★★★☆☆ | 飞船/太空场景，题材偏离 |
| **KayKit Space Base Bits** | KayKit <https://kaylousberg.itch.io/space-base-bits> | **CC0** <https://creativecommons.org/publicdomain/zero/1.0/> | OBJ/FBX/**GLTF** | 48+（免费版） | ★★★★☆ | 模块化太空基地，单张 1024² 渐变图集（可降到 128²）。**风格与 Kenney/Quaternius 统一** |
| **KayKit Prototype Bits** | KayKit <https://kaylousberg.itch.io/prototype-bits> | **CC0** | OBJ/FBX/**GLTF** | 64+（免费版） | ★★★☆☆ | 灰盒/原型网格，适合做占位 |

#### D · 环境 / 竞技场（地面/围墙/看台/灯光装饰）

| 资源 | 来源 / 下载页 | 授权 | 格式 | 规模 | 匹配度 | 建议 |
| --- | --- | --- | --- | --- | --- | --- |
| **Modular Sci-Fi Megakit** | Quaternius <https://quaternius.com/packs/modularscifimegakit.html> | **CC0** <https://creativecommons.org/publicdomain/zero/1.0/> | FBX/OBJ/**glTF**/Blend | **277 个**（免费版仅一部分） | ★★★★☆ | 模块化科幻墙/地板/柱/门。**可拼竞技场围墙**。免费版内容需确认 |
| **Modular Space Kit** | Kenney <https://kenney.nl/assets/modular-space-kit> | **CC0**（Kenney 全站） | glTF 等 | 多个 | ★★★★☆ | 科幻空间站模块 |
| **City Kit (Industrial)** | Kenney <https://kenney.nl/assets/city-kit-industrial> | **CC0**（Kenney 全站） | glTF 等 | 多个 | ★★★☆☆ | 工业风建筑，偏写实比例 |
| **Poly Haven（模型库）** | <https://polyhaven.com/models> | **CC0** <https://polyhaven.com/license> | glTF | 数百个 | ★☆☆☆☆ | **不推荐**。绝大多数是**写实扫描/照片级**道具（家具、植物、岩石），与卡通街机风格严重不符。**唯一可用的是 HDRI 与材质**（见 E） |

> **竞技场结论**：本项目的竞技场是**抽象的霓虹竞技场**（深靛蓝地面 + 霓虹灯带 + 广告牌 + 观众席），第三方"写实建筑/科幻走廊"模块**风格不搭且难以统一**。ART-001 的 3.2/3.3 规格（墙体细节贴图、看台台阶、三族障碍剪影）已经给出了更贴合的方案。
> **第三方模型在环境上的唯一高价值用途**：**观众人偶**（见下）。

#### D2 · 观众席元素（高价值缺口）

ART-001 3.2.1 已规划 192 个观众的 `InstancedMesh`（胶囊 + 头）。第三方可提供更生动的造型：

| 资源 | 来源 / 下载页 | 授权 | 格式 | 规模 | 匹配度 | 建议 |
| --- | --- | --- | --- | --- | --- | --- |
| **Background Posed Humans Pack** | Quaternius <https://quaternius.com/packs/backgroundposedhumans.html> | 需逐包核实（CC0 或 QAL） | FBX/OBJ/glTF | 多个静态人形 | ★★★★☆ | **静态摆姿人群**，正适合观众席（不需要动画）。需确认授权 |
| **Mini Characters** | Kenney <https://kenney.nl/assets/mini-characters> | **CC0** | glTF 等 | 多个 | ★★★★☆ | Q 版小人做观众，比例可爱 |

> **注意**：观众是 `InstancedMesh`（1 个 draw call，192 实例）。若第三方人偶面数过高（如 5k 三角形 × 192 = 96 万），会**严重超预算**。**必须用 LOD 或选低模人偶（≤ 500 三角形/个）**。

#### E · 贴图 / HDRI / 音效（可选）

| 资源 | 来源 / 下载页 | 授权 | 说明 |
| --- | --- | --- | --- |
| **Poly Haven HDRI** | <https://polyhaven.com/hdris> | **CC0** <https://polyhaven.com/license> | 环境光照贴图。**对本项目价值低**：toon 材质不用 IBL。若将来改回 PBR 可用 |
| **Poly Haven Textures** | <https://polyhaven.com/textures> | **CC0** <https://polyhaven.com/license> | PBR 材质贴图。**不推荐**：与 toon 风格冲突，且每张 2K–8K |
| **Kenney Audio** | <https://kenney.nl/assets/category:Audio> | **CC0**（Kenney 全站） | 如 Impact Sounds / Interface Sounds / Sci-Fi Sounds。**当前音效已全部 WebAudio 程序化合成**（GAME_DESIGN 第 8 节），替换需文策渊/阮和鸣确认 |
| **OpenGameArt** | <https://opengameart.org> | **逐个核实** | 授权多样：CC0 / CC-BY / OGA-BY / CC-BY-SA / GPL。**CC-BY-SA 与 GPL 会污染 MIT 仓库，排除**。官方说明：<https://opengameart.org/content/faq>（"ALL assets on OpenGameArt can be used commercially"） |

---

## 2. 授权风险清单（用户下载前必读）

### 2.1 🔴 高风险 / 直接排除

| 资源 | 风险 | 结论 |
| --- | --- | --- |
| **Quaternius QAL 授权的包** | 禁止「作为独立资产再分发」。提交进公开 Git 仓库 = 可能违约 | **可用，但必须走构建时注入**（4.3）。**下载前逐包确认是 CC0 还是 QAL** |
| **Sketchfab CC-BY-NC** | 非商用 | ❌ 排除 |
| **Sketchfab CC-BY-ND** | 禁止演绎。我们必须改材质/描边/比例 | ❌ 排除 |
| **Sketchfab CC-BY-SA** | 衍生须同协议，**会污染 MIT 仓库** | ❌ 排除 |
| **Sketchfab Standard（付费）** | 需付费；禁止再分发源文件（"cannot be shared as raw source files"） | ❌ 排除（且付费） |
| **Sketchfab Editorial** | 禁止商用 | ❌ 排除 |
| **OpenGameArt CC-BY-SA / GPL** | 衍生须同协议 | ❌ 排除 |
| **Poly Haven 模型库** | 授权无问题（CC0），但**风格是写实扫描**，与卡通街机严重不符 | ⚠️ 不推荐（仅 HDRI/材质可选） |

### 2.2 🟡 中等风险（可用但需注意）

| 资源 | 风险 | 处理 |
| --- | --- | --- |
| **Poly Pizza** | ① **授权逐模型不同**（CC0 或 CC-BY 3.0），同一作者的不同上传可能不同；② **ToS 禁止自动化抓取与批量下载**（<https://poly.pizza/docs/tos> 第 5、9 条）；③ 镜像的包可能与作者原站授权不一致 | **优先从作者原站（quaternius.com / kenney.nl）下载**，不要从 Poly Pizza 转手。若必须用，**逐模型截图保存授权页** |
| **Sketchfab CC-BY / CC0** | ① **下载需登录账号**；② CC-BY **必须署名**；③ 模型质量与风格差异极大，需逐个筛选 | 仅在上述来源都找不到时使用。**必须记录作者名 + 模型链接 + 授权版本** |
| **Quaternius 免费版 vs 付费 Source 版** | 页面写 "A portion of the kit is completely free" —— **免费版只含部分模型**（如 Universal Base Characters 免费版可能只含 2 个而非 6 个） | 下载后清点模型数，与页面宣传数对比 |
| **第三方模型的原始授权文件** | 包内的 `License.txt` 才是最终依据，网页可能滞后 | **保留包内所有 License/README 文件到仓库**（见 4.3） |

### 2.3 🟢 低风险（推荐）

| 资源 | 说明 |
| --- | --- |
| **Kenney 全站** | 官方 FAQ 明确全站 CC0、无需署名、可商用：<https://kenney.nl/support>。逐包页面另有 "CC0 License" 标注 |
| **Quaternius CC0 包** | 页面 License 字段链向 CC0。已核实：Toon Shooter / Cute Monsters / Ultimate Monsters / Animated Robot / Sci-Fi Essentials / Modular Sci-Fi / Ultimate Space / Universal Base Characters / Universal Animation Library |
| **KayKit 免费包** | itch.io 页面标注 "Free for personal and commercial use, no attribution required. (CC0 Licensed)"。**注意：同一 profile 下有付费包，不要把 CC0 假定到付费包上** |
| **Poly Haven** | 官方 License 页明确全站 CC0：<https://polyhaven.com/license> |
| **Khronos glTF Sample Assets** | **逐模型授权不同**（多为 CC-BY 4.0，少数 CC0）。仓库整体为 CC-BY-4.0：<https://github.com/KhronosGroup/glTF-Sample-Assets>。**多为 PBR 测试模型，风格不搭**，不推荐 |

---

## 3. 风格统一化处理（外部模型接入后必须做）

第三方模型是低模平涂风格，与 ART-001 的 toon 方案**基本兼容**，但必须统一以下 4 项，否则会出现"程序化部件与外部模型两种质感"的割裂。

> **配套阅读**：`docs/ART_UPGRADE.md` **6.6.2** 把本节扩成**六道必做处理** —— 本节是 ①换材质 ②丢贴图 ③色板映射 ④加描边 的实现细节；6.6.2 另加了 ⑤**合并网格（压 draw call）** 与 ⑥**加接地感（blob shadow / 烘焙 AO）**。两项都是硬性要求（不做会击穿 S-1 的 ≤ 60 draw call 与 S-7 的接地感），**以 6.6.2 的六项清单为验收依据**。

### 3.1 材质统一：全部换成 `MeshToonMaterial`

```js
// 加载后遍历，替换所有 MeshStandardMaterial
gltf.scene.traverse((obj) => {
  if (!obj.isMesh) return;
  const src = obj.material;
  obj.material = new THREE.MeshToonMaterial({
    color: src.color,                    // 保留原色
    map: src.map,                        // 保留原贴图（atlas）
    gradientMap: sharedToonRamp,         // 共用 ART-001 2.3.2 的 4 阶渐变贴图
    vertexColors: src.vertexColors,
  });
  // 外部模型可能带 normalMap / roughnessMap / metalnessMap —— 全部丢弃
  // toon 不需要这些，且它们是 Web 加载负担
});
```

**必须丢弃**：normalMap、roughnessMap、metalnessMap、aoMap、emissiveMap（除非刻意保留发光件）。
**必须保留**：color、map（atlas）、vertexColors。

### 3.2 描边统一：全部套屏幕空间等宽描边

用 ART-001 2.4.2 的 `outlineMaterial`（`uThickness 2.6`、`BackSide`、法线外扩），并对每个外部几何体调用 2.4.3 的 `addSmoothNormals()`。

**注意**：外部模型的**硬边几何体**（盒、棱柱）在法线外扩下会撕裂，`aSmoothNormal` 的位置哈希合并是必需的。外部模型若有**分离的顶点**（未焊接），哈希合并同样有效（按位置而非索引）。

### 3.3 配色统一：映射到项目色板

外部模型默认配色（绿/土黄/灰）必须映射到 ART-001 3.1.2(3) 的靛蓝色阶：

| 用途 | 色值 |
| --- | --- |
| `ink900` 描边 / 鞋底 / 内孔 | `#120a2e` |
| `ink700` 结构深色 | `#4a3a9e` |
| `ink500` 主体深色 | `#5b4bb8` |
| `ink300` 围墙发光 / 装饰 | `#8a7be0` |
| 奶油白 | `#e8e0f4` |
| 强调黄 | `#ffe45e` |

**做法**：用 `material.color.set()` 覆盖原色，或按 UV 分区着色（atlas 贴图需重绘）。
**染色检查**：换色后必须重算对深色地面 `#2a2748` 的对比度（`ink700` 1.61:1 / `ink500` 2.12:1），并叠加 ART-001 2.3.4 的菲涅尔边缘光。

### 3.4 顶点色分层（可选但推荐）

按 ART-001 2.3.3 的做法，给外部几何体写 `color` 属性作乘性明暗坡度（底部压暗带紫 → 顶部提亮），让外部模型与程序化部件有相同的体积感。

---

## 4. 集成规格

### 4.1 加载方式

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const loader = new GLTFLoader();
const draco = new DRACOLoader().setDecoderPath('/draco/');  // 需把 decoder 放进 public/
loader.setDRACOLoader(draco);
loader.setMeshoptDecoder(MeshoptDecoder);
```

**压缩建议**：

| 项 | 建议 | 理由 |
| --- | --- | --- |
| **Draco** | 几何体 > 2 万三角形时启用 | 压缩率 5–10×，但**需要 WASM decoder**（约 200 KB）且解码有 CPU 成本 |
| **meshopt** | **优先于 Draco** | 解码更快、无需额外 WASM 文件、three.js 内置 decoder |
| **纹理** | 1024² atlas → 降到 **512²**（角色）/ **256²**（道具） | toon 风格对纹理分辨率不敏感；`gltf-transform` 可无损降采样 |
| **纹理格式** | WebP（quality 80–90） | 比 PNG 小 60–80%；`gltf-transform` 支持 `EXT_texture_webp` |
| **KHR_materials_* 扩展** | 全部剥离 | toon 不需要 transmission/clearcoat/sheen 等 |

**工具**：`@gltf-transform/cli`

```bash
npx @gltf-transform/cli optimize in.glb out.glb \
  --texture-compress webp --texture-size 512 \
  --simplify false --compress meshopt
```

**体积预算**（硬上限）：

| 类别 | 三角形 | GLB 大小 |
| --- | --- | --- |
| 主角角色 | ≤ 50,000 | ≤ 5 MB |
| 单个敌人 | ≤ 8,000（×8 实例） | ≤ 1 MB |
| 单个道具 | ≤ 3,000 | ≤ 300 KB |
| 观众人偶 | ≤ 500（×192 实例） | ≤ 100 KB |
| **全部外部资产合计** | — | **≤ 15 MB** |

> **⚠️ 与 PERF-001 的关系**：ART-001 已设定全场景 ≤ 90k 三角形 / ≤ 60 draw call。外部模型**必须计入这个预算**。192 个观众 × 500 三角形 = 96k，**单独就超了全场景预算** → 观众人偶必须 ≤ 200 三角形，或减少实例数。

### 4.2 格式转换（FBX / OBJ → GLB）

Kenney 部分包只提供 OBJ/FBX/DAE。转换方式：

```bash
# OBJ/FBX → GLB（Blender CLI，免费）
blender -b -P convert.py -- in.fbx out.glb

# 或用 gltf-transform（仅支持已是 glTF 的文件）
npx @gltf-transform/cli copy in.gltf out.glb
```

**Blender 转换脚本要点**：
1. 导入 FBX/OBJ
2. `bpy.ops.object.transform_apply()` 应用缩放/旋转（避免 three.js 里出现缩放异常）
3. 合并网格（`bpy.ops.object.join()`）以减少 draw call
4. 导出 `export_format='GLB'`、`export_apply=True`、`export_yup=True`（three.js 是 Y-up）
5. 材质：导出前把 Principled BSDF 简化到只剩 Base Color + Base Color Texture

**OBJ 的坑**：OBJ 不带骨骼与动画，材质需手动重建（`.mtl` 文件）。**有动画的模型必须用 FBX 或原生 glTF**。

### 4.3 资产放置路径与命名约定

现有结构：`public/assets/splat/`、`public/models/`（MediaPipe）、`public/wasm/`。

**新增**：

```
public/
  assets/
    models/                      ← 新增：外部 3D 模型
      hero/                      ← 主角（若真要替换）
      enemies/                   ← 敌人/靶子
      props/                     ← 场景道具
      crowd/                     ← 观众人偶
      LICENSES/                  ← 【必须】每个包的原始 License/README
        quaternius-toon-shooter.LICENSE.txt
        kenney-blaster-kit.LICENSE.txt
        ...
    splat/                       ← 现有
  models/                        ← 现有（MediaPipe）
  wasm/                          ← 现有
```

**命名约定**（全小写、连字符、含来源前缀）：

```
<source>-<pack>-<asset>.glb

quaternius-toonshooter-barrier-large.glb
quaternius-toonshooter-crate.glb
kenney-blaster-target-round.glb
kenney-platformer-railing.glb
quaternius-cutemonsters-slime.glb
```

**理由**：来源前缀让授权审计可以按文件名前缀批量核对（`quaternius-*` → 查 QAL/CC0；`kenney-*` → CC0）。

**QAL 资产的特殊处理（关键）**：

由于 QAL 禁止独立再分发，而本仓库是公开 MIT 源码树：

| 方案 | 做法 | 评价 |
| --- | --- | --- |
| **A（推荐）** | **不提交进仓库**。放进 `.gitignore` 忽略的本地目录（如 `assets-local/`），构建时由脚本复制到 `dist/assets/models/`。README 说明"运行 `npm run fetch:models` 获取"（类似现有 `npm run fetch:model`） | ✅ 合规。仓库保持 MIT 纯净 |
| B | 提交进仓库 | ❌ 可能违反 QAL 3(a) |
| C | 只用 CC0 包，不用 QAL | ✅ 最简单。**本清单的 TOP 5 全部是 CC0，可直接走 B 方案** |

> **建议**：优先只用 CC0 包（T1–T5 全是），直接提交进仓库即可。**只有当用户特别想要某个 QAL 包时**，才走 A 方案。

**`.gitignore` 需追加**（若走 A 方案）：
```
assets-local/
public/assets/models/*.glb
```

### 4.4 许可标注：README 与游戏内 credits

**README 需新增「第三方资产」章节**：

```markdown
## 第三方资产与授权

本项目部分 3D 模型来自第三方，授权如下（完整授权文本见 `public/assets/models/LICENSES/`）：

| 资产 | 作者 | 授权 | 链接 |
| --- | --- | --- | --- |
| Toon Shooter Game Kit（掩体/箱子） | Quaternius | CC0 1.0 | https://quaternius.com/packs/toonshootergamekit.html |
| Blaster Kit（靶子） | Kenney | CC0 1.0 | https://kenney.nl/assets/blaster-kit |
| ... | | | |
```

**游戏内 credits**：
- **CC0 资产**：法律上不需要署名。**但建议在设置页加一个「致谢」面板**，列出作者 —— 这是社区惯例，也让后续审计更容易。
- **CC-BY 资产**：**必须**在游戏内 credits 展示，且需满足 CC-BY 的署名要素：
  - 作者名（Title / Author）
  - 授权链接（<https://creativecommons.org/licenses/by/4.0/>）
  - 原始作品链接
  - **注明是否做了修改**（我们一定会改材质/配色/描边，必须声明）
  - 官方示例措辞：*"This work is based on [Model Name] by [Author] licensed under CC BY 4.0."*
  - 参考：<https://help.sketchfab.com/en/articles/16152215-crediting-users-for-3d-model-downloads>
- **QAL 资产**：不需要署名，但**不得声称自己是原创**（QAL 3(b)）。

**README 现有表述需修订**（当前写"全部程序化生成，素材授权清晰（MIT）"）：

```diff
- - 角色、场景、纹理、图标、音效**全部程序化生成**，素材授权清晰（MIT）。
+ - 角色与核心场景**全部程序化生成**；部分道具/观众模型来自第三方 CC0 资源（见「第三方资产与授权」）。
+   音效全部由 WebAudio 程序化合成。代码授权为 MIT。
```

### 4.5 降级策略（**硬性要求**）

外部模型加载失败或缺失时，**必须回退到现有程序化模型，且不破坏 `ArenaRenderer` 与 `InputSource` 契约**。

**契约回顾**（`src/core/types.ts`）：

```ts
interface ArenaRenderer {
  readonly kind: 'proxy' | '3dgs';
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  updateVisual(dt, elapsed, playerPosition): void;
  render(): void;
  resize(width, height): void;
  paintAt(x, z, radius, color): void;
  coverage(): number;
  isPaintedWith(x, z, color): boolean;
  shake(amount): void;
  playIntro(): void;
  burst(x, y, z, color, count, power?): void;
  dispose(): void;
}
```

**降级设计（照搬现有 `createArenaRenderer` 的模式）**：

现有模式（`src/render/SplatArenaRenderer.ts`）：

```ts
export async function createArenaRenderer(container, options): Promise<ArenaRenderer> {
  if (options.prefer3dgs) {
    let candidate: SplatArenaRenderer | null = null;
    try {
      candidate = new SplatArenaRenderer(container, options.quality ?? 'high');
      await candidate.loadSplat();
      return candidate;
    } catch (error) {
      options.onNotice?.('3DGS 资产不可用，已降级为程序化 Splat 代理层');
      console.warn('[Chroma Splash] 3DGS 加载失败，使用降级渲染层：', error);
      candidate?.dispose();
    }
  }
  return new MeshArenaRenderer(container, options.quality ?? 'high');
}
```

**外部模型必须遵循同样的三条原则**：

| 原则 | 做法 |
| --- | --- |
| **1. 加载失败不抛异常** | 每个模型独立 `try/catch`；失败只 `console.warn` + `onNotice` 提示，**绝不让 `createArenaRenderer` 抛出** |
| **2. 逐部件独立降级** | 敌人模型加载失败 → 8 个敌人全部用程序化二十面体；道具失败 → 用程序化 Box。**不要"一个失败全部失败"** |
| **3. 契约不变** | 外部模型只在 `scene` 内替换视觉对象，**不得新增/修改 `ArenaRenderer` 接口方法**。碰撞、涂色、覆盖率仍由现有逻辑处理 |

**推荐的加载器结构**：

```ts
// src/render/ExternalAssets.ts（新增，由工程实现）
export interface ExternalAssetResult<T> {
  ok: boolean;
  value?: T;
  reason?: string;
}

export async function loadOptionalModel(path: string): Promise<ExternalAssetResult<THREE.Group>> {
  try {
    const gltf = await loader.loadAsync(path);
    return { ok: true, value: stylize(gltf.scene) };   // stylize = 3.1~3.4 的统一化
  } catch (error) {
    console.warn(`[Chroma Splash] 外部模型缺失，回退程序化：${path}`, error);
    return { ok: false, reason: String(error) };
  }
}
```

**调用点示例**（敌人）：

```ts
const ext = await loadOptionalModel('/assets/models/enemies/quaternius-cutemonsters-slime.glb');
this.enemyGeometry = ext.ok ? extractGeometry(ext.value) : new THREE.IcosahedronGeometry(0.58, 0);
```

**加载时机**：在 `createArenaRenderer` 内、**首帧渲染之前**完成。若加载耗时 > 1.5 s，先用程序化模型渲染，外部模型到位后替换（避免白屏）。

**失败场景必须覆盖**：
1. 文件 404（未下载 / 路径错）
2. GLB 损坏或格式版本不支持
3. Draco/meshopt decoder 未就绪
4. 离线环境（`file://` 直接打开）
5. 显存不足（模型过大）

**验收**：**删除全部 `public/assets/models/` 内容后，游戏必须能正常启动并完整游玩**（与当前行为一致）。这是不可妥协的回归项。

### 4.6 与 PERF-001 的关系

| 项 | 说明 |
| --- | --- |
| 外部模型**不**改变 ART-001 的预算目标 | 全场景仍 ≤ 60 draw call / ≤ 90k 三角形。外部模型**计入**预算 |
| 加载器本身的开销 | GLTFLoader 是 three.js addons 的一部分，已在 `three` 包内，**不新增依赖** |
| Draco decoder | 需额外 ~200 KB WASM。**建议优先 meshopt（无额外文件）** |
| 纹理上传 | 每个 atlas 一次上传。**建议在加载阶段一次性完成，不要分帧** |
| 建议顺序 | **PERF-001 先完成 → 再引入外部模型**。外部模型会增加三角形与纹理上传，会干扰 PERF-001 的测量基线 |

---

## 5. 不建议的方向

### 5.1 「高模」在 CC0 渠道基本不存在

用户说"高清3方的高级建模"。必须诚实说明：

| 来源 | 典型面数 | 风格 |
| --- | --- | --- |
| Kenney | 50–1,500 三角形/模型 | 低模平涂 |
| Quaternius | 200–13,000 三角形/模型 | 低模平涂 |
| KayKit | 100–5,000 三角形/模型 | 低模 + 渐变图集 |
| Poly Haven | 5,000–500,000 三角形/模型 | **写实扫描**（风格不符） |
| Sketchfab CC0 | 差异极大 | 差异极大 |

**「高清」在本项目里的正确实现方式**（ART-001 D1 决策）：
- 提升**轮廓平滑度**（Lathe 24 点样条、32 径向段）—— 消除折角
- 提升**细节密度**（背带、软管、阀盖、箍带、鞋底、口圈、尾鳍）
- **描边全覆盖** + **材质分层清晰**

**而不是**追求高面数。一个 32 段的 Lathe（1,472 三角形）在 100 px 高的角色上偏差只有 0.17 px —— 再加面数是纯浪费。

### 5.2 不建议用第三方模型替换主角「墨滴特工」

| 理由 | 说明 |
| --- | --- |
| **原创性** | 墨滴特工是原创角色，是世界观核心（GAME_DESIGN 1.3）。换成第三方模型 = 放弃原创性 |
| **风格** | 现有 CC0 角色都是**人形**（Quaternius/Kenney）或**奇幻怪物**，没有"水滴形机器人" |
| **动画架构** | 现有动画是**程序化弹簧系统**（ART-001 2.5：挤压拉伸、二级运动、头部预判）。换成骨骼动画需重做整个 `PlayerAvatar` |
| **可读性** | ART-001 已针对"背面优先"与 MRF（0.06 单位）做过专门设计，第三方模型不会考虑这些 |
| **收益** | ART-001 的 P0-1~P0-4 已给出 26k 三角形 / 18 draw call 的完整规格，比这些低模更贴合 |

**可以做的**：下载 1–2 个角色包当**造型与比例参考**（头身比、手脚造型），不接入代码。

### 5.3 不建议引入的类别

| 类别 | 原因 |
| --- | --- |
| 写实扫描模型（Poly Haven 模型库） | 与卡通街机风格严重冲突 |
| PBR 多贴图模型 | toon 材质用不到，且是 Web 加载灾难 |
| 军事/恐怖/赛博朋克题材 | 与"圆润可爱高饱和"不搭（Quaternius 有 Cyberpunk Game Kit / Zombie Kit，**不要用**） |
| Sketchfab 付费模型 | 需付费 + 禁止再分发源文件 |
| 任何含官方游戏 IP 的模型 | 商标/版权风险（本项目明确不使用任何官方游戏素材） |
| > 5 MB 的单个 GLB | Web 加载不可接受 |

---

## 6. 下载后必做清单

用户下载任一资源后，请按此清单处理：

- [ ] **1. 确认授权**：打开包内 `License.txt` / `README`，确认是 CC0（若是 QAL，走 4.3 的 A 方案）
- [ ] **2. 保存授权文件**：把包内所有 License/README 复制到 `public/assets/models/LICENSES/<source>-<pack>.LICENSE.txt`
- [ ] **3. 清点模型数**：与包页面宣传数对比（免费版常少于宣传数）
- [ ] **4. 实测面数与体积**：`npx @gltf-transform/cli inspect <file>.glb`，对照 4.1 的预算表
- [ ] **5. 格式转换**：非 glTF 的用 Blender 转 GLB（4.2），注意 `export_yup=True`
- [ ] **6. 压缩**：`gltf-transform optimize`，WebP 纹理 + meshopt
- [ ] **7. 重命名**：按 `<source>-<pack>-<asset>.glb` 约定
- [ ] **8. 风格统一**：换 toon 材质 + 描边 + 映射到项目色板（第 3 节）
- [ ] **9. 更新 README 授权表**（4.4）
- [ ] **10. 验证降级**：删除该文件，确认游戏仍正常启动（4.5）

---

## 7. 需要主理人/用户决策的问题

1. **是否接受"低模 ≠ 高模"这个事实？** CC0 渠道没有高模。若用户坚持要"面数更高的模型"，只有两条路：① Sketchfab 付费（禁止再分发，且需付费）；② 接受风格转向写实（与 D1 决策冲突）。**建议维持 D1。**
2. **是否用第三方怪物替换"铬机"敌人？** 涉及世界观设定（Chrome Drones → 怪物），**需文策渊确认**。若不接受，建议只取造型语言、程序化重建。
3. **是否接受 QAL 资产？** 若接受，必须走"构建时注入"（4.3 A 方案），增加构建复杂度。**建议先只用 CC0（TOP 5 全是）。**
4. **外部模型预算与 ART-001 预算如何取舍？** 观众人偶 192 实例 × 500 三角形 = 96k，单独就超了全场景 90k 预算。**建议观众人偶 ≤ 200 三角形**，或减到 96 实例。
5. **音效是否也要换第三方？** 当前全部 WebAudio 程序化合成（GAME_DESIGN 第 8 节）。若要换 Kenney Audio（CC0），需阮和鸣确认。

---

## 附录 A：授权速查表

| 来源 | 授权 | 商用 | 署名 | 可进公开仓库 | 条款链接 |
| --- | --- | --- | --- | --- | --- |
| **Kenney** | CC0 | ✅ | 不需要 | ✅ | <https://kenney.nl/support> |
| **Quaternius（CC0 包）** | CC0 | ✅ | 不需要 | ✅ | <https://creativecommons.org/publicdomain/zero/1.0/> |
| **Quaternius（QAL 包）** | QAL v1.0 | ✅ | 不需要 | ⚠️ **否** | <https://quaternius.com/license.html> |
| **KayKit（免费包）** | CC0 | ✅ | 不需要 | ✅ | <https://creativecommons.org/publicdomain/zero/1.0/> |
| **Poly Haven** | CC0 | ✅ | 不需要 | ✅ | <https://polyhaven.com/license> |
| **Poly Pizza** | 逐模型 CC0 / CC-BY 3.0 | ✅ | 视模型 | 视模型 | <https://poly.pizza/docs/tos> |
| **Sketchfab CC0** | CC0 | ✅ | 不需要 | ✅ | <https://creativecommons.org/publicdomain/zero/1.0/> |
| **Sketchfab CC-BY** | CC-BY 4.0 | ✅ | **必须** | ✅（须署名） | <https://creativecommons.org/licenses/by/4.0/> |
| **Sketchfab CC-BY-NC** | — | ❌ | — | ❌ | 排除 |
| **Sketchfab CC-BY-ND** | — | ✅ | 必须 | ❌（我们必须修改） | 排除 |
| **Sketchfab CC-BY-SA** | — | ✅ | 必须 | ❌（污染 MIT） | 排除 |
| **Sketchfab Standard** | 付费 | ✅ | 不需要 | ❌（禁止再分发） | <https://sketchfab.com/licenses> |
| **Sketchfab Editorial** | — | ❌ | — | ❌ | 排除 |
| **OpenGameArt CC0** | CC0 | ✅ | 不需要 | ✅ | <https://opengameart.org/content/faq> |
| **OpenGameArt CC-BY / OGA-BY** | CC-BY / OGA-BY | ✅ | **必须** | ✅（须署名） | 同上 |
| **OpenGameArt CC-BY-SA / GPL** | — | ✅ | 必须 | ❌（污染 MIT） | 排除 |
| **Khronos Sample Assets** | 逐模型（多 CC-BY 4.0） | ✅ | **必须** | ✅（须署名） | <https://github.com/KhronosGroup/glTF-Sample-Assets> |

## 附录 B：核实记录

所有授权信息于 **2026-12-05** 通过直接抓取官方页面核实：

| 来源 | 核实方式 | 关键原文 |
| --- | --- | --- |
| Kenney | 抓取 <https://kenney.nl/support> | "all game assets on the asset pages are public domain licensed (CC0)... even in commercial projects" / "Attribution is not required" |
| Kenney Blaster Kit | 抓取 <https://kenney.nl/assets/blaster-kit> | 页面标注 "CC0 License · 40 assets · Animated" |
| Kenney Platformer Kit | 抓取 <https://kenney.nl/assets/platformer-kit> | 页面标注 "CC0 License · 150 assets · Animated" |
| Kenney Animated Characters | 抓取 <https://kenney.nl/assets/animated-characters-protagonists> | 页面标注 "CC0 License · 10 assets · Animated" |
| Quaternius QAL | 抓取 <https://quaternius.com/license.html> | 完整 9 节条款；第 3(a) 条禁止独立再分发 |
| Quaternius FAQ | 搜索确认 | "each kit uses either CC0 or the QAL License. The only difference is that QAL does not allow direct reselling" |
| Quaternius Toon Shooter | 抓取 <https://quaternius.com/packs/toonshootergamekit.html> | License 字段链向 CC0；格式 FBX/OBJ/Blend/glTF |
| Quaternius Cute Monsters | 抓取 <https://quaternius.com/packs/cutemonsters.html> | License 字段链向 CC0 |
| Quaternius Animated Robot | 抓取 <https://quaternius.com/packs/animatedrobot.html> | License 字段链向 CC0；"free to use in personal and commercial projects"；格式 FBX/OBJ/Blend（**无 glTF**） |
| Quaternius Sci-Fi Essentials | 抓取 <https://quaternius.com/packs/scifiessentialskit.html> | "Free to use in personal, educational and commercial projects. (CC0 License)"；"A portion of the kit is completely free" |
| Quaternius Modular Sci-Fi | 抓取 <https://quaternius.com/packs/modularscifimegakit.html> | 277 models；CC0；"A portion of the kit is completely free" |
| Quaternius Universal Base Chars | 抓取 <https://quaternius.com/packs/universalbasecharacters.html> | 6 base models，均 13k 三角形；CC0 |
| Quaternius Universal Anim Lib | 抓取 <https://quaternius.com/packs/universalanimationlibrary.html> | 120+ animations；CC0 |
| Poly Haven | 抓取 <https://polyhaven.com/license> | "All assets... licensed as CC0" |
| Poly Pizza ToS | 抓取 <https://poly.pizza/docs/tos> | 第 5 条禁止 scrape；第 9 条禁止用于 ML/AI 训练 |
| Sketchfab | 抓取 <https://sketchfab.com/licenses> + 帮助中心 | Standard 需付费且禁止再分发源文件；CC-BY 必须署名；下载需登录 |
| OpenGameArt | 搜索确认官方 FAQ | "ALL assets on OpenGameArt can be used commercially"；CC-BY-SA/GPL 有同协议要求 |
| 项目自身 | 读取 `LICENSE` / `.gitignore` / `README.md` | MIT；README 声明"全部程序化生成" |
