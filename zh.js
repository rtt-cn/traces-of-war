"use strict"

/*
 * Traces of War — 中文汉化层（外挂，不改动原规则与前端逻辑）
 * ============================================================================
 *
 * 设计原则
 * ---------
 * 1. **不改原文件**：rules.js / play.js / play.html 里的英文原文一律保留，
 *    本文件只在运行期做一层"翻译外壳"。这样平台升级、上游改文案都不会冲突，
 *    出问题把 <script src="zh.js"> 删掉就回到纯英文。
 * 2. **默认开启**：localStorage 里没有偏好时按中文显示。
 * 3. **齿轮里可切换**：菜单里加一组「界面语言」单选框，选项持久化到
 *    localStorage（沿用 ToW 自己的 init_preference_radio / get_preference）。
 * 4. 翻译失败一律回退英文原文 —— 任何一条词典没命中，显示的就是原句。
 *
 * 覆盖范围
 * ---------
 *   - 侧边栏提示语（V.prompt，含带数字/名称的模板句）
 *   - 顶栏动作按钮（Attack / Draw / Done / Undo …）
 *   - 面板标题（Available Chits / Chit Cup / Axis Hand / Available Luftwaffe）
 *   - 齿轮菜单项
 *   - 战报日志（log）里常见的整句与关键词
 */

;(function () {
	if (typeof window === "undefined")
		return
	if (window.__tow_zh_installed)
		return
	window.__tow_zh_installed = true

	const LANG_KEY_FALLBACK = "zh"

	/* ========================================================================
	 * 词典
	 * ======================================================================*/

	// 整句直译（用于完全匹配的短提示）
	const EXACT = {
		// --- 顶栏按钮 ---
		"Attack": "进攻",
		"No Attack": "不进攻",
		"End Combat Phase": "结束战斗阶段",
		"End Movement Phase": "结束移动阶段",
		"Draw": "抽取",
		"Relocate HQ": "转移指挥部",
		"Relocate": "转移",
		"Movement-Combat": "移动-战斗",
		"Combat-Movement": "战斗-移动",
		"Eliminate": "消灭",
		"Stop": "停止",
		"Cup": "杯",
		"Hand": "手中",
		"Next": "下一步",
		"Done": "完成",
		"Pass": "跳过",
		"Undo": "撤销",
		"Skip remaining attacks?": "跳过剩余的进攻？",

		// --- 面板标题 ---
		"Available Chits": "可用指挥签",
		"Chit Cup": "指挥签杯",
		"Axis Hand": "轴心手牌",
		"Available Luftwaffe": "可用空军支援",

		// --- 齿轮菜单 ---
		"Rulebook": "规则书",
		"Player Aid": "玩家辅助卡",
		"Mouse-focus": "鼠标跟随",
		"NATO Armor Symbols": "北约装甲符号",
		"UI Language": "界面语言",
		"Chinese": "中文",
		"English": "英文",

		// --- 提示：安全区 / 命令签 ---
		"Draw a command chit.": "抽取一张指挥签。",
		"Draw a command chit or add a held chit to the cup.": "抽取一张指挥签，或将手中的签放入杯中。",
		"Add a held chit to the cup.": "将手中的一张签放入杯中。",
		"Waiting for the Axis to add a held chit to the cup.": "等待轴心将手中的签放入杯中。",
		"Select command chits -- done.": "选择指挥签 —— 已完成。",
		"Select a reinforcement unit to place.": "选择要放置的增援单位。",
		"Soviet Reinforcements -- done.": "苏军增援 —— 已完成。",
		"Activate an HQ for the turn 1 combat phase.": "为第 1 回合战斗阶段激活一个指挥部。",
		"Stavka -- activate any HQ.": "最高统帅部 —— 激活任意一个指挥部。",
		"Stavka -- no HQ available.": "最高统帅部 —— 没有可用的指挥部。",
		"Cannot play interrupt chit -- no OKH chit in hand.": "无法打出打断签 —— 手中没有 OKH 签。",
		"Place security divisions -- done.": "布置治安师 —— 已完成。",
		"Place the Airborne Bridgehead marker.": "放置空降桥头堡标记。",
		"Place the Airborne Bridgehead marker -- done.": "放置空降桥头堡标记 —— 已完成。",
		"Update supply.": "更新补给。",
		"Update supply -- done.": "更新补给 —— 已完成。",
		"Choose action mode.": "选择行动模式。",
		"You may select a unit to move.": "你可以选择一个单位移动。",
		"Movement phase -- done.": "移动阶段 —— 已完成。",
		"Select attackers and a target hex.": "选择进攻单位与目标格。",
		"Select attackers.": "选择进攻单位。",
		"Combat phase -- done.": "战斗阶段 —— 已完成。",
		"Choose Luftwaffe support -- done.": "选择空军支援 —— 已完成。",
		"Combat had no effect.": "本次战斗没有效果。",
		"Assign losses -- done.": "分配损失 —— 已完成。",
		"Retreat -- done.": "撤退 —— 已完成。",
		"Select a unit to retreat.": "选择要撤退的单位。",
		"Advance -- done.": "推进 —— 已完成。",
		"Select a unit to advance.": "选择要推进的单位。",

		// --- 战报里的整句 ---
		"Luftwaffe committed.": "空军已投入。",
		"Attack at less than 1:1 -- cannot attack.": "攻击比低于 1:1 —— 无法进攻。",
		"Supreme Command Order converted retreat to losses.": "最高统帅部命令：撤退改为损失。",
		"Defender Losses:": "防守方损失：",
		"Attacker Losses:": "进攻方损失：",
		"Retreat:": "撤退：",
		"Advance:": "推进：",
		"Airborne Bridgehead destroyed!": "空降桥头堡被摧毁！",
		"Supply Chit added to the cup.": "补给签已放入杯中。",
		"Swamp: 1L": "沼泽：1 列左移",
		"Rough: 1L": "崎岖：1 列左移",
		"Major City: 2L": "主要城市：2 列左移",
		"Town: 1L": "城镇：1 列左移",
	}

	// 模板句：{数字} / {名称} 用正则捕获后重组
	const PATTERNS = [
		// --- 提示 ---
		[/^Draw (\d+) Luftwaffe markers\.$/, "抽取 $1 个空军标记。"],
		[/^Place security divisions in major cities -- (\d+) remaining\.$/, "在主要城市布置治安师 —— 还剩 $1 个。"],
		[/^Select a command chit -- (\d+) remaining\.$/, "选择一张指挥签 —— 还剩 $1 张。"],
		[/^Add a command chit to the cup -- (\d+) remaining\.$/, "将一张指挥签放入杯中 —— 还剩 $1 张。"],
		[/^Add a command chit to the cup -- (\d+) remaining$/, "将一张指挥签放入杯中 —— 还剩 $1 张。"],
		[/^Add (.+) to the cup or hold in hand\.$/, "将「$1」放入杯中或留在手里。"],
		[/^Drew (.+) -- play OKH interrupt chit or pass\.$/, "抽到「$1」—— 可打出 OKH 打断签，或跳过。"],
		[/^OKH interrupt -- activate an HQ or activate (\d+) units with OKH command\.$/, "OKH 打断 —— 激活一个指挥部，或用 OKH 命令激活 $1 个单位。"],
		[/^OKH -- negotiate with Supreme Command \((\d+) points\), or activate an HQ or unit\.$/, "OKH —— 与最高统帅部谈判（$1 点），或激活一个指挥部/单位。"],
		[/^OKH Command -- activate (\d+) more units\.$/, "OKH 命令 —— 再激活 $1 个单位。"],
		[/^OKH Command -- done\.$/, "OKH 命令 —— 已完成。"],
		[/^OKH Negotiation \((\d+) points\) -- request reinforcements or lift the Supreme Command Order from a city\.$/, "OKH 谈判（$1 点）—— 请求增援，或解除某座城市上的最高统帅部命令。"],
		[/^OKH Negotiation \((\d+) points\) -- request reinforcements\.$/, "OKH 谈判（$1 点）—— 请求增援。"],
		[/^OKH Negotiation -- done\.$/, "OKH 谈判 —— 已完成。"],
		[/^Choose unit to replace with (.+)\.$/, "选择要用「$1」替换的单位。"],
		[/^No valid location to place (.+)\.$/, "没有可放置「$1」的合法位置。"],
		[/^Place (.+)\.$/, "放置「$1」。"],
		[/^(.+) chit -- activate (.+)\.$/, "「$1」签 —— 激活 $2。"],
		[/^(.+) chit -- activate an HQ\.$/, "「$1」签 —— 激活一个指挥部。"],
		[/^Relocate (.+) -- select destination hex\.$/, "转移「$1」—— 选择目标格。"],
		[/^Relocate (.+) -- select destination hex\.$/, "转移「$1」—— 选择目标格。"],
		[/^(Strategic move|Move) (.+) -- (\d+) MPs\.$/, "$1「$2」—— $3 点移动力。"],
		[/^(Strategic move|Move) (.+) -- no possible destinations\.$/, "$1「$2」—— 没有可去的格子。"],
		[/^Attack (.+) (.+)\.$/, "进攻 $1 $2。"],
		[/^Choose Luftwaffe support at (.+) (.+)\.$/, "在 $1 $2 选择空军支援。"],
		[/^Assign losses -- (\d+) remaining\.$/, "分配损失 —— 还剩 $1 个。"],
		[/^Retreat (.+) (\d+) hexes\.$/, "「$1」撤退 $2 格。"],
		[/^(.+) cannot retreat and must be relocated\.$/, "「$1」无法撤退，必须转移。"],
		[/^(.+) cannot retreat and must be eliminated\.$/, "「$1」无法撤退，必须消灭。"],
		[/^Advance (.+)\.$/, "推进「$1」。"],
		[/^Waiting for (.+?) to (.+)\.$/, "等待 $1 $2。"],
		[/^Waiting for (.+)\.$/, "等待 $1。"],
		// --- 战报 ---
		[/^(.+) relocated to (.+)\.$/, "$1 转移到 $2。"],
		[/^Handicap: (.+) \((.+) — Soviets need (\d+) VP to win, effectively (-?\d+) this game\)\.$/, "开局让分：$1（$2 —— 本局苏军需 $4 分获胜，基础门槛 $3 分）。"],
		[/^Handicap: Soviet Union starts with (-?\d+) VP \((.+) — (\d+) VP needed to win\)\.$/, "开局让分：苏军起始拥有 $1 点胜利分（$2 —— 需 $3 分获胜）。"],
		[/^(.+) replaced by (.+)\.$/, "$1 被 $2 替换。"],
		[/^Turn (\d+)$/, "第 $1 回合"],
		// 战斗判定（print_attack_odds 的输出带 <tt> 标签，原样保留）
		[/^with (\d+):(\d+)([^<]*) is less than 1:1 -- cannot attack$/, "兵力 $1:$2$3 低于 1:1 —— 无法进攻"],
		[/^with (\d+):(\d+)([^<]*) on (.+?) column (<tt>.*<\/tt>)$/, "兵力 $1:$2$3，使用「$4」列 $5"],
		[/^Attack (.+) with (\d+):(\d+)([^<]*) is less than 1:1 -- cannot attack$/, "进攻 $1：兵力 $2:$3$4 低于 1:1 —— 无法进攻"],
		[/^Attack (.+) with (\d+):(\d+) on (.+?) column (<tt>.*<\/tt>)$/, "进攻 $1：兵力 $2:$3，使用「$4」列 $5"],
		// 顺序敏感：Ratio 必须排在通用箭头规则之前，否则会被 "(.+) -> (.+)" 先吃掉
		[/^Ratio: (.+?):(.+?) -> (.+)$/, "兵力比：$1:$2 → $3"],
		// 掷骰行：`<die>roll + drm × Col -> Result`
		[/^(.*?) \xd7 (.+?) -> (.+)$/, "$1 × $2 → $3"],
		[/^(.+) -> (.+)$/, "$1 → $2"],
		[/^(\d+) Luftwaffe markers available\.$/, "$1 个空军标记可用。"],
		[/^(.+) added (\d+) chits to the cup\.$/, "$1 将 $2 张签放入杯中。"],
		[/^(.+) held (\d+) chits in hand\.$/, "$1 将 $2 张签留在手中。"],
		[/^(.+) added a held chit to the cup\.$/, "$1 将一张手中的签放入杯中。"],
		[/^(.+) drawn from the cup\.$/, "从杯中抽出「$1」。"],
		[/^(.+) interrupted with (.+) chit\.$/, "$1 用「$2」签打断。"],
		[/^Activated (.+)\.$/, "激活 $1。"],
		[/^Supreme Command Order lifted from (.+)\.$/, "已解除 $1 上的最高统帅部命令。"],
		[/^(.+) replaced (.+) in (.+)\.$/, "$1 在 $3 替换了 $2。"],
		[/^(.+) placed in (.+)\.$/, "$1 放置在 $2。"],
		[/^(.+) is isolated\.$/, "$1 被孤立。"],
		[/^(.+) is out of supply\.$/, "$1 补给中断。"],
		[/^(.+) is in supply\.$/, "$1 补给正常。"],
		[/^Airborne Bridgehead placed in (.+)\.$/, "空降桥头堡放置在 $1。"],
		[/^Attackers: (.+)$/, "进攻方：$1"],
		[/^Defenders: (.+)$/, "防守方：$1"],
		[/^Luftwaffe: (\d+)R$/, "空军：$1 列右移"],
		[/^Luftwaffe: (\d+) DRM$/, "空军：$1 骰点修正"],
		[/^Soviet VP: ([+-]?\d+)$/, "苏军胜利分：$1"],
		[/^Soviet VP: ([+-]?\d+) \((\d+)\)$/, "苏军胜利分：$1（$2）"],
		[/^Axis recaptured (.+)\.$/, "轴心夺回 $1。"],
		[/^Soviets captured (.+)\.$/, "苏军占领 $1。"],
		[/^(.+) captured by Soviets\.$/, "$1 被苏军占领。"],
	]

	// 角色名（数据里是英文，显示时译成中文）
	const ROLE_ZH = {
		"Axis": "轴心",
		"Soviet Union": "苏联",
		"German": "德军",
		"Soviet": "苏军",
	}

	// 战报里的小标题
	const LOG_HEADS = {
		"Turn": "回合",
		"Turn End Phase": "回合结束阶段",
		"Victory Determination": "胜负判定",
		"Action Phase": "行动阶段",
		"Chit Draw": "抽取指挥签",
		"Luftwaffe Reorganization Phase": "空军整备阶段",
		"Security division placement": "治安师布置",
		"Command Chit Selection Phase": "指挥签选择阶段",
		"Soviet HQ Conversion": "苏军指挥部改编",
	}

	// 模板捕获组里可能出现的英文短语（替换进占位符后再译一次）
	const PHRASE_ZH = {
		"Move": "移动",
		"Strategic move": "战略移动",
		"Supply": "补给",
		"Airborne": "空降",
		"Stavka": "最高统帅部",
		"OKH": "OKH",
	}

	// 「等待 X 做某事」里的动作短语（= rules.js 里全部 22 条 procedure 的 inactive 文案）
	const ACTIONS_ZH = {
		"draw Luftwaffe chits": "抽取空军标记",
		"place security divisions": "布置治安师",
		"activate HQ for special turn 1 combat phase": "为第 1 回合特殊战斗阶段激活指挥部",
		"select command chits": "选择指挥签",
		"draw a command chit": "抽取指挥签",
		"add a held chit to the cup": "将手中的签放入杯中",
		"play an interrupt chit or pass": "打出打断签或跳过",
		"execute Stavka chit": "执行最高统帅部签",
		"execute OKH chit": "执行 OKH 签",
		"place reinforcement": "放置增援",
		"place reinforcements": "放置增援",
		"execute Supply chit": "执行补给签",
		"execute Airborne chit": "执行空降签",
		"choose action mode": "选择行动模式",
		"move activated units": "移动已激活单位",
		"conduct combat": "进行战斗",
		"choose Luftwaffe support": "选择空军支援",
		"confirm combat result": "确认战斗结果",
		"assign defender losses": "分配防守方损失",
		"assign attacker losses": "分配进攻方损失",
		"relocate HQ": "转移指挥部",
		"retreat": "撤退",
		"advance": "推进",
		// 兜底/历史
		"update supply": "更新补给",
		"place the Airborne Bridgehead marker": "放置空降桥头堡标记",
		"activate an HQ": "激活指挥部",
		"move a unit": "移动单位",
		"select attackers": "选择进攻单位",
		"assign losses": "分配损失",
		"relocate": "转移",
		"eliminate": "消灭",
		"choose an option": "选择选项",
		"done": "完成",
	}

	/* ========================================================================
	 * 翻译核心
	 * ======================================================================*/

	function translate_roles(s) {
		let out = s
		// 先译动作短语（"draw a command chit"），再译角色名
		if (ACTIONS_ZH[out] !== undefined)
			out = ACTIONS_ZH[out]
		// 长名优先，避免 "Soviet Union" 被 "Soviet" 提前吃掉
		const keys = Object.keys(ROLE_ZH).sort((a, b) => b.length - a.length)
		for (const k of keys) {
			if (out === k) {
				out = ROLE_ZH[k]
				break
			}
			out = out.split(k).join(ROLE_ZH[k])
		}
		// "Axis and Soviet Union" -> "轴心 和 苏联"
		out = out.split(" and ").join(" 和 ")
		return out
	}

	// 把一个英文句子译成中文；任何未命中都原样返回
	function tr(s) {
		if (typeof s !== "string" || s === "")
			return s
		if (EXACT[s] !== undefined)
			return EXACT[s]

		// 面板/日志小标题（可能带 .h1 / .h2 / .h3 前缀，调用方已剥离）
		if (LOG_HEADS[s] !== undefined)
			return LOG_HEADS[s]

		for (const [re, repl] of PATTERNS) {
			const m = s.match(re)
			if (m) {
				// "Waiting for X to <动作>." —— 第二个捕获组是动作短语，单独查表
				if (/^Waiting for (.+?) to (.+)\.$/.test(s) && m.length >= 3) {
					const who = translate_roles(m[1]).split(" and ").join(" 和 ")
					const act = ACTIONS_ZH[m[2]] || m[2]
					return "等待 " + who + " " + act + "。"
				}
				let out = repl
				for (let i = m.length - 1; i >= 1; --i) {
					// 捕获组本身也可能是个英文短语（如 "Move" / "Strategic move"），先单独译一次
					const raw = m[i]
					const sub = PHRASE_ZH[raw] || raw
					out = out.split("$" + i).join(sub)
				}
				// 捕获组里若含角色名/单位名，逐段译角色名
				return translate_roles(out)
			}
		}

		// 没命中整句，至少把角色名换掉（"Waiting for Axis." 这类）
		return translate_roles(s)
	}

	/* ========================================================================
	 * 语言状态
	 * ======================================================================*/

	// 当前的 title_id：优先 params（client.js 的全局），其次从 URL 推
	function title_id() {
		try {
			if (typeof params !== "undefined" && params && params.title_id)
				return params.title_id
		} catch (e) { /* 忽略 */ }
		try {
			if (window.params && window.params.title_id)
				return window.params.title_id
		} catch (e) { /* 忽略 */ }
		try {
			return window.location.pathname.split("/")[1] || "traces-of-war"
		} catch (e) { /* 忽略 */ }
		return "traces-of-war"
	}

	// 语言偏好自己直接读写 localStorage，不依赖 world.js 是否已加载完 ——
	// 否则会踩到 "get_preference 还不存在" 的时序问题。
	function pref_key() {
		return title_id() + "/ui_lang"
	}

	function lang() {
		try {
			// 先问 world.js 的 get_preference（它做了 JSON 解析与 fallback）
			if (typeof window.get_preference === "function") {
				const v = window.get_preference("ui_lang", LANG_KEY_FALLBACK)
				return v === "en" ? "en" : "zh"
			}
			if (typeof get_preference === "function") {
				const v = get_preference("ui_lang", LANG_KEY_FALLBACK)
				return v === "en" ? "en" : "zh"
			}
		} catch (e) { /* 落到下面直接读 */ }
		try {
			const raw = window.localStorage.getItem(pref_key())
			if (raw) {
				const v = JSON.parse(raw)
				return v === "en" ? "en" : "zh"
			}
		} catch (e) { /* 忽略 */ }
		return LANG_KEY_FALLBACK
	}

	function set_lang_direct(v) {
		const want = v === "en" ? "en" : "zh"
		try {
			window.localStorage.setItem(pref_key(), JSON.stringify(want))
			// 页面上的单选框也跟着同步，免得刷新前后不一致
			const inputs = document.querySelectorAll('input[name="ui_lang"]')
			for (const input of inputs)
				input.checked = (input.value === want)
		} catch (e) { /* 忽略 */ }
		try { localize_dom() } catch (e) { /* 忽略 */ }
		try { if (typeof window.on_update === "function") window.on_update() } catch (e) { /* 忽略 */ }
		return want
	}

	function zh_on() {
		return lang() === "zh"
	}

	/* ========================================================================
	 * 安装：包 on_prompt / on_update / 按钮标签
	 * ======================================================================*/

	function install() {
		// --- 1. 侧边栏提示语：包一层 on_prompt ---
		const orig_on_prompt = window.on_prompt
		window.on_prompt = function (text) {
			const out = typeof orig_on_prompt === "function" ? orig_on_prompt.apply(this, arguments) : text
			// on_prompt 会做 HTML 转义（escape_text），所以这里译的是转义后的串。
			// 我们的词典全是纯 ASCII/普通字符，转义不影响匹配；失败就返回原文。
			if (!zh_on())
				return out
			const plain = String(out)
			const t = tr(plain)
			return t === plain ? out : t
		}

		// --- 2. 战报日志：包一层 on_log ---
		// on_log 返回的是一个 DOM 节点（已经 escape_text 过）。我们在它生成后
		// 把 textContent 再译一遍；只处理纯文本行，不碰 .h1/.h2 之类已带样式的标题
		// （那些也在词典里，走同一套翻译）。
		const orig_on_log = window.on_log
		window.on_log = function (text, ix) {
			const el = typeof orig_on_log === "function" ? orig_on_log.apply(this, arguments) : null
			if (!el || !zh_on())
				return el
			try {
				const raw = String(text == null ? "" : text)
				// 跳过纯控制行（分组框、空行），它们没有可读文本
				if (raw === "}" || raw === "")
					return el
				// 剥掉 ToW 的日志前缀再译，译完不加回去（前缀只影响样式，已由 on_log 处理）
				const bare = raw.replace(/^(>>|>|#ax|#su|\.h1|\.h2|\.h3)\s*/, "")
				if (!bare)
					return el
				const t = tr(bare)
				if (t !== bare)
					el.innerHTML = escape_for_html(t)
			} catch (e) { /* 汉化失败就保留原文 */ }
			return el
		}

		// --- 3. 面板标题 + 齿轮菜单 + 按钮 + 静态 DOM ---
		const orig_on_update = window.on_update
		window.on_update = function () {
			const r = typeof orig_on_update === "function" ? orig_on_update.apply(this, arguments) : undefined
			try { localize_dom() } catch (e) { /* 不能因为汉化把对局弄坏 */ }
			return r
		}

		// 首次进入就跑一遍
		try { localize_dom() } catch (e) { /* 忽略 */ }
	}

	// 最小 HTML 转义（日志文本里可能带 < > &）
	function escape_for_html(s) {
		return String(s)
			.split("&").join("&amp;")
			.split("<").join("&lt;")
			.split(">").join("&gt;")
	}

	// 需要翻译的静态节点：选择器 -> 词典 key
	const STATIC_NODES = [
		["#available_chits .panel-head", "Available Chits"],
		["#chit_cup .panel-head", "Chit Cup"],
		["#axis_hand .panel-head", "Axis Hand"],
		["#luftwaffe_hand .panel-head", "Available Luftwaffe"],
	]

	// 文档标题（浏览器标签页）
	const TITLE_EN = "TRACES OF WAR"
	const TITLE_ZH = "战争痕迹"

	// 齿轮菜单项（文本节点，含 <a> 的用 textContent 覆盖会破坏链接，故只改纯文本项）
	const MENU_ITEMS = [
		['#toolbar menu a[href="info/rules.html"]', "Rulebook"],
		['#toolbar menu a[href="info/player_aid.html"]', "Player Aid"],
	]

	function localize_dom() {
		const zhNow = zh_on()

		// 浏览器标签页标题
		try {
			if (zhNow) {
				if (document.title === TITLE_EN || (document.title && document.title.indexOf(TITLE_ZH) < 0 && /^TRACES OF WAR/i.test(document.title)))
					document.title = TITLE_ZH
			} else if (document.title === TITLE_ZH) {
				document.title = TITLE_EN
			}
		} catch (e) { /* 忽略 */ }

		for (const [sel, key] of STATIC_NODES) {
			const el = document.querySelector(sel)
			if (!el)
				continue
			if (zhNow) {
				if (!el.dataset.towEn)
					el.dataset.towEn = el.textContent
				el.textContent = EXACT[key] || key
			} else if (el.dataset.towEn) {
				el.textContent = el.dataset.towEn
			}
		}

		for (const [sel, key] of MENU_ITEMS) {
			const el = document.querySelector(sel)
			if (!el)
				continue
			if (zhNow) {
				if (!el.dataset.towEn)
					el.dataset.towEn = el.textContent
				el.textContent = EXACT[key] || key
			} else if (el.dataset.towEn) {
				el.textContent = el.dataset.towEn
			}
		}

		// Mouse-focus 复选框的可见文字是 label 里的文本节点
		const mf = document.querySelector('#toolbar input[name="mouse_focus"]')
		if (mf && mf.parentElement) {
			const lab = mf.parentElement
			if (zhNow) {
				if (!lab.dataset.towEn)
					lab.dataset.towEn = lab.textContent
				lab.textContent = EXACT["Mouse-focus"]
				lab.insertBefore(mf, lab.firstChild)
			} else if (lab.dataset.towEn) {
				lab.textContent = lab.dataset.towEn
				lab.insertBefore(mf, lab.firstChild)
			}
		}

		// 按钮标签：common/client.js 生成后文字在 button 上，按 action 名对应
		if (typeof window.document !== "undefined") {
			for (const [action, zhText] of Object.entries(BUTTON_ZH)) {
				const btn = document.getElementById(action + "_button")
				if (!btn)
					continue
				if (zhNow) {
					if (!btn.dataset.towEn)
						btn.dataset.towEn = btn.textContent
					if (btn.textContent !== zhText)
						btn.textContent = zhText
				} else if (btn.dataset.towEn) {
					if (btn.textContent !== btn.dataset.towEn)
						btn.textContent = btn.dataset.towEn
				}
			}
		}
	}

	// action 名 -> 中文按钮文字（与 play.js 里 action_button 的英文一一对应）
	const BUTTON_ZH = {
		attack: EXACT["Attack"],
		no_attack: EXACT["No Attack"],
		confirm_end_combat: EXACT["End Combat Phase"],
		end_combat: EXACT["End Combat Phase"],
		end_movement: EXACT["End Movement Phase"],
		draw: EXACT["Draw"],
		relocate: EXACT["Relocate"],
		movement: EXACT["Movement-Combat"],
		combat: EXACT["Combat-Movement"],
		eliminate: EXACT["Eliminate"],
		stop: EXACT["Stop"],
		cup: EXACT["Cup"],
		hand: EXACT["Hand"],
		next: EXACT["Next"],
		done: EXACT["Done"],
		pass: EXACT["Pass"],
		undo: EXACT["Undo"],
	}

	/* ========================================================================
	 * 对外接口
	 * ======================================================================*/

	window.tow_zh = {
		tr: tr,
		enabled: zh_on,
		lang: lang,
		// 供调试/脚本调用：切语言并按新语言重刷界面
		set_lang(v) {
			return set_lang_direct(v)
		},
		localize_dom: localize_dom,
		_exact: EXACT,
		_patterns: PATTERNS.length,
	}

	// zh.js 是 defer 加载的，执行时 DOM 已解析完 —— 立刻装，不要等 DOMContentLoaded，
	// 否则首帧会先闪一下英文再变中文。
	try {
		install()
	} catch (e) {
		// 任何意外都不能影响对局：退化成纯英文
		try { console.warn("[tow-zh] install failed, falling back to English:", e) } catch (e2) { }
	}
})()
