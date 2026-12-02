"use strict"

// TODO: focus box under expanded stack?
// TODO: editor

const R_SOVIET = 0
const R_AXIS = 1

const first_unit = 0
const last_unit = data.units.length - 1

const SUPPLY_CHIT = data.chits.findIndex(chit => chit.name === "Supply")
const AIRBORNE_CHIT = data.chits.findIndex(chit => chit.name === "Airborne")

function is_axis_chit(c) { return data.chits[c].side === "axis" }
function is_soviet_chit(c) { return data.chits[c].side === "soviet" }
function is_axis_or_neutral_chit(c) { return is_axis_chit(c) || data.chits[c].side === "neutral" }

const unit_names = data.units.map(unit => {
	if (unit.type === "hq")
		return `${unit.id}\xa0HQ`
	else if (unit.side === "soviet")
		return `${unit.id}\xa0corps`
	else if (unit.side === "axis")
		return `${unit.id}\xa0div`
	return unit.id
})
const hex_names = {}
hex_map.for_each_hex(hex_id => hex_names[hex_id] = hex_map.get_hex_name(hex_id).replace(/ /g, "\xa0"))

/* INIT */

const yoff = 2004
const xoff = 63
const hex_dx = 63.20
const hex_dy = 73
const hex_r = 66 >> 1

const CHIT_AVAIL = 0
const CHIT_CUP = 1
const CHIT_AXIS_HAND = 2
const CHIT_AXIS_ACTIVE = 3
const CHIT_AXIS_EXECUTED = 4
const CHIT_AXIS_INACTIVE = 5
const CHIT_SOVIET_ACTIVE = 6
const CHIT_SOVIET_EXECUTED = 7
const CHIT_SOVIET_INACTIVE = 8

const LUFTWAFFE_HAND = 9
const LUFTWAFFE_USED = 10

const layout = {
	"soviet_active_chit": [2929,697,60,60],
	"soviet_executed": [2765,764,282,57],
	"soviet_inactive": [2765,826,282,57],
	"axis_active_chit": [185,1901,61,60],
	"axis_executed": [23,1967,281,57],
	"axis_inactive": [23,2029,281,57],
	"luftwaffe_available": [397,2035,201,52],
	"luftwaffe_used": [598,2035,151,52],
	"vp_track": [
		[2578, 1928, 48, 48],
		[2626, 1928, 48, 48],
		[2674, 1928, 48, 48],
		[2722, 1928, 48, 48],
		[2770, 1928, 48, 48],
		[2818, 1928, 48, 48],
		[2866, 1928, 48, 48],
		[2914, 1928, 48, 48],
		[2962, 1928, 48, 48],
		[3010, 1928, 48, 48]
	],
	"turn_track":[
		[], // No 0th space
		[2217, 2012, 48, 48],
		[2312, 2012, 48, 48],
		[2407, 2012, 48, 48],
		[2502, 2012, 48, 48],
		[2597, 2012, 48, 48],
		[2692, 2012, 48, 48],
		[2787, 2012, 48, 48],
		[2882, 2012, 48, 48]
	]
}

const markers = {
	oos: {
		axis: "marker axis_oos",
		soviet: "marker soviet_oos",
	},
	isolated: {
		axis: "marker axis_isolated",
		soviet: "marker soviet_isolated",
	},
	control: "marker control",
	sco: "marker sco",
	luftwaffe: {
		defense: "marker luftwaffe_defense",
		offense: "marker luftwaffe_offense",
		back: "marker luftwaffe_back",
	},
}

let command_range = []

function show_command_range(hex_id) {
	clear_command_range()
	command_range = hex_map.find_hexes_within_distance(hex_id, 6)
	command_range.forEach(h => {
		lookup_thing("hex", h).element.classList.add("command_range")
	})
}

function clear_command_range() {
	command_range.forEach(h => {
		lookup_thing("hex", h).element.classList.remove("command_range")
	})
	command_range = []
}

function hq_onmouseenter(u) {
	let loc = V.location[u]
	if (loc >= 0) {
		show_command_range(loc)
	}
}

function hq_onmouseleave() {
	clear_command_range()
}

function on_init() {
	init_preference_checkbox("mouse_focus", false)
	// init_preference_checkbox("use_nato_symbols", false)

	// 界面语言：默认中文（外挂汉化见 zh.js）；切换后立刻重建界面文字，无需刷新。
	init_preference_radio("ui_lang", "zh", function () {
		if (window.tow_zh) {
			try { window.tow_zh.localize_dom() } catch (e) { /* 忽略 */ }
		}
		if (typeof on_update === "function")
			on_update()
	})

	define_panel("#available_chits", "chit-pool", CHIT_AVAIL)
	define_panel("#chit_cup", "chit-pool", CHIT_CUP)
	define_panel("#axis_hand", "chit-pool", CHIT_AXIS_HAND)
	define_panel("#luftwaffe_hand", "chit-pool", LUFTWAFFE_HAND)

	define_html_thing("#chit_cup .panel-body", "cup").action()
	define_html_thing("#axis_hand .panel-body", "hand").action()

	define_board("#map", 3077, 2103, [12, 12, 12, 12])

	define_marker("turn", 1)
	define_marker("vp", 1, "vp_x1")
	define_marker("vp", 10, "vp_x10")
	define_marker("cp", 1, "cps_controlled")

	define_layout("chit-pool", CHIT_AXIS_ACTIVE, resize_rect(layout.axis_active_chit, 56, 56))
	define_layout("chit-pool", CHIT_AXIS_EXECUTED, layout.axis_executed)
	define_layout("chit-pool", CHIT_AXIS_INACTIVE, layout.axis_inactive)
	define_layout("chit-pool", CHIT_SOVIET_ACTIVE, resize_rect(layout.soviet_active_chit, 56, 56))
	define_layout("chit-pool", CHIT_SOVIET_EXECUTED, layout.soviet_executed)
	define_layout("chit-pool", CHIT_SOVIET_INACTIVE, layout.soviet_inactive)

	define_layout("chit-pool", LUFTWAFFE_USED, layout.luftwaffe_used)

	hex_map.for_each_hex((hex_id) => {
		var [row, col] = hex_map.hex_to_row_col(hex_id)
		var row_offset = (row & 1) === 0 ? 0.5 : 0
		var hex_x = Math.floor(xoff + hex_dx * (col + row_offset))
		var hex_y = Math.floor(yoff - hex_dy * 3 / 4 * row + hex_dy / 2)
		var hex_rect = [hex_x - hex_r, hex_y - hex_r, hex_r * 2, hex_r * 2]

		define_thing("hex", hex_id)
			.action()
			.layout(hex_rect)
			.tooltip(hex_names[hex_id])

		define_stack("s-loc", hex_id, resize_rect(hex_rect, 50, 50), {
			dx: -6, dy: -9, // closed offset
			major_dx: 0, major_dy: -52, // open offset (major axis)
			minor_dx: 52, minor_dy: 0, // open offset (minor axis)
			threshold: 1, // threshold to auto-open
			wrap: 6, // wrap limit
			gravity_x: 0.5, gravity_y: 0.5,
			shadow: 8
		})
	})

	hex_map.crossing_points.forEach((cp) => {
		define_thing("hex-control", cp)
			.stackable()
			.keyword(markers.control)
	})

	hex_map.cities.forEach((city) => {
		define_thing("hex-control", city)
			.stackable()
			.keyword(markers.control)
		define_thing("sco", city)
			.stackable()
			.keyword(markers.sco)
			.tooltip("Supreme Command Order")
	})

	data.spaces.forEach((space, i) => {
		var rect = [ space.x, space.y, space.w, space.h ]
		define_thing("space", i)
			.layout(rect)
			.tooltip(space.name)
		define_layout("s-loc", i, rect)
	})

	data.units.forEach((unit, i) => {
		let u_thing = define_thing("unit", i)
			.action()
			.animate()
			.stackable()
			.keyword(unit.side)
			.keyword(unit.force)
			.keyword(unit.counter)
			.tooltip(unit_names[i])
		define_thing("unit-oos", i)
			.animate()
			.stackable()
			.keyword(markers.oos[unit.side])
		define_thing("unit-isolated", i)
			.animate()
			.stackable()
			.keyword(markers.isolated[unit.side])

		if (unit.type === "hq") {
			u_thing.element.addEventListener("mouseenter", () => hq_onmouseenter(i))
			u_thing.element.addEventListener("mouseleave", () => hq_onmouseleave(i))
		}
	})

	data.chits.forEach((chit, i) => {
		define_thing("chit", i)
			.action()
			.animate()
			.keyword(chit.counter)
			.tooltip(chit.name)
	})

	define_thing("luftwaffe", 0).action().animate().keyword(markers.luftwaffe.defense)
	define_thing("luftwaffe", 2).action().animate().keyword(markers.luftwaffe.defense)
	define_thing("luftwaffe", 1).action().animate().keyword(markers.luftwaffe.offense)
	define_thing("luftwaffe", 3).action().animate().keyword(markers.luftwaffe.offense)

	for (let i = 0; i < 10; ++i) {
		define_stack("vp-track", i, layout.vp_track[i], { dx: -12, dy: -12, major_dx: 0, major_dy: -49 })
	}

	for (let i = 1; i <= 8; ++i) {
		define_stack("turn_track", i, layout.turn_track[i], { dx: -12, dy: -12, major_dx: 0, major_dy: -49 })
	}

	sort_board()
}

/* UPDATE */

function on_update() {
	var u, s, x, c

	begin_update()

	world.mouse_focus = get_preference("mouse_focus", false)
	// var use_nato = get_preference("use_nato_symbols", false)

	if (player === "Soviet Union")
		update_favicon("favicon_stavka.png")
	else if (player === "Axis")
		update_favicon("favicon_okh.png")
	else
		update_favicon("favicon.png")

	// Off-map chit pools
	populate_with_list("chit-pool", CHIT_CUP, "chit", V.chit_pool, "chit unknown neutral")
	populate_with_list("chit-pool", CHIT_AXIS_HAND, "chit", V.axis_held_chits, "chit unknown neutral")

	// Axis on-map chits
	const axis_executed_chits = V.executed_chits.filter(is_axis_or_neutral_chit)
	populate_with_list("chit-pool", CHIT_AXIS_INACTIVE, "chit", V.axis_inactive_chits, "chit unknown neutral")
	update_keyword("chit-pool", CHIT_AXIS_INACTIVE, "tight", V.axis_inactive_chits.length > 5)
	populate_with_list("chit-pool", CHIT_AXIS_EXECUTED, "chit", axis_executed_chits)
	update_keyword("chit-pool", CHIT_AXIS_EXECUTED, "tight", axis_executed_chits > 5)

	// Soviet on-map chits
	const soviet_executed_chits = V.executed_chits.filter(is_soviet_chit)
	populate_with_list("chit-pool", CHIT_SOVIET_INACTIVE, "chit", V.soviet_inactive_chits, "chit unknown neutral")
	update_keyword("chit-pool", CHIT_SOVIET_INACTIVE, "tight", V.soviet_inactive_chits.length > 5)
	populate_with_list("chit-pool", CHIT_SOVIET_EXECUTED, "chit", soviet_executed_chits)
	update_keyword("chit-pool", CHIT_SOVIET_EXECUTED, "tight", soviet_executed_chits > 5)

	// Available chits, during selection
	populate_with_list("chit-pool", CHIT_AVAIL, "chit", V.available_chits, "chit unknown neutral")

	if (V.selected_chit >= 0) {
		update_keyword("chit", V.selected_chit, "selected")
	}

	// Luftwaffe markers
	if (V.luftwaffe_hand) {
		populate_with_list("chit-pool", LUFTWAFFE_HAND, "luftwaffe", V.luftwaffe_hand)
	}
	populate_with_list("chit-pool", LUFTWAFFE_USED, "luftwaffe", V.luftwaffe_used)

	// Active chit display
	if (V.active_chit >= 0) {
		update_keyword("chit", V.active_chit, "active")
		if (is_axis_chit(V.active_chit))
			populate("chit-pool", CHIT_AXIS_ACTIVE, "chit", V.active_chit)
		else if (is_soviet_chit(V.active_chit))
			populate("chit-pool", CHIT_SOVIET_ACTIVE, "chit", V.active_chit)
		else if (V.active_chit === SUPPLY_CHIT) {
			if (V.active_role === R_AXIS)
				populate("chit-pool", CHIT_AXIS_ACTIVE, "chit", V.active_chit)
			else if (V.active_role === R_SOVIET)
				populate("chit-pool", CHIT_SOVIET_ACTIVE, "chit", V.active_chit)
		}
	}

	// SCO markers
	for (let city of (V.sco_cities || [])) {
		populate("s-loc", city, "sco", city)
	}

	// Control markers
	for (let city of V.soviet_cities) {
		populate("s-loc", city, "hex-control", city)
	}
	for (let cp of V.cps_controlled) {
		populate("s-loc", cp, "hex-control", cp)
	}

	// Airborne marker (must be populated after chits are populated)
	if (V.airborne_hex >= 0) {
		populate("s-loc", V.airborne_hex, "chit", AIRBORNE_CHIT)
	}

	// Units
	for (u = first_unit; u <= last_unit; ++u) {
		s = V.location[u]
		if (s !== -1) {
			populate("s-loc", s, "unit", u)
			if (set_has(V.oos, u))
				populate("s-loc", s, "unit-oos", u)
			else if (set_has(V.isolated, u))
				populate("s-loc", s, "unit-isolated", u)

			update_rotation("unit", u, set_has(view.attackers, u) ? 22.5 : 0)

			update_keyword("unit", u, "back", set_has(view.reduced, u))
			update_keyword("unit", u, "selected",
				set_has(V.selected, u) ||
				V.moving_unit === u ||
				V.advancing_unit === u ||
				V.retreating_unit === u
			)

			update_keyword("unit", u, "defender", set_has(view.defenders, u))

			// TODO: nato symbols
		}
	}

	// Target hex during an attack
	if (V.target >= 0) {
		update_keyword("hex", V.target, "target")
		for (let l of V.luftwaffe_active)
			populate("s-loc", V.target, "luftwaffe", l)
	}

	let vp_10s = Math.max(0, Math.min(9, Math.floor(V.soviet_vp / 10)))
	let vp_1s = Math.max(0, Math.min(9, Math.floor(V.soviet_vp % 10)))
	populate("turn_track", V.turn, "turn", 1)
	let cps_controlled = V.cps_controlled.length
	if (V.airborne_hex !== -1)
		cps_controlled++
	populate("vp-track", cps_controlled, "cp", 1)
	populate("vp-track", vp_10s, "vp", 10)
	populate("vp-track", vp_1s, "vp", 1)

	// Buttons
	action_button("attack", "Attack")
	action_button("no_attack", "No Attack")
	confirm_action_button("confirm_end_combat", "End Combat Phase", "Skip remaining attacks?")
	action_button("end_combat", "End Combat Phase")
	action_button("end_movement", "End Movement Phase")
	action_button("draw", "Draw")
	action_button("relocate", "Relocate HQ")
	action_button("movement", "Movement-Combat")
	action_button("combat", "Combat-Movement")
	action_button("eliminate", "Eliminate")
	action_button("relocate", "Relocate")
	action_button("stop", "Stop")
	action_button("cup", "Cup")
	action_button("hand", "Hand")
	action_button("stop", "Stop")
	action_button("next", "Next")
	action_button("done", "Done")
	action_button("pass", "Pass")
	action_button("undo", "Undo")

	end_update()
}

/* LOG */

function escape_text(text) {
	text = escape_typography(text)

	text = text.replace(/\b1 Luftwaffe markers/g, "1 Luftwaffe marker")
	text = text.replace(/\b1 MPs/g, "1 MP")
	text = text.replace(/\b1 chits/g, "1 chit")
	text = text.replace(/\b1 hexes/g, "1 hex")
	text = text.replace(/\b1 points/g, "1 points")
	text = text.replace(/\b1 units/g, "1 units")

	text = escape_dice(text, "KR")
	text = escape_tip_light(text, /x(\d+)/g, "hextip", "hex", hex_names)
	text = escape_tip_light(text, /u(\d+)/g, "unittip", "unit", unit_names)

	return text
}

function on_prompt(text) {
	return escape_text(text)
}

var log_box_axis = 0
var log_box_soviet = 0

function on_log(text, ix) {
	let p = document.createElement("div")

	// Reset group box counter (when log is rewound)
	if (ix < log_box_axis) log_box_axis = 0
	if (ix < log_box_soviet) log_box_soviet = 0

	if (text.startsWith(">>")) {
		text = text.substring(2)
		p.className = "ii"
	}
	else if (text.startsWith(">")) {
		text = text.substring(1)
		p.className = "i"
	}
	else if (text.startsWith("#ax")) {
		text = text.substring(4)
		p.className = "h4"
		log_box_axis = ix
	}
	else if (text.startsWith("#su")) {
		text = text.substring(4)
		p.className = "h4"
		log_box_soviet = ix
	}
	else if (text.startsWith(".h1")) {
		text = text.substring(4)
		p.className = "h1"
	}
	else if (text.startsWith(".h2")) {
		text = text.substring(4)
		p.className = "h2"
	}
	else if (text.startsWith(".h3")) {
		text = text.substring(4)
		p.className = "h3"
	}
	else if (text === "}") {
		p.hidden = true
		text = ""
		log_box_axis = 0
		log_box_soviet = 0
	}

	if (log_box_axis)
		p.classList.add("group", "axis")
	if (log_box_soviet)
		p.classList.add("group", "soviet")

	p.innerHTML = escape_text(text)
	return p
}

/* OLD */

var old_code = function() {

hex_map.for_each_hex((hex_id) => {
	let hex_x = ui.hex_x[hex_id]
	let hex_y = ui.hex_y[hex_id]
	hex_map.for_each_side(hex_id, (side_id, direction) => {
		if (ui.sides[side_id])
			return
		let side = ui.sides[side_id] = document.createElement("div")
		side.className = "side"

		let starting_angle = -Math.PI / 3
		let angle = starting_angle + Math.PI / 3 * direction
		let x = Math.floor(hex_x + Math.cos(angle) * hex_r)
		let y = Math.floor(hex_y + Math.sin(angle) * hex_r)
		side.style.left = x + "px"
		side.style.top = y + "px"
		side.style.transform = `translate(-50%, -50%) rotate(${angle}rad)`

		side.onmousedown = on_click_hexside

		side.my_action = "side"
		side.my_id = side_id
		document.getElementById("sides").appendChild(side)
	})
})

function edit_exclusions() {
	send_action("edit_hex_layer", "exclusions")
}
function edit_swamp() {
	send_action("edit_hex_layer", "swamp")
}
function edit_cities() {
	send_action("edit_hex_layer", "cities")
}
function edit_rough() {
	send_action("edit_hex_layer", "rough_terrain")
}
function edit_towns() {
	send_action("edit_hex_layer", "towns")
}
function edit_german_supply() {
	send_action("edit_hex_layer", "german_supply")
}
function edit_soviet_supply() {
	send_action("edit_hex_layer", "soviet_supply")
}
function edit_crossing_points() {
	send_action("edit_hex_layer", "crossing_points")
}
function edit_breakthrough() {
	send_action("edit_hex_layer", "breakthrough")
}
function edit_roads() {
	send_action("edit_side_layer", "roads")
}
function edit_railways() {
	send_action("edit_side_layer", "railways")
}
function edit_minor_rivers() {
	send_action("edit_side_layer", "minor_rivers")
}
function edit_major_rivers() {
	send_action("edit_side_layer", "major_rivers")
}
function edit_blocked() {
	send_action("edit_side_layer", "blocked")
}

}
