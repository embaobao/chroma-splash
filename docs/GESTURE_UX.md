# Chroma Splash · 手势交互策略调研与改进规格

> 文档性质：**调研 + 诊断 + 设计规格**。本文档不包含代码改动，实施由工程侧执行。
> 适用范围：`src/input/*`（手势输入层）与 `src/core/types.ts`（`InputFrame` 契约）。
> 硬约束：手势推理在主线程同步调用、且正在被节流（预计 15–30Hz），**所有方案必须在「推理帧率 ≪ 渲染帧率」下成立**；键盘降级方案必须完整保留。

> **⚠️ v1.1 修订说明（2026-12-05）**：本文档初版基于当时的代码快照。写作期间工程负责人正在并行实施性能优化，已落地：
> 1. **推理搬入 Worker**（`handLandmarker.worker.ts`），主线程不再同步推理；
> 2. **自适应节流**：`minIntervalMs ∈ [16, 120] ms`（`HandGestureInput.ts:20-22, 353-355`），即实际推理频率为 **8.3–60Hz**，最坏情况比初版假设的 15Hz 更低；
> 3. **上升沿锁存**：`latchedJump` / `latchedSwitch`（`HandGestureInput.ts:373-374, 404-407`）—— **初版诊断的 S0 问题 2.2 已被工程侧修复**，本版已改写该节。
>
> 诊断章节中其余问题（2.1、2.3–2.11）经复核**仍然成立**（`GestureMapper.ts` 与 `gestureClassifier.ts` 未变更）。
> **节流参数的实际范围（8.3–60Hz）已回填到 3.4 / 3.7 / Q6。**

---

## 0. 阅读指引

| 章节 | 内容 | 读者 |
| --- | --- | --- |
| 1 | 业界顶级手势交互策略调研（含来源） | 全体 |
| 2 | 现状问题诊断（按严重度排序，含数值复现） | 工程 / 主理人 |
| 3 | 改进方案规格（P0/P1/P2，含阈值与公式） | 工程 |
| 4 | `InputFrame` 契约影响 | 工程 |
| 5 | 优先级与预期收益 | 主理人 |
| 6 | 明确不做清单 | 主理人 |
| 7 | 待决策的开放问题 | 主理人 |
| 8 | 验收方法 | 工程 / 测试 |

---

## 1. 业界顶级手势交互策略调研

### 1.1 调研结论速览（按对本项目的价值排序）

| # | 策略 | 来源可信度 | 对本项目价值 | 能否用 21 关键点实现 |
| --- | --- | --- | --- | --- |
| T1 | **捏合（拇指+食指）作为通用确认/持续触发**，替代"食指指天" | 极高（Apple / Meta / Ultraleap 三方一致） | ★★★★★ | ✅ 需 4、8、0、9 四点 |
| T2 | **双门限滞回 + 最小持续时间**（去抖），替代瞬时判定 | 极高（学术 + 大量开源实现） | ★★★★★ | ✅ 纯逻辑 |
| T3 | **连续量优先于离散手势**（位置/角度/开合度做模拟量） | 高（HCI 共识 + 官方 API 设计） | ★★★★★ | ✅ |
| T4 | **边沿事件必须一次性消费**（事件队列语义） | 极高（UIKit 手势识别器状态机） | ★★★★★ | ✅ 纯逻辑，与关键点无关 |
| T5 | **置信度门限 + 丢失宽限 + 重获冷静期** | 极高（Meta 官方 API 明确要求） | ★★★★☆ | ✅ 用 MediaPipe score |
| T6 | **1€ Filter 自适应低通**（抖动/延迟权衡） | 极高（CHI'12，被引 600+） | ★★★★☆ | ✅ 作用于派生标量 |
| T7 | **按手部尺寸归一化**（不依赖绝对距离/像素） | 高（Ultraleap `palmWidth`、开源实践） | ★★★★☆ | ✅ 用 0→9 或 5→17 |
| T8 | **间接手势优先 / 手不必举起**（疲劳缓解） | 极高（Apple HIG 明确写"手放膝盖上"） | ★★★★☆ | ✅ 设计层 |
| T9 | **避免强制双手 / 避免复杂自定义手势** | 极高（Apple HIG 明文） | ★★★★☆ | ✅ 设计层 |
| T10 | **一次性校准**（中立位、个人幅度、镜像/惯用手） | 中高（Ultraleap `HandScale`、MIT 早期系统） | ★★★☆☆ | ✅ |
| T11 | **稳定化位置 vs 原始位置双输出** | 高（Ultraleap `stabilized_position`） | ★★★☆☆ | ✅ 等价于 1€ |
| T12 | **运动预测 / 死算外推** | 中（VR 行业实践，收益随预测跨度衰减） | ★★☆☆☆ | ⚠️ 需谨慎，见 6 |
| T13 | **神经网络手势预测（LSTM）** | 中（学术） | ★☆☆☆☆ | ❌ 需训练数据，不做 |

---

### 1.2 空间计算与头显

#### 1.2.1 Apple visionOS —— 间接捏合（indirect pinch）

**来源**
- Apple Human Interface Guidelines · Gestures：<https://developer.apple.com/design/human-interface-guidelines/gestures>
- Apple HIG · Designing for visionOS：<https://developer.apple.com/design/human-interface-guidelines/designing-for-visionos>
- WWDC23 Session 10073《Design for spatial input》
- Apple 支持文档《在 Apple Vision Pro 上使用手势》：<https://support.apple.com/zh-cn/HT214007>

**做法**
1. visionOS 把手势分为 **indirect（间接）** 与 **direct（直接）** 两类。间接手势 = 眼睛注视目标 + 手指轻捏确认，**手可以放在膝盖或身侧**；直接手势 = 手指真的碰到虚拟物体。
2. HIG 原文明确：*"Because people may find it tiring to keep their arms raised for extended periods, direct gestures are best for infrequent use."*（长时间举手会累，直接手势只适合低频使用）
3. HIG 原文：*"Support indirect gestures that let people interact with apps while their hands rest in their lap or at their sides."*
4. HIG 原文：*"Avoid requiring specific body movements or positions for input."*、*"Carefully consider complex custom gestures that involve multiple fingers or both hands. People may not always have both hands available."*、*"Avoid custom gestures that require using a specific hand."*
5. 唯一的核心确认手势就是**拇指+食指互点**，覆盖选择、激活、拖移、滚动。
6. Apple 支持文档还给出**捏合+快速甩腕**作为"快速滚动"这类高频动作的加速手段——即把连续量交给手部运动，而不是换手势。

**为什么有效**
- 捏合是一个**有明确物理终点**的动作（两指相触），用户不需要看着手就能知道是否触发，不依赖视觉闭环 → 误触率低、学习成本接近零。
- 捏合的**动作幅度极小**（约 1–2cm 手指位移），不需要抬臂、不需要转腕 → 疲劳最低。
- 捏合与"手掌其余部分保持自然张开"兼容 → 不破坏其它通道的输入（这正是本项目最需要的：边走边喷）。

**能否用 21 个关键点实现**
✅ 可以。判定量：`d = dist(landmark[4], landmark[8]) / palmSize`，`palmSize = dist(landmark[0], landmark[9])`（腕→中指根）。用**比例**而非绝对距离，天然适配手离摄像头远近（对应 T7）。双门限（进入/退出）解决阈值附近抖动（对应 T2）。关键点需求仅 4 个。

---

#### 1.2.2 Meta Quest Hand Tracking —— 捏合强度、置信度门限、指针姿势有效性

**来源**
- Meta 开发者文档《互动设置》（Unity 手部追踪交互）：<https://developers.meta.com/vr/documentation/unity/unity-handtracking-interactions/>
- `OVRHand` 类参考：<https://latest.developers.meta.com/horizon/reference/unity/v81/class_o_v_r_hand>
- `PinchGrabAPI` 类参考：<https://developers.meta.com/vr/reference/interaction/v76/class_oculus_interaction_grab_a_p_i_pinch_grab_a_p_i>
- Meta 开发者文档《Use Fast Motion Mode》：<https://developers.meta.com/vr/documentation/unity/fast-motion-mode/>
- Oculus 开发者博客《Hand Tracking in Tiny Castles》：<https://developer.oculus.com/blog/hand-tracking-in-tiny-castles>

**做法**
1. **捏合同时提供两种输出**：`GetFingerIsPinching()`（布尔）与 `GetFingerPinchStrength()`（0–1 连续值）。官方明确说明 *"These are independent values from the native runtime and are not derived from each other."*，并分别给出用途：布尔用于**离散事件**（按钮、拾取），连续值用于**模拟反馈**（光标大小、发光强度）。
2. **捏合阈值由运行时决定、不可配置**（*"The pinch threshold is determined by the Oculus runtime and cannot be configured via C#."*）——这是行业趋势：**把阈值判定下沉到有完整时序信息的运行时**，应用层只消费"已判定"的结果。
3. **置信度是硬门限，不是显示装饰**。官方原文：*"We recommend only using hand pose data for rendering and interaction when the hand is visible and confidence is high."* 另有**逐手指**置信度 `GetFingerConfidence()`，并明确要求 *"Check the confidence before responding to pinch data to avoid reacting to unreliable input."*
4. **指针姿势有独立有效性标志**：`IsPointerPoseValid` —— 官方要求 *"If valid, use the ray for UI hit testing, otherwise avoid using it to render the ray."* 即：**派生量必须带有效性标志，无效时不得使用，而不是用垃圾值**。
5. **追踪丢失与手部 ID**：Ultraleap/Meta 均提供 `IsTracked` / `timeVisible`，Ultraleap 明确 *"If tracking is lost... the software may assign a new ID when it detects the hand in a future frame"* —— 即**重获的手应视为新对象**，这是防"手回来时误触"的直接依据。
6. **高频模式有明确代价**：Fast Motion Mode 官方注明 *"FMM optimizations may increase jitter, impacting high accuracy interactions like direct touch or typing"*，且 *"Tracking quality regresses in low lighting conditions"*。→ **抖动与延迟的权衡是显式的、可配置的，不是"越快越好"。**
7. Tiny Castles 的经验（Oculus 内部工作室，hands-only 游戏）：手部姿势用**手指是否在掌内球体的位掩码**表示，作者评价 *"proved to be relatively forgiving, but at the cost of some fidelity"*；并强调 *"Determining what 'feels good' requires a LOT of experimentation and iteration!"*，以及 *"What users find intuitive to do with their hands is very personal and subjective."*

**为什么有效**
- 置信度门限把"追踪质量"从"输入信号"里剥离出来：低质量帧不是产生错误输入，而是**不产生输入**。这是把误触率从"正比于噪声"降到"接近零"的最有效手段。
- 布尔 + 连续双输出让"离散决策"和"连续反馈"各取所需，避免了用同一个抖动阈值同时干两件事。

**能否用 21 个关键点实现**
✅ 全部可以。MediaPipe 的 `handedness[i][0].score` 就是现成的置信度（对应 `HandConfidence`）；`palmSize` 对应 `HandScale`；"派生量带有效性标志"是纯软件约定。⚠️ 唯一差异：MediaPipe **没有逐关键点置信度**（Tasks API 的 `landmarks` 只有 x/y/z），所以"逐手指置信度"只能用**几何自洽性检查**近似（见 3.6）。

---

#### 1.2.3 Ultraleap / Leap Motion —— 稳定化位置、掌心法向、捏合距离、手尺寸

**来源**
- Ultraleap 文档 `struct LEAP_PALM`：<https://docs.ultraleap.com/api-reference/tracking-api/struct/struct_l_e_a_p___p_a_l_m.html>
- Ultraleap Unity API `Leap.Hand`：<https://docs.ultraleap.com/api-reference/unity-api/class/class_leap_1_1_hand.html>

**做法**
1. **同时输出原始位置与稳定化位置**：`position` 与 `stabilized_position`。文档原文：*"Smoothing and stabilization is performed in order to make this value more suitable for interaction with 2D content. The stabilized position lags behind the palm position by a variable amount, depending primarily on the speed of movement."* —— 这就是 **1€ Filter 的工业级表述：滞后量随速度变化**。
2. **显式提供掌心法向 `normal` 与指向 `direction`**，并直接给出用途建议：*"You can use the palm normal vector to compute the roll angle of the palm with respect to the horizontal plane."*、*"You can use the palm direction vector to compute the pitch and yaw angles of the palm."*
3. **显式提供 `pinchDistance` 与 `pinchStrength`（0–1）**，且 `pinchDistance` 的定义是 *"the shortest distance between the last 2 phalanges of the thumb and those of the index finger"* —— 注意它用的是**指节段之间的最短距离**而非仅指尖距离，抗遮挡更好。
4. **显式提供 `palmWidth`（手掌宽度估计）与 `HandScale`（相对默认手模型的尺寸比）**，并建议 *"use this value to scale... at runtime"* —— 手尺寸归一化的官方依据。
5. **显式提供 `confidence`（0–1）与 `timeVisible`（手已可见时长，秒）** —— `timeVisible` 正是"重获冷静期"的现成量。

**为什么有效**
- `stabilized_position` 承认了"抖动 vs 延迟"不可兼得，并选择**按速度自适应**，而不是固定滤波强度。这直接对应本项目"转向既不能抖、也不能迟钝"。
- `palmWidth`/`HandScale` 承认了**不同用户手大小不同**，因此所有距离判定都必须归一化。

**能否用 21 个关键点实现**
✅ 全部可以。`palmWidth` ≈ `dist(landmark[5], landmark[17])`；`palm normal` = `(lm[5]-lm[0]) × (lm[17]-lm[0])` 的归一化结果（可用 x/y/z，但 z 精度低，见 6）；`pinchDistance` 可用 `dist(lm[4], lm[8])` 近似；`timeVisible` 由输入层自己计时。⚠️ `stabilized_position` 需要自己实现 1€（见 3.5）。

---

### 1.3 桌面 / 摄像头手势

#### 1.3.1 MediaPipe 官方：Hand Landmarker 的运行模式与阈值语义

**来源**
- Google AI Edge · Hand Landmarker：<https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker>

**做法（与本项目直接相关的三点）**
1. **Web 上的推荐模式**：官方文档写明 *"On Web, live camera loops pair runningMode: 'VIDEO' with requestAnimationFrame"*，并说明 Web 任务是同步的、**只检查最新一帧（skipping intermediate frames when busy）**。→ 官方本身就承认"推理频率低于渲染频率"是常态，**上层必须自己处理"没有新关键点"的那些帧**。这正是本项目节流场景的官方背书。
2. **三个置信度阈值的真实语义**（很多实现误读了）：
   - `minHandDetectionConfidence`（默认 0.5）：手掌检测成功的最低分数。
   - `minHandPresenceConfidence`（默认 0.5）：**在 VIDEO/LIVE_STREAM 模式下，低于此阈值会重新触发手掌检测**（否则走轻量追踪）。
   - `minTrackingConfidence`（默认 0.5）：**这是相邻帧边界框的 IoU 阈值**，不是"置信度"。IoU 低于它就认为追踪失败、回到检测。
   → 本项目注释里把第三个写成"追踪置信度"是**术语误读**，调参时不要按"置信度"去理解它。
3. **handedness 的镜像陷阱**：官方 Note 原文：*"Left and Right handedness correspond to the subject's hands, not the viewer. Passing a horizontally mirrored image will invert these outputs."* → 本项目 `<video>` 用 CSS `scaleX(-1)` 做显示镜像，但传给 `detectForVideo()` 的是**未镜像的原始帧**，因此 handedness 是"被试的手"，语义正确。但这也意味着**任何时候如果改成传镜像帧，handedness 会整体反转**——这是一个隐式耦合，规格中必须写死。

**为什么有效**：理解阈值真实语义，避免"调错参数"（例如把 IoU 阈值当置信度调高，会导致快速运动时追踪频繁失败回到检测，反而更卡）。

**能否用 21 关键点实现**：✅ 本项目已正确接入。

---

#### 1.3.2 开源实践：捏合双门限 + 帧去抖 + 冷却

**来源（可验证的开源实现）**
- `GestureHud/tracker.py`（MediaPipe + OneEuroFilter + 捏合状态机）：<https://www.githubclone.com/Sid-V5/GestureHud/blob/main/tracker.py>
- `AirWrite Studio/gesture_detector.py`（尺度不变阈值 + 滞回 + 帧去抖）：<https://huggingface.co/spaces/Priyajit0202/AWS-demo/blob/main/tracking/gesture_detector.py>

**做法**
1. **捏合用"归一化到手掌尺寸的比值"**，而不是像素距离。`GestureHud` 的实际参数：
   - `PINCH_ENTER = 0.28`、`PINCH_EXIT = 0.50`（作用在**已滤波**的距离比值上）
   - `DEBOUNCE = 4`（连续 4 帧满足才触发）
   - `COOLDOWN = 0.45` 秒（两次点击之间的最小间隔）
   - `Z_WEIGHT = 0.5`（3D 距离中 z 轴降权，因为 z 精度低）
2. **距离与光标用不同强度的 1€ 滤波**：光标 `OneEuroFilter(1.5, 0.01)`，捏合距离 `OneEuroFilter(0.5, 0.003)` —— 作者注释写明 *"Pinch distance smoothing — aggressive to suppress jitter"*。→ **滤波强度按通道的"抖动敏感度"分别设置**，不是全局一个值。
3. **检测置信度高于默认**：`min_detection_confidence=0.7`、`min_tracking_confidence=0.6`（MediaPipe 默认 0.5/0.5）。
4. `AirWrite` 用显式的 `HysteresisThreshold(activate, deactivate)` 类，注释写 *"Prevents flickering when a measured value hovers near a threshold. Uses separate activate/deactivate thresholds with a dead zone."*，并对每个手势定义 `GESTURE_STABILITY_FRAMES`、`PEN_EXIT_FRAMES` 等**进出不同**的稳定帧数。

**为什么有效**
- 双门限把"阈值附近的抖动"从"状态翻转"降级为"什么都不发生"，这是**用一段死区换掉一串误触**，成本为零。
- 进出门限不对称（0.28 进 / 0.50 出）符合物理直觉：捏合是"扣扳机"，松开需要更大行程，避免手指微颤导致反复通断。
- 冷却时间解决"一次意图被识别成多次指令"。

**能否用 21 关键点实现**：✅ 全部可以，且本项目当前**完全没有**这一层（见 2.3）。

---

### 1.4 学术与工效学结论

#### 1.4.1 1€ Filter —— 抖动/延迟的自适应权衡

**来源**
- Casiez, Roussel, Vogel. *1€ Filter: A Simple Speed-based Low-pass Filter for Noisy Input in Interactive Systems.* CHI'12, pp.2527–2530. DOI `10.1145/2207676.2208639`。全文：<https://direction.bordeaux.inria.fr/~roussel/publications/2012-CHI-one-euro-filter.pdf>
- 作者实现页（含官方 TypeScript/JavaScript 版本）：<https://gery.casiez.net/1euro>

**做法**
一阶低通滤波，但**截止频率随速度变化**：低速时用低截止频率压抖动（容忍延迟），高速时提高截止频率压延迟（容忍抖动）。
论文原文的直觉解释：*"people are very sensitive to jitter and not latency when moving slowly, but as movement speed increases, people become very sensitive to latency and not jitter."*

算法（几行即可实现）：
```
// 输入: 观测值 x, 时间戳 t (秒)
dt      = t - t_prev
dx      = (x - x_prev) / dt
dx_hat  = lowpass(dx, alpha(d_cutoff, dt))        // 先平滑速度
cutoff  = min_cutoff + beta * |dx_hat|            // 截止频率随速度升高
x_hat   = lowpass(x, alpha(cutoff, dt))
alpha(fc, dt) = 1 / (1 + tau/dt),  tau = 1/(2*pi*fc)
```

**官方调参流程（作者原文）**
1. 先令 `beta = 0`、`min_cutoff = 1 Hz`（中间值）。
2. 让身体部位**静止或极慢移动**，调 `min_cutoff`：*"decreasing fcmin reduces jitter but increases lag, fcmin must be > 0"*。
3. 再**快速来回移动**，调 `beta`：*"if high speed lag is a problem, increase beta; if slow speed jitter is a problem, decrease fcmin"*。
4. `beta` 的量级取决于数据单位，*"do not hesitate to start with values like 0.001 or 0.0001"*，按 10 倍增减找量级。

**为什么有效**：论文的核心贡献是在**同等抖动抑制量下延迟更低**（*"can reduce that same amount of jitter with less lag"*），且只有两个可理解的参数。对本项目：转向既不能抖（会画出锯齿轨迹）也不能迟钝（会转不动）。

**能否用 21 关键点实现**：✅ 但**不要**对 21×3=63 个分量全量滤波（成本高且无必要）。只对**派生标量**（转向角、捏合距离、手指伸展比）各挂一个滤波器，共 3–6 个。⚠️ **必须传真实时间戳**：推理被节流后 dt 在 33–66ms 间跳变，固定帧率假设会让滤波失效。

---

#### 1.4.2 Gorilla Arm（大猩猩臂）—— 疲劳的量化证据

**来源**
- Hansberger, Peng, Mathis, et al. *Dispelling the Gorilla Arm Syndrome: The Viability of Prolonged Gesture Interactions.* HCI International 2017, LNCS. DOI `10.1007/978-3-319-57987-0_41`：<https://www.researchgate.net/publication/317174614>

**做法与结论**
- 16 名被试，每种输入方式 30 分钟，重复测量设计，比较三种条件：(1) 键盘、(2) 空中手势（mid-air）、(3) **支撑手势（supported gestures，手臂有支撑）**。
- 结论：*"The newly designed supported gestures required significantly less physical and perceived effort than the mid-air gestures and required similar exertion as the keyboard condition."*
- 关键设计洞察：新手势词汇表是 *"based on the natural use of hands during communication"* —— 即**从人自然的手部姿势出发设计手势，而不是从"哪个姿势好识别"出发**。

**为什么有效（对本项目）**：这直接支持"降低饱和角""允许手低放""用捏合替代需要维持的姿势"这些改动。同时它也给出了**边界**：30 分钟连续使用才显著，本项目是 90 秒一局 —— 所以疲劳是**中等优先级**，不应挤占正确性修复（见 5）。

**能否用 21 关键点实现**：✅ 属于设计层决策，不需要额外关键点。

---

#### 1.4.3 离散手势 vs 连续量映射

**来源**
- 综合：1.4.1（连续信号滤波）、1.2.2（Meta 同时给布尔与连续捏合强度）、1.2.3（Ultraleap 同时给 `position` 与 `stabilized_position`、`pinchDistance` 与 `pinchStrength`）、1.2.1（Apple 用"捏合+甩腕"这类连续运动做高频操作）。

**做法**：行业的一致做法是**按语义分流**：
- **连续量**（位置、角度、距离、开合度）→ 连续控制（移动、转向、瞄准、油门）。
- **离散手势**（捏合、握拳）→ 模式切换与确认（选择、跳跃、换色）。
- 二者**不混用同一个判定**。Meta 的 API 设计最能说明问题：布尔给离散事件，连续强度给模拟反馈，且明说二者不可互相推导。

**为什么有效**
- 离散手势做连续控制时，会出现"要么 0 要么 1"的量化台阶，玩家必须**维持一个姿势**才能维持一个状态 → 疲劳 + 抖动双重惩罚。
- 连续量做离散决策时，阈值附近的抖动会反复触发 → 需要滞回与去抖（回到 T2）。

**能否用 21 关键点实现**：✅ 本项目转向已是连续量（`palmRoll`），但 `move` 是纯 0/1 且由一个 4 指全伸的脆弱 AND 判定驱动 —— 这是最该改成连续量的地方（见 3.2）。

---

#### 1.4.4 误触与疲劳的工程量化参考

**来源**：综合 1.2.1 / 1.2.2 / 1.4.2 与手势交互工程实践（可作为验收目标，不作为学术引用）：

| 指标 | 业界常用目标 | 本项目现状 |
| --- | --- | --- |
| 首次成功率（First-try success） | > 95% | 未测量 |
| 误触发率（False trigger rate） | < 2% | 未测量，**预期远高于此**（见 2.3） |
| 触发延迟（意图到生效） | < 150 ms | 抖动场景下不可控 |
| 阈值标定样本 | ≥ 8 名不同手型 | **0 人**（阈值由开发者自定） |
| 姿势疲劳 | 手可低放/有支撑 | 需举至摄像头视野中央 |

> ⚠️ 上表"业界常用目标"来自公开的 XR 交互设计经验总结，**不是同行评审数据**，只用于设定验收门槛，不用于论证。

---

### 1.5 调研对本项目的四条核心启示

1. **捏合是行业标准答案**。Apple、Meta、Ultraleap 三方独立收敛到"拇指+食指捏合 = 确认/持续触发"，因为它有物理终点、幅度小、可盲操作、可与张开手掌共存。本项目"食指指天 = 喷射"是**逆行业共识**的选择，且它与"张开手掌 = 移动"互斥（见 2.1）。
2. **去抖不是可选项，是基础设施**。所有成熟实现都有滞回 + 最小持续时间 + 冷却。本项目**一层都没有**。
3. **置信度必须做门限**。Meta 官方明文要求"仅在可见且高置信时使用手部姿势数据"。本项目把置信度只用于 HUD 进度条（`HUD.ts:107`）。
4. **"没有新关键点"是常态，必须正面处理**。MediaPipe 官方文档本身就承认 Web 上是"只检查最新帧"。本项目在节流后会暴露一个**严重的边沿重复消费 bug**（见 2.2）。

---

## 2. 现状问题诊断

> 诊断基于实际代码与数值复现。标注「已数值复现」的条目可用 `node -e` 直接验证。

### 2.1 【S0 · 阻断级】单手无法"边走边喷"——移动与喷射互斥

**位置**：`src/input/GestureMapper.ts:42`（`move`）与 `:51`（`firing`）；`src/input/gestureClassifier.ts:37`（`open` 判定）

**机制**
- `move = primaryGesture === 'open' ? 1 : 0`，而 `open` 要求**食指、中指、无名指、小指四指全部伸展**。
- `firing = gestures.some(g => g === 'point')`，而 `point` 要求**食指伸展 + 中指、无名指、小指全部弯曲**。
- 两者在同一只手上**逻辑互斥**（不可能同时成立）。

**后果**
- 单手玩家（绝大多数首次使用者、以及 `docs/GAME_DESIGN.md` 第 5 节教程所引导的用法）**必须停止移动才能喷射**。而"移动走位 → 喷射涂色"是核心循环（`GAME_DESIGN.md` 2.1）。
- 双手玩家可以绕过（右手 open 走位 + 左手 point 喷射），但这**直接违反 Apple HIG 的明文建议**：*"People may not always have both hands available"*、*"Avoid custom gestures that require using a specific hand."*
- 更糟：教程第 1 步教"张开手掌前进"、第 2 步教"食指指天喷射"，**玩家照做会发现自己一喷就停**——这是最直接的"不方便"来源。

**严重度**：S0。这是本次调研要解决的首要问题。

---

### 2.2 【已修复 · 工程侧】边沿标志重复消费 —— 记录以防回归

**位置**：`src/input/HandGestureInput.ts:373-374`（锁存）、`:404-407`（一次性消费）

**原问题（初版诊断）**：`poll()` 在无新关键点时原样返回缓存帧 `lastFrame`，其中 `switchColor: true` 会被后续每个渲染帧重复消费。`Game.ts:256` 对 `switchColor` 无守卫 → 一次剪刀手换 N 格颜色，N = 渲染帧率 / 推理帧率。

**现状：已由工程负责人在性能优化中修复。** 当前实现：
```ts
// Worker 结果到达时（异步，可能在两次 poll() 之间连续到达）
this.latchedJump   ||= mapped.jump;
this.latchedSwitch ||= mapped.switchColor;

// poll() 中：消费后立即清除
output.jump        = this.latchedJump;
output.switchColor = this.latchedSwitch;
this.latchedJump   = false;
this.latchedSwitch = false;
```
这正是 3.1 建议的「pending 布尔 + 消费即清除」模式，且额外解决了 Worker 异步场景下**边沿可能丢失**的问题（`||=` 累加）。**实现正确，本文档不再要求改动。**

**仍需补充的两点（非 bug，是契约与验证）**

1. **契约未写明**。`src/core/types.ts` 的 `jump` / `switchColor` 注释仍是「上升沿触发」，**没有写"至多被一次 `poll()` 观察到"这条保证**。当前 `HandGestureInput` 与 `KeyboardInput` 都满足该保证，但这是**实现约定而非契约**——未来新增输入源（手柄、XR）时极易重犯。→ 见 3.1 第 3 条（只补注释，不改逻辑）。

2. **缺少回归测试**。这是一个"节流越狠越严重"的 bug，且已发生过一次。→ 见 8.1 的 mock 测试项。

**严重度**：已降为 **无（已修复）**。保留本节作为回归记录。

---

### 2.3 【S0 · 阻断级】转向在"掌心朝向摄像头"时饱和并符号乱翻

**位置**：`src/input/gestureClassifier.ts:54-63`（`palmRoll`）

**机制**
```ts
let roll = Math.atan2(b.y - a.y, b.x - a.x);   // a = indexMCP(5), b = pinkyMCP(17)
if (roll > Math.PI) roll -= Math.PI * 2;        // ← 死代码
if (roll < -Math.PI) roll += Math.PI * 2;       // ← 死代码
```
`Math.atan2` 的返回值**天然落在 `[-π, π]`**，这两行归一化永远不会执行。

**数值复现**（右手，掌心朝向摄像头，手指向上 —— 这是"张开手掌"最自然的姿势）

掌宽向量 `indexMCP → pinkyMCP` 在掌心朝镜头时指向图像 **-x** 方向，因此角度落在 **±π 附近**，正好压在 `atan2` 的分支割线上：

| 掌宽向量 dy 抖动 | roll | turn（`/0.62` 后 clamp） |
| --- | --- | --- |
| -0.020 | -2.976 | **-1.00** |
| -0.005 | -3.100 | **-1.00** |
| +0.005 | +3.100 | **+1.00** |
| +0.020 | +2.976 | **+1.00** |

**两种手掌朝向的对照（右手）**

| 姿态 | 中立 roll | 中立 turn | 结论 |
| --- | --- | --- | --- |
| 手背朝镜头 | 0.000 | 0.00 | ✅ 正常工作 |
| 掌心朝镜头 | ±3.142 | **±1.00** | ❌ 满舵 + 抖动时左右乱翻 |

左手镜像对称（掌心朝镜头正常，手背朝镜头坏）。

**后果**
- 玩家只要**把手掌朝向摄像头**（"张开手掌"最本能的姿势，也是向屏幕"展示手掌"的姿势），转向就**恒定满舵**，且在 ±π 附近因亚像素抖动而**左右乱翻**。
- 这与 2.1 叠加：玩家用 open 手势想往前走，结果角色原地打转。
- `docs/GESTURE_MAP.md` 第 4 节声称"用食指根部→小指根部的向量，比用指尖更稳定"——**向量选对了，但角度的周期处理漏了**。

**严重度**：S0。转向是核心操控，且是**概率性发作**（取决于玩家手掌朝向），最难被开发者自查发现。

---

### 2.4 【S1 · 严重】没有任何去抖 / 滞回 / 冷却 —— 手势过渡态会误触

**位置**：`src/input/gestureClassifier.ts:28-48`（`classifyGesture` 为**纯函数、无状态、逐帧瞬时判定**）；`src/input/GestureMapper.ts:37-59`

**机制**：手势判定是**无记忆**的。每一帧独立分类，`GestureMapper` 直接把瞬时结果变成输入。

**已识别的误触路径**（判定顺序见 `classifyGesture`：`open` → `fist`/`thumbUp` → `rock` → `point` → `victory`）

| 过渡路径 | 中间态 | 误触后果 |
| --- | --- | --- |
| `open` → `point`（收三指准备喷射） | 若中指、无名指先弯，剩 **拇指+食指+小指伸展** → 命中 `rock` | **误放特殊技**，清空全部充能（`Game.ts:300-302`，`charge = 0`）——这是最严重的误触，因为特殊技是"翻盘手段" |
| `open` → `point` | 若无名指、小指先弯，剩 食指+中指 → 命中 `victory` | 误换色（上升沿，1 帧即触发） |
| `point` → `open`（喷完张开） | 同上反向 | 再次误换色 |
| 任意手势 → `fist`（握拳刹车） | 拇指判定 1.06 单门限，抖动即翻转 | 误跳跃（`thumbUp` 是上升沿，1 帧即触发） |
| 手从画面外回来 | 首帧分类不稳定 | 误跳跃 / 误换色 / 误放特殊技 |

**为什么 1 帧就能触发**：`GestureMapper.ts:56-57` 的上升沿是 `jumpNow && !prevJump`，**没有任何最小持续时间要求**。1 帧 = 33ms（30Hz 推理）就足以触发。

**严重度**：S1（其中"误放特殊技"单独可评为 S0，因为它销毁的是不可再生的资源）。

---

### 2.5 【S1 · 严重】置信度只做显示，不做门限

**位置**：`src/input/GestureMapper.ts:61`（`confidence` 计算）、`:62`（写入 frame）；`src/ui/HUD.ts:107`（仅用于进度条宽度）

**机制**：`confidence` 是所有手的 `handedness.score` 平均值，**计算出来只写进 `InputFrame`，唯一消费者是 HUD 的进度条**。`GestureMapper.map()` 中**没有任何一处**用它做判断。

**后果**
- 追踪质量差的帧（弱光、手部边缘、快速运动模糊）产生的**垃圾关键点会直接变成垃圾输入**：乱转向、乱触发。
- 直接违反 Meta 官方要求：*"We recommend only using hand pose data for rendering and interaction when the hand is visible and confidence is high."*
- HUD 的"置信度条"给玩家一个**虚假的安全感**。

**严重度**：S1。

---

### 2.6 【S1 · 严重】追踪丢失时瞬间归零，无宽限期

**位置**：`src/input/GestureMapper.ts:31-35`（`hands.length === 0` → 立即返回全零帧）

**机制**：任何一帧检测不到手（遮挡、运动模糊、手出画、单帧抖动），`move` 立刻归 0、`firing` 立刻断开、`turn` 立刻归 0。

**后果**
- 玩家持续喷射时，**单帧丢失就断喷**，`Game.ts:169` 的回墨判断 `!input.firing` 也会跟着翻转 → 画面上表现为喷射断续。
- 玩家持续前进时，**单帧丢失就急停**（`Game.ts:247` 用 `friction: 12` 减速，体感是"顿一下"）。
- 对比行业做法：Ultraleap 用 `timeVisible` / 新 hand ID，Meta 用 `IsTracked` + `HandConfidence`，**都承认"丢失"是需要时间维度处理的状态，而不是一个瞬时布尔**。

**严重度**：S1。

---

### 2.7 【S2 · 中等】`move` 是脆弱的四指 AND，判定过严且是二值的

**位置**：`src/input/gestureClassifier.ts:37`（`open`）、`GestureMapper.ts:42`

**机制**：`open` 要求四指**全部**伸展。任一手指（尤其小指）略微弯曲 → 落到 `unknown` → `move = 0` 且 `turn = 0`。

**后果**
- **放松的手不算 open**：人自然放松时小指、无名指常略微弯曲。玩家"我觉得我张开了"但角色不动。
- **转向也被连带禁用**：`GestureMapper.ts:44` 的 `if (primaryGesture === 'open')` 意味着**手势不完美时转向完全失效**。
- **二值速度**：`move` 只有 0 或 1，`Game.ts:245` 的 `targetSpeed = input.move * PLAYER.speed` 退化成开关。键盘有 `-0.55` 后退档位，手势**没有任何后退/慢速档**。

**严重度**：S2。

---

### 2.8 【S2 · 中等】转向死区是硬切，且饱和角偏大

**位置**：`src/input/GestureMapper.ts:46-48`

**机制**
```ts
turn = clamp(roll / 0.62, -1, 1);
if (Math.abs(turn) < 0.12) turn = 0;      // 硬切，不是平滑死区
```
- **硬切**：`|turn|` 从 0.11 → 0.13 时，输出从 0 跳到 0.13，`Game.ts:242` 的 `yaw += turn * 2.6 * dt` 会产生一个可感知的角速度突变。
- **饱和角 0.62 rad ≈ 35.5°**：要打满舵需要手腕倾斜 35°。这在 90 秒一局里反复做，是明显的腕部负担（对应 1.4.2 疲劳结论）。
- **线性响应**：小角度与满舵的灵敏度相同，微调方向时偏"贼"。

**严重度**：S2。

---

### 2.9 【S2 · 中等】节流下转向/喷射是阶梯式的，无插值

**位置**：`src/input/HandGestureInput.ts:194`（缓存帧零阶保持）

**机制**：无新关键点时返回**完全相同**的 `turn` / `firing`。60fps 渲染 + 15Hz 推理 = 每 4 个渲染帧更新一次。

**后果**
- `turn` 呈 4 帧一变的**阶梯**，`yaw` 积分出锯齿状转向轨迹。
- 叠加 2.8 的硬切死区，阶梯跳变更明显。
- **这不是"稍微不流畅"，而是操控精度问题**：玩家在两次推理之间无法修正方向。
- 官方背书：MediaPipe 文档本身就写明 Web 上是"只检查最新一帧"，**上层必须自己处理中间帧**。

**严重度**：S2（节流落地后会升为 S1）。

---

### 2.10 【S3 · 轻微】`handedness` 无时序稳定性，主手可能帧间翻转

**位置**：`src/input/GestureMapper.ts:38`（`findIndex(h => h.handedness === 'Right')`）

**机制**：主手每帧按 handedness 标签重新选。若某帧 handedness 误判（手旋转、弱光、双手靠近时常见），主手会在两只手之间跳变 → `turn` 符号翻转、`move` 归零。

**严重度**：S3（双手场景下 S2）。

---

### 2.11 【S3 · 轻微】术语误读与文档漂移

- `docs/GESTURE_MAP.md:94` 与 `HandGestureInput.ts:163` 把 `minTrackingConfidence` 称作"追踪置信度"，官方定义是**相邻帧边界框 IoU 阈值**。调参时按"置信度"理解会调错方向。
- `docs/GESTURE_MAP.md:93` 与 `HandGestureInput.ts:161` 的 `minHandDetectionConfidence` 写 0.55，而 `handLandmarker.worker.ts:59` 也是 0.55 —— 两处一致 ✅，但**没有任何地方解释为什么高于默认 0.5**。
- `src/core/types.ts:18` 注释写 `move` 是 `0..1`，但 `KeyboardInput.ts:56` 实际产出 `-0.55`。**契约注释与实现不符**。

**严重度**：S3（但会误导后续开发）。

---

### 2.12 问题总表

| 编号 | 问题 | 严重度 | 节流后是否恶化 | 修复方案 |
| --- | --- | --- | --- | --- |
| 2.1 | 移动与喷射互斥，单手无法边走边喷 | **S0** | 否 | 3.2 |
| 2.2 | 边沿标志重复消费，换色连跳 | ✅ **已修复**（工程侧） | — | 3.1（仅补契约注释 + 回归测试） |
| 2.3 | 掌心朝镜头时转向饱和 + 符号乱翻 | **S0** | 否 | 3.3 |
| 2.4 | 无去抖/滞回/冷却，过渡态误触（误放特殊技） | **S1** | **是（帧数语义改变）** | 3.4 |
| 2.5 | 置信度不做门限 | **S1** | 否 | 3.6 |
| 2.6 | 丢失瞬间归零，无宽限 | **S1** | 是 | 3.6 |
| 2.7 | `move` 四指 AND 过严 + 二值 | S2 | 否 | 3.2 |
| 2.8 | 死区硬切 + 饱和角过大 | S2 | 否 | 3.3 |
| 2.9 | 阶梯式转向，无插值 | **S1**（节流已落地，8.3–60Hz） | **是** | 3.7 |
| 2.10 | handedness 无时序稳定 | S3 | 否 | 3.6 |
| 2.11 | 术语误读 / 契约注释漂移 | S3 | 否 | 3.8 |

> **节流已落地的影响**：`minIntervalMs ∈ [16, 120] ms`（`HandGestureInput.ts:20-22`）。最坏情况 **120ms 一次推理 = 8.3Hz**，比本文档初版假设的 15Hz 更低。因此：
> - 2.9（阶梯式转向）从 S2 **升为 S1**——最坏情况每 7 个渲染帧才更新一次转向。
> - 3.4 的去抖时序必须按 8.3Hz 校验（见 3.4 与 Q6）。
> - 3.7 的插值从"建议"变为"必需"。

---

## 3. 改进方案规格

### 3.1 【P0 → 降级为"补注释 + 补测试"】边沿事件一次性消费

**目标体验**：比一次剪刀手，角色**精确换一格颜色**，无论机器快慢、推理是否被节流。

**具体规则**
1. `InputSource.poll()` 的契约语义收紧为：**`jump` 与 `switchColor` 在同一次输入事件中至多只被一个 `poll()` 调用观察到 `true`**。
2. 手势输入源内部维护 `pendingJump` / `pendingSwap` 两个标志：
   - 状态机确认一次上升沿时，**置位** pending（而不是直接写进输出帧）。
   - `poll()` 构造输出帧时：若 pending 置位 → 输出 `true` 并**立即清除**；否则输出 `false`。
   - 无新关键点的帧：pending 已被清除 → 输出 `false`，**绝不重放**。
3. **保底防御**（防止任何输入源违反契约）：`Game.updatePlayer` 对 `switchColor` 加"每帧至多一次"的守卫，或更好——在 `runFrame`（`main.ts:207`）层面保证每帧只调用一次 `game.update`（当前已满足），并在 `InputFrame` 上加单调 `seq`（见第 4 节）便于断言。

**用到哪些关键点**：无（纯逻辑）。

**节流下的表现**：`pendingJump`/`pendingSwap` 的生命周期**与推理帧率无关**。8.3Hz 推理下，一次换色手势仍然精确换 1 格。✅

> **现状：工程侧已实现该模式**（`latchedJump`/`latchedSwitch`，`HandGestureInput.ts:373-374, 404-407`），且用 `||=` 额外解决了 Worker 异步下"边沿丢失"的问题。**本节剩余价值 = 补契约注释 + 回归测试。**

**对 `InputFrame` 契约的影响**：**字段不变**。这是**语义收紧**（现有字段的保证变强），需要更新 `src/core/types.ts` 的注释。`KeyboardInput` 天然满足（每帧重建 frame）。⚠️ 需在 `types.ts` 写明，否则未来新增输入源会重犯。

**风险与退化**
- 风险：若 `poll()` 在某些帧未被调用（异常路径），pending 会**堆积**。→ 规定：pending 是**布尔而非计数器**，最多丢失一次事件，不重复。
- 退化：玩家在推理间隔内做两次换色手势，第二次可能被合并。15Hz 下两次手势需间隔 > 66ms，实际人手做不到更快 → 可接受。

---

### 3.2 【P0】移动/喷射解耦 —— 捏合替代"食指指天"

**目标体验**：**一只手就能边走边喷**。手保持一个放松的张开姿势，用拇指和食指轻轻一捏就开始喷射，松开即停。全程不需要换姿势、不需要举臂。

**手势词汇表（修订后）**

| 动作 | 手势 | 判定量 | 类型 |
| --- | --- | --- | --- |
| 前进 | **中指、无名指、小指伸展**（三指，不含食指） | 三指伸展比 | 持续 |
| 刹车 | 握拳（四指全弯） | 四指弯曲 | 持续 |
| 转向 | 掌宽滚转角（修正版，见 3.3） | 连续角 | 连续 |
| **喷射** | **拇指+食指捏合** | 归一化距离 `d` | 持续 |
| 跳跃 | 竖拇指（保留，见下） | 拇指伸展比 | 边沿 |
| 换色 | 剪刀手（保留） | 食指+中指 | 边沿 |
| 特殊技 | 摇滚手势（保留） | 拇指+食指+小指 | 边沿+冷却 |

> **兼容**：`point`（食指指天）**保留为喷射的别名**，不删除。理由：已有教程文案与玩家肌肉记忆；删掉会造成"我明明比了食指却没反应"。但 `point` 时三指弯曲 → `move = 0`，这与现状一致，不算回退。

**具体判定规则与数值**

1. **手掌参考尺寸**（归一化基准，对应 Ultraleap `palmWidth`）
   ```
   palmSize = dist(lm[0], lm[9])          // 腕 → 中指根
   palmSize = max(palmSize, 0.02)          // 防除零（手太远/关键点退化）
   ```

2. **手指伸展比**（沿用现有度量，加双门限）
   ```
   r_f = dist(lm[tip], lm[0]) / dist(lm[pip], lm[0])
   ```
   | 手指 | tip | pip | 进入伸展 | 退出伸展 |
   | --- | --- | --- | --- | --- |
   | 食指 | 8 | 6 | `r > 1.22` | `r < 1.05` |
   | 中指 | 12 | 10 | `r > 1.22` | `r < 1.05` |
   | 无名指 | 16 | 14 | `r > 1.22` | `r < 1.05` |
   | 小指 | 20 | 18 | `r > 1.22` | `r < 1.05` |

   当前实现是单门限 `1.12`（`gestureClassifier.ts:14`）。改为**进入 1.22 / 退出 1.05**，滞回带宽度 0.17。滞回带内的取值**保持上一帧状态**。

3. **拇指伸展比**
   ```
   r_t = dist(lm[4], lm[17]) / dist(lm[3], lm[17])
   ```
   当前单门限 `1.06`（`gestureClassifier.ts:19`）——**这是全项目最脆弱的判定**（6% 裕度）。改为 **进入 1.18 / 退出 1.02**。

4. **捏合距离（喷射）**
   ```
   d = dist3(lm[4], lm[8]) / palmSize
   ```
   其中 `dist3` 为带 z 降权的三维距离（对应 `GestureHud` 的 `Z_WEIGHT = 0.5`）：
   ```
   dist3(a,b) = sqrt((a.x-b.x)² + (a.y-b.y)² + (0.5·(a.z-b.z))²)
   ```
   双门限（参考 `GestureHud` 的 `PINCH_ENTER = 0.28 / PINCH_EXIT = 0.50`，本项目取略保守值）：

   | 状态 | 条件 |
   | --- | --- |
   | 进入捏合（开始喷射） | `d < 0.32` |
   | 退出捏合（停止喷射） | `d > 0.50` |
   | 滞回带 `0.32 ≤ d ≤ 0.50` | 保持上一帧状态 |

   ⚠️ `d` 必须先经 1€ 滤波（见 3.5），参数 `mincutoff = 2.0 Hz, beta = 0.05`。

5. **移动判定**
   ```
   move = 1  if (中指伸展 && 无名指伸展 && 小指伸展)   // 三指 AND，食指自由
   move = 0  if (握拳：四指全部弯曲)
   ```
   **食指不参与移动判定** —— 这是解耦的关键：捏合时食指弯曲，但中/无名/小指仍伸展 → `move` 保持 1。

   **连续化（P2 可选，见 3.9）**：把三指伸展比映射为 `move ∈ [0,1]`，让"手半张开 = 慢走"。

**用到哪些关键点**：`0, 3, 4, 6, 8, 9, 10, 12, 14, 16, 17, 18, 20`（13 个）。

**节流下的表现**
- 捏合是**持续状态**（`firing: boolean`），零阶保持在节流下是**正确的**（喷射本来就该保持）。15Hz 推理下，喷射通断的延迟约 66ms，可接受。
- 滞回带 + 最小持续时间（见 3.4）**必须用毫秒而非帧数**，否则 15Hz 下"3 帧"从 100ms 变成 200ms，手感会变肉。
- 无插值需求（布尔量）。

**对 `InputFrame` 契约的影响**
- `firing` 字段**语义不变**（持续按住）。
- `GestureKind` 需**新增成员 `'pinch'`**（用于 HUD 展示与调试）。这是 union 类型的**追加**，对现有消费者安全：`HUD.ts:101` 已有 `GESTURE_INFO[frame.gesture] ?? GESTURE_INFO.unknown` 兜底 ✅，但需在 `GESTURE_INFO` 表中补一条。
- 可选新增 `pinch: number`（0..1 连续强度），用途见第 4 节。

**风险与退化**
- **风险 1：捏合时 MediaPipe 关键点质量下降**。食指弯曲贴近拇指时，`lm[4]`/`lm[8]` 的定位误差会放大。
  → 缓解：捏合门限用**比值**而非绝对距离；滞回带宽度 0.18 提供充足缓冲；滤波后再判定。
- **风险 2：手朝摄像头倾斜（透视压缩）时 `d` 失真**。手正对镜头伸出时 `lm[4]` 与 `lm[8]` 的 2D 距离塌缩 → 误判捏合。
  → 缓解：`dist3` 引入 z（降权 0.5）部分补偿；额外加**手掌朝向门限**——当 `dist(lm[0], lm[9]) / dist(lm[5], lm[17])` 严重偏离正常范围（手指正对镜头，掌宽向量与腕-指根向量近似平行）时，**冻结捏合判定**并保持上一状态。
- **风险 3：不同手型**。拇指较短的玩家可能 `d` 最小值就到不了 0.32。
  → 缓解：校准流程（3.8）采集个人 `d_min`；未校准时用默认值。**这是"阈值需要 ≥8 名不同手型标定"（1.4.4）的直接对应。**
- **退化条件**：若捏合在实测中误触率 > 5%，回退到"`point` 或 `pinch` 任一成立即喷射"（两者并存），并把 `pinch` 门限收紧到 `0.25 / 0.45`。

---

### 3.3 【P0】转向修复与连续化

**目标体验**：无论掌心还是手背朝向摄像头，**手放正 = 直走，手向右倾 = 右转**，倾约 25° 即可打满舵，小角度可细腻微调。转向在喷射、跳跃时**不中断**。

**具体判定规则与数值**

1. **修复分支割线**（核心修复，已数值验证）
   ```
   raw   = atan2(lm[17].y - lm[5].y, lm[17].x - lm[5].x)
   roll  = wrapHalf(raw)          // 折到 (-π/2, π/2]
   ```
   ```ts
   function wrapHalf(r: number): number {
     while (r >  Math.PI / 2) r -= Math.PI;
     while (r <= -Math.PI / 2) r += Math.PI;
     return r;
   }
   ```
   **为什么有效**：掌宽向量是一条**无向线段**（食指根↔小指根），方向相差 π 是同一个姿态。折半周期后，掌心朝镜头与手背朝镜头的**中立位都是 0**，且同一图像旋转量在两种朝向下给出**相同符号**（已数值验证，见下表）。

   | 倾角 | 手背朝镜头 turn | 掌心朝镜头 turn（修复前） | 掌心朝镜头 turn（修复后） |
   | --- | --- | --- | --- |
   | -35° | +0.99 | ±1.00 乱翻 | **+0.99** |
   | -20° | +0.56 | ±1.00 乱翻 | **+0.56** |
   | 0° | 0.00 | **±1.00 乱翻** | **0.00** |
   | +20° | -0.56 | ±1.00 乱翻 | **-0.56** |
   | +35° | -0.99 | ±1.00 乱翻 | **-0.99** |

2. **删除死代码**：`gestureClassifier.ts:60-61` 的两行归一化（`atan2` 已保证范围）应删除，避免误导。

3. **符号约定 —— 需实测确认**
   修复后 turn 符号与图像旋转方向的关系是确定的（图像顺时针 → turn 变负）。但"**玩家向右倾 = 图像哪个方向旋转**"取决于：① 显示是否镜像（本项目 `style.css:116` 用 `scaleX(-1)` 镜像显示）、② 玩家惯用手、③ 手掌朝向。

   **规格要求**：实施后必须做一次**真人实测**（把手当方向盘向右打，观察角色是否右转），并在两种手掌朝向下各测一次。若反了，**不要用 `handedness` 取反来修**（`gestureClassifier.ts:62` 的现有做法在 `wrapHalf` 之后不再必要且有害），而应：
   - 优先：使用 `turnInvert` 设置（已存在，`HandGestureInput.ts:65`）。
   - 更好：在校准流程（3.8）中**自动判定符号**并持久化。

4. **饱和角降低**（疲劳缓解，对应 1.4.2）
   ```
   SAT = 0.45 rad  (≈ 25.8°)      // 原 0.62 rad ≈ 35.5°
   ```

5. **平滑死区 + 响应曲线**（替代 `GestureMapper.ts:48` 的硬切）
   ```
   u    = roll / SAT
   u    = clamp(u, -1, 1)
   DZ   = 0.14                        // 死区半宽（原 0.12，保留量级）
   a    = max(0, |u| - DZ) / (1 - DZ) // 死区外线性，起点连续
   turn = sign(u) * a^1.3             // 轻微非线性：小角度更细腻
   ```
   性质：`u` 在死区内 → `turn = 0`；越过死区 → **从 0 连续起步**（无跳变）；`a^1.3` 让小角度增益更低（`a = 0.3` 时输出 0.21），满舵仍为 1。

6. **转向不再依赖 `open` 手势**
   ```
   // 原：if (primaryGesture === 'open') { turn = ... }
   // 新：只要主手被追踪且未握拳，就计算 turn
   ```
   掌宽向量用的是 `lm[5]`/`lm[17]`（指根），**不受手指弯曲影响**（这是 `GESTURE_MAP.md:61` 已经识别到的优点），所以喷射/跳跃/换色时转向都应保持可用。**这是"方便"的重要一环**：玩家喷射时仍能微调方向。

**用到哪些关键点**：`5, 17`（仅 2 个）。

**节流下的表现**
- `turn` 是**连续量**，零阶保持会产生阶梯（问题 2.9）。必须配合 3.7 的插值/外推。
- 1€ 滤波（3.5）在**推理帧**上做；渲染帧的插值在 3.7 做。两层分工：滤波负责去抖，插值负责填帧。

**对 `InputFrame` 契约的影响**：**无**。`turn: number` 保持 `-1..1`。

**风险与退化**
- **风险**：`wrapHalf` 在手掌竖起来（手指指向摄像头，掌宽向量接近竖直）时会把 ±90° 附近的值折返，出现"转向反向"。
  → 缓解：`|raw|` 落在 `[π/2 - 0.25, π/2 + 0.25]`（即掌宽向量接近竖直）时判定为**"姿态不可靠"**，按 3.6 的降级策略把 `turn` 衰减到 0 并在 HUD 提示"请把手掌正对摄像头"。
  → 实测中这个姿态本身就不适合操控（手竖起来时其它判定也会退化），可接受。
- **退化**：若真人实测发现 25.8° 太小导致误触满舵，调回 `0.52`（≈30°）。**这是一个需要实测的调参点，不应纸上定稿。**

---

### 3.4 【P0】时间域去抖 / 滞回 / 冷却状态机

**目标体验**：**做一个手势就触发一次，不多不少**。从张开手掌收指到捏合的过程中，不会误放特殊技、不会误换色。手势切换有约 0.1 秒的"确认感"，但不拖沓。

**具体规则**

核心原则：**所有时间量用毫秒，绝不用帧数。** 推理被节流后帧数语义会变，这是"节流下保持手感"的**第一性要求**。

**A. 手指层滞回**：见 3.2 第 2、3 条（双门限，滞回带内保持原状态）。

**B. 手势层提交门限**（进入/退出时长不对称）

> **修订（v1.1）**：节流已落地，最坏 8.3Hz（120ms/帧）。因此**持续型动作不做时间确认，只做 3.2 的双门限滞回**；时间确认只用于离散型动作。

| 手势 | 类型 | 进入确认 `T_enter` | 退出确认 `T_exit` | 冷却 | 依据 |
| --- | --- | --- | --- | --- | --- |
| `open`（移动） | 持续 | **0（仅滞回）** | **0** | — | 低帧率下加时间确认会让移动发肉；误触代价可逆 |
| `fist`（刹车） | 持续 | **0（仅滞回）** | **0** | — | 刹车要快 |
| `pinch`（喷射） | 持续 | **0（仅滞回）** | **0** | — | 喷射是最高频动作，响应优先；双门限 0.32/0.50 已足够防抖 |
| `point`（喷射别名） | 持续 | **0（仅滞回）** | **0** | — | 同上 |
| `thumbUp`（跳跃） | 离散 | 120 ms | 80 ms | **350 ms** | 上升沿 + 冷却，防连跳 |
| `victory`（换色） | 离散 | 150 ms | 80 ms | **400 ms** | 上升沿 + 冷却，防连换 |
| `rock`（特殊技） | 离散 | **250 ms** | 100 ms | **1500 ms** | **最严格**：消耗全部充能，误触代价最高 |

⚠️ 离散动作的 `T_enter` 在 8.3Hz 下意味着"至少 2 帧观测一致"（240ms / 300ms / 500ms）。`rock` 的 250ms 实际会变成 ~500ms。**这是可接受的**：特殊技是"翻盘手段"，玩家会刻意做手势，500ms 确认换来的是"绝不误放"。若实测感觉太慢，把 `rock` 的 `T_enter` 降到 200ms（8.3Hz 下 ~360ms）。

状态机：每个手势维护 `candidate`（当前观测）与 `stableSince`（观测开始时间）。当 `candidate` 连续保持 `T_enter` 毫秒 → 提交为 `committed`。当 `committed` 的手势不再被观测，连续 `T_exit` 毫秒 → 提交为 `none`。**滞回带内（观测与 committed 不一致但未达时长）→ 保持 committed 不变。**

**C. 过渡态保护（防 2.4 的误触）**

问题根源：从 `open` 收指到 `point`/`pinch` 的过程中，手指是**逐根**弯曲的，中间态会命中 `rock` / `victory`。

规则：
1. **多手势竞争时，只有"手指伸展集合变化速率"低于阈值才允许提交新离散手势。** 实现上更简单的等价做法：离散手势（跳跃/换色/特殊技）要求 `T_enter` 内**每一帧**观测都一致（已在 B 中实现），且**额外的"手部运动门限"**——在 `T_enter` 窗口内，掌宽向量的角度变化 `|Δroll|` 必须 < 0.20 rad 且 `palmSize` 变化 < 15%。**手指正在快速收拢时，不提交任何离散手势。**
2. **`rock` 特殊技额外要求"四指中至少两指在进入前处于伸展态"**，即必须从张开状态出发、明确比出摇滚手势，而不是收指过程中的残留态。

**D. 全局冷却**：任意两个离散动作（跳跃/换色/特殊技）之间至少间隔 200 ms。

**用到哪些关键点**：全部（判定仍基于 21 点，但状态机只用派生标量）。

**节流下的表现**
- 毫秒制时序 → 不同推理频率下**手感一致**。
- ⚠️ **节流已落地，实际范围 `minIntervalMs ∈ [16, 120] ms`（8.3–60Hz）**，`HandGestureInput.ts:20-22`。因此：
  - 判定必须用"**时间戳 + 观测一致性**"，**绝不能用"连续 N 帧"**。实现上：记录观测开始时间戳 `t0`，每次新推理检查 `now - t0 >= T_enter` 且期间观测未变 → 提交。
  - `pinch` 的 `T_enter = 60ms` 在 **8.3Hz（120ms/帧）下无法在单帧内满足**，最坏确认延迟 = 120ms（等下一帧）+ 60ms ≈ **180ms**。这已经接近"喷射发肉"的边界。
  - **建议**：把 `T_enter` 定义为 `min(T_enter_ms, 2 × 当前推理间隔)`，即"时间到了**或**已经连续 2 帧观测一致"——两者取先满足者。这样 8.3Hz 下 `pinch` 在第 2 帧（240ms）才确认，偏慢但可靠；**或者**更实用：把"喷射"这类高频持续动作的 `T_enter` 降到 **0（仅靠 3.2 的双门限滞回，不加时间确认）**，把时间预算全部留给离散动作（跳跃/换色/特殊技）。
  - **推荐做法**：**持续型动作（移动/喷射/刹车）不做时间确认，只做双门限滞回**；**离散型动作（跳跃/换色/特殊技）才做时间确认 + 冷却**。理由：持续型动作误触的代价是"短暂状态变化"（可逆、低代价），离散型动作误触的代价是"消耗资源"（不可逆、高代价）。
- ⚠️ 上升沿在低帧率下更容易"漏掉"：若玩家在 120ms 内完成"竖拇指→放下"，只有 1 帧被采到且未达 `T_enter` → **不触发**。这是**有意的取舍**：宁可漏掉一次急促手势，也不要误触。若实测漏触率 > 10%，把 `thumbUp` 的 `T_enter` 降到 90ms。

**对 `InputFrame` 契约的影响**
- `gesture` 字段语义变为**"已提交（稳定）的手势"**，不再是瞬时分类结果。HUD 展示更准确。
- 建议新增 `gestureRaw`（瞬时观测）供调试与 HUD 提示"识别中…"（见第 4 节）。

**风险与退化**
- 风险：整体输入延迟增加 60–250ms。→ 通过"持续型手势（移动/喷射）`T_enter` 短、离散型（特殊技）`T_enter` 长"来分配预算：高频动作不延迟，低频高代价动作才延迟。
- 退化：若某手势在实测中确认率 < 90%，单独下调其 `T_enter`，不要全局下调。

---

### 3.5 【P1】1€ Filter 自适应滤波

**目标体验**：手静止时角色**不抖**（轨迹平滑），手快速挥动时**跟手**（不拖尾）。转向在"微调"和"急转"两种场景下都好用。

**具体规则与参数**

按通道分别设置（依据 1.3.2：`*Pinch distance smoothing — aggressive to suppress jitter*`）。滤波对象是**派生标量**，不是 63 个关键点分量。

| 通道 | `mincutoff` (Hz) | `beta` | `dcutoff` (Hz) | 理由 |
| --- | --- | --- | --- | --- |
| 转向角 `roll`（rad） | **1.2** | **0.02** | 1.0 | 静止时去抖，快速转向时跟手 |
| 捏合距离 `d`（无量纲比值） | **2.0** | **0.05** | 1.0 | 要更快响应（喷射是高频动作） |
| 手指伸展比 `r_*` | **3.0** | **0.10** | 1.0 | 变化快、噪声相对小，轻滤波即可 |
| 掌宽/尺寸 `palmSize` | 1.0 | 0.01 | 1.0 | 本身很稳，重滤波防抖 |

**调参流程（遵循 Casiez 原文的两步法，不允许拍脑袋）**
1. `beta = 0`，`mincutoff = 1.0`，**手静止**在摄像头前 → 逐步降低 `mincutoff` 直到转向不再抖，记录可接受延迟。
2. **快速来回摆手** → 逐步增大 `beta`（从 0.001 量级起，按 10 倍增减）直到高速转向不拖尾。
3. 两种手掌朝向、两种惯用手各测一次。

**关键实现约束**
- **必须传真实时间戳**（`dt` 可变）。节流后 dt 在 33–66ms 间跳变，固定帧率假设会让 `alpha` 计算错误。
- **首次观测/重获时 `reset()`**，不要用陈旧状态做第一次滤波（否则手从画面外回来时会有一段"追赶"）。
- 滤波器**只作用于连续标量**。不要对 21×3 个关键点全量滤波：成本高、且会扭曲手势几何判定。

**用到哪些关键点**：无额外（作用于 3.2/3.3 的派生量）。

**节流下的表现**：1€ 的 `alpha` 显式依赖 `dt`，**天然适配可变帧率** ✅。这正是它相比固定系数 EMA 的优势。
- 60Hz（16ms）：`tau = 1/(2π·1.2) = 133ms`，`alpha = 1/(1+133/16) = 0.11` —— 偏弱，几乎不过滤。
- 8.3Hz（120ms）：`alpha = 1/(1+133/120) = 0.47` —— 较强。
- ⚠️ **自适应节流导致滤波强度随机器性能变化**：快机上几乎不过滤（会抖），慢机上过滤很强（会肉）。**建议把 `mincutoff` 与实测推理间隔挂钩**：`mincutoff_effective = mincutoff × (33ms / 实测间隔)`，让"有效时间常数"跨机器一致。这是本方案在自适应节流下的必要修正。

**对 `InputFrame` 契约的影响**：**无**。

**风险与退化**
- 风险：参数过强 → 转向"糊"。参数过弱 → 抖动。**必须实测调参，不能直接采用上表数值。** 上表是**起始点**。
- 退化：若 1€ 实现引入 bug 或调参成本超预算，**降级为带 dt 的指数平滑**（`alpha = 1 - exp(-dt/τ)`，`τ = 60ms`）——效果弱一些但更简单，且同样适配变帧率。

---

### 3.6 【P1】置信度门限、丢失宽限、重获冷静期

**目标体验**：**追踪质量差时角色不乱动**（宁可不动，不要乱动）。手短暂被遮挡时角色**不顿**。手从画面外回来时**不会误触发任何动作**。

**具体规则**

**A. 追踪质量分级**（每只手独立评估）

| 等级 | 条件 | 输入行为 |
| --- | --- | --- |
| `ok` | `score ≥ 0.70` 且 `palmSize ∈ [0.05, 0.60]` 且几何自洽 | 全功能 |
| `degraded` | `score ∈ [0.50, 0.70)` 或几何不自洽 | **冻结连续量**（保持上一帧 `turn`/`move`，缓慢衰减）；**禁止离散动作**；HUD 显示"识别不稳定" |
| `lost` | `score < 0.50` 或无手 | 进入丢失流程（B） |

**几何自洽性检查**（近似 Meta 的"逐手指置信度"，因为 MediaPipe 不提供）：
- 手指骨长比：`dist(lm[8], lm[5]) / palmSize` 等应在合理区间（食指伸直约 0.6–1.1）。偏离 → 关键点退化。
- 帧间跳变：同一只手的 `palmSize` 单帧变化 > 35% 或腕部位置单帧位移 > 0.25（归一化） → 判定为追踪跳变，本帧按 `degraded` 处理。

**B. 丢失宽限（Grace period）** —— 替代 `GestureMapper.ts:31-35` 的瞬间归零

| 通道 | 丢失后行为 |
| --- | --- |
| `turn` | 保持最后值，最多 **200 ms**；之后在 **150 ms** 内线性衰减到 0 |
| `move` | 保持 1，最多 **200 ms**；之后在 **150 ms** 内衰减到 0 |
| `firing` | 保持，最多 **120 ms**；之后断开（避免浪费墨量） |
| `special` | 保持，最多 **120 ms** |
| 离散动作 | 丢失瞬间**立即禁止**（不允许在丢失期触发） |

**C. 重获冷静期**

手重新出现（`lost` → 有手）时：
1. 计时器 `reacquireTimer` 启动，需连续可见 **≥ 200 ms** 且质量为 `ok`。
2. 冷静期内：`move` / `turn` **立即生效**（玩家需要立刻能控制方向），但 **所有离散动作（跳跃/换色/特殊技）禁止**。
3. 冷静期结束时，**把所有上升沿检测器的 `prev` 状态置为"当前观测"**，即"吞掉"冷静期内积累的边沿 —— 防止手回来时的首帧误触。
4. 所有 1€ 滤波器 `reset()`。

> 对应 Ultraleap 的 hand ID 语义：*"If tracking is lost... the software may assign a new ID"* —— 重获即新手。

**D. handedness 时序稳定**（修 2.10）
- 每只手维护 `handedness` 的 5 帧（≥150ms）多数投票，平票时保持上一值。
- 主手选择：优先"上一帧的主手"（按腕部位置最近匹配，阈值 0.20 归一化距离），其次才是 `Right`。**避免主手帧间翻转。**

**用到哪些关键点**：`0, 5, 8, 9, 17` + `handedness.score`。

**节流下的表现**
- 所有时长用毫秒 ✅。
- 宽限期与推理帧率无关：即使推理卡顿 100ms，200ms 宽限仍能覆盖。
- ⚠️ 15Hz 下"5 帧多数投票"实际是 333ms。改为**按时间窗口（150ms 窗口内的多数）**。

**对 `InputFrame` 契约的影响**：建议新增 `tracking: 'ok' | 'degraded' | 'lost'`（见第 4 节），供 HUD 提示与调试。`handCount` 语义不变。

**风险与退化**
- 风险：`degraded` 冻结连续量可能让角色"卡住不动"，玩家困惑。→ HUD 必须明确提示，且冻结有上限（超过 500ms 强制衰减到 0）。
- 风险：`score ≥ 0.70` 门限过严导致频繁 `degraded`。→ 从 0.70 起测，若 `ok` 占比 < 85% 则降到 0.62。**这是需要实测数据支撑的调参点。**

---

### 3.7 【P1】节流下的插值与外推

**目标体验**：即使手势推理只有 15Hz，角色的转向也是**连续平滑**的，不出现"每 4 帧一顿"的阶梯。

**具体规则**

**A. 连续量插值（渲染帧）**

在 `poll(now)` 中，若 `now - lastInferenceTime` 未超过"新鲜度阈值"，用**一阶外推 + 指数趋近**生成当前帧的 `turn`：

```
// 推理帧更新时记录：
targetTurn   = 滤波后的 turn
targetVel    = (targetTurn - prevTargetTurn) / dt_inference     // 角速度

// 渲染帧（无新关键点）时：
age      = now - lastInferenceTime
ageClamp = min(age, 80 ms)                    // 外推上限，防止跑飞
predicted = targetTurn + targetVel * ageClamp * 0.6   // 0.6 = 保守系数
predicted = clamp(predicted, -1, 1)

// 指数趋近，抹平阶梯
tau   = 45 ms
alpha = 1 - exp(-age / tau)
turn  = lastOutputTurn + (predicted - lastOutputTurn) * alpha
```

- **外推上限 80ms**：对应 1.3.1 之外的一般工程实践（dead reckoning 在方向突变时精度快速衰减）。超过 80ms 不再外推，改为**保持**。
- **保守系数 0.6**：宁可欠预测，不要过预测（过预测会在手突然停下时"冲过头"）。
- **指数趋近**：`tau = 45ms` 让输出平滑收敛到目标，同时**引入约 45ms 延迟**——这是与抖动权衡后的选择。若实测感觉"肉"，降到 30ms。

**B. 布尔量**：零阶保持（`firing`/`special` 保持最后值），配合 3.6 的宽限与 3.4 的滞回即可，**不做插值**。

**C. 边沿量**：见 3.1，**不缓存、不重放**。

**D. 新鲜度兜底**：`age > 250 ms` 时，即使没有"手丢失"事件，也强制把 `move`/`turn` 衰减到 0 并标记 `tracking = 'lost'` —— 防止推理线程卡死时角色失控。

> ⚠️ **当前实现有这个问题**：`HandGestureInput.ts:396-403` 的 `poll()` 在 Worker 忙（`workerBusy = true`）或节流未到期时，**无条件把 `lastFrame` 的 `move`/`turn` 原样输出**，且**没有任何 `age` 检查**。若 Worker 卡死或摄像头停止出帧，角色会**保持最后的转向一直转下去**。这是节流架构下的新增风险，**必须补**。

**用到哪些关键点**：无（作用于已计算的 `turn`）。

**节流下的表现**：**本方案就是为节流设计的**。当前自适应节流范围 16–120ms，60fps 渲染下 `turn` 每 1–7 帧才更新一次；插值后每帧都在更新，阶梯被指数趋近抹平。✅

**对 `InputFrame` 契约的影响**：建议新增 `inputAgeMs: number`（当前帧数据年龄），供 HUD 与调试使用（见第 4 节）。

**风险与退化**
- 风险：外推在"手突然反向"时产生过冲。→ 保守系数 0.6 + 80ms 上限 + clamp 到 ±1。
- 风险：指数趋近引入额外延迟，与 3.5 的 1€ 滤波延迟叠加。→ 总延迟预算：`1€ 滤波(约 30–60ms) + 插值(约 45ms) + 推理间隔(16–120ms) ≈ 90–225ms`。**在 8.3Hz 最坏情况下会明显发肉**，但此时机器本身已经跑不动，优先保证"不抖不乱"而非"跟手"。若实测偏肉，先降 `tau` 到 30ms，再考虑降 1€ 的 `mincutoff`。
- **不做**：神经网络预测（T13）—— 需训练数据，收益不确定。

---

### 3.8 【P2】一次性校准流程

**目标体验**：第一次进入手势模式时，花 8 秒做 3 个动作，之后**转向中心准、满舵角度适合我的手、左右不反**。校准结果持久化，不需要每次做。

**流程（3 步，共约 8 秒，可跳过）**

| 步骤 | 提示 | 采集 | 用途 |
| --- | --- | --- | --- |
| 1 | "张开手掌正对摄像头，保持 1.5 秒" | `roll` 中位数、`palmSize` 中位数、掌心 x 中位数 | ① 中立角 `roll0`（个人握持习惯）② 距离基线（提示"手太远/太近"） |
| 2 | "像方向盘一样向左倾到底，再向右倾到底" | `rollMin`、`rollMax` | 个人满舵幅度，替代固定 `SAT = 0.45` |
| 3 | "向右倾 —— 角色转对了吗？"（自动判定 + 手动确认） | 倾右时的 `roll` 变化方向 | 自动设置 `turnInvert`，**替代 `?invertTurn=1` 手工调试参数** |

**规则**
- 校准后：`turn = wrapHalf(roll - roll0) / personalRange`，`personalRange = clamp((rollMax - rollMin)/2, 0.30, 0.60)`（限制在合理区间，防采集失败）。
- 采集期间用中位数（而非均值）抗离群。
- 持久化到 `localStorage`（与现有 `Settings.ts` 一致），带版本号，失效时自动回退默认值。
- **未校准也必须可玩**：默认值 `roll0 = 0`、`personalRange = 0.45`。
- 校准中若检测到 `palmSize < 0.05` → 提示"手离摄像头太远"；`> 0.60` → "太近"。

**用到哪些关键点**：`0, 5, 9, 17`。

**节流下的表现**：校准在菜单阶段进行、不在 90 秒对局中，节流无影响。

**对 `InputFrame` 契约的影响**：**无**（校准是输入源内部状态）。

**风险与退化**
- 风险：校准流程本身是"额外开发量"，且首次体验多一道门槛。
  → **必须可跳过**；且**只在首次进入手势模式时出现一次**（复用 `Profile.ts` 的 `markTutorialDone` 模式）。
- **优先级判断**：本方案**不解决"方便"的核心痛点**（2.1/2.2/2.3），只在 P2。**先做 P0/P1，校准等有真人测试反馈后再做。**

---

### 3.9 【P2】连续油门与疲劳缓解

**目标体验**：手半张开 = 慢走，全张开 = 全速；手可以低放（不必举到画面中央）；不需要长时间维持高难度姿势。

**具体规则**

**A. 连续 `move`**（替代 `GestureMapper.ts:42` 的 0/1）
```
// 三指（中/无名/小）伸展比的加权平均
s = (r_middle + r_ring + r_pinky) / 3          // 各 r_* 已按 3.2 双门限判定为伸展/弯曲
move = clamp((s - 3.60) / (4.80 - 3.60), 0, 1)
```
- 三指全伸展（`r ≈ 1.7–2.1`）→ `move = 1`
- 三指全弯曲（`r ≈ 0.6–0.9`）→ `move = 0`
- 中间连续过渡。
- ⚠️ 注意 `move` 契约注释写 `0..1`（`types.ts:18`），键盘产出 `-0.55`（`KeyboardInput.ts:56`）。**手势侧只产出 `[0,1]`，保持与契约注释一致**；键盘的负值是既有行为，本次不改。

**B. "自动前进"模式（最省力，可选设置）**
- 检测到手且质量 `ok` → `move = 1`，握拳 → 刹车。
- **完全不需要维持任何姿势**，只需把手放在画面里（手可以搭在桌上、放在胸前）。
- **这是对 1.4.2（Gorilla Arm）与 1.2.1（Apple "手放膝盖上"）最彻底的呼应**：把"维持姿势"从玩法中移除。
- 代价：失去"半速"档位（但 3.9-A 的连续油门可补回）。
- 建议作为**设置项**，默认关闭（保持与现有教程一致），实测后决定是否改为默认。

**C. 饱和角降低**：见 3.3 第 4 条（`0.62 → 0.45 rad`）。

**D. 教程文案修订**（`GAME_DESIGN.md` 第 5 节、`HUD.ts:91`）
- 现有 4 步教程每步 3 秒、**不校验玩家是否真的做了**（`Game.ts:187-205` 仅按时间推进）。→ 改为"做出该动作才推进下一步"（带超时兜底），这比多写几行提示文案有效得多。
- 教程必须明确说明"**一只手就能边走边喷**"（否则玩家不知道 2.1 已被修复）。
- 提示手可以放低，不必举高。

**用到哪些关键点**：`0, 10, 12, 14, 16, 18, 20`。

**节流下的表现**：连续 `move` 需要插值（复用 3.7 的机制，把 `turn` 换成 `move`）。

**对 `InputFrame` 契约的影响**：`move` 值域收窄到 `[0,1]`（手势侧），**字段类型不变**。

**风险与退化**
- 风险：连续 `move` 让玩家"半张开手"时速度不满，可能感觉"没劲"。
  → 保留 `move = 1` 的满速区间足够宽（`s ≥ 4.80` 即三指充分伸展）；或**默认关闭连续油门，用 3.9-B 的自动前进替代**。
- **建议**：**先做 3.9-B（自动前进），不做 3.9-A（连续油门）** —— 前者更省力、实现更简单、收益更直接。

---

## 4. `InputFrame` 契约影响

### 4.1 结论

**不需要破坏性变更。** 所有 P0 方案都不需要改字段。P1/P2 需要**追加可选字段**（向后兼容，键盘输入源可留空）。

### 4.2 建议的字段追加

```ts
export type GestureKind =
  | 'none'
  | 'open'
  | 'fist'
  | 'point'
  | 'thumbUp'
  | 'victory'
  | 'rock'
  | 'pinch'        // ← 新增：拇指+食指捏合（喷射）
  | 'unknown';

export interface InputFrame {
  // ── 既有字段，语义收紧 ──────────────────────────
  /** 前进意图 0..1（手势侧只产出 [0,1]；键盘会产出负值表示后退） */
  move: number;
  /** 转向 -1..1（左负右正） */
  turn: number;
  /** 喷射是否持续按住 */
  firing: boolean;
  /** 跳跃：上升沿。**契约保证：同一输入事件至多被一次 poll() 观察到 true。** */
  jump: boolean;
  /** 切换颜色：上升沿。**同上，且 Game 侧不得假设其在一个渲染帧内只出现一次。** */
  switchColor: boolean;
  /** 特殊技：持续按住 */
  special: boolean;
  /** 当前**已提交（稳定）**的手势，用于 HUD 展示 */
  gesture: GestureKind;
  /** 手势置信度 0..1 */
  confidence: number;
  /** 检测到的手数量 */
  handCount: number;
  source: InputSourceKind;

  // ── 建议追加（全部可选，键盘源可省略）──────────────
  /** 未经去抖的瞬时手势观测，供 HUD 显示"识别中…"与调试 */
  gestureRaw?: GestureKind;
  /** 当前手势已稳定持续的毫秒数，供 HUD 渲染确认进度环 */
  gestureStableMs?: number;
  /** 追踪质量：ok 全功能 / degraded 冻结连续量并禁止离散动作 / lost 丢失宽限中 */
  tracking?: 'ok' | 'degraded' | 'lost';
  /** 捏合强度 0..1（连续量），可用于 HUD 反馈或未来的模拟喷射 */
  pinch?: number;
  /** 本帧数据年龄（毫秒）：距离最近一次成功推理的时间。节流下用于 HUD 与调试 */
  inputAgeMs?: number;
  /** 输入帧序号（单调递增），便于断言"新帧"与去重 */
  seq?: number;
}
```

### 4.3 兼容性检查

| 消费点 | 影响 |
| --- | --- |
| `Game.ts:241-262`（`updatePlayer`） | ✅ 无需改动。`move`/`turn` 已是 number，`jump`/`switchColor`/`special` 语义不变。 |
| `Game.ts:169, 185, 212, 300, 319` | ✅ 无需改动。 |
| `HUD.ts:95-108`（`setGesture`） | ⚠️ 需在 `GESTURE_INFO` 表补 `'pinch'` 条目。已有 `?? GESTURE_INFO.unknown` 兜底 ✅。 |
| `KeyboardInput.ts` | ✅ 无需改动。所有新字段可选。 |
| `EMPTY_FRAME`（`types.ts:47`） | ⚠️ 建议补上新字段的默认值（`tracking: 'lost'` 等），保持类型完整。 |
| `InputSource` 接口 | ✅ 无需改动。`poll(now)` 签名不变。 |

### 4.4 必须写进 `types.ts` 的契约注释（防止未来重犯 2.2）

```
/**
 * 唯一的输入契约。所有输入源（MediaPipe / 键盘 / 未来的 XR 或手柄）
 * 都必须把原始信号归一化成这个结构，游戏逻辑不关心信号来自哪里。
 *
 * 边沿语义（重要）：
 *   jump 与 switchColor 是「事件」而非「电平」。
 *   任何 InputSource 实现都必须保证：一次用户意图产生的 true，
 *   至多只被一次 poll() 调用观察到。禁止在无新数据的帧上重放缓存帧中的 true。
 *   （推理帧率可能远低于渲染帧率，重放会导致动作被重复执行。）
 *
 * 持续语义：
 *   firing 与 special 是「电平」，允许在无新数据的帧上保持原值，
 *   但必须有最大保持时长，超时后必须归零（防止推理卡死时角色失控）。
 */
```

---

## 5. 优先级与预期收益

### 5.1 P0 —— 必做

| 方案 | 解决的痛点 | 预期改善 | 工作量 | 为什么是 P0 |
| --- | --- | --- | --- | --- |
| **3.3 转向分支割线修复** | 2.3 | 掌心朝镜头时转向从"满舵乱翻"→ **正常工作**（消除 100% 的饱和误判） | 极小（1 个 `wrapHalf` 函数 + 删死代码） | **ROI 最高**：改动最小，修复的是核心操控的概率性失效，且最难自查。 |
| **3.2 捏合替代食指指天** | 2.1、2.7 | **单手可边走边喷**（从"不可能"到"可以"）；喷射不再需要维持三指弯曲 | 中（捏合判定 + 移动判定改三指） | **"更方便"的最大单项收益**。直接消除核心循环里的互斥。 |
| **3.4 去抖/滞回/冷却** | 2.4 | 过渡态误触从"频繁"→ **接近零**；误放特殊技从"偶发"→ **基本消除** | 中（状态机 + 毫秒时序） | 误放特殊技销毁不可再生资源，代价最高。 |
| **3.7 新鲜度兜底（仅 D 项）** | 推理卡死时角色失控 | Worker 卡死时角色从"一直转"→ **自动停下** | 极小（一个 `age` 判断） | 节流架构下的新增风险，改动极小。 |
| **3.1 补契约注释 + 回归测试** | 2.2 复发风险 | 防止未来输入源重犯 | 极小 | 逻辑已由工程侧修复，只补文档与测试。 |

> **注**：初版把 3.1（边沿一次性）列为 P0 首位。工程负责人已在性能优化中实现该逻辑（`latchedJump`/`latchedSwitch`），故降为"补注释 + 补测试"。

**P0 合计预期**：从"手势模式基本不可用于单手、转向时好时坏、过渡态乱触发"→ "单手可完整游玩，转向可靠，动作精确"。这是从**不可用**到**可用**的跨越。

### 5.2 P1 —— 强烈建议（节流已落地，优先级上升）

| 方案 | 解决的痛点 | 预期改善 | 工作量 |
| --- | --- | --- | --- |
| **3.7 节流插值与外推（A/B/C 项）** | 2.9（已升为 S1） | 8.3–60Hz 推理下转向从"1–7 帧一顿"→ **连续平滑** | 中 |
| **3.6 置信度门限 + 丢失宽限 + 重获冷静期** | 2.5、2.6、2.10 | 弱光/遮挡时的乱输入 → **冻结而非乱动**；单帧丢失不再顿挫；手回来不误触 | 中 |
| **3.5 1€ 滤波** | 抖动（贯穿 2.8/2.9） | 静止时转向抖动大幅降低；快速转向不拖尾 | 小（几行 × 4 通道）+ **调参时间** |

> **为什么 3.7 升到 P1 首位**：自适应节流已落地，最坏 120ms 一次推理。此时若不做插值，转向手感会明显劣化，**玩家会把"性能优化"感知为"手感变差"**。

**P1 合计预期**：从"可用"→ "顺手"。抗干扰能力与流畅度显著提升。

### 5.3 P2 —— 有余力再做

| 方案 | 解决的痛点 | 预期改善 | 工作量 |
| --- | --- | --- | --- |
| **3.9-B 自动前进模式** | 疲劳（2.7 延伸） | **完全不需要维持姿势**，疲劳最低 | 小 |
| **3.8 一次性校准** | 2.3 符号、2.11 手工 `invertTurn` | 转向中心与幅度贴合个人；消除手工调试参数 | 中（含 UI） |
| **3.9-A 连续油门** | 2.7 二值速度 | 获得"半速"档 | 小（但需插值） |
| **3.9-D 教程改为动作校验** | 教程不校验 | 新手首次成功率提升 | 小 |
| **HUD 连续量反馈**（转向条、捏合环） | 玩家看不见连续量 | 玩家能"看到"自己在转向，显著降低"为什么它不转"的困惑 | 小 |

### 5.4 排序理由

1. **3.3 最先做**：改动最小（一个 `wrapHalf` 函数 + 删两行死代码），但修复的是"核心操控概率性失效"——玩家掌心朝镜头时转向满舵乱翻。ROI 最高，且**它与工程侧的节流工作无冲突**（`gestureClassifier.ts` 未被改动）。
2. **3.2 是"方便"的最大来源**：用户诉求原文是"能更方便的进行"。移动/喷射互斥是**唯一让玩家觉得"手势操作不方便"的根本原因**（其余问题表现为"不准"而非"不方便"）。工作量中等，紧随 3.3。
3. **3.4 是安全网**：它保护 3.2 引入的新判定（捏合更容易抖），且修复"误放特殊技"这个高代价问题。
4. **3.7-D（推理卡死兜底）可与 3.3 一起做**：改动极小，但属于节流架构下的新增风险。
5. **3.1 只剩注释与测试**：逻辑已由工程侧实现。
6. **P1 的 3.7 插值现在最紧迫**：自适应节流已落地（最坏 120ms 一次推理），若不做插值，转向手感会明显劣化，**玩家会把"性能优化"感知为"手感变差"**——这会抵消性能优化的收益。

---

## 6. 明确不做清单

| 方向 | 不做的理由 |
| --- | --- |
| **神经网络手势预测（LSTM/时序模型）** | 需训练数据与训练流程；学术方案预测 3 帧（约 99ms）但仅在石头剪刀布这类**离散、预兆明显**的动作上验证过，对连续转向无证据。3.7 的一阶外推已覆盖 80ms。 |
| **卡尔曼滤波 / 扩展卡尔曼 / 粒子滤波** | 1€ Filter 在同等抖动抑制下延迟更低、参数更少（2 个 vs 多个协方差参数）、调参更可解释。卡尔曼的额外复杂度在本项目无对应收益。 |
| **对 21×3 个关键点全量滤波** | 63 个滤波器，成本高；且会扭曲手势几何判定（滤波后的关键点不再满足手指骨长约束）。**只滤波派生标量**（3.5）。 |
| **MediaPipe Gesture Recognizer 模型** | 需额外下载 `.task` 模型（增加加载失败面，与现有 `resolveAssets` 的降级逻辑冲突）；手势集固定，**不支持捏合连续量**；本项目已有可解释、可调参的纯几何分类器。 |
| **用 `z` 深度做 3D 瞄准 / 距离控制** | MediaPipe 的 `z` 是相对深度估计，精度与尺度均不可靠（`GESTURE_MAP.md:16` 已正确识别）。仅在捏合距离中以 0.5 权重辅助（3.2），不作为独立控制通道。 |
| **掌心法向做连续油门/瞄准** | Ultraleap 官方确实提供 `palm normal`（1.2.3），但那是**专用红外双目硬件**的输出。MediaPipe 单目 `z` 推导的法向噪声过大，做连续控制会抖。 |
| **双手协同手势（双手捏合缩放/旋转）** | Apple HIG 明文反对：*"People may not always have both hands available"*、*"Avoid custom gestures that require using a specific hand."* 且本项目 `numHands: 2` 下双手已在视野内互相干扰。 |
| **强制双手（左手必须做某动作）** | 同上。现有"任意手可触发喷射/跳跃/换色/特殊技"的设计方向正确，**不要改成强制分工**。 |
| **眼动追踪 / 注视点输入** | 无硬件。visionOS 的"注视+捏合"在本项目无法实现。 |
| **用户自定义手势 / 模板匹配（PCA 对齐）** | 需采集流程 + 模板库 + 存储；精度提升的证据来自小样本（5 种手势、单一被试）。超出单人开发规模。 |
| **振动/触觉反馈** | 无硬件。音频反馈（`Audio.ts` 已有换色/跳跃/特殊技音效）可部分替代。 |
| **手势宏 / 连招系统** | 90 秒街机对局，连招的策略深度不足以抵消识别复杂度。 |
| **每帧都推理（取消节流）** | 性能现实约束。**节流是既定前提，本文档所有方案都在节流下成立**，不讨论取消节流。 |
| **提高摄像头分辨率（>640×480）** | 直接增加推理耗时，与节流目标冲突。当前 `HandGestureInput.ts:80` 的 `ideal: 640×480` 是合理取舍。 |

---

## 7. 待决策的开放问题

以下需要主理人（或用户）拍板：

### Q1. 是否扩展 `InputFrame` 契约？
- **选项 A（推荐）**：追加第 4.2 节的 6 个**可选**字段（`gestureRaw`/`gestureStableMs`/`tracking`/`pinch`/`inputAgeMs`/`seq`）+ 新增 `GestureKind` 成员 `'pinch'` + 更新契约注释。
  - 好处：HUD 能显示"识别中…"与追踪质量（对去抖引入的延迟感知**至关重要**）；调试与自动化测试能读到数据年龄。
  - 风险：极低（全部可选，`KeyboardInput` 无需改动）。
- **选项 B**：只加 `'pinch'` 到 `GestureKind`，不加其它字段。
  - 好处：改动最小。代价：HUD 无法提示"识别中"与"追踪丢失"，玩家会觉得"为什么没反应"。

**建议**：选 A。**这些字段是去抖方案的必要配套**——引入 60–250ms 确认延迟后，如果没有可见反馈，玩家会认为系统卡顿。

### Q2. 喷射手势：捏合是否**完全替代**"食指指天"？
- **选项 A（推荐）**：捏合与 `point` **并存**（任一成立即喷射）。兼容已有教程与肌肉记忆。
- **选项 B**：捏合完全替代 `point`。手势词汇更小更清晰，但破坏已有教程与玩家习惯。

**建议**：选 A。`point` 时三指弯曲 → `move = 0`，这本身就是对"用 point 喷射"的自然惩罚（想边走边喷就得学捏合），不需要硬删。

### Q3. 转向符号：是否保留 `handedness` 取反？
- 现状 `gestureClassifier.ts:62`：`return handedness === 'Left' ? -roll : roll;`
- `wrapHalf` 修复后，这个取反**可能不再必要甚至有害**（因为折半周期已消除掌心/手背朝向差异）。
- **建议**：**移除 handedness 取反**，符号由实测确定后固定，并保留 `turnInvert` 设置作为逃生舱。**需要一次真人实测来确认符号**（这是 3.3 唯一的未知量）。

### Q4. 是否做"自动前进"模式（3.9-B）？
- 这是疲劳最低的方案（完全不需要维持姿势），但改变了"张开手掌 = 前进"的核心映射。
- **建议**：先作为**设置项**实现（默认关闭），有真人测试反馈后再决定是否改默认。**不要在 P0 阶段改默认映射**——P0 阶段应保持教程与映射稳定。

### Q5. 是否需要真人测试？需要几名被试？
- 1.4.4 指出阈值应在 **≥8 名不同手型**上标定。当前阈值为 0 人标定。
- **建议**：P0 落地后**至少做 3–5 人**的可用性测试（覆盖不同手型、左右手、摄像头型号），重点测：① 捏合首次成功率；② 过渡态误触率；③ 转向符号与饱和角；④ 15Hz 节流下的手感。
- **若无法组织真人测试**：必须在文档中标注所有阈值为"未验证的起始值"，并在 HUD 提供调试面板（显示 `roll`/`d`/`r_*`/`tracking`/`inputAgeMs`），让用户能自己反馈。

### Q6. 节流后的推理帧率目标是多少？（**已部分回答**）

- **实测范围已知**：`minIntervalMs ∈ [16, 120] ms`（`HandGestureInput.ts:20-22, 353-355`），即 **8.3–60Hz**，由 `adaptInterval()` 按实测推理耗时自适应。
- 本文档所有时序参数已按此范围校准：3.4 采用"持续型动作不做时间确认"、3.5 要求 `mincutoff` 与实测间隔挂钩、3.7 要求 `age > 250ms` 兜底。
- **仍需确认**：在目标用户的主流设备上，`inferenceEma` 实际落在哪个区间？若多数设备落在 60–120ms（即 8–16Hz），则 3.7 的插值从"建议"变为"必需"，且 3.4 的离散动作确认延迟会达到 240–500ms，需要重新评估手感。
- **建议**：在 HUD 的调试面板中暴露 `minIntervalMs` 与 `inputAgeMs`，让用户反馈时能带上这两个数。

### Q7. 是否在节流落地前先修 3.1？

- **已不需要**：工程负责人在性能优化中已实现上升沿锁存（`latchedJump`/`latchedSwitch`）。
- **剩余动作**：仅补 `types.ts` 契约注释 + 回归测试（见 3.1、8.1）。

---

## 8. 验收方法

### 8.1 自动化冒烟（可在无摄像头环境验证）

| 项 | 方法 | 通过标准 |
| --- | --- | --- |
| 2.2 回归 | 构造 mock `InputSource`：在第 N 帧返回 `switchColor: true`，之后 3 帧无新数据。跑 `Game.update` 4 次。 | `colorIndex` 只前进 1（**已由 `latchedSwitch` 保证，此项为防回归**） |
| 2.3 修复 | 单元测试 `wrapHalf`：输入掌心朝镜头/手背朝镜头两组关键点，倾角 -35°…+35°。 | 两组在中立位均为 0，符号一致，无饱和 |
| 3.4 时序 | 模拟 8.3Hz / 16Hz / 30Hz / 60Hz 四种推理节奏，注入"open → point"过渡序列。 | 四种节奏下均不触发 `rock`/`victory`；离散动作确认耗时差异 < 1 个推理间隔 |
| 3.6 宽限 | 注入单帧丢失。 | `move` 不归零；`firing` 不中断 |
| 3.6 重获 | 手消失 500ms 后以 `thumbUp` 姿态重现。 | 不触发跳跃 |
| 3.7 插值 | 8.3Hz 推理 + 60fps 渲染，记录 `turn` 输出序列。 | 相邻渲染帧 `|Δturn|` 无超过 0.15 的跳变（除真实输入突变外） |
| 3.7 兜底 | 让 Worker 停止返回结果 500ms。 | `move`/`turn` 衰减到 0，`tracking = 'lost'`；角色不持续旋转 |

### 8.2 真人测试清单

| 项 | 测试动作 | 通过标准 |
| --- | --- | --- |
| 单手完整循环 | 只用一只手：前进 → 转向 → 边走边喷 → 跳跃 → 换色 → 特殊技 | 全程不需要换手，不需要停止移动来喷射 |
| 转向符号 | 手掌/手背朝向摄像头 × 左/右手，各向右倾一次 | 4 种组合下角色均向右转 |
| 转向饱和角 | 倾到舒适极限 | 满舵，且不需要手腕倾斜超过约 30° |
| 捏合首次成功率 | 20 次"开始喷射" | 成功率 ≥ 95% |
| 过渡态误触 | 20 次"张开 → 捏合 → 张开" | 误换色 0 次，误放特殊技 0 次 |
| 误放特殊技 | 充能满的情况下做 20 次"张开 → 握拳 → 张开" | 特殊技 0 次误放 |
| 节流手感 | 在 8.3Hz 与 30Hz 推理下各绕场一圈 | 转向连续，无可感知阶梯；主观评分"不肉" |
| 推理卡死 | 遮挡摄像头 1 秒后恢复 | 角色停下而非持续旋转；HUD 提示"未检测到手" |
| 疲劳 | 连续 3 局（4.5 分钟） | 手臂/手腕无明显酸痛 |
| 弱光鲁棒性 | 调暗环境光 | 角色"冻结"而非乱动；HUD 有明确提示 |

### 8.3 调参记录要求

所有阈值调整必须记录：**改前值 / 改后值 / 测试条件（帧率、手型、摄像头）/ 观测到的变化**。理由：1.2.2 的 Tiny Castles 经验明确指出 *"Determining what 'feels good' requires a LOT of experimentation and iteration!"* —— 阈值不是一次定稿的，没有记录就会在迭代中丢失上下文。

---

## 9. 附录：调研来源清单

### 官方文档（一手来源）
1. Apple HIG · Gestures — <https://developer.apple.com/design/human-interface-guidelines/gestures>
2. Apple HIG · Designing for visionOS — <https://developer.apple.com/design/human-interface-guidelines/designing-for-visionos>
3. Apple 支持 · 在 Apple Vision Pro 上使用手势 — <https://support.apple.com/zh-cn/HT214007>
4. WWDC23 Session 10073《Design for spatial input》— <https://wwdc-quick-look.swiftgg.team/articles/wwdc2023-10073/>
5. Meta 开发者文档 · 互动设置（Unity 手部追踪交互）— <https://developers.meta.com/vr/documentation/unity/unity-handtracking-interactions/>
6. Meta 开发者文档 · `OVRHand` Class — <https://latest.developers.meta.com/horizon/reference/unity/v81/class_o_v_r_hand>
7. Meta 开发者文档 · `PinchGrabAPI` Class — <https://developers.meta.com/vr/reference/interaction/v76/class_oculus_interaction_grab_a_p_i_pinch_grab_a_p_i>
8. Meta 开发者文档 · Use Fast Motion Mode — <https://developers.meta.com/vr/documentation/unity/fast-motion-mode/>
9. Ultraleap 文档 · `struct LEAP_PALM` — <https://docs.ultraleap.com/api-reference/tracking-api/struct/struct_l_e_a_p___p_a_l_m.html>
10. Ultraleap 文档 · `Leap.Hand` Class — <https://docs.ultraleap.com/api-reference/unity-api/class/class_leap_1_1_hand.html>
11. Google AI Edge · Hand Landmarker — <https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker>
12. Apple Developer · 关于手势识别器状态机 — <https://developer.apple.com/cn/documentation/uikit/about-the-gesture-recognizer-state-machine>

### 学术论文
13. Casiez, Roussel, Vogel. *1€ Filter: A Simple Speed-based Low-pass Filter for Noisy Input in Interactive Systems.* CHI'12, pp.2527–2530. DOI `10.1145/2207676.2208639` — <https://direction.bordeaux.inria.fr/~roussel/publications/2012-CHI-one-euro-filter.pdf>
14. Casiez. *1€ Filter 实现与调参说明*（含官方 TypeScript/JS 版本）— <https://gery.casiez.net/1euro>
15. Hansberger, Peng, Mathis, et al. *Dispelling the Gorilla Arm Syndrome: The Viability of Prolonged Gesture Interactions.* HCI International 2017, LNCS. DOI `10.1007/978-3-319-57987-0_41` — <https://www.researchgate.net/publication/317174614>

### 开源实现（可验证的参数参考）
16. `GestureHud/tracker.py` — MediaPipe + OneEuroFilter + 捏合双门限状态机 — <https://www.githubclone.com/Sid-V5/GestureHud/blob/main/tracker.py>
17. `AirWrite Studio/gesture_detector.py` — 尺度不变阈值 + `HysteresisThreshold` + 帧去抖 — <https://huggingface.co/spaces/Priyajit0202/AWS-demo/blob/main/tracking/gesture_detector.py>

### 行业博客（仅作实践参考，非权威）
18. Oculus 开发者博客 · *Hand Tracking in Tiny Castles* — <https://developer.oculus.com/blog/hand-tracking-in-tiny-castles>
19. Ultraleap/Meta v83 手部追踪升级解读（映维网）— <https://m.toutiao.com/article/7584637142282879497>

### 本项目内部文档
20. `docs/GAME_DESIGN.md` — 世界观、操作定义、教程流程
21. `docs/GESTURE_MAP.md` — 现有手势映射与调参入口
22. `src/input/gestureClassifier.ts` / `GestureMapper.ts` / `HandGestureInput.ts` / `handLandmarker.worker.ts` / `KeyboardInput.ts`
23. `src/core/types.ts` — `InputFrame` 契约
24. `src/game/Game.ts` — 输入消费点
25. `docs/PERFORMANCE.md` — 工程侧的推理调度与节流说明（由工程负责人维护）

---

## 10. 变更记录

| 日期 | 版本 | 内容 |
| --- | --- | --- |
| 2026-12-05 | v1.0 | 初版：调研 + 诊断 + P0/P1/P2 规格 + 契约影响 + 开放问题 |
| 2026-12-05 | v1.1 | 复核工程侧并行落地的改动：① 2.2（边沿重复消费）已由 `latchedJump`/`latchedSwitch` 修复，改写为回归记录；② 回填自适应节流实际范围 16–120ms（8.3–60Hz），据此把 2.9 升为 S1、3.7 升为 P1 首位、3.4 改为"持续型动作不做时间确认"、3.5 要求 `mincutoff` 与实测间隔挂钩；③ 新增 3.7-D「推理卡死兜底」为当前实现缺失项；④ 更新 Q6/Q7 与验收标准 |
