"use strict"

const ROLES = [ "Soviet Union", "Axis" ]
const R_SOVIET = 0
const R_AXIS = 1
const SCENARIOS = [ "Campaign", "Race to the Dnipro" ]

var G, R, V, L, P = {}

const data = require("./data.js")
const hex_map = require("./hex_map.js")

// === Constants ===

const AXIS = "axis"
const SOVIET = "soviet"

const all_chits = Array.from(data.chits, (_,ix) => ix)
const all_axis_chits = all_chits.filter((c) => data.chits[c].side === AXIS)
const all_soviet_chits = all_chits.filter((c) => data.chits[c].side === SOVIET)
const all_units = Array.from(data.units, (_,ix) => ix)
const all_axis_units = all_units.filter((u) => data.units[u].side === AXIS)
const all_soviet_units = all_units.filter((u) => data.units[u].side === SOVIET)
const all_hqs = all_units.filter((u) => data.units[u].type === "hq")
const all_axis_hqs = all_hqs.filter((u) => data.units[u].side === AXIS)
const all_soviet_hqs = all_hqs.filter((u) => data.units[u].side === SOVIET)
const AIRBORNE_UNIT = data.units.findIndex(u => u.id === "18G")

const STAVKA_CHIT = data.chits.findIndex(c => c.name === "Stavka")
const OKH_CHIT_1 = data.chits.findIndex(c => c.name === "OKH")
const OKH_CHIT_2 = data.chits.findLastIndex(c => c.name === "OKH")
const REINFORCEMENT_CHIT = data.chits.findIndex(c => c.name === "Reinforcements")
const AIRBORNE_CHIT = data.chits.findIndex(c => c.name === "Airborne")
const SUPPLY_CHIT = data.chits.findIndex(c => c.name === "Supply")

const AIRBORNE_NOT_PLACED = -1
const AIRBORNE_DESTROYED = -2

const SCO_LIFT_COST = 3
const PANZER_REINF_COST = 2
const INF_REINF_COST = 1
const MINOR_REINF_COST = 0.5

// === Data Helpers ===

function get_unit_move(u) {
	const unit = data.units[u]
	return set_has(G.reduced, u) ? unit.move_r : unit.move
}

function get_unit_attack(u) {
	const unit = data.units[u]
	let factors = set_has(G.reduced, u) ? unit.att_r : unit.att
	if (set_has(G.oos, u) || set_has(G.isolated, u))
		factors = Math.max(0, factors-2)
	return factors
}

function get_unit_defense(u) {
	const unit = data.units[u]
	let factors = set_has(G.reduced, u) ? unit.def_r : unit.def
	if (set_has(G.isolated, u))
		factors = Math.max(0, factors-2)
	return factors
}

function get_unit_side(u) {
	return data.units[u].side
}

function is_axis_unit(u) {
	return data.units[u].side === AXIS
}

function enemy_side(side) {
	return side === AXIS ? SOVIET : AXIS
}

function is_hq(u) {
	const unit = data.units[u]
	if (!unit)
		return false
	return unit.type === 'hq'
}

function get_unit_steps(u) {
	if (data.units[u].att_r === undefined || set_has(G.reduced, u))
		return 1
	return 2
}

function is_unit_supplied(u) {
	return !set_has(G.oos, u) && !set_has(G.isolated, u)
}

// === Map Helpers ===
function contains_unit_of_side(hex, side) {
	const units = side === AXIS ? all_axis_units : all_soviet_units
	return units.some(u => G.location[u] === hex)
}

function get_units_in_hex(hex) {
	return all_units.filter(u => G.location[u] === hex)
}

const MAX_REGULAR_UNITS_PER_HEX = 2
const MAX_HQS_PER_HEX = 1

function is_hex_overstacked(hex) {
	const units = get_units_in_hex(hex)
	return is_overstacked(units)
}

function is_overstacked(units) {
	let count_regular_units = 0
	let count_hqs = 0
	for (let u of units) {
		if (is_hq(u))
			count_hqs++
		else
			count_regular_units++

		if (count_regular_units > MAX_REGULAR_UNITS_PER_HEX || count_hqs > MAX_HQS_PER_HEX)
			return true
	}
	return false
}

function hex_distance(h1, h2) {
	let h1c = h1 % 100
	let h2c = h2 % 100
	let h1y = h1 / 100 | 0
	let h2y = h2 / 100 | 0
	let h1x = h1c - (h1y >> 1)
	let h2x = h2c - (h2y >> 1)
	let h1z = -h1x - h1y
	let h2z = -h2x - h2y
	return Math.max(Math.abs(h2x-h1x), Math.abs(h2y-h1y), Math.abs(h2z-h1z))
}

const HQ_RELOCATION_MIN_DISTANCE = 5

function get_hq_relocation_options(u) {
	const side = get_unit_side(u)
	const supplied_hexes = search_supplied_hexes(side)
	const from = G.location[u]
	let options = []
	hex_map.for_each_hex(h => {
		if (hex_distance(from, h) < HQ_RELOCATION_MIN_DISTANCE)
			return
		if (is_zoc(h, enemy_side(side)))
			return
		if (!set_has(supplied_hexes, h))
			return
		// Check HQ stacking limit
		if (get_units_in_hex(h).filter(eu => is_hq(eu) && eu !== u).length >= MAX_HQS_PER_HEX)
			return
		options.push(h)
	})
	return options
}

function relocate_hq(u, h) {
	log(`${unit_name(u)} relocated to ${hex_name(h)}.`)
	G.location[u] = h
	if (is_axis_unit(u))
		G.axis_relocations++
	else
		G.soviet_relocations++
	update_vp()
}

// === Setup ===

/*
 * 开局让分（房主在创建对局时填写，见 create.html 的两个字段）。
 *
 * 双方各自一个让分：
 *   vp_handicap_soviet —— 苏军让分：苏军胜利所需的 VP 门槛不变，但开局即拥有这些 VP
 *   vp_handicap_axis   —— 轴心让分：等价于**降低**苏军所需 VP（轴心占了便宜）
 *
 * 内部只存一个净偏移 net = soviet - axis，直接叠加在累计 VP 上：
 *   苏军让 10  -> 苏军开局 +10
 *   轴心让 10  -> 苏军开局 -10（等于门槛提高 10）
 *   两边都让 10 -> 抵消为 0
 *
 * 为什么不能直接写 G.soviet_vp：update_vp() 每次都是从 0 重新累计（跨河点、
 * 城市、消灭单位…），然后整体覆盖 G.soviet_vp。所以让分值必须作为**常量偏移**，
 * 在每次重算后叠加，否则第一回合就被抹掉。
 *
 * 兼容旧对局：早期只有 vp_handicap 一个字段（语义=给苏军），继续认它。
 *
 * 输入防御：表单可能送来字符串、空串、NaN、小数、超大数。这里统一收口成
 * 非负整数并夹在 [0, LIMIT]，避免出现"苏军让 -5 分"这种没意义的输入。
 */
const VP_HANDICAP_LIMIT = 200

function parse_vp_handicap(raw) {
	if (raw === undefined || raw === null || raw === "")
		return 0
	if (typeof raw === "boolean")
		return 0
	const n = Number(raw)
	if (!Number.isFinite(n))
		return 0
	const i = Math.trunc(n)
	if (i <= 0)
		return 0
	if (i > VP_HANDICAP_LIMIT)
		return VP_HANDICAP_LIMIT
	return i
}

function on_setup(scenario, options) {
	G.active = R_AXIS
	G.scenario = scenario
	G.turn = 1
	G.upgrade_hqs = options.upgrade_hqs ? 1 : 0

	// 双方让分。旧字段 vp_handicap 视为"给苏军"，保持老对局可复现。
	const h_soviet = parse_vp_handicap(options.vp_handicap_soviet) ||
		parse_vp_handicap(options.vp_handicap)
	const h_axis = parse_vp_handicap(options.vp_handicap_axis)
	G.handicap_soviet = h_soviet
	G.handicap_axis = h_axis
	// 净偏移：苏军让分加，轴心让分减
	G.vp_handicap = h_soviet - h_axis

	// Location -1 is off map, locations 1 - 100 are reinforcement and other "spaces", 101+ are hex locations
	G.location = new Array(data.units.length).fill(-1)
	G.reduced = []
	G.eliminated = []
	G.oos = []
	G.isolated = []
	G.axis_relocations = 0
	G.soviet_relocations = 0

	G.selected = []

	G.chit_pool = []
	G.axis_held_chits = []
	G.executed_chits = []
	G.active_chit = -1

	G.cps_controlled = [] // For testing game rules that rely on captured crossing points: [1826, 1827, 2322]
	G.soviet_cities = []
	G.sco_cities = hex_map.cities.slice()
	G.airborne_hex = AIRBORNE_NOT_PLACED

	G.soviet_vp = G.vp_handicap || 0

	G.reinf_round = 0

	G.luftwaffe_hand = []
	G.luftwaffe_used = []
	G.luftwaffe_active = []

	set_up_units()
	set_up_reinforcements()

	// 让分开局说明（双方都没让分就不写，避免正常对局多一行噪音）
	if (G.handicap_soviet || G.handicap_axis) {
		const parts = []
		if (G.handicap_soviet)
			parts.push(`Soviet +${G.handicap_soviet} VP`)
		if (G.handicap_axis)
			parts.push(`Axis +${G.handicap_axis}`)
		log(`Handicap: ${parts.join(", ")} (${G.scenario} — Soviets need ${handicap_target()} VP to win, effectively ${handicap_target() - G.vp_handicap} this game).`)
	}

	call("main")
}

// 当前剧本的苏军胜利门槛（未计入让分），仅用于让分日志文案
function handicap_target() {
	return G.scenario === "Race to the Dnipro" ? 50 : 65
}

function set_up_units() {
	for (let i = 0; i < data.units.length; ++i) {
		let unit = data.units[i]
		if (unit.setup >= hex_map.first_hex && unit.setup <= hex_map.last_hex) {
			G.location[i] = unit.setup
		}
	}
}

const MIN_SOVIET_REINF_SPACE = 6
const MAX_SOVIET_REINF_SPACE = 60
const MAX_AXIS_REINF_SPACE = 100
function set_up_reinforcements() {
	for (let s = MIN_SOVIET_REINF_SPACE; s <= MAX_AXIS_REINF_SPACE; ++s) {
		const side = s <= MAX_SOVIET_REINF_SPACE ? SOVIET : AXIS
		const unit_id = data.spaces[s].unit
		if (!unit_id)
			continue
		const u = data.units.findIndex(unit => unit.id === unit_id && unit.side === side && unit.reinf)
		if (u >= 0)
			G.location[u] = s
	}
}

// === View ===

function on_view(is_replay) {
	V.active_role = G.active
	V.turn = G.turn
	V.location = G.location
	V.reduced = G.reduced
	V.oos = G.oos
	V.isolated = G.isolated
	V.selected = G.selected
	V.cps_controlled = G.cps_controlled
	V.soviet_cities = G.soviet_cities
	V.sco_cities = G.sco_cities
	V.airborne_hex = G.airborne_hex
	V.soviet_vp = G.soviet_vp
	V.vp_handicap = G.vp_handicap || 0
	V.handicap_soviet = G.handicap_soviet || 0
	V.handicap_axis = G.handicap_axis || 0
	V.vp_target = handicap_target() - (G.vp_handicap || 0)

	if (R === R_AXIS) {
		V.axis_held_chits = G.axis_held_chits
		V.chit_pool = G.chit_pool.map(c => { if (data.chits[c].side === SOVIET) return -1; return c })
		V.luftwaffe_hand = G.luftwaffe_hand
	} else if (R === R_SOVIET) {
		V.axis_held_chits = G.axis_held_chits.map(c => -1)
		V.chit_pool = G.chit_pool.map(c => { if (data.chits[c].side === AXIS) return -1; return c })
	} else {
		V.axis_held_chits = G.axis_held_chits.map(c => -1)
		V.chit_pool = G.chit_pool.map(c => -1)
	}
	V.active_chit = G.active_chit
	V.executed_chits = G.executed_chits
	V.luftwaffe_used = G.luftwaffe_used
	V.luftwaffe_active = G.luftwaffe_active

	V.axis_inactive_chits = []
	V.soviet_inactive_chits = []
	for (let c = 1; c < data.chits.length; ++c) {
		if (c === G.active_chit) continue
		if (set_has(G.axis_held_chits, c)) continue
		if (set_has(G.chit_pool, c)) continue
		if (set_has(G.executed_chits, c)) continue
		if (data.chits[c].side === AXIS)
			V.axis_inactive_chits.push(R === R_AXIS ? c : -1)
		else if (data.chits[c].side === SOVIET)
			V.soviet_inactive_chits.push(R === R_SOVIET ? c : -1)
	}

	V.moving_unit = G.moving_unit
	V.advancing_unit = G.advancing_unit
	V.retreating_unit = G.retreating_unit

	V.target = G.target
	V.attackers = G.attackers
	V.defenders = G.defenders
}

// === Actions and Buttons ===

function action_hex(x) {
	action('hex', x)
}

function action_unit(u) {
	action('unit', u)
}

function action_chit(c) {
	action('chit', c)
}

function action_luftwaffe(l) {
	action('luftwaffe', l)
}

function action_space(s) {
	action('space', s)
}

function button_pass() {
	button('pass')
}

function button_done() {
	button('done')
}

function button_next() {
	button('next')
}

function button_stop() {
	button('stop')
}

// === Sequence of Play ===

P.main = script(`
	eval {
		L.last_turn = get_last_turn()
	}
	for G.turn in 1 to L.last_turn {
		eval { log_h1("Turn " + G.turn) }
		call start_turn
		if (G.turn === 4) {
			call upgrade_soviet_hqs
		}
		if (G.turn === 1) {
			call place_security_divisions
		}
		call luftwaffe_reorganization_phase
		if (G.turn === 1) {
			call soviet_turn_1_combat
		}
		call axis_command_chit_selection_phase
		call soviet_command_chit_selection_phase
		call action_phase
		call turn_end_phase
	}
	call end_game
`)

function get_last_turn() {
	switch (G.scenario) {
		case "Race to the Dnipro":
			return 4
		case "Campaign":
			return 8
	}
	throw new Error(`Unknown Scenario: ${G.scenario}`)
}

// === Maintenance Phases (Luftwaffe Reorganization, Command Chit Selection, Turn End) ===

P.start_turn = function() {
	G.luftwaffe_used.length = 0
	G.luftwaffe_hand.length = 0
	update_crossing_points()
	update_vp()
	end()
}

P.upgrade_soviet_hqs = function() {
	if (G.upgrade_hqs === 1) {
		log_h2("Soviet HQ Conversion")
		all_soviet_hqs.forEach((u) => {
			if (data.units[u].upgrade) {
				let upgrade_unit = data.units[u].upgrade
				log(`${unit_name(u)} replaced by ${unit_name(upgrade_unit)}.`)
				G.location[upgrade_unit] = G.location[u]
				G.location[u] = -1
			}
		})
	}
	end()
}

P.luftwaffe_reorganization_phase = {
	_begin() {
		log_h2("Luftwaffe Reorganization Phase")
		G.active = R_AXIS
		G.luftwaffe_hand = []
		if (num_available_luftwaffe() === 0)
			end()
	},
	inactive: "draw Luftwaffe chits",
	prompt() {
		V.prompt = `Draw ${num_available_luftwaffe()} Luftwaffe markers.`
		button("draw")
	},
	draw() {
		let num_markers = num_available_luftwaffe()
		log(`${num_markers} Luftwaffe markers available.`)
		let all_chits = [0, 1, 2, 3]
		while (num_markers > 0) {
			let i = random(all_chits.length)
			set_add(G.luftwaffe_hand, all_chits[i])
			array_delete(all_chits, i)
			num_markers--
		}
		clear_undo()
		end()
	}
}

function num_available_luftwaffe() {
	let cps = num_soviet_crossing_points()
	return Math.ceil(cps / 2.0)
}

// Even numbered Luftwaffe markers are used for defense; odd numbered for offense
function is_luftwaffe_offense(luftwaffe_marker) {
	return !!(luftwaffe_marker & 1)
}

P.place_security_divisions = {
	_begin() {
		G.active = R_AXIS
		log_h2(`Security division placement`)
	},
	inactive: "place security divisions",
	prompt() {
		let all_security_divisions = all_axis_units.filter(u => data.units[u].type === "security")
		let populated_cities = []
		all_security_divisions.forEach((u) => {
			if (G.location[u] !== -1)
				set_add(populated_cities, G.location[u])
		})

		if (populated_cities.length === 3) {
			V.prompt = "Place security divisions -- done."
			button_done()
		} else {
			V.prompt = `Place security divisions in major cities -- ${3 - populated_cities.length} remaining.`
			hex_map.cities.forEach((city) => {
				if (!set_has(populated_cities, city))
					action_hex(city)
			})
		}
	},
	hex(x) {
		push_undo()
		let security_division = all_axis_units.find((u) => G.location[u] === -1 && data.units[u].type === "security")
		G.location[security_division] = x
		log(`>${hex_name(x)}`)
	},
	done() {
		end()
	}
}

P.soviet_turn_1_combat = {
	_begin() {
		G.active = R_SOVIET
	},
	inactive: "activate HQ for special turn 1 combat phase",
	prompt() {
		V.prompt = "Activate an HQ for the turn 1 combat phase."
		all_soviet_hqs.forEach(action_unit)
	},
	unit(hq) {
		push_undo()
		activate_hq(hq)
		goto('combat_phase')
	}
}

P.axis_command_chit_selection_phase = {
	_begin() {
		log_h2("Command Chit Selection Phase")
		G.active = R_AXIS

		L.selected_chit = -1

		L.to_choose = 5
		if (G.turn === 1)
			L.to_choose = 3
		else if (G.turn === 2)
			L.to_choose = 4

		L.available = all_axis_chits.filter(c => data.chits[c].turn <= G.turn)

		set_add(G.chit_pool, SUPPLY_CHIT)
		log(`Supply Chit added to the cup.`)
	},
	inactive: "select command chits",
	prompt() {
		let selected_chits = G.chit_pool.filter(c => data.chits[c].side === AXIS)
		let remaining_choices = L.to_choose - selected_chits.length - G.axis_held_chits.length
		if (remaining_choices === 0) {
			V.prompt = "Select command chits -- done."
			button("done")
		} else if (L.selected_chit >= 0) {
			V.prompt = `Add ${chit_name(L.selected_chit)} to the cup or hold in hand.`
			button("cup")
			button("hand")
		} else {
			V.prompt = `Select a command chit -- ${remaining_choices} remaining.`
			L.available.forEach(action_chit)
		}

		if (L.selected_chit >= 0)
			V.selected_chit = L.selected_chit
		V.available_chits = L.available
	},
	chit(c) {
		push_undo()
		L.selected_chit = c
	},
	cup() {
		set_delete(L.available, L.selected_chit)
		set_add(G.chit_pool, L.selected_chit)
		L.selected_chit = -1
	},
	hand() {
		set_delete(L.available, L.selected_chit)
		set_add(G.axis_held_chits, L.selected_chit)
		L.selected_chit = -1
	},
	done() {
		log(`${role_name(R_AXIS)} added ${G.chit_pool.filter(c => data.chits[c].side === AXIS).length} chits to the cup.`)
		let held = G.axis_held_chits.length
		if (held > 0)
			log(`${role_name(R_AXIS)} held ${held} chits in hand.`)
		end()
	}
}

P.soviet_command_chit_selection_phase = {
	_begin() {
		G.active = R_SOVIET
		L.available = all_soviet_chits.filter(c => data.chits[c].turn <= G.turn)
		if (G.airborne_hex !== AIRBORNE_NOT_PLACED)
			set_delete(L.available, AIRBORNE_CHIT)
		if (G.reinf_round >= 6)
			set_delete(L.available, REINFORCEMENT_CHIT)
		if (!is_stavka_chit_available(G.turn))
			set_delete(L.available, STAVKA_CHIT)
	},
	inactive: "select command chits",
	prompt() {
		let selected_chits = G.chit_pool.filter(c => data.chits[c].side === SOVIET)
		let remaining_choices = 6 - selected_chits.length
		if (remaining_choices === 0) {
			V.prompt = "Select command chits -- done."
			button("done")
		} else {
			V.prompt = `Add a command chit to the cup -- ${remaining_choices} remaining.`

			let selected_fronts = []
			let stavka_selected = false
			for (let c of selected_chits) {
				if (data.chits[c].front)
					set_add(selected_fronts, data.chits[c].front)
				if (c === STAVKA_CHIT)
					stavka_selected = true
			}

			let num_fronts = selected_fronts.length + (stavka_selected ? 1 : 0)
			L.available.filter(c => {
				return (num_fronts >= 4 || remaining_choices > (4 - num_fronts) || !set_has(selected_fronts, data.chits[c].front))
			}).forEach(action_chit)
		}
		V.available_chits = L.available
	},
	chit(c) {
		push_undo()
		set_delete(L.available, c)
		set_add(G.chit_pool, c)
	},
	done() {
		let num_chits = G.chit_pool.filter(c => data.chits[c].side === SOVIET).length
		log(`${role_name(R_SOVIET)} added ${num_chits} chits to the cup.`)
		end()
	}
}

P.turn_end_phase = script(`
	eval { log_h2("Turn End Phase") }
	call victory_determination
	call turn_advance
`)

P.victory_determination = function () {
	log_h2("Victory Determination")
	log(`Soviet VP: ${G.soviet_vp}`)

	if (G.scenario === "Race to the Dnipro") {
		if (G.turn === 4) {
			if (G.soviet_vp >= 50)
				finish(R_SOVIET, `Soviet Union wins with ${G.soviet_vp} VP!`)
			else
				finish(R_AXIS, `Axis wins! Soviet Union only reached ${G.soviet_vp} of 50 VP.`)
			return
		}
	} else if (G.scenario === "Campaign") {
		if (G.soviet_vp >= 65) {
			finish(R_SOVIET, `Soviet Union wins with ${G.soviet_vp} VP!`)
			return
		} else if (G.turn === 8) {
			finish(R_AXIS, `Axis wins! Soviet Union only reached ${G.soviet_vp} of 65 VP.`)
			return
		}
	}

	end()
}

P.turn_advance = function () {
	G.chit_pool.length = 0
	G.axis_held_chits.length = 0
	G.executed_chits.length = 0
	G.active_chit = -1
	end()
}

P.end_game = function () {
	finish("Draw", "The game ends in a draw.")
}

// === Action Phase ===

P.action_phase = script(`
	eval { log_h2("Action Phase") }
	while (G.chit_pool.length > 0 || G.axis_held_chits.length > 0) {
		call chit_draw
		call check_interrupt_chit
		call execute_chit
		call end_chit_execution
	}
`)

P.chit_draw = {
	_begin() {
		if (G.axis_held_chits.length > 0)
			G.active = R_AXIS
		log_h3("Chit Draw")
	},
	inactive: "draw a command chit",
	prompt() {
		if (R === R_AXIS && G.axis_held_chits.length > 0) {
			G.axis_held_chits.forEach(action_chit)
			if (G.chit_pool.length === 0) {
				V.prompt = "Add a held chit to the cup."
			} else {
				V.prompt = "Draw a command chit or add a held chit to the cup."
				button("draw")
			}
		} else if (G.chit_pool.length === 0) {
			// 杯里没有 chit，但轴心还有手里握着的：这一步只能由轴心把手牌放进杯里。
			// 原先这里落进 else 分支，无条件给出 draw 按钮；随机数对 0 取模得到 NaN，
			// chit_name(NaN) 会抛 "Cannot read properties of undefined (reading 'name')"
			// 直接把整局打断。这里只提示，不给非法按钮。
			V.prompt = "Waiting for the Axis to add a held chit to the cup."
		} else {
			V.prompt = "Draw a command chit."
			button("draw")
		}
	},
	chit(c) {
		push_undo()
		set_delete(G.axis_held_chits, c)
		set_add(G.chit_pool, c)
		log(`${role_name(R_AXIS)} added a held chit to the cup.`)
	},
	draw() {
		// 杯空时不能抽（random(0) 会返回 NaN，后续 chit_name(NaN) 崩）
		if (G.chit_pool.length === 0)
			return end()
		let i = random(G.chit_pool.length)
		let c = G.chit_pool[i]
		G.active_chit = c
		set_delete(G.chit_pool, c)
		log(`${chit_name(c)} drawn from the cup.`)
		G.interrupted = false
		clear_undo()
		end()
	}
}

P.check_interrupt_chit = function() {
	// Cannot interrupt if the drawn chit was OKH, there are no held chits, the turn is 1 (no OKH chits in the
	// game yet), or both OKH chits have been played this turn
	if (G.active_chit === OKH_CHIT_1 ||
		G.active_chit === OKH_CHIT_2 ||
		G.axis_held_chits.length === 0 ||
		G.turn === 1 ||
		(G.executed_chits.some(c => c === OKH_CHIT_1) && G.executed_chits.some(c => c === OKH_CHIT_2)))
		return end()

	goto('axis_interrupt_chit')
}

P.axis_interrupt_chit = {
	_begin() {
		G.active = R_AXIS
	},
	inactive: "play an interrupt chit or pass",
	prompt() {
		let held_okh_chits = G.axis_held_chits.filter(c => data.chits[c].name === "OKH")
		if (held_okh_chits.length > 0) {
			V.prompt = `Drew ${chit_name(G.active_chit)} -- play OKH interrupt chit or pass.`
			held_okh_chits.forEach(action_chit)
		} else {
			V.prompt = "Cannot play interrupt chit -- no OKH chit in hand."
		}
		button("pass")
	},
	chit(c) {
		push_undo()
		set_add(G.chit_pool, G.active_chit)
		set_delete(G.axis_held_chits, c)
		G.active_chit = c
		G.interrupted = true
		log(`${role_name(R_AXIS)} interrupted with ${chit_name(c)} chit.`)
		end()
	},
	pass() {
		end()
	}
}

P.execute_chit = function() {
	if (G.activated)
		G.activated.length = 0
	switch (G.active_chit) {
		case STAVKA_CHIT:
			goto('execute_stavka_chit')
			break
		case OKH_CHIT_1:
		case OKH_CHIT_2:
			goto('execute_okh_chit')
			break
		case REINFORCEMENT_CHIT:
			goto('execute_reinforcement_chit')
			break
		case SUPPLY_CHIT:
			goto('execute_supply_chit')
			break
		case AIRBORNE_CHIT:
			goto('execute_airborne_chit')
			break
		default:
			goto('execute_hq_chit')
			break
	}
}

P.end_chit_execution = function() {
	if (G.active_chit !== -1) {
		set_add(G.executed_chits, G.active_chit)
		G.active_chit = -1
	}
	end()
}

P.execute_stavka_chit = {
	_begin() {
		G.active = R_SOVIET
	},
	inactive: "execute Stavka chit",
	prompt() {
		const hqs = all_soviet_hqs.filter(hq => G.location[hq] >= hex_map.first_hex)
		hqs.forEach(action_unit)
		if (hqs.length > 0)
			V.prompt = "Stavka -- activate any HQ."
		else {
			V.prompt = "Stavka -- no HQ available."
			button_done()
		}
	},
	unit(u) {
		push_undo()
		log(`Activated ${unit_name(u)}.`)
		activate_hq(u)
		goto('choose_action_mode')
	},
	done() {
		end()
	}
}

function get_okh_negotiation_points() {
	let cps = num_soviet_crossing_points()
	if (cps >= 7) return 5.5
	if (cps >= 5) return 5
	if (cps >= 3) return 4.5
	if (cps >= 1) return 4
	return 3
}

function get_okh_unit_command_count() {
	let cps = num_soviet_crossing_points()
	if (cps >= 7) return 10
	if (cps >= 5) return 9
	if (cps >= 3) return 8
	if (cps >= 1) return 7
	return 6
}

function is_stavka_chit_available(turn) {
	if (turn < 5) return false
	let cps = num_soviet_crossing_points()
	switch (turn) {
		case 5:
			return cps === 0
		case 6:
			return cps <= 1
		case 7:
			return cps <= 3
		case 8:
			return cps <= 5
	}
	return false
}

function get_reinforcement_cost(u) {
	switch (data.units[u].reinf) {
		case "AR": return 0.5
		case "IR": return 1
		case "PR": return 2
	}
	throw new Error(`Axis reinforcement does not have a reinforcement type: ${u} - ${unit_name(u)}`)
}

function get_available_axis_reinforcements(negotiation_points) {
	return all_axis_units.filter(unit => {
		return G.location[unit] !== -1 && G.location[unit] < hex_map.first_hex && negotiation_points >= get_reinforcement_cost(unit)
	})
}

const OKH_MODE_UNDECIDED = 0
const OKH_MODE_NEGOTIATION = 1
const OKH_MODE_COMMAND = 2
// HQ "mode" doesn't need to be flagged because selecting an HQ will transition out of the 'execute_okh_chit' state

P.execute_okh_chit = {
	_begin() {
		G.active = R_AXIS
		L.mode = OKH_MODE_UNDECIDED
		L.can_negotiate = !G.interrupted
		L.unit_commands = get_okh_unit_command_count()
		L.negotiation_points = get_okh_negotiation_points()
	},
	inactive: "execute OKH chit",
	prompt() {
		let can_lift_sco = false
		let can_request_reinforcements = false
		let can_activate_units = false

		if (L.mode === OKH_MODE_NEGOTIATION || (L.mode === OKH_MODE_UNDECIDED && !G.interrupted)) {
			if (L.negotiation_points >= SCO_LIFT_COST && G.sco_cities.length > 0) {
				can_lift_sco = true
				G.sco_cities.forEach(action_hex)
			}

			const reinforcements = get_available_axis_reinforcements(L.negotiation_points)
			if (reinforcements.length > 0) {
				can_request_reinforcements = true
				reinforcements.forEach(action_unit)
			}
		}

		if (L.mode === OKH_MODE_COMMAND || L.mode === OKH_MODE_UNDECIDED) {
			if (L.unit_commands > 0) {
				const available_units = all_axis_units.filter(u => G.location[u] >= hex_map.first_hex && data.units[u].type !== "hq" && !set_has(G.activated, u))
				available_units.forEach(action_unit)
				if (available_units.length > 0)
					can_activate_units = true
			}
		}

		if (L.mode === OKH_MODE_UNDECIDED) {
			const hqs = all_axis_hqs.filter(hq => G.location[hq] >= hex_map.first_hex)
			hqs.forEach(action_unit)
			if (hqs.length > 0)
				can_activate_units = true
		}

		// Prompt
		if (L.mode === OKH_MODE_UNDECIDED) {
			if (G.interrupted) {
				V.prompt = `OKH interrupt -- activate an HQ or activate ${L.unit_commands} units with OKH command.`
			} else {
				V.prompt = `OKH -- negotiate with Supreme Command (${L.negotiation_points} points), or activate an HQ or unit.`
			}
			button_pass()
		} else if (L.mode === OKH_MODE_COMMAND) {
			if (can_activate_units)
				V.prompt = `OKH Command -- activate ${L.unit_commands} more units.`
			else
				V.prompt = `OKH Command -- done.`
			button_done()
		} else if (L.mode === OKH_MODE_NEGOTIATION) {
			if (can_lift_sco)
				V.prompt = `OKH Negotiation (${L.negotiation_points} points) -- request reinforcements or lift the Supreme Command Order from a city.`
			else if (can_request_reinforcements)
				V.prompt = `OKH Negotiation (${L.negotiation_points} points) -- request reinforcements.`
			else
				V.prompt = `OKH Negotiation -- done.`
			button_done()
		}

		V.selected = G.activated
	},
	hex(h) {
		push_undo()
		L.mode = OKH_MODE_NEGOTIATION
		set_delete(G.sco_cities, h)
		L.negotiation_points -= SCO_LIFT_COST
		log(`Supreme Command Order lifted from ${hex_name(h)}.`)
	},
	unit(u) {
		push_undo()
		if (G.location[u] < hex_map.first_hex) {
			L.mode = OKH_MODE_NEGOTIATION
			L.negotiation_points -= get_reinforcement_cost(u)
			call('place_reinforcement', { unit: u })
		} else if (data.units[u].type === "hq") {
			log(`Activated ${unit_name(u)}.`)
			activate_hq(u)
			goto('choose_action_mode')
		} else {
			L.mode = OKH_MODE_COMMAND
			L.unit_commands--
			set_add(G.activated, u)
			log(`Activated ${unit_name(u)}.`)
		}
	},
	pass() {
		this.done()
	},
	done() {
		if (L.mode === OKH_MODE_COMMAND && G.activated.length > 0)
			goto('choose_action_mode')
		else
			end()
	}
}

P.place_reinforcement = {
	inactive: "place reinforcement",
	prompt() {
		V.selected = [L.unit]
		if (data.units[L.unit].repl) {
			V.prompt = `Choose unit to replace with ${unit_name(L.unit)}.`
			const unit_type = data.units[L.unit].type
			const units = all_soviet_units.filter(u => data.units[u].type === unit_type && G.location[u] >= hex_map.first_hex && is_unit_supplied(u))
			units.forEach(action_unit)
		} else {
			const hexes = get_reinforcement_hexes(L.unit)
			if (hexes.length === 0) {
				V.prompt = `No valid location to place ${unit_name(L.unit)}.`
				button_done()
			} else {
				V.prompt = `Place ${unit_name(L.unit)}.`
				hexes.forEach(action_hex)
			}
		}
	},
	unit(u) {
		G.location[L.unit] = G.location[u]
		G.location[u] = -1
		log(`${unit_name(L.unit)} replaced ${unit_name(u)} in ${hex_name(G.location[L.unit])}.`)
		this.done()
	},
	hex(h) {
		G.location[L.unit] = h
		log(`${unit_name(L.unit)} placed in ${hex_name(h)}.`)
		on_enter_hex(h)
		this.done()
	},
	done() {
		end()
	}
}

P.execute_reinforcement_chit = {
	_begin() {
		G.active = R_SOVIET
		G.reinf_round++
		log_h3(`Soviet Reinforcements -- ${G.reinf_round}`)
	},
	inactive: "place reinforcements",
	prompt() {
		const units = find_reinf_units_to_be_placed(G.reinf_round)
		V.prompt = "Select a reinforcement unit to place."
		units.forEach(action_unit)
		if (units.length === 0) {
			V.prompt = "Soviet Reinforcements -- done."
			button_done()
		}
	},
	unit(u) {
		push_undo()
		call('place_reinforcement', { unit: u })
	},
	done() {
		end()
	}
}

function find_reinf_units_to_be_placed(type_or_round) {
	const reinf = `${type_or_round}`
	return all_soviet_units.filter(u => data.units[u].reinf === reinf && G.location[u] < hex_map.first_hex && G.location[u] !== -1)
}

function is_city_controlled_by_side(h, side) {
	if (!hex_map.hex_is_city(h))
		return false
	const is_soviet_city = set_has(G.soviet_cities, h)
	return side === SOVIET ? is_soviet_city : !is_soviet_city
}

// Combat units and HQs received as reinforcements are placed on any railroad hex that can trace a continuous railroad
// route, unblocked by enemy ZOCs or enemy units (including HQs) or an enemy-controlled major city hex to a friendly
// supply source. A unit can’t be placed in a hex where the stacking limit would be exceeded. They can be placed in
// hexes out of the Command Range of friendly HQs. Friendly units do not negate EZOCs for the purpose of placement.
function get_reinforcement_hexes(u) {
	let hexes = []
	const side = data.units[u].side
	let supply_sources = side === SOVIET ? hex_map.soviet_supply : hex_map.german_supply
	let other_side = side === SOVIET ? AXIS : SOVIET

	supply_sources.forEach((supply_hex) => {
		let frontier = [supply_hex]
		while (frontier.length > 0) {
			let h = frontier.pop()
			if (is_zoc(h, other_side))
				continue
			if (contains_unit_of_side(h, other_side))
				continue
			if (hex_map.hex_is_city(h) && is_city_controlled_by_side(h, other_side))
				continue
			set_add(hexes, h)
			hex_map.for_each_adjacent(h, (adj) => {
				if (hex_map.side_is_railway(h, adj) && !set_has(hexes, adj))
					frontier.push(adj)
			})
		}
	})

	// Filter out hexes that are overstacked
	hexes = hexes.filter(h => !is_overstacked([u, ...get_units_in_hex(h)]))

	return hexes
}

P.execute_supply_chit = {
	_begin() {
		G.active = R_AXIS
		L.oos = search_oos_units()

		L.supplied = []
		G.oos.forEach(u => {
			if (!set_has(L.oos, u))
				set_add(L.supplied, u)
		})
		G.isolated.forEach(u => {
			if (!set_has(L.oos, u))
				set_add(L.supplied, u)
		})
	},
	inactive: "execute Supply chit",
	prompt() {
		const active_side = R === R_AXIS ? AXIS : SOVIET
		const oos_units_to_update = L.oos.filter(u => get_unit_side(u) === active_side && !set_has(G.isolated, u) && G.location[u] >= hex_map.first_hex)
		const supplied_units_to_update = L.supplied.filter(u => get_unit_side(u) === active_side && G.location[u] >= hex_map.first_hex)
		if (oos_units_to_update.length > 0 || supplied_units_to_update.length > 0) {
			V.prompt = `Update supply.`
			oos_units_to_update.forEach(action_unit)
			supplied_units_to_update.forEach(action_unit)
		} else {
			V.prompt = `Update supply -- done.`
			button("done")
		}
	},
	unit(u) {
		if (set_has(L.oos, u)) {
			set_delete(L.oos, u)
			if (set_has(G.oos, u)) {
				set_delete(G.oos, u)
				set_add(G.isolated, u)
				log(`${unit_name(u)} is isolated.`)
			} else {
				set_add(G.oos, u)
				log(`${unit_name(u)} is out of supply.`)
			}
		} else {
			set_delete(L.supplied, u)
			set_delete(G.isolated, u)
			set_delete(G.oos, u)
			log(`${unit_name(u)} is in supply.`)
		}
		update_vp()
	},
	done() {
		if (R === R_AXIS) {
			G.active = R_SOVIET
		} else {
			end()
		}
	}
}

function search_oos_units() {
	// Build maps of which hexes are supplied for soviets and which for axis
	let axis_supplied_hexes = search_supplied_hexes(AXIS)
	let soviet_supplied_hexes = search_supplied_hexes(SOVIET)

	// Loop through all units and check if they are in a supplied hex for their side
	let oos_units = []
	all_units.forEach((u) => {
		if (G.location[u] < hex_map.first_hex)
			return
		const side = get_unit_side(u)
		const supplied_hexes = side === AXIS ? axis_supplied_hexes : soviet_supplied_hexes
		if (!set_has(supplied_hexes, G.location[u]))
			set_add(oos_units, u)
	})
	return oos_units
}

function search_supplied_hexes(side) {
	const enemy_units = side === AXIS ? all_soviet_units : all_axis_units
	const friendly_units = side === AXIS ? all_axis_units : all_soviet_units
	let blocked_hexes = []
	let supplied_hexes = []

	// Block all enemy zoc hexes unless there is a friendly unit in the hex
	hex_map.for_each_hex((h) => {
		if (is_zoc(h, enemy_side(side)))
			set_add(blocked_hexes, h)
	})
	friendly_units.forEach((u) => {
		set_delete(blocked_hexes, G.location[u])
	})

	// Block spaces occupied by enemy units
	enemy_units.forEach((u) => {
		set_add(blocked_hexes, G.location[u])
	})

	// Block major cities controlled by the enemy
	if (side === AXIS) {
		G.soviet_cities.forEach(city => set_add(blocked_hexes, city))
	} else {
		hex_map.cities.forEach(city => {
			if (!set_has(G.soviet_cities, city))
				set_add(blocked_hexes, city)
		})
	}

	// Now search from friendly supply sources, stopping at blocked hexes and unbridged major rivers
	let supply_sources = [...(side === AXIS ? hex_map.german_supply : hex_map.soviet_supply)]
	if (side === SOVIET && G.airborne_hex >= hex_map.first_hex)
		set_add(supply_sources, G.airborne_hex)

	supply_sources.forEach((supply_hex) => {
		let frontier = [supply_hex]
		while (frontier.length > 0) {
			let h = frontier.pop()
			if (set_has(blocked_hexes, h))
				continue
			if (!set_has(supplied_hexes, h)) {
				set_add(supplied_hexes, h)
				hex_map.for_each_adjacent(h, (adj) => {
					if (hex_map.side_is_blocked(h, adj)) return
					let is_bridged = hex_map.side_is_road(h, adj) || hex_map.side_is_railway(h, adj)
					if (hex_map.side_is_major_river(h, adj) && !is_bridged) return
					frontier.push(adj)
				})
			}
		}
	})

	return supplied_hexes
}

P.execute_airborne_chit = {
	_begin() {
		G.active = R_SOVIET
		// First send in the reinforcements
		if (G.reinf_round < 6)
			call('execute_reinforcement_chit')
	},
	inactive: "execute Airborne chit",
	prompt() {
		if (G.location[AIRBORNE_UNIT] !== -1) {
			V.prompt = "Place the Airborne Bridgehead marker -- done."
			button("done")
		} else {
			V.prompt = "Place the Airborne Bridgehead marker."
			let hexes = find_eligible_hexes_for_airborne()
			hexes.forEach(action_hex)
		}
	},
	hex(h) {
		push_undo()
		G.location[AIRBORNE_UNIT] = h
		G.airborne_hex = h
		log(`Airborne Bridgehead placed in ${hex_name(h)}.`)
		on_enter_hex(h)
	},
	done() {
		end()
	}
}

function find_eligible_hexes_for_airborne() {
	let hexes_with_soviet_units = []
	all_soviet_units.forEach(u => {
		if (G.location[u] >= hex_map.first_hex && is_unit_supplied(u))
			set_add(hexes_with_soviet_units, G.location[u])
	})

	let eligible_hexes = []
	hexes_with_soviet_units.forEach(h => {
		let range = hex_map.find_hexes_within_distance(h, 8)
		range.forEach(hex_in_range => {
			set_add(eligible_hexes, hex_in_range)
		})
	})

	all_axis_units.forEach(u => {
		set_delete(eligible_hexes, G.location[u])
	})

	return eligible_hexes
}

P.execute_hq_chit = {
	_begin() {
		if (data.chits[G.active_chit].side === AXIS)
			G.active = R_AXIS
		else
			G.active = R_SOVIET
	},
	get inactive() {
		return `execute ${chit_name(G.active_chit)} chit`
	},
	prompt() {
		const chit = data.chits[G.active_chit]
		const available_hqs = all_hqs.filter((hq) => {
			return chit.hqs.includes(data.units[hq].id) && G.location[hq] !== -1
		})

		if (available_hqs.length === 1)
			V.prompt = `${chit_name(G.active_chit)} chit -- activate ${unit_name(available_hqs[0])}.`
		else
			V.prompt = `${chit_name(G.active_chit)} chit -- activate an HQ.`
		available_hqs.forEach(action_unit)
	},
	unit(u) {
		push_undo()
		activate_hq(u)
		goto('choose_action_mode')
	}
}

function activate_hq(hq) {
	G.active_hq = hq
	const hexes_in_range = get_hexes_in_command_range(G.location[hq])
	const units = R === R_AXIS ? all_axis_units : all_soviet_units
	G.activated = units.filter((u) => set_has(hexes_in_range, G.location[u]))
	if (R === R_SOVIET)
		G.activated = G.activated.filter(u => u === hq || data.units[u].type !== "hq") // Soviet HQs cannot activate a different HQ
}

const COMMAND_RANGE = 6
function get_hexes_in_command_range(hex) {
	return hex_map.find_hexes_within_distance(hex, COMMAND_RANGE)
}

const MOVEMENT_COMBAT = 'mc'
const COMBAT_MOVEMENT = 'cm'
P.choose_action_mode = {
	inactive: "choose action mode",
	prompt() {
		V.prompt = `Choose action mode.`
		V.selected = G.activated.slice()
		button("movement")
		button("combat")
	},
	movement() {
		push_undo()
		G.action_mode = MOVEMENT_COMBAT
		goto('movement_combat')
	},
	combat() {
		push_undo()
		G.action_mode = COMBAT_MOVEMENT
		goto('combat_movement')
	}
}

P.movement_combat = script(`
	call movement_phase
	call combat_phase
`)

P.combat_movement = script(`
	call combat_phase
	call movement_phase
`)

// === Movement ===

P.movement_phase = {
	_begin() {
		log_h3("Movement")
		G.move_paths = {}
		G.moved = []
		G.moving_unit = -1
	},
	inactive: "move activated units",
	prompt() {
		if (G.moving_unit !== -1) {
			if (L.relocating) {
				V.prompt = `Relocate ${unit_name(G.moving_unit)} -- select destination hex.`
				get_hq_relocation_options(G.moving_unit).forEach(action_hex)
			} else {
				const mps = L.is_strategic ? L.strategic_mps_remaining : L.mps_remaining
				V.prompt = `${L.is_strategic ? 'Strategic move' : 'Move'} ${unit_name(G.moving_unit)} -- ${mps} MPs.`
				const is_first_move = G.move_paths[G.moving_unit].length === 1
				const move_options = get_move_options(G.moving_unit, G.location[G.moving_unit], L.mps_remaining, L.strategic_mps_remaining, is_first_move)
				move_options.forEach(action_hex)
				if (move_options.length === 0)
					V.prompt = `${L.is_strategic ? 'Strategic move' : 'Move'} ${unit_name(G.moving_unit)} -- no possible destinations.`

				if (!is_hex_overstacked(G.location[G.moving_unit])) {
					action_unit(G.moving_unit)
					button("stop")
				}

				if (is_hq(G.moving_unit))
					button("relocate")
			}
		} else {
			const available_units = G.activated.filter(u => {
				if (set_has(G.moved, u))
					return false
				// Filter out units that cannot move (this might be expensive)
				if (0 === get_move_options(u, G.location[u], get_unit_move(u), get_unit_move(u), true).length)
					return false
				return true
			})
			available_units.forEach(action_unit)
			if (available_units.length > 0)
				V.prompt = "You may select a unit to move."
			else
				V.prompt = "Movement phase -- done."
			button('end_movement')
		}
	},
	unit(u) {
		if (u === G.moving_unit)
			return this.stop()

		push_undo()
		set_add(G.moved, u)
		G.moving_unit = u
		G.move_paths[u] = [G.location[u]]
		L.mps_remaining = get_unit_move(u)
		L.is_strategic = hex_map.hex_is_road(G.location[u])
		L.strategic_mps_remaining = L.is_strategic ? L.mps_remaining : 0
	},
	hex(h) {
		if (L.relocating) {
			push_undo()
			relocate_hq(G.moving_unit, h)
			G.moving_unit = -1
			L.relocating = false
			return
		}

		if (L.is_strategic && !can_strategic_move_to_hex(G.moving_unit, G.location[G.moving_unit], h, G.move_paths[G.moving_unit].length === 1)) {
			L.is_strategic = false
			L.strategic_mps_remaining = 0
		}

		if (L.is_strategic)
			L.strategic_mps_remaining -= 0.5

		L.mps_remaining -= move_cost(G.moving_unit, G.location[G.moving_unit], h, L.mps_remaining, G.move_paths[G.moving_unit].length === 1)

		G.location[G.moving_unit] = h
		G.move_paths[G.moving_unit].push(h)

		on_enter_hex(h)

		if (L.mps_remaining <= 0 && L.strategic_mps_remaining <= 0 && !is_hex_overstacked(h))
			this._stop()
	},
	relocate() {
		L.relocating = true
	},
	stop() {
		push_undo()
		this._stop()
	},
	_stop() {
		log(`${unit_name(G.moving_unit)} -> ${hex_name(G.location[G.moving_unit])}`) // Might be nice to log the whole movement path
		G.moving_unit = -1
	},
	end_movement() {
		push_undo()
		end()
	}
}

function get_move_options(u, from, mps, strategic_mps, first_move) {
	let options = []
	hex_map.for_each_adjacent(from, (to) => {
		if (strategic_mps >= 0.5 && can_strategic_move_to_hex(u, from, to))
			set_add(options, to)
		if (mps > 0 && can_move_to_hex(u, from, to, first_move) && move_cost(u, from, to, mps, first_move) <= mps)
			set_add(options, to)
	})
	return options
}

function can_move_to_hex(u, from, to, first_move) {
	if (contains_unit_of_side(to, enemy_side(get_unit_side(u))))
		return false

	if (hex_map.side_is_blocked(from, to))
		return false

	// Must start adjacent to swamp or unbridged major river to move across
	const road = hex_map.side_is_road(from, to)
	const bridged = road || hex_map.side_is_railway(from, to)
	const major_river = hex_map.side_is_major_river(from, to)
	const swamp = hex_map.hex_is_swamp(to)
	if (!first_move) {
		if (!road && swamp)
			return false
		if (!bridged && major_river)
			return false
	}

	// If crossing a major river or entering a swamp, prohibit if EZOC on both sides
	const opposing_side = enemy_side(get_unit_side(u))
	if ((major_river || swamp) && is_zoc(from, opposing_side) && is_zoc(to, opposing_side))
		return false

	return !is_overstacked([u, ...get_units_in_hex(to)])
}

function can_strategic_move_to_hex(u, from, to) {
	if (contains_unit_of_side(to, enemy_side(get_unit_side(u))))
		return false

	if (is_zoc(from, enemy_side(get_unit_side(u))))
		return false

	if (is_zoc(to, enemy_side(get_unit_side(u))))
		return false

	return hex_map.side_is_road(from, to)
}

function move_cost(u, from, to, mps, first_move) {
	let cost = 1

	// If exiting EZOC, +2. If entering EZOC, +2.
	const opposing_side = enemy_side(get_unit_side(u))
	if (is_zoc(from, opposing_side)) {
		cost += 2
	}
	if (is_zoc(to, opposing_side)) {
		cost += 2
	}

	const road = hex_map.side_is_road(from, to)
	const bridged = road || hex_map.side_is_railway(from, to)

	if (!road && hex_map.hex_is_swamp(to))
		cost = mps // Entering a swamp hex without traveling a road costs all remaining MPs

	if (!bridged && hex_map.side_is_minor_river(from, to))
		cost++ // Crossing a minor river without a bridge costs +1 MP

	if (!bridged && hex_map.side_is_major_river(from, to))
		cost = mps // Crossing a major river without a bridge costs all remaining MPs

	return cost
}

// === Combat ===

function print_attack_odds(attackers, target) {
	const af = get_attack_factors(attackers, target)
	const df = get_defense_factors(get_units_in_hex(target), target)
	const shift = get_col_shift(attackers, target, false)
	const col_ix = get_crt_col_ix(af, df, shift)
	if (col_ix === NO_CRT_COL) {
		return `with ${af}:${df}${fmt_shift(shift)} is less than 1:1 -- cannot attack`
	} else {
		const col = data.crt[col_ix]
		return `with ${af}:${df}${fmt_shift(shift)} on ${col.name} column <tt>[${col.results.join(",")}]</tt>`
	}
}

function attack_ratio_too_low(attackers, target) {
	const af = get_attack_factors(attackers, target)
	const df = get_defense_factors(get_units_in_hex(target), target)
	const shift = get_col_shift(attackers, target, false)
	const col_ix = get_crt_col_ix(af, df, shift)
	return col_ix === NO_CRT_COL
}

P.combat_phase = {
	_begin() {
		log_h3("Combat")
		G.active = get_attacker_role()
		G.attacked = []
		G.attackers = []
		G.defenders = []
		G.target = -1
	},
	inactive: "conduct combat",
	prompt() {
		let available_attackers = G.activated.filter(u => {
			return !set_has(G.attacked, u) && !set_has(G.attackers, u)
		})
		let action_units = []
		let action_hexes = []
		if (G.attackers.length > 0 && G.target !== -1) { // Have attackers and target
			// Can select more attackers if they can attack the selected target
			available_attackers.forEach((u) => {
				if (set_has(get_attackable_hexes_for_unit(u), G.target))
					set_add(action_units, u)
			})
		} else if (G.attackers.length > 0) { // Attackers, but no target
			V.prompt = `Select attackers and a target hex.`
			// Can select any hex that is attackable with all selected attackers
			get_attackable_hexes(G.attackers).forEach((h) => set_add(action_hexes, h))
			// Can also select more attackers as long as there's a valid target hex for all selected attackers
			available_attackers.forEach((u) => {
				const available_targets_with_unit = get_attackable_hexes(G.attackers.concat(u))
				if (available_targets_with_unit.length > 0)
					set_add(action_units, u)
			})
		} else {
			V.prompt = `Select attackers.`
			// Can select any available activated unit
			available_attackers.forEach(u => {
				if (get_attackable_hexes_for_unit(u).length > 0)
					set_add(action_units, u)
			})
		}

		action_units.forEach(action_unit)
		action_hexes.forEach(action_hex)

		if (G.attackers.length > 0 && G.target !== -1) {
			V.prompt = `Attack ${hex_name(G.target)} ${print_attack_odds(G.attackers, G.target)}.`
			if (attack_ratio_too_low(G.attackers, G.target))
				button('no_attack')
			else
				button("attack")
		} else if (action_units.length === 0 && action_hexes.length === 0) {
			V.prompt = `Combat phase -- done.`
			button('end_combat')
		} else {
			if (G.attackers.length === 0)
				button('confirm_end_combat')
		}
	},
	unit(u) {
		if (G.attackers.length === 0)
			push_undo()
		set_add(G.attackers, u)
	},
	hex(h) {
		// push_undo()
		G.target = h
		G.defenders = get_units_in_hex(G.target)
	},
	attack() {
		push_undo()
		call('begin_combat')
	},
	no_attack() {
		push_undo()
		G.target = -1
		G.attackers.forEach(u => set_add(G.attacked, u))
		G.attackers = []
		G.defenders = []
	},
	confirm_end_combat() {
		this.end_combat()
	},
	end_combat() {
		push_undo()
		delete G.attackers
		delete G.target
		delete G.attacked
		delete G.defenders
		delete G.combat_result
		end()
	}
}

function fmt_shift(shift) {
	if (shift === 0) return ''
	return ` ${Math.abs(shift)}${shift > 0 ? 'R' : 'L'}`
}

function get_attackable_hexes(attackers) {
	if (attackers.length === 0)
		return []

	let attacker_targets = []
	attackers.forEach(attacker => { attacker_targets.push(get_attackable_hexes_for_unit(attacker)) })

	return set_intersection(attacker_targets)
}

function get_attackable_hexes_for_unit(unit) {
	let targets = []
	hex_map.for_each_adjacent(G.location[unit], (to) => {
		if (can_attack(unit, G.location[unit], to))
			set_add(targets, to)
	})
	return targets
}

function can_attack(u, from, to) {
	if (hex_map.side_is_blocked(from, to))
		return false

	return (contains_unit_of_side(to, enemy_side(get_unit_side(u))))
}

function get_attacker_role() {
	if (G.active_chit === -1)
		return R_SOVIET // When there is no active chit, assume this is the special turn 1 combat phase
	return data.chits[G.active_chit].side === AXIS ? R_AXIS : R_SOVIET
}

function get_defender_role() {
	if (G.active_chit === -1)
		return R_AXIS // When there is no active chit, assume this is the special turn 1 combat phase
	return enemy_side(data.chits[G.active_chit].side) === AXIS ? R_AXIS : R_SOVIET
}

function get_attack_factors(attackers, target) {
	let factors_per_hex = []
	attackers.forEach(attacker => {
		let h = G.location[attacker]
		let af = get_unit_attack(attacker)
		let h_factors = map_get(factors_per_hex, h, 0)
		map_set(factors_per_hex, h, h_factors + af)
	})

	let total = 0
	map_for_each(factors_per_hex, (h, factors) => {
		if (hex_map.side_is_major_river(h, target) || hex_map.side_is_minor_river(h, target))
			total += Math.floor(factors / 2)
		else
			total += factors
	})

	return total
}

function get_defense_factors(defenders, target) {
	return defenders.reduce((sum, u) => sum + get_unit_defense(u), 0)
}

const NO_CRT_COL = -1
function get_crt_col_ix(af, df, shift) {
	if (df === 0)
		return data.crt.length - 1 // Automatic maximum column if defensive factors are 0

	let ratio = af/df
	let col_ix = NO_CRT_COL
	if (ratio > 1) {
		col_ix = 0
		while (col_ix < data.crt.length && ratio >= data.crt[col_ix].ratio)
			col_ix++
		col_ix--
	}

	col_ix = Math.min(data.crt.length-1, col_ix + shift)
	if (col_ix < 0)
		return NO_CRT_COL

	return col_ix
}

function get_defender_losses(combat_result) {
	const match = combat_result.match(/^(\d)/)
	return match ? parseInt(match[1]) : 0
}

function get_retreat_length(combat_result) {
	const matches = combat_result.match(/R/g)
	return matches ? matches.length : 0
}

function get_attacker_losses(combat_result) {
	const match = combat_result.match(/(\d)$/)
	return match ? parseInt(match[1]) : 0
}

P.begin_combat = function() {
	log_box(`Combat at ${hex_name(G.target)}`, get_attacker_role())
	log(`Attackers: ${G.attackers.map(unit_name).join(", ")}`)
	log(`Defenders: ${G.defenders.map(unit_name).join(", ")}`)
	G.attackers.forEach(attacker => set_add(G.attacked, attacker))

	if (G.luftwaffe_hand.length > 0)
		goto('choose_support')
	else
		goto('resolve_combat')
}

P.choose_support = {
	_begin() {
		G.active = R_AXIS
	},
	inactive: "choose Luftwaffe support",
	prompt() {
		const is_attack = get_attacker_role() === R_AXIS
		let eligible_luftwaffe = G.luftwaffe_hand.filter(l => is_attack === is_luftwaffe_offense(l))
		if (eligible_luftwaffe.length > 0) {
			V.prompt = `Choose Luftwaffe support at ${hex_name(G.target)} ${print_attack_odds(G.attackers, G.target)}.`
			eligible_luftwaffe.forEach(action_luftwaffe)
			button_done()
		} else {
			V.prompt = "Choose Luftwaffe support -- done."
			button_done()
		}
	},
	luftwaffe(l) {
		push_undo()
		set_delete(G.luftwaffe_hand, l)
		set_add(G.luftwaffe_active, l)
		log(`Luftwaffe committed.`)
	},
	pass() {
		this.done()
	},
	done() {
		goto('resolve_combat')
	}
}

P.resolve_combat = function() {
	const af = get_attack_factors(G.attackers, G.target)
	const df = get_defense_factors(G.defenders, G.target)

	const raw_col_ix = get_crt_col_ix(af, df, 0)
	const raw_col_name = raw_col_ix === NO_CRT_COL ? "---" : data.crt[raw_col_ix].name
	log(`Ratio: ${af}:${df} -> ${raw_col_name}`)

	let shift = 0
	// Offensive Luftwaffe
	let luftwaffe_shift = 0
	if (get_attacker_role() === R_AXIS) {
		G.luftwaffe_active.forEach(l => {
			if (is_luftwaffe_offense(l))
				luftwaffe_shift += 2
		})
		if (luftwaffe_shift > 0)
			log(`Luftwaffe: ${luftwaffe_shift}R`)
		shift += luftwaffe_shift
	}

	shift += get_col_shift(G.attackers, G.target, true)

	let col_ix = get_crt_col_ix(af, df, shift)
	// This shouldn't ever happen, because the state should check the column and not allow the attack if less than 1:1
	if (col_ix === NO_CRT_COL) {
		log(`Attack at less than 1:1 -- cannot attack.`)
		goto('end_combat')
		return
	}

	let col = data.crt[col_ix]

	// Defensive Luftwaffe
	let luftwaffe_drm = 0
	if (get_attacker_role() === R_SOVIET) {
		G.luftwaffe_active.forEach(l => {
			if (!is_luftwaffe_offense(l))
				luftwaffe_drm -= 2
		})
		if (luftwaffe_drm < 0)
			log(`Luftwaffe: ${luftwaffe_drm} DRM`)
	}

	clear_undo()
	const roll = random(6) + 1
	const modified_roll = Math.max(1, Math.min(6, roll + luftwaffe_drm))
	G.combat_result = col.results[modified_roll - 1]
	log(`${fmt_roll(roll, luftwaffe_drm, get_attacker_role())} \xd7 ${col.name} -> ${G.combat_result}`)

	G.luftwaffe_active.forEach(l => { set_add(G.luftwaffe_used, l) })
	G.luftwaffe_active.length = 0

	if (G.combat_result === "-")
		goto('confirm_no_effect')
	else
		goto('defender_losses')
}

function get_col_shift(attackers, target, log_shifts) {
	let shift = 0

	if (hex_map.hex_is_swamp(target)) {
		if (log_shifts) log(`Swamp: 1L`)
		shift--
	}

	if (hex_map.hex_is_rough_terrain(target)) {
		if (log_shifts) log(`Rough: 1L`)
		shift--
	}

	if (hex_map.hex_is_city(target)) {
		if (log_shifts) log(`Major City: 2L`)
		shift -= 2
	}

	if (hex_map.hex_is_town(target)) {
		if (log_shifts) log(`Town: 1L`)
		shift--
	}

	return shift
}

P.confirm_no_effect = {
	_begin() {
		G.active = get_attacker_role()
	},
	inactive: "confirm combat result",
	prompt() {
		V.prompt = "Combat had no effect."
		button_next()
	},
	next() {
		goto('end_combat')
	}
}

P.defender_losses = {
	_begin() {
		L.losses_remaining = get_defender_losses(G.combat_result)

		if (get_defender_role() === R_AXIS && set_has(G.sco_cities, G.target) && get_retreat_length(G.combat_result) > 0) {
			log(`Supreme Command Order converted retreat to losses.`)
			L.losses_remaining += get_retreat_length(G.combat_result)
		}

		if (L.losses_remaining === 0) {
			goto('attacker_losses')
			return
		}

		log(`Defender Losses:`)
		G.active = get_defender_role()
	},
	inactive: "assign defender losses",
	prompt() {
		const units = G.defenders.filter(u => !set_has(G.eliminated, u)).filter(u => G.location[u] === G.target)
		if (L.losses_remaining === 0 || units.length === 0) {
			V.prompt = "Assign losses -- done."
			button_done()
		} else {
			V.prompt = `Assign losses -- ${L.losses_remaining} remaining.`
			units.forEach(action_unit)
		}
	},
	unit(u) {
		push_undo()
		L.losses_remaining--
		if (is_hq(u)) {
			G.relocating_hq = u
			call("relocate_hq")
		} else
			take_loss(u)
	},
	done() {
		push_undo()
		goto('attacker_losses')
	}
}

P.attacker_losses = {
	_begin() {
		L.losses_remaining = get_attacker_losses(G.combat_result)
		if (L.losses_remaining === 0) {
			goto('retreat')
			return
		}

		log("Attacker Losses:")
		G.active = get_attacker_role()
	},
	inactive: "assign attacker losses",
	prompt() {
		const units = G.attackers.filter(u => !set_has(G.eliminated, u))
		if (L.losses_remaining === 0 || units.length === 0) {
			V.prompt = "Assign losses -- done."
			button_done()
		} else {
			V.prompt = `Assign losses -- ${L.losses_remaining} remaining.`
			units.forEach(action_unit)
		}
	},
	unit(u) {
		push_undo()
		L.losses_remaining--
		if (is_hq(u)) {
			G.relocating_hq = u
			call("relocate_hq")
		} else
			take_loss(u)
	},
	done() {
		push_undo()
		goto('retreat')
	}
}

function take_loss(u) {
	const one_step_unit = get_unit_steps(u) === 1
	if (one_step_unit) {
		logi(`${unit_name(u)} eliminated`)
		set_delete(G.reduced, u)
		set_add(G.eliminated, u)
		G.location[u] = -1
		update_vp()
	} else {
		logi(`${unit_name(u)} flipped`)
		set_add(G.reduced, u)
	}
}

P.relocate_hq = {
	_begin() {},
	inactive: "relocate HQ",
	prompt() {
		V.prompt = `Relocate ${unit_name(G.relocating_hq)} -- select destination hex.`
		get_hq_relocation_options(G.relocating_hq).forEach(action_hex)
	},
	hex(h) {
		push_undo()
		relocate_hq(G.relocating_hq, h)
		delete G.relocating_hq
		end()
	},
}

P.retreat = {
	_begin() {
		let retreat_length = get_retreat_length(G.combat_result)
		if (get_defender_role() === R_AXIS && set_has(G.sco_cities, G.target) && retreat_length > 0) {
			retreat_length = 0 // Retreats were already converted to losses
		}

		if (retreat_length === 0 || G.defenders.every(u => G.target !== G.location[u])) {
			goto('advance')
			return
		}
		log("Retreat:")
		G.active = get_defender_role()
		L.retreating_unit = -1
		L.spaces_retreated = 0
		L.retreat_length = get_retreat_length(G.combat_result)
		L.paths = []
	},
	inactive: "retreat",
	prompt() {
		if (L.retreating_unit >= 0) {
			const remaining = Math.max(L.retreat_length - L.spaces_retreated, 1)
			V.prompt = `Retreat ${unit_name(L.retreating_unit)} ${remaining} hexes.`
			const hexes = L.paths.map(path => path[0])
			if (hexes.length === 0) {
				if (is_hq(L.retreating_unit)) {
					V.prompt = `${unit_name(L.retreating_unit)} cannot retreat and must be relocated.`
					button("relocate")
				} else {
					V.prompt = `${unit_name(L.retreating_unit)} cannot retreat and must be eliminated.`
					button("eliminate")
				}
			} else {
				hexes.forEach(action_hex)
			}
		} else {
			V.prompt = `Select a unit to retreat.`
			const retreatable_units = G.defenders.filter(u => G.location[u] === G.target)
			if (retreatable_units.length === 0) {
				V.prompt = "Retreat -- done."
				button("done")
			} else {
				retreatable_units.forEach(action_unit)
			}
		}
	},
	eliminate() {
		push_undo()
		logi(`${unit_name(L.retreating_unit)} eliminated`)
		set_delete(G.reduced, L.retreating_unit)
		set_add(G.eliminated, L.retreating_unit)
		G.location[L.retreating_unit] = -1
		update_vp()
		L.retreating_unit = -1
	},
	relocate() {
		push_undo()
		G.relocating_hq = L.retreating_unit
		L.retreating_unit = -1
		call("relocate_hq")
	},
	unit(u) {
		push_undo()
		L.retreating_unit = u
		L.spaces_retreated = 0
		L.paths = get_retreat_options(u, G.location[u], L.retreat_length)
	},
	hex(h) {
		const u = L.retreating_unit

		if (is_zoc(h, enemy_side(get_unit_side(u)))) {
			if (is_hq(u)) {
				L.retreating_unit = -1
				G.relocating_hq = u
				call("relocate_hq")
				return
			} else {
				take_loss(u)
				if (G.location[u] === -1) {
					L.retreating_unit = -1
					return
				}
			}
		}

		G.location[L.retreating_unit] = h
		L.spaces_retreated++

		L.paths = L.paths.filter(path => path[0] === h).map(path => path.slice(1))
		if (L.spaces_retreated >= L.retreat_length && !is_overstacked(get_units_in_hex(h))) {
			logi(`${unit_name(L.retreating_unit)} -> ${hex_name(h)}`)
			L.retreating_unit = -1
		}

		on_enter_hex(h)
	},
	done() {
		goto('advance')
	}
}

// A retreating unit always retreats in such a way as to enter the fewest hexes in enemy ZOCs (and thus to suffer the
// fewest step losses). Every unit forced to retreat into an enemy ZOC (even if this ZOC contains friendly units) must
// lose one additional step. Should step losses be equal using various retreat paths, a retreating unit must satisfy as
// many as possible of the following conditions:
// 1. Each hex entered is closer to anyone friendly supply source.
// 2. The stacking limit is not exceeded in the last hex of the retreat. The previous condition takes precedence over
//      this if both cannot be satisfied.
//
// If a unit exceeds the stacking limit in the last hex of a retreat, it must retreat one additional hex, within the
// above restrictions. If it exceeds the stacking limit in this new hex, it must retreat into another hex, etc.
//
// Terrain:
// Minor river hexsides have no effect on retreats.
// Major river hexsides have the following effects on retreats:
// * Retreating across an unbridged major river hexside is allowed only if the unit starts its retreat adjacent to the
//      hexside.
// * Retreating across a major river hexside is not allowed if the hexes on each side of the river (the hex in which the
//      unit starts and the one it enters) are in enemy ZOCs, even if the river hexside is a bridged hexside, and even
//      if there are friendly units in the enemy ZOCs.
// Units forced to retreat off-map, into enemy occupied hexes, or across blocked hexsides are eliminated.
function get_retreat_options(u, start, length) {
	let options = []
	hex_map.for_each_adjacent(start, (adj) => {
		search_retreat_options(options, u, start, adj, length, start, 0, [])
	})

	if (options.length === 0)
		return []

	// Compare all the options for how many ezocs they enter
	let min_ezocs = options[0].ezocs
	options.forEach(opt => { if (opt.ezocs < min_ezocs) min_ezocs = opt.ezocs })
	options = options.filter(opt => opt.ezocs === min_ezocs)
	if (options.length === 0)
		return []

	const side = get_unit_side(u)
	// Find the earliest deviation from retreating toward supply for each path
	options.forEach(opt => {
		opt.deviation = opt.path.length + 1
		for (let i = 0; i < opt.path.length; i++) {
			let to = opt.path[i]
			let from = i === 0 ? start : opt.path[i-1]
			if (!is_toward_supply(from, to, side)) {
				opt.deviation = i
				break
			}
		}
	})
	let latest_deviation = options[0].deviation
	options.forEach(opt => { if (opt.deviation > latest_deviation) latest_deviation = opt.deviation })
	options = options.filter(opt => opt.deviation === latest_deviation || opt.path.length <= opt.deviation) // Filter to only the options that deviate later

	// If still multiple options, further filter to prefer a shorter path (i.e. non overstacked final hex)
	let shortest_path = options[0].path.length
	options.forEach(opt => { if (opt.path.length < shortest_path) shortest_path = opt.path.length })
	options = options.filter(opt => opt.path.length === shortest_path)

	return options.map(opt => { return opt.path })
}

function search_retreat_options(options, u, prev, curr, length, start, prev_ezocs, prev_path) {
	// Not searching a valid hex, so bail out
	if (!can_retreat_to_hex(u, prev, curr, length, start))
		return

	// Update ezocs, path, and length for the current hex
	let curr_ezocs = prev_ezocs + (is_zoc(curr, enemy_side(get_unit_side(u))) ? 1 : 0)
	let remaining_length = length - 1
	let curr_path = prev_path.concat([curr])

	if (curr_ezocs > get_unit_steps(u))
		return // Cannot retreat this way, would lose too many steps

	// Potential optimization: Could bail on search early if options already includes a path that is strictly better
	// than the current path

	// If this is a valid ending spot, stop searching and push the path onto the options list
	if (remaining_length <= 0 && !is_overstacked([u, ...get_units_in_hex(curr)])) {
		options.push({
			path: curr_path,
			ezocs: curr_ezocs
		})
	} else { // Not at a valid stopping point, so keep searching
		hex_map.for_each_adjacent(curr, (adj) => {
			if (adj !== start && !curr_path.includes(adj))
				search_retreat_options(options, u, curr, adj, remaining_length, start, curr_ezocs, curr_path)
		})
	}
}

function is_zoc(hex, side) {
	const adjacent = hex_map.get_adjacent(hex)
	return adjacent.some(adj => {
		return get_units_in_hex(adj).some(u => get_unit_side(u) === side)
	})
}

function is_toward_supply(from, to, side) {
	const sources = hex_map.get_supply_hexes_for_side(side)
	return sources.some(source => {
		const distance_from = hex_distance(source, from)
		const distance_to = hex_distance(source, to)
		return distance_to < distance_from
	})
}

function can_retreat_to_hex(u, from, to, length, start) {
	const units_in_hex = get_units_in_hex(to)
	if (units_in_hex.some(ou => get_unit_side(ou) !== get_unit_side(u)))
		return false

	if (hex_map.side_is_blocked(from, to))
		return false

	const major_river = hex_map.side_is_major_river(from, to)
	// Retreat across unbridged major river only allowed if starting adjacent to river
	if (major_river && from !== start && !hex_map.side_is_road(from, to) && !hex_map.side_is_railway(from, to))
		return false

	// Retreat across major river with or without bridge prohibited if both sides are in enemy ZOCs
	const opposing_side = enemy_side(get_unit_side(u))
	if (major_river && is_zoc(from, opposing_side) && is_zoc(to, opposing_side))
		return false

	return true
}

// TODO: HQs can accompany a unit they are stacked with while advancing
P.advance = {
	_begin() {
		if (G.defenders.some(u => G.location[u] === G.target)) {
			goto('end_combat')
			return
		}
		log("Advance:")
		G.active = get_attacker_role()
		L.advancing_unit = -1
		L.hexes_advanced = 0
		L.start = -1
		L.advanced = []
	},
	inactive: "advance",
	prompt() {
		if (L.advancing_unit >= 0) {
			V.prompt = `Advance ${unit_name(L.advancing_unit)}.`
			const options = get_advance_options(L.advancing_unit, L.hexes_advanced, L.start)
			options.forEach(action_hex)
			if (!is_hex_overstacked(G.location[L.advancing_unit])) {
				action_unit(L.advancing_unit)
				button_stop()
			}
		} else {
			let advanceable_units = G.attackers.filter(u => !set_has(L.advanced, u))
			advanceable_units = advanceable_units.filter(u => get_advance_options(u, 0, G.location[u]).length > 0)
			if (advanceable_units.length > 0) {
				V.prompt = `Select a unit to advance.`
				advanceable_units.forEach(action_unit)
				button_pass()
			} else {
				V.prompt = `Advance -- done.`
				button_done()
			}
		}
	},
	unit(u) {
		push_undo()
		if (u === L.advancing_unit) {
			this.stop()
		} else {
			L.advancing_unit = u
			L.hexes_advanced = 0
			set_add(L.advanced, u)
			L.start = G.location[u]
		}
	},
	hex(h) {
		let prev_h = G.location[L.advancing_unit]
		G.location[L.advancing_unit] = h
		L.hexes_advanced++
		if (get_unit_advance_length(L.advancing_unit) <= L.hexes_advanced || !can_advance_anywhere(L.advancing_unit, h, L.start))
			this.stop()

		on_enter_hex(h)
	},
	stop() {
		logi(`${unit_name(L.advancing_unit)} -> ${hex_name(G.location[L.advancing_unit])}`)
		L.advancing_unit = -1
		L.start = -1
		L.hexes_advanced = 0
	},
	pass() {
		this.done()
	},
	done() {
		goto('end_combat')
	}
}

// If an attacked hex becomes empty as a result of combat (all defending units either retreated or were eliminated), the
// attacking units may advance one or two hexes:
// * Non-mechanized combat units may advance one hex.
// * Mechanized combat units may advance one or two hexes (even if the Defender only retreated one hex).
// * HQs may advance with any combat units they are stacked with.
//
// Advance after combat is optional; the Attacker may advance all, some, or none of the attacking units. Advance after
// combat is not considered normal movement. Advancing units do not expend MPs and enemy ZOCs are ignored.
//
// The first hex of an advance must be the attacked hex. There is no limitation as to the second hex of the advance,
// except that units cannot advance across blocked hexsides, or off-map.
//
// Mechanized units that participated in the same combat can end their advance in different hexes.
//
// Major River hexsides: A mechanized unit that crossed an unbridged major river hexside on its first hex of its advance
// after combat must stop and cannot advance a second hex. A mechanized unit cannot cross an unbridged major river
// hexside on its second hex of advance after combat.
//
// It is prohibited to advance:
// * outside of the map.
// * across a blocked hexside.
// * across a major river hexside without a bridge in its second advance hex.
// * if the stacking limit is exceeded in the last advance after combat hex.
function get_advance_options(u, hexes_advanced, start) {
	if (G.location[u] !== G.target) {
		if (can_advance(u, G.location[u], G.target, start))
			return [G.target]
		else
			return []
	}

	let options = []
	hex_map.for_each_adjacent(G.location[u], (adj) => {
		if (can_advance(u, G.location[u], adj, start))
			set_add(options, adj)
	})

	return options
}

function get_unit_advance_length(u) {
	const unit_type = data.units[u].type
	if (unit_type === "armor" || unit_type === "mech")
		return 2
	else
		return 1
}

function side_is_unbbridged_major_river(from, to) {
	return hex_map.side_is_major_river(from, to) && !hex_map.side_is_road(from, to) && !hex_map.side_is_railway(from, to)
}

function can_advance(u, from, to, start) {
	if (!hex_map.get_adjacent(from).includes(to))
		return false

	const units_in_to = get_units_in_hex(to)
	if (units_in_to.some(other => get_unit_side(other) !== get_unit_side(u)))
		return false

	if (hex_map.side_is_blocked(from, to))
		return false

	let is_last_hex = get_unit_advance_length(u) === 1 || from !== start

	// Unbridged major river
	if (side_is_unbbridged_major_river(from, to)) {
		if (from !== start)
			return false
		is_last_hex = true // Cannot advance further after crossing an unbridged major river
	}

	// If the destination is overstacked, cannot advance there if it would be impossible to continue
	if (is_overstacked([u, ...units_in_to])) {
		if (is_last_hex)
			return false
		if (!can_advance_anywhere(u, to, start)) // If can't advance anywhere from the destination
			return false
	}

	// If this is not the first hex, and we already crossed major river, must stop
	if (from !== start && side_is_unbbridged_major_river(start, from))
		return false

	return true
}

function can_advance_anywhere(u, from, start) {
	let adjacent_hexes = hex_map.get_adjacent(from)
	for (let hex of adjacent_hexes) {
		if (can_advance(u, from, hex, start))
			return true
	}
	return false
}

P.end_combat = function() {
	log("}")
	G.active = get_attacker_role()
	G.attackers = []
	G.defenders = []
	G.target = -1
	end()
}

function on_enter_hex(hex) {
	update_crossing_points()
	update_city_control(hex)
	if (hex === G.airborne_hex && get_units_in_hex(hex).some(is_axis_unit)) {
		G.airborne_hex = AIRBORNE_DESTROYED
		log(`Airborne Bridgehead destroyed!`)
	}
	update_vp()
}

function update_city_control(hex) {
	if (!hex_map.hex_is_city(hex))
		return

	if (set_has(G.soviet_cities, hex) && all_axis_units.some(u => G.location[u] === hex)) {
		set_delete(G.soviet_cities, hex)
		log(`Axis recaptured ${hex_name(hex)}.`)
	} else if (!set_has(G.soviet_cities, hex) && all_soviet_units.some(u => G.location[u] === hex)) {
		set_add(G.soviet_cities, hex)
		if (set_has(G.sco_cities, hex)) {
			finish(R_SOVIET, `The Soviet Union captured ${hex_name(hex)} which is under Supreme Command Order!`)
		} else {
			log(`Soviets captured ${hex_name(hex)}.`)
		}
	}
}

function is_mechanized_unit(u) {
	const t = data.units[u].type
	return t === "armor" || t === "mech"
}

function update_vp() {
	let vp = 0

	if (G.scenario === "Race to the Dnipro") {
		// 5 VP per crossing point controlled by Soviets
		vp += G.cps_controlled.length * 5

		// VP for Soviet units west of the Dnipro, scaled by type and supply
		for (let u of all_soviet_units) {
			const loc = G.location[u]
			if (loc < hex_map.first_hex)
				continue
			if (!hex_map.hex_is_west_of_dnipro(loc))
				continue
			const supplied = is_unit_supplied(u)
			if (is_mechanized_unit(u))
				vp += supplied ? 1 : 0.5
			else
				vp += supplied ? 0.5 : 0.25
		}
	} else if (G.scenario === "Campaign") {
		// 8 VP per major city controlled by Soviets
		vp += G.soviet_cities.length * 8

		// VP for destroyed Axis units
		for (let u of G.eliminated) {
			if (data.units[u].side !== AXIS)
				continue
			if (data.units[u].type === "hq")
				continue // HQs relocate rather than being eliminated
			if (data.units[u].type === "armor")
				vp += 2 // panzer unit
			else if (data.units[u].force === "german")
				vp += 1 // German non-panzer unit
		}

		// +2 VP per German HQ relocated, -2 VP per Soviet HQ relocated
		vp += G.axis_relocations * 2
		vp -= G.soviet_relocations * 2

		// 5 VP for each Soviet unit occupying a breakthrough hex
		for (let u of all_soviet_units) {
			const loc = G.location[u]
			if (loc < hex_map.first_hex)
				continue
			if (set_has(hex_map.breakthrough, loc))
				vp += 5
		}
	}

	// 开局让分：net 偏移 = 苏军让分 - 轴心让分，作为常量叠加在所有累积项之上
	vp += G.vp_handicap || 0

	if (vp !== G.soviet_vp) {
		const delta = vp - G.soviet_vp
		log(`Soviet VP: ${delta > 0 ? '+' : ''}${delta} (${vp})`)
		G.soviet_vp = vp
	}
}

function update_crossing_points() {
	// Update crossing points after moves, retreats, and advances
	hex_map.crossing_points.forEach(cp => {
		if (set_has(G.cps_controlled, cp))
			return // Already controlled

		const units = get_units_in_hex(cp)
		if (units.some(u => get_unit_side(u) === SOVIET)) {
			// Occupied by Soviets, so they now have control
			set_add(G.cps_controlled, cp)
			log(`${hex_name(cp)} captured by Soviets.`)
			return
		}

		if (units.some(u => get_unit_side(u) === AXIS)) {
			// Occupied by Axis, so no need to check for Soviets nearby
			return
		}

		if (G.turn >= 7) {
			// After turn 6, crossing points not occupied by Axis are automatically controlled by Soviets
			set_add(G.cps_controlled, cp)
			return
		}

		// If this is the Kremenchuk crossing point, check for Soviets in Kremenchuk
		if (cp === 1826 || cp === 1827) {
			if (contains_unit_of_side(1926, SOVIET))
				set_add(G.cps_controlled, cp)
			return
		}

		// Check for Soviets within 2 hexes
		let found = false
		hex_map.for_each_range_2(cp, (h) => {
			if (!found && contains_unit_of_side(h, SOVIET)) {
				set_add(G.cps_controlled, cp)
				found = true
			}
		})
	})
}

function num_soviet_crossing_points() {
	if (G.airborne_hex === AIRBORNE_NOT_PLACED)
		return G.cps_controlled.length
	else
		return G.cps_controlled.length + 1
}

// === Log Helpers ===

function logi(msg) {
	log(">" + msg)
}
function logii(msg) {
	log(">>" + msg)
}

function log_h1(msg) {
	log(".h1 " + msg)
}

function log_h2(msg) {
	log(".h2 " + msg)
}

function log_h3(msg) {
	log(".h3 " + msg)
}

function log_box(msg, attacker_role) {
	if (attacker_role === R_AXIS)
		log("#ax " + msg)
	else
		log("#su " + msg)
}

function role_name(r) {
	return ROLES[r] ?? r
}

function role_possessive(r) {
	switch (r) {
		case R_SOVIET:
			return "Soviet"
		case R_AXIS:
			return "Axis"
	}
	return ""
}

function chit_name(c) {
	if (c < 0)
		return "Unknown Chit"
	return `${data.chits[c].name}`
}

function unit_name(u) {
	return `u${u}`
}

function hex_name(s) {
	return `x${s}`
}

function die_color(role) {
	if (role === R_AXIS)
		return 'K'
	else
		return 'R'
}

function fmt_roll(roll, drm, role = undefined) {
	const r = role === undefined ? R : role
	let s = '' + die_color(r) + roll
	if (drm !== undefined) {
		if (drm > 0)
			s = s + ` + ${drm}`
		else if (drm < 0)
			s = s + ` - ${-drm}`
	}
	return s
}

function set_intersection(sets) {
	let intersection = []
	if (sets.length === 0)
		return intersection
	sets[0].forEach(item => {
		if (sets.every(s => set_has(s, item)))
			set_add(intersection, item)
	})
	return intersection
}

/* FRAMEWORK - DO NOT EDIT */

function log(s) {
	if (s === undefined) {
		if (G.log.length > 0 && G.log[G.log.length - 1] !== "")
			G.log.push("")
	} else {
		G.log.push(s)
	}
}

function prompt(s) {
	V.prompt = s
}

function button(action, enabled = true) {
	V.actions[action] = !!enabled | 0
}

function action(action, argument) {
	if (!(action in V.actions))
		V.actions[action] = []
	set_add(V.actions[action], argument)
}

function finish(result, message) {
	G.active = -1
	G.result = ROLES[result] ?? result
	G.L = L = { message }
	log()
	log(message)
}

function call_or_goto(pred, name, env) {
	if (pred)
		call(name, env)
	else
		goto(name, env)
}

function call(name, env) {
	G.L = L = { ...env, P: name, I: 0, L: L }
	P[name]?._begin?.()
}

function goto(name, env) {
	P[L.P]?._end?.()
	G.L = L = { ...env, P: name, I: 0, L: L.L }
	P[name]?._begin?.()
}

function end(result) {
	P[L.P]?._end?.()
	G.L = L = L.L
	if (result !== undefined)
		L.$ = result
	P[L.P]?._resume?.()
}

function resume() {
	P[L.P]?._resume?.()
}

exports.roles ??= ROLES

exports.scenarios ??= (typeof SCENARIOS !== "undefined") ? SCENARIOS : [ "Standard" ]

exports.setup = function (seed, scenario, options) {
	G = {
		active: null,
		seed,
		log: [],
		undo: [],
	}
	L = null
	R = null
	V = null

	on_setup(scenario, options)
	_run()
	_save()

	return G
}

exports.static_view = function (state) {
	var SV = null
	if (typeof on_static_view === "function") {
		G = state
		L = null
		R = null
		V = null
		_load()
		SV = on_static_view()
		_save()
	}
	return SV
}

exports.view = function (state, role) {
	G = state
	L = G.L
	R = role
	V = {
		log: G.log,
		prompt: null,
	}

	if ((Array.isArray(G.active) && G.active.includes(R)) || G.active === R) {
		_load()
		on_view()

		V.actions = {}

		try {
			if (P[L.P])
				P[L.P].prompt()
			else
				V.prompt = "TODO: " + L.P
		} catch (x) {
			console.error(x)
			V.prompt = x.toString()
		}

		if (V.actions.undo === undefined)
			button("undo", G.undo?.length > 0)

		_save()
	} else {
		_load()
		on_view()
		_save()

		if (G.active === "None") {
			V.prompt = L.message
		} else {
			var inactive = P[L.P]?.inactive
			if (inactive) {
				if (Array.isArray(G.active))
					V.prompt = `Waiting for ${G.active.join(" and ")} to ${inactive}.`
				else
					V.prompt = `Waiting for ${G.active} to ${inactive}.`
			} else {
				if (Array.isArray(G.active))
					V.prompt = `Waiting for ${G.active.join(" and ")}.`
				else
					V.prompt = `Waiting for ${G.active}.`
			}
		}
	}

	return V
}

exports.action = function (state, role, action, argument) {
	G = state
	L = G.L
	R = role
	V = null

	var old_active = G.active

	_load()

	var this_state = P[L.P]
	if (this_state && typeof this_state[action] === "function") {
		if (Array.isArray(argument))
			this_state[action](...argument)
		else
			this_state[action](argument)
		_run()
	} else if (action === "undo" && G.undo.length > 0) {
		pop_undo()
	} else {
		throw new Error("Invalid action: " + action)
	}

	_save()

	if (old_active !== G.active)
		clear_undo()

	return G
}

exports.finish = function (state, result, message) {
	G = state
	L = G.L
	R = null
	V = null

	_load()
	finish(result, message)
	_save()

	return G
}

exports.query = function (state, role, q) {
	G = state
	L = G.L
	R = role
	V = null

	_load()
	var result = on_query(q)
	_save()

	return result
}

exports.assert = function (state) {
	if (typeof on_assert === "function") {
		G = state
		L = G.L
		R = null
		V = null
		_load()
		on_assert()
		_save()
	}
}

function _load() {
	R = ROLES.indexOf(R)
	if (Array.isArray(G.active))
		G.active = G.active.map(r => ROLES.indexOf(r))
	else
		G.active = ROLES.indexOf(G.active)
}

function _save() {
	if (Array.isArray(G.active))
		G.active = G.active.map(r => ROLES[r])
	else
		G.active = ROLES[G.active] ?? "None"
}

function _run() {
	for (var i = 0; i < 1000 && L; ++i) {
		var prog = P[L.P]
		if (typeof prog === "function") {
			prog()
		} else if (Array.isArray(prog)) {
			if (L.I < prog.length) {
				try {
					prog[L.I++]()
				} catch (err) {
					err.message += "\n\tat P." + L.P + ":" + L.I
					throw err
				}
			} else {
				end()
			}
		} else {
			return // state
		}
	}
	if (L)
		throw new Error("runaway script")
}

function _parse(text) {
	var prog = []

	function lex(s) {
		var words = []
		var p = 0, n = s.length, m

		function lex_flush() {
			if (words.length > 0) {
				command(words)
				words = []
			}
		}

		function lex_newline() {
			while (p < n && s[p] === "\n")
				++p
			lex_flush()
		}

		function lex_semi() {
			++p
			lex_flush()
		}

		function lex_comment() {
			while (p < n && s[p] !== "\n")
				++p
		}

		function lex_word() {
			while (p < n && !" \t\n".includes(s[p]))
				++p
			words.push(s.substring(m, p))
		}

		function lex_qstring(q) {
			var x = 1
			++p
			while (p < n && x > 0) {
				if (s[p] === q)
					--x
				++p
			}
			if (p >= n && x > 0)
				throw new Error("unterminated string")
			words.push(s.substring(m, p))
		}

		function lex_bstring(a, b) {
			var x = 1
			++p
			while (p < n && x > 0) {
				if (s[p] === a)
					++x
				else if (s[p] === b)
					--x
				++p
			}
			if (p >= n && x > 0)
				throw new Error("unterminated string")
			words.push(s.substring(m, p))
		}

		while (p < n) {
			while (s[p] === " " || s[p] === "\t")
				++p
			if (p >= n) break
			m = p
			if (s[p] === "{") lex_bstring("{", "}")
			else if (s[p] === "[") lex_bstring("[", "]")
			else if (s[p] === "(") lex_bstring("(", ")")
			else if (s[p] === '"') lex_qstring('"')
			else if (s[p] === "\n") lex_newline()
			else if (s[p] === ";") lex_semi()
			else if (s[p] === "#") lex_comment()
			else if (s[p] === "/" && s[p+1] === "/") lex_comment()
			else if (s[p] === "-" && s[p+1] === "-") lex_comment()
			else lex_word()
		}

		if (words.length > 0)
			command(words)
	}

	function command(line) {
		var ix_loop, ix1, ix2
		var i, k, start, end, array, body

		switch (line[0]) {
		case "set":
			if (line.length !== 3)
				throw new Error("invalid set - " + line.join(" "))
			emit(line[1] + " = " + line[2])
			break

		case "incr":
			if (line.length !== 2)
				throw new Error("invalid incr - " + line.join(" "))
			emit("++(" + line[1] + ")")
			break

		case "decr":
			if (line.length !== 2)
				throw new Error("invalid decr - " + line.join(" "))
			emit("--(" + line[1] + ")")
			break

		case "eval":
			emit(line.slice(1).join(" "))
			break

		case "log":
			emit("log(" + line.slice(1).join(" ") + ")")
			break

		case "call":
			if (line.length === 3)
				emit("call(" + quote(line[1]) + ", " + line[2] + ")")
			else if (line.length === 2)
				emit("call(" + quote(line[1]) + ")")
			else
				throw new Error("invalid call - " + line.join(" "))
			break

		case "goto":
			if (line.length === 3)
				emit("goto(" + quote(line[1]) + ", " + line[2] + ")")
			else if (line.length === 2)
				emit("goto(" + quote(line[1]) + ")")
			else
				throw new Error("invalid goto - " + line.join(" "))
			break

		case "return":
			if (line.length === 1)
				emit(`end()`)
			else if (line.length === 2)
				emit(`end(${line[1]})`)
			else
				throw new Error("invalid return - " + line.join(" "))
			break

		case "while":
			// while (exp) { block }
			if (line.length !== 3)
				throw new Error("invalid while - " + line.join(" "))
			ix_loop = emit_jz(line[1])
			block(line[2])
			emit_jump(ix_loop)
			label(ix_loop)
			break

		case "for":
			// for i in (start) to (end) { block }
			if (line.length === 7 && line[2] === "in" && line[4] === "to") {
				i = line[1]
				start = line[3]
				end = line[5]
				body = line[6]
				emit(`${i} = ${start}`)
				ix_loop = prog.length
				block(body)
				emit(`if ((${i}) < ${end}) { ++(${i}); L.I = ${ix_loop} }`)
				return
			}
			// for i in (array) { block }
			// NOTE: array is evaluated repeatedly so should be a constant!
			else if (line.length === 5 && line[2] === "in") {
				k = line[1]
				i = k.replace(/^G\./, "L.G_") + "_"
				array = line[3]
				body = line[4]
				emit(`${i} = 0`)
				ix_loop = emit(`if (${i} < ${array}.length) { ${k} = ${array}[${i}++] } else { delete ${i} ; L.I = @ }`)
				block(body)
				emit_jump(ix_loop)
				label(ix_loop)
			} else {
				throw new Error("invalid for - " + line.join(" "))
			}
			break

		case "if":
			// if (exp) { block}
			// if (exp) { block } else { block }
			// TODO: if (exp) { block } elseif (exp) { block } else { block }
			ix1, ix2
			if (line.length === 3) {
				ix1 = emit_jz(line[1])
				block(line[2])
				label(ix1)
			} else if (line.length === 5 && line[3] === "else") {
				ix1 = emit_jz(line[1])
				block(line[2])
				ix2 = emit_jump()
				label(ix1)
				block(line[4])
				label(ix2)
			} else {
				throw new Error("invalid if - " + line.join(" "))
			}
			break

		default:
			throw new Error("unknown command - " + line.join(" "))
		}
	}

	function quote(s) {
		if ("{[(`'\"".includes(s[0]))
			return s
		return '"' + s + '"'
	}

	function emit_jz(exp, to = "@") {
		return emit("if (!(" + exp + ")) L.I = " + to)
	}

	function emit_jump(to = "@") {
		return emit("L.I = " + to)
	}

	function emit(s) {
		prog.push(s)
		return prog.length - 1
	}

	function label(ix) {
		prog[ix] = prog[ix].replace("@", prog.length)
	}

	function block(body) {
		if (body[0] !== "{")
			throw new Error("expected block")
		lex(body.slice(1, -1))
	}

	lex(text)

	return prog
}

function script(text) {
	return text
}

(function _compile() {
	var cache = {}
	for (var name in P) {
		if (typeof P[name] === "string") {
			var prog = []
			try {
				for (var inst of _parse(P[name])) {
					try {
						prog.push(cache[inst] ??= eval("(function(){" + inst + "})"))
					} catch (err) {
						err.message += "\n\tat (" + inst + ")"
						throw err
					}
				}
			} catch (err) {
				err.message += "\n\tat P." + name
				throw err
			}
			P[name] = prog
		}
	}
})()

/* LIBRARY */

function clear_undo() {
	if (G.undo) {
		G.undo.length = 0
	}
}

function push_undo() {
	var copy, k, v
	if (G.undo) {
		copy = {}
		for (k in G) {
			v = G[k]
			if (k === "undo")
				continue
			else if (k === "log")
				v = v.length
			else if (typeof v === "object" && v !== null)
				v = object_copy(v)
			copy[k] = v
		}
		G.undo.push(copy)
	}
}

function pop_undo() {
	if (G.undo) {
		var save_log = G.log
		var save_undo = G.undo
		G = save_undo.pop()
		save_log.length = G.log
		G.log = save_log
		G.undo = save_undo
	}
}

function random(range) {
	// An MLCG using integer arithmetic with doubles.
	// https://www.ams.org/journals/mcom/1999-68-225/S0025-5718-99-00996-5/S0025-5718-99-00996-5.pdf
	// m = 2**35 − 31
	return (G.seed = G.seed * 200105 % 34359738337) % range
}

function shuffle(list) {
	// Fisher-Yates shuffle
	var i, j, tmp
	for (i = list.length - 1; i > 0; --i) {
		j = random(i + 1)
		tmp = list[j]
		list[j] = list[i]
		list[i] = tmp
	}
}

// Fast deep copy for objects without cycles
function object_copy(original) {
	var copy, i, n, v
	if (Array.isArray(original)) {
		n = original.length
		copy = new Array(n)
		for (i = 0; i < n; ++i) {
			v = original[i]
			if (typeof v === "object" && v !== null)
				copy[i] = object_copy(v)
			else
				copy[i] = v
		}
		return copy
	} else {
		copy = {}
		for (i in original) {
			v = original[i]
			if (typeof v === "object" && v !== null)
				copy[i] = object_copy(v)
			else
				copy[i] = v
		}
		return copy
	}
}

// Array remove and insert (faster than splice)

function array_delete(array, index) {
	var i, n = array.length
	for (i = index + 1; i < n; ++i)
		array[i - 1] = array[i]
	array.length = n - 1
}

function array_delete_item(array, item) {
	var i, n = array.length
	for (i = 0; i < n; ++i)
		if (array[i] === item)
			return array_delete(array, i)
}

function array_insert(array, index, item) {
	for (var i = array.length; i > index; --i)
		array[i] = array[i - 1]
	array[index] = item
}

function array_delete_pair(array, index) {
	var i, n = array.length
	for (i = index + 2; i < n; ++i)
		array[i - 2] = array[i]
	array.length = n - 2
}

function array_insert_pair(array, index, key, value) {
	for (var i = array.length; i > index; i -= 2) {
		array[i] = array[i-2]
		array[i+1] = array[i-1]
	}
	array[index] = key
	array[index+1] = value
}

// Set as plain sorted array

function set_clear(set) {
	set.length = 0
}

function set_has(set, item) {
	var a = 0
	var b = set.length - 1
	while (a <= b) {
		var m = (a + b) >> 1
		var x = set[m]
		if (item < x)
			b = m - 1
		else if (item > x)
			a = m + 1
		else
			return true
	}
	return false
}

function set_add(set, item) {
	var a = 0
	var b = set.length - 1
	// optimize fast case of appending items in order
	if (item > set[b]) {
		set[b+1] = item
		return
	}
	while (a <= b) {
		var m = (a + b) >> 1
		var x = set[m]
		if (item < x)
			b = m - 1
		else if (item > x)
			a = m + 1
		else
			return
	}
	array_insert(set, a, item)
}

function set_delete(set, item) {
	var a = 0
	var b = set.length - 1
	while (a <= b) {
		var m = (a + b) >> 1
		var x = set[m]
		if (item < x)
			b = m - 1
		else if (item > x)
			a = m + 1
		else {
			array_delete(set, m)
			return
		}
	}
}

function set_toggle(set, item) {
	var a = 0
	var b = set.length - 1
	while (a <= b) {
		var m = (a + b) >> 1
		var x = set[m]
		if (item < x)
			b = m - 1
		else if (item > x)
			a = m + 1
		else {
			array_delete(set, m)
			return
		}
	}
	array_insert(set, a, item)
}

// Map as plain sorted array of key/value pairs

function map_clear(map) {
	map.length = 0
}

function map_has(map, key) {
	var a = 0
	var b = (map.length >> 1) - 1
	while (a <= b) {
		var m = (a + b) >> 1
		var x = map[m<<1]
		if (key < x)
			b = m - 1
		else if (key > x)
			a = m + 1
		else
			return true
	}
	return false
}

function map_get(map, key, missing) {
	var a = 0
	var b = (map.length >> 1) - 1
	while (a <= b) {
		var m = (a + b) >> 1
		var x = map[m<<1]
		if (key < x)
			b = m - 1
		else if (key > x)
			a = m + 1
		else
			return map[(m<<1)+1]
	}
	return missing
}

function map_set(map, key, value) {
	var a = 0
	var b = (map.length >> 1) - 1
	while (a <= b) {
		var m = (a + b) >> 1
		var x = map[m<<1]
		if (key < x)
			b = m - 1
		else if (key > x)
			a = m + 1
		else {
			map[(m<<1)+1] = value
			return
		}
	}
	array_insert_pair(map, a<<1, key, value)
}

function map_delete(map, key) {
	var a = 0
	var b = (map.length >> 1) - 1
	while (a <= b) {
		var m = (a + b) >> 1
		var x = map[m<<1]
		if (key < x)
			b = m - 1
		else if (key > x)
			a = m + 1
		else {
			array_delete_pair(map, m<<1)
			return
		}
	}
}

function map_get_set(map, key) {
	var set = map_get(map, key, null)
	if (set === null)
		map_set(map, key, (set = []))
	return set
}

function map_for_each(map, f) {
	for (var i = 0; i < map.length; i += 2)
		f(map[i], map[i+1])
}

// same as Object.groupBy
function object_group_by(items, callback) {
	var item, key
	var groups = {}
	if (typeof callback === "function") {
		for (item of items) {
			key = callback(item)
			if (key in groups)
				groups[key].push(item)
			else
				groups[key] = [ item ]
		}
	} else {
		for (item of items) {
			key = item[callback]
			if (key in groups)
				groups[key].push(item)
			else
				groups[key] = [ item ]
		}
	}
	return groups
}

// like Object.groupBy but for plain array maps
function map_group_by(items, callback) {
	var item, key, arr
	var groups = []
	if (typeof callback === "function") {
		for (item of items) {
			key = callback(item)
			arr = map_get(groups, key)
			if (arr)
				arr.push(item)
			else
				map_set(groups, key, [ item ])
		}
	} else {
		for (item of items) {
			key = item[callback]
			arr = map_get(groups, key)
			if (arr)
				arr.push(item)
			else
				map_set(groups, key, [ item ])
		}
	}
	return groups
}
